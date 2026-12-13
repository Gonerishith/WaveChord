import React, { useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { triggerHaptic } from '../../lib/haptics';
import { formatTrackDurationCompact } from '../../lib/localAudioMetadata';
import type { Track } from '../../types/music';
import { AppIcon } from '../AppIcon';
import { Artwork } from '../Artwork';
import { AutoMarqueeText } from '../AutoMarqueeText';
import { SongOptionsMenu } from '../SongOptionsMenu';

interface LibraryTrackListRowProps {
  track: Track;
  contextQueue: Track[];
  artworkOverride?: string;
  subtitleExtra?: string;
  onAttachLrc?: () => void;
  onRemoveTrack?: () => void;
  removeTrackLabel?: string;
}

export const LibraryTrackListRow: React.FC<LibraryTrackListRowProps> = React.memo(
  ({
    track,
    contextQueue,
    artworkOverride,
    subtitleExtra,
    onAttachLrc,
    onRemoveTrack,
    removeTrackLabel,
  }) => {
    const { currentTrack, isPlaying, playTrack, togglePlayPause, offlineFiles } = useWaveChord();
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuAnchorY, setMenuAnchorY] = useState<number | null>(null);

    const isCurrent = currentTrack?.id === track.id;
    const offlineRecord = offlineFiles.find((f) => f.id === track.id);
    const resolvedArt =
      artworkOverride || offlineRecord?.artworkDataUrl || getBestArtworkUrl(track) || undefined;
    const fallbackUrls =
      artworkOverride || offlineRecord?.artworkDataUrl ? undefined : getBestArtworkCandidates(track);

    const handlePlay = () => {
      if (isCurrent) {
        void togglePlayPause();
      } else {
        void playTrack(track, contextQueue);
      }
    };

    const subtitleText = subtitleExtra
      ? `${track.artist || 'Unknown Artist'} · ${subtitleExtra}`
      : track.artist || 'Unknown Artist';

    return (
      <div
        className={`group flex items-center gap-3.5 py-2.5 px-2 -mx-2 rounded-2xl transition-colors ${
          isCurrent
            ? 'bg-black/[0.05] dark:bg-white/[0.08]'
            : 'hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.045] dark:active:bg-white/[0.07]'
        }`}
      >
        <button
          type="button"
          onClick={handlePlay}
          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className="relative w-12 h-12 shrink-0 rounded-[10px] overflow-hidden bg-[#EAE9EE] dark:bg-[#1C1C1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          {resolvedArt ? (
            <Artwork
              src={resolvedArt}
              fallbackUrls={fallbackUrls}
              alt={track.title}
              className="w-12 h-12"
              rounded="rounded-[10px]"
              iconSize={18}
            />
          ) : (
            <div className="w-full h-full bg-[#EAE9EE] dark:bg-[#1C1C1E]" aria-hidden="true" />
          )}

          <div
            className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <AppIcon name="pause" className="w-4 h-4" />
            ) : (
              <AppIcon name="play" className="w-4 h-4 translate-x-0.5" />
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={handlePlay}
          className="min-w-0 flex-1 overflow-hidden text-left focus-visible:outline-none"
        >
          <AutoMarqueeText
            as="p"
            text={track.title}
            resetKey={track.id}
            className={`text-[15.5px] font-semibold leading-snug ${
              isCurrent ? 'wc-accent-text' : 'text-zinc-950 dark:text-white'
            }`}
          />
          <AutoMarqueeText
            as="p"
            text={subtitleText}
            resetKey={`${track.id}_sub`}
            containerClassName="mt-0.5"
            className="text-[13.5px] text-zinc-500 dark:text-zinc-400 leading-snug"
          />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {track.duration > 0 && (
            <span className="text-[13px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400 pr-1">
              {formatTrackDurationCompact(track.duration)}
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('selection');
              const rect = e.currentTarget.getBoundingClientRect();
              setMenuAnchorY(rect.top + rect.height / 2);
              setMenuOpen(true);
            }}
            aria-label={`More options for ${track.title}`}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:scale-90 transition-all"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>
        </div>

        <SongOptionsMenu
          track={menuOpen ? track : null}
          anchorY={menuAnchorY}
          context="list"
          contextQueue={contextQueue}
          onAttachLrc={onAttachLrc}
          onRemoveTrack={onRemoveTrack}
          removeTrackLabel={removeTrackLabel}
          onClose={() => setMenuOpen(false)}
        />
      </div>
    );
  }
);

LibraryTrackListRow.displayName = 'LibraryTrackListRow';
