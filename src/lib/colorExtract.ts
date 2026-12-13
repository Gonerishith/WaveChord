export interface DynamicPalette {
  primary: string;
  secondary: string;
  rgb: [number, number, number];
  secondaryRgb?: [number, number, number];
  bottomRgb?: [number, number, number];
  /** Average color of the bottom 15% of the artwork where the hero dissolves */
  edgeRgb?: [number, number, number];
  /** Most vivid, frequent color group */
  dominantRgb?: [number, number, number];
  /** Second most vivid color group with a clearly distinct hue */
  accentRgb?: [number, number, number];
  isNeutral?: boolean;
  source?: 'cache' | 'direct' | 'proxy' | 'fallback';
}

export interface ExtractPaletteOptions {
  signal?: AbortSignal;
  /** Sample size in pixels (default 24 for legacy callers, 48 for page mode). */
  sampleSize?: number;
  /** Use 48x48 EDGE / DOMINANT / ACCENT palette extraction for Artist & Album pages. */
  preserveNeutral?: boolean;
  /** Return NEUTRAL_ARTWORK_PALETTE instead of a random colored fallback when extraction fails. */
  neutralFallback?: boolean;
  /** Retry remote HTTPS images via /api/img?url=... when direct CORS sampling fails. */
  useProxyFallback?: boolean;
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Neutral dark charcoal fallback used when artwork cannot be sampled (never a random warm/red color)
export const NEUTRAL_ARTWORK_PALETTE: DynamicPalette = {
  primary: 'rgb(52, 56, 64)',
  secondary: 'rgb(28, 31, 37)',
  rgb: [52, 56, 64],
  secondaryRgb: [68, 72, 82],
  bottomRgb: [38, 41, 48],
  edgeRgb: [38, 41, 48],
  dominantRgb: [52, 56, 64],
  accentRgb: [34, 37, 44],
  isNeutral: true,
  source: 'fallback',
};

const FALLBACK_PALETTES: DynamicPalette[] = [
  {
    primary: '#d97706',
    secondary: '#78350f',
    rgb: [217, 119, 6],
    secondaryRgb: [168, 92, 18],
    bottomRgb: [148, 86, 18],
  },
  {
    primary: '#be123c',
    secondary: '#4c0519',
    rgb: [190, 18, 60],
    secondaryRgb: [148, 28, 66],
    bottomRgb: [118, 18, 44],
  },
  {
    primary: '#1d4ed8',
    secondary: '#172554',
    rgb: [36, 86, 204],
    secondaryRgb: [64, 152, 232],
    bottomRgb: [32, 52, 118],
  },
  {
    primary: '#047857',
    secondary: '#064e3b',
    rgb: [14, 128, 92],
    secondaryRgb: [28, 172, 154],
    bottomRgb: [12, 84, 62],
  },
  {
    primary: '#6d28d9',
    secondary: '#2e1065',
    rgb: [114, 52, 212],
    secondaryRgb: [166, 86, 240],
    bottomRgb: [64, 32, 124],
  },
  {
    primary: '#0f766e',
    secondary: '#134e4a',
    rgb: [18, 122, 114],
    secondaryRgb: [58, 132, 224],
    bottomRgb: [18, 76, 82],
  },
];

const MAX_CACHE_ENTRIES = 220;
const paletteCache = new Map<string, DynamicPalette>();
const inflightExtractions = new Map<string, Promise<DynamicPalette>>();

function getApiBase(): string {
  try {
    const base =
      typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
        ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
        : '';
    return base;
  } catch {
    return '';
  }
}

function getCacheKey(imageUrl: string, preserveNeutral?: boolean): string {
  return preserveNeutral ? `page48::${imageUrl}` : imageUrl;
}

function setCachedPalette(key: string, palette: DynamicPalette) {
  if (paletteCache.has(key)) {
    paletteCache.delete(key);
  } else if (paletteCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = paletteCache.keys().next().value;
    if (oldestKey) paletteCache.delete(oldestKey);
  }
  paletteCache.set(key, palette);
}

/**
 * Downsample known artwork CDN URLs for rapid color sampling without altering full-res display artwork.
 */
function toFastColorSampleUrl(imageUrl: string): string {
  try {
    if (imageUrl.includes('saavncdn.com')) {
      return imageUrl.replace(/([_-])(500x500|1000x1000|150x150)\.(jpg|jpeg|png|webp)/i, '$1150x150.$3');
    }
    if (imageUrl.includes('mzstatic.com')) {
      return imageUrl.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)/i, '/100x100bb.$1');
    }
    if (imageUrl.includes('ytimg.com')) {
      return imageUrl.replace(/\/(maxresdefault|sddefault|hqdefault)\.(jpg|webp)/i, '/mqdefault.$1');
    }
    if (imageUrl.includes('googleusercontent.com') || imageUrl.includes('ggpht.com')) {
      return imageUrl.replace(/=w\d+-h\d+/i, '=w120-h120').replace(/=s\d+/i, '=s120');
    }
    if (imageUrl.includes('dzcdn.net')) {
      return imageUrl.replace(/\/(1000x1000|500x500|250x250)-/i, '/120x120-');
    }
  } catch {
    // Ignore malformed URLs and fall back to original URL
  }
  return imageUrl;
}

