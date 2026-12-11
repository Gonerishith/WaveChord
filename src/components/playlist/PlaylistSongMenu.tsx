import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CircleArrowDown,
  Disc3,
  HeartCrack,
  Info,
  ListEnd,
  ListMinus,
  ListPlus,
  ListStart,
  Loader2,
  Mic2,
  Radio,
  Share2,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { canTrackAttemptOfflineDownload } from '../../lib/audioMetadataExport';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import { loadDislikedTrackIds, toggleDislikedTrack } from '../../lib/playlistPins';
import { formatTime } from '../TrackRow';
import { Artwork } from '../Artwork';
import type { OfficialVideoCandidate, Track } from '../../types/music';

interface PlaylistSongMenuProps {
  track: Track | null;
  anchorY: number | null;
  playlistName: string;
  playlistTracks: Track[];
  isEditablePlaylist: boolean;
  onClose: () => void;
  onRemoveFromPlaylist: (trackId: string) => void;
  onOpenSongInfo: (track: Track) => void;
  reduceMotion: boolean;
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function resolveVideoCandidate(
  track: Track,
  currentTrack: Track | null,
  activeOfficialVideoCandidate: OfficialVideoCandidate | null
): OfficialVideoCandidate | null {
  if (currentTrack?.id === track.id && activeOfficialVideoCandidate?.videoId) {
    return activeOfficialVideoCandidate;
  }
  const directVideoId =
    track.videoId && YT_ID_RE.test(track.videoId)
      ? track.videoId
      : track.provider === 'youtube' && track.playbackRef && YT_ID_RE.test(track.playbackRef)
      ? track.playbackRef
      : null;

  if (!directVideoId) return null;
  return {
    videoId: directVideoId,
    title: track.title,
    artist: track.artist,
    duration: track.duration,
    artwork: track.artwork,
  };
}

/**
 * Screenshot 6: Contextual Floating Liquid Glass Song 3-Dot Menu (right-aligned popover, NOT a bottom sheet).
 * Matches BitChord layout, grouping, icons, subtitles, and spacing faithfully.
 */
export const PlaylistSongMenu: React.FC<PlaylistSongMenuProps> = ({
  track,
  anchorY,
  playlistTracks,
  isEditablePlaylist,
  onClose,
  onRemoveFromPlaylist,
  onOpenSongInfo,
  reduceMotion,
}) => {
  const {
    user,
    currentTrack,
    activeOfficialVideoCandidate,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    addToQueue,
    playTrack,
    downloadTrackForOffline,
    downloadProgress,
    downloadQueue,
    offlineFiles,
    removeStoredAudio,
    openOfficialVideoScreen,
    navigateToAlbum,
    navigateToArtist,
    pushToast,
  } = useWaveChord();

  const accountKey = user?.uid || 'default';
  const [disliked, setDisliked] = useState(false);
  const [startingRadio, setStartingRadio] = useState(false);

  useEffect(() => {
    if (!track) return;
    setDisliked(loadDislikedTrackIds(accountKey).includes(track.id));
    setStartingRadio(false);
  }, [track, accountKey]);

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, onClose]);

  const noAnim = reduceMotion || prefersSystemReducedMotion();

  const popoverPositionStyle = useMemo<React.CSSProperties>(() => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const approxMenuH = 560;
    const topSafe = 58;
    const bottomSafe = 24;
    const maxH = Math.max(280, vh - topSafe - bottomSafe);

    if (anchorY === null) {
      return {
        top: `${Math.max(topSafe, Math.round((vh - Math.min(approxMenuH, maxH)) / 2))}px`,
        maxHeight: `${maxH}px`,
        transformOrigin: 'top right',
      };
    }

    // Prefer opening centered/near tap row while staying comfortably inside viewport bounds
    let top = anchorY - 120;
    const clampedHeight = Math.min(approxMenuH, maxH);
    if (top + clampedHeight > vh - bottomSafe) {
      top = vh - bottomSafe - clampedHeight;
    }
    if (top < topSafe) {
      top = topSafe;
    }

    return {
      top: `${Math.round(top)}px`,
      maxHeight: `${maxH}px`,
      transformOrigin: anchorY > vh * 0.55 ? 'bottom right' : 'top right',
    };
  }, [anchorY]);

  if (!track) {
    return <AnimatePresence />;
  }

  const liked = isTrackLiked(track.id);
  const videoCandidate = resolveVideoCandidate(
    track,
    currentTrack,
    activeOfficialVideoCandidate
  );
  const offlineRecord = offlineFiles.find((f) => f.id === track.id);
  const isOfflineSaved = Boolean(offlineRecord || track.isOfflineCached);
  const dlTask = downloadQueue.find(
    (t) => t.trackId === track.id && t.status !== 'completed' && t.status !== 'cancelled'
  );
  const dlPct = dlTask ? dlTask.progressPct : downloadProgress[track.id];
  const isDownloading =
    dlTask?.status === 'downloading' ||
    dlTask?.status === 'queued' ||
    (typeof dlPct === 'number' && dlPct >= 0 && dlPct < 100);
  const downloadEligible = canTrackAttemptOfflineDownload(track);

  const primaryArtist =
    track.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() || track.artist;

  const handleShare = async () => {
    const shareText = `${track.title} — ${track.artist}${
      track.externalUrl ? ` (${track.externalUrl})` : ''
    }`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: track.title,
          text: shareText,
          url: track.externalUrl || window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(shareText);
        pushToast('Track link copied to clipboard.', 'success');
      }
    } catch {
      // User cancelled share sheet
    }
    onClose();
  };

  const handleStartRadio = async () => {
    if (startingRadio) return;
    setStartingRadio(true);
    triggerHaptic('selection');
    onClose();
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(`${primaryArtist} ${track.title}`)}&filter=songs&limit=18`
      );
      if (res.ok) {
        const data = await res.json();
        const related: Track[] = Array.isArray(data.tracks)
          ? data.tracks.filter((t: Track) => t.id !== track.id)
          : [];
        const radioQueue = [track, ...related.slice(0, 19)];
        await playTrack(track, radioQueue.length > 1 ? radioQueue : [track, ...playlistTracks.filter((t) => t.id !== track.id)]);
        pushToast(`Started radio from "${track.title}".`, 'success');
        return;
      }
    } catch {
      // Fallback to playlist-seeded queue when offline
    }
    const fallbackQueue = [track, ...playlistTracks.filter((t) => t.id !== track.id)];
    await playTrack(track, fallbackQueue);
    pushToast(`Started radio from "${track.title}".`, 'success');
  };

  return (
    <AnimatePresence>
      <div
        key={`song-menu-${track.id}`}
        className="fixed inset-0 z-[75]"
        role="dialog"
        aria-modal="true"
        aria-label={`Options for ${track.title}`}
      >
        {/* Subtle dimmed backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: noAnim ? 0.06 : 0.16 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/40 dark:bg-black/50"
        />

        {/* Right-aligned floating Liquid Glass Popover */}
        <motion.div
          initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 4 }}
          transition={
            noAnim
              ? { duration: 0.08 }
              : { type: 'spring', stiffness: 450, damping: 32, mass: 0.74 }
          }
          style={popoverPositionStyle}
          className="fixed right-3 sm:right-6 z-10 w-[292px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[28px] wc-glass-menu wc-liquid-refract-pill wc-liquid-rim py-2 text-zinc-950 dark:text-white"
        >
          {/* Top 3-Column Quick Actions: Like | Dislike | Share */}
          <div className="grid grid-cols-3 px-2 pt-2 pb-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                void toggleLikeTrack(track);
                onClose();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:scale-95 transition-all"
            >
              <Star
                className={`w-[22px] h-[22px] stroke-[1.75] ${
                  liked ? 'fill-current text-amber-500 dark:text-amber-300' : ''
                }`}
              />
              <span className="text-[12.5px] font-medium opacity-90">
                {liked ? 'Liked' : 'Like'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                const next = toggleDislikedTrack(track.id, accountKey);
                setDisliked(next);
                pushToast(
                  next
                    ? `Marked "${track.title}" as disliked on this device.`
                    : `Cleared dislike for "${track.title}".`,
                  'info'
                );
                onClose();
              }}
              className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:scale-95 transition-all"
            >
              <HeartCrack
                className={`w-[22px] h-[22px] stroke-[1.75] ${
                  disliked ? 'text-rose-500 dark:text-rose-400' : ''
                }`}
              />
              <span className="text-[12.5px] font-medium opacity-90">
                {disliked ? 'Disliked' : 'Dislike'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:scale-95 transition-all"
            >
              <Share2 className="w-[22px] h-[22px] stroke-[1.75]" />
              <span className="text-[12.5px] font-medium opacity-90">Share</span>
            </button>
          </div>

          <div className="mx-4 h-px bg-black/[0.08] dark:bg-white/[0.12]" />

          {/* Group 1: Convert to video */}
          <div className="py-1.5">
            <button
              type="button"
              disabled={!videoCandidate}
              aria-disabled={!videoCandidate}
              onClick={() => {
                if (!videoCandidate) return;
                triggerHaptic('selection');
                onClose();
                openOfficialVideoScreen(videoCandidate);
              }}
              className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                videoCandidate
                  ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14]'
                  : 'opacity-40 cursor-not-allowed'
              }`}
            >
              <Video className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <div className="min-w-0">
                <span className="block text-[15px] font-medium leading-tight">
                  Convert to video
                </span>
                {!videoCandidate && (
                  <span className="block text-[11px] opacity-65 mt-0.5">
                    No linked official video
                  </span>
                )}
              </div>
            </button>
          </div>

          <div className="mx-4 h-px bg-black/[0.08] dark:bg-white/[0.12]" />

          {/* Group 2: Playlist management */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onClose();
                setPlaylistModalTrack(track);
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <ListPlus className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <span className="text-[15px] font-medium leading-tight">Add to playlist</span>
            </button>

            {isEditablePlaylist && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onClose();
                  onRemoveFromPlaylist(track.id);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
              >
                <ListMinus className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                <span className="text-[15px] font-medium leading-tight">
                  Remove from this playlist
                </span>
              </button>
            )}
          </div>

          <div className="mx-4 h-px bg-black/[0.08] dark:bg-white/[0.12]" />

          {/* Group 3: Playback, Queue & Offline Storage */}
          <div className="py-1.5">
            <button
              type="button"
              onClick={() => void handleStartRadio()}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <Radio className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <span className="text-[15px] font-medium leading-tight">Start radio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                addToQueue(track, true);
                onClose();
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <ListStart className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <span className="text-[15px] font-medium leading-tight">Play next</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                addToQueue(track, false);
                onClose();
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <ListEnd className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <span className="text-[15px] font-medium leading-tight">Add to queue</span>
            </button>

            <button
              type="button"
              disabled={!downloadEligible || isOfflineSaved || isDownloading}
              aria-disabled={!downloadEligible || isOfflineSaved || isDownloading}
              onClick={() => {
                if (!downloadEligible || isOfflineSaved || isDownloading) return;
                triggerHaptic('selection');
                void downloadTrackForOffline(track);
                onClose();
              }}
              className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                !downloadEligible || isOfflineSaved || isDownloading
                  ? 'opacity-45 cursor-not-allowed'
                  : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14]'
              }`}
            >
              {isDownloading ? (
                <Loader2 className="w-[20px] h-[20px] shrink-0 animate-spin opacity-90" />
              ) : (
                <CircleArrowDown className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              )}
              <div className="min-w-0">
                <span className="block text-[15px] font-medium leading-tight">
                  {isDownloading
                    ? `Downloading (${Math.round(dlPct ?? 0)}%)`
                    : isOfflineSaved
                    ? 'Downloaded'
                    : 'Download'}
                </span>
                {!downloadEligible && !isOfflineSaved && (
                  <span className="block text-[11px] opacity-65 mt-0.5">
                    Unavailable for this source
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              disabled={!offlineRecord}
              aria-disabled={!offlineRecord}
              onClick={() => {
                if (!offlineRecord) return;
                triggerHaptic('selection');
                void removeStoredAudio(track.id);
                onClose();
              }}
              className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                offlineRecord
                  ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14]'
                  : 'opacity-40 cursor-not-allowed'
              }`}
            >
              <Trash2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <div className="min-w-0">
                <span className="block text-[15px] font-medium leading-tight">
                  Remove from cache
                </span>
                {!offlineRecord && (
                  <span className="block text-[11px] opacity-65 mt-0.5">
                    Not stored offline
                  </span>
                )}
              </div>
            </button>
          </div>

          <div className="mx-4 h-px bg-black/[0.08] dark:bg-white/[0.12]" />

          {/* Group 4: Navigation & Song Info */}
          <div className="py-1.5">
            <button
              type="button"
              disabled={!track.album && !track.title}
              onClick={() => {
                triggerHaptic('selection');
                onClose();
                navigateToAlbum({
                  title: track.album || track.title,
                  artist: track.artist,
                  artwork: track.artwork,
                });
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <Disc3 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <div className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-tight">Open album</span>
                {track.album && (
                  <span className="block text-[12px] opacity-60 truncate mt-0.5">
                    {track.album}
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              disabled={!primaryArtist}
              onClick={() => {
                if (!primaryArtist) return;
                triggerHaptic('selection');
                onClose();
                navigateToArtist({
                  name: primaryArtist,
                  artwork: track.artwork,
                });
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <Mic2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <div className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium leading-tight">Open artist</span>
                {primaryArtist && (
                  <span className="block text-[12px] opacity-60 truncate mt-0.5">
                    {primaryArtist}
                  </span>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onClose();
                onOpenSongInfo(track);
              }}
              className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors"
            >
              <Info className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
              <span className="text-[15px] font-medium leading-tight">Song Info</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

interface SongInfoModalProps {
  track: Track | null;
  onClose: () => void;
  reduceMotion: boolean;
}

/**
 * Clean Liquid Glass Track Metadata dialog opened from "Song Info".
 */
export const SongInfoModal: React.FC<SongInfoModalProps> = ({
  track,
  onClose,
  reduceMotion,
}) => {
  const { offlineFiles } = useWaveChord();
  const noAnim = reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, onClose]);

  const offlineRec = track ? offlineFiles.find((f) => f.id === track.id) : undefined;

  return (
    <AnimatePresence>
      {track && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Song info"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/52 backdrop-blur-[4px]"
          />
          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
            className="relative z-10 w-full max-w-md max-h-[82dvh] overflow-y-auto rounded-[26px] wc-glass-dialog wc-liquid-rim p-5 space-y-4 text-zinc-950 dark:text-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Artwork
                  src={offlineRec?.artworkDataUrl || track.artwork}
                  alt={track.title}
                  className="w-14 h-14 shrink-0"
                  rounded="rounded-xl"
                  iconSize={22}
                />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold leading-snug truncate">
                    {track.title}
                  </h3>
                  <p className="text-xs opacity-70 truncate mt-0.5">{track.artist}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close song info"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              {[
                ['Album', track.album || 'Single / Not reported'],
                ['Duration', formatTime(track.duration)],
                ['Source', track.sourceName || track.provider.toUpperCase()],
                [
                  'Quality',
                  offlineRec?.actualQualityLabel ||
                    track.capabilities?.qualityLabel ||
                    'Standard',
                ],
                ...(track.releaseYear ? [['Year', track.releaseYear]] : []),
                ...(track.genre ? [['Genre', track.genre]] : []),
                ...(track.isrc ? [['ISRC', track.isrc]] : []),
                ...(track.videoId ? [['Video ID', track.videoId]] : []),
                ['Offline Status', offlineRec ? 'Downloaded on device' : 'Streaming'],
                ['Track ID', track.id],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl bg-black/[0.045] dark:bg-white/[0.06]"
                >
                  <span className="opacity-65 shrink-0">{label}</span>
                  <span className="font-mono text-right truncate font-medium">{val}</span>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
