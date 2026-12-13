import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  MoreVertical,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
// Use unified getBestArtworkUrl helper instead of raw track.artwork
import { canTrackAttemptOfflineDownload, getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';
import { triggerHaptic } from '../lib/haptics';
import type { Track } from '../types/music';
import { Artwork } from './Artwork';
import { AppIcon } from './AppIcon';
import { AutoMarqueeText } from './AutoMarqueeText';
import { SongOptionsMenu } from './SongOptionsMenu';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const PROVIDER_LABELS: Record<Track['provider'], string> = {
  saavn: '320 kbps AAC',
  soundcloud: 'SoundCloud · Full',
  audius: 'Audius · Full',
  itunes: 'Global Catalog',
  deezer: 'Global Catalog',
  jamendo: 'Jamendo · Full',
  youtube: 'Catalog / Video',
  spotify: 'Spotify',
  local: 'Local File',
  addon: 'Custom Addon',
  webdav: 'WebDAV Library',
  smb: 'SMB Share',
};

interface TrackRowProps {
  track: Track;
  index?: number;
  contextQueue?: Track[];
  onRemove?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  compact?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(({
  track,
  index,
  contextQueue,
  onRemove,
  onMoveUp,
  onMoveDown,
  compact = false,
}) => {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlayPause,
    isTrackLiked,
    toggleLikeTrack,
    addToQueue,
    setPlaylistModalTrack,
    downloadTrackForOffline,
    downloadProgress,
    downloadQueue,
    pauseDownload,
    resumeDownload,
    retryDownload,
    offlineFiles,
  } = useWaveChord();

  const [menuAnchorY, setMenuAnchorY] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const isCurrent = currentTrack?.id === track.id;
  const liked = isTrackLiked(track.id);
  const offlineRecord = offlineFiles.find((f) => f.id === track.id);
  const isOfflineSaved =
    track.provider === 'local' ||
    track.isOfflineCached ||
    Boolean(offlineRecord);
  const dlTask = downloadQueue.find(
    (t) => t.trackId === track.id && t.status !== 'completed' && t.status !== 'cancelled'
  );
  const dlPct = dlTask ? dlTask.progressPct : downloadProgress[track.id];
  const displayArtwork = offlineRecord?.artworkDataUrl || getBestArtworkUrl(track);
  const displayFallbackUrls = offlineRecord?.artworkDataUrl ? undefined : getBestArtworkCandidates(track);

  const handlePlay = () => {
    if (isCurrent) {
      togglePlayPause();
    } else {
      playTrack(track, contextQueue);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 ${
        compact ? 'py-2' : 'py-2.5'
      } rounded-[14px] ${
        isCurrent
          ? 'wc-glass-row-active'
          : 'wc-glass-row'
      }`}
    >
      {typeof index === 'number' && (
        <span className="w-6 text-right text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500 hidden sm:inline-block shrink-0">
          {index + 1}
        </span>
      )}

      <button
        type="button"
        onClick={handlePlay}
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
        className="relative w-11 h-11 shrink-0 rounded-lg overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
      >
        <Artwork src={displayArtwork} fallbackUrls={displayFallbackUrls} alt={track.title} className="w-11 h-11" rounded="rounded-lg" iconSize={18} />
        <div
          className={`absolute inset-0 flex items-center justify-center bg-black/55 text-white transition-opacity ${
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

      <div className="min-w-0 flex-1 cursor-pointer overflow-hidden" onClick={handlePlay}>
        <AutoMarqueeText
          as="p"
          text={track.title}
          resetKey={track.id}
          className={`text-sm font-medium ${
            isCurrent
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-zinc-900 dark:text-zinc-100'
          }`}
        />
        <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
          <span className="truncate">{track.artist}</span>
          {!compact && track.album && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate hidden md:inline">{track.album}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="shrink-0 text-zinc-400 dark:text-zinc-500">
            {offlineRecord?.actualQualityLabel || PROVIDER_LABELS[track.provider]}
          </span>
          {track.isExplicit && (
            <>
              <span aria-hidden="true">·</span>
              <AppIcon name="explicit" className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </>
          )}
          {isOfflineSaved && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 shrink-0">
                <AppIcon name="downloaded" className="w-3.5 h-3.5" />
                Offline
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onMoveUp && (
          <button
            type="button"
            onClick={onMoveUp}
            title="Move up"
            aria-label="Move track up"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] transition-colors"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        )}
        {onMoveDown && (
          <button
            type="button"
            onClick={onMoveDown}
            title="Move down"
            aria-label="Move track down"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        )}

        {canTrackAttemptOfflineDownload(track) && !isOfflineSaved && (
          <button
            type="button"
            onClick={() => {
              if (dlTask?.status === 'downloading') {
                pauseDownload(track.id);
              } else if (dlTask?.status === 'paused') {
                resumeDownload(track.id);
              } else if (dlTask?.status === 'failed') {
                retryDownload(track.id);
              } else if (dlTask?.status !== 'queued') {
                void downloadTrackForOffline(track);
              }
            }}
            title={
              dlTask?.status === 'downloading'
                ? `Downloading (${dlPct || 0}%) — click to pause`
                : dlTask?.status === 'paused'
                ? `Paused (${dlPct || 0}%) — click to resume`
                : dlTask?.status === 'queued'
                ? 'Queued for offline download'
                : dlTask?.status === 'failed'
                ? `Download failed (${dlTask.errorMessage || 'error'}) — click to retry`
                : 'Download licensed track for offline playback'
            }
            aria-label={
              dlTask?.status === 'downloading'
                ? `Pause download for ${track.title}`
                : dlTask?.status === 'paused'
                ? `Resume download for ${track.title}`
                : dlTask?.status === 'failed'
                ? `Retry download for ${track.title}`
                : `Download ${track.title} for offline listening`
            }
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] transition-colors"
          >
            {dlTask?.status === 'downloading' ? (
              <span className="text-[11px] font-mono tabular-nums text-amber-500">
                {dlPct ?? 0}%
              </span>
            ) : dlTask?.status === 'paused' ? (
              <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                Paused
              </span>
            ) : dlTask?.status === 'queued' ? (
              <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                Queued
              </span>
            ) : dlTask?.status === 'failed' ? (
              <span className="text-[11px] font-mono tabular-nums text-rose-500">
                Retry
              </span>
            ) : typeof dlPct === 'number' ? (
              <span className="text-[11px] font-mono tabular-nums text-amber-500">{dlPct}%</span>
            ) : (
              <AppIcon name="download" className="w-4 h-4" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => toggleLikeTrack(track)}
          title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
          aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className={`p-2 rounded-lg transition-colors ${
            liked
              ? 'text-zinc-950 dark:text-white'
              : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09]'
          }`}
        >
          <AppIcon name="favorite" active={liked} className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => addToQueue(track, false)}
          title="Add to queue"
          aria-label={`Add ${track.title} to queue`}
          className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] transition-colors hidden sm:inline-flex"
        >
          <AppIcon name="queue" className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setPlaylistModalTrack(track)}
          title="Add to playlist"
          aria-label={`Add ${track.title} to playlist`}
          className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] transition-colors"
        >
          <AppIcon name="add" className="w-4 h-4" />
        </button>

        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            title="Remove"
            aria-label={`Remove ${track.title}`}
            className="p-2 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
          >
            <AppIcon name="remove" className="w-4 h-4" />
          </button>
        )}

        <span className="w-11 text-right text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500 hidden sm:inline-block">
          {formatTime(track.duration)}
        </span>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('selection');
            const rect = e.currentTarget.getBoundingClientRect();
            setMenuAnchorY(rect.top + rect.height / 2);
            setMenuOpen(true);
          }}
          title={`More options for ${track.title}`}
          aria-label={`More options for ${track.title}`}
          className="p-2 -mr-1 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.07] dark:hover:bg-white/[0.09] active:scale-90 transition-all"
        >
          <MoreVertical className="w-4 h-4" />
        </button>
      </div>

      <SongOptionsMenu
        track={menuOpen ? track : null}
        anchorY={menuAnchorY}
        context="list"
        contextQueue={contextQueue}
        onClose={() => setMenuOpen(false)}
      />
    </div>
  );
});

TrackRow.displayName = 'TrackRow';