/**
 * Downsample known artwork CDN URLs for heavily blurred ambient backdrops (~180-300px).
 * Produces identical smooth visual diffusion at dramatically lower GPU texture bandwidth on mobile WebViews.
 */
export function toFastBackdropUrl(imageUrl: string | undefined): string | undefined {
  if (!imageUrl) return imageUrl;
  try {
    if (imageUrl.includes('saavncdn.com')) {
      return imageUrl.replace(/([_-])(500x500|1000x1000)\.(jpg|jpeg|png|webp)/i, '$1150x150.$3');
    }
    if (imageUrl.includes('mzstatic.com')) {
      return imageUrl.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)/i, '/200x200bb.$1');
    }
    if (imageUrl.includes('ytimg.com')) {
      return imageUrl.replace(/\/(maxresdefault|sddefault|hqdefault)\.(jpg|webp)/i, '/mqdefault.$1');
    }
    if (imageUrl.includes('googleusercontent.com') || imageUrl.includes('ggpht.com')) {
      return imageUrl.replace(/=w\d+-h\d+/i, '=w240-h240').replace(/=s\d+/i, '=s240');
    }
    if (imageUrl.includes('dzcdn.net')) {
      return imageUrl.replace(/\/(1000x1000|500x500)-/i, '/250x250-');
    }
  } catch {
    // Fall back to original URL
  }
  return imageUrl;
}

export function getCachedArtworkPalette(
  imageUrl: string | undefined,
  options?: { preserveNeutral?: boolean }
): DynamicPalette | null {
  if (!imageUrl) return null;
  const cached = paletteCache.get(getCacheKey(imageUrl, options?.preserveNeutral));
  return cached ? { ...cached, source: 'cache' } : null;
}

export function hashFallbackPalette(seed: string): DynamicPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length];
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s <= 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

function rgbChromaAndHsvSat(r: number, g: number, b: number): [number, number] {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const chroma = max - min;
  const hsvSat = max > 0 ? chroma / max : 0;
  return [chroma, hsvSat];
}

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

interface ColorBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  weightSum: number;
  count: number;
  hueSumX: number;
  hueSumY: number;
  satSum: number;
  chromaSum: number;
  lumSum: number;
}

function refineDominantRgb(r: number, g: number, b: number, preserveDepth = false): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  // Keep monochromatic covers sleek & neutral rather than tinting artificially
  if (s < 0.09) {
    const clampedL = Math.min(0.56, Math.max(0.24, l));
    return hslToRgb(h, s * 0.8, clampedL);
  }
  // Protect warm golden/amber hues from turning into olive/brown mud when darkened
  const isWarmAmber = h >= 22 && h <= 64;
  const minSat = isWarmAmber ? 0.44 : 0.32;
  const targetS = Math.min(0.88, Math.max(s * (isWarmAmber ? 1.18 : 1.12), s > 0.14 ? minSat : s));
  const targetL = preserveDepth
    ? Math.min(0.54, Math.max(0.22, l))
    : Math.min(0.58, Math.max(0.3, l));
  return hslToRgb(h, targetS, targetL);
}

