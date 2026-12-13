import React from 'react';
import { useWaveChord } from '../context/WaveChordContext';
import type { Track } from '../types/music';
// Use unified getBestArtworkUrl helper instead of raw track.artwork
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';
import { Artwork } from './Artwork';
import { AppIcon } from './AppIcon';
import { AutoMarqueeText } from './AutoMarqueeText';

interface TrackCardProps {
  track: Track;
  contextQueue?: Track[];
}

export const TrackCard: React.FC<TrackCardProps> = React.memo(({ track, contextQueue }) => {
  const { currentTrack, isPlaying, playTrack, togglePlayPause, isTrackLiked, toggleLikeTrack } =
    useWaveChord();
  const isCurrent = currentTrack?.id === track.id;
  const liked = isTrackLiked(track.id);

  const handleClick = () => {
    if (isCurrent) togglePlayPause();
    else playTrack(track, contextQueue);
  };

  return (
    <div className="group flex flex-col gap-2.5 transition-transform duration-300 hover:-translate-y-0.5">
      <div className="relative aspect-square w-full overflow-hidden rounded-[16px] shadow-[0_8px_22px_-8px_rgba(9,9,11,0.18)] dark:shadow-[0_14px_30px_-12px_rgba(0,0,0,0.68)] ring-1 ring-black/[0.06] dark:ring-white/[0.08]">
        <button
          type="button"
          onClick={handleClick}
          className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-[16px]"
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        >
          <Artwork
            src={getBestArtworkUrl(track)}
            fallbackUrls={getBestArtworkCandidates(track)}
            alt={track.title}
            className="w-full h-full group-hover:scale-[1.035] transition-transform duration-300"
            rounded="rounded-[16px]"
            iconSize={32}
          />
        </button>

        <button
          type="button"
          onClick={handleClick}
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className={`absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center transition-all duration-200 active:scale-90 ${
            isCurrent
              ? 'opacity-100 translate-y-0 wc-accent-text'
              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 text-zinc-950 dark:text-white'
          }`}
        >
          {isCurrent && isPlaying ? (
            <AppIcon name="pause" className="w-4 h-4" />
          ) : (
            <AppIcon name="play" className="w-4 h-4 translate-x-0.5" />
          )}
        </button>
      </div>

      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1 cursor-pointer" onClick={handleClick}>
          <AutoMarqueeText
            as="p"
            text={track.title}
            resetKey={track.id}
            className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
          />
          <AutoMarqueeText
            as="p"
            text={`${track.artist}${track.capabilities.isPreviewOnly ? ' · 30s Preview' : ''}`}
            resetKey={`${track.id}_artist`}
            containerClassName="mt-0.5"
            className="text-xs text-zinc-500 dark:text-zinc-400"
          />
        </div>

        <button
          type="button"
          onClick={() => toggleLikeTrack(track)}
          aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className={`p-1.5 rounded-lg shrink-0 transition-colors ${
            liked ? 'text-zinc-950 dark:text-white' : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          }`}
        >
          <AppIcon name="favorite" active={liked} className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
});

TrackCard.displayName = 'TrackCard';
