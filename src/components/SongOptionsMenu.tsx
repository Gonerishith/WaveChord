import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  CheckCircle2,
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
  Moon,
  Radio,
  Share,
  SlidersHorizontal,
  Star,
  Trash2,
  Undo2,
  User as UserIcon,
  Video,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import {
  canDownloadTrack,
  getBestArtworkCandidates,
  getBestArtworkUrl,
} from '../lib/audioMetadataExport';
import { automixEngine } from '../lib/automixEngine';
import { planAutomixTransition } from '../lib/automixAnalyzer';
import { computeAtmosphericPalette } from '../lib/blending';
import {
  extractArtworkPalette,
  getCachedArtworkPalette,
  type DynamicPalette,
} from '../lib/colorExtract';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import { mediaCache } from '../lib/mediaCache';
import {
  loadDislikedTrackIds,
  setTrackDisliked,
  subscribeDislikedTracks,
  toggleDislikedTrack,
} from '../lib/playlistPins';
import { isTrackInPlaylist } from '../lib/playlistManagement';
import {
  buildSongMetadataRows,
  buildSongSharePayload,
  findVerifiedOriginalCatalogMatch,
  formatSongDuration,
  getRevertCapability,
  parseArtistNames,
  resolveOfficialVideoCandidateForTrack,
} from '../lib/songOptions';
import type { AutomixPerformanceMode, Track } from '../types/music';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';

export type SongOptionsMenuContext =
  | 'default'
  | 'recents'
  | 'nowPlaying'
  | 'playlist'
  | 'album'
  | 'artist'
  | 'list';

export interface SongOptionsMenuProps {
  track: Track | null;
  anchorY?: number | null;
  context?: SongOptionsMenuContext;
  contextQueue?: Track[];
  playlistId?: string;
  playlistTracks?: Track[];
  isEditablePlaylist?: boolean;
  playlistReadOnlyReason?: string;
  onRemoveFromPlaylist?: (trackId: string) => void | Promise<unknown>;
  onAttachLrc?: () => void;
  onRemoveTrack?: () => void;
  removeTrackLabel?: string;
  onClose: () => void;
  reduceMotion?: boolean;
  forceDarkSurface?: boolean;
}

type ActiveSubModal =
  | { type: 'none' }
  | { type: 'info'; track: Track }
  | { type: 'artistPicker'; track: Track; artists: string[] }
  | { type: 'sleep' }
  | { type: 'automix' }
  | { type: 'lyricsOffset' };

