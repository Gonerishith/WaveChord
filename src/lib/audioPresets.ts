import type {
  AutomixPerformanceMode,
  BitPerfectMode,
  DynamicToneSpread,
  EqMode,
  OutputPrecision,
} from '../types/music';

export const EQ_FREQUENCIES = [60, 150, 400, 1000, 2500, 6000, 14000] as const;
export const EQ_SHORT_LABELS = ['60', '150', '400', '1k', '2.5k', '6k', '14k'] as const;
export const EQ_LABELS = ['60 Hz', '150 Hz', '400 Hz', '1 kHz', '2.5 kHz', '6 kHz', '14 kHz'] as const;

export const EQ_BAND_MIN_DB = -12;
export const EQ_BAND_MAX_DB = 12;
export const EQ_BAND_STEP_DB = 0.5;

export const EQ_PRESET_NAMES = [
  'Flat',
  'Acoustic',
  'Bass boost',
  'Bass cut',
  'Vocal',
  'Treble boost',
  'Treble cut',
  'Loudness',
  'Spoken word',
  'Electronic',
  'Rock',
  'Hip-hop',
  'Jazz',
  'Classical',
  'Small speakers',
  'Late night',
  'Custom',
] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0],
  Acoustic: [2.5, 1.5, 0.5, 0, 1.5, 2.5, 2],
  'Bass boost': [6, 4.5, 2, 0, 0, 0, 0],
  'Bass cut': [-6, -4.5, -2, 0, 0, 0, 0],
  Vocal: [-2.5, -1, 1.5, 4, 3.5, 1.5, 0],
  'Treble boost': [0, 0, 0, 0.5, 2.5, 4.5, 6],
  'Treble cut': [0, 0, 0, -0.5, -2.5, -4.5, -6],
  Loudness: [4.5, 2.5, 0, -1, 0.5, 3, 4],
  'Spoken word': [-5, -2, 2, 4.5, 3.5, 1, -3],
  Electronic: [5, 3, 0.5, -1.5, 1.5, 3.5, 5],
  Rock: [4.5, 2.5, -1, 0, 2, 3.5, 4],
  'Hip-hop': [5.5, 4, 1, -1, 1, 2.5, 3.5],
  Jazz: [3, 1.5, 1, 1.5, -1, 2, 3],
  Classical: [3.5, 2, 0, 0.5, 1.5, 2.5, 3.5],
  'Small speakers': [4.5, 3, 1.5, 0, 1, 2, 1.5],
  'Late night': [2.5, 1, -1.5, -1, -0.5, -1.5, -2.5],
};

export function clampBandDb(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const clamped = Math.max(EQ_BAND_MIN_DB, Math.min(EQ_BAND_MAX_DB, val));
  return Math.round(clamped * 2) / 2;
}

export function migrateLegacyEqBands(bands?: unknown): number[] {
  if (!Array.isArray(bands) || bands.length === 0) {
    return [0, 0, 0, 0, 0, 0, 0];
  }
  const nums = bands.map((n) => clampBandDb(Number(n)));
  if (nums.length >= 7) {
    return nums.slice(0, 7);
  }
  if (nums.length === 5) {
    // Smoothly interpolate legacy 5-band [60, 230, 910, 3600, 14000] to 7-band [60, 150, 400, 1k, 2.5k, 6k, 14k]
    const [b60, b230, b910, b3600, b14k] = nums;
    return [
      b60,
      clampBandDb((b60 + b230) / 2),
      clampBandDb(b230 * 0.7 + b910 * 0.3),
      b910,
      clampBandDb((b910 + b3600) / 2),
      clampBandDb(b3600 * 0.75 + b14k * 0.25),
      b14k,
    ];
  }
  const padded = [...nums];
  while (padded.length < 7) padded.push(0);
  return padded.slice(0, 7);
}

/**
 * Matches 7-band EQ curves against named presets (within 0.05 dB) or returns 'Custom'.
 */
export function detectMatchingEqPreset(bands: number[]): string {
  const normalized = migrateLegacyEqBands(bands);
  for (const presetName of EQ_PRESET_NAMES) {
    if (presetName === 'Custom') continue;
    const curve = EQ_PRESETS[presetName];
    if (!curve || curve.length !== 7) continue;
    const matches = curve.every((val, idx) => Math.abs((normalized[idx] ?? 0) - val) < 0.05);
    if (matches) return presetName;
  }
  return 'Custom';
}

export function formatBandGainDb(db: number): string {
  const clean = clampBandDb(db);
  if (Object.is(clean, -0) || clean === 0) return '0';
  const text = Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
  return clean > 0 ? `+${text}` : text;
}

export interface DynamicToneFilterSpec {
  lowShelfFreqHz: number;
  lowShelfGainDb: number;
  lowShelfQ: number;
  midFreqHz: number;
  midGainDb: number;
  midQ: number;
  highShelfFreqHz: number;
  highShelfGainDb: number;
  highShelfQ: number;
}

