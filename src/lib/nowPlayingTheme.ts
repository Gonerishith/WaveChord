// Self-contained per-song 32x32 canvas colour extractor for the Now Playing screen.
// Computes a rich dominant colour (--theme-1) and secondary accent (--theme-2),
// caches per track id, retries via /api/img?url=... on CORS failure, and falls
// back to a neutral dark glass palette if both fail.

export interface NowPlayingTheme {
  theme1: string;
  theme2: string;
  theme1Rgb: [number, number, number];
  theme2Rgb: [number, number, number];
  source: 'cache' | 'direct' | 'proxy' | 'fallback';
}

// Neutral dark glass fallback used when artwork cannot be sampled (never hardcoded brown)
export const NEUTRAL_DARK_GLASS_THEME: NowPlayingTheme = {
  theme1: 'rgb(24, 28, 38)',
  theme2: 'rgb(148, 163, 184)',
  theme1Rgb: [24, 28, 38],
  theme2Rgb: [148, 163, 184],
  source: 'fallback',
};

// Per-track-id palette cache so revisiting a song is instant
const MAX_THEME_CACHE = 200;
const trackThemeCache = new Map<string, { url: string; theme: NowPlayingTheme }>();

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
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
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

function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

interface HueBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  wSum: number;
  count: number;
  hueX: number;
  hueY: number;
  sSum: number;
}

// Reads a 32x32 canvas to compute a rich dominant colour and a secondary accent colour
function computeThemeFromImage(
  img: HTMLImageElement,
  source: 'direct' | 'proxy'
): NowPlayingTheme | null {
  if (typeof document === 'undefined') return null;

  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);

  // Throws SecurityError if the image is CORS-tainted (caller will retry via /api/img proxy)
  const pixels = ctx.getImageData(0, 0, size, size).data;

  const buckets = new Map<number, HueBucket>();
  let validCount = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;

    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];

    // Ignore near-black and near-white pixels so glass colours stay rich
    if ((r < 22 && g < 22 && b < 22) || (r > 235 && g > 235 && b > 235)) {
      continue;
    }

    const [h, s, l] = rgbToHsl(r, g, b);
    if (l < 0.09 || l > 0.91) continue;

    validCount += 1;
    const bin = s < 0.12 ? -1 : Math.floor(h / 15) % 24;
    const midtoneWeight = Math.max(0.35, 1 - Math.abs(l - 0.48) * 0.9);
    const weight = (0.3 + s * 2.25) * midtoneWeight;

    let bucket = buckets.get(bin);
    if (!bucket) {
      bucket = { rSum: 0, gSum: 0, bSum: 0, wSum: 0, count: 0, hueX: 0, hueY: 0, sSum: 0 };
      buckets.set(bin, bucket);
    }

    const rad = (h * Math.PI) / 180;
    bucket.rSum += r * weight;
    bucket.gSum += g * weight;
    bucket.bSum += b * weight;
    bucket.wSum += weight;
    bucket.count += 1;
    bucket.hueX += Math.cos(rad) * weight;
    bucket.hueY += Math.sin(rad) * weight;
    bucket.sSum += s * weight;
  }

  if (buckets.size === 0 || validCount < 4) {
    return null;
  }

  const ranked = Array.from(buckets.entries())
    .map(([bin, bkt]) => {
      const avgS = bkt.sSum / bkt.wSum;
      const hue = (((Math.atan2(bkt.hueY, bkt.hueX) * 180) / Math.PI) + 360) % 360;
      const chromaBoost = bin === -1 ? 0.25 : 0.72 + avgS * 2.1;
      const score = Math.pow(bkt.count, 0.75) * chromaBoost;
      const rgb: [number, number, number] = [
        Math.round(bkt.rSum / bkt.wSum),
        Math.round(bkt.gSum / bkt.wSum),
        Math.round(bkt.bSum / bkt.wSum),
      ];
      return { bin, score, hue, avgS, count: bkt.count, rgb };
    })
    .sort((a, b) => b.score - a.score);

  const primaryPick = ranked[0];
  const [pH, pS, pL] = rgbToHsl(primaryPick.rgb[0], primaryPick.rgb[1], primaryPick.rgb[2]);

  // Slightly boost saturation and tune lightness for a rich translucent glass wash
  const isMono = pS < 0.08;
  const domS = isMono ? pS * 0.7 : Math.min(0.84, Math.max(pS * 1.24, 0.34));
  const domL = isMono
    ? Math.min(0.24, Math.max(0.14, pL * 0.55))
    : Math.min(0.36, Math.max(0.16, pL * 0.74));
  const theme1Rgb = hslToRgb(pH, domS, domL);

  // Pick a distinct secondary accent hue (>= 32deg away), or synthesize a luminous harmonic accent
  const secondaryPick = ranked.find(
    (item) =>
      item.bin !== primaryPick.bin &&
      item.bin !== -1 &&
      item.count >= 5 &&
      hueDistance(item.hue, primaryPick.hue) >= 32
  );

  let theme2Rgb: [number, number, number];
  if (secondaryPick) {
    const [sH, sS, sL] = rgbToHsl(secondaryPick.rgb[0], secondaryPick.rgb[1], secondaryPick.rgb[2]);
    const accS = Math.min(0.92, Math.max(sS * 1.26, 0.5));
    const accL = Math.min(0.72, Math.max(0.54, sL));
    theme2Rgb = hslToRgb(sH, accS, accL);
  } else if (isMono) {
    theme2Rgb = hslToRgb(pH, 0.08, 0.78);
  } else {
    const accS = Math.min(0.9, Math.max(domS * 1.12, 0.52));
    theme2Rgb = hslToRgb((pH + 26) % 360, accS, 0.66);
  }

  return {
    theme1: `rgb(${theme1Rgb[0]}, ${theme1Rgb[1]}, ${theme1Rgb[2]})`,
    theme2: `rgb(${theme2Rgb[0]}, ${theme2Rgb[1]}, ${theme2Rgb[2]})`,
    theme1Rgb,
    theme2Rgb,
    source,
  };
}