function formatCountdown(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatOffsetMs(ms?: number): string {
  const val = Math.round(ms || 0);
  if (val > 0) return `+${val} ms`;
  if (val < 0) return `${val} ms`;
  return '0 ms';
}

export const SongOptionsMenu: React.FC<SongOptionsMenuProps> = ({
  track,
  anchorY = null,
  context = 'default',
  contextQueue = [],
  playlistId,
  playlistTracks,
  isEditablePlaylist = false,
  playlistReadOnlyReason,
  onRemoveFromPlaylist,
  onAttachLrc,
  onRemoveTrack,
  removeTrackLabel,
  onClose,
  reduceMotion = false,
  forceDarkSurface = false,
}) => {
  const {
    user,
    currentTrack,
    queue,
    currentIndex,
    playbackSpeed,
    setPlaybackSpeed,
    activeAudioInfo,
    availableStreamCandidates,
    switchActiveStreamSource,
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
    setNowPlayingOpen,
    preferences,
    updatePreferences,
    dynamicPalette,
    sleepTimerMinutes,
    sleepTimerEndsAt,
    sleepTimerEndOfTrack,
    setSleepTimer,
    setSleepTimerEndOfTrack,
    extendSleepTimer,
    pushToast,
  } = useWaveChord();

  const accountKey = user?.uid || 'default';
  const [subModal, setSubModal] = useState<ActiveSubModal>({ type: 'none' });
  const [disliked, setDisliked] = useState(false);
  const [isDisposableCached, setIsDisposableCached] = useState(false);
  const [removingCache, setRemovingCache] = useState(false);
  const [startingRadio, setStartingRadio] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [trackPalette, setTrackPalette] = useState<DynamicPalette | null>(null);
  const [customSleepInput, setCustomSleepInput] = useState('');
  const [sleepNowMs, setSleepNowMs] = useState(() => Date.now());
  const lastActionRef = useRef<{ key: string; ts: number } | null>(null);

  const isNowPlayingContext = context === 'nowPlaying';
  const useDarkArtworkGlass = forceDarkSurface || isNowPlayingContext;
  const noAnim = reduceMotion || preferences.reduceMotion || prefersSystemReducedMotion();

  const guardRapidTap = (key: string, cooldownMs = 360): boolean => {
    const now = Date.now();
    if (
      lastActionRef.current &&
      lastActionRef.current.key === key &&
      now - lastActionRef.current.ts < cooldownMs
    ) {
      return false;
    }
    lastActionRef.current = { key, ts: now };
    return true;
  };

  // Sync dislike + disposable song cache + track-derived palette strictly for selected track
  useEffect(() => {
    if (!track) return;
    let cancelled = false;

    const syncDislike = () => {
      setDisliked(loadDislikedTrackIds(accountKey).includes(track.id));
    };
    syncDislike();
    const unsubDislike = subscribeDislikedTracks(syncDislike);

    const syncCached = () => {
      void mediaCache.hasCachedSong(track.id).then((cached) => {
        if (!cancelled) setIsDisposableCached(cached);
      });
    };
    syncCached();
    const unsubCache = mediaCache.subscribe(syncCached);

    setStartingRadio(false);
    setReverting(false);
    setRemovingCache(false);

    if (track.id === currentTrack?.id && dynamicPalette) {
      setTrackPalette(dynamicPalette);
    } else {
      const art = getBestArtworkUrl(track) || track.artwork;
      const syncCachedPal = getCachedArtworkPalette(art);
      setTrackPalette(syncCachedPal);
      if (art) {
        void extractArtworkPalette(art, track.id).then((pal) => {
          if (!cancelled) setTrackPalette(pal);
        });
      }
    }

    return () => {
      cancelled = true;
      unsubDislike();
      unsubCache();
    };
  }, [track, accountKey, currentTrack?.id, dynamicPalette]);

  // Sleep timer ticker while menu or sleep modal is visible
  useEffect(() => {
    if ((!track && subModal.type !== 'sleep') || !sleepTimerEndsAt) return;
    setSleepNowMs(Date.now());
    const id = window.setInterval(() => setSleepNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [track, subModal.type, sleepTimerEndsAt]);

  // Escape handler for both popover & sub-modals
  useEffect(() => {
    if (!track && subModal.type === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (subModal.type !== 'none') {
          setSubModal({ type: 'none' });
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, subModal.type, onClose]);

  const popoverStyle = useMemo<React.CSSProperties>(() => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const approxMenuH = isNowPlayingContext ? 660 : 540;
    const topMargin = 16;
    const bottomMargin = 18;
    const maxHExpr = `calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - ${topMargin + bottomMargin}px)`;

    let topCss: string;
    let origin = 'top right';

    if (anchorY === null || typeof anchorY !== 'number' || !Number.isFinite(anchorY)) {
      const estTop = Math.max(54, Math.round((vh - Math.min(approxMenuH, vh - 96)) / 2));
      topCss = `max(calc(env(safe-area-inset-top, 0px) + ${topMargin}px), ${estTop}px)`;
      origin = 'center right';
    } else {
      const safeTop = 58;
      const safeBottom = 24;
      const clampedH = Math.min(approxMenuH, Math.max(300, vh - safeTop - safeBottom));
      let top = anchorY - Math.round(clampedH * 0.38);
      if (top + clampedH > vh - safeBottom) {
        top = vh - safeBottom - clampedH;
      }
      if (top < safeTop) {
        top = safeTop;
      }
      topCss = `max(calc(env(safe-area-inset-top, 0px) + ${topMargin}px), ${Math.round(top)}px)`;
      origin = anchorY > vh * 0.56 ? 'bottom right' : 'top right';
    }

    const pal = trackPalette;
    const tintVars = pal
      ? ({
          '--wc-dynamic-r': pal.rgb[0],
          '--wc-dynamic-g': pal.rgb[1],
          '--wc-dynamic-b': pal.rgb[2],
          '--wc-dynamic2-r': (pal.secondaryRgb || pal.rgb)[0],
          '--wc-dynamic2-g': (pal.secondaryRgb || pal.rgb)[1],
          '--wc-dynamic2-b': (pal.secondaryRgb || pal.rgb)[2],
        } as React.CSSProperties)
      : {};

    const darkArtworkBackdrop: React.CSSProperties = useDarkArtworkGlass
      ? {
          backgroundImage: pal
            ? [
                'radial-gradient(120% 70% at 50% -8%, rgba(255, 255, 255, 0.14) 0%, transparent 60%)',
                `radial-gradient(135% 100% at 14% 0%, rgba(${pal.rgb[0]}, ${pal.rgb[1]}, ${pal.rgb[2]}, 0.36) 0%, transparent 62%)`,
                `radial-gradient(125% 95% at 88% 100%, rgba(${(pal.secondaryRgb || pal.rgb)[0]}, ${(pal.secondaryRgb || pal.rgb)[1]}, ${(pal.secondaryRgb || pal.rgb)[2]}, 0.28) 0%, transparent 64%)`,
                'linear-gradient(180deg, rgba(28, 22, 20, 0.62) 0%, rgba(16, 14, 16, 0.68) 100%)',
              ].join(', ')
            : 'linear-gradient(180deg, rgba(24, 24, 30, 0.66) 0%, rgba(12, 12, 16, 0.72) 100%)',
          backdropFilter: 'blur(34px) saturate(195%) brightness(1.03)',
          WebkitBackdropFilter: 'blur(34px) saturate(195%) brightness(1.03)',
          border: '1px solid rgba(255, 255, 255, 0.17)',
          boxShadow:
            '0 28px 64px -16px rgba(0, 0, 0, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.24)',
        }
      : {};

    return {
      top: topCss,
      maxHeight: maxHExpr,
      transformOrigin: origin,
      ...tintVars,
      ...darkArtworkBackdrop,
    };
  }, [anchorY, isNowPlayingContext, trackPalette, useDarkArtworkGlass]);

  const portalRoot = typeof document !== 'undefined' ? document.body : null;
  if (!portalRoot) return null;

  const isCurrentPlayingTrack = Boolean(track && currentTrack?.id === track.id);
  const liked = track ? isTrackLiked(track.id) : false;
  const videoCandidate = resolveOfficialVideoCandidateForTrack(
    track,
    currentTrack,
    activeOfficialVideoCandidate
  );
  const revertCap = getRevertCapability(track, {
    isCurrentPlayingTrack,
    playbackSpeed,
    availableStreamCandidates,
  });

  const offlineRecord = track ? offlineFiles.find((f) => f.id === track.id) : undefined;
  const isOfflineSaved = Boolean(offlineRecord || track?.isOfflineCached || track?.provider === 'local');
  const dlTask = track
    ? downloadQueue.find(
        (t) => t.trackId === track.id && t.status !== 'completed' && t.status !== 'cancelled'
      )
    : undefined;
  const dlPct = track
    ? dlTask
      ? dlTask.progressPct
      : downloadProgress[track.id]
    : undefined;
  const isDownloading = Boolean(
    dlTask?.status === 'downloading' ||
      dlTask?.status === 'queued' ||
      (typeof dlPct === 'number' && dlPct >= 0 && dlPct < 100)
  );
  const downloadEligible = canDownloadTrack(track);

  const canRemoveFromCache = Boolean(isDisposableCached || offlineRecord);
  const parsedArtists = track ? parseArtistNames(track.artist) : [];
  const hasAlbum = Boolean(track?.album && track.album.trim().length > 0);

  const viewedPlaylistTracks = playlistTracks ?? (context === 'playlist' ? contextQueue : []);
  const isSongInViewedPlaylist = Boolean(
    context === 'playlist' &&
      track &&
      playlistId &&
      isTrackInPlaylist(viewedPlaylistTracks, track.id)
  );
  const canRemoveFromViewedPlaylist = Boolean(
    isSongInViewedPlaylist && isEditablePlaylist && onRemoveFromPlaylist
  );

  const sleepRemainingSec = sleepTimerEndsAt
    ? Math.max(0, Math.ceil((sleepTimerEndsAt - sleepNowMs) / 1000))
    : 0;
  const isSleepTimerActive = Boolean(
    sleepTimerEndOfTrack || (sleepTimerEndsAt && sleepRemainingSec > 0)
  );
  const sleepStatusLabel = sleepTimerEndOfTrack
    ? 'End of track'
    : sleepTimerEndsAt && sleepRemainingSec > 0
    ? formatCountdown(sleepRemainingSec)
    : sleepTimerMinutes
    ? `${sleepTimerMinutes}m`
    : 'Off';

  const closeOverlayIfNowPlaying = () => {
    if (isNowPlayingContext) {
      setNowPlayingOpen(false);
    }
  };

  const handleLike = () => {
    if (!track) return;
    triggerHaptic('light');
    if (!liked && disliked) {
      setTrackDisliked(track.id, false, accountKey);
      setDisliked(false);
    }
    void toggleLikeTrack(track);
    onClose();
  };

  const handleDislike = () => {
    if (!track) return;
    triggerHaptic('light');
    const next = toggleDislikedTrack(track.id, accountKey);
    setDisliked(next);
    pushToast(
      next
        ? `Marked "${track.title}" as disliked on this device.`
        : `Removed dislike for "${track.title}".`,
      'info'
    );
    onClose();
  };

  const handleShare = async () => {
    if (!track) return;
    triggerHaptic('selection');
    const payload = buildSongSharePayload(track);
    try {
      if (navigator.share) {
        await navigator.share(payload);
      } else {
        await navigator.clipboard.writeText(payload.text);
        pushToast(`Copied "${track.title}" share link.`, 'success');
      }
    } catch {
      // User dismissed native share dialog
    }
    onClose();
  };

  const handleRevertToOriginal = async () => {
    if (!track || !revertCap.visible || reverting) return;
    triggerHaptic('selection');

    if (revertCap.reason === 'speed') {
      setPlaybackSpeed(1);
      pushToast(`Restored "${track.title}" to 1.0x original playback speed.`, 'success');
      onClose();
      return;
    }

    if (revertCap.reason === 'stream' && availableStreamCandidates[0]) {
      setReverting(true);
      try {
        await switchActiveStreamSource(availableStreamCandidates[0]);
      } finally {
        setReverting(false);
      }
      onClose();
      return;
    }

    // Verified catalog lookup for variant tracks (e.g., slowed / sped up / remix)
    const baseQuery = revertCap.baseTitle
      ? `${parseArtistNames(track.artist)[0] || track.artist || ''} ${revertCap.baseTitle}`.trim()
      : track.title;
    setReverting(true);
    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(baseQuery)}&filter=songs&limit=12`
      );
      if (res.ok) {
        const data = await res.json();
        const candidates: Track[] = Array.isArray(data.tracks) ? data.tracks : [];
        const match = findVerifiedOriginalCatalogMatch(track, candidates);
        if (match) {
          onClose();
          await playTrack(
            match,
            [match, ...contextQueue.filter((t) => t.id !== match.id && t.id !== track.id)]
          );
          pushToast(`Switched to original: "${match.title}"`, 'success');
          return;
        }
      }
      pushToast('No verified original version found in connected catalog.', 'info');
    } catch {
      pushToast('Could not reach catalog to verify an original version.', 'error');
    } finally {
      setReverting(false);
      onClose();
    }
  };

  const handleStartRadio = async () => {
    if (!track || startingRadio || !guardRapidTap(`radio_${track.id}`, 500)) return;
    setStartingRadio(true);
    triggerHaptic('selection');
    onClose();

    const dislikedSet = new Set(loadDislikedTrackIds(accountKey));
    const leadArtist = parseArtistNames(track.artist)[0] || track.artist || '';
    const searchQuery = [leadArtist, track.title].filter(Boolean).join(' ').trim();

    try {
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(searchQuery)}&filter=songs&limit=20`
      );
      if (res.ok) {
        const data = await res.json();
        const related: Track[] = Array.isArray(data.tracks)
          ? data.tracks.filter(
              (t: Track) => t && t.id && t.id !== track.id && !dislikedSet.has(t.id)
            )
          : [];
        if (related.length > 0) {
          await playTrack(track, [track, ...related.slice(0, 19)]);
          pushToast(`Started radio from "${track.title}".`, 'success');
          return;
        }
      }
    } catch {
      // Fall back cleanly to contextual tracks when offline
    } finally {
      setStartingRadio(false);
    }

    const fallbackRelated = (contextQueue.length > 0 ? contextQueue : queue).filter(
      (t) => t && t.id !== track.id && !dislikedSet.has(t.id)
    );
    await playTrack(track, [track, ...fallbackRelated.slice(0, 19)]);
    pushToast(`Started radio from "${track.title}".`, 'success');
  };

  const handleRemoveFromCache = async () => {
    if (!track || !canRemoveFromCache || removingCache) return;
    setRemovingCache(true);
    triggerHaptic('selection');

    const selectedId = track.id;
    const selectedTitle = track.title;
    let removedSomething = false;
    let freedBytes = 0;

    try {
      if (isDisposableCached) {
        const cacheRes = await mediaCache.removeCachedSong(selectedId);
        if (cacheRes.removed) {
          removedSomething = true;
          freedBytes += cacheRes.freedBytes || 0;
        }
      }
      if (offlineRecord) {
        await removeStoredAudio(selectedId);
        removedSomething = true;
      }
      setIsDisposableCached(false);
      if (removedSomething) {
        const mbLabel =
          freedBytes >= 1024 * 1024
            ? ` (${(freedBytes / (1024 * 1024)).toFixed(1)} MB)`
            : '';
        pushToast(`Removed "${selectedTitle}" from cache${mbLabel}.`, 'info');
      }
    } finally {
      setRemovingCache(false);
      onClose();
    }
  };

  const handleOpenAlbum = () => {
    if (!track || !hasAlbum) return;
    triggerHaptic('selection');
    const selected = track;
    onClose();
    closeOverlayIfNowPlaying();
    navigateToAlbum({
      title: selected.album,
      artist: selected.artist,
      artwork: getBestArtworkUrl(selected) || selected.artwork,
    });
  };

  const handleOpenArtist = () => {
    if (!track || parsedArtists.length === 0) return;
    triggerHaptic('selection');
    const selected = track;
    if (parsedArtists.length === 1) {
      onClose();
      closeOverlayIfNowPlaying();
      navigateToArtist({
        name: parsedArtists[0],
        artwork: getBestArtworkUrl(selected) || selected.artwork,
      });
      return;
    }

    // Multiple artists: present clean frosted artist picker
    setSubModal({ type: 'artistPicker', track: selected, artists: parsedArtists });
    onClose();
  };

  const subModalAtmosphere = computeAtmosphericPalette(
    dynamicPalette.rgb,
    dynamicPalette.secondaryRgb,
    dynamicPalette.bottomRgb
  );

  // Automix overview live data (zero fabricated values)
  const automixCurrentAnalysis =
    currentTrack?.id ? automixEngine.getCachedAnalysis(currentTrack.id) : null;
  const upcomingTrack =
    currentIndex >= 0 && currentIndex + 1 < queue.length ? queue[currentIndex + 1] : null;
  const automixNextAnalysis =
    upcomingTrack?.id ? automixEngine.getCachedAnalysis(upcomingTrack.id) : null;
  const automixTransitionPlan =
    preferences.automixEnabled && (preferences.bitPerfectMode || 'off') === 'off'
      ? planAutomixTransition(
          automixCurrentAnalysis,
          automixNextAnalysis,
          preferences.crossfadeSeconds || 4
        )
      : null;

  return createPortal(
    <>
      {/* Main Tall Liquid Glass Floating Menu */}
      <AnimatePresence>
        {track && (
          <div
            key={`wc-song-menu-${track.id}`}
            className="fixed inset-0 z-[115]"
            role="dialog"
            aria-modal="true"
            aria-label={`Options for ${track.title}`}
          >
            {/* Soft dimmed backdrop tap-to-close */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: noAnim ? 0.06 : 0.16 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/38 dark:bg-black/48 backdrop-blur-[1.5px]"
            />

            {/* Floating Right-Aligned Liquid Glass Popover */}
            <motion.div
              initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
              transition={
                noAnim
                  ? { duration: 0.08 }
                  : { type: 'spring', stiffness: 460, damping: 33, mass: 0.72 }
              }
              style={popoverStyle}
              onClick={(e) => e.stopPropagation()}
              className={`fixed right-3 sm:right-6 z-10 w-[290px] sm:w-[300px] max-w-[calc(100vw-24px)] overflow-y-auto overscroll-contain no-scrollbar rounded-[28px] py-2 select-none ${
                useDarkArtworkGlass
                  ? 'dark text-white'
                  : 'wc-glass-menu wc-liquid-refract-pill wc-liquid-rim text-zinc-950 dark:text-white'
              }`}
            >
              {/* Group 1: Top 3 Quick Icon Actions (Like | Dislike | Share) */}
              <div className="grid grid-cols-3 px-2.5 pt-1.5 pb-2">
                <button
                  type="button"
                  onClick={handleLike}
                  className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:scale-95 transition-all cursor-pointer"
                >
                  <Star
                    className={`w-[22px] h-[22px] stroke-[1.75] ${
                      liked ? 'fill-current text-amber-500 dark:text-amber-300' : ''
                    }`}
                  />
                  <span className="text-[12.5px] font-medium opacity-92">
                    {liked ? 'Liked' : 'Like'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleDislike}
                  className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:scale-95 transition-all cursor-pointer"
                >
                  <HeartCrack
                    className={`w-[22px] h-[22px] stroke-[1.75] ${
                      disliked ? 'text-rose-500 dark:text-rose-400' : ''
                    }`}
                  />
                  <span className="text-[12.5px] font-medium opacity-92">
                    {disliked ? 'Disliked' : 'Dislike'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex flex-col items-center justify-center gap-1.5 py-2 rounded-2xl hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:scale-95 transition-all cursor-pointer"
                >
                  <Share className="w-[22px] h-[22px] stroke-[1.75]" />
                  <span className="text-[12.5px] font-medium opacity-92">Share</span>
                </button>
              </div>

              <div className="mx-4 h-px bg-black/[0.09] dark:bg-white/[0.13]" />

              {/* Group 2: Media & Video Actions */}
              <div className="py-1.5">
                {revertCap.visible && (
                  <button
                    type="button"
                    disabled={reverting}
                    onClick={() => void handleRevertToOriginal()}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {reverting ? (
                      <Loader2 className="w-[20px] h-[20px] shrink-0 animate-spin opacity-90" />
                    ) : (
                      <Undo2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                    )}
                    <span className="text-[15px] font-medium leading-tight">
                      Revert to original
                    </span>
                  </button>
                )}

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
                      ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] cursor-pointer'
                      : 'opacity-42 cursor-not-allowed'
                  }`}
                >
                  <Video className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <div className="min-w-0">
                    <span className="block text-[15px] font-medium leading-tight">
                      Convert to video
                    </span>
                    {!videoCandidate && (
                      <span className="block text-[11.5px] opacity-65 mt-0.5">
                        No linked official video
                      </span>
                    )}
                  </div>
                </button>
              </div>

              <div className="mx-4 h-px bg-black/[0.09] dark:bg-white/[0.13]" />

              {/* Group 3: Playlist Management */}
              <div className="py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    const selected = track;
                    onClose();
                    setPlaylistModalTrack(selected);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <ListPlus className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <span className="text-[15px] font-medium leading-tight">Add to playlist</span>
                </button>

                {isSongInViewedPlaylist &&
                  (canRemoveFromViewedPlaylist ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!guardRapidTap(`remove_pl_${playlistId}_${track.id}`, 450)) return;
                        triggerHaptic('selection');
                        const selectedId = track.id;
                        onClose();
                        void onRemoveFromPlaylist!(selectedId);
                      }}
                      className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                    >
                      <ListMinus className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                      <span className="text-[15px] font-medium leading-tight">
                        Remove from this playlist
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors opacity-42 cursor-not-allowed"
                    >
                      <ListMinus className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                      <div className="min-w-0">
                        <span className="block text-[15px] font-medium leading-tight">
                          Remove from this playlist
                        </span>
                        <span className="block text-[11.5px] opacity-65 mt-0.5">
                          {playlistReadOnlyReason || 'Editing is not supported for this playlist'}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>

              <div className="mx-4 h-px bg-black/[0.09] dark:bg-white/[0.13]" />

              {/* Group 4: Radio, Queue, Download & Cache */}
              <div className="py-1.5">
                <button
                  type="button"
                  onClick={() => void handleStartRadio()}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <Radio className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <span className="text-[15px] font-medium leading-tight">Start radio</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!guardRapidTap(`next_${track.id}`)) return;
                    triggerHaptic('selection');
                    addToQueue(track, true);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <ListStart className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <span className="text-[15px] font-medium leading-tight">Play next</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!guardRapidTap(`queue_${track.id}`)) return;
                    triggerHaptic('selection');
                    addToQueue(track, false);
                    onClose();
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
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
                    if (!guardRapidTap(`dl_${track.id}`, 500)) return;
                    triggerHaptic('selection');
                    void downloadTrackForOffline(track);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                    !downloadEligible || isOfflineSaved || isDownloading
                      ? 'opacity-48 cursor-not-allowed'
                      : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] cursor-pointer'
                  }`}
                >
                  {isDownloading ? (
                    <Loader2 className="w-[20px] h-[20px] shrink-0 animate-spin opacity-90" />
                  ) : isOfflineSaved ? (
                    <CheckCircle2 className="w-[20px] h-[20px] shrink-0 text-emerald-500 dark:text-emerald-400" />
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
                      <span className="block text-[11.5px] opacity-65 mt-0.5">
                        Unavailable for this source
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!canRemoveFromCache || removingCache}
                  aria-disabled={!canRemoveFromCache || removingCache}
                  onClick={() => void handleRemoveFromCache()}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                    canRemoveFromCache && !removingCache
                      ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] cursor-pointer'
                      : 'opacity-42 cursor-not-allowed'
                  }`}
                >
                  <Trash2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <div className="min-w-0">
                    <span className="block text-[15px] font-medium leading-tight">
                      {offlineRecord && !isDisposableCached ? 'Remove download' : 'Remove from cache'}
                    </span>
                    {!canRemoveFromCache && (
                      <span className="block text-[11.5px] opacity-65 mt-0.5">Not in cache</span>
                    )}
                  </div>
                </button>

                {onAttachLrc && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      const fn = onAttachLrc;
                      onClose();
                      fn();
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                  >
                    <AudioLines className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                    <span className="text-[15px] font-medium leading-tight">Attach .lrc lyrics</span>
                  </button>
                )}

                {onRemoveTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      const fn = onRemoveTrack;
                      onClose();
                      fn();
                    }}
                    className="w-full flex items-center gap-3.5 px-5 py-3 text-left text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 active:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75]" />
                    <span className="text-[15px] font-medium leading-tight">
                      {removeTrackLabel || 'Remove from Library'}
                    </span>
                  </button>
                )}
              </div>

              <div className="mx-4 h-px bg-black/[0.09] dark:bg-white/[0.13]" />

              {/* Group 5: Album, Artist & Song Info */}
              <div className="py-1.5">
                <button
                  type="button"
                  disabled={!hasAlbum}
                  aria-disabled={!hasAlbum}
                  onClick={handleOpenAlbum}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                    hasAlbum
                      ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] cursor-pointer'
                      : 'opacity-42 cursor-not-allowed'
                  }`}
                >
                  <Disc3 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <div className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-tight">Open album</span>
                    <span className="block text-[12px] opacity-65 truncate mt-0.5">
                      {hasAlbum ? track.album : 'Album unavailable'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={parsedArtists.length === 0}
                  aria-disabled={parsedArtists.length === 0}
                  onClick={handleOpenArtist}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                    parsedArtists.length > 0
                      ? 'hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] cursor-pointer'
                      : 'opacity-42 cursor-not-allowed'
                  }`}
                >
                  <Mic2 className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <div className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-tight">Open artist</span>
                    <span className="block text-[12px] opacity-65 truncate mt-0.5">
                      {parsedArtists.length > 0 ? track.artist : 'Artist unavailable'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    const selected = track;
                    setSubModal({ type: 'info', track: selected });
                    onClose();
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <Info className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                  <span className="text-[15px] font-medium leading-tight">Song Info</span>
                </button>
              </div>

              {/* Group 6: Now Playing Only Controls */}
              {isNowPlayingContext && (
                <>
                  <div className="mx-4 h-px bg-black/[0.09] dark:bg-white/[0.13]" />

                  <div className="py-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSubModal({ type: 'sleep' });
                        onClose();
                      }}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <Moon
                          className={`w-[20px] h-[20px] shrink-0 stroke-[1.75] ${
                            isSleepTimerActive ? 'text-amber-400' : 'opacity-90'
                          }`}
                        />
                        <span className="text-[15px] font-medium leading-tight">Sleep timer</span>
                      </div>
                      {isSleepTimerActive && (
                        <span className="text-[11.5px] font-mono font-semibold text-amber-300 shrink-0 tabular-nums">
                          {sleepStatusLabel}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSubModal({ type: 'automix' });
                        onClose();
                      }}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <AudioLines
                          className={`w-[20px] h-[20px] shrink-0 stroke-[1.75] ${
                            preferences.automixEnabled ? 'text-emerald-400' : 'opacity-90'
                          }`}
                        />
                        <span className="text-[15px] font-medium leading-tight">
                          Automix overview
                        </span>
                      </div>
                      {preferences.automixEnabled && (
                        <span className="text-[11.5px] font-medium text-emerald-300 shrink-0">
                          Active
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSubModal({ type: 'lyricsOffset' });
                        onClose();
                      }}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:bg-black/[0.1] dark:active:bg-white/[0.14] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <SlidersHorizontal className="w-[20px] h-[20px] shrink-0 stroke-[1.75] opacity-90" />
                        <span className="text-[15px] font-medium leading-tight">
                          Lyrics offset
                        </span>
                      </div>
                      {(preferences.lyricsOffsetMs || 0) !== 0 && (
                        <span className="text-[11.5px] font-mono opacity-75 shrink-0 tabular-nums">
                          {formatOffsetMs(preferences.lyricsOffsetMs)}
                        </span>
                      )}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sub-Modal: Song Info (Verified Metadata for Exact Selected Track) */}
      <SongInfoModal
        track={subModal.type === 'info' ? subModal.track : null}
        onClose={() => setSubModal({ type: 'none' })}
        reduceMotion={noAnim}
      />

      {/* Sub-Modal: Multi-Artist Picker */}
      <AnimatePresence>
        {subModal.type === 'artistPicker' && (
          <div
            className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Choose artist"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSubModal({ type: 'none' })}
              className="fixed inset-0 bg-black/52 backdrop-blur-[4px]"
            />
            <motion.div
              initial={noAnim ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={noAnim ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.96 }}
              className="relative z-10 w-full sm:max-w-sm rounded-t-[28px] sm:rounded-[26px] wc-glass-dialog wc-liquid-rim p-5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] text-zinc-950 dark:text-white space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold">Open artist</h3>
                  <p className="text-xs opacity-65 truncate mt-0.5">{subModal.track.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubModal({ type: 'none' })}
                  aria-label="Close artist picker"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-1.5">
                {subModal.artists.map((artistName) => (
                  <button
                    key={artistName}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      const selectedTrack = subModal.track;
                      setSubModal({ type: 'none' });
                      closeOverlayIfNowPlaying();
                      navigateToArtist({
                        name: artistName,
                        artwork: getBestArtworkUrl(selectedTrack) || selectedTrack.artwork,
                      });
                    }}
                    className="w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl bg-black/[0.045] dark:bg-white/[0.07] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] text-left transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full bg-black/10 dark:bg-white/12 flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                    <span className="text-sm font-semibold truncate">{artistName}</span>
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sub-Modal: Sleep Timer */}
      <AnimatePresence>
        {subModal.type === 'sleep' && (
          <div
            className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Sleep timer"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSubModal({ type: 'none' })}
              className="fixed inset-0 bg-black/58 backdrop-blur-[6px]"
            />
            <motion.div
              initial={noAnim ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={noAnim ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
              style={{ backgroundImage: subModalAtmosphere.sheetGradient }}
              className="dark relative z-10 w-full sm:max-w-md max-h-[84dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim p-5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Moon className="w-5 h-5 text-amber-300" />
                  <h3 className="font-display text-lg font-bold">Sleep timer</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSubModal({ type: 'none' })}
                  aria-label="Close sleep timer"
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isSleepTimerActive && (
                <div className="p-4 rounded-2xl wc-glass-surface border border-white/20 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-white/60 font-semibold">
                      {sleepTimerEndOfTrack ? 'Scheduled stop' : 'Playback stops in'}
                    </p>
                    <p className="font-display text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {sleepTimerEndOfTrack
                        ? 'End of current track'
                        : formatCountdown(sleepRemainingSec)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!sleepTimerEndOfTrack && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          extendSleepTimer(5);
                        }}
                        className="px-3 py-2 rounded-xl wc-glass-control text-xs font-semibold text-white hover:bg-white/20"
                      >
                        +5m
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setSleepTimer(null);
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-500/25 border border-rose-400/30 text-xs font-semibold text-rose-200"
                    >
                      Off
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setSleepTimerEndOfTrack(!sleepTimerEndOfTrack);
                  if (!sleepTimerEndOfTrack) setSubModal({ type: 'none' });
                }}
                className={`w-full flex items-center justify-between p-4 rounded-2xl transition-all ${
                  sleepTimerEndOfTrack
                    ? 'bg-white/20 border border-white/35 font-semibold'
                    : 'wc-glass-surface hover:bg-white/10'
                }`}
              >
                <div className="text-left">
                  <p className="text-sm font-semibold">End of current track</p>
                  <p className="text-xs text-white/65 mt-0.5">
                    Pause automatically when this song finishes
                  </p>
                </div>
                {sleepTimerEndOfTrack && <AppIcon name="check" className="w-5 h-5 shrink-0" />}
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                {[5, 10, 15, 30, 45, 60, 90, 120].map((m) => {
                  const activePreset = !sleepTimerEndOfTrack && sleepTimerMinutes === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSleepTimer(m);
                        setSubModal({ type: 'none' });
                      }}
                      className={`flex items-center justify-between px-4 py-3 rounded-2xl transition-all ${
                        activePreset
                          ? 'bg-white/22 border border-white/35 font-bold'
                          : 'wc-glass-surface hover:bg-white/10'
                      }`}
                    >
                      <span className="text-sm">
                        {m >= 60 && m % 60 === 0
                          ? `${m / 60} ${m / 60 === 1 ? 'Hour' : 'Hours'}`
                          : `${m} Minutes`}
                      </span>
                      {activePreset && <AppIcon name="check" className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const mins = Number(customSleepInput.trim());
                  if (!Number.isFinite(mins) || mins < 1 || mins > 480) {
                    pushToast('Enter a duration between 1 and 480 minutes.', 'error');
                    return;
                  }
                  triggerHaptic('selection');
                  setSleepTimer(mins);
                  setCustomSleepInput('');
                  setSubModal({ type: 'none' });
                }}
                className="p-3 rounded-2xl wc-glass-surface flex items-center gap-2.5"
              >
                <input
                  type="number"
                  min={1}
                  max={480}
                  inputMode="numeric"
                  value={customSleepInput}
                  onChange={(e) => setCustomSleepInput(e.target.value)}
                  placeholder="Custom minutes (1–480)"
                  className="flex-1 min-w-0 bg-black/30 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-white/45 focus:outline-none focus:border-white/35"
                />
                <button
                  type="submit"
                  disabled={!customSleepInput.trim()}
                  className="px-4 py-2 rounded-xl wc-glass-control text-xs font-semibold disabled:opacity-40"
                >
                  Set
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sub-Modal: Automix Overview (Real State & Analysis Only) */}
      <AnimatePresence>
        {subModal.type === 'automix' && (
          <div
            className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Automix overview"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSubModal({ type: 'none' })}
              className="fixed inset-0 bg-black/58 backdrop-blur-[6px]"
            />
            <motion.div
              initial={noAnim ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={noAnim ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
              style={{ backgroundImage: subModalAtmosphere.sheetGradient }}
              className="dark relative z-10 w-full sm:max-w-md max-h-[84dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim p-5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] text-white space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <AudioLines className="w-5 h-5 text-emerald-300" />
                  <h3 className="font-display text-lg font-bold">Automix overview</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSubModal({ type: 'none' })}
                  aria-label="Close Automix overview"
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-2xl wc-glass-surface flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Automix transitions</p>
                  <p className="text-xs text-white/65 mt-0.5">
                    {(preferences.bitPerfectMode || 'off') !== 'off'
                      ? 'Paused while Bit-Perfect output is enabled'
                      : preferences.automixEnabled
                      ? 'Beat-aligned seamless transitions active'
                      : 'Standard gapless / manual crossfade active'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(preferences.automixEnabled)}
                  data-checked={preferences.automixEnabled ? 'true' : 'false'}
                  onClick={() => {
                    triggerHaptic('selection');
                    updatePreferences({ automixEnabled: !preferences.automixEnabled });
                  }}
                  className="wc-glass-switch shrink-0"
                >
                  <span
                    className={`wc-glass-switch-thumb ${
                      preferences.automixEnabled ? 'translate-x-[23px]' : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>

              {preferences.automixEnabled && (
                <div className="space-y-2">
                  <p className="text-[11px] uppercase tracking-wider text-white/55 font-semibold px-1">
                    Signal Analysis Mode
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['efficient', 'balanced', 'performance'] as AutomixPerformanceMode[]).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            updatePreferences({ automixPerformance: mode });
                          }}
                          className={`py-2.5 px-2 rounded-xl text-xs font-semibold capitalize transition-all ${
                            (preferences.automixPerformance || 'balanced') === mode
                              ? 'bg-white/22 border border-white/35 text-white'
                              : 'wc-glass-surface text-white/75 hover:text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl wc-glass-surface">
                  <span className="text-white/65">Current track BPM</span>
                  <span className="font-mono font-semibold text-white">
                    {automixCurrentAnalysis && automixCurrentAnalysis.bpm > 0
                      ? `${Math.round(automixCurrentAnalysis.bpm)} BPM`
                      : 'Not analyzed'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl wc-glass-surface">
                  <span className="text-white/65">Integrated loudness</span>
                  <span className="font-mono font-semibold text-white">
                    {automixCurrentAnalysis
                      ? `${automixCurrentAnalysis.integratedLufs.toFixed(1)} LUFS`
                      : 'Not measured'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl wc-glass-surface">
                  <span className="text-white/65">Next in queue</span>
                  <span className="font-medium text-white truncate max-w-[190px] text-right">
                    {upcomingTrack ? upcomingTrack.title : 'End of queue'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl wc-glass-surface">
                  <span className="text-white/65">Planned transition</span>
                  <span className="font-mono font-semibold text-white">
                    {!preferences.automixEnabled
                      ? 'Automix off'
                      : !upcomingTrack
                      ? 'No next track'
                      : automixTransitionPlan
                      ? `${automixTransitionPlan.crossfadeDurationSec}s${
                          automixTransitionPlan.beatAligned ? ' · Beat-aligned' : ''
                        }`
                      : 'Disabled in Bit-Perfect'}
                  </span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sub-Modal: Lyrics Offset */}
      <AnimatePresence>
        {subModal.type === 'lyricsOffset' && (
          <div
            className="fixed inset-0 z-[125] flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Lyrics offset"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSubModal({ type: 'none' })}
              className="fixed inset-0 bg-black/58 backdrop-blur-[6px]"
            />
            <motion.div
              initial={noAnim ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={noAnim ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
              style={{ backgroundImage: subModalAtmosphere.sheetGradient }}
              className="dark relative z-10 w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim p-5 pb-[calc(24px+env(safe-area-inset-bottom,0px))] text-white space-y-5 text-center"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-5 h-5 text-white/90" />
                  <h3 className="font-display text-lg font-bold">Lyrics offset</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSubModal({ type: 'none' })}
                  aria-label="Close lyrics offset"
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-white/70">
                Fine-tune synchronized lyrics timing against live audio playback.
              </p>

              <div
                className="text-4xl font-mono font-bold tabular-nums"
                style={{ color: subModalAtmosphere.highlightColor }}
              >
                {formatOffsetMs(preferences.lyricsOffsetMs)}
              </div>

              <input
                type="range"
                min={-3000}
                max={3000}
                step={50}
                value={Math.max(-3000, Math.min(3000, preferences.lyricsOffsetMs || 0))}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  updatePreferences({ lyricsOffsetMs: nextVal });
                }}
                aria-label="Lyrics timing offset milliseconds"
                className="w-full accent-white cursor-pointer"
              />

              <div className="grid grid-cols-3 gap-2">
                {[-500, -100, -50, 50, 100, 500].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      const cur = preferences.lyricsOffsetMs || 0;
                      const next = Math.max(-5000, Math.min(5000, cur + delta));
                      updatePreferences({ lyricsOffsetMs: next });
                    }}
                    className="py-2.5 rounded-xl wc-glass-control text-xs font-mono font-bold transition-all active:scale-95"
                  >
                    {delta > 0 ? `+${delta}` : delta}ms
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  updatePreferences({ lyricsOffsetMs: 0 });
                }}
                className="py-2.5 px-5 rounded-full wc-glass-control text-xs font-semibold text-white/90 hover:text-white"
              >
                Reset to 0 ms
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>,
    portalRoot
  );
};

interface SongInfoModalProps {
  track: Track | null;
  onClose: () => void;
  reduceMotion?: boolean;
}

/**
 * Reusable Liquid Glass Track Metadata dialog opened from "Song Info".
 * Strictly displays verified fields for the selected track only.
 */
export const SongInfoModal: React.FC<SongInfoModalProps> = ({
  track,
  onClose,
  reduceMotion = false,
}) => {
  const { currentTrack, activeAudioInfo, offlineFiles, preferences } = useWaveChord();
  const [isCachedOnDevice, setIsCachedOnDevice] = useState(false);
  const noAnim = reduceMotion || preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!track) return;
    let cancelled = false;
    void mediaCache.hasCachedSong(track.id).then((cached) => {
      if (!cancelled) setIsCachedOnDevice(cached);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [track, onClose]);

  const portalRoot = typeof document !== 'undefined' ? document.body : null;
  if (!portalRoot) return null;

  const offlineRec = track ? offlineFiles.find((f) => f.id === track.id) : undefined;
  const rows = track
    ? buildSongMetadataRows(track, {
        isCurrentPlayingTrack: currentTrack?.id === track.id,
        activeAudioInfo,
        offlineRecord: offlineRec,
        isCachedOnDevice,
      })
    : [];

  return createPortal(
    <AnimatePresence>
      {track && (
        <div
          className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Song info for ${track.title}`}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/52 backdrop-blur-[4px]"
          />
          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }}
            className="relative z-10 w-full sm:max-w-md max-h-[84dvh] overflow-y-auto rounded-t-[28px] sm:rounded-[26px] wc-glass-dialog wc-liquid-rim p-5 pb-[calc(22px+env(safe-area-inset-bottom,0px))] space-y-4 text-zinc-950 dark:text-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <Artwork
                  src={offlineRec?.artworkDataUrl || getBestArtworkUrl(track)}
                  fallbackUrls={
                    offlineRec?.artworkDataUrl ? undefined : getBestArtworkCandidates(track)
                  }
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
              {rows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl bg-black/[0.045] dark:bg-white/[0.06]"
                >
                  <span className="opacity-65 shrink-0">{row.label}</span>
                  <span className="font-mono text-right truncate font-medium">{row.value}</span>
                </div>
              ))}
              {track.duration > 0 && rows.length === 0 && (
                <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-xl bg-black/[0.045] dark:bg-white/[0.06]">
                  <span className="opacity-65">Duration</span>
                  <span className="font-mono">{formatSongDuration(track.duration)}</span>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    portalRoot
  );
};
