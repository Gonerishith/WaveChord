import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  computeSeamlessMarqueeLoop,
  DEFAULT_MARQUEE_GAP_PX,
  DEFAULT_MARQUEE_INITIAL_DELAY_SEC,
  DEFAULT_MARQUEE_SPEED_PX_PER_SEC,
  evaluateSingleLineOverflow,
  shouldRunAutoMarquee,
} from '../lib/autoMarquee';

export type AutoMarqueeTag = 'span' | 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'div';

export interface AutoMarqueeTextProps {
  /** Text content to display on a single line and scroll smoothly if it overflows */
  text: string;
  /** Semantic element for the stationary/primary text node (default: 'span') */
  as?: AutoMarqueeTag;
  /** Typography classes (font, size, weight, color, tracking, leading, drop-shadow) */
  className?: string;
  /** Optional wrapper container classes (e.g. mt-1, flex-1) */
  containerClassName?: string;
  /** Optional inline styles forwarded to the text (e.g. dynamic artwork theme color) */
  style?: React.CSSProperties;
  /** Optional stable key (e.g. track ID) to guarantee immediate reset when metadata changes */
  resetKey?: string;
  /** Measured pixel gap between repeated text copies during seamless looping (default: 40) */
  gapPx?: number;
  /** Consistent horizontal scroll speed in pixels per second (default: 28) */
  speedPxPerSec?: number;
  /** Brief initial pause in seconds before scrolling begins (default: 1.25) */
  initialDelaySec?: number;
  /** Explicitly disable motion (also automatically respects prefers-reduced-motion & .reduce-motion) */
  reduceMotion?: boolean;
  /** Text alignment when stationary (default: 'left') */
  align?: 'left' | 'center';
  /** Opt-in smooth horizontal marquee scrolling when overflowing (default: false — static single-line ellipsis) */
  enableMarquee?: boolean;
}

// ---------------------------------------------------------------------------
// Shared singleton environment observers (avoids N MutationObservers & listeners)
// ---------------------------------------------------------------------------
type EnvState = { prefersReduced: boolean; isPageVisible: boolean };
const envListeners = new Set<() => void>();
let envInitialized = false;
let currentEnv: EnvState = {
  prefersReduced: false,
  isPageVisible: typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true,
};

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const rootReduced = document.documentElement.classList.contains('reduce-motion');
  return Boolean(mq?.matches || rootReduced);
}

function readPageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState !== 'hidden';
}

function notifyEnvListeners() {
  const nextReduced = readReducedMotion();
  const nextVisible = readPageVisible();
  if (
    nextReduced === currentEnv.prefersReduced &&
    nextVisible === currentEnv.isPageVisible
  ) {
    return;
  }
  currentEnv = { prefersReduced: nextReduced, isPageVisible: nextVisible };
  envListeners.forEach((cb) => cb());
}