// Loads an image with crossOrigin="anonymous" for canvas pixel sampling
function loadImageForCanvas(url: string, timeoutMs = 4500): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';

    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Image load timeout'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('Empty image dimensions'));
        return;
      }
      resolve(img);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('Image load failed'));
    };

    img.src = url;
  });
}

function storeTrackTheme(trackId: string, url: string, theme: NowPlayingTheme) {
  if (trackThemeCache.has(trackId)) {
    trackThemeCache.delete(trackId);
  } else if (trackThemeCache.size >= MAX_THEME_CACHE) {
    const oldest = trackThemeCache.keys().next().value;
    if (oldest) trackThemeCache.delete(oldest);
  }
  trackThemeCache.set(trackId, { url, theme });
}

export function getCachedNowPlayingTheme(
  trackId: string,
  artworkUrl: string
): NowPlayingTheme | null {
  const entry = trackThemeCache.get(trackId);
  if (!entry || entry.url !== artworkUrl) return null;
  return { ...entry.theme, source: 'cache' };
}

// Extracts per-song dominant + accent colours: direct crossOrigin load -> /api/img proxy -> neutral dark glass
export async function extractNowPlayingTheme(
  trackId: string,
  artworkUrl: string
): Promise<NowPlayingTheme> {
  if (!trackId || !artworkUrl || typeof window === 'undefined') {
    return NEUTRAL_DARK_GLASS_THEME;
  }

  const cached = getCachedNowPlayingTheme(trackId, artworkUrl);
  if (cached) return cached;

  // Attempt 1: Direct anonymous CORS load into 32x32 canvas
  try {
    const img = await loadImageForCanvas(artworkUrl);
    const theme = computeThemeFromImage(img, 'direct');
    if (theme) {
      storeTrackTheme(trackId, artworkUrl, theme);
      return theme;
    }
  } catch {
    // CORS failure or network error — fall through to Express /api/img proxy
  }

  // Attempt 2: Retry through Express /api/img?url=... proxy for remote HTTPS artwork
  if (/^https:\/\//i.test(artworkUrl)) {
    try {
      const proxyUrl = `${getApiBase()}/api/img?url=${encodeURIComponent(artworkUrl)}`;
      const proxyImg = await loadImageForCanvas(proxyUrl, 6000);
      const theme = computeThemeFromImage(proxyImg, 'proxy');
      if (theme) {
        storeTrackTheme(trackId, artworkUrl, theme);
        return theme;
      }
    } catch {
      // Proxy failed — fall back cleanly to neutral dark glass theme
    }
  }

  return NEUTRAL_DARK_GLASS_THEME;
}

export function clearNowPlayingThemeCache(): number {
  const count = trackThemeCache.size;
  trackThemeCache.clear();
  return count;
}

export function getNowPlayingThemeCacheCount(): number {
  return trackThemeCache.size;
}

