export interface DynamicPalette {
  primary: string;
  secondary: string;
  rgb: [number, number, number];
  secondaryRgb?: [number, number, number];
}

const FALLBACK_PALETTES: DynamicPalette[] = [
  { primary: '#d97706', secondary: '#78350f', rgb: [217, 119, 6], secondaryRgb: [146, 64, 14] },
  { primary: '#be123c', secondary: '#4c0519', rgb: [190, 18, 60], secondaryRgb: [136, 19, 55] },
  { primary: '#1d4ed8', secondary: '#172554', rgb: [29, 78, 216], secondaryRgb: [56, 189, 248] },
  { primary: '#047857', secondary: '#064e3b', rgb: [4, 120, 87], secondaryRgb: [20, 184, 166] },
  { primary: '#6d28d9', secondary: '#2e1065', rgb: [109, 40, 217], secondaryRgb: [168, 85, 247] },
  { primary: '#0f766e', secondary: '#134e4a', rgb: [15, 118, 110], secondaryRgb: [59, 130, 246] },
];

const paletteCache = new Map<string, DynamicPalette>();

function hashFallback(seed: string): DynamicPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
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

function refineDominantRgb(r: number, g: number, b: number): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b);
  // Keep monochromatic covers sleek & neutral rather than tinting artificially
  if (s < 0.1) {
    const clampedL = Math.min(0.68, Math.max(0.28, l));
    return hslToRgb(h, s, clampedL);
  }
  // Gently lift muted mid-tones slightly so warm/skin-tone imagery reads luminous rather than muddy brown
  const targetS = Math.min(0.84, Math.max(s * 1.12, s > 0.18 ? 0.34 : s));
  const targetL = Math.min(0.62, Math.max(0.32, l));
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
        const size = 32;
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
        let neutralRSum = 0;
        let neutralGSum = 0;
        let neutralBSum = 0;
        let neutralCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 120) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);

          if (l < 0.07 || l > 0.94) continue;

          neutralRSum += r;
          neutralGSum += g;
          neutralBSum += b;
          neutralCount += 1;

          // Quantize into 18 hue bins (20 deg each) + neutral bin (-1)
          const hueBin = s < 0.14 ? -1 : Math.floor(h / 20) % 18;
          const lumBand = l < 0.45 ? 0 : 1;
          const key = hueBin === -1 ? -1 : hueBin * 2 + lumBand;

          const midtoneScore = 1 - Math.abs(l - 0.48) * 1.15;
          const weight = Math.max(0.15, (0.25 + s * 2.4) * Math.max(0.35, midtoneScore));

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

        if (buckets.size === 0 || neutralCount < 4) {
          finish(hashFallback(seed));
          return;
        }

        // Score buckets so vivid prominent clusters win over tiny specks or dull backgrounds
        const scored = Array.from(buckets.entries())
          .map(([key, bkt]) => {
            const avgS = bkt.satSum / bkt.weightSum;
            const avgL = bkt.lumSum / bkt.weightSum;
            const hueAngle = (Math.atan2(bkt.hueSumY, bkt.hueSumX) * 180) / Math.PI;
            const chromaBoost = key === -1 ? 0.32 : 0.65 + avgS * 2.1;
            const lumBalance = 1 - Math.abs(avgL - 0.46) * 0.9;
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

        // Select a harmonious supporting hue distinct from primary when present
        const secondaryCandidate = scored.find(
          (item) => item.key !== top.key && item.key !== -1 && hueDistance(item.hue, top.hue) >= 26
        );

        let secondaryRgb: [number, number, number];
        if (secondaryCandidate) {
          secondaryRgb = refineDominantRgb(
            secondaryCandidate.rgb[0],
            secondaryCandidate.rgb[1],
            secondaryCandidate.rgb[2]
          );
        } else {
          // Synthesize an analogous shifted supporting tone so dual-tone atmospheric meshes always breathe
          const [ph, ps, pl] = rgbToHsl(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
          secondaryRgb = hslToRgb(
            (ph + 26) % 360,
            Math.max(0.18, ps * 0.85),
            Math.max(0.22, pl * 0.78)
          );
        }

        const primary = `rgb(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]})`;
        const secondary = `rgb(${Math.round(primaryRgb[0] * 0.4)}, ${Math.round(
          primaryRgb[1] * 0.4
        )}, ${Math.round(primaryRgb[2] * 0.42)})`;

        finish({
          primary,
          secondary,
          rgb: primaryRgb,
          secondaryRgb,
        });
      } catch {
        // Cross-origin tainted canvas — fall back deterministically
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