/**
 * Dedicated 48x48 grouped palette extractor for Artist & Album pages.
 * Does NOT average the whole image for dominant/accent:
 * - EDGE: true average color of the bottom 15% of the image (where hero artwork fades out)
 * - DOMINANT: most vivid, frequent quantized color group (ignoring near-black & near-white)
 * - ACCENT: second most vivid color group with a clearly distinct hue (ignoring near-black & near-white)
 * - True grayscale images stay strictly neutral with zero invented tint.
 */
function extractPageEdgeDominantAccent(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  source?: 'direct' | 'proxy'
): DynamicPalette | null {
  const edgeStartY = Math.max(0, Math.floor(height * 0.85));

  let opaqueCount = 0;
  let edgeRSum = 0;
  let edgeGSum = 0;
  let edgeBSum = 0;
  let edgeCount = 0;

  let totalChromaSum = 0;
  let chromaticPixelCount = 0;
  let allLumSum = 0;

  const groups = new Map<number, ColorBucket>();

  for (let y = 0; y < height; y++) {
    const isBottomEdge = y >= edgeStartY;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 120) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      opaqueCount += 1;
      if (isBottomEdge) {
        edgeRSum += r;
        edgeGSum += g;
        edgeBSum += b;
        edgeCount += 1;
      }

      const [h, s, l] = rgbToHsl(r, g, b);
      const [chroma, hsvSat] = rgbChromaAndHsvSat(r, g, b);
      totalChromaSum += chroma;
      allLumSum += l;

      // Ignore near-black and near-white pixels when picking dominant & accent color groups
      const maxChan = Math.max(r, g, b);
      const minChan = Math.min(r, g, b);
      if (l < 0.08 || l > 0.92 || maxChan < 24 || minChan > 234) {
        continue;
      }

      // Only truly chromatic pixels enter vivid color groups (keeps muted teal/navy, excludes pure gray)
      const isChromatic = chroma >= 0.055 && hsvSat >= 0.11 && s >= 0.09;
      if (!isChromatic) {
        continue;
      }

      chromaticPixelCount += 1;

      // Quantize into 24 hue bins (15 deg each) x 2 lightness bands so dark navy and bright red/pink stay distinct
      const hueBin = Math.floor(h / 15) % 24;
      const lumBand = l < 0.45 ? 0 : 1;
      const groupKey = hueBin * 2 + lumBand;

      // Weight pixels by saturation so vivid pixels keep true chroma inside their group average
      const weight = 0.25 + Math.pow(s, 1.35) * 2.8;

      let group = groups.get(groupKey);
      if (!group) {
        group = {
          rSum: 0,
          gSum: 0,
          bSum: 0,
          weightSum: 0,
          count: 0,
          hueSumX: 0,
          hueSumY: 0,
          satSum: 0,
          chromaSum: 0,
          lumSum: 0,
        };
        groups.set(groupKey, group);
      }

      const rad = (h * Math.PI) / 180;
      group.rSum += r * weight;
      group.gSum += g * weight;
      group.bSum += b * weight;
      group.weightSum += weight;
      group.count += 1;
      group.hueSumX += Math.cos(rad) * weight;
      group.hueSumY += Math.sin(rad) * weight;
      group.satSum += s * weight;
      group.chromaSum += chroma * weight;
      group.lumSum += l * weight;
    }
  }

  if (opaqueCount < 4) {
    return null;
  }

  const rawEdgeRgb: [number, number, number] =
    edgeCount > 0
      ? [
          Math.round(edgeRSum / edgeCount),
          Math.round(edgeGSum / edgeCount),
          Math.round(edgeBSum / edgeCount),
        ]
      : [42, 46, 54];

  const avgChroma = totalChromaSum / opaqueCount;
  const chromaticFraction = chromaticPixelCount / opaqueCount;
  const isTrulyGrayscale =
    groups.size === 0 ||
    chromaticPixelCount < 4 ||
    (avgChroma < 0.035 && chromaticFraction < 0.04);

  if (isTrulyGrayscale) {
    // Truly grayscale image: stay strictly neutral (zero invented tint)
    const edgeL = rgbToHsl(rawEdgeRgb[0], rawEdgeRgb[1], rawEdgeRgb[2])[2];
    const edgeGray = Math.round(edgeL * 255);
    const avgL = allLumSum / opaqueCount;
    const domGray = Math.round(Math.min(0.4, Math.max(0.24, avgL * 0.55)) * 255);
    const accGray = Math.round(Math.min(0.22, Math.max(0.12, avgL * 0.3)) * 255);

    const edgeRgb: [number, number, number] = [edgeGray, edgeGray, edgeGray];
    const dominantRgb: [number, number, number] = [domGray, domGray, domGray];
    const accentRgb: [number, number, number] = [accGray, accGray, accGray];

    return {
      primary: `rgb(${dominantRgb[0]}, ${dominantRgb[1]}, ${dominantRgb[2]})`,
      secondary: `rgb(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]})`,
      rgb: dominantRgb,
      secondaryRgb: accentRgb,
      bottomRgb: edgeRgb,
      edgeRgb,
      dominantRgb,
      accentRgb,
      isNeutral: true,
      source,
    };
  }

  const candidates = Array.from(groups.entries()).map(([key, grp]) => {
    const avgS = grp.satSum / grp.weightSum;
    const avgC = grp.chromaSum / grp.weightSum;
    const avgL = grp.lumSum / grp.weightSum;
    const hue = (((Math.atan2(grp.hueSumY, grp.hueSumX) * 180) / Math.PI) + 360) % 360;
    const midtoneFactor = Math.max(0.42, 1 - Math.abs(avgL - 0.48) * 0.72);

    // Dominant balances pixel frequency and saturation
    const dominantScore =
      Math.pow(grp.count, 0.72) * (0.35 + Math.pow(avgS, 1.25) * 2.8) * midtoneFactor;

    // Accent strongly rewards high saturation so vivid highlights (e.g. gold on teal, pink on navy) stand out
    const accentScore =
      Math.pow(grp.count, 0.55) * (0.25 + Math.pow(avgS, 1.55) * 3.8 + avgC * 1.4) * midtoneFactor;

    const rgb: [number, number, number] = [
      Math.round(grp.rSum / grp.weightSum),
      Math.round(grp.gSum / grp.weightSum),
      Math.round(grp.bSum / grp.weightSum),
    ];

    return { key, count: grp.count, avgS, avgC, avgL, hue, dominantScore, accentScore, rgb };
  });

  const byDominant = [...candidates].sort((a, b) => b.dominantScore - a.dominantScore);
  const dominantPick = byDominant[0];
  const dominantRgb = dominantPick.rgb;

  // Pick second most vivid group clearly different in hue (>= 36 deg, relaxing to >= 24 deg if needed)
  const minAccentPixels = Math.max(4, Math.floor(chromaticPixelCount * 0.006));
  const byAccent = [...candidates].sort((a, b) => b.accentScore - a.accentScore);
  const accentPick =
    byAccent.find(
      (item) =>
        item.key !== dominantPick.key &&
        item.count >= minAccentPixels &&
        hueDistance(item.hue, dominantPick.hue) >= 36
    ) ||
    byAccent.find(
      (item) =>
        item.key !== dominantPick.key &&
        item.count >= minAccentPixels &&
        hueDistance(item.hue, dominantPick.hue) >= 24
    ) ||
    null;

  let accentRgb: [number, number, number];
  if (accentPick) {
    accentRgb = accentPick.rgb;
  } else {
    // Truly monochromatic colored artwork: keep real saturation with a subtle harmonic hue shift
    const [dh, ds, dl] = rgbToHsl(dominantRgb[0], dominantRgb[1], dominantRgb[2]);
    accentRgb = hslToRgb((dh + 28) % 360, ds, Math.max(0.16, Math.min(0.32, dl * 0.72)));
  }

  return {
    primary: `rgb(${dominantRgb[0]}, ${dominantRgb[1]}, ${dominantRgb[2]})`,
    secondary: `rgb(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]})`,
    rgb: dominantRgb,
    secondaryRgb: accentRgb,
    bottomRgb: rawEdgeRgb,
    edgeRgb: rawEdgeRgb,
    dominantRgb,
    accentRgb,
    isNeutral: false,
    source,
  };
}

