export interface SilenceSegment {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface AutomixModelWeights {
  version: number;
  sha256?: string;
  onsetSubbandWeights: number[]; // bass, low-mid, high-mid, treble weights
  bpmRange: { min: number; max: number };
  silenceThresholdDbfs: number;
  targetLufs: number;
}

export interface AutomixTrackAnalysis {
  durationSec: number;
  integratedLufs: number;
  peakLinear: number;
  bpm: number;
  beatConfidence: number; // 0..1
  beatIntervalSec: number;
  firstBeatSec: number;
  introEndSec: number;
  outroStartSec: number;
  outroFadeDurationSec: number;
  silentSegments: SilenceSegment[];
}

export const DEFAULT_AUTOMIX_MODEL_WEIGHTS: AutomixModelWeights = {
  version: 1,
  onsetSubbandWeights: [0.44, 0.28, 0.18, 0.10],
  bpmRange: { min: 65, max: 185 },
  silenceThresholdDbfs: -46,
  targetLufs: -14,
};

/**
 * Computes approximate BS.1770 / EBU R128 integrated loudness (LUFS) with
 * -70 LUFS absolute gate and -10 LU relative gate over 400ms overlapping blocks.
 */
export function computeIntegratedLufs(
  channels: Float32Array[],
  sampleRate: number
): { integratedLufs: number; peakLinear: number } {
  if (channels.length === 0 || channels[0].length === 0 || sampleRate <= 0) {
    return { integratedLufs: -14, peakLinear: 0 };
  }

  const length = channels[0].length;
  const chCount = channels.length;
  const blockSamples = Math.max(256, Math.round(sampleRate * 0.4));
  const hopSamples = Math.max(128, Math.round(sampleRate * 0.1));

  // Simple 1st-order high-shelf pre-emphasis approximation for perceptual K-weighting
  let peakLinear = 0;
  const blockPowers: number[] = [];

  for (let start = 0; start < length; start += hopSamples) {
    const end = Math.min(length, start + blockSamples);
    const count = end - start;
    if (count < 64) break;

    let sumSq = 0;
    for (let c = 0; c < chCount; c++) {
      const data = channels[c];
      let prev = start > 0 ? data[start - 1] : 0;
      for (let i = start; i < end; i++) {
        const s = data[i];
        const abs = Math.abs(s);
        if (abs > peakLinear) peakLinear = abs;
        // Mild high-frequency weighting + DC blocking
        const weighted = s - 0.18 * prev;
        prev = s;
        sumSq += weighted * weighted;
      }
    }
    const meanPower = sumSq / (count * chCount);
    const blockLufs = meanPower > 1e-12 ? -0.691 + 10 * Math.log10(meanPower) : -120;
    if (blockLufs > -70) {
      blockPowers.push(meanPower);
    }
  }

  if (blockPowers.length === 0) {
    return { integratedLufs: -70, peakLinear };
  }

  const absMean = blockPowers.reduce((a, b) => a + b, 0) / blockPowers.length;
  const relativeThresholdLufs = -0.691 + 10 * Math.log10(Math.max(absMean, 1e-12)) - 10;
  const gated = blockPowers.filter(
    (p) => -0.691 + 10 * Math.log10(Math.max(p, 1e-12)) >= relativeThresholdLufs
  );
  const finalMean =
    (gated.length > 0 ? gated : blockPowers).reduce((a, b) => a + b, 0) /
    (gated.length > 0 ? gated.length : blockPowers.length);

  const lufs = Math.max(-70, Math.min(0, -0.691 + 10 * Math.log10(Math.max(finalMean, 1e-12))));
  return { integratedLufs: Number(lufs.toFixed(2)), peakLinear };
}

/**
 * Detects silent segments inside decoded PCM audio using 50ms RMS windows below thresholdDbfs.
 */
export function detectSilentSegments(
  channels: Float32Array[],
  sampleRate: number,
  thresholdDbfs = -46,
  minDurationSec = 0.25
): SilenceSegment[] {
  if (channels.length === 0 || channels[0].length === 0 || sampleRate <= 0) return [];
  const length = channels[0].length;
  const chCount = channels.length;
  const windowSamples = Math.max(128, Math.round(sampleRate * 0.05));
  const thresholdLinear = Math.pow(10, thresholdDbfs / 20);
  const thresholdSq = thresholdLinear * thresholdLinear;

  const segments: SilenceSegment[] = [];
  let silentStartSample: number | null = null;

  for (let i = 0; i < length; i += windowSamples) {
    const end = Math.min(length, i + windowSamples);
    const n = end - i;
    let sumSq = 0;
    for (let c = 0; c < chCount; c++) {
      const ch = channels[c];
      for (let s = i; s < end; s++) {
        const v = ch[s];
        sumSq += v * v;
      }
    }
    const meanSq = sumSq / (n * chCount);
    const isSilent = meanSq < thresholdSq;

    if (isSilent && silentStartSample === null) {
      silentStartSample = i;
    } else if (!isSilent && silentStartSample !== null) {
      const startSec = silentStartSample / sampleRate;
      const endSec = i / sampleRate;
      const dur = endSec - startSec;
      if (dur >= minDurationSec) {
        segments.push({
          startSec: Number(startSec.toFixed(3)),
          endSec: Number(endSec.toFixed(3)),
          durationSec: Number(dur.toFixed(3)),
        });
      }
      silentStartSample = null;
    }
  }

  if (silentStartSample !== null) {
    const startSec = silentStartSample / sampleRate;
    const endSec = length / sampleRate;
    const dur = endSec - startSec;
    if (dur >= minDurationSec) {
      segments.push({
        startSec: Number(startSec.toFixed(3)),
        endSec: Number(endSec.toFixed(3)),
        durationSec: Number(dur.toFixed(3)),
      });
    }
  }

  // Merge tiny gaps < 80ms between adjacent silences
  const merged: SilenceSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (prev && seg.startSec - prev.endSec < 0.08) {
      prev.endSec = seg.endSec;
      prev.durationSec = Number((prev.endSec - prev.startSec).toFixed(3));
    } else {
      merged.push({ ...seg });
    }
  }

