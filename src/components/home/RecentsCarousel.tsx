import React, { useMemo } from 'react';
import { getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { chunkRecentsColumns } from '../../lib/libraryHelpers';
import type { Track } from '../../types/music';
import { Artwork } from '../Artwork';
import { AutoMarqueeText } from '../AutoMarqueeText';

interface RecentsCarouselProps {
  tracks: Track[];
  reduceMotion?: boolean;
  onPlayTrack: (track: Track) => void;
  onOpenTrackMenu: (track: Track, anchorY?: number) => void;
}

/**
 * 4-song vertical-stack column carousel for the Home Recents section.
 * Matches reference square artwork, row rhythm, typography, horizontal snap paging
 * with neighboring column preview, and clean single-line ellipsis truncation.
 */
export const RecentsCarousel: React.FC<RecentsCarouselProps> = ({
  tracks,
  reduceMotion = false,
  onPlayTrack,
  onOpenTrackMenu,
}) => {
  const columns = useMemo(() => chunkRecentsColumns(tracks, 4), [tracks]);
  if (columns.length === 0) return null;

  const isMultiColumn = columns.length > 1;

  return (
    <div
      className={
        isMultiColumn
          ? 'flex gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0'
          : 'flex min-w-0 w-full'
      }
    >
      {columns.map((columnTracks, colIdx) => (
        <div
          key={`recents-col-${colIdx}`}
          className={`flex flex-col gap-2.5 min-w-0 ${
            isMultiColumn
              ? 'w-[calc(100vw-48px)] max-w-[388px] sm:w-[348px] lg:w-[376px] shrink-0 snap-start'
              : 'w-full sm:max-w-[420px]'
          }`}
        >
          {columnTracks.map((track, rowIdx) => (
            <div
              key={`recent_${colIdx}_${rowIdx}_${track.id}`}
              className="flex items-center gap-3 w-full min-h-[52px] min-w-0 rounded-xl transition-colors active:bg-black/[0.04] dark:active:bg-white/[0.06]"
            >
              <button
                type="button"
                onClick={() => onPlayTrack(track)}
                className="flex items-center gap-3 flex-1 min-w-0 overflow-hidden text-left py-0.5 select-none cursor-pointer"
              >
                <Artwork
                  imgKey={track.id}
                  src={getBestArtworkUrl(track)}
                  fallbackUrls={getBestArtworkCandidates(track)}
                  alt={track.title}
                  className="w-12 h-12 shrink-0 border border-black/[0.06] dark:border-white/[0.09]"
                  rounded="rounded-[10px]"
                  iconSize={18}
                />

                <div className="min-w-0 flex-1 overflow-hidden">
                  <AutoMarqueeText
                    as="p"
                    text={track.title}
                    resetKey={track.id}
                    reduceMotion={reduceMotion}
                    className="font-display text-[15.5px] font-semibold leading-[1.25] tracking-[-0.01em] text-zinc-950 dark:text-white"
                  />
                  <AutoMarqueeText
                    as="p"
                    text={track.artist || 'Unknown Artist'}
                    resetKey={`${track.id}_art`}
                    reduceMotion={reduceMotion}
                    containerClassName="mt-0.5"
                    className="font-sans text-[13px] font-normal leading-[1.25] text-zinc-500 dark:text-zinc-400"
                  />
                </div>
              </button>

              <button
                type="button"
                aria-label={`More options for ${track.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  onOpenTrackMenu(track, rect.top + rect.height / 2);
                }}
                className="w-10 h-10 -mr-1.5 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white active:scale-90 transition-all shrink-0 cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="w-[18px] h-[18px]"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="5.5" r="1.75" />
                  <circle cx="12" cy="12" r="1.75" />
                  <circle cx="12" cy="18.5" r="1.75" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