/**
 * Pure pixel-buffer palette extractor operating on a downscaled RGBA buffer.
 * Exported for deterministic unit testing and shared by direct + proxy canvas sampling.
 */
export function extractPaletteFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { preserveNeutral?: boolean; source?: 'direct' | 'proxy' }
): DynamicPalette | null {
  if (options?.preserveNeutral) {
    return extractPageEdgeDominantAccent(data, width, height, options.source);
  }

  const buckets = new Map<number, ColorBucket>();

  let validPixelCount = 0;

  let bottomRSum = 0;
  let bottomGSum = 0;
  let bottomBSum = 0;
  let bottomWeightSum = 0;

  for (let y = 0; y < height; y++) {
    const isLowerBand = y >= Math.floor(height * 0.56);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 120) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const [h, s, l] = rgbToHsl(r, g, b);
      const [chroma] = rgbChromaAndHsvSat(r, g, b);

      if (l < 0.05 || l > 0.95) continue;

      validPixelCount += 1;

      if (isLowerBand && l >= 0.08 && l <= 0.85) {
        const bw = 0.65 + s * 1.45;
        bottomRSum += r * bw;
        bottomGSum += g * bw;
        bottomBSum += b * bw;
        bottomWeightSum += bw;
      }

      const hueBin = s < 0.13 ? -1 : Math.floor(h / 20) % 18;
      const lumBand = l < 0.44 ? 0 : 1;
      const key = hueBin === -1 ? -1 : hueBin * 2 + lumBand;

      const midtoneScore = 1 - Math.abs(l - 0.46) * 1.1;
      const lowerRegionBoost = isLowerBand ? 1.28 : 1.0;
      const weight =
        Math.max(0.15, (0.28 + s * 2.35) * Math.max(0.35, midtoneScore)) * lowerRegionBoost;

      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          rSum: 0,
          gSum: 0,
          bSum: 0,
          weightSum: 0,
          count: 0,
          hueSumX: 0,
          hueSumY: 0,
          satSum: 0,
          chromaSum: 0,
          lumSum: 0,
        };
        buckets.set(key, bucket);
      }

      const rad = (h * Math.PI) / 180;
      bucket.rSum += r * weight;
      bucket.gSum += g * weight;
      bucket.bSum += b * weight;
      bucket.weightSum += weight;
      bucket.count += 1;
      bucket.hueSumX += Math.cos(rad) * weight;
      bucket.hueSumY += Math.sin(rad) * weight;
      bucket.satSum += s * weight;
      bucket.chromaSum += chroma * weight;
      bucket.lumSum += l * weight;
    }
  }

  if (buckets.size === 0 || validPixelCount < 4) {
    return null;
  }

  const scored = Array.from(buckets.entries())
    .map(([key, bkt]) => {
      const avgS = bkt.satSum / bkt.weightSum;
      const avgL = bkt.lumSum / bkt.weightSum;
      const hueAngle = (Math.atan2(bkt.hueSumY, bkt.hueSumX) * 180) / Math.PI;
      const chromaBoost = key === -1 ? 0.34 : 0.68 + avgS * 2.15;
      const lumBalance = 1 - Math.abs(avgL - 0.45) * 0.85;
      const score = Math.pow(bkt.count, 0.72) * chromaBoost * Math.max(0.35, lumBalance);
      return {
        key,
        score,
        count: bkt.count,
        hue: ((hueAngle % 360) + 360) % 360,
        rgb: [
          Math.round(bkt.rSum / bkt.weightSum),
          Math.round(bkt.gSum / bkt.weightSum),
          Math.round(bkt.bSum / bkt.weightSum),
        ] as [number, number, number],
      };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  const primaryRgb = refineDominantRgb(top.rgb[0], top.rgb[1], top.rgb[2]);

  const secondaryCandidate = scored.find(
    (item) => item.key !== top.key && item.key !== -1 && hueDistance(item.hue, top.hue) >= 24
  );

  let secondaryRgb: [number, number, number];
  if (secondaryCandidate) {
    secondaryRgb = refineDominantRgb(
      secondaryCandidate.rgb[0],
      secondaryCandidate.rgb[1],
      secondaryCandidate.rgb[2]
    );
  } else {
    const [ph, ps, pl] = rgbToHsl(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    secondaryRgb = hslToRgb(
      (ph + 24) % 360,
      Math.max(0.18, ps * 0.88),
      Math.max(0.22, pl * 0.82)
    );
  }

  let bottomRgb: [number, number, number] = primaryRgb;
  if (bottomWeightSum > 0) {
    bottomRgb = refineDominantRgb(
      Math.round(bottomRSum / bottomWeightSum),
      Math.round(bottomGSum / bottomWeightSum),
      Math.round(bottomBSum / bottomWeightSum),
      true
    );
  }

  const primary = `rgb(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]})`;
  const secondary = `rgb(${Math.round(bottomRgb[0] * 0.45)}, ${Math.round(
    bottomRgb[1] * 0.45
  )}, ${Math.round(bottomRgb[2] * 0.48)})`;

  return {
    primary,
    secondary,
    rgb: primaryRgb,
    secondaryRgb,
    bottomRgb,
    source: options?.source,
  };
}

let sharedSampleCanvas: HTMLCanvasElement | null = null;
let sharedSampleCtx: CanvasRenderingContext2D | null = null;

function getSharedSampleContext(size: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedSampleCanvas) {
    sharedSampleCanvas = document.createElement('canvas');
    sharedSampleCanvas.width = size;
    sharedSampleCanvas.height = size;
    sharedSampleCtx = sharedSampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (sharedSampleCanvas.width !== size || sharedSampleCanvas.height !== size) {
    sharedSampleCanvas.width = size;
    sharedSampleCanvas.height = size;
  }
  return sharedSampleCtx;
}

function sampleImageToPalette(
  img: HTMLImageElement,
  size: number,
  preserveNeutral: boolean,
  source: 'direct' | 'proxy'
): DynamicPalette | null {
  const ctx = getSharedSampleContext(size);
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  // Intentionally allow SecurityError to bubble to caller so extractArtworkPalette can retry via /api/img proxy
  const data = ctx.getImageData(0, 0, size, size).data;
  return extractPaletteFromPixels(data, size, size, { preserveNeutral, source });
}

function loadCorsImage(url: string, timeoutMs: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Image load timeout'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('Empty image dimensions'));
        return;
      }
      resolve(img);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('Image load failed'));
    };

    img.src = url;
  });
}

