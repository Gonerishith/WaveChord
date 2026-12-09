import type React from 'react';
import { hslToRgb, rgbToHsl } from './colorExtract';

export type RgbTuple = [number, number, number];

export interface AtmosphericPalette {
  rgb: RgbTuple;
  secondaryRgb: RgbTuple;
  bottomRgb: RgbTuple;
  mid: string;
  midRgba: (alpha: number) => string;
  deep: string;
  deepRgba: (alpha: number) => string;
  abyss: string;
  abyssRgba: (alpha: number) => string;
  headerRgba: (alpha: number) => string;
  secondaryGlowRgba: (alpha: number) => string;
  accentTint: string;
  pageGradient: string;
  nowPlayingScrimGradient: string;
  heroReadabilityScrimGradient: string;
  sheetGradient: string;
  sheetBgColor: string;
  highlightColor: string;
  signatureColor: string;
  signatureShadow: string;
  signatureDropShadow: string;
  glassControlStyle: React.CSSProperties;
  glassSurfaceStyle: React.CSSProperties;
}

function clampChannel(value: number, min = 0, max = 255): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const k = Math.max(0, Math.min(1, t));
  return [
    clampChannel(a[0] + (b[0] - a[0]) * k),
    clampChannel(a[1] + (b[1] - a[1]) * k),
    clampChannel(a[2] + (b[2] - a[2]) * k),
  ];
}

