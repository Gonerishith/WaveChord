import assert from 'node:assert/strict';
import { processStereoBufferWithDsp } from '../src/lib/audioEngine.ts';
import {
  computeReplayGainDb,
  detectMatchingEqPreset,
  EQ_FREQUENCIES,
  EQ_PRESETS,
} from '../src/lib/audioPresets.ts';
import {
  analyzeAudioBufferForAutomix,
  computeIntegratedLufs,
  DEFAULT_AUTOMIX_MODEL_WEIGHTS,
  detectSilentSegments,
  planAutomixTransition,
} from '../src/lib/automixAnalyzer.ts';
import {
  PLAYBACK_STORAGE_KEY,
  readPlaybackSettingsFromLocalStorage,
  writePlaybackSettingsToLocalStorage,
} from '../src/lib/db.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeSine(freqHz: number, amp = 0.25, durationSec = 0.35, sampleRate = 48000): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const buf = new Float32Array(len);
  const w = 2 * Math.PI * freqHz;
  for (let i = 0; i < len; i++) {
    buf[i] = amp * Math.sin((w * i) / sampleRate);
  }
  return buf;
}

function steadyStateRms(samples: Float32Array, startRatio = 0.3): number {
  const start = Math.floor(samples.length * startRatio);
  let sumSq = 0;
  let count = 0;
  for (let i = start; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
    count++;
  }
  return Math.sqrt(sumSq / Math.max(1, count));
}

function peakAbs(samples: Float32Array): number {
  let maxVal = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxVal) maxVal = a;
  }
  return maxVal;
}

