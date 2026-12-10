import type { GlassIntensity } from '../types/music';

export interface GlassPresetDefinition {
  id: GlassIntensity;
  label: string;
  level: number;
  summary: string;
}

/**
 * Canonical iOS 26 Liquid Glass presets.
 * Keeps 'subtle' as the internal key for "Soft" so existing saved user preferences
 * migrate seamlessly without losing their chosen appearance.
 */
export const LIQUID_GLASS_PRESETS: ReadonlyArray<GlassPresetDefinition> = [
  {
    id: 'subtle',
    label: 'Soft',
    level: 25,
    summary: 'Higher opacity, gentle edge reflections, lightweight motion',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    level: 58,
    summary: 'Clear adaptive blur, optical edge reflections, natural color blend',
  },
  {
    id: 'rich',
    label: 'Rich',
    level: 88,
    summary: 'Maximum optical clarity, curved lens refraction, dynamic specular edges',
  },
];

export const DEFAULT_GLASS_PRESET: GlassIntensity = 'rich';
export const DEFAULT_GLASS_LEVEL = 88;

export function clampGlassLevel(value: unknown, fallback = DEFAULT_GLASS_LEVEL): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function getPresetDefaultLevel(preset?: GlassIntensity | string | null): number {
  if (preset === 'subtle') return 25;
  if (preset === 'balanced') return 58;
  return 88;
}

export function inferPresetFromLevel(level: number): GlassIntensity {
  const clamped = clampGlassLevel(level);
  if (clamped <= 38) return 'subtle';
  if (clamped <= 72) return 'balanced';
  return 'rich';
}

export function getGlassPresetLabel(preset?: GlassIntensity | string | null): string {
  if (preset === 'subtle') return 'Soft';
  if (preset === 'balanced') return 'Balanced';
  return 'Rich';
}

/**
 * Safely detects Chromium/Blink browsers where SVG `backdrop-filter: url(#...)`
 * renders optical displacement on backdrop pixels reliably without invalidating
 * standard `backdrop-filter: blur(...)` (as WebKit/Safari and Gecko can do).
 */
let cachedSvgBackdropSupport: boolean | null = null;
export function supportsSvgBackdropRefraction(): boolean {
  if (cachedSvgBackdropSupport !== null) return cachedSvgBackdropSupport;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    cachedSvgBackdropSupport = false;
    return false;
  }
  try {
    const ua = navigator.userAgent || '';
    const isChromium =
      /(Chrome|Chromium|Edg|OPR|CriOS|Android.*Chrome)/i.test(ua) &&
      !/Firefox|FxiOS/i.test(ua);
    // iOS Chrome uses WebKit under the hood (CriOS), which does not support SVG backdrop url()
    const isIosWebKit = /iP(hone|ad|od)/i.test(ua);
    const cssOk =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('backdrop-filter', 'blur(4px)');
    cachedSvgBackdropSupport = Boolean(isChromium && !isIosWebKit && cssOk);
  } catch {
    cachedSvgBackdropSupport = false;
  }
  return cachedSvgBackdropSupport;
}

export function prefersReducedTransparency(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  try {
    return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
  } catch {
    return false;
  }
}

