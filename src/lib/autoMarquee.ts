export interface AutoMarqueeFitResult {
  overflow: boolean;
  textWidth: number;
  containerWidth: number;
  overflowPx: number;
}

export interface AutoMarqueeLoopConfig {
  /** Total pixel distance for one seamless loop cycle (copy width + gap) */
  distancePx: number;
  /** Total duration of one cycle in milliseconds (initial pause + linear scroll) */
  totalDurationMs: number;
  /** Keyframe offset (0..1) where initial pause ends and scrolling starts */
  pauseOffset: number;
  /** Effective scrolling speed in px/s */
  speedPxPerSec: number;
}

export const DEFAULT_MARQUEE_GAP_PX = 40;
export const DEFAULT_MARQUEE_SPEED_PX_PER_SEC = 28;
export const DEFAULT_MARQUEE_INITIAL_DELAY_SEC = 1.25;
export const OVERFLOW_EPSILON_PX = 1.5;

/**
 * Pure overflow detector comparing actual rendered single-line text width
 * against its available container width.
 */
export function evaluateSingleLineOverflow(
  textWidth: number,
  containerWidth: number,
  epsilonPx = OVERFLOW_EPSILON_PX
): AutoMarqueeFitResult {
  if (
    !Number.isFinite(textWidth) ||
    !Number.isFinite(containerWidth) ||
    textWidth <= 0 ||
    containerWidth <= 0
  ) {
    return {
      overflow: false,
      textWidth: 0,
      containerWidth: 0,
      overflowPx: 0,
    };
  }

  const normalizedTextWidth = Math.round(textWidth * 100) / 100;
  const normalizedContainerWidth = Math.round(containerWidth * 100) / 100;
  const overflowPx = Math.max(0, normalizedTextWidth - normalizedContainerWidth);
  const overflow = overflowPx > epsilonPx;

  return {
    overflow,
    textWidth: normalizedTextWidth,
    containerWidth: normalizedContainerWidth,
    overflowPx: overflow ? Math.round(overflowPx * 100) / 100 : 0,
  };
}

/**
 * Computes consistent-speed, seamless loop timing for duplicated marquee text.
 * Because copy 2 sits at exact offset `distancePx = textWidth + gapPx`,
 * translating from 0 -> -distancePx wraps back to 0 with zero jump or gap.
 */
export function computeSeamlessMarqueeLoop(params: {
  textWidth: number;
  gapPx?: number;
  speedPxPerSec?: number;
  initialDelaySec?: number;
}): AutoMarqueeLoopConfig {
  const safeTextWidth = Math.max(1, params.textWidth);
  const gapPx = Math.max(16, params.gapPx ?? DEFAULT_MARQUEE_GAP_PX);
  const speedPxPerSec = Math.max(12, params.speedPxPerSec ?? DEFAULT_MARQUEE_SPEED_PX_PER_SEC);
  const initialDelaySec = Math.max(0, params.initialDelaySec ?? DEFAULT_MARQUEE_INITIAL_DELAY_SEC);

  const distancePx = Math.round((safeTextWidth + gapPx) * 100) / 100;
  const scrollSec = Math.max(2.0, distancePx / speedPxPerSec);
  const totalSec = initialDelaySec + scrollSec;
  const pauseOffset =
    initialDelaySec <= 0 ? 0 : Math.min(0.45, Math.max(0.02, initialDelaySec / totalSec));

  return {
    distancePx,
    totalDurationMs: Math.round(totalSec * 1000),
    pauseOffset,
    speedPxPerSec: distancePx / scrollSec,
  };
}

/**
 * Determines whether the marquee should actively run its GPU animation.
 */
export function shouldRunAutoMarquee(params: {
  overflow: boolean;
  textWidth: number;
  motionDisabled: boolean;
  isOnScreen: boolean;
  isPageVisible: boolean;
}): boolean {
  return (
    params.overflow &&
    params.textWidth > 0 &&
    !params.motionDisabled &&
    params.isOnScreen &&
    params.isPageVisible
  );
}
