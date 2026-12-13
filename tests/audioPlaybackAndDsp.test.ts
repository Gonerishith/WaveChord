import assert from 'node:assert/strict';
import {
  clampBandDb,
  computeDynamicToneFilterSpec,
  computeHeadroomPreampDb,
  computeReplayGainDb,
  computeStereoBalanceGains,
  detectMatchingEqPreset,
  EQ_FREQUENCIES,
  EQ_PRESET_NAMES,
  EQ_PRESETS,
  formatBandGainDb,
  getAutomixThreadCount,
  getBitPerfectModeLabel,
  isSkipSilenceCompatible,
  migrateLegacyEqBands,
} from '../src/lib/audioPresets.ts';
import {
  analyzeAudioBufferForAutomix,
  computeIntegratedLufs,
  DEFAULT_AUTOMIX_MODEL_WEIGHTS,
  detectSilentSegments,
  planAutomixTransition,
} from '../src/lib/automixAnalyzer.ts';
import { formatStorageBytes } from '../src/lib/automixModelManager.ts';
import {
  ACCOUNT_SCOPED_PREF_KEYS,
  DEFAULT_PREFERENCES,
  normalizePreferencesShape,
  stripAccountScopedPreferences,
} from '../src/lib/db.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function generateSine(freqHz: number, amplitude: number, durationSec: number, sampleRate = 44100): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const out = new Float32Array(len);
  const twoPiF = 2 * Math.PI * freqHz;
  for (let i = 0; i < len; i++) {
    out[i] = amplitude * Math.sin((twoPiF * i) / sampleRate);
  }
  return out;
}

