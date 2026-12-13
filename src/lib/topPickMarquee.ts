export interface MarqueeMeasurementInput {
  containerWidth: number;
  singleLineWidth: number;
  wrappedHeight: number;
  wrappedScrollWidth: number;
  lineHeightPx: number;
  maxLines: 1 | 2;
}

export interface MarqueeMeasurementResult {
  overflow: boolean;
  overflowDistance: number;
}

export interface MarqueeTimeline {
  totalDurationMs: number;
  initialPauseOffset: number;
  scrollEndOffset: number;
  endPauseOffset: number;
  forwardSpeedPxPerSec: number;
}

export const MARQUEE_INITIAL_PAUSE_SEC = 1.5;
export const MARQUEE_END_PAUSE_SEC = 1.5;
export const MARQUEE_SCROLL_SPEED_PX_PER_SEC = 28; // Apple Music ~25-30 px/s
export const MARQUEE_RETURN_SPEED_PX_PER_SEC = 38;

/**
 * Determines whether text overflows its natural container layout.
 * - For maxLines = 1 (eyebrow / subtitle): overflows when singleLineWidth > containerWidth + 2.
 * - For maxLines = 2 (card titles): preserves natural 2-line wrapping and triggers scrolling
 *   only when wrapped text exceeds 2 lines or an unbreakable token exceeds containerWidth.
 */
export function evaluateMarqueeTextFit(
  input: MarqueeMeasurementInput
): MarqueeMeasurementResult {
  const {
    containerWidth,
    singleLineWidth,
    wrappedHeight,
    wrappedScrollWidth,
    lineHeightPx,
    maxLines,
  } = input;

  if (containerWidth <= 0 || singleLineWidth <= 0) {
    return { overflow: false, overflowDistance: 0 };
  }

  const rawOverflowDistance = Math.max(0, Math.ceil(singleLineWidth - containerWidth));

  if (maxLines === 1) {
    const isOverflow = singleLineWidth > containerWidth + 1;
    return {
      overflow: isOverflow,
      overflowDistance: isOverflow ? rawOverflowDistance + 2 : 0,
    };
  }

  const safeLineHeight = lineHeightPx > 0 ? lineHeightPx : 22;
  const maxAllowedHeight = safeLineHeight * 2.3;
  const exceedsTwoLines = wrappedHeight > maxAllowedHeight;
  const exceedsWidth = wrappedScrollWidth > containerWidth + 2;

  if (!exceedsTwoLines && !exceedsWidth) {
    return { overflow: false, overflowDistance: 0 };
  }

  // Only scroll horizontally when there is actual horizontal excess to traverse
  const isOverflow = rawOverflowDistance > 2;
  return {
    overflow: isOverflow,
    overflowDistance: isOverflow ? rawOverflowDistance : 0,
  };
}

/**
 * Computes ping-pong animation keyframe offsets and total duration:
 * wait 1.5s -> scroll left (~28 px/s) -> pause 1.5s -> smooth return -> repeat.
 */
export function computeMarqueeTimeline(overflowDistance: number): MarqueeTimeline {
  const dist = Math.max(1, overflowDistance);
  const forwardSec = Math.max(1.0, dist / MARQUEE_SCROLL_SPEED_PX_PER_SEC);
  const returnSec = Math.max(0.85, dist / MARQUEE_RETURN_SPEED_PX_PER_SEC);
  const totalSec =
    MARQUEE_INITIAL_PAUSE_SEC + forwardSec + MARQUEE_END_PAUSE_SEC + returnSec;

  return {
    totalDurationMs: Math.round(totalSec * 1000),
    initialPauseOffset: MARQUEE_INITIAL_PAUSE_SEC / totalSec,
    scrollEndOffset: (MARQUEE_INITIAL_PAUSE_SEC + forwardSec) / totalSec,
    endPauseOffset:
      (MARQUEE_INITIAL_PAUSE_SEC + forwardSec + MARQUEE_END_PAUSE_SEC) / totalSec,
    forwardSpeedPxPerSec: dist / forwardSec,
  };
}

export function shouldAnimateMarquee(params: {
  overflow: boolean;
  overflowDistance: number;
  motionDisabled: boolean;
  isOnScreen: boolean;
  isPageVisible: boolean;
}): boolean {
  return (
    params.overflow &&
    params.overflowDistance > 0 &&
    !params.motionDisabled &&
    params.isOnScreen &&
    params.isPageVisible
  );
}
