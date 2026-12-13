import React from 'react';
import { AutoMarqueeText, type AutoMarqueeTag } from '../AutoMarqueeText';

interface TopPickMarqueeTextProps {
  text: string;
  as?: AutoMarqueeTag;
  maxLines?: 1 | 2;
  className?: string;
  containerClassName?: string;
  reduceMotion?: boolean;
  resetKey?: string;
}

/**
 * Compatibility wrapper delegating directly to the universal single-line AutoMarqueeText.
 */
export const TopPickMarqueeText: React.FC<TopPickMarqueeTextProps> = React.memo(
  ({
    text,
    as = 'span',
    className = '',
    containerClassName = '',
    reduceMotion = false,
    resetKey,
  }) => (
    <AutoMarqueeText
      text={text}
      as={as}
      className={className}
      containerClassName={containerClassName}
      reduceMotion={reduceMotion}
      resetKey={resetKey}
    />
  )
);

TopPickMarqueeText.displayName = 'TopPickMarqueeText';