export async function extractArtworkPalette(
  imageUrl: string | undefined,
  seed = 'wavechord',
  options?: ExtractPaletteOptions
): Promise<DynamicPalette> {
  const preserveNeutral = Boolean(options?.preserveNeutral);
  const neutralFallback = Boolean(options?.neutralFallback);
  const useProxyFallback = options?.useProxyFallback ?? preserveNeutral;
  const sampleSize = options?.sampleSize ?? (preserveNeutral ? 48 : 24);
  const fallbackPalette = () =>
    neutralFallback ? NEUTRAL_ARTWORK_PALETTE : hashFallbackPalette(seed);

  if (!imageUrl || typeof window === 'undefined') return fallbackPalette();

  const cacheKey = getCacheKey(imageUrl, preserveNeutral);
  const cached = paletteCache.get(cacheKey);
  if (cached) return { ...cached, source: 'cache' };

  if (options?.signal?.aborted) {
    return fallbackPalette();
  }

  let basePromise = inflightExtractions.get(cacheKey);
  if (!basePromise) {
    basePromise = (async (): Promise<DynamicPalette> => {
      const sampleUrl = toFastColorSampleUrl(imageUrl);
      const directCandidates = sampleUrl === imageUrl ? [imageUrl] : [sampleUrl, imageUrl];

      // Attempt 1: Direct anonymous CORS load + downscaled canvas sampling
      for (const candidate of directCandidates) {
        try {
          const img = await loadCorsImage(candidate, preserveNeutral ? 3200 : 1250);
          const pal = sampleImageToPalette(img, sampleSize, preserveNeutral, 'direct');
          if (pal) {
            setCachedPalette(cacheKey, pal);
            return pal;
          }
        } catch {
          // CORS taint, timeout, or network error — try next candidate or /api/img proxy
        }
      }

      // Attempt 2: Reuse the Express /api/img?url=... proxy for CORS-blocked remote HTTPS artwork
      if (useProxyFallback && /^https:\/\//i.test(imageUrl)) {
        const apiBase = getApiBase();
        const proxyCandidates = sampleUrl === imageUrl ? [imageUrl] : [sampleUrl, imageUrl];
        for (const candidate of proxyCandidates) {
          if (!/^https:\/\//i.test(candidate)) continue;
          try {
            const proxyUrl = `${apiBase}/api/img?url=${encodeURIComponent(candidate)}`;
            const proxyImg = await loadCorsImage(proxyUrl, 6000);
            const pal = sampleImageToPalette(proxyImg, sampleSize, preserveNeutral, 'proxy');
            if (pal) {
              setCachedPalette(cacheKey, pal);
              return pal;
            }
          } catch {
            // Proxy attempt failed — try next candidate or fall back cleanly
          }
        }
      }

      // Do not poison paletteCache with a failed fallback so future retries can succeed
      return fallbackPalette();
    })().finally(() => {
      inflightExtractions.delete(cacheKey);
    });
    inflightExtractions.set(cacheKey, basePromise);
  }

  if (!options?.signal) {
    return basePromise;
  }

  const signal = options.signal;
  return new Promise<DynamicPalette>((resolve) => {
    const onAbort = () => {
      resolve(fallbackPalette());
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    basePromise!.then((pal) => {
      signal.removeEventListener('abort', onAbort);
      if (!signal.aborted) resolve(pal);
    });
  });
}

const preloadedDisplayUrls = new Set<string>();

export function preloadArtworkPalette(imageUrl?: string, seed = 'wavechord'): void {
  if (!imageUrl || typeof window === 'undefined') return;
  if (!preloadedDisplayUrls.has(imageUrl)) {
    if (preloadedDisplayUrls.size >= 150) {
      const first = preloadedDisplayUrls.values().next().value;
      if (first) preloadedDisplayUrls.delete(first);
    }
    preloadedDisplayUrls.add(imageUrl);
    const displayImg = new Image();
    displayImg.referrerPolicy = 'no-referrer';
    displayImg.decoding = 'async';
    displayImg.src = imageUrl;
  }
  if (!paletteCache.has(imageUrl) && !inflightExtractions.has(imageUrl)) {
    extractArtworkPalette(imageUrl, seed).catch(() => {});
  }
}

export function preloadTrackArtworks(tracks: Array<{ id: string; artwork?: string }>): void {
  for (const t of tracks) {
    if (t?.artwork) {
      preloadArtworkPalette(t.artwork, t.id);
    }
  }
}

export function clearArtworkPaletteCache(): number {
  const count = paletteCache.size + preloadedDisplayUrls.size;
  paletteCache.clear();
  inflightExtractions.clear();
  preloadedDisplayUrls.clear();
  return count;
}

export function getArtworkPaletteCacheCount(): number {
  return paletteCache.size + preloadedDisplayUrls.size;
}