  return merged;
}

/**
 * Pure PCM signal analyzer for AutoMix: computes BPM via energy-flux autocorrelation,
 * beat phase alignment, intro/outro energy phrase cues, LUFS loudness, and silence intervals.
 */
export function analyzeAudioBufferForAutomix(
  channels: Float32Array[],
  sampleRate: number,
  weights: AutomixModelWeights = DEFAULT_AUTOMIX_MODEL_WEIGHTS
): AutomixTrackAnalysis {
  const length = channels[0]?.length || 0;
  const durationSec = sampleRate > 0 ? length / sampleRate : 0;
  const { integratedLufs, peakLinear } = computeIntegratedLufs(channels, sampleRate);
  const silentSegments = detectSilentSegments(
    channels,
    sampleRate,
    weights.silenceThresholdDbfs,
    0.25
  );

  if (length === 0 || sampleRate <= 0 || durationSec < 1.5) {
    return {
      durationSec,
      integratedLufs,
      peakLinear,
      bpm: 120,
      beatConfidence: 0,
      beatIntervalSec: 0.5,
      firstBeatSec: 0,
      introEndSec: 0,
      outroStartSec: Math.max(0, durationSec - 4),
      outroFadeDurationSec: Math.min(4, durationSec),
      silentSegments,
    };
  }

  // Build mono mix at ~100 Hz frame envelope (10ms frames) with two-band energy onset flux
  const frameSamples = Math.max(64, Math.round(sampleRate * 0.01));
  const frameRate = sampleRate / frameSamples;
  const numFrames = Math.floor(length / frameSamples);
  const frameRms = new Float32Array(numFrames);
  const onsetEnv = new Float32Array(numFrames);

  let lpState = 0;
  const alphaLp = 0.08;
  let prevLowE = 0;
  let prevHighE = 0;
  const chCount = channels.length;
  const wLow = weights.onsetSubbandWeights[0] ?? 0.44;
  const wHigh = (weights.onsetSubbandWeights[1] ?? 0.28) + (weights.onsetSubbandWeights[2] ?? 0.18);

  for (let f = 0; f < numFrames; f++) {
    const start = f * frameSamples;
    let sumSq = 0;
    let lowSq = 0;
    let highSq = 0;
    for (let i = start; i < start + frameSamples; i++) {
      let mono = 0;
      for (let c = 0; c < chCount; c++) mono += channels[c][i];
      mono /= chCount;
      lpState += alphaLp * (mono - lpState);
      const hp = mono - lpState;
      sumSq += mono * mono;
      lowSq += lpState * lpState;
      highSq += hp * hp;
    }
    const rms = Math.sqrt(sumSq / frameSamples);
    frameRms[f] = rms;
    const lowE = Math.sqrt(lowSq / frameSamples);
    const highE = Math.sqrt(highSq / frameSamples);
    const flux = Math.max(0, lowE - prevLowE) * wLow + Math.max(0, highE - prevHighE) * wHigh;
    onsetEnv[f] = flux;
    prevLowE = lowE;
    prevHighE = highE;
  }

  // Autocorrelation over plausible BPM range
  const minBpm = weights.bpmRange?.min || 65;
  const maxBpm = weights.bpmRange?.max || 185;
  const minLag = Math.max(4, Math.floor((60 / maxBpm) * frameRate));
  const maxLag = Math.min(Math.floor(numFrames / 2), Math.ceil((60 / minBpm) * frameRate));

  let bestLag = Math.round((60 / 120) * frameRate);
  let bestScore = 0;
  let meanScore = 0;
  let lagCount = 0;

  // Use middle region up to 90s for stable tempo detection
  const analysisEnd = Math.min(numFrames, Math.round(90 * frameRate));
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < analysisEnd - lag; i++) {
      corr += onsetEnv[i] * onsetEnv[i + lag];
    }
    meanScore += corr;
    lagCount++;
    if (corr > bestScore) {
      bestScore = corr;
      bestLag = lag;
    }
  }

  const avgCorr = lagCount > 0 ? meanScore / lagCount : 0;
  const beatConfidence =
    bestScore > 0 && avgCorr > 0
      ? Math.max(0, Math.min(1, (bestScore / avgCorr - 1) / 2.2))
      : 0;
  let bpm = bestLag > 0 ? (60 * frameRate) / bestLag : 120;
  while (bpm < minBpm) bpm *= 2;
  while (bpm > maxBpm) bpm /= 2;
  bpm = Number(bpm.toFixed(1));
  const beatIntervalSec = 60 / bpm;

  // Estimate phase offset (first dominant beat inside first 4 seconds)
  const lagFrames = Math.max(1, Math.round(beatIntervalSec * frameRate));
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let phase = 0; phase < lagFrames; phase++) {
    let sum = 0;
    for (let pos = phase; pos < analysisEnd; pos += lagFrames) {
      sum += onsetEnv[pos];
    }
    if (sum > bestPhaseScore) {
      bestPhaseScore = sum;
      bestPhase = phase;
    }
  }
  const firstBeatSec = Number((bestPhase / frameRate).toFixed(3));

  // Intro/outro energy phrase detection
  let peakRms = 0;
  for (let f = 0; f < numFrames; f++) {
    if (frameRms[f] > peakRms) peakRms = frameRms[f];
  }
  const activeThreshold = peakRms * 0.24;

  let introEndFrame = 0;
  const maxIntroFrame = Math.min(numFrames - 1, Math.round(20 * frameRate));
  for (let f = 0; f < maxIntroFrame; f++) {
    if (frameRms[f] >= activeThreshold) {
      introEndFrame = f;
      break;
    }
  }

  let outroTailFrame = numFrames - 1;
  const minOutroFrame = Math.max(0, numFrames - Math.round(28 * frameRate));
  for (let f = numFrames - 1; f >= minOutroFrame; f--) {
    if (frameRms[f] >= activeThreshold) {
      outroTailFrame = f;
      break;
    }
  }

  const rawOutroSec = outroTailFrame / frameRate;
  const outroFadeDurationSec = Math.max(3, Math.min(8, Math.round((durationSec - rawOutroSec + 4) * 10) / 10));
  const outroStartSec = Number(Math.max(durationSec * 0.5, durationSec - outroFadeDurationSec).toFixed(2));

  return {
    durationSec: Number(durationSec.toFixed(2)),
    integratedLufs,
    peakLinear: Number(peakLinear.toFixed(4)),
    bpm,
    beatConfidence: Number(beatConfidence.toFixed(2)),
    beatIntervalSec: Number(beatIntervalSec.toFixed(4)),
    firstBeatSec,
    introEndSec: Number((introEndFrame / frameRate).toFixed(2)),
    outroStartSec,
    outroFadeDurationSec: Number(outroFadeDurationSec.toFixed(2)),
    silentSegments,
  };
}