function toRgba(rgb: RgbTuple, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Number(alpha.toFixed(3))})`;
}

/**
 * Calibrate a color into a rich, luminous dark atmospheric tone without
 * collapsing golden/warm hues into olive-brown mud or cool tones into dead grey.
 */
function calibrateAtmosphericTone(
  rawRgb: RgbTuple,
  targetLightness: number,
  chromaMultiplier: number
): RgbTuple {
  const [h, s, l] = rgbToHsl(rawRgb[0], rawRgb[1], rawRgb[2]);
  if (s < 0.08) {
    // Sleek neutral charcoal-slate
    const neutralL = Math.max(0.06, Math.min(0.32, targetLightness * 0.92));
    return hslToRgb(h, s * 0.7, neutralL);
  }

  // Gently preserve warm amber/orange/red richness at lower lightness so it looks burnished, not muddy
  const isWarmGold = h >= 20 && h <= 62;
  const shiftedHue = isWarmGold && targetLightness < 0.28 ? Math.max(18, h - 5) : h;
  const nextS = Math.min(0.86, Math.max(isWarmGold ? 0.42 : 0.24, s * chromaMultiplier));
  const blendedL = l * 0.16 + targetLightness * 0.84;
  const nextL = Math.max(0.065, Math.min(0.42, blendedL));
  return hslToRgb(shiftedHue, nextS, nextL);
}

/**
 * Shared reusable glassmorphic inline style tokens tinted subtly by the active artwork.
 */
export function buildGlassControlStyle(rgb: RgbTuple): React.CSSProperties {
  return {
    backgroundImage: [
      'radial-gradient(125% 100% at 18% 6%, rgba(255, 255, 255, 0.22) 0%, transparent 54%)',
      `radial-gradient(130% 115% at 84% 94%, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.32) 0%, transparent 66%)`,
      `linear-gradient(180deg, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.22) 0%, rgba(12, 12, 16, 0.58) 54%, rgba(8, 8, 12, 0.68) 100%)`,
    ].join(', '),
    borderColor: 'rgba(255, 255, 255, 0.18)',
    boxShadow:
      '0 10px 28px -6px rgba(0, 0, 0, 0.46), inset 0 1px 0.5px 0 rgba(255, 255, 255, 0.34), inset 0 -1px 1px 0 rgba(255, 255, 255, 0.08)',
  };
}

export function buildGlassSurfaceStyle(rgb: RgbTuple, secondaryRgb: RgbTuple): React.CSSProperties {
  return {
    backgroundImage: [
      `radial-gradient(135% 120% at 10% 0%, rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.18) 0%, transparent 62%)`,
      `radial-gradient(120% 110% at 92% 100%, rgba(${secondaryRgb[0]}, ${secondaryRgb[1]}, ${secondaryRgb[2]}, 0.14) 0%, transparent 60%)`,
      'linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.065) 100%)',
    ].join(', '),
    borderColor: 'rgba(255, 255, 255, 0.15)',
    boxShadow:
      '0 18px 42px -14px rgba(0, 0, 0, 0.38), inset 0 1px 0 0 rgba(255, 255, 255, 0.2)',
  };
}

/**
 * Unified atmospheric palette curve shared by Now Playing, Album Details,
 * Artist Profile, Synced Lyrics, and ambient backdrops with zero hard boundaries.
 */
export function computeAtmosphericPalette(
  rawRgb: RgbTuple,
  rawSecondaryRgb?: RgbTuple,
  rawBottomRgb?: RgbTuple
): AtmosphericPalette {
  const [r, g, b] = rawRgb;
  const secondaryInput: RgbTuple = rawSecondaryRgb || [
    clampChannel(r * 0.88 + 12),
    clampChannel(g * 0.9 + 12),
    clampChannel(b * 1.05 + 16),
  ];
  const bottomInput: RgbTuple = rawBottomRgb ? mixRgb(rawRgb, rawBottomRgb, 0.62) : rawRgb;

  // Calibrated multi-depth atmospheric stops (prevents grey dead bands & muddy yellow-brown)
  const midTuple = calibrateAtmosphericTone(bottomInput, 0.26, 1.06);
  const deepTuple = calibrateAtmosphericTone(mixRgb(bottomInput, rawRgb, 0.45), 0.145, 0.96);
  const abyssTuple = calibrateAtmosphericTone(rawRgb, 0.085, 0.88);
  const headerTuple = calibrateAtmosphericTone(bottomInput, 0.17, 0.95);
  const glowTuple = calibrateAtmosphericTone(secondaryInput, 0.33, 1.15);

  const [mr, mg, mb] = midTuple;
  const [dr, dg, db] = deepTuple;
  const [abr, abg, abb] = abyssTuple;
  const [hr, hg, hb] = headerTuple;
  const [gr, gg, gb] = glowTuple;

  // Multi-stop smooth transitions eliminating gradient banding
  const stop1 = mixRgb(midTuple, deepTuple, 0.22);
  const stop2 = mixRgb(midTuple, deepTuple, 0.56);
  const stop3 = mixRgb(deepTuple, abyssTuple, 0.42);

  // Accent highlight
  const ar = clampChannel(r * 0.44 + 178, 165, 255);
  const ag = clampChannel(g * 0.42 + 160, 155, 255);
  const ab = clampChannel(b * 0.42 + 155, 150, 255);

  // Artist signature tint
  const sigR = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, r)) * 0.14);
  const sigG = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, g)) * 0.14);
  const sigB = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, b)) * 0.14);

  const mid = `rgb(${mr}, ${mg}, ${mb})`;
  const midRgba = (alpha: number) => toRgba(midTuple, alpha);
  const deep = `rgb(${dr}, ${dg}, ${db})`;
  const deepRgba = (alpha: number) => toRgba(deepTuple, alpha);
  const abyss = `rgb(${abr}, ${abg}, ${abb})`;
  const abyssRgba = (alpha: number) => toRgba(abyssTuple, alpha);
  const headerRgba = (alpha: number) => toRgba(headerTuple, alpha);
  const secondaryGlowRgba = (alpha: number) => toRgba(glowTuple, alpha);

  // Seamless full-page multi-stop gradient (Artist Profile & Album Details)
  const pageGradient = [
    `linear-gradient(180deg`,
    `${mid} 0%`,
    `${toRgba(stop1, 0.96)} 260px`,
    `${toRgba(stop2, 0.96)} 520px`,
    `${deep} 820px`,
    `${toRgba(stop3, 0.98)} 1180px`,
    `${abyss} 100%)`,
  ].join(', ');

  // Continuous full-height scrim for Now Playing (0% -> 100% with zero horizontal seams)
  const nowPlayingScrimGradient = [
    `radial-gradient(120% 56% at 50% 62%, ${toRgba(midTuple, 0.24)} 0%, transparent 72%)`,
    `linear-gradient(180deg, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0) 14%, rgba(0, 0, 0, 0) 34%, ${toRgba(midTuple, 0.18)} 46%, ${toRgba(deepTuple, 0.56)} 60%, ${toRgba(deepTuple, 0.84)} 74%, ${toRgba(abyssTuple, 0.95)} 90%, ${abyss} 100%)`,
  ].join(', ');

  // Continuous full-page readability gradient over hero blur (zero hard cutoff at hero bottom)
  const heroReadabilityScrimGradient = [
    `radial-gradient(110% 420px at 50% 340px, ${toRgba(midTuple, 0.26)} 0%, transparent 72%)`,
    `linear-gradient(180deg, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0.04) 150px, transparent 250px, ${toRgba(midTuple, 0.24)} 360px, ${toRgba(midTuple, 0.54)} 450px, ${toRgba(deepTuple, 0.68)} 640px, ${toRgba(deepTuple, 0.86)} 940px, ${abyssRgba(0.96)} 1360px, ${abyss} 100%)`,
  ].join(', ');

  return {
    rgb: [r, g, b],
    secondaryRgb: glowTuple,
    bottomRgb: midTuple,
    mid,
    midRgba,
    deep,
    deepRgba,
    abyss,
    abyssRgba,
    headerRgba,
    secondaryGlowRgba,
    accentTint: `rgb(${ar}, ${ag}, ${ab})`,
    pageGradient,
    nowPlayingScrimGradient,
    heroReadabilityScrimGradient,
    sheetGradient: `linear-gradient(180deg, rgba(${Math.min(255, hr + 12)}, ${Math.min(255, hg + 12)}, ${Math.min(255, hb + 14)}, 0.94) 0%, rgba(${abr}, ${abg}, ${abb}, 0.98) 100%)`,
    sheetBgColor: `rgba(${hr}, ${hg}, ${hb}, 0.94)`,
    highlightColor: `rgb(${ar}, ${ag}, ${ab})`,
    signatureColor: `rgba(${sigR}, ${sigG}, ${sigB}, 0.92)`,
    signatureShadow: `0 2px 20px rgba(${abr}, ${abg}, ${abb}, 0.72), 0 1px 6px rgba(0, 0, 0, 0.38)`,
    signatureDropShadow: `0 2px 18px rgba(${abr}, ${abg}, ${abb}, 0.72)`,
    glassControlStyle: buildGlassControlStyle(midTuple),
    glassSurfaceStyle: buildGlassSurfaceStyle(midTuple, glowTuple),
  };
}