/**
 * Computes real biquad filter targets for the Dynamic 2D Tone pad.
 * - warmth: -10 (warm/bassy) .. +10 (bright/airy)
 * - midrange: -10 (scooped) .. +10 (forward)
 * - spread: 'broad' widens filter Q; 'focused' concentrates bandwidth.
 */
export function computeDynamicToneFilterSpec(
  warmth: number,
  midrange: number,
  spread: DynamicToneSpread = 'broad'
): DynamicToneFilterSpec {
  const safeWarmth = Number.isFinite(warmth) ? Math.max(-10, Math.min(10, warmth)) : 0;
  const safeMid = Number.isFinite(midrange) ? Math.max(-10, Math.min(10, midrange)) : 0;
  const isBroad = spread !== 'focused';

  const shelfRangeDb = isBroad ? 7.5 : 9.0;
  const midRangeDb = isBroad ? 7.0 : 9.5;

  const tilt = (safeWarmth / 10) * shelfRangeDb;
  const lowShelfGainDb = -tilt * 0.85;
  const highShelfGainDb = tilt * 0.9;
  const midGainDb = (safeMid / 10) * midRangeDb;

  return {
    lowShelfFreqHz: isBroad ? 210 : 140,
    lowShelfGainDb,
    lowShelfQ: isBroad ? 0.55 : 0.95,
    midFreqHz: 950,
    midGainDb,
    midQ: isBroad ? 0.55 : 1.55,
    highShelfFreqHz: isBroad ? 4200 : 5800,
    highShelfGainDb,
    highShelfQ: isBroad ? 0.55 : 0.95,
  };
}

/**
 * Computes negative headroom preamp gain in dB so positive EQ / Dynamic Tone
 * boosts don't digitally clip before the limiter.
 */
export function computeHeadroomPreampDb(
  gains: number[],
  extraPositiveBoostDb = 0
): number {
  const maxBand = gains.reduce((acc, g) => Math.max(acc, Number.isFinite(g) ? g : 0), 0);
  const totalPositive = Math.max(0, maxBand + Math.max(0, extraPositiveBoostDb));
  if (totalPositive <= 0.5) return 0;
  return -Math.min(12, totalPositive * 0.65);
}

/**
 * Computes L/R balance gains in [0, 1] by attenuating the opposite channel,
 * preserving unity max level without digital clipping.
 */
export function computeStereoBalanceGains(balance: number): {
  leftGain: number;
  rightGain: number;
} {
  const clamped = Number.isFinite(balance) ? Math.max(-1, Math.min(1, balance)) : 0;
  if (Math.abs(clamped) < 0.005) {
    return { leftGain: 1, rightGain: 1 };
  }
  if (clamped < 0) {
    return {
      leftGain: 1,
      rightGain: Math.max(0, 1 + clamped),
    };
  }
  return {
    leftGain: Math.max(0, 1 - clamped),
    rightGain: 1,
  };
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

export function computeReplayGainDb(
  integratedLufs: number | null | undefined,
  targetLufs = -14
): number {
  if (typeof integratedLufs !== 'number' || !Number.isFinite(integratedLufs) || integratedLufs < -70) {
    return 0;
  }
  const delta = targetLufs - integratedLufs;
  return Math.max(-12, Math.min(8, delta));
}

export function getAutomixThreadCount(mode: AutomixPerformanceMode = 'balanced'): number {
  switch (mode) {
    case 'efficient':
      return 1;
    case 'performance':
      return 4;
    case 'balanced':
    default:
      return 2;
  }
}

export function isSkipSilenceCompatible(
  outputPrecision: OutputPrecision = 'float32',
  bitPerfectMode: BitPerfectMode = 'off',
  platform: 'android' | 'web' = 'web'
): { compatible: boolean; reason: string | null } {
  if (bitPerfectMode !== 'off') {
    return {
      compatible: false,
      reason: 'Unavailable in Bit-perfect mode',
    };
  }
  if (platform === 'android' && outputPrecision === 'float32') {
    return {
      compatible: false,
      reason: 'Unavailable on 32-bit float output',
    };
  }
  return {
    compatible: true,
    reason: null,
  };
}

export function getBitPerfectModeLabel(mode: BitPerfectMode = 'off'): string {
  switch (mode) {
    case 'usb_direct':
      return 'USB DAC (direct driver)';
    case 'aaudio_exclusive':
      return 'Built-in DAC (AAudio exclusive)';
    case 'android14_usb':
      return 'USB DAC';
    case 'off':
    default:
      return 'Off';
  }
}

export function getDefaultEqMode(raw?: unknown): EqMode {
  return raw === 'dynamic' ? 'dynamic' : 'manual';
}
