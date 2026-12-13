import assert from 'node:assert/strict';
import {
  clearArtworkPaletteCache,
  extractArtworkPalette,
  extractPaletteFromPixels,
  getCachedArtworkPalette,
  NEUTRAL_ARTWORK_PALETTE,
  rgbToHex,
  rgbToHsl,
} from '../src/lib/colorExtract';
import {
  computeAtmosphericPalette,
  contrastRatioWithWhite,
  HERO_DISSOLVE_MASK_GRADIENT,
} from '../src/lib/blending';

function createBuffer(
  size: number,
  pixelFn: (x: number, y: number) => [number, number, number, number?]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const [r, g, b, a = 255] = pixelFn(x, y);
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return buf;
}

function parseRgbString(str: string): [number, number, number] {
  const m = str.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
  assert.ok(m, `Expected rgb(...) string, got: ${str}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

async function runTests() {
  // 1. "Ala Bolelo"-style teal/blue-gray + gold 48x48 cover
  {
    const pixels = createBuffer(48, (x, y) => {
      // Bottom 15% (y >= 40): dark teal edge
      if (y >= 40) return [24, 68, 76];
      // Near-black borders / shadows (must be ignored for dominant/accent)
      if (x < 6 || x >= 44) return [10, 12, 14];
      // Near-white title lettering (must be ignored for dominant/accent)
      if (y >= 4 && y <= 7 && x >= 12 && x <= 34) return [245, 245, 245];
      // Gold accent region (~14% of image)
      if (y >= 16 && y <= 25 && x >= 14 && x <= 34) return [218, 168, 38];
      // Dominant muted teal / blue-gray field
      return [46, 98, 108];
    });

    const pal = extractPaletteFromPixels(pixels, 48, 48, { preserveNeutral: true, source: 'direct' });
    assert.ok(pal, 'Teal + gold palette should be extracted');
    assert.equal(pal.isNeutral, false, 'Muted teal + gold cover must NOT collapse to neutral');
    assert.deepEqual(pal.edgeRgb, [24, 68, 76], 'EDGE must match exact bottom 15% average');
    assert.equal(rgbToHex(pal.edgeRgb!), '#18444c');

    const [domH, domS] = rgbToHsl(pal.dominantRgb![0], pal.dominantRgb![1], pal.dominantRgb![2]);
    const [accH, accS] = rgbToHsl(pal.accentRgb![0], pal.accentRgb![1], pal.accentRgb![2]);
    assert.ok(domH >= 170 && domH <= 210, `DOMINANT should be teal/blue-gray (hue ${domH.toFixed(1)})`);
    assert.ok(accH >= 30 && accH <= 55, `ACCENT should be gold (hue ${accH.toFixed(1)})`);
    assert.ok(hueDistance(domH, accH) >= 36, 'ACCENT hue must be clearly distinct from DOMINANT');

    const atmo = computeAtmosphericPalette(pal.dominantRgb!, pal.accentRgb, pal.edgeRgb, {
      mode: 'page',
      isNeutral: pal.isNeutral,
    });
    assert.deepEqual(atmo.edgeRgb, [24, 68, 76], 'Gradient EDGE must stay exact when contrast >= 4.5');

    const [, finalDomS, finalDomL] = rgbToHsl(
      atmo.dominantRgb![0],
      atmo.dominantRgb![1],
      atmo.dominantRgb![2]
    );
    const [, finalAccS, finalAccL] = rgbToHsl(
      atmo.accentRgb![0],
      atmo.accentRgb![1],
      atmo.accentRgb![2]
    );
    assert.ok(
      finalDomL >= 0.24 && finalDomL <= 0.4,
      `Main body DOMINANT lightness should be ~25%-40%, got ${(finalDomL * 100).toFixed(1)}%`
    );
    assert.ok(
      Math.abs(finalDomS - domS) <= 0.06,
      `DOMINANT saturation must be preserved (raw ${domS.toFixed(2)}, final ${finalDomS.toFixed(2)})`
    );
    assert.ok(
      finalAccL <= 0.22 && finalAccL >= 0.12,
      `ACCENT should be a very dark version of gold, got lightness ${(finalAccL * 100).toFixed(1)}%`
    );
    assert.ok(
      Math.abs(finalAccS - accS) <= 0.08,
      `ACCENT saturation must be preserved (raw ${accS.toFixed(2)}, final ${finalAccS.toFixed(2)})`
    );
    assert.ok(contrastRatioWithWhite(atmo.edgeRgb!) >= 4.5);
    assert.ok(contrastRatioWithWhite(atmo.dominantRgb!) >= 4.5);
    assert.ok(contrastRatioWithWhite(atmo.accentRgb!) >= 4.5);

    // Gradient ordering: exact EDGE -> DOMINANT -> DARK ACCENT -> #0b0c10 at 100%
    assert.ok(atmo.pageGradient.includes('rgb(24, 68, 76) 0%'), 'Gradient must start with exact EDGE');
    assert.ok(
      atmo.pageGradient.includes(
        `rgb(${atmo.dominantRgb![0]}, ${atmo.dominantRgb![1]}, ${atmo.dominantRgb![2]})`
      ),
      'Gradient must transition through DOMINANT'
    );
    assert.ok(
      atmo.pageGradient.includes(
        `rgb(${atmo.accentRgb![0]}, ${atmo.accentRgb![1]}, ${atmo.accentRgb![2]})`
      ),
      'Gradient must transition through dark ACCENT'
    );
    assert.ok(
      atmo.pageGradient.endsWith('rgb(11, 12, 16) 100%)'),
      'Gradient must fade to page background (#0b0c10) only at the bottom'
    );
  }

  // 2. "Anirudh Ravichander"-style navy + red/pink stage light 48x48 artist photo
  {
    const pixels = createBuffer(48, (x, y) => {
      // Bottom 15% (y >= 40): dark navy stage edge
      if (y >= 40) return [16, 26, 62];
      // Near-black stage backdrop shadows (~16%)
      if (x < 8) return [8, 10, 16];
      // Bright white stage spotlight glare (~5%)
      if (y < 6 && x >= 32 && x < 44) return [248, 244, 246];
      // Vivid red/pink stage rim light (~10%)
      if (y >= 8 && y <= 24 && x >= 36 && x <= 46) return [232, 42, 96];
      // Deep navy dominant lighting (~69%)
      return [22, 42, 108];
    });

    const pal = extractPaletteFromPixels(pixels, 48, 48, { preserveNeutral: true, source: 'direct' });
    assert.ok(pal, 'Navy + red/pink palette should be extracted');
    assert.equal(pal.isNeutral, false);
    assert.deepEqual(pal.edgeRgb, [16, 26, 62], 'EDGE must match bottom 15% navy');

    const [domH] = rgbToHsl(pal.dominantRgb![0], pal.dominantRgb![1], pal.dominantRgb![2]);
    const [accH] = rgbToHsl(pal.accentRgb![0], pal.accentRgb![1], pal.accentRgb![2]);
    assert.ok(domH >= 210 && domH <= 245, `DOMINANT should be navy (hue ${domH.toFixed(1)})`);
    assert.ok(
      accH >= 325 || accH <= 15,
      `ACCENT must capture red/pink rim light (hue ${accH.toFixed(1)})`
    );

    const atmo = computeAtmosphericPalette(pal.dominantRgb!, pal.accentRgb, pal.edgeRgb, {
      mode: 'page',
      isNeutral: pal.isNeutral,
    });
    assert.deepEqual(atmo.edgeRgb, [16, 26, 62]);
    assert.ok(
      atmo.accentRgb![0] > atmo.accentRgb![1] + 35,
      `Very dark ACCENT must preserve unmistakable red/pink hue: ${atmo.accentRgb}`
    );
    const [, , domL] = rgbToHsl(atmo.dominantRgb![0], atmo.dominantRgb![1], atmo.dominantRgb![2]);
    assert.ok(
      domL >= 0.24 && domL <= 0.4,
      `Navy DOMINANT should stay visible in 25%-40% lightness range, got ${(domL * 100).toFixed(1)}%`
    );
    assert.ok(contrastRatioWithWhite(atmo.edgeRgb!) >= 4.5);
    assert.ok(contrastRatioWithWhite(atmo.dominantRgb!) >= 4.5);
    assert.ok(contrastRatioWithWhite(atmo.accentRgb!) >= 4.5);
  }

  // 3. Bright yellow/cyan cover: WCAG white-text contrast lowers ONLY lightness (zero desaturation)
  {
    const pixels = createBuffer(48, (x, y) => {
      if (y >= 40) return [245, 224, 88]; // Bright yellow edge (contrast ~1.3:1 with white)
      if (x < 12 && y < 30) return [46, 222, 232]; // Bright cyan accent
      return [242, 206, 36]; // Bright yellow dominant
    });

    const pal = extractPaletteFromPixels(pixels, 48, 48, { preserveNeutral: true, source: 'direct' });
    assert.ok(pal);
    const [, rawEdgeS] = rgbToHsl(pal.edgeRgb![0], pal.edgeRgb![1], pal.edgeRgb![2]);
    const [, rawDomS] = rgbToHsl(pal.dominantRgb![0], pal.dominantRgb![1], pal.dominantRgb![2]);

    const atmo = computeAtmosphericPalette(pal.dominantRgb!, pal.accentRgb, pal.edgeRgb, {
      mode: 'page',
      isNeutral: pal.isNeutral,
    });
    assert.ok(
      contrastRatioWithWhite(atmo.edgeRgb!) >= 4.5,
      `Bright EDGE must be darkened slightly until contrast >= 4.5, got ${contrastRatioWithWhite(atmo.edgeRgb!)}`
    );
    assert.ok(
      contrastRatioWithWhite(atmo.dominantRgb!) >= 4.5,
      `Bright DOMINANT must meet >= 4.5 contrast, got ${contrastRatioWithWhite(atmo.dominantRgb!)}`
    );
    assert.ok(contrastRatioWithWhite(atmo.accentRgb!) >= 4.5);

    const [, finalEdgeS] = rgbToHsl(atmo.edgeRgb![0], atmo.edgeRgb![1], atmo.edgeRgb![2]);
    const [, finalDomS] = rgbToHsl(
      atmo.dominantRgb![0],
      atmo.dominantRgb![1],
      atmo.dominantRgb![2]
    );
    assert.ok(
      Math.abs(finalEdgeS - rawEdgeS) <= 0.06,
      `Contrast darkening must NOT desaturate EDGE (raw ${rawEdgeS.toFixed(2)}, final ${finalEdgeS.toFixed(2)})`
    );
    assert.ok(
      Math.abs(finalDomS - rawDomS) <= 0.06,
      `Contrast darkening must NOT desaturate DOMINANT (raw ${rawDomS.toFixed(2)}, final ${finalDomS.toFixed(2)})`
    );
  }

  // 4. Pure grayscale 48x48 cover stays strictly neutral (zero invented tint)
  {
    const pixels = createBuffer(48, (_x, y) => (y < 24 ? [190, 190, 190] : [72, 72, 72]));
    const pal = extractPaletteFromPixels(pixels, 48, 48, { preserveNeutral: true, source: 'direct' });
    assert.ok(pal, 'Grayscale palette should be extracted');
    assert.equal(pal.isNeutral, true, 'Grayscale cover should be marked neutral');
    assert.equal(pal.edgeRgb![0], pal.edgeRgb![1]);
    assert.equal(pal.edgeRgb![1], pal.edgeRgb![2]);
    assert.equal(pal.dominantRgb![0], pal.dominantRgb![1]);
    assert.equal(pal.dominantRgb![1], pal.dominantRgb![2]);
    assert.equal(pal.accentRgb![0], pal.accentRgb![1]);
    assert.equal(pal.accentRgb![1], pal.accentRgb![2]);

    const atmo = computeAtmosphericPalette(pal.dominantRgb!, pal.accentRgb, pal.edgeRgb, {
      mode: 'page',
      isNeutral: pal.isNeutral,
    });
    assert.equal(atmo.isNeutral, true);
    const midRgb = parseRgbString(atmo.mid);
    const deepRgb = parseRgbString(atmo.deep);
    const abyssRgb = parseRgbString(atmo.abyss);
    assert.equal(midRgb[0], midRgb[1]);
    assert.equal(midRgb[1], midRgb[2]);
    assert.equal(deepRgb[0], deepRgb[1]);
    assert.equal(deepRgb[1], deepRgb[2]);
    assert.equal(abyssRgb[0], abyssRgb[1]);
    assert.equal(abyssRgb[1], abyssRgb[2]);
    assert.ok(contrastRatioWithWhite(midRgb) >= 4.5);
    assert.ok(contrastRatioWithWhite(deepRgb) >= 4.5);
  }

  // 5. Multi-stop gradients check + default Now Playing mode stays untouched
  {
    const heroStops = HERO_DISSOLVE_MASK_GRADIENT.match(/\d+%/g) || [];
    assert.ok(heroStops.length >= 6, `Hero dissolve mask must have >=6 stops, got ${heroStops.length}`);
    assert.ok(HERO_DISSOLVE_MASK_GRADIENT.includes('rgba(0, 0, 0, 0) 100%'));

    const pageAtmo = computeAtmosphericPalette([34, 82, 214], [220, 48, 96], [20, 32, 82], {
      mode: 'page',
    });
    const pageStops = pageAtmo.pageGradient.match(/\d+%/g) || [];
    assert.ok(pageStops.length >= 6, `Page gradient must have >=6 vertical stops, got ${pageStops.length}`);

    // Default (Now Playing) mode keeps legacy pixel-based gradient completely unchanged
    const defaultAtmo = computeAtmosphericPalette([34, 82, 214], [32, 185, 196], [28, 70, 190]);
    assert.ok(defaultAtmo.pageGradient.includes('260px'), 'Default mode must remain untouched');
  }

  // 6. CORS failure -> /api/img proxy retry -> 48x48 URL cache -> neutral fallback + abort safety
  {
    clearArtworkPaletteCache();
    const requestedUrls: string[] = [];
    let sampledSize = 0;
    let currentDrawPixel: [number, number, number] = [40, 120, 210];
    let taintedDirect = false;

    const fakeCtx = {
      clearRect: () => {},
      drawImage: (img: { src: string }, _x: number, _y: number, w: number) => {
        sampledSize = w;
        taintedDirect = !img.src.includes('/api/img?url=') && img.src.includes('cors-blocked.example');
      },
      getImageData: (_x: number, _y: number, w: number) => {
        if (taintedDirect) {
          throw new Error('SecurityError: tainted canvas');
        }
        return { data: createBuffer(w, () => currentDrawPixel) };
      },
    };

    (globalThis as Record<string, unknown>).window = globalThis;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({
        width: 48,
        height: 48,
        getContext: () => fakeCtx,
      }),
    };

    class MockImage {
      crossOrigin = '';
      referrerPolicy = '';
      decoding = '';
      naturalWidth = 48;
      naturalHeight = 48;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        requestedUrls.push(val);
        queueMicrotask(() => {
          if (val.includes('broken-host.example')) {
            this.onerror?.();
          } else {
            this.onload?.();
          }
        });
      }
    }
    (globalThis as Record<string, unknown>).Image = MockImage;

    const corsUrl = 'https://cors-blocked.example/cover.jpg';
    currentDrawPixel = [36, 148, 122];
    const proxied = await extractArtworkPalette(corsUrl, 'seed-test', {
      sampleSize: 48,
      preserveNeutral: true,
      neutralFallback: true,
      useProxyFallback: true,
    });
    assert.equal(sampledSize, 48, 'Page mode must sample at 48x48');
    assert.equal(proxied.source, 'proxy', 'CORS-tainted host must retry via /api/img proxy');
    assert.ok(requestedUrls.some((u) => u.startsWith('/api/img?url=')));
    const cachedHit = getCachedArtworkPalette(corsUrl, { preserveNeutral: true });
    assert.ok(cachedHit, 'Extracted proxy palette must be cached by URL');
    assert.equal(cachedHit.source, 'cache');

    const brokenUrl = 'https://broken-host.example/missing.jpg';
    const fallback = await extractArtworkPalette(brokenUrl, 'seed-test', {
      sampleSize: 48,
      preserveNeutral: true,
      neutralFallback: true,
      useProxyFallback: true,
    });
    assert.deepEqual(fallback.rgb, NEUTRAL_ARTWORK_PALETTE.rgb);
    assert.equal(fallback.isNeutral, true);
    assert.equal(getCachedArtworkPalette(brokenUrl, { preserveNeutral: true }), null);

    const ac = new AbortController();
    ac.abort();
    const aborted = await extractArtworkPalette('https://fresh.example/a.jpg', 'a', {
      signal: ac.signal,
      preserveNeutral: true,
      neutralFallback: true,
    });
    assert.deepEqual(aborted.rgb, NEUTRAL_ARTWORK_PALETTE.rgb);
  }

  console.log('ALL ARTIST/ALBUM BLENDING UNIT TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
