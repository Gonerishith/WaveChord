export interface DynamicPalette {
  primary: string;
  secondary: string;
  rgb: [number, number, number];
  secondaryRgb?: [number, number, number];
  bottomRgb?: [number, number, number];
}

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

const paletteCache = new Map<string, DynamicPalette>();

function hashFallback(seed: string): DynamicPalette {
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

export async function extractArtworkPalette(
  imageUrl: string | undefined,
  seed = 'wavechord'
): Promise<DynamicPalette> {
  if (!imageUrl) return hashFallback(seed);
  const cached = paletteCache.get(imageUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    const finish = (palette: DynamicPalette) => {
      paletteCache.set(imageUrl, palette);
      resolve(palette);
    };

    const timer = setTimeout(() => finish(hashFallback(seed)), 2500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 36;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(hashFallback(seed));
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const buckets = new Map<number, ColorBucket>();
        let validPixelCount = 0;

        // Track lower-half chromatic tone so the artwork's bottom edge melts seamlessly
        let bottomRSum = 0;
        let bottomGSum = 0;
        let bottomBSum = 0;
        let bottomWeightSum = 0;

        for (let y = 0; y < size; y++) {
          const isLowerBand = y >= Math.floor(size * 0.56);
          for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const a = data[idx + 3];
            if (a < 120) continue;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const [h, s, l] = rgbToHsl(r, g, b);

            if (l < 0.05 || l > 0.95) continue;
            validPixelCount += 1;

            if (isLowerBand && l >= 0.08 && l <= 0.85) {
              const bw = 0.65 + s * 1.45;
              bottomRSum += r * bw;
              bottomGSum += g * bw;
              bottomBSum += b * bw;
              bottomWeightSum += bw;
            }

            // Quantize into 18 hue bins (20 deg each) + neutral bin (-1)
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
            bucket.lumSum += l * weight;
          }
        }

        if (buckets.size === 0 || validPixelCount < 4) {
          finish(hashFallback(seed));
          return;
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

        finish({
          primary,
          secondary,
          rgb: primaryRgb,
          secondaryRgb,
          bottomRgb,
        });
      } catch {
        finish(hashFallback(seed));
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      finish(hashFallback(seed));
    };

    img.src = imageUrl;
  });
}