async function run() {
  const sr = 48000;

  await test('7-band EQ alters real output RMS measurably at every band (+12 dB vs Flat vs -12 dB)', () => {
    const probeFreqs = [35, 150, 400, 1000, 2500, 6000, 17500];
    EQ_FREQUENCIES.forEach((freqHz, idx) => {
      const probeHz = probeFreqs[idx];
      const tone = makeSine(probeHz, 0.2, 0.35, sr);
      const flat = processStereoBufferWithDsp(tone, tone, sr, {
        eqEnabled: true,
        eqMode: 'manual',
        eqGains: [0, 0, 0, 0, 0, 0, 0],
        bassBoostDb: 0,
        loudnessNormalization: false,
      });

      const boostBands = [0, 0, 0, 0, 0, 0, 0];
      boostBands[idx] = 12;
      const boosted = processStereoBufferWithDsp(tone, tone, sr, {
        eqEnabled: true,
        eqMode: 'manual',
        eqGains: boostBands,
        bassBoostDb: 0,
        loudnessNormalization: false,
      });

      const cutBands = [0, 0, 0, 0, 0, 0, 0];
      cutBands[idx] = -12;
      const cut = processStereoBufferWithDsp(tone, tone, sr, {
        eqEnabled: true,
        eqMode: 'manual',
        eqGains: cutBands,
        bassBoostDb: 0,
        loudnessNormalization: false,
      });

      const rmsFlat = steadyStateRms(flat.left);
      const rmsBoost = steadyStateRms(boosted.left);
      const rmsCut = steadyStateRms(cut.left);

      assert.ok(
        rmsBoost > rmsFlat * 1.15,
        `Band ${freqHz} Hz (probe ${probeHz} Hz, +12 dB with headroom preamp) should boost RMS cleanly (${rmsBoost} vs ${rmsFlat})`
      );
      assert.ok(
        rmsCut < rmsFlat * 0.45,
        `Band ${freqHz} Hz (probe ${probeHz} Hz, -12 dB) should strongly attenuate RMS (${rmsCut} vs ${rmsFlat})`
      );
    });
  });

  await test('EQ preset auto-detection resolves named presets, Flat reset, and Custom', () => {
    for (const [name, curve] of Object.entries(EQ_PRESETS)) {
      assert.equal(detectMatchingEqPreset(curve), name);
    }
    assert.equal(detectMatchingEqPreset([0, 0, 0, 0, 0, 0, 0]), 'Flat');
    assert.equal(detectMatchingEqPreset([2.5, 1.5, 0.5, 0, 1.5, 2.5, 2]), 'Acoustic');
    assert.equal(detectMatchingEqPreset([2.5, 1.5, 0.5, 0, 1.5, 2.5, 4]), 'Custom');
  });

  await test('Dynamic 2D Tone pad shapes Warmth/Brightness tilt, Midrange scoop/push, and Broad vs Focused Q', () => {
    const lowTone = makeSine(100, 0.2, 0.35, sr);
    const midTone = makeSine(950, 0.2, 0.35, sr);
    const highTone = makeSine(6000, 0.2, 0.35, sr);

    const warmOutLow = processStereoBufferWithDsp(lowTone, lowTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: -10,
      dynamicToneMidrange: 0,
      dynamicToneSpread: 'broad',
      loudnessNormalization: false,
    });
    const warmOutHigh = processStereoBufferWithDsp(highTone, highTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: -10,
      dynamicToneMidrange: 0,
      dynamicToneSpread: 'broad',
      loudnessNormalization: false,
    });
    const brightOutHigh = processStereoBufferWithDsp(highTone, highTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 10,
      dynamicToneMidrange: 0,
      dynamicToneSpread: 'broad',
      loudnessNormalization: false,
    });

    assert.ok(
      steadyStateRms(warmOutLow.left) > steadyStateRms(warmOutHigh.left) * 1.4,
      'Warm (-10) emphasizes bass relative to treble'
    );
    assert.ok(
      steadyStateRms(brightOutHigh.left) > steadyStateRms(warmOutHigh.left) * 1.5,
      'Bright (+10) delivers higher treble energy than Warm (-10)'
    );

    const scoopedMid = processStereoBufferWithDsp(midTone, midTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 0,
      dynamicToneMidrange: -10,
      dynamicToneSpread: 'focused',
      loudnessNormalization: false,
    });
    const pushedMid = processStereoBufferWithDsp(midTone, midTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 0,
      dynamicToneMidrange: 10,
      dynamicToneSpread: 'focused',
      loudnessNormalization: false,
    });
    assert.ok(
      steadyStateRms(pushedMid.left) > steadyStateRms(scoopedMid.left) * 2.0,
      'Midrange forward (+10) > midrange scoop (-10)'
    );

    // Broad affects 400 Hz shoulder much more than Focused
    const shoulderTone = makeSine(400, 0.2, 0.35, sr);
    const flatShoulder = processStereoBufferWithDsp(shoulderTone, shoulderTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 0,
      dynamicToneMidrange: 0,
      loudnessNormalization: false,
    });
    const broadShoulder = processStereoBufferWithDsp(shoulderTone, shoulderTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 0,
      dynamicToneMidrange: -10,
      dynamicToneSpread: 'broad',
      loudnessNormalization: false,
    });
    const focusedShoulder = processStereoBufferWithDsp(shoulderTone, shoulderTone, sr, {
      eqEnabled: true,
      eqMode: 'dynamic',
      dynamicToneWarmth: 0,
      dynamicToneMidrange: -10,
      dynamicToneSpread: 'focused',
      loudnessNormalization: false,
    });
    const broadDrop = steadyStateRms(flatShoulder.left) - steadyStateRms(broadShoulder.left);
    const focusedDrop = steadyStateRms(flatShoulder.left) - steadyStateRms(focusedShoulder.left);
    assert.ok(broadDrop > focusedDrop * 1.5, 'Broad Q attenuates 400 Hz midrange shoulder wider than Focused Q');
  });

  await test('Headroom preamp + soft-limiter prevent digital clipping under extreme EQ + Bass boost', () => {
    const hotSub = makeSine(60, 0.95, 0.3, sr);
    const out = processStereoBufferWithDsp(hotSub, hotSub, sr, {
      eqEnabled: true,
      eqMode: 'manual',
      eqGains: [12, 12, 0, 0, 0, 0, 0],
      bassBoostDb: 12,
      loudnessNormalization: true,
      loudnessGainDb: 8,
      activeRouteType: 'wired-headphones',
      disableNormalizationOnSpeaker: false,
    });
    assert.ok(peakAbs(out.left) < 0.99, `Output peak ${peakAbs(out.left)} must remain below clipping (< 1.0)`);
    assert.ok(peakAbs(out.right) < 0.99);
  });

  await test('Stereo L/R Balance attenuates opposite ear without clipping', () => {
    const tone = makeSine(440, 0.4, 0.1, sr);
    const fullRight = processStereoBufferWithDsp(tone, tone, sr, {
      eqEnabled: true,
      stereoBalance: 1,
      loudnessNormalization: false,
    });
    assert.equal(steadyStateRms(fullRight.left), 0);
    assert.ok(steadyStateRms(fullRight.right) > 0.25);

    const halfLeft = processStereoBufferWithDsp(tone, tone, sr, {
      eqEnabled: true,
      stereoBalance: -0.5,
      loudnessNormalization: false,
    });
    const ratio = steadyStateRms(halfLeft.right) / steadyStateRms(halfLeft.left);
    assert.ok(Math.abs(ratio - 0.5) < 0.01, `Expected 0.5 R/L gain ratio, got ${ratio}`);
  });

  await test('Spatial audio Mid/Side processor widens L-R side content while keeping centered mono L==R', () => {
    const leftSide = makeSine(880, 0.25, 0.1, sr);
    const rightSide = new Float32Array(leftSide.length);
    for (let i = 0; i < leftSide.length; i++) rightSide[i] = -leftSide[i] * 0.4;

    const spatialOff = processStereoBufferWithDsp(leftSide, rightSide, sr, {
      spatialAudioEnabled: false,
      loudnessNormalization: false,
    });
    const spatialOn = processStereoBufferWithDsp(leftSide, rightSide, sr, {
      spatialAudioEnabled: true,
      loudnessNormalization: false,
    });
    assert.ok(
      steadyStateRms(spatialOn.left) > steadyStateRms(spatialOff.left) * 1.15,
      'Spatial widening boosts anti-phase stereo side energy'
    );

    // Mono centered image must remain balanced (left === right)
    const mono = makeSine(880, 0.25, 0.1, sr);
    const spatialMono = processStereoBufferWithDsp(mono, mono, sr, {
      spatialAudioEnabled: true,
      loudnessNormalization: false,
    });
    assert.ok(Math.abs(steadyStateRms(spatialMono.left) - steadyStateRms(spatialMono.right)) < 1e-5);
  });

  await test('Loudness normalization targets -14 LUFS and honors Disable on Phone Speaker', () => {
    const quietTrack = makeSine(1000, 0.05, 1.0, sr);
    const lufs = computeIntegratedLufs([quietTrack, quietTrack], sr).integratedLufs;
    const gainDb = computeReplayGainDb(lufs, -14);
    assert.ok(gainDb > 6, `Quiet track at ${lufs} LUFS should get positive boost (${gainDb} dB)`);

    const onHeadphones = processStereoBufferWithDsp(quietTrack, quietTrack, sr, {
      loudnessNormalization: true,
      disableNormalizationOnSpeaker: true,
      activeRouteType: 'wired-headphones',
      loudnessGainDb: gainDb,
    });
    const onSpeaker = processStereoBufferWithDsp(quietTrack, quietTrack, sr, {
      loudnessNormalization: true,
      disableNormalizationOnSpeaker: true,
      activeRouteType: 'phone-speaker',
      loudnessGainDb: gainDb,
    });

    assert.ok(
      steadyStateRms(onHeadphones.left) > steadyStateRms(onSpeaker.left) * 2.0,
      'Headphones apply ReplayGain boost while phone-speaker bypasses normalization when disabled on speaker'
    );
  });

  await test('Bit-perfect mode completely bypasses EQ, Dynamic Tone, Spatial audio, Balance, and Loudness', () => {
    const sigL = makeSine(440, 0.31, 0.1, sr);
    const sigR = makeSine(660, 0.27, 0.1, sr);
    const out = processStereoBufferWithDsp(sigL, sigR, sr, {
      bitPerfectMode: 'usb_direct',
      eqEnabled: true,
      eqMode: 'manual',
      eqGains: [12, 12, -12, 10, -10, 12, 12],
      bassBoostDb: 12,
      stereoBalance: 0.85,
      spatialAudioEnabled: true,
      loudnessNormalization: true,
      loudnessGainDb: 8,
    });

    for (let i = 0; i < sigL.length; i++) {
      assert.equal(out.left[i], sigL[i], `Bit-perfect sample L[${i}] must match input identically`);
      assert.equal(out.right[i], sigR[i], `Bit-perfect sample R[${i}] must match input identically`);
    }
  });

  await test('Silence detection and beat-matched AutoMix transition planning produce valid cues', () => {
    const sampleRate = 22050;
    const pcm = new Float32Array(sampleRate * 14);
    for (let beat = 0; beat < 24; beat++) {
      const idx0 = Math.round(beat * 0.5 * sampleRate);
      for (let k = 0; k < Math.round(0.06 * sampleRate); k++) {
        if (idx0 + k < pcm.length) {
          pcm[idx0 + k] = 0.6 * Math.sin((2 * Math.PI * 100 * k) / sampleRate);
        }
      }
    }
    const silences = detectSilentSegments([pcm], sampleRate, -46, 0.25);
    assert.ok(silences.length >= 1, 'Detects silent trailing gap');

    const analysisA = analyzeAudioBufferForAutomix([pcm], sampleRate, DEFAULT_AUTOMIX_MODEL_WEIGHTS);
    const analysisB = analyzeAudioBufferForAutomix([pcm], sampleRate, DEFAULT_AUTOMIX_MODEL_WEIGHTS);
    const plan = planAutomixTransition(analysisA, analysisB, 6);
    assert.ok(plan.crossfadeDurationSec >= 2 && plan.crossfadeDurationSec <= 12);
    assert.ok(plan.incomingStartSec >= 0 && plan.incomingStartSec <= analysisB.durationSec * 0.3);
  });

  await test('Playback settings serialize & restore faithfully via localStorage without loss', () => {
    const memStore = new Map<string, string>();
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memStore.set(k, String(v));
      },
      removeItem: (k: string) => {
        memStore.delete(k);
      },
      clear: () => {
        memStore.clear();
      },
    };

    try {
      writePlaybackSettingsToLocalStorage({
        outputPrecision: 'pcm16',
        preferUsbDac: true,
        bitPerfectMode: 'off',
        loudnessNormalization: true,
        disableNormalizationOnSpeaker: false,
        automixEnabled: true,
        artTransitionEnabled: false,
        miniPlayerArtTransitionEnabled: true,
        automixPerformance: 'performance',
        skipSilenceEnabled: true,
        fadeOutBeforePausing: false,
        spatialAudioEnabled: true,
        eqEnabled: true,
        eqMode: 'dynamic',
        eqPreset: 'Rock',
        eqBands: [4.5, 2.5, -1, 0, 2, 3.5, 4],
        dynamicToneWarmth: -4,
        dynamicToneMidrange: 5,
        dynamicToneSpread: 'focused',
        stereoBalance: 0.25,
        bassBoost: 6,
        crossfadeSeconds: 8,
        gaplessPlayback: true,
      });

      assert.ok(memStore.has(PLAYBACK_STORAGE_KEY), 'Playback settings JSON stored under wc_playback_settings_v1');
      const restored = readPlaybackSettingsFromLocalStorage();
      assert.equal(restored.outputPrecision, 'pcm16');
      assert.equal(restored.disableNormalizationOnSpeaker, false);
      assert.equal(restored.automixEnabled, true);
      assert.equal(restored.automixPerformance, 'performance');
      assert.equal(restored.skipSilenceEnabled, true);
      assert.equal(restored.fadeOutBeforePausing, false);
      assert.equal(restored.spatialAudioEnabled, true);
      assert.equal(restored.eqMode, 'dynamic');
      assert.equal(restored.dynamicToneWarmth, -4);
      assert.equal(restored.dynamicToneMidrange, 5);
      assert.equal(restored.dynamicToneSpread, 'focused');
      assert.equal(restored.stereoBalance, 0.25);
      assert.equal(restored.crossfadeSeconds, 8);
      assert.deepEqual(restored.eqBands, [4.5, 2.5, -1, 0, 2, 3.5, 4]);
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = prevStorage;
      }
    }
  });

  console.log(`\nAll ${passed} full playback settings & DSP integration tests passed.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
