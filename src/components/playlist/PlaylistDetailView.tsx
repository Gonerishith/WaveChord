import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  Loader2,
  MoreHorizontal,
  MoreVertical,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { usePlaylistMenu } from '../../context/PlaylistMenuContext';
import {
  getImportJobSnapshot,
  startRetryUnmatchedJob,
  subscribeImportJobs,
  type ImportJobState,
} from '../../lib/importJobManager';
// Use unified getBestArtworkUrl helper for playlist track thumbnails
import { canTrackAttemptOfflineDownload, getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import { clampGlassLevel, getPresetDefaultLevel } from '../../lib/liquidGlass';
import { getPlaylistEditability } from '../../lib/playlistManagement';
import { isPlaylistPinned, togglePinnedPlaylist } from '../../lib/playlistPins';
import {
  computePlaylistSurfaceTheme,
  extractPlaylistPalette,
  formatPlaylistDuration,
  getInitialPlaylistPalette,
} from '../../lib/playlistTheme';
import { AppIcon } from '../AppIcon';
import { Artwork } from '../Artwork';
import { AutoMarqueeText } from '../AutoMarqueeText';
import { formatTime } from '../TrackRow';
import { PlaylistArtworkCollage } from './PlaylistArtworkCollage';
import {
  AddSongsToPlaylistModal,
  ConfirmActionModal,
  PlaylistOptionsPopover,
  PlaylistSortPopover,
  RenamePlaylistModal,
  type PlaylistSortMode,
} from './PlaylistPopovers';
import { PlaylistReorderView } from './PlaylistReorderView';
import { PlaylistSongMenu, SongInfoModal } from './PlaylistSongMenu';
import type { Playlist, Track } from '../../types/music';

interface PlaylistDetailViewProps {
  playlist: Playlist;
  onBack: () => void;
}

/**
 * Custom 3-line descending Sort icon matching BitChord Screenshots 1 & 2.
 */
const SortLinesIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path
      d="M4 7H20M4 12H15M4 17H10"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Active playing 3-bar audio equalizer overlay on the currently playing track thumbnail (Screenshot 6).
 */
const PlayingEqualizerBars: React.FC<{ reduceMotion: boolean }> = ({ reduceMotion }) => (
  <span className="inline-flex items-end justify-center gap-[3px] h-4 w-5" aria-hidden="true">
    <span
      className={`w-[3px] rounded-full bg-white ${
        reduceMotion ? 'h-2.5' : 'animate-[wc-eq-1_0.85s_ease-in-out_infinite]'
      }`}
      style={{ height: reduceMotion ? '10px' : undefined }}
    />
    <span
      className={`w-[3px] rounded-full bg-white ${
        reduceMotion ? 'h-4' : 'animate-[wc-eq-2_0.72s_ease-in-out_infinite]'
      }`}
      style={{ height: reduceMotion ? '15px' : undefined }}
    />
    <span
      className={`w-[3px] rounded-full bg-white ${
        reduceMotion ? 'h-2' : 'animate-[wc-eq-3_0.92s_ease-in-out_infinite]'
      }`}
      style={{ height: reduceMotion ? '8px' : undefined }}
    />
  </span>
);

function useResolvedDarkState(themePref: string): { isDark: boolean; isAmoled: boolean } {
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  if (themePref === 'light') return { isDark: false, isAmoled: false };
  if (themePref === 'amoled') return { isDark: true, isAmoled: true };
  if (themePref === 'dark') return { isDark: true, isAmoled: false };
  return { isDark: systemDark, isAmoled: false };
}

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({
  playlist,
  onBack,
}) => {
  const {
    user,
    ytMusicStatus,
    preferences,
    currentTrack,
    isPlaying,
    shuffle,
    playTrack,
    togglePlayPause,
    toggleShuffle,
    addTracksToQueue,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    renamePlaylist,
    deletePlaylist,
    replacePlaylistTracks,
    downloadPlaylistForOffline,
    playlists,
    offlineFiles,
    isPlaylistSubscribedForOffline,
    downloadProgress,
    downloadQueue,
    removeStoredAudio,
    loadingRemotePlaylistId,
    loadingMorePlaylistId,
    remotePlaylistErrors,
    loadRemotePlaylistTracks,
    loadMoreRemotePlaylistTracks,
    likedTracks,
    combinedHistory,
    localFiles,
    pushToast,
  } = useWaveChord();

  const { pendingReorderPlaylistId, consumePendingReorderPlaylistId } = usePlaylistMenu();

  const accountKey = user?.uid || 'default';
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const { isDark, isAmoled } = useResolvedDarkState(preferences.theme);
  const glassLevel = clampGlassLevel(
    preferences.glassIntensityLevel,
    getPresetDefaultLevel(preferences.glassIntensity)
  );

  // Visual palette derived from playlist artwork / 2x2 collage
  const [paletteRgb, setPaletteRgb] = useState<{
    rgb: [number, number, number];
    secondaryRgb: [number, number, number];
  }>(() => getInitialPlaylistPalette(playlist));

  // UI modes & popovers
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<PlaylistSortMode>('default');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [reorderMode, setReorderMode] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [deletePlaylistConfirmOpen, setDeletePlaylistConfirmOpen] = useState(false);
  const [deleteDownloadsConfirmOpen, setDeleteDownloadsConfirmOpen] = useState(false);
  const [addSongsModalOpen, setAddSongsModalOpen] = useState(false);
  const [songMenuState, setSongMenuState] = useState<{
    track: Track;
    anchorY: number | null;
  } | null>(null);
  const [songInfoTrack, setSongInfoTrack] = useState<Track | null>(null);
  const [isPinned, setIsPinned] = useState<boolean>(() =>
    isPlaylistPinned(playlist.id, accountKey)
  );
  const [showCompactTitle, setShowCompactTitle] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const heroTitleRef = useRef<HTMLDivElement | null>(null);

  const playlistEditability = useMemo(() => getPlaylistEditability(playlist), [playlist]);
  const isEditable = playlistEditability.editable;
  const playlistReadOnlyReason = playlistEditability.reason;
  const isLoadingTracks = loadingRemotePlaylistId === playlist.id;
  const loadError = remotePlaylistErrors[playlist.id] || null;

  // Reset per-playlist transient UI state when switching playlists
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setSearchOpen(false);
    setSearchQuery('');
    setSortMode('default');
    setSortMenuOpen(false);
    setPlaylistMenuOpen(false);
    setReorderMode(false);
    setRenameModalOpen(false);
    setDeletePlaylistConfirmOpen(false);
    setDeleteDownloadsConfirmOpen(false);
    setAddSongsModalOpen(false);
    setSongMenuState(null);
    setSongInfoTrack(null);
    setIsPinned(isPlaylistPinned(playlist.id, accountKey));
    setPaletteRgb(getInitialPlaylistPalette(playlist));
  }, [playlist.id, accountKey]);

  // Honor direct "Reorder songs" launches triggered from the long-press contextual menu
  useEffect(() => {
    if (isEditable && pendingReorderPlaylistId === playlist.id) {
      if (consumePendingReorderPlaylistId(playlist.id)) {
        setReorderMode(true);
      }
    }
  }, [isEditable, pendingReorderPlaylistId, playlist.id, consumePendingReorderPlaylistId]);

  // Extract true playlist artwork color palette asynchronously (with stale cancellation)
  const artworkSignature = useMemo(() => {
    const first4 = playlist.tracks
      .slice(0, 8)
      .map((t) => t.artwork)
      .filter(Boolean)
      .slice(0, 4)
      .join('|');
    return `${playlist.id}::${playlist.artwork || ''}::${first4}`;
  }, [playlist.id, playlist.artwork, playlist.tracks]);

  useEffect(() => {
    const controller = new AbortController();
    extractPlaylistPalette(playlist, controller.signal)
      .then((pal) => {
        if (!controller.signal.aborted) {
          setPaletteRgb(pal);
        }
      })
      .catch(() => {});
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artworkSignature]);

  // Scroll observer: reveal compact title in floating top bar only once hero title scrolls past
  useEffect(() => {
    if (reorderMode) return;
    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const el = heroTitleRef.current;
      if (!el) {
        setShowCompactTitle(false);
        return;
      }
      const rect = el.getBoundingClientRect();
      const next = rect.bottom < 64;
      setShowCompactTitle((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reorderMode, searchOpen]);

  // Focus inline search field when opened
  useEffect(() => {
    if (!searchOpen) return;
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 80);
    return () => window.clearTimeout(id);
  }, [searchOpen]);

  // Escape closes inline search when no modal is open
  useEffect(() => {
    if (!searchOpen || sortMenuOpen || playlistMenuOpen || songMenuState || songInfoTrack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, sortMenuOpen, playlistMenuOpen, songMenuState, songInfoTrack]);

  // Compute adaptive Dark/Light/AMOLED surface theme
  const theme = useMemo(
    () =>
      computePlaylistSurfaceTheme(paletteRgb.rgb, paletteRgb.secondaryRgb, {
        isDark,
        isAmoled,
        glassLevel,
      }),
    [paletteRgb, isDark, isAmoled, glassLevel]
  );

  // Check if tracks genuinely have per-track `addedAt` timestamps (currently Track schema does not)
  const hasDateAddedMetadata = useMemo(
    () =>
      playlist.tracks.some((t) => {
        const maybeAdded = (t as Track & { addedAt?: number }).addedAt;
        return typeof maybeAdded === 'number' && Number.isFinite(maybeAdded);
      }),
    [playlist.tracks]
  );

  // Presentation-only sorted & filtered track list (never mutates underlying playlist)
  const displayedTracks = useMemo(() => {
    const base = [...playlist.tracks];
    if (sortMode === 'alpha_asc') {
      base.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    } else if (sortMode === 'alpha_desc') {
      base.sort((a, b) => b.title.localeCompare(a.title, undefined, { sensitivity: 'base' }));
    } else if (sortMode === 'date_added' && hasDateAddedMetadata) {
      base.sort((a, b) => {
        const ta = (a as Track & { addedAt?: number }).addedAt ?? 0;
        const tb = (b as Track & { addedAt?: number }).addedAt ?? 0;
        return tb - ta;
      });
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q)
    );
  }, [playlist.tracks, sortMode, searchQuery, hasDateAddedMetadata]);

  // Fast offline status lookup
  const offlineMap = useMemo(() => {
    const map = new Map<string, (typeof offlineFiles)[number]>();
    for (const f of offlineFiles) {
      map.set(f.id, f);
    }
    return map;
  }, [offlineFiles]);

  const downloadSafety = useMemo(() => {
    const userLocalIds = new Set(localFiles.map((f) => f.id));
    const offlineOnly = playlist.tracks.filter(
      (t) => t.provider !== 'local' && !userLocalIds.has(t.id) && offlineMap.has(t.id)
    );
    const protectedByOthers = new Set<string>();
    for (const other of playlists) {
      if (other.id === playlist.id) continue;
      const otherHasOffline =
        isPlaylistSubscribedForOffline(other.id) ||
        other.tracks.some((t) => offlineMap.has(t.id));
      if (!otherHasOffline) continue;
      for (const t of other.tracks) {
        if (offlineMap.has(t.id)) protectedByOthers.add(t.id);
      }
    }
    const removable = offlineOnly.filter((t) => !protectedByOthers.has(t.id));
    return {
      removable,
      protectedCount: offlineOnly.length - removable.length,
    };
  }, [playlist.id, playlist.tracks, offlineMap, localFiles, playlists, isPlaylistSubscribedForOffline]);

  const downloadedPlaylistTracks = downloadSafety.removable;

  const hasEligibleDownloads = useMemo(
    () => playlist.tracks.some((t) => canTrackAttemptOfflineDownload(t)),
    [playlist.tracks]
  );

  // Suggested tracks for Add Songs modal (deduplicated Liked + Recent + Local)
  const suggestedLibraryTracks = useMemo(() => {
    const list: Track[] = [];
    const seen = new Set<string>();
    const sources: Track[] = [
      ...likedTracks,
      ...combinedHistory.map((h) => h.track),
      ...localFiles.map((l) => l.track),
    ];
    for (const t of sources) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list;
  }, [likedTracks, combinedHistory, localFiles]);

  // Derived metadata labels matching Screenshot 1
  const ownerDisplay = useMemo(() => {
    if (playlist.ownerName?.trim()) return playlist.ownerName.trim();
    if (playlist.source === 'youtube_music') {
      return ytMusicStatus?.activeProfile?.name || 'YouTube Music';
    }
    return user?.displayName?.trim() || 'You';
  }, [playlist.ownerName, playlist.source, ytMusicStatus?.activeProfile?.name, user?.displayName]);

  const totalTrackCount =
    playlist.tracks.length > 0 ? playlist.tracks.length : (playlist.trackCount ?? 0);
  const durationLabel = useMemo(() => formatPlaylistDuration(playlist.tracks), [playlist.tracks]);
  const isPartiallyLoaded = Boolean(
    playlist.source === 'youtube_music' && playlist.hasMore && playlist.nextContinuation
  );

  const isThisPlaylistActive = useMemo(() => {
    if (!currentTrack) return false;
    return playlist.tracks.some((t) => t.id === currentTrack.id);
  }, [currentTrack, playlist.tracks]);

  const isImportedPlaylist = playlist.source === 'imported';
  const importedUnmatchedCount = useMemo(
    () => (isImportedPlaylist ? playlist.tracks.filter((t) => t.importStatus === 'not_found').length : 0),
    [isImportedPlaylist, playlist.tracks]
  );
  const importedMatchedCount = Math.max(0, playlist.tracks.length - importedUnmatchedCount);

  const [activeImportJob, setActiveImportJob] = useState<ImportJobState | null>(() =>
    getImportJobSnapshot(user?.uid)
  );
  useEffect(() => {
    if (!isImportedPlaylist) return;
    setActiveImportJob(getImportJobSnapshot(user?.uid));
    return subscribeImportJobs(() => {
      setActiveImportJob(getImportJobSnapshot(user?.uid));
    });
  }, [isImportedPlaylist, user?.uid]);

  const isRetryingThisPlaylist = Boolean(
    activeImportJob &&
      activeImportJob.status === 'running' &&
      activeImportJob.targetPlaylistId === playlist.id
  );

  // Handlers
  const handlePlayOrPause = useCallback(() => {
    if (playlist.tracks.length === 0) return;
    triggerHaptic('selection');
    if (isThisPlaylistActive) {
      togglePlayPause();
      return;
    }
    const baseList = displayedTracks.length > 0 ? displayedTracks : playlist.tracks;
    const playableList = baseList.filter((t) => t.importStatus !== 'not_found');
    if (playableList.length === 0) {
      pushToast('No matched songs available to play yet. Tap Retry unmatched to search again.', 'info');
      return;
    }
    void playTrack(playableList[0], playableList);
  }, [playlist.tracks, displayedTracks, isThisPlaylistActive, togglePlayPause, playTrack, pushToast]);

  const handleShufflePlay = useCallback(() => {
    if (playlist.tracks.length === 0) return;
    triggerHaptic('selection');
    const sourceList = (displayedTracks.length > 0 ? displayedTracks : playlist.tracks).filter(
      (t) => t.importStatus !== 'not_found'
    );
    if (sourceList.length === 0) {
      pushToast('No matched songs available to shuffle yet.', 'info');
      return;
    }
    const shuffled = [...sourceList];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (!shuffle) {
      toggleShuffle();
    }
    void playTrack(shuffled[0], shuffled);
  }, [playlist.tracks, displayedTracks, shuffle, toggleShuffle, playTrack, pushToast]);

  const handleSharePlaylist = useCallback(async () => {
    const hasPublicYtmUrl =
      playlist.source === 'youtube_music' && Boolean(playlist.remotePlaylistId);
    const shareUrl = hasPublicYtmUrl
      ? `https://music.youtube.com/playlist?list=${encodeURIComponent(
          playlist.remotePlaylistId!
        )}`
      : undefined;
    const shareText = shareUrl
      ? `${playlist.name} — ${shareUrl}`
      : `${playlist.name} (${totalTrackCount} ${
          totalTrackCount === 1 ? 'track' : 'tracks'
        } in WaveChord)`;
    try {
      if (navigator.share) {
        await navigator.share(
          shareUrl
            ? { title: playlist.name, text: playlist.name, url: shareUrl }
            : { title: playlist.name, text: shareText }
        );
      } else {
        await navigator.clipboard.writeText(shareUrl || shareText);
        pushToast(
          shareUrl
            ? 'Playlist link copied to clipboard.'
            : 'Playlist details copied to clipboard.',
          'success'
        );
      }
    } catch {
      // User cancelled share
    }
  }, [playlist.name, playlist.source, playlist.remotePlaylistId, totalTrackCount, pushToast]);

  const handleTogglePin = useCallback(() => {
    const pinnedNow = togglePinnedPlaylist(playlist.id, accountKey);
    setIsPinned(pinnedNow);
    pushToast(
      pinnedNow ? `Pinned "${playlist.name}" to top of Playlists.` : `Unpinned "${playlist.name}".`,
      'success'
    );
  }, [playlist.id, playlist.name, accountKey, pushToast]);

  const handleDeletePlaylistDownloads = useCallback(async () => {
    if (downloadedPlaylistTracks.length === 0) return;
    for (const t of downloadedPlaylistTracks) {
      await removeStoredAudio(t.id);
    }
    pushToast(
      downloadSafety.protectedCount > 0
        ? `Removed ${downloadedPlaylistTracks.length} offline ${
            downloadedPlaylistTracks.length === 1 ? 'download' : 'downloads'
          } from "${playlist.name}" (${downloadSafety.protectedCount} kept for other offline playlists).`
        : `Removed ${downloadedPlaylistTracks.length} offline ${
            downloadedPlaylistTracks.length === 1 ? 'download' : 'downloads'
          } from "${playlist.name}".`,
      'info'
    );
  }, [downloadedPlaylistTracks, downloadSafety.protectedCount, removeStoredAudio, pushToast, playlist.name]);

  const handleToggleSearch = () => {
    triggerHaptic('selection');
    if (searchOpen) {
      setSearchOpen(false);
      setSearchQuery('');
    } else {
      setSortMenuOpen(false);
      setPlaylistMenuOpen(false);
      setSearchOpen(true);
    }
  };

  // Dedicated Reorder Songs Mode (Screenshot 5)
  if (reorderMode && isEditable) {
    return (
      <PlaylistReorderView
        playlist={playlist}
        theme={theme}
        isDark={isDark}
        onCancel={() => setReorderMode(false)}
        onSave={async (orderedTracks) => {
          await replacePlaylistTracks(playlist.id, orderedTracks);
          setReorderMode(false);
        }}
      />
    );
  }

  // Scoped CSS custom properties so global Liquid Glass controls adopt this playlist's extracted hue
  const containerCssVars = {
    '--wc-dynamic-r': String(theme.dynamicRgb[0]),
    '--wc-dynamic-g': String(theme.dynamicRgb[1]),
    '--wc-dynamic-b': String(theme.dynamicRgb[2]),
    '--wc-dynamic2-r': String(theme.dynamicSecondaryRgb[0]),
    '--wc-dynamic2-g': String(theme.dynamicSecondaryRgb[1]),
    '--wc-dynamic2-b': String(theme.dynamicSecondaryRgb[2]),
  } as React.CSSProperties;

  return (
    <div
      className="relative min-h-screen w-full overflow-x-clip"
      style={{
        ...containerCssVars,
        backgroundColor: theme.pageBg,
        color: theme.textPrimary,
      }}
    >
      {/* Edge-to-edge seamless artwork-derived backdrop (fixed behind scrolling content & dock) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 md:left-64 pointer-events-none z-0 transition-[background-image] duration-500"
        style={{ backgroundImage: theme.backdropGradient }}
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 md:left-64 pointer-events-none z-0 transition-[background-image] duration-500"
        style={{ backgroundImage: theme.heroGlowGradient }}
      />

      {/* Subtle top scroll gradient behind floating controls when scrolled */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none transition-opacity duration-200 ${
          showCompactTitle ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          height: 'calc(env(safe-area-inset-top, 0px) + 74px)',
          backgroundImage: theme.topFadeGradient,
        }}
      />

      {/* Independent Floating Top Navigation Controls (Screenshot 1 & 2) */}
      <div
        className="fixed z-40 left-4 md:left-[calc(16rem+1.75rem)] right-4 sm:right-7 lg:right-10 flex items-center justify-between gap-3 pointer-events-none"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        {/* Left: Circular Liquid Glass Back Button */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onBack();
          }}
          aria-label="Back to playlists"
          className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center shrink-0 active:scale-95 transition-transform"
          style={{ color: theme.textPrimary }}
        >
          <ChevronLeft className="w-[22px] h-[22px] -ml-0.5 stroke-[2.1]" />
        </button>

        {/* Center: Compact Scrolled Playlist Title (fades in only once large hero scrolls away) */}
        <div
          className={`min-w-0 flex-1 text-center px-1 transition-all duration-200 ${
            showCompactTitle
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 -translate-y-1'
          }`}
          aria-hidden={!showCompactTitle}
        >
          <AutoMarqueeText
            as="p"
            text={playlist.name}
            resetKey={`${playlist.id}_compact`}
            align="center"
            reduceMotion={reduceMotion}
            className="font-display text-[15px] font-bold tracking-[-0.015em]"
            style={{ color: theme.textPrimary }}
          />
        </div>

        {/* Right: Single Floating 3-Icon Liquid Glass Capsule (Search/X | Sort | More) */}
        <div
          className="pointer-events-auto h-11 rounded-full wc-floating-glass-btn wc-liquid-refract-pill wc-liquid-rim px-1.5 flex items-center shrink-0"
          style={{ color: theme.textPrimary }}
        >
          <button
            type="button"
            onClick={handleToggleSearch}
            aria-label={searchOpen ? 'Close playlist search' : 'Search this playlist'}
            aria-pressed={searchOpen}
            className="w-10 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform"
          >
            {searchOpen ? (
              <X className="w-[19px] h-[19px] stroke-[2.1]" />
            ) : (
              <Search className="w-[19px] h-[19px] stroke-[2]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setPlaylistMenuOpen(false);
              setSortMenuOpen((prev) => !prev);
            }}
            aria-label="Sort playlist"
            aria-expanded={sortMenuOpen}
            className="relative w-10 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform"
          >
            <SortLinesIcon className="w-[19px] h-[19px]" />
            {sortMode !== 'default' && (
              <span
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: theme.textPrimary }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setSortMenuOpen(false);
              setPlaylistMenuOpen((prev) => !prev);
            }}
            aria-label="Playlist options"
            aria-expanded={playlistMenuOpen}
            className="w-10 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform"
          >
            <MoreHorizontal className="w-[20px] h-[20px] stroke-[2.1]" />
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div
        className="relative z-10 w-full max-w-[760px] mx-auto px-4 sm:px-6 pb-8"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
      >
        {/* Hero Artwork — Smoothly collapses in Inline Search Mode (Screenshot 2) */}
        <AnimatePresence initial={false}>
          {!searchOpen && (
            <motion.div
              key="playlist-hero-artwork"
              initial={reduceMotion ? { opacity: 1 } : { opacity: 0, height: 0, scale: 0.94 }}
              animate={{ opacity: 1, height: 'auto', scale: 1 }}
              exit={reduceMotion ? { opacity: 0, height: 0 } : { opacity: 0, height: 0, scale: 0.94 }}
              transition={
                reduceMotion
                  ? { duration: 0.08 }
                  : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
              }
              className="overflow-hidden"
            >
              <div className="flex justify-center pt-1 pb-5">
                <PlaylistArtworkCollage
                  playlist={playlist}
                  className={`aspect-square ${
                    preferences.fullScreenAlbumCover
                      ? 'w-[90vw] max-w-[420px]'
                      : 'w-[76vw] max-w-[320px] sm:max-w-[340px]'
                  }`}
                  roundedClass="rounded-[15px]"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Centered Playlist Information Block (3 clean lines matching Screenshot 1 & 2) */}
        <div className="text-center px-2 space-y-1 min-w-0">
          <div ref={heroTitleRef} className="min-w-0 w-full">
            <AutoMarqueeText
              as="h1"
              text={playlist.name}
              resetKey={playlist.id}
              align="center"
              reduceMotion={reduceMotion}
              className="font-display text-[22px] sm:text-[25px] font-bold tracking-[-0.02em] leading-[1.2]"
              style={{ color: theme.textPrimary }}
            />
          </div>

          <p
            className="text-[14.5px] sm:text-[15px] font-normal leading-snug truncate"
            style={{ color: theme.textSecondary }}
          >
            {ownerDisplay}, {totalTrackCount} {totalTrackCount === 1 ? 'track' : 'tracks'}
          </p>

          <p
            className="text-[12.5px] sm:text-[13px] font-normal leading-snug tabular-nums"
            style={{ color: theme.textMuted }}
          >
            Playlist · {totalTrackCount}
            {isPartiallyLoaded ? '+' : ''} {totalTrackCount === 1 ? 'Track' : 'Tracks'}
            {playlist.tracks.length > 0
              ? ` · ${durationLabel}${isPartiallyLoaded ? '+ loaded' : ''}`
              : ''}
          </p>
        </div>

        {/* 3-Button Horizontal Action Row: Circular Shuffle | Large Pill Play | Circular Add (+) */}
        <div className="mt-5 mb-6 flex items-center justify-center gap-4 px-1">
          <button
            type="button"
            disabled={playlist.tracks.length === 0}
            onClick={handleShufflePlay}
            aria-label="Shuffle play"
            title="Shuffle play"
            className={`w-12 h-12 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              shuffle ? 'ring-1 ring-current/40' : ''
            }`}
            style={{ color: theme.textPrimary }}
          >
            <Shuffle className="w-[20px] h-[20px] stroke-[2]" />
          </button>

          <button
            type="button"
            disabled={playlist.tracks.length === 0}
            onClick={handlePlayOrPause}
            aria-label={isThisPlaylistActive && isPlaying ? 'Pause playlist' : 'Play playlist'}
            className="h-12 flex-1 max-w-[236px] sm:max-w-[258px] rounded-full flex items-center justify-center gap-2 font-display text-[15px] font-semibold shadow-[0_10px_28px_-8px_rgba(0,0,0,0.35)] active:scale-[0.97] transition-transform disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              backgroundColor: theme.playPillBg,
              color: theme.playPillFg,
            }}
          >
            {isThisPlaylistActive && isPlaying ? (
              <>
                <Pause className="w-[18px] h-[18px] fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-[18px] h-[18px] fill-current translate-x-[1px]" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!isEditable}
            aria-disabled={!isEditable}
            onClick={() => {
              if (!isEditable) return;
              triggerHaptic('selection');
              setAddSongsModalOpen(true);
            }}
            aria-label={
              isEditable
                ? 'Add songs to playlist'
                : 'Imported playlists are read-only'
            }
            title={
              isEditable
                ? 'Add songs to playlist'
                : 'Imported playlists are read-only'
            }
            className="w-12 h-12 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-35 disabled:cursor-not-allowed"
            style={{ color: theme.textPrimary }}
          >
            <Plus className="w-[21px] h-[21px] stroke-[2.1]" />
          </button>
        </div>

        {/* Imported Playlist Summary & Retry Unmatched Banner */}
        {isImportedPlaylist && importedUnmatchedCount > 0 && (
          <div className="mb-5 rounded-[20px] wc-glass-group px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold tabular-nums" style={{ color: theme.textPrimary }}>
                {importedMatchedCount} matched, {importedUnmatchedCount} not found
              </p>
              <p className="text-[11px] truncate mt-0.5" style={{ color: theme.textSecondary }}>
                {isRetryingThisPlaylist && activeImportJob
                  ? `Retrying unmatched (${activeImportJob.processedCount}/${activeImportJob.totalCount})...`
                  : 'Unmatched songs kept as placeholders — tap Retry to search again.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isRetryingThisPlaylist}
              onClick={() => {
                triggerHaptic('selection');
                startRetryUnmatchedJob({ uid: user?.uid, playlist });
              }}
              className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3 py-1.5 text-xs font-semibold shrink-0 disabled:opacity-50"
              style={{ color: theme.textPrimary }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRetryingThisPlaylist ? 'animate-spin' : ''}`} />
              {isRetryingThisPlaylist ? 'Retrying...' : 'Retry'}
            </button>
          </div>
        )}

        {/* Inline Playlist Search Bar (Screenshot 2) */}
        <AnimatePresence initial={false}>
          {searchOpen && (
            <motion.div
              key="playlist-inline-search"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: reduceMotion ? 0.08 : 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="mb-4"
            >
              <div
                className="flex items-center h-11 rounded-2xl px-3.5 backdrop-blur-xl transition-colors"
                style={{
                  backgroundColor: theme.searchBg,
                  border: `1px solid ${theme.searchBorder}`,
                }}
              >
                <Search
                  className="w-[18px] h-[18px] shrink-0 mr-2.5"
                  style={{ color: theme.textSecondary }}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search this list"
                  aria-label="Search this playlist"
                  className="flex-1 min-w-0 bg-transparent text-[15px] font-normal focus:outline-none placeholder:opacity-60"
                  style={{ color: theme.textPrimary }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search query"
                    className="p-1.5 -mr-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
                    style={{ color: theme.textSecondary }}
                  >
                    <X className="w-[17px] h-[17px]" />
                  </button>
                )}
              </div>
              {isPartiallyLoaded && (
                <p
                  className="text-[11.5px] mt-1.5 px-1"
                  style={{ color: theme.textMuted }}
                >
                  Searching {playlist.tracks.length} loaded tracks — load more below to include the rest of this playlist.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Track List States */}
        {isLoadingTracks && playlist.tracks.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <Loader2
              className="w-7 h-7 animate-spin mx-auto"
              style={{ color: theme.textSecondary }}
            />
            <p className="text-sm font-medium" style={{ color: theme.textSecondary }}>
              Loading playlist tracks...
            </p>
          </div>
        ) : loadError && playlist.tracks.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <AppIcon name="playlist" className="w-8 h-8 mx-auto opacity-55" />
            <p className="text-sm font-medium" style={{ color: theme.textSecondary }}>
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadRemotePlaylistTracks(playlist.id, true)}
              className="inline-flex items-center gap-1.5 rounded-full wc-floating-glass-btn wc-liquid-rim px-4 py-2 text-xs font-semibold"
              style={{ color: theme.textPrimary }}
            >
              Try again
            </button>
          </div>
        ) : playlist.tracks.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <AppIcon name="playlist" className="w-9 h-9 mx-auto opacity-45" />
            <p className="text-[15px] font-medium" style={{ color: theme.textSecondary }}>
              This playlist has no tracks yet
            </p>
            {isEditable && (
              <button
                type="button"
                onClick={() => setAddSongsModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full wc-floating-glass-btn wc-liquid-rim px-4 py-2 text-xs font-semibold"
                style={{ color: theme.textPrimary }}
              >
                <Plus className="w-4 h-4" />
                Add songs
              </button>
            )}
          </div>
        ) : displayedTracks.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <p className="text-[15px] font-medium" style={{ color: theme.textSecondary }}>
              No tracks match &ldquo;{searchQuery.trim()}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-semibold underline underline-offset-4 opacity-80 hover:opacity-100"
              style={{ color: theme.textPrimary }}
            >
              Clear search
            </button>
          </div>
        ) : (
          <div>
            {displayedTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const offlineRec = offlineMap.get(track.id);
              const isOfflineSaved = Boolean(
                track.provider === 'local' || track.isOfflineCached || offlineRec
              );
              const dlTask = downloadQueue.find(
                (t) =>
                  t.trackId === track.id &&
                  t.status !== 'completed' &&
                  t.status !== 'cancelled'
              );
              const dlPct = dlTask ? dlTask.progressPct : downloadProgress[track.id];
              const isDownloading =
                dlTask?.status === 'downloading' ||
                (typeof dlPct === 'number' && dlPct >= 0 && dlPct < 100);
              const isUnmatchedImport = track.importStatus === 'not_found';
              const thumbSrc = isUnmatchedImport
                ? ''
                : offlineRec?.artworkDataUrl || getBestArtworkUrl(track);
              const thumbFallbacks = isUnmatchedImport
                ? []
                : offlineRec?.artworkDataUrl
                ? undefined
                : getBestArtworkCandidates(track);

              const handleRowPlay = () => {
                triggerHaptic('selection');
                if (isUnmatchedImport) {
                  pushToast(
                    `"${track.title}" was not found on YouTube Music. Tap Retry to search again.`,
                    'info'
                  );
                  return;
                }
                if (isCurrent) {
                  togglePlayPause();
                } else {
                  const playableList = displayedTracks.filter((t) => t.importStatus !== 'not_found');
                  void playTrack(track, playableList);
                }
              };

              return (
                <div
                  key={`${track.id}_${idx}`}
                  className={`relative group flex items-center gap-3.5 py-2.5 -mx-2 px-2 rounded-2xl transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05] active:bg-black/[0.08] dark:active:bg-white/[0.09] ${
                    isUnmatchedImport ? 'opacity-65' : ''
                  }`}
                >
                  {/* Thumbnail + Playing Equalizer Overlay */}
                  <button
                    type="button"
                    onClick={handleRowPlay}
                    aria-label={
                      isCurrent && isPlaying
                        ? `Pause ${track.title}`
                        : `Play ${track.title}`
                    }
                    className="relative w-[52px] h-[52px] shrink-0 rounded-[10px] overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    <Artwork
                      src={thumbSrc}
                      fallbackUrls={thumbFallbacks}
                      alt={track.title}
                      className="w-[52px] h-[52px]"
                      rounded="rounded-[10px]"
                      iconSize={20}
                    />
                    {isCurrent && (
                      <div className="absolute inset-0 bg-black/48 flex items-center justify-center">
                        {isPlaying ? (
                          <PlayingEqualizerBars reduceMotion={reduceMotion} />
                        ) : (
                          <Play className="w-5 h-5 text-white fill-white translate-x-[1px]" />
                        )}
                      </div>
                    )}
                  </button>

                  {/* Title + Explicit Badge + Artist */}
                  <button
                    type="button"
                    onClick={handleRowPlay}
                    className="min-w-0 flex-1 overflow-hidden text-left focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {track.isExplicit && (
                        <span
                          className="inline-flex items-center justify-center w-[15px] h-[15px] rounded-[3px] text-[9.5px] font-bold leading-none shrink-0"
                          style={{
                            backgroundColor: isDark
                              ? 'rgba(255,255,255,0.68)'
                              : 'rgba(17,17,22,0.68)',
                            color: isDark ? '#121216' : '#FFFFFF',
                          }}
                          aria-label="Explicit"
                        >
                          E
                        </span>
                      )}
                      <AutoMarqueeText
                        as="span"
                        text={track.title}
                        resetKey={track.id}
                        reduceMotion={reduceMotion}
                        containerClassName="flex-1 min-w-0"
                        className={`text-[15px] leading-snug ${
                          isCurrent ? 'font-bold' : 'font-semibold'
                        }`}
                        style={{
                          color: isCurrent ? theme.activeTrackTitle : theme.textPrimary,
                        }}
                      />
                    </div>

                    <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                      {isOfflineSaved && (
                        <AppIcon
                          name="downloaded"
                          className="w-3.5 h-3.5 shrink-0 text-emerald-500 dark:text-emerald-400"
                        />
                      )}
                      <AutoMarqueeText
                        as="span"
                        text={track.artist}
                        resetKey={`${track.id}_art`}
                        reduceMotion={reduceMotion}
                        containerClassName="flex-1 min-w-0"
                        className="text-[13px]"
                        style={{ color: theme.textSecondary }}
                      />
                    </div>
                  </button>

                  {/* Right Side: Live download % (if active) + Duration + Vertical 3-Dot Button */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isUnmatchedImport ? (
                      <span
                        className="text-[11px] font-medium mr-1"
                        style={{ color: theme.textMuted }}
                      >
                        Not found
                      </span>
                    ) : isDownloading ? (
                      <span
                        className="text-[12px] font-mono tabular-nums mr-1"
                        style={{ color: theme.textSecondary }}
                      >
                        {Math.round(dlPct ?? 0)}%
                      </span>
                    ) : (
                      <span
                        className="text-[13px] font-normal tabular-nums mr-0.5"
                        style={{ color: theme.textMuted }}
                      >
                        {formatTime(track.duration)}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        const rect = e.currentTarget.getBoundingClientRect();
                        setSongMenuState({
                          track,
                          anchorY: rect.top + rect.height / 2,
                        });
                      }}
                      aria-label={`More options for ${track.title}`}
                      className="w-9 h-9 -mr-1.5 rounded-full flex items-center justify-center hover:bg-black/[0.07] dark:hover:bg-white/[0.1] active:scale-90 transition-all"
                      style={{ color: theme.textMuted }}
                    >
                      <MoreVertical className="w-[18px] h-[18px]" />
                    </button>
                  </div>

                  {/* Subtle horizontal divider starting cleanly after artwork */}
                  {idx < displayedTracks.length - 1 && (
                    <div
                      aria-hidden="true"
                      className="absolute bottom-0 left-[72px] right-2 h-px pointer-events-none"
                      style={{ backgroundColor: theme.dividerColor }}
                    />
                  )}
                </div>
              );
            })}

            {/* Existing Pagination Support for YouTube Music Playlists */}
            {isPartiallyLoaded && (
              <div className="flex justify-center pt-5">
                <button
                  type="button"
                  disabled={loadingMorePlaylistId === playlist.id}
                  onClick={() => void loadMoreRemotePlaylistTracks(playlist.id)}
                  className="rounded-full wc-floating-glass-btn wc-liquid-refract-pill wc-liquid-rim px-5 py-2.5 text-xs font-semibold active:scale-95 transition-transform disabled:opacity-50"
                  style={{ color: theme.textPrimary }}
                >
                  {loadingMorePlaylistId === playlist.id
                    ? 'Loading more tracks...'
                    : 'Load more tracks'}
                </button>
              </div>
            )}

            {playlist.incompleteReason && (
              <p
                className="text-xs text-center pt-4"
                style={{ color: theme.textMuted }}
              >
                {playlist.incompleteReason}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Screenshot 3: Floating Liquid Glass Sort Popover */}
      <PlaylistSortPopover
        isOpen={sortMenuOpen}
        onClose={() => setSortMenuOpen(false)}
        sortMode={sortMode}
        onSelect={setSortMode}
        hasDateAddedMetadata={hasDateAddedMetadata}
        reduceMotion={reduceMotion}
      />

      {/* Screenshot 4: Floating Liquid Glass Playlist 3-Dot Menu */}
      <PlaylistOptionsPopover
        isOpen={playlistMenuOpen}
        onClose={() => setPlaylistMenuOpen(false)}
        playlist={playlist}
        isEditable={isEditable}
        isPinned={isPinned}
        hasEligibleDownloads={hasEligibleDownloads}
        downloadedCount={downloadedPlaylistTracks.length}
        onPlayNext={() =>
          addTracksToQueue(
            displayedTracks.length > 0 ? displayedTracks : playlist.tracks,
            true,
            playlist.name
          )
        }
        onAddToQueue={() =>
          addTracksToQueue(
            displayedTracks.length > 0 ? displayedTracks : playlist.tracks,
            false,
            playlist.name
          )
        }
        onDownloadAll={() => void downloadPlaylistForOffline(playlist)}
        onShare={() => void handleSharePlaylist()}
        onTogglePin={handleTogglePin}
        onOpenRename={() => setRenameModalOpen(true)}
        onOpenReorder={() => setReorderMode(true)}
        onRequestDeletePlaylist={() => setDeletePlaylistConfirmOpen(true)}
        onRequestDeleteDownloads={() => setDeleteDownloadsConfirmOpen(true)}
        reduceMotion={reduceMotion}
      />

      {/* Screenshot 6: Contextual Floating Liquid Glass Song 3-Dot Menu */}
      <PlaylistSongMenu
        track={songMenuState?.track || null}
        anchorY={songMenuState?.anchorY ?? null}
        playlistId={playlist.id}
        playlistName={playlist.name}
        playlistTracks={playlist.tracks}
        isEditablePlaylist={isEditable}
        playlistReadOnlyReason={playlistReadOnlyReason}
        onClose={() => setSongMenuState(null)}
        onRemoveFromPlaylist={
          isEditable
            ? (trackId) => removeTrackFromPlaylist(playlist.id, trackId)
            : undefined
        }
        onOpenSongInfo={(track) => setSongInfoTrack(track)}
        reduceMotion={reduceMotion}
      />

      {/* Song Info Metadata Modal */}
      <SongInfoModal
        track={songInfoTrack}
        onClose={() => setSongInfoTrack(null)}
        reduceMotion={reduceMotion}
      />

      {/* Rename Playlist Modal */}
      <RenamePlaylistModal
        isOpen={renameModalOpen}
        initialName={playlist.name}
        initialDescription={playlist.description || ''}
        onClose={() => setRenameModalOpen(false)}
        onSave={async (nextName, nextDesc) => {
          await renamePlaylist(playlist.id, nextName, nextDesc);
        }}
        reduceMotion={reduceMotion}
      />

      {/* Delete Playlist Confirmation Modal */}
      <ConfirmActionModal
        isOpen={deletePlaylistConfirmOpen}
        title="Delete playlist?"
        message={`"${playlist.name}" will be permanently removed from your WaveChord playlists. Downloaded audio files on your device will not be affected.`}
        confirmLabel="Delete playlist"
        danger
        onClose={() => setDeletePlaylistConfirmOpen(false)}
        onConfirm={async () => {
          await deletePlaylist(playlist.id);
          onBack();
        }}
        reduceMotion={reduceMotion}
      />

      {/* Delete Playlist Downloads Confirmation Modal */}
      <ConfirmActionModal
        isOpen={deleteDownloadsConfirmOpen}
        title="Delete offline downloads?"
        message={`Remove ${downloadedPlaylistTracks.length} downloaded ${
          downloadedPlaylistTracks.length === 1 ? 'track' : 'tracks'
        } from this playlist off your device storage? The playlist itself will stay intact.`}
        confirmLabel="Delete downloads"
        danger
        onClose={() => setDeleteDownloadsConfirmOpen(false)}
        onConfirm={handleDeletePlaylistDownloads}
        reduceMotion={reduceMotion}
      />

      {/* Add Songs to Editable Local Playlist Modal */}
      <AddSongsToPlaylistModal
        isOpen={addSongsModalOpen}
        playlist={playlist}
        suggestedTracks={suggestedLibraryTracks}
        onClose={() => setAddSongsModalOpen(false)}
        onAddTrack={async (track) => {
          await addTrackToPlaylist(playlist.id, track);
        }}
        reduceMotion={reduceMotion}
      />
    </div>
  );
};
