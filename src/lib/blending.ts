import type React from 'react';
import { hslToRgb, rgbToHsl } from './colorExtract';

export type RgbTuple = [number, number, number];

export interface AtmosphericPalette {
  rgb: RgbTuple;
  secondaryRgb: RgbTuple;
  bottomRgb: RgbTuple;
  edgeRgb?: RgbTuple;
  dominantRgb?: RgbTuple;
  accentRgb?: RgbTuple;
  isNeutral?: boolean;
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

export interface AtmosphericPaletteOptions {
  /** 'page' builds the EDGE -> DOMINANT -> DARK ACCENT -> PAGE BG gradient for Artist & Album pages. */
  mode?: 'default' | 'page';
  /** Explicitly keep truly grayscale covers strictly neutral without inventing a tint. */
  isNeutral?: boolean;
}

/**
 * Smooth 7-stop cubic ease-out alpha mask so hero artwork dissolves completely
 * into the underlying page backdrop before reaching its bottom edge (zero hard seam).
 */
export const HERO_DISSOLVE_MASK_GRADIENT =
  'linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 1) 34%, rgba(0, 0, 0, 0.88) 48%, rgba(0, 0, 0, 0.64) 62%, rgba(0, 0, 0, 0.36) 75%, rgba(0, 0, 0, 0.14) 86%, rgba(0, 0, 0, 0.03) 94%, rgba(0, 0, 0, 0) 100%)';

const PAGE_BG_RGB: RgbTuple = [11, 12, 16];
const NEUTRAL_PAGE_BG_RGB: RgbTuple = [11, 11, 11];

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

function toRgb(rgb: RgbTuple): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function toRgba(rgb: RgbTuple, alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Number(alpha.toFixed(3))})`;
}

/**
 * WCAG 2.1 relative luminance for sRGB channels in [0..255].
 */
export function relativeLuminance([r, g, b]: RgbTuple): number {
  const toLinear = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * WCAG 2.1 contrast ratio of pure white text (#ffffff) on the given background RGB.
 */
export function contrastRatioWithWhite(rgb: RgbTuple): number {
  return 1.05 / (relativeLuminance(rgb) + 0.05);
}

/**
 * Adjust ONLY lightness (never desaturate) while locking pure grayscale to s = 0.
 */
function adjustLightnessOnly(rawRgb: RgbTuple, nextL: number, isNeutral: boolean): RgbTuple {
  const [h, s] = rgbToHsl(rawRgb[0], rawRgb[1], rawRgb[2]);
  const clampedL = Math.max(0.05, Math.min(0.95, nextL));
  if (isNeutral) {
    const v = Math.round(clampedL * 255);
    return [v, v, v];
  }
  return hslToRgb(h, s, clampedL);
}

/**
 * Guarantee readable white text (WCAG AA >= 4.5:1) by lowering ONLY lightness if contrast fails.
 * Preserves exact hue and saturation; returns the original RGB untouched when contrast already passes.
 */
export function ensureWhiteTextContrast(
  rgb: RgbTuple,
  minContrast = 4.5,
  isNeutral = false
): RgbTuple {
  if (isNeutral) {
    const avg = Math.round((rgb[0] + rgb[1] + rgb[2]) / 3);
    const neutralRgb: RgbTuple = [avg, avg, avg];
    if (contrastRatioWithWhite(neutralRgb) >= minContrast) {
      return neutralRgb;
    }
    let l = avg / 255;
    while (l > 0.05) {
      l = Math.max(0.05, l - 0.01);
      const v = Math.round(l * 255);
      const candidate: RgbTuple = [v, v, v];
      if (contrastRatioWithWhite(candidate) >= minContrast) {
        return candidate;
      }
    }
    return [13, 13, 13];
  }

  if (contrastRatioWithWhite(rgb) >= minContrast) {
    return rgb;
  }

  const [h, s, initialL] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  let l = initialL;
  while (l > 0.05) {
    l = Math.max(0.05, l - 0.01);
    const candidate = hslToRgb(h, s, l);
    if (contrastRatioWithWhite(candidate) >= minContrast) {
      return candidate;
    }
  }
  return hslToRgb(h, s, 0.05);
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
 * Page-mode atmospheric palette for Artist & Album views:
 * - Starts with the exact EDGE color (bottom 15% of artwork) where the hero image ends
 * - Transitions to a deeper version of DOMINANT (~25%-40% lightness, full real saturation)
 * - Moves to a very dark version of ACCENT (full real saturation, low lightness)
 * - Fades to the page background (#0b0c10) ONLY at the very bottom
 * - Preserves true grayscale with zero invented tint
 * - Verifies WCAG AA white-text contrast (>= 4.5:1) by lowering lightness ONLY if needed
 */
function computePageAtmosphericPalette(
  rawDominantRgb: RgbTuple,
  rawAccentRgb: RgbTuple | undefined,
  rawEdgeRgb: RgbTuple | undefined,
  explicitNeutral?: boolean
): AtmosphericPalette {
  const [r, g, b] = rawDominantRgb;
  const rawChroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const isNeutral = Boolean(explicitNeutral || rawChroma < 0.03);

  const edgeInput: RgbTuple = rawEdgeRgb || rawDominantRgb;
  const accentInput: RgbTuple =
    rawAccentRgb ||
    (isNeutral
      ? adjustLightnessOnly(rawDominantRgb, 0.15, true)
      : adjustLightnessOnly(rawDominantRgb, 0.17, false));

  // 1. EDGE: start with exact bottom-15% EDGE color; darken lightness slightly ONLY if white text fails 4.5:1
  const edgeTone = ensureWhiteTextContrast(edgeInput, 4.5, isNeutral);

  // 2. DOMINANT (main body of page): keep exact saturation, place lightness in ~25%-40% band, check 4.5:1 contrast
  const [, , domL] = rgbToHsl(rawDominantRgb[0], rawDominantRgb[1], rawDominantRgb[2]);
  let targetDomL: number;
  if (isNeutral) {
    targetDomL = Math.min(0.32, Math.max(0.25, domL));
  } else if (domL > 0.38) {
    targetDomL = Math.min(0.36, Math.max(0.26, domL * 0.64));
  } else if (domL >= 0.25) {
    targetDomL = Math.max(0.25, domL * 0.9);
  } else {
    // Keep very dark colors (e.g. deep navy) visibly rich in the 25%-30% band rather than crushing to black
    targetDomL = Math.min(0.28, Math.max(0.25, domL + 0.08));
  }
  const dominantTone = ensureWhiteTextContrast(
    adjustLightnessOnly(rawDominantRgb, targetDomL, isNeutral),
    4.5,
    isNeutral
  );

  // 3. ACCENT: very dark rich version of ACCENT keeping exact real saturation (low lightness only)
  const [, , accL] = rgbToHsl(accentInput[0], accentInput[1], accentInput[2]);
  const targetAccL = isNeutral ? 0.14 : Math.max(0.14, Math.min(0.2, accL * 0.36));
  const accentTone = ensureWhiteTextContrast(
    adjustLightnessOnly(accentInput, targetAccL, isNeutral),
    4.5,
    isNeutral
  );

  // 4. PAGE BOTTOM: deep dark page background ONLY at the very bottom of the page
  const pageBottomTone: RgbTuple = isNeutral ? NEUTRAL_PAGE_BG_RGB : PAGE_BG_RGB;

  // Smooth multi-stop vertical gradient (no gray/black mixing until the final bottom section)
  const edgeToDom = mixRgb(edgeTone, dominantTone, 0.5);
  const domToAccent = mixRgb(dominantTone, accentTone, 0.5);
  const accentToBg = mixRgb(accentTone, pageBottomTone, 0.55);

  const pageGradient = [
    'linear-gradient(180deg',
    `${toRgb(edgeTone)} 0%`,
    `${toRgb(edgeTone)} 32%`,
    `${toRgb(edgeToDom)} 46%`,
    `${toRgb(dominantTone)} 58%`,
    `${toRgb(domToAccent)} 72%`,
    `${toRgb(accentTone)} 84%`,
    `${toRgb(accentToBg)} 93%`,
    `${toRgb(pageBottomTone)} 100%)`,
  ].join(', ');

  // Only a subtle top protection veil for floating nav controls — NEVER darkens or greys out the page gradient body
  const heroReadabilityScrimGradient =
    'linear-gradient(180deg, rgba(0, 0, 0, 0.16) 0%, rgba(0, 0, 0, 0.04) 10%, rgba(0, 0, 0, 0) 20%)';

  const mid = toRgb(edgeTone);
  const deep = toRgb(dominantTone);
  const abyss = toRgb(pageBottomTone);

  const ar = clampChannel(dominantTone[0] * 0.44 + 178, 165, 255);
  const ag = clampChannel(dominantTone[1] * 0.42 + 160, 155, 255);
  const ab = clampChannel(dominantTone[2] * 0.42 + 155, 150, 255);

  const sigR = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, dominantTone[0])) * 0.14);
  const sigG = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, dominantTone[1])) * 0.14);
  const sigB = clampChannel(255 * 0.86 + Math.min(255, Math.max(96, dominantTone[2])) * 0.14);

  const [hr, hg, hb] = dominantTone;
  const [abr, abg, abb] = pageBottomTone;

  return {
    rgb: dominantTone,
    secondaryRgb: accentTone,
    bottomRgb: edgeTone,
    edgeRgb: edgeTone,
    dominantRgb: dominantTone,
    accentRgb: accentTone,
    isNeutral,
    mid,
    midRgba: (alpha: number) => toRgba(edgeTone, alpha),
    deep,
    deepRgba: (alpha: number) => toRgba(dominantTone, alpha),
    abyss,
    abyssRgba: (alpha: number) => toRgba(pageBottomTone, alpha),
    headerRgba: (alpha: number) => toRgba(dominantTone, alpha),
    secondaryGlowRgba: (alpha: number) => toRgba(accentTone, alpha),
    accentTint: `rgb(${ar}, ${ag}, ${ab})`,
    pageGradient,
    nowPlayingScrimGradient: heroReadabilityScrimGradient,
    heroReadabilityScrimGradient,
    sheetGradient: `linear-gradient(180deg, rgba(${Math.min(255, hr + 12)}, ${Math.min(255, hg + 12)}, ${Math.min(255, hb + 14)}, 0.94) 0%, rgba(${abr}, ${abg}, ${abb}, 0.98) 100%)`,
    sheetBgColor: `rgba(${hr}, ${hg}, ${hb}, 0.94)`,
    highlightColor: `rgb(${ar}, ${ag}, ${ab})`,
    signatureColor: `rgba(${sigR}, ${sigG}, ${sigB}, 0.92)`,
    signatureShadow: `0 2px 20px rgba(${abr}, ${abg}, ${abb}, 0.72), 0 1px 6px rgba(0, 0, 0, 0.38)`,
    signatureDropShadow: `0 2px 18px rgba(${abr}, ${abg}, ${abb}, 0.72)`,
    glassControlStyle: buildGlassControlStyle(dominantTone),
    glassSurfaceStyle: buildGlassSurfaceStyle(dominantTone, accentTone),
  };
}

/**
 * Unified atmospheric palette curve shared by Now Playing, Album Details,
 * Artist Profile, Synced Lyrics, and ambient backdrops with zero hard boundaries.
 */
export function computeAtmosphericPalette(
  rawRgb: RgbTuple,
  rawSecondaryRgb?: RgbTuple,
  rawBottomRgb?: RgbTuple,
  options?: AtmosphericPaletteOptions
): AtmosphericPalette {
  if (options?.mode === 'page') {
    return computePageAtmosphericPalette(
      rawRgb,
      rawSecondaryRgb,
      rawBottomRgb,
      options.isNeutral
    );
  }

  const [r, g, b] = rawRgb;
  const isNeutral = Boolean(options?.isNeutral);

  const secondaryInput: RgbTuple =
    rawSecondaryRgb ||
    (isNeutral
      ? [clampChannel(r + 10), clampChannel(g + 10), clampChannel(b + 10)]
      : [
          clampChannel(r * 0.88 + 12),
          clampChannel(g * 0.9 + 12),
          clampChannel(b * 1.05 + 16),
        ]);
  const bottomInput: RgbTuple = rawBottomRgb ? mixRgb(rawRgb, rawBottomRgb, 0.62) : rawRgb;

  const midTuple = calibrateAtmosphericTone(bottomInput, 0.26, 1.06);
  const deepTuple = calibrateAtmosphericTone(mixRgb(bottomInput, rawRgb, 0.45), 0.145, 0.96);
  const abyssTuple = calibrateAtmosphericTone(rawRgb, 0.085, 0.88);
  const headerTuple = calibrateAtmosphericTone(bottomInput, 0.17, 0.95);
  const glowTuple = calibrateAtmosphericTone(secondaryInput, 0.33, 1.15);

  const [mr, mg, mb] = midTuple;
  const [dr, dg, db] = deepTuple;
  const [abr, abg, abb] = abyssTuple;
  const [hr, hg, hb] = headerTuple;

  // Multi-stop smooth transitions eliminating gradient banding
  const stop1 = mixRgb(midTuple, deepTuple, 0.2);
  const stop2 = mixRgb(midTuple, deepTuple, 0.52);
  const stop3 = mixRgb(deepTuple, abyssTuple, 0.36);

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

  // Seamless full-viewport multi-stop gradient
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
    isNeutral,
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
