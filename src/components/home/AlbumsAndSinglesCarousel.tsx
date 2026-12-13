import React from 'react';
import type { AlbumsAndSinglesItem } from '../../lib/albumsAndSingles';
import { Artwork } from '../Artwork';
import { AutoMarqueeText } from '../AutoMarqueeText';

interface AlbumsAndSinglesCarouselProps {
  items: AlbumsAndSinglesItem[];
  loading?: boolean;
  onSelectItem: (item: AlbumsAndSinglesItem) => void;
  reduceMotion?: boolean;
}

const CARD_SHELL_CLASS =
  'w-[calc((100vw-76px)/2)] min-w-[144px] max-w-[176px] sm:w-[176px] md:w-[188px] shrink-0 snap-start';

export const AlbumsAndSinglesCarousel: React.FC<AlbumsAndSinglesCarouselProps> = ({
  items,
  loading = false,
  onSelectItem,
  reduceMotion = false,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="flex gap-3 sm:gap-3.5 overflow-hidden -mx-5 px-5 sm:mx-0 sm:px-0">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={`as_skel_${idx}`} className={CARD_SHELL_CLASS}>
            <div className="w-full aspect-square rounded-[18px] sm:rounded-[20px] bg-zinc-200 dark:bg-white/[0.06] animate-pulse" />
            <div className="mt-2 h-4 w-4/5 rounded bg-zinc-200 dark:bg-white/[0.06] animate-pulse" />
            <div className="mt-1.5 h-3.5 w-3/5 rounded bg-zinc-200 dark:bg-white/[0.05] animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  if (!items || items.length === 0) return null;

  return (
    <div className="flex gap-3 sm:gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelectItem(item)}
          aria-label={`${item.title}, ${item.metadataLine}`}
          className={`${CARD_SHELL_CLASS} group text-left select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white`}
        >
          <div className="relative w-full aspect-square rounded-[18px] sm:rounded-[20px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.22)] dark:shadow-[0_12px_26px_-10px_rgba(0,0,0,0.68)] transition-transform duration-150 active:scale-[0.97]">
            <Artwork
              imgKey={item.id}
              src={item.artwork}
              fallbackUrls={item.fallbackUrls}
              alt={`${item.title} by ${item.artist}`}
              rounded="rounded-none"
              className="w-full h-full group-hover:scale-[1.03] transition-transform duration-500"
              iconSize={36}
            />
          </div>

          <div className="mt-2 space-y-0.5 min-w-0 w-full">
            <AutoMarqueeText
              as="h3"
              text={item.title}
              resetKey={item.id}
              reduceMotion={reduceMotion}
              className="font-display text-[15px] sm:text-[15.5px] font-bold tracking-[-0.015em] leading-[1.25] text-zinc-950 dark:text-white"
            />
            <AutoMarqueeText
              as="p"
              text={item.metadataLine}
              resetKey={`${item.id}_meta`}
              reduceMotion={reduceMotion}
              className="font-sans text-[13px] font-normal tracking-[-0.005em] leading-[1.3] text-zinc-500 dark:text-zinc-400"
            />
          </div>
        </button>
      ))}
    </div>
  );
};