async function run() {
  await test('EQ band frequencies, 0.5 dB clamping, formatting, and legacy 5->7 band migration', () => {
    assert.deepEqual([...EQ_FREQUENCIES], [60, 150, 400, 1000, 2500, 6000, 14000]);
    assert.equal(clampBandDb(14.7), 12);
    assert.equal(clampBandDb(-16.2), -12);
    assert.equal(clampBandDb(2.3), 2.5);
    assert.equal(clampBandDb(-1.74), -1.5);
    assert.equal(formatBandGainDb(0), '0');
    assert.equal(formatBandGainDb(3.5), '+3.5');
    assert.equal(formatBandGainDb(-4), '-4');

    const migrated = migrateLegacyEqBands([6, 2, -2, 4, 8]);
    assert.equal(migrated.length, 7);
    assert.equal(migrated[0], 6);
    assert.equal(migrated[3], -2);
    assert.equal(migrated[6], 8);
    assert.ok(migrated[1] > migrated[3], '150 Hz band interpolates smoothly between 60 Hz and 230 Hz');

    // All non-Custom presets define exact 7-band gain curves within bounds
    for (const presetName of EQ_PRESET_NAMES) {
      if (presetName === 'Custom') continue;
      const curve = EQ_PRESETS[presetName];
      assert.ok(Array.isArray(curve), `Preset ${presetName} must exist`);
      assert.equal(curve.length, 7, `Preset ${presetName} must have 7 bands`);
      assert.equal(detectMatchingEqPreset(curve), presetName);
      for (const db of curve) {
        assert.ok(db >= -12 && db <= 12, `Preset ${presetName} band ${db} out of range`);
      }
    }
    assert.equal(detectMatchingEqPreset([1, 2, 3, 4, 5, 6, 7]), 'Custom');
  });

  await test('Dynamic 2D Tone filter math distinguishes Broad vs Focused spread and bounds warmth/midrange', () => {
    const broadWarm = computeDynamicToneFilterSpec(-10, 6, 'broad');
    const focusedBright = computeDynamicToneFilterSpec(10, -8, 'focused');

    assert.ok(broadWarm.lowShelfGainDb > 0, 'Warm (-10) boosts low shelf');
    assert.ok(broadWarm.highShelfGainDb < 0, 'Warm (-10) attenuates high shelf');
    assert.ok(broadWarm.midGainDb > 0, 'Positive midrange pushes vocal/mid peak');
    assert.ok(focusedBright.lowShelfGainDb < 0, 'Bright (+10) cuts low shelf');
    assert.ok(focusedBright.highShelfGainDb > 0, 'Bright (+10) boosts high shelf');
    assert.ok(focusedBright.midQ > broadWarm.midQ, 'Focused spread sharpens peaking Q over Broad');
  });

  await test('Headroom preamp & non-clipping L/R stereo balance attenuate cleanly', () => {
    assert.equal(computeHeadroomPreampDb([0, -2, 0, -4, 0, 0, 0], 0), 0);
    const preamp = computeHeadroomPreampDb([8, 4, 0, 0, 0, 0, 0], 4);
    assert.ok(preamp < -5 && preamp >= -12, `Expected negative headroom compensation, got ${preamp}`);

    assert.deepEqual(computeStereoBalanceGains(0), { leftGain: 1, rightGain: 1 });
    assert.deepEqual(computeStereoBalanceGains(-0.5), { leftGain: 1, rightGain: 0.5 });
    assert.deepEqual(computeStereoBalanceGains(0.25), { leftGain: 0.75, rightGain: 1 });
  });

  await test('Skip Silence compatibility gating, bit-perfect labels, and Automix thread mapping', () => {
    assert.equal(isSkipSilenceCompatible('pcm16', 'off', 'android').compatible, true);
    assert.equal(isSkipSilenceCompatible('float32', 'off', 'android').compatible, false);
    assert.match(isSkipSilenceCompatible('float32', 'off', 'android').reason || '', /32-bit float/);
    assert.equal(isSkipSilenceCompatible('float32', 'off', 'web').compatible, true);
    assert.equal(isSkipSilenceCompatible('pcm16', 'usb_direct', 'android').compatible, false);
    assert.match(isSkipSilenceCompatible('pcm16', 'usb_direct', 'web').reason || '', /Bit-perfect/);

    assert.equal(getBitPerfectModeLabel('off'), 'Off');
    assert.equal(getBitPerfectModeLabel('usb_direct'), 'USB DAC (direct driver)');
    assert.equal(getBitPerfectModeLabel('aaudio_exclusive'), 'Built-in DAC (AAudio exclusive)');
    assert.equal(getBitPerfectModeLabel('android14_usb'), 'USB DAC');

    assert.equal(getAutomixThreadCount('efficient'), 1);
    assert.equal(getAutomixThreadCount('balanced'), 2);
    assert.equal(getAutomixThreadCount('performance'), 4);
  });

  await test('BS.1770 LUFS measurement, ReplayGain clamping, and silence interval detection', () => {
    const sampleRate = 44100;
    const loudSine = generateSine(1000, 0.5, 2.0, sampleRate);
    const quietSine = generateSine(1000, 0.05, 2.0, sampleRate);

    const loudRes = computeIntegratedLufs([loudSine, loudSine], sampleRate);
    const quietRes = computeIntegratedLufs([quietSine, quietSine], sampleRate);

    assert.ok(loudRes.integratedLufs > quietRes.integratedLufs + 15, 'Louder sine measures higher LUFS');
    assert.ok(computeReplayGainDb(loudRes.integratedLufs) < 0, 'Loud signal receives negative ReplayGain trim');
    assert.equal(computeReplayGainDb(-40), 8, 'Very quiet tracks clamp ReplayGain boost safely to +8 dB');

    // Construct tone (1.0s) -> silence (0.6s) -> tone (1.0s)
    const seg1 = generateSine(440, 0.3, 1.0, sampleRate);
    const gap = new Float32Array(Math.round(0.6 * sampleRate));
    const seg2 = generateSine(440, 0.3, 1.0, sampleRate);
    const combined = new Float32Array(seg1.length + gap.length + seg2.length);
    combined.set(seg1, 0);
    combined.set(gap, seg1.length);
    combined.set(seg2, seg1.length + gap.length);

    const silences = detectSilentSegments([combined], sampleRate, -46, 0.25);
    assert.equal(silences.length, 1);
    assert.ok(silences[0].startSec >= 0.95 && silences[0].startSec <= 1.1);
    assert.ok(silences[0].durationSec >= 0.45 && silences[0].durationSec <= 0.65);
  });

  await test('AutoMix signal analyzer detects periodic 120 BPM pulses & plans transition', () => {
    const sampleRate = 22050;
    const durationSec = 16;
    const pcm = new Float32Array(sampleRate * durationSec);
    // Inject strong periodic beats every 0.5s (120 BPM) for first 12s, gentle fade outro for 4s
    for (let beatIdx = 0; beatIdx < 24; beatIdx++) {
      const startSample = Math.round(beatIdx * 0.5 * sampleRate);
      for (let k = 0; k < Math.round(0.08 * sampleRate); k++) {
        if (startSample + k < pcm.length) {
          const env = 1 - k / (0.08 * sampleRate);
          pcm[startSample + k] = 0.7 * env * Math.sin((2 * Math.PI * 110 * k) / sampleRate);
        }
      }
    }

    const analysis = analyzeAudioBufferForAutomix([pcm], sampleRate, DEFAULT_AUTOMIX_MODEL_WEIGHTS);
    assert.ok(analysis.durationSec >= 15.9);
    assert.ok(analysis.bpm >= 112 && analysis.bpm <= 128, `Expected ~120 BPM, got ${analysis.bpm}`);

    const plan = planAutomixTransition(analysis, null, 4);
    assert.ok(plan.triggerAtRemainingSec >= 2.5 && plan.triggerAtRemainingSec <= 10);
    assert.ok(plan.crossfadeDurationSec >= 2.5 && plan.crossfadeDurationSec <= 10);
  });

  await test('Device audio preferences remain local-only & normalization enforces bounds + skipSilence gating', () => {
    assert.equal(formatStorageBytes(0), '0 B');
    assert.equal(formatStorageBytes(512), '512 B');
    assert.equal(formatStorageBytes(2048), '2.0 KB');
    assert.equal(formatStorageBytes(5 * 1024 * 1024), '5.0 MB');

    for (const hwKey of [
      'outputPrecision',
      'bitPerfectMode',
      'eqBands',
      'automixPerformance',
      'dynamicToneWarmth',
      'stereoBalance',
    ]) {
      assert.ok(
        !ACCOUNT_SCOPED_PREF_KEYS.includes(hwKey as keyof typeof DEFAULT_PREFERENCES),
        `${hwKey} must not be account/cloud scoped`
      );
    }

    const deviceAndAccountPrefs = {
      ...DEFAULT_PREFERENCES,
      outputPrecision: 'pcm16' as const,
      bitPerfectMode: 'usb_direct' as const,
      eqBands: [1, 2, 3, 4, 5, 6, 7],
      automixPerformance: 'performance' as const,
      activeAccountName: 'Test Account',
      cloudSyncEnabled: false,
    };
    const strippedForDevice = stripAccountScopedPreferences(deviceAndAccountPrefs);
    assert.equal(strippedForDevice.outputPrecision, 'pcm16');
    assert.equal(strippedForDevice.bitPerfectMode, 'usb_direct');
    assert.equal(strippedForDevice.automixPerformance, 'performance');
    assert.equal(strippedForDevice.cloudSyncEnabled, DEFAULT_PREFERENCES.cloudSyncEnabled);
    assert.equal((strippedForDevice as unknown as Record<string, unknown>).activeAccountName, undefined);

    const normBitPerfect = normalizePreferencesShape({
      outputPrecision: 'float32',
      bitPerfectMode: 'usb_direct',
      skipSilenceEnabled: true,
      eqBands: [4, 2, 0, -2, 4],
    });
    assert.equal(normBitPerfect.skipSilenceEnabled, false, 'Skip silence must disable when bit-perfect mode is active');
    assert.equal(normBitPerfect.eqBands.length, 7, 'Legacy 5-band EQ migrates to 7 bands');

    const normWebFloat = normalizePreferencesShape({
      outputPrecision: 'float32',
      bitPerfectMode: 'off',
      skipSilenceEnabled: true,
    });
    assert.equal(normWebFloat.skipSilenceEnabled, true, 'Skip silence persists on Web float32 when bit-perfect is off');

    const normPcm16 = normalizePreferencesShape({
      outputPrecision: 'pcm16',
      bitPerfectMode: 'off',
      skipSilenceEnabled: true,
    });
    assert.equal(normPcm16.skipSilenceEnabled, true, 'Skip silence remains enabled on 16-bit PCM');
  });

  console.log(`\nAll ${passed} audio playback & DSP verification tests passed.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
