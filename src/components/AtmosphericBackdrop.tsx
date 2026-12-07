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
 * Implements Apple Music / BitChord quality continuous background blending
 * with 0% visible boundary lines.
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
        {artwork && (
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover scale-155 blur-[88px] saturate-[1.35] opacity-52 ${
              !reduceMotion ? 'transition-opacity duration-700' : ''
            }`}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 20% 15%, ${atmosphere.midRgba(0.58)} 0%, transparent 64%)`,
              `radial-gradient(circle at 82% 84%, ${atmosphere.secondaryGlowRgba(0.48)} 0%, transparent 68%)`,
              `linear-gradient(180deg, ${atmosphere.midRgba(0.32)} 0%, ${atmosphere.deepRgba(0.72)} 100%)`,
            ].join(', '),
          }}
        />
      </div>
    );
  }

  if (variant === 'now-playing') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {artwork && (
          <img
            src={artwork}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-160 blur-[92px] saturate-[1.3] opacity-48"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 24% 15%, ${atmosphere.midRgba(0.48)} 0%, transparent 60%)`,
              `radial-gradient(circle at 80% 82%, ${atmosphere.secondaryGlowRgba(0.32)} 0%, transparent 65%)`,
              `linear-gradient(180deg, rgba(0, 0, 0, 0.12) 0%, ${atmosphere.deepRgba(0.82)} 65%, ${atmosphere.deep} 100%)`,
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
            className="w-full h-full object-cover scale-140 blur-[78px] saturate-[1.22] opacity-26"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: [
              `radial-gradient(circle at 50% 12%, ${atmosphere.midRgba(0.55)} 0%, transparent 68%)`,
              `radial-gradient(circle at 86% 76%, ${atmosphere.secondaryGlowRgba(0.25)} 0%, transparent 58%)`,
              `linear-gradient(180deg, ${atmosphere.headerRgba(0.78)} 0%, ${atmosphere.deepRgba(0.97)} 60%, rgb(6, 6, 9) 100%)`,
            ].join(', '),
          }}
        />
      </div>
    );
  }

  // 'hero-page': Artist Profile & Album Details extended seamless blurred artwork wash
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[1280px] overflow-hidden opacity-62 wc-artwork-mask-bottom"
    >
      {artwork && (
        <img
          src={artwork}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-130 blur-[82px] saturate-[1.35]"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            `radial-gradient(circle at 25% 18%, ${atmosphere.midRgba(0.28)} 0%, transparent 60%)`,
            `radial-gradient(circle at 80% 45%, ${atmosphere.secondaryGlowRgba(0.3)} 0%, transparent 58%)`,
            `linear-gradient(180deg, ${atmosphere.midRgba(0.22)} 0%, ${atmosphere.midRgba(0.72)} 48%, ${atmosphere.deep} 100%)`,
          ].join(', '),
        }}
      />
    </div>
  );
};