export interface TransitionPlan {
  triggerAtRemainingSec: number;
  crossfadeDurationSec: number;
  incomingStartSec: number;
  beatAligned: boolean;
}

/**
 * Computes an AutoMix beat-aligned transition plan between outgoing and incoming track analyses.
 */
export function planAutomixTransition(
  outgoing: AutomixTrackAnalysis | null,
  incoming: AutomixTrackAnalysis | null,
  fallbackCrossfadeSec = 4
): TransitionPlan {
  if (!outgoing) {
    const safeFade = Math.max(2, Math.min(8, fallbackCrossfadeSec || 4));
    return {
      triggerAtRemainingSec: safeFade,
      crossfadeDurationSec: safeFade,
      incomingStartSec: 0,
      beatAligned: false,
    };
  }

  const remainingOutro = Math.max(2.5, Math.min(10, outgoing.durationSec - outgoing.outroStartSec));
  let duration = Math.max(3, Math.min(9, remainingOutro));
  let beatAligned = false;

  if (outgoing.beatConfidence >= 0.25 && outgoing.beatIntervalSec > 0.2) {
    // Snap transition length to whole bars/4-beat phrases
    const barSec = outgoing.beatIntervalSec * 4;
    const bars = Math.max(1, Math.min(4, Math.round(duration / barSec)));
    duration = Number(Math.max(2.5, Math.min(10, bars * barSec)).toFixed(2));
    beatAligned = true;
  }

  let incomingStartSec = 0;
  if (incoming && incoming.introEndSec > 0.4 && incoming.introEndSec < incoming.durationSec * 0.2) {
    incomingStartSec = incoming.introEndSec;
  }

  return {
    triggerAtRemainingSec: duration,
    crossfadeDurationSec: duration,
    incomingStartSec: Number(incomingStartSec.toFixed(2)),
    beatAligned,
  };
}
