import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface MarqueeTitleProps {
  title: string;
  className?: string;
  /** Optional key (e.g. track ID) to guarantee clean animation reset on track change */
  trackKey?: string;
  /** Gap in pixels between repeated text copies when scrolling */
  gapPx?: number;
  /** Scroll speed in pixels per second (default: 30 px/s, Apple Music pacing) */
  speedPxPerSec?: number;
  /** Initial readable pause in seconds before scrolling begins (default: 1.4s) */
  initialDelaySec?: number;
  /** Explicitly disable motion (also respects prefers-reduced-motion & .reduce-motion) */
  reduceMotion?: boolean;
}

/**
 * Apple Music-style single-line horizontal marquee title.
 * - Always occupies strictly ONE line (never wraps).
 * - Measures real text width vs container width via ResizeObserver + font load.
 * - Short titles stay stationary with zero fade or motion.
 * - Overflowing titles scroll smoothly on GPU compositor (translate3d) at ~30 px/s
 *   with a brief initial pause, seamless duplicate loop, and soft edge feathering.
 */
export const MarqueeTitle: React.FC<MarqueeTitleProps> = ({
  title,
  className = '',
  trackKey,
  gapPx = 44,
  speedPxPerSec = 30,
  initialDelaySec = 1.4,
  reduceMotion = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [metrics, setMetrics] = useState<{ overflow: boolean; textWidth: number }>({
    overflow: false,
    textWidth: 0,
  });
  const [prefersReduced, setPrefersReduced] = useState(false);

  // Detect OS / app reduced-motion preferences
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      const rootReduced = document.documentElement.classList.contains('reduce-motion');
      setPrefersReduced(mq.matches || rootReduced);
    };
    sync();
    mq.addEventListener?.('change', sync);
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      mq.removeEventListener?.('change', sync);
      mo.disconnect();
    };
  }, []);

  const motionDisabled = reduceMotion || prefersReduced;

  // Measure real text width against available container width
  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    const compute = () => {
      const containerWidth = container.clientWidth;
      const textWidth = Math.ceil(measure.getBoundingClientRect().width);
      if (containerWidth <= 0 || textWidth <= 0) return;
      const isOverflow = textWidth > containerWidth + 2;
      setMetrics((prev) =>
        prev.overflow === isOverflow && prev.textWidth === textWidth
          ? prev
          : { overflow: isOverflow, textWidth }
      );
    };

    compute();
    const raf = requestAnimationFrame(compute);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(compute) : null;
    ro?.observe(container);
    ro?.observe(measure);

    let cancelled = false;
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      (document as any).fonts.ready.then(() => {
        if (!cancelled) compute();
      });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [title, trackKey, className]);

  // GPU-composited seamless continuous horizontal scroll via Web Animations API
  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    if (!metrics.overflow || motionDisabled || metrics.textWidth <= 0) {
      trackEl.style.transform = 'translate3d(0px, 0, 0)';
      return;
    }

    const distance = metrics.textWidth + gapPx;
    const scrollSec = Math.max(2.5, distance / Math.max(12, speedPxPerSec));
    const totalSec = initialDelaySec + scrollSec;
    const pauseOffset = Math.min(0.4, Math.max(0.05, initialDelaySec / totalSec));

    if (typeof trackEl.animate !== 'function') return;

    const anim = trackEl.animate(
      [
        { transform: 'translate3d(0px, 0, 0)', offset: 0 },
        { transform: 'translate3d(0px, 0, 0)', offset: pauseOffset },
        { transform: `translate3d(-${distance}px, 0, 0)`, offset: 1 },
      ],
      {
        duration: totalSec * 1000,
        iterations: Infinity,
        easing: 'linear',
      }
    );

    return () => {
      anim.cancel();
      if (trackEl) {
        trackEl.style.transform = 'translate3d(0px, 0, 0)';
      }
    };
  }, [metrics.overflow, metrics.textWidth, motionDisabled, gapPx, speedPxPerSec, initialDelaySec, title, trackKey]);

  const animateActive = metrics.overflow && !motionDisabled;

  return (
    <div
      ref={containerRef}
      className={`relative block w-full overflow-hidden wc-marquee-nowrap ${
        animateActive ? 'wc-marquee-edge-mask' : ''
      }`}
    >
      {/* Hidden single-line width probe (always exact intrinsic text width) */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className={`invisible pointer-events-none select-none absolute top-0 left-0 inline-block wc-marquee-nowrap ${className}`}
      >
        {title}
      </span>

      {animateActive ? (
        <div
          key={`${trackKey || ''}_${title}`}
          ref={trackRef}
          className="inline-flex items-baseline will-change-transform wc-marquee-nowrap pl-2 -ml-2"
        >
          <span className={`inline-block shrink-0 wc-marquee-nowrap ${className}`}>{title}</span>
          <span
            aria-hidden="true"
            style={{ width: `${gapPx}px` }}
            className="inline-block shrink-0"
          />
          <span
            aria-hidden="true"
            className={`inline-block shrink-0 wc-marquee-nowrap ${className}`}
          >
            {title}
          </span>
        </div>
      ) : (
        <span
          className={`block w-full wc-marquee-nowrap ${
            metrics.overflow ? 'truncate' : ''
          } ${className}`}
        >
          {title}
        </span>
      )}
    </div>
  );
};
