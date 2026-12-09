import React from 'react';
import { useWaveChord } from '../context/WaveChordContext';
import type { Track } from '../types/music';
import { Artwork } from './Artwork';
import { AppIcon } from './AppIcon';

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
    <div className="group flex flex-col gap-2.5 p-3 rounded-2xl wc-card-surface hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.07] transition-all duration-200">
      <div className="relative aspect-square w-full overflow-hidden rounded-xl">
        <button
          type="button"
          onClick={handleClick}
          className="block w-full h-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-xl"
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        >
          <Artwork
            src={track.artwork}
            alt={track.title}
            className="w-full h-full group-hover:scale-[1.03] transition-transform duration-300"
            rounded="rounded-xl"
            iconSize={32}
          />
        </button>

        <button
          type="button"
          onClick={handleClick}
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
          className={`absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center shadow-lg transition-all duration-200 ${
            isCurrent
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0'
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
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {track.title}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
            {track.artist}
            {track.capabilities.isPreviewOnly ? ' · 30s Preview' : ''}
          </p>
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