function ensureEnvInitialized() {
  if (envInitialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  envInitialized = true;
  currentEnv = {
    prefersReduced: readReducedMotion(),
    isPageVisible: readPageVisible(),
  };

  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  mq?.addEventListener?.('change', notifyEnvListeners);

  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(notifyEnvListeners);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  document.addEventListener('visibilitychange', notifyEnvListeners);
}

function useMarqueeEnvironment(): EnvState {
  const [state, setState] = useState<EnvState>(() => {
    ensureEnvInitialized();
    return currentEnv;
  });

  useEffect(() => {
    ensureEnvInitialized();
    const sync = () => {
      setState((prev) =>
        prev.prefersReduced === currentEnv.prefersReduced &&
        prev.isPageVisible === currentEnv.isPageVisible
          ? prev
          : currentEnv
      );
    };
    sync();
    envListeners.add(sync);
    return () => {
      envListeners.delete(sync);
    };
  }, []);

  return state;
}

const StaticEllipsisText: React.FC<AutoMarqueeTextProps> = ({
  text,
  as = 'span',
  className = '',
  containerClassName = '',
  style,
  align = 'left',
}) => {
  const safeText = text ?? '';
  const Tag = as;
  const isHeadingTag = as === 'h1' || as === 'h2' || as === 'h3' || as === 'h4';
  const headingFontClass = isHeadingTag ? 'font-display' : '';
  const alignClass = align === 'center' ? 'text-center' : 'text-left';

  return (
    <div
      className={`relative block w-full min-w-0 max-w-full overflow-hidden wc-marquee-nowrap ${containerClassName}`}
    >
      <Tag
        style={style}
        className={`block w-full min-w-0 truncate wc-marquee-nowrap ${alignClass} ${headingFontClass} ${className}`}
      >
        {safeText}
      </Tag>
    </div>
  );
};

const AnimatedMarqueeText: React.FC<AutoMarqueeTextProps> = ({
  text,
  as = 'span',
  className = '',
  containerClassName = '',
  style,
  resetKey,
  gapPx = DEFAULT_MARQUEE_GAP_PX,
  speedPxPerSec = DEFAULT_MARQUEE_SPEED_PX_PER_SEC,
  initialDelaySec = DEFAULT_MARQUEE_INITIAL_DELAY_SEC,
  reduceMotion = false,
  align = 'left',
}) => {
  const safeText = text ?? '';
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const copy1Ref = useRef<HTMLSpanElement>(null);
  const copy2Ref = useRef<HTMLSpanElement>(null);
  const animRef = useRef<Animation | null>(null);

  const [metrics, setMetrics] = useState<{ overflow: boolean; textWidth: number }>({
    overflow: false,
    textWidth: 0,
  });
  const [isOnScreen, setIsOnScreen] = useState(true);

  const { prefersReduced, isPageVisible } = useMarqueeEnvironment();
  const motionDisabled = reduceMotion || prefersReduced;

  // 1. Pause off-screen instances efficiently via IntersectionObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsOnScreen(entry.isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // 2. Measure real rendered text width vs available container width
  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    // Immediately cancel any previous animation & reset position on text/resetKey change
    if (animRef.current) {
      animRef.current.cancel();
      animRef.current = null;
    }
    if (trackRef.current) {
      trackRef.current.getAnimations?.().forEach((a) => a.cancel());
      trackRef.current.style.transform = 'translate3d(0px, 0, 0)';
    }

    const compute = () => {
      const containerWidth = container.getBoundingClientRect().width || container.clientWidth;
      const textWidth = measure.getBoundingClientRect().width;
      const fit = evaluateSingleLineOverflow(textWidth, containerWidth);

      setMetrics((prev) =>
        prev.overflow === fit.overflow && Math.abs(prev.textWidth - fit.textWidth) < 0.5
          ? prev
          : { overflow: fit.overflow, textWidth: fit.textWidth }
      );
    };

    compute();
    const raf = requestAnimationFrame(compute);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(compute) : null;
    ro?.observe(container);
    ro?.observe(measure);

    const onViewportChange = () => compute();
    window.addEventListener('resize', onViewportChange, { passive: true });
    window.addEventListener('orientationchange', onViewportChange, { passive: true });

    let cancelled = false;
    const fontSet = typeof document !== 'undefined' ? (document as any).fonts : null;
    if (fontSet?.ready) {
      fontSet.ready.then(() => {
        if (!cancelled) compute();
      });
    }
    fontSet?.addEventListener?.('loadingdone', compute);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
      fontSet?.removeEventListener?.('loadingdone', compute);
    };
  }, [safeText, resetKey, className]);

  const animateActive = metrics.overflow && !motionDisabled;
  const shouldRun = shouldRunAutoMarquee({
    overflow: metrics.overflow,
    textWidth: metrics.textWidth,
    motionDisabled,
    isOnScreen,
    isPageVisible,
  });

  // 3. Single GPU-composited seamless duplicated-text loop via Web Animations API
  useLayoutEffect(() => {
    const trackEl = trackRef.current;

    if (animRef.current) {
      animRef.current.cancel();
      animRef.current = null;
    }

    if (!trackEl) return;

    // Cancel any pre-existing Web Animations on trackEl so competing loops never overlap
    trackEl.getAnimations?.().forEach((a) => a.cancel());

    if (!animateActive || !shouldRun) {
      trackEl.style.transform = 'translate3d(0px, 0, 0)';
      return;
    }

    if (typeof trackEl.animate !== 'function') return;

    // Measure exact distance between copy 1 and copy 2 for sub-pixel-accurate loop wrap
    let exactDistance = metrics.textWidth + gapPx;
    const c1 = copy1Ref.current;
    const c2 = copy2Ref.current;
    if (c1 && c2) {
      const measuredStep = c2.getBoundingClientRect().left - c1.getBoundingClientRect().left;
      if (Number.isFinite(measuredStep) && measuredStep > metrics.textWidth * 0.5) {
        exactDistance = Math.round(measuredStep * 100) / 100;
      }
    }

    const loop = computeSeamlessMarqueeLoop({
      textWidth: exactDistance - gapPx,
      gapPx,
      speedPxPerSec,
      initialDelaySec,
    });

    const anim = trackEl.animate(
      [
        { transform: 'translate3d(0px, 0, 0)', offset: 0 },
        ...(loop.pauseOffset > 0
          ? [{ transform: 'translate3d(0px, 0, 0)', offset: loop.pauseOffset }]
          : []),
        { transform: `translate3d(-${loop.distancePx}px, 0, 0)`, offset: 1 },
      ],
      {
        duration: loop.totalDurationMs,
        iterations: Infinity,
        easing: 'linear',
      }
    );

    animRef.current = anim;

    return () => {
      anim.cancel();
      if (animRef.current === anim) {
        animRef.current = null;
      }
      if (trackEl) {
        trackEl.style.transform = 'translate3d(0px, 0, 0)';
      }
    };
  }, [
    animateActive,
    shouldRun,
    metrics.textWidth,
    gapPx,
    speedPxPerSec,
    initialDelaySec,
    safeText,
    resetKey,
  ]);

  const Tag = as;
  const isHeadingTag = as === 'h1' || as === 'h2' || as === 'h3' || as === 'h4';
  const headingFontClass = isHeadingTag ? 'font-display' : '';
  const instanceKey = `${resetKey ?? ''}::${safeText}`;
  const alignClass = align === 'center' && !animateActive ? 'text-center' : 'text-left';

  return (
    <div
      ref={containerRef}
      className={`relative block w-full min-w-0 max-w-full overflow-hidden wc-marquee-nowrap ${
        animateActive ? 'wc-marquee-edge-mask' : ''
      } ${containerClassName}`}
    >
      {/* Fully clipped hidden probe measures true single-line text width without ever expanding layout */}
      <span
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden pointer-events-none select-none"
      >
        <span
          ref={measureRef}
          className={`invisible absolute top-0 left-0 inline-block wc-marquee-nowrap ${headingFontClass} ${className}`}
        >
          {safeText}
        </span>
      </span>

      {animateActive ? (
        <div
          key={instanceKey}
          ref={trackRef}
          className="inline-flex items-baseline flex-nowrap will-change-transform wc-marquee-nowrap"
        >
          <Tag
            ref={copy1Ref as React.Ref<never>}
            style={style}
            className={`inline-block shrink-0 wc-marquee-nowrap ${headingFontClass} ${className}`}
          >
            {safeText}
          </Tag>
          <span
            aria-hidden="true"
            style={{ width: `${gapPx}px` }}
            className="inline-block shrink-0"
          />
          <span
            ref={copy2Ref}
            aria-hidden="true"
            style={style}
            className={`inline-block shrink-0 wc-marquee-nowrap ${headingFontClass} ${className}`}
          >
            {safeText}
          </span>
        </div>
      ) : (
        <Tag
          style={style}
          className={`block w-full min-w-0 wc-marquee-nowrap ${alignClass} ${
            metrics.overflow ? 'truncate' : ''
          } ${headingFontClass} ${className}`}
        >
          {safeText}
        </Tag>
      )}
    </div>
  );
};

/**
 * Single-line text component for WaveChord.
 * - Defaults to static single-line ellipsis (`enableMarquee={false}`) with zero observers or animations.
 * - When `enableMarquee={true}` (reserved exclusively for Main Player and Dock song titles),
 *   measures rendered width vs container width and runs one smooth GPU-composited marquee loop
 *   only when the text actually overflows.
 */
const AutoMarqueeTextInner: React.FC<AutoMarqueeTextProps> = (props) => {
  if (!props.enableMarquee) {
    return <StaticEllipsisText {...props} />;
  }
  return <AnimatedMarqueeText {...props} />;
};

export const AutoMarqueeText = React.memo(AutoMarqueeTextInner);
AutoMarqueeText.displayName = 'AutoMarqueeText';
