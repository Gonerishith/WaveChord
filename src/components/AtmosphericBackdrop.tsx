import React, { useEffect, useState } from 'react';
import type { AtmosphericPalette } from '../lib/blending';
import { toFastBackdropUrl } from '../lib/colorExtract';

interface AtmosphericBackdropProps {
  artwork?: string;
  atmosphere: AtmosphericPalette;
  variant?: 'hero-page' | 'now-playing' | 'lyrics' | 'sheet';
  reduceMotion?: boolean;
  playerTheme?: 'default' | 'legacy' | 'simple';
}

const CrossfadeArtworkImg: React.FC<{
  artwork?: string;
  className: string;
  reduceMotion?: boolean;
}> = React.memo(({ artwork, className }) => {
  const fastArtwork = toFastBackdropUrl(artwork);
  if (!fastArtwork) return null;

  return (
    <img
      key={fastArtwork}
      src={fastArtwork}
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      className={`absolute inset-0 transform-gpu ${className}`}
    />
  );
});

CrossfadeArtworkImg.displayName = 'CrossfadeArtworkImg';

/**
 * Shared seamless atmospheric artwork wash and dual-tone ambient scrim.
 * Layers dominant-color base gradients, downsampled GPU-friendly blurred artwork blooms,
 * warm/cool radial depth, and continuous readability fades with 0% hard seams.
 */
export const AtmosphericBackdrop: React.FC<AtmosphericBackdropProps> = React.memo(({
  artwork,
  atmosphere,
  variant = 'hero-page',
  reduceMotion = false,
  playerTheme = 'default',
}) => {
  const [systemReduceMotion, setSystemReduceMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemReduceMotion(e.matches);
    setSystemReduceMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const effectiveReduceMotion = Boolean(reduceMotion || systemReduceMotion);

  const [prevGradient, setPrevGradient] = useState<string | null>(null);
  const [currGradient, setCurrGradient] = useState<string>(atmosphere.pageGradient);
  const [gradFadedIn, setGradFadedIn] = useState<boolean>(true);

  useEffect(() => {
    if (atmosphere.pageGradient === currGradient) return;
    setPrevGradient(currGradient);
    setCurrGradient(atmosphere.pageGradient);
    if (effectiveReduceMotion) {
      setGradFadedIn(true);
      setPrevGradient(null);
      return;
    }
    setGradFadedIn(false);
    const raf = window.requestAnimationFrame(() => {
      setGradFadedIn(true);
    });
    const cleanupTimer = window.setTimeout(() => {
      setPrevGradient(null);
    }, 620);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(cleanupTimer);
    };
  }, [atmosphere.pageGradient, currGradient, effectiveReduceMotion]);

  if (variant === 'lyrics') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
        <div
          className={`absolute inset-0 ${effectiveReduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
            gradFadedIn ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ backgroundImage: currGradient }}
        />
        <div className="absolute inset-0 opacity-55">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-150 blur-[50px] saturate-[1.36]"
            reduceMotion={effectiveReduceMotion}
          />
        </div>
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
    if (playerTheme === 'simple') {
      return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="absolute inset-0 bg-neutral-950/90" />
          <div
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage: `linear-gradient(180deg, ${atmosphere.midRgba(0.28)} 0%, ${atmosphere.abyss} 100%)`,
            }}
          />
        </div>
      );
    }

    if (playerTheme === 'legacy') {
      return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="absolute inset-0" style={{ backgroundImage: currGradient }} />
          {/* Legacy drifting glowing ambient orbs */}
          <div
            className={`absolute -top-24 -left-24 w-96 h-96 rounded-full blur-[80px] opacity-65 ${
              effectiveReduceMotion ? '' : 'animate-pulse'
            }`}
            style={{ backgroundColor: atmosphere.highlightColor }}
          />
          <div
            className={`absolute top-1/3 -right-20 w-80 h-80 rounded-full blur-[90px] opacity-50 ${
              effectiveReduceMotion ? '' : 'animate-pulse'
            }`}
            style={{ backgroundColor: atmosphere.secondaryGlowRgba(0.8) }}
          />
          <div
            className={`absolute -bottom-10 left-1/4 w-96 h-96 rounded-full blur-[100px] opacity-60 ${
              effectiveReduceMotion ? '' : 'animate-pulse'
            }`}
            style={{ backgroundColor: atmosphere.midRgba(0.9) }}
          />
          <div className="absolute inset-0 opacity-40">
            <CrossfadeArtworkImg
              artwork={artwork}
              className="w-full h-full object-cover scale-150 blur-[54px] saturate-[1.35]"
              reduceMotion={effectiveReduceMotion}
            />
          </div>
          <div className="absolute inset-0" style={{ backgroundImage: atmosphere.nowPlayingScrimGradient }} />
        </div>
      );
    }

    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {/* Layer 1: Calibrated multi-stop dominant-color base with smooth crossfade */}
        {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
        <div
          className={`absolute inset-0 ${effectiveReduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
            gradFadedIn ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ backgroundImage: currGradient }}
        />

        {/* Layer 2: Full-screen GPU-friendly blurred artwork backdrop */}
        <div className="absolute inset-0 opacity-60">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-150 blur-[54px] saturate-[1.35]"
            reduceMotion={effectiveReduceMotion}
          />
        </div>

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
        <div className="absolute inset-0 opacity-28">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-135 blur-[44px] saturate-[1.24]"
            reduceMotion={effectiveReduceMotion}
          />
        </div>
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

  // 'hero-page': Artist Profile & Album Details fixed full-viewport atmospheric canvas
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 md:left-64 overflow-hidden z-0 transform-gpu"
      style={{ backgroundColor: atmosphere.abyss }}
    >
      {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
      <div
        className={`absolute inset-0 ${effectiveReduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
          gradFadedIn ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ backgroundImage: currGradient }}
      />

      <div
        className="absolute inset-0"
        style={{
          backgroundImage: atmosphere.heroReadabilityScrimGradient,
        }}
      />
    </div>
  );
});

AtmosphericBackdrop.displayName = 'AtmosphericBackdrop';
