import React, { useMemo } from 'react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import {
  computeLiquidGlassTokens,
  prefersReducedTransparency,
} from '../lib/liquidGlass';

/**
 * Generates a lightweight data-URI normal/displacement map for a curved convex glass lens.
 * Center stays optically flat (R=128, G=128) so text/icons remain razor sharp,
 * while the rounded outer bevel bends backdrop light smoothly like Snell-law curved glass.
 */
function buildLensDisplacementMap(
  width: number,
  height: number,
  shape: 'pill' | 'circle'
): string {
  if (typeof document === 'undefined') return '';
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const img = ctx.createImageData(width, height);
    const data = img.data;

    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const radius = shape === 'circle' ? Math.min(halfW, halfH) : halfH;
    const halfCoreX = shape === 'circle' ? 0 : Math.max(0, halfW - radius);
    const bevelBand = shape === 'circle' ? 0.34 : 0.42; // outer curved glass rim fraction

    for (let y = 0; y < height; y++) {
      const py = y + 0.5 - halfH;
      for (let x = 0; x < width; x++) {
        const px = x + 0.5 - halfW;

        // Signed distance inside capsule/circle normalized to [0..1] where 1 = outer edge
        const clampedX = Math.max(-halfCoreX, Math.min(halfCoreX, px));
        const dx = px - clampedX;
        const dy = py;
        const dist = Math.hypot(dx, dy);
        const normDist = Math.min(1, dist / Math.max(1, radius));

        let offsetX = 0;
        let offsetY = 0;

        if (normDist > 1 - bevelBand && dist > 0.001) {
          // Smooth convex optical rim profile (cubic smoothstep + curved Fresnel falloff)
          const u = Math.min(1, (normDist - (1 - bevelBand)) / bevelBand);
          const curve = Math.sin(u * Math.PI * 0.5) * u;
          const nx = dx / dist;
          const ny = dy / dist;
          // Negative radial vector pulls outer background slightly inward like a convex lens
          offsetX = -nx * curve;
          offsetY = -ny * curve;
        }

        const idx = (y * width + x) * 4;
        data[idx] = Math.max(0, Math.min(255, Math.round(128 + offsetX * 127)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + offsetY * 127)));
        data[idx + 2] = 128;
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

/**
 * Global zero-layout SVG filter definitions providing GPU-composited optical
 * edge refraction + subtle chromatic dispersion on supported Chromium browsers.
 * Generated once on mount; zero per-frame JS work.
 */
export const LiquidGlassOpticalDefs: React.FC = () => {
  const { preferences } = useWaveChord();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  const tokens = useMemo(
    () =>
      computeLiquidGlassTokens(
        preferences.glassIntensity,
        preferences.glassIntensityLevel,
        reduceMotion,
        prefersReducedTransparency()
      ),
    [preferences.glassIntensity, preferences.glassIntensityLevel, reduceMotion]
  );

  const maps = useMemo(() => {
    if (!tokens.enableSvgRefraction) {
      return { pill: '', circle: '' };
    }
    return {
      pill: buildLensDisplacementMap(192, 56, 'pill'),
      circle: buildLensDisplacementMap(96, 96, 'circle'),
    };
  }, [tokens.enableSvgRefraction]);

  if (!tokens.enableSvgRefraction || !maps.pill || !maps.circle) {
    return null;
  }

  const pillScale = tokens.displacementScalePill;
  const circleScale = tokens.displacementScaleCircle;
  const chroma = tokens.chromaOffsetPx;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{
        position: 'fixed',
        width: 0,
        height: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <defs>
        {/* Curved Capsule / Pill Optical Refraction Filter (Mini-Player, Bottom Tab Bar, PlayerBar) */}
        <filter
          id="wc-lg-refract-pill"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.pill}
            preserveAspectRatio="none"
            result="pillMap"
          />
          {chroma >= 0.35 ? (
            <>
              <feDisplacementMap
                in="SourceGraphic"
                in2="pillMap"
                scale={pillScale + chroma * 2.2}
                xChannelSelector="R"
                yChannelSelector="G"
                result="dispR"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="pillMap"
                scale={pillScale}
                xChannelSelector="R"
                yChannelSelector="G"
                result="dispG"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="pillMap"
                scale={Math.max(1, pillScale - chroma * 2.2)}
                xChannelSelector="R"
                yChannelSelector="G"
                result="dispB"
              />
              <feColorMatrix
                in="dispR"
                type="matrix"
                values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="rChan"
              />
              <feColorMatrix
                in="dispG"
                type="matrix"
                values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="gChan"
              />
              <feColorMatrix
                in="dispB"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                result="bChan"
              />
              <feBlend in="rChan" in2="gChan" mode="screen" result="rgChan" />
              <feBlend in="rgChan" in2="bChan" mode="screen" />
            </>
          ) : (
            <feDisplacementMap
              in="SourceGraphic"
              in2="pillMap"
              scale={pillScale}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          )}
        </filter>

        {/* Circular Convex Lens Optical Refraction Filter (Floating Icon Lenses & Compact Buttons) */}
        <filter
          id="wc-lg-refract-circle"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.circle}
            preserveAspectRatio="none"
            result="circleMap"
          />
          {chroma >= 0.35 ? (
            <>
              <feDisplacementMap
                in="SourceGraphic"
                in2="circleMap"
                scale={circleScale + chroma * 2.5}
                xChannelSelector="R"
                yChannelSelector="G"
                result="cDispR"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="circleMap"
                scale={circleScale}
                xChannelSelector="R"
                yChannelSelector="G"
                result="cDispG"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="circleMap"
                scale={Math.max(1, circleScale - chroma * 2.5)}
                xChannelSelector="R"
                yChannelSelector="G"
                result="cDispB"
              />
              <feColorMatrix
                in="cDispR"
                type="matrix"
                values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="cR"
              />
              <feColorMatrix
                in="cDispG"
                type="matrix"
                values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="cG"
              />
              <feColorMatrix
                in="cDispB"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                result="cB"
              />
              <feBlend in="cR" in2="cG" mode="screen" result="cRG" />
              <feBlend in="cRG" in2="cB" mode="screen" />
            </>
          ) : (
            <feDisplacementMap
              in="SourceGraphic"
              in2="circleMap"
              scale={circleScale}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          )}
        </filter>
      </defs>
    </svg>
  );
};