export interface LiquidGlassComputedTokens {
  effectiveLevel: number;
  preset: GlassIntensity;
  displacementScalePill: number;
  displacementScaleCircle: number;
  chromaOffsetPx: number;
  enableSvgRefraction: boolean;
  cssVars: Record<string, string>;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes all centralized CSS custom properties for the iOS 26 Liquid Glass material
 * from a continuous 0..100 intensity value so Soft (25%), Balanced (58%), Rich (88%),
 * and any custom slider position produce unmistakable, calibrated visual differences
 * across Light, Dark, and AMOLED Black themes.
 */
export function computeLiquidGlassTokens(
  presetInput: GlassIntensity | undefined,
  levelInput: number | undefined,
  reduceMotion: boolean,
  reducedTransparency = false
): LiquidGlassComputedTokens {
  const baseLevel =
    typeof levelInput === 'number' && Number.isFinite(levelInput)
      ? clampGlassLevel(levelInput)
      : getPresetDefaultLevel(presetInput);

  // Honor OS reduced-transparency preference gracefully by capping clarity
  const effectiveLevel = reducedTransparency ? Math.min(baseLevel, 18) : baseLevel;
  const t = effectiveLevel / 100; // 0..1
  const preset = presetInput || inferPresetFromLevel(effectiveLevel);

  // Transparency curve:
  // 0%   -> near-solid clean surface (light 0.94, dark 0.90)
  // 25%  -> Soft: readable translucent glass (light 0.80, dark 0.74)
  // 58%  -> Balanced: clear curved glass (light 0.56, dark 0.50)
  // 88%  -> Rich: crystal-clear iOS 26 optical glass (light 0.30, dark 0.25)
  // 100% -> ultra-clear lens (light 0.22, dark 0.18)
  const lightFill = lerp(0.95, 0.22, Math.pow(t, 0.92));
  const lightFillHi = Math.min(0.98, lightFill + lerp(0.03, 0.22, t));
  const darkFill = lerp(0.92, 0.19, Math.pow(t, 0.94));
  const darkFillHi = Math.min(0.96, darkFill + lerp(0.03, 0.11, t));

  // Sheets & context menus stay slightly higher-contrast than floating capsules
  // while still revealing rich blurred artwork & color wash (matching iOS 26 Safari popover)
  const sheetLight = lerp(0.97, 0.48, t);
  const sheetDark = lerp(0.95, 0.44, t);

  // Optical blur curve:
  // iOS 26 Rich glass uses crisp medium optical blur + very high saturation so colors
  // and shapes stay recognizable and luminous through the lens rather than muddy grey!
  // 0%: 4px, 25% (Soft): 12px, 58% (Balanced): 19px, 88% (Rich): 16px-22px depending on layer
  const blurCapsule =
    t <= 0.55
      ? lerp(4, 18, t / 0.55)
      : lerp(18, 14, (t - 0.55) / 0.45);
  const blurSheet = lerp(6, 26, Math.pow(t, 0.78));
  const blurSoft = lerp(4, 15, t);
  const saturation = Math.round(lerp(110, 245, Math.pow(t, 0.85)));

  // Optical refraction, specular bevel, chromatic dispersion, and ambient artwork tint
  const refract = Number(lerp(0, 1, Math.pow(t, 1.15)).toFixed(3));
  const specular = Number(lerp(0.18, 1, Math.pow(t, 0.85)).toFixed(3));
  const chroma = Number(Math.max(0, (t - 0.22) / 0.78).toFixed(3));
  const tintAlpha = Number(lerp(0.03, 0.28, Math.pow(t, 1.05)).toFixed(3));
  const borderAlpha = Number(lerp(0.09, 0.34, t).toFixed(3));
  const shadowAlpha = Number(lerp(0.08, 0.24, t).toFixed(3));
  const shadowDarkAlpha = Number(lerp(0.4, 0.72, t).toFixed(3));
  const animFactor = reduceMotion ? 0 : Number(lerp(0.25, 1, t).toFixed(3));

  // Interaction deformation intensity
  const hoverScale = reduceMotion ? 1 : Number(lerp(1.003, 1.018, t).toFixed(4));
  const hoverLiftPx = reduceMotion ? 0 : Number(lerp(-0.5, -2.5, t).toFixed(2));
  const pressScale = reduceMotion ? 0.99 : Number(lerp(0.985, 0.94, t).toFixed(4));

  // SVG displacement lens parameters (used safely on Chromium/Blink when intensity > 18%)
  const enableSvgRefraction =
    !reducedTransparency && !reduceMotion && effectiveLevel >= 18 && supportsSvgBackdropRefraction();
  const displacementScalePill = enableSvgRefraction ? Number(lerp(3, 24, Math.pow(t, 1.1)).toFixed(1)) : 0;
  const displacementScaleCircle = enableSvgRefraction ? Number(lerp(4, 28, Math.pow(t, 1.1)).toFixed(1)) : 0;
  const chromaOffsetPx = enableSvgRefraction ? Number(lerp(0, 1.8, Math.max(0, (t - 0.35) / 0.65)).toFixed(2)) : 0;

  return {
    effectiveLevel,
    preset,
    displacementScalePill,
    displacementScaleCircle,
    chromaOffsetPx,
    enableSvgRefraction,
    cssVars: {
      '--wc-lg-level': String(effectiveLevel),
      '--wc-lg-t': t.toFixed(3),
      '--wc-lg-light-fill': lightFill.toFixed(3),
      '--wc-lg-light-fill-hi': lightFillHi.toFixed(3),
      '--wc-lg-dark-fill': darkFill.toFixed(3),
      '--wc-lg-dark-fill-hi': darkFillHi.toFixed(3),
      '--wc-lg-sheet-light': sheetLight.toFixed(3),
      '--wc-lg-sheet-dark': sheetDark.toFixed(3),
      '--wc-lg-blur': `${blurCapsule.toFixed(1)}px`,
      '--wc-lg-blur-heavy': `${blurSheet.toFixed(1)}px`,
      '--wc-lg-blur-soft': `${blurSoft.toFixed(1)}px`,
      '--wc-lg-sat': `${saturation}%`,
      '--wc-lg-bright-light': lerp(1.0, 1.08, t).toFixed(3),
      '--wc-lg-bright-dark': lerp(0.96, 1.06, t).toFixed(3),
      '--wc-lg-refract': String(refract),
      '--wc-lg-specular': String(specular),
      '--wc-lg-chroma': String(chroma),
      '--wc-lg-tint': String(tintAlpha),
      '--wc-lg-shadow-alpha': String(shadowAlpha),
      '--wc-lg-shadow-dark-alpha': String(shadowDarkAlpha),
      '--wc-lg-anim': String(animFactor),
      '--wc-lg-press-scale': String(pressScale),
      // Keep legacy CSS custom property names synchronized across all existing components
      '--wc-glass-blur': `${blurCapsule.toFixed(1)}px`,
      '--wc-glass-blur-heavy': `${blurSheet.toFixed(1)}px`,
      '--wc-glass-blur-soft': `${blurSoft.toFixed(1)}px`,
      '--wc-glass-sat': `${saturation}%`,
      '--wc-glass-tint-alpha': String(tintAlpha),
      '--wc-glass-bg-alpha': lightFill.toFixed(3),
      '--wc-glass-border-alpha': String(borderAlpha),
      '--wc-hover-scale': String(hoverScale),
      '--wc-hover-lift': `${hoverLiftPx}px`,
    },
  };
}

/**
 * Applies all centralized iOS 26 Liquid Glass tokens directly onto the root element
 * with zero layout thrash and zero interruption to media playback.
 */
export function applyLiquidGlassTokens(
  root: HTMLElement,
  presetInput: GlassIntensity | undefined,
  levelInput: number | undefined,
  reduceMotion: boolean
): LiquidGlassComputedTokens {
  const reducedTransparency = prefersReducedTransparency();
  const computed = computeLiquidGlassTokens(
    presetInput,
    levelInput,
    reduceMotion,
    reducedTransparency
  );

  root.setAttribute('data-glass', computed.preset);
  root.setAttribute('data-glass-level', String(computed.effectiveLevel));
  root.classList.toggle('wc-svg-backdrop-refract', computed.enableSvgRefraction);
  root.classList.toggle('wc-reduced-transparency', reducedTransparency);

  for (const [key, value] of Object.entries(computed.cssVars)) {
    root.style.setProperty(key, value);
  }

  return computed;
}
