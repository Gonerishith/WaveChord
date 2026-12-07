import React from 'react';
import type { AtmosphericPalette } from '../lib/blending';

interface AtmosphericBackdropProps {
  artwork?: string;
  atmosphere: AtmosphericPalette;
  variant?: 'hero-page' | 'now-playing' | 'lyrics' | 'sheet';
  reduceMotion?: boolean;
}

/**
 * Shared seamless atmospheric artwork wash and dual-tone ambient scrim.
 * Layers dominant-color base gradients, deeply blurred artwork blooms,
 * warm/cool radial depth, and continuous readability fades with 0% hard seams.
 */
export const AtmosphericBackdrop: React.FC<AtmosphericBackdropProps> = ({
  artwork,
  atmosphere,
  variant = 'hero-page',
  reduceMotion = false,
}) => {
  if (variant === 'lyrics') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div
          className="absolute inset-0"
          style={{ backgroundImage: atmosphere.pageGradient }}
        />
        {artwork && (
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover scale-155 blur-[92px] saturate-[1.38] opacity-55 ${
              !reduceMotion ? 'transition-opacity duration-700' : ''
            }`}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 20% 15%, ${atmosphere.midRgba(0.55)} 0%, transparent 64%)`,
              `radial-gradient(circle at 82% 84%, ${atmosphere.secondaryGlowRgba(0.45)} 0%, transparent 68%)`,
              `linear-gradient(180deg, ${atmosphere.midRgba(0.32)} 0%, ${atmosphere.deepRgba(0.76)} 68%, ${atmosphere.abyss} 100%)`,
            ].join(', '),
          }}
        />
      </div>
    );
  }

  if (variant === 'now-playing') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {/* Layer 1: Calibrated multi-stop dominant-color base */}
        <div
          className="absolute inset-0"
          style={{ backgroundImage: atmosphere.pageGradient }}
        />

        {/* Layer 2: Full-screen deeply blurred artwork backdrop */}
        {artwork && (
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover scale-155 blur-[96px] saturate-[1.36] opacity-60 ${
              !reduceMotion ? 'transition-opacity duration-700' : ''
            }`}
          />
        )}

        {/* Layer 3: Soft warm/cool radial blooms + gentle bottom readability fade */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(85% 58% at 20% 18%, ${atmosphere.midRgba(0.42)} 0%, transparent 64%)`,
              `radial-gradient(80% 56% at 84% 72%, ${atmosphere.secondaryGlowRgba(0.34)} 0%, transparent 66%)`,
              atmosphere.nowPlayingScrimGradient,
            ].join(', '),
          }}
        />
      </div>
    );
  }

  if (variant === 'sheet') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {artwork && (
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-140 blur-[82px] saturate-[1.24] opacity-28"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 50% 12%, ${atmosphere.midRgba(0.55)} 0%, transparent 68%)`,
              `radial-gradient(circle at 86% 76%, ${atmosphere.secondaryGlowRgba(0.28)} 0%, transparent 58%)`,
              `linear-gradient(180deg, ${atmosphere.headerRgba(0.76)} 0%, ${atmosphere.deepRgba(0.95)} 60%, ${atmosphere.abyss} 100%)`,
            ].join(', '),
          }}
        />
      </div>
    );
  }

  // 'hero-page': Artist Profile & Album Details unified full-page atmospheric canvas
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0"
    >
      {/* Layer 1: Seamless multi-stop dominant palette spanning the entire page */}
      <div
        className="absolute inset-0"
        style={{ backgroundImage: atmosphere.pageGradient }}
      />

      {/* Layer 2: Tall, gradually feathered blurred artwork backdrop (never clips at hero height) */}
      {artwork && (
        <div className="absolute inset-x-0 top-0 h-[1360px] overflow-hidden opacity-68 wc-backdrop-feather-bottom">
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover scale-135 blur-[90px] saturate-[1.34] ${
              !reduceMotion ? 'transition-opacity duration-700' : ''
            }`}
          />
        </div>
      )}

      {/* Layer 3: Dual radial ambient blooms + continuous vertical depth fade across entire page */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            `radial-gradient(75% 480px at 22% 180px, ${atmosphere.midRgba(0.32)} 0%, transparent 66%)`,
            `radial-gradient(70% 520px at 84% 480px, ${atmosphere.secondaryGlowRgba(0.3)} 0%, transparent 68%)`,
            atmosphere.heroReadabilityScrimGradient,
          ].join(', '),
        }}
      />
    </div>
  );
};
