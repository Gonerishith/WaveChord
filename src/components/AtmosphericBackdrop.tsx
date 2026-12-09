import React, { useEffect, useState } from 'react';
import type { AtmosphericPalette } from '../lib/blending';
import { toFastBackdropUrl } from '../lib/colorExtract';

interface AtmosphericBackdropProps {
  artwork?: string;
  atmosphere: AtmosphericPalette;
  variant?: 'hero-page' | 'now-playing' | 'lyrics' | 'sheet';
  reduceMotion?: boolean;
}

const CrossfadeArtworkImg: React.FC<{
  artwork?: string;
  className: string;
  reduceMotion?: boolean;
}> = React.memo(({ artwork, className, reduceMotion = false }) => {
  const fastArtwork = toFastBackdropUrl(artwork);
  const [prevSrc, setPrevSrc] = useState<string | undefined>(undefined);
  const [currSrc, setCurrSrc] = useState<string | undefined>(fastArtwork);
  const [currReady, setCurrReady] = useState<boolean>(true);

  useEffect(() => {
    if (fastArtwork === currSrc) return;
    setPrevSrc(currSrc);
    setCurrSrc(fastArtwork);
    if (!fastArtwork || reduceMotion) {
      setCurrReady(true);
      setPrevSrc(undefined);
      return;
    }
    setCurrReady(false);
    let cancelled = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setCurrReady(true);
    }, 750);

    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      if (!cancelled) {
        window.clearTimeout(fallbackTimer);
        setCurrReady(true);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        window.clearTimeout(fallbackTimer);
        setCurrReady(true);
      }
    };
    img.src = fastArtwork;
    if (img.complete) {
      window.clearTimeout(fallbackTimer);
      setCurrReady(true);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [fastArtwork, currSrc, reduceMotion]);

  // Unmount the previous blurred layer once the crossfade completes to save GPU fill rate
  useEffect(() => {
    if (!currReady || !prevSrc) return;
    const cleanupTimer = window.setTimeout(
      () => setPrevSrc(undefined),
      reduceMotion ? 0 : 620
    );
    return () => window.clearTimeout(cleanupTimer);
  }, [currReady, prevSrc, reduceMotion]);

  if (!currSrc && !prevSrc) return null;

  return (
    <>
      {prevSrc && prevSrc !== currSrc && (
        <img
          src={prevSrc}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 transform-gpu ${className} opacity-100`}
        />
      )}
      {currSrc && (
        <img
          key={currSrc}
          src={currSrc}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 transform-gpu ${className} ${
            reduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out will-change-[opacity]'
          } ${currReady ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </>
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
}) => {
  const [prevGradient, setPrevGradient] = useState<string | null>(null);
  const [currGradient, setCurrGradient] = useState<string>(atmosphere.pageGradient);
  const [gradFadedIn, setGradFadedIn] = useState<boolean>(true);

  useEffect(() => {
    if (atmosphere.pageGradient === currGradient) return;
    setPrevGradient(currGradient);
    setCurrGradient(atmosphere.pageGradient);
    if (reduceMotion) {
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
  }, [atmosphere.pageGradient, currGradient, reduceMotion]);

  if (variant === 'lyrics') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
        <div
          className={`absolute inset-0 ${reduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
            gradFadedIn ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ backgroundImage: currGradient }}
        />
        <div className="absolute inset-0 opacity-55">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-150 blur-[50px] saturate-[1.36]"
            reduceMotion={reduceMotion}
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
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {/* Layer 1: Calibrated multi-stop dominant-color base with smooth crossfade */}
        {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
        <div
          className={`absolute inset-0 ${reduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
            gradFadedIn ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ backgroundImage: currGradient }}
        />

        {/* Layer 2: Full-screen GPU-friendly blurred artwork backdrop */}
        <div className="absolute inset-0 opacity-60">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-150 blur-[54px] saturate-[1.35]"
            reduceMotion={reduceMotion}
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
            reduceMotion={reduceMotion}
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

  // 'hero-page': Artist Profile & Album Details unified full-page atmospheric canvas
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0"
    >
      {prevGradient && <div className="absolute inset-0" style={{ backgroundImage: prevGradient }} />}
      <div
        className={`absolute inset-0 ${reduceMotion ? '' : 'transition-opacity duration-[520ms] ease-out'} ${
          gradFadedIn ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ backgroundImage: currGradient }}
      />

      {artwork && (
        <div className="absolute inset-x-0 top-0 h-[1360px] overflow-hidden opacity-68 wc-backdrop-feather-bottom">
          <CrossfadeArtworkImg
            artwork={artwork}
            className="w-full h-full object-cover scale-135 blur-[50px] saturate-[1.32]"
            reduceMotion={reduceMotion}
          />
        </div>
      )}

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
});

AtmosphericBackdrop.displayName = 'AtmosphericBackdrop';
