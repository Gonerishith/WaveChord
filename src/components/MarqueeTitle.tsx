import React from 'react';
import { AutoMarqueeText, type AutoMarqueeTag } from './AutoMarqueeText';

interface MarqueeTitleProps {
  title: string;
  as?: AutoMarqueeTag;
  className?: string;
  containerClassName?: string;
  style?: React.CSSProperties;
  /** Optional key (e.g. track ID) to guarantee clean animation reset on track change */
  trackKey?: string;
  /** Gap in pixels between repeated text copies when scrolling */
  gapPx?: number;
  /** Scroll speed in pixels per second (default: 28 px/s) */
  speedPxPerSec?: number;
  /** Initial readable pause in seconds before scrolling begins */
  initialDelaySec?: number;
  /** Explicitly disable motion (also respects prefers-reduced-motion & .reduce-motion) */
  reduceMotion?: boolean;
  align?: 'left' | 'center';
  /** Enable horizontal marquee scrolling on overflow (default: true; used exclusively by Main Player & Dock titles) */
  enableMarquee?: boolean;
}

/**
 * Song-title marquee component used by the Main Player (Now Playing) and Dock (mini-player).
 */
export const MarqueeTitle: React.FC<MarqueeTitleProps> = React.memo(
  ({
    title,
    as = 'span',
    className = '',
    containerClassName = '',
    style,
    trackKey,
    gapPx = 40,
    speedPxPerSec = 28,
    initialDelaySec = 1.25,
    reduceMotion = false,
    align = 'left',
    enableMarquee = true,
  }) => (
    <AutoMarqueeText
      text={title}
      as={as}
      className={className}
      containerClassName={containerClassName}
      style={style}
      resetKey={trackKey}
      gapPx={gapPx}
      speedPxPerSec={speedPxPerSec}
      initialDelaySec={initialDelaySec}
      reduceMotion={reduceMotion}
      align={align}
      enableMarquee={enableMarquee}
    />
  )
);

MarqueeTitle.displayName = 'MarqueeTitle';
