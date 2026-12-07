export type RgbTuple = [number, number, number];

export interface AtmosphericPalette {
  rgb: RgbTuple;
  secondaryRgb: RgbTuple;
  mid: string;
  midRgba: (alpha: number) => string;
  deep: string;
  deepRgba: (alpha: number) => string;
  headerRgba: (alpha: number) => string;
  secondaryGlowRgba: (alpha: number) => string;
  accentTint: string;
  pageGradient: string;
  sheetGradient: string;
  sheetBgColor: string;
  highlightColor: string;
  signatureColor: string;
  signatureShadow: string;
  signatureDropShadow: string;
}

function clampChannel(value: number, min = 0, max = 255): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function boostChromaBalance(rgb: RgbTuple): RgbTuple {
  const [r, g, b] = rgb;
  const avg = (r + g + b) / 3;
  const factor = 1.12;
  return [
    clampChannel(avg + (r - avg) * factor, 15, 242),
    clampChannel(avg + (g - avg) * factor, 15, 242),
    clampChannel(avg + (b - avg) * factor, 18, 245),
  ];
}

/**
 * Unified atmospheric palette curve shared by Artist Profile, Album Details,
 * Now Playing, Synced Lyrics, and ambient backdrops with zero hard boundaries.
 */
export function computeAtmosphericPalette(
  rawRgb: RgbTuple,
  rawSecondaryRgb?: RgbTuple
): AtmosphericPalette {
  const [r, g, b] = boostChromaBalance(rawRgb);
  const [srRaw, sgRaw, sbRaw] = rawSecondaryRgb
    ? boostChromaBalance(rawSecondaryRgb)
    : [
        clampChannel(r * 0.88 + 12),
        clampChannel(g * 0.9 + 12),
        clampChannel(b * 1.04 + 16),
      ];

  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  // Rich atmospheric mid-surface that anchors seamlessly without harsh blue/brown cutoffs
  const midTarget = 68;
  const midScale = lum > 10 ? Math.min(1.24, Math.max(0.32, midTarget / lum)) : 0.58;
  const mr = clampChannel(r * midScale * 0.82 + 10, 24, 128);
  const mg = clampChannel(g * midScale * 0.82 + 10, 24, 128);
  const mb = clampChannel(b * midScale * 0.85 + 14, 28, 138);

  // Velvety deep base for bottom continuity
  const dr = clampChannel(mr * 0.38 + 3, 10, 52);
  const dg = clampChannel(mg * 0.38 + 3, 10, 52);
  const db = clampChannel(mb * 0.42 + 6, 12, 60);

  // Sticky header tone
  const hr = clampChannel(mr * 0.42 + 5, 12, 58);
  const hg = clampChannel(mg * 0.42 + 5, 12, 58);
  const hb = clampChannel(mb * 0.46 + 8, 15, 66);

  // Supporting ambient glow tone
  const gr = clampChannel(srRaw * midScale * 0.9 + 12, 32, 148);
  const gg = clampChannel(sgRaw * midScale * 0.9 + 12, 32, 148);
  const gb = clampChannel(sbRaw * midScale * 0.94 + 16, 36, 158);

  // Accent highlight
  const ar = clampChannel(r * 0.42 + 182, 165, 255);
  const ag = clampChannel(g * 0.4 + 162, 155, 255);
  const ab = clampChannel(b * 0.4 + 155, 150, 255);

  // Artist signature tint
  const sigR = clampChannel(255 * 0.84 + Math.min(255, Math.max(96, r)) * 0.16);
  const sigG = clampChannel(255 * 0.84 + Math.min(255, Math.max(96, g)) * 0.16);
  const sigB = clampChannel(255 * 0.84 + Math.min(255, Math.max(96, b)) * 0.16);

  const mid = `rgb(${mr}, ${mg}, ${mb})`;
  const midRgba = (alpha: number) => `rgba(${mr}, ${mg}, ${mb}, ${alpha})`;
  const deep = `rgb(${dr}, ${dg}, ${db})`;
  const deepRgba = (alpha: number) => `rgba(${dr}, ${dg}, ${db}, ${alpha})`;
  const headerRgba = (alpha: number) => `rgba(${hr}, ${hg}, ${hb}, ${alpha})`;
  const secondaryGlowRgba = (alpha: number) => `rgba(${gr}, ${gg}, ${gb}, ${alpha})`;

  return {
    rgb: [r, g, b],
    secondaryRgb: [gr, gg, gb],
    mid,
    midRgba,
    deep,
    deepRgba,
    headerRgba,
    secondaryGlowRgba,
    accentTint: `rgb(${ar}, ${ag}, ${ab})`,
    pageGradient: `linear-gradient(180deg, ${mid} 0%, ${midRgba(0.88)} 520px, ${deepRgba(0.96)} 1040px, ${deep} 100%)`,
    sheetGradient: `linear-gradient(180deg, rgba(${hr + 10}, ${hg + 10}, ${hb + 12}, 0.94) 0%, rgba(${dr}, ${dg}, ${db}, 0.98) 100%)`,
    sheetBgColor: `rgba(${hr}, ${hg}, ${hb}, 0.94)`,
    highlightColor: `rgb(${ar}, ${ag}, ${ab})`,
    signatureColor: `rgba(${sigR}, ${sigG}, ${sigB}, 0.9)`,
    signatureShadow: `0 2px 18px rgba(${dr}, ${dg}, ${db}, 0.65), 0 1px 4px rgba(0, 0, 0, 0.32)`,
    signatureDropShadow: `0 2px 16px rgba(${dr}, ${dg}, ${db}, 0.68)`,
  };
}
