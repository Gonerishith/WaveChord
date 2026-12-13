import React from 'react';
import { WAVECHORD_HEADER_DARK_LOGO } from '../../lib/homeHeader';
import { getMoodVisualStyle, type MoodIllustrationId } from '../../lib/moodRecommendations';
import type { ExploreCategory } from '../../types/music';
import { AppIcon } from '../AppIcon';
import { AutoMarqueeText } from '../AutoMarqueeText';

interface MoodIllustrationProps {
  illustrationId: MoodIllustrationId;
}

const MoodIllustration: React.FC<MoodIllustrationProps> = ({ illustrationId }) => {
  const strokeClass = 'text-white/75';
  const commonProps = {
    viewBox: '0 0 120 120',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 3.1,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: `w-[68%] h-[68%] ${strokeClass} transition-transform duration-300 group-hover:scale-[1.04]`,
    'aria-hidden': true,
  };

  switch (illustrationId) {
    case 'energy':
      return (
        <svg {...commonProps}>
          <path d="M67 16L31 66h27L52 104l38-51H63l4-37z" />
        </svg>
      );

    case 'relax':
      return (
        <svg {...commonProps}>
          <ellipse cx="60" cy="31" rx="22" ry="11.5" />
          <ellipse cx="60" cy="56" rx="29.5" ry="14" />
          <ellipse cx="60" cy="85" rx="37" ry="16" />
        </svg>
      );

    case 'feeling-blue':
      return (
        <svg {...commonProps}>
          <path d="M60 19C60 19 36 48 36 68a24 24 0 0 0 48 0c0-20-24-49-24-49z" />
          <path d="M47 72a13 13 0 0 0 13 13" />
          <path d="M26 98c10-6 21-6 34 0s24 6 34 0" />
        </svg>
      );

    case 'chill':
      return (
        <svg {...commonProps}>
          <path d="M22 68c11-9 23-9 38 0s27 9 38 0" />
          <path d="M22 86c11-9 23-9 38 0s27 9 38 0" />
          <path d="M36 52a24 24 0 0 1 48 0" />
        </svg>
      );

    case 'focus':
      return (
        <svg {...commonProps}>
          <circle cx="60" cy="60" r="38" />
          <circle cx="60" cy="60" r="24" />
          <circle cx="60" cy="60" r="10" />
        </svg>
      );

    case 'gaming':
      return (
        <svg {...commonProps}>
          <path d="M35 42h50a18 18 0 0 1 17 22l-4 17a11 11 0 0 1-18 6l-11-11H51L40 87a11 11 0 0 1-18-6l-4-17a18 18 0 0 1 17-22z" />
          <path d="M39 54v14M32 61h14" />
          <circle cx="77" cy="57" r="2.2" fill="currentColor" stroke="none" />
          <circle cx="85" cy="64" r="2.2" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'party':
      return (
        <svg {...commonProps}>
          <path d="M60 20v16M60 84v16M20 60h16M84 60h16" />
          <path d="M32 32l11 11M77 77l11 11M88 32L77 43M43 77L32 88" />
          <circle cx="60" cy="60" r="14" />
        </svg>
      );

    case 'romance':
      return (
        <svg {...commonProps}>
          <path d="M60 95S23 72 23 45a20 20 0 0 1 37-11 20 20 0 0 1 37 11c0 27-37 50-37 50z" />
        </svg>
      );

    case 'commute':
      return (
        <svg {...commonProps}>
          <path d="M46 22L24 98M74 22l22 76" />
          <path d="M60 28v13M60 54v14M60 81v14" />
        </svg>
      );

    case 'feel-good':
      return (
        <svg {...commonProps}>
          <circle cx="60" cy="60" r="20" />
          <path d="M60 20v11M60 89v11M20 60h11M89 60h11M32 32l8 8M80 80l8 8M88 32l-8 8M40 80l-8 8" />
        </svg>
      );

    case 'sleep':
      return (
        <svg {...commonProps}>
          <path d="M74 25a34 34 0 1 0 21 57A28 28 0 0 1 74 25z" />
          <path d="M84 26v10M79 31h10" />
        </svg>
      );

    case 'workout':
      return (
        <svg {...commonProps}>
          <path d="M18 60h19l11-26 16 52 12-26h26" />
        </svg>
      );

    case 'family':
      return (
        <svg {...commonProps}>
          <circle cx="48" cy="60" r="24" />
          <circle cx="72" cy="60" r="24" />
        </svg>
      );

    case 'monsoon':
      return (
        <svg {...commonProps}>
          <path d="M35 66h51a14 14 0 0 0 2-28 21 21 0 0 0-40-5 16 16 0 0 0-13 33z" />
          <path d="M43 79l-5 14M61 79l-5 14M79 79l-5 14" />
        </svg>
      );

    default:
      return (
        <svg {...commonProps}>
          <circle cx="60" cy="60" r="28" />
          <path d="M60 32v56M32 60h56" />
        </svg>
      );
  }
};

interface MoodSquareTileProps {
  category: ExploreCategory;
  onSelect: (category: ExploreCategory) => void;
  variant?: 'carousel' | 'grid';
}

export const MoodSquareTile: React.FC<MoodSquareTileProps> = ({
  category,
  onSelect,
  variant = 'carousel',
}) => {
  const style = getMoodVisualStyle(category.id || category.title);

  return (
    <button
      type="button"
      onClick={() => onSelect(category)}
      aria-label={`Open ${category.title} mood`}
      className={`group text-left select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white ${
        variant === 'carousel'
          ? 'w-[calc((100vw-76px)/2)] min-w-[144px] max-w-[176px] sm:w-[176px] md:w-[188px] shrink-0 snap-start'
          : 'w-full min-w-0'
      }`}
    >
      <div
        className="relative w-full aspect-square rounded-[18px] sm:rounded-[20px] overflow-hidden flex items-center justify-center ring-1 ring-inset ring-white/18 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.3)] transition-transform duration-150 active:scale-[0.97]"
        style={{ backgroundColor: style.backgroundColor }}
      >
        <MoodIllustration illustrationId={style.illustrationId} />

        {/* Official White WaveChord Headphones Logo in top-right */}
        <img
          src={WAVECHORD_HEADER_DARK_LOGO}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="absolute top-3 right-3 w-[22px] h-[22px] sm:w-[24px] sm:h-[24px] object-contain opacity-95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.2)] pointer-events-none select-none"
        />
      </div>

      <AutoMarqueeText
        as="span"
        text={category.title}
        resetKey={category.id}
        containerClassName="mt-2"
        className="font-display text-[15px] sm:text-[15.5px] font-bold tracking-[-0.015em] leading-[1.2] text-zinc-950 dark:text-white"
      />
    </button>
  );
};

interface FindYourMoodCarouselProps {
  categories: ExploreCategory[];
  onSelectCategory: (category: ExploreCategory) => void;
}

export const FindYourMoodCarousel: React.FC<FindYourMoodCarouselProps> = ({
  categories,
  onSelectCategory,
}) => {
  if (!categories || categories.length === 0) return null;

  return (
    <div className="flex gap-3 sm:gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
      {categories.map((category) => (
        <MoodSquareTile
          key={category.id}
          category={category}
          onSelect={onSelectCategory}
          variant="carousel"
        />
      ))}
    </div>
  );
};

interface AllMoodsModalProps {
  open: boolean;
  categories: ExploreCategory[];
  onClose: () => void;
  onSelectCategory: (category: ExploreCategory) => void;
}

export const AllMoodsModal: React.FC<AllMoodsModalProps> = ({
  open,
  categories,
  onClose,
  onSelectCategory,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Find Your Mood — All Moods"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[84dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim text-zinc-950 dark:text-white shadow-[0_24px_60px_-14px_rgba(0,0,0,0.5)] overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-black/[0.08] dark:border-white/10 shrink-0">
          <div>
            <h3 className="font-display text-[20px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
              Find Your Mood
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              Worldwide mixes and mood stations tailored to you
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close all moods"
            className="w-10 h-10 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10 flex items-center justify-center text-zinc-700 dark:text-white/85 shrink-0 cursor-pointer"
          >
            <AppIcon name="close" className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 pb-[calc(24px+env(safe-area-inset-bottom,0px))]">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
            {categories.map((category) => (
              <MoodSquareTile
                key={`all-mood-${category.id}`}
                category={category}
                variant="grid"
                onSelect={(selected) => {
                  onClose();
                  onSelectCategory(selected);
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
