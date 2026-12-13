import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Download,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  Pin,
  Plus,
  RefreshCw,
  ThumbsUp,
  Upload,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { AutoMarqueeText } from '../components/AutoMarqueeText';
import { TrackRow } from '../components/TrackRow';
import { AppIcon } from '../components/AppIcon';
import { SpotifyBrandIcon } from '../components/BrandIcons';
import { PlaylistDetailView } from '../components/playlist/PlaylistDetailView';
import { PlaylistInteractiveCard } from '../components/playlist/PlaylistInteractiveCard';
import { LibraryDownloadsView } from '../components/library/LibraryDownloadsView';
import { LibraryLocalMusicView } from '../components/library/LibraryLocalMusicView';
import { LibrarySpotifyView } from '../components/library/LibrarySpotifyView';
import { ImportTracksModal } from '../components/library/ImportTracksModal';
import {
  cancelImportJob,
  getImportJobSnapshot,
  subscribeImportJobs,
  type ImportJobState,
} from '../lib/importJobManager';
import { buildLibraryArtistsList } from '../lib/libraryHelpers';
import { filterCompletedOfflineRecords } from '../lib/localAudioMetadata';
import { formatStorageSize, mediaCache, type CachedSongMetadata } from '../lib/mediaCache';
import { loadPinnedPlaylistIds, subscribePinnedPlaylists } from '../lib/playlistPins';
import { ReplayDetailView } from './ReplayDetailView';
import { ReplayCardLogo } from '../components/replay/ReplayBrandMark';
import type { Track } from '../types/music';

type LibraryTab =
  | 'overview'
  | 'playlists'
  | 'liked'
  | 'recent'
  | 'local'
  | 'offline'
  | 'cached'
  | 'albums'
  | 'artists'
  | 'replay'
  | 'spotify';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CollageArtwork: React.FC<{ tracks: Track[]; fallbackSrc?: string; alt: string }> = ({
  tracks,
  fallbackSrc,
  alt,
}) => {
  const uniqueArt = Array.from(
    new Set(tracks.map((t) => t.artwork).filter((src): src is string => Boolean(src)))
  ).slice(0, 4);

  if (uniqueArt.length >= 4) {
    return (
      <div className="grid grid-cols-2 grid-rows-2 w-full h-full overflow-hidden rounded-2xl bg-zinc-200 dark:bg-zinc-900">
        {uniqueArt.map((src, idx) => (
          <img
            key={`${src}_${idx}`}
            src={src}
            alt=""
            aria-hidden="true"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ))}
      </div>
    );
  }

  return (
    <Artwork
      src={uniqueArt[0] || fallbackSrc}
      alt={alt}
      className="w-full h-full"
      rounded="rounded-2xl"
    />
  );
};

export const LibraryView: React.FC<{ initialTab?: LibraryTab }> = ({ initialTab = 'overview' }) => {
  const {
    user,
    activeSection,
    setActiveSection,
    setAccountMenuOpen,
    likedTracks,
    savedAlbums,
    favoriteArtists,
    playlists,
    loadingRemotePlaylistId,
    remotePlaylistErrors,
    loadRemotePlaylistTracks,
    selectedPlaylistId,
    setSelectedPlaylistId,
    createPlaylist,
    history,
    combinedHistory,
    listeningStats,
    clearHistory,
    ytMusicStatus,
    ytMusicLibrary,
    ytMusicSyncing,
    spotifyStatus,
    spotifyPlaylists,
    spotifyLibrary,
    loadingMoreLiked,
    loadingMoreHistory,
    loadMoreYtmLikedTracks,
    loadMoreYtmHistoryTracks,
    localFiles,
    nativeLocalTracks,
    offlineFiles,
    storageStats,
    playTrack,
    navigateToAlbum,
    navigateToArtist,
    exportPlaylistsJson,
    importPlaylistsJson,
    preferences,
    pushToast,
  } = useWaveChord();

  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [overviewCreateOpen, setOverviewCreateOpen] = useState(false);
  const [creatingSubmitting, setCreatingSubmitting] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [visibleArtistCount, setVisibleArtistCount] = useState(24);
  const [cachedSongs, setCachedSongs] = useState<CachedSongMetadata[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() =>
    loadPinnedPlaylistIds(user?.uid || 'default')
  );

  const showCachedSongsFolder = Boolean(preferences.showCachedSongsFolder);

  useEffect(() => {
    if (!showCachedSongsFolder) {
      if (tab === 'cached') setTab('overview');
      return;
    }
    let cancelled = false;
    const loadCached = async () => {
      try {
        const items = await mediaCache.getCachedSongsForLibrary();
        if (!cancelled) setCachedSongs(items);
      } catch {
        if (!cancelled) setCachedSongs([]);
      }
    };
    void loadCached();
    const unsub = mediaCache.subscribe(() => {
      void loadCached();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [showCachedSongsFolder, tab]);

  const cachedSongsTotalBytes = useMemo(
    () => cachedSongs.reduce((sum, item) => sum + Math.max(0, item.sizeBytes || 0), 0),
    [cachedSongs]
  );

  const playlistJsonInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (selectedPlaylistId) {
      setTab('playlists');
    }
  }, [selectedPlaylistId]);

  useEffect(() => {
    setVisibleArtistCount(24);
  }, [tab, user?.uid, ytMusicStatus?.activeProfile?.id]);

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 10;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(readScroll);
    };
    readScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const accountKey = user?.uid || 'default';
  const [importTracksModalOpen, setImportTracksModalOpen] = useState(false);
  const [importJob, setImportJob] = useState<ImportJobState | null>(() =>
    getImportJobSnapshot(user?.uid)
  );

  useEffect(() => {
    setImportJob(getImportJobSnapshot(user?.uid));
    return subscribeImportJobs(() => {
      setImportJob(getImportJobSnapshot(user?.uid));
    });
  }, [user?.uid]);

  useEffect(() => {
    setPinnedIds(loadPinnedPlaylistIds(accountKey));
    return subscribePinnedPlaylists(() => {
      setPinnedIds(loadPinnedPlaylistIds(accountKey));
    });
  }, [accountKey]);

  const sortedPlaylists = useMemo(() => {
    if (pinnedIds.length === 0) return playlists;
    const pinRank = new Map<string, number>();
    pinnedIds.forEach((id, idx) => pinRank.set(id, idx));
    return [...playlists].sort((a, b) => {
      const ra = pinRank.has(a.id) ? pinRank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = pinRank.has(b.id) ? pinRank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }, [playlists, pinnedIds]);

  const regularPlaylists = useMemo(
    () => sortedPlaylists.filter((pl) => pl.source !== 'imported'),
    [sortedPlaylists]
  );

  const importedPlaylists = useMemo(
    () => sortedPlaylists.filter((pl) => pl.source === 'imported'),
    [sortedPlaylists]
  );

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  useEffect(() => {
    if (
      activePlaylist &&
      activePlaylist.source === 'youtube_music' &&
      !activePlaylist.tracksLoaded &&
      loadingRemotePlaylistId !== activePlaylist.id &&
      !remotePlaylistErrors[activePlaylist.id]
    ) {
      void loadRemotePlaylistTracks(activePlaylist.id);
    }
  }, [activePlaylist, loadingRemotePlaylistId, remotePlaylistErrors, loadRemotePlaylistTracks]);

  // Real statistics computed strictly from actual elapsed active playback telemetry
  const listeningMetrics = useMemo(() => {
    const formatDurationShort = (sec: number): string => {
      if (!sec || sec < 60) return `${Math.max(0, Math.round(sec / 60))}m`;
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      return h > 0 ? `${h}h ${m}m` : `${m}m`;
    };

    const totalMinutes = Math.floor((listeningStats?.totalActiveSeconds || 0) / 60);
    const playCount = listeningStats?.countedPlays || 0;

    const trackStatList = Object.values(listeningStats?.trackStats || {}).sort(
      (a, b) => b.activeSeconds - a.activeSeconds || b.plays - a.plays
    );
    const topStat = trackStatList[0];
    const topSong = topStat ? { track: topStat.track, count: Math.max(1, topStat.plays) } : null;

    // Top artist calculation
    const artistMap = new Map<string, { name: string; seconds: number; plays: number }>();
    for (const ts of trackStatList) {
      if (!ts.track?.artist) continue;
      const artName = ts.track.artist.split(/[,&]/)[0].trim();
      const cur = artistMap.get(artName.toLowerCase()) || { name: artName, seconds: 0, plays: 0 };
      cur.seconds += ts.activeSeconds;
      cur.plays += ts.plays;
      artistMap.set(artName.toLowerCase(), cur);
    }
    const topArtistRaw = Array.from(artistMap.values()).sort(
      (a, b) => b.seconds - a.seconds || b.plays - a.plays
    )[0];

    // Top album calculation
    const albumMap = new Map<string, { title: string; artist: string; seconds: number; plays: number }>();
    for (const ts of trackStatList) {
      if (!ts.track?.album) continue;
      const albTitle = ts.track.album.trim();
      const cur = albumMap.get(albTitle.toLowerCase()) || {
        title: albTitle,
        artist: ts.track.artist,
        seconds: 0,
        plays: 0,
      };
      cur.seconds += ts.activeSeconds;
      cur.plays += ts.plays;
      albumMap.set(albTitle.toLowerCase(), cur);
    }
    const topAlbumRaw = Array.from(albumMap.values()).sort(
      (a, b) => b.seconds - a.seconds || b.plays - a.plays
    )[0];

    const createdMs = user?.metadata?.creationTime ? Date.parse(user.metadata.creationTime) : Date.now();
    const dt = Number.isFinite(createdMs) ? new Date(createdMs) : new Date();
    const memberSince = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(-2)}`;
    const memberLabel = (user?.displayName || 'WAVECHORD LISTENER').toUpperCase();

    return {
      totalMinutes,
      playCount,
      topSong,
      topArtist: topArtistRaw
        ? {
            name: topArtistRaw.name,
            durationStr: formatDurationShort(topArtistRaw.seconds),
            plays: topArtistRaw.plays,
          }
        : null,
      topAlbum: topAlbumRaw
        ? {
            title: topAlbumRaw.title,
            artist: topAlbumRaw.artist,
            durationStr: formatDurationShort(topAlbumRaw.seconds),
          }
        : null,
      memberSince,
      memberLabel,
    };
  }, [listeningStats, user]);

  // Uncapped artist list derived from followed artists, liked songs, listening history, and local audio
  const libraryArtists = useMemo(
    () =>
      buildLibraryArtistsList(
        favoriteArtists,
        likedTracks,
        combinedHistory,
        localFiles.map((f) => f.track)
      ),
    [favoriteArtists, likedTracks, combinedHistory, localFiles]
  );

  const combinedHistoryTracks = useMemo(
    () => combinedHistory.map((entry) => entry.track),
    [combinedHistory]
  );

  const remoteHistoryCount = useMemo(
    () => combinedHistory.filter((entry) => entry.source === 'youtube_music').length,
    [combinedHistory]
  );

  const activeLikedPagination = ytMusicStatus?.connected
    ? ytMusicLibrary?.likedPagination
    : undefined;
  const activeHistoryPagination = ytMusicStatus?.connected
    ? ytMusicLibrary?.historyPagination
    : undefined;

  useEffect(() => {
    if (!overviewCreateOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creatingSubmitting) {
        setOverviewCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overviewCreateOpen, creatingSubmitting]);

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim() || creatingSubmitting) return;
    setCreatingSubmitting(true);
    try {
      const pl = await createPlaylist(newPlName, newPlDesc);
      setNewPlName('');
      setNewPlDesc('');
      setCreating(false);
      setOverviewCreateOpen(false);
      setSelectedPlaylistId(pl.id);
      setTab('playlists');
    } finally {
      setCreatingSubmitting(false);
    }
  };

  const completedOfflineFiles = useMemo(
    () => filterCompletedOfflineRecords(offlineFiles),
    [offlineFiles]
  );

  const combinedLocalTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const f of localFiles) {
      if (!f.blob || f.blob.size <= 0 || !f.track) continue;
      seen.add(f.id);
      if (f.track.playbackRef) seen.add(f.track.playbackRef);
      out.push({ ...f.track, artwork: f.artworkDataUrl || f.track.artwork });
    }
    for (const nt of nativeLocalTracks) {
      if (seen.has(nt.id) || (nt.playbackRef && seen.has(nt.playbackRef))) continue;
      out.push(nt);
    }
    return out;
  }, [localFiles, nativeLocalTracks]);

  const spotifyCollectionCount = useMemo(() => {
    if (!spotifyStatus?.connected) return 0;
    return (spotifyLibrary?.playlists || spotifyPlaylists || []).length;
  }, [spotifyStatus?.connected, spotifyLibrary?.playlists, spotifyPlaylists]);

  const detailTabs: { id: Exclude<LibraryTab, 'overview' | 'replay' | 'spotify'>; label: string; count: number }[] = [
    { id: 'playlists', label: 'Playlists', count: playlists.length },
    { id: 'liked', label: 'Liked Songs', count: likedTracks.length },
    { id: 'recent', label: 'History', count: combinedHistory.length },
    { id: 'local', label: 'Local Music', count: combinedLocalTracks.length },
    { id: 'offline', label: 'Downloads', count: completedOfflineFiles.length },
    ...(showCachedSongsFolder
      ? [{ id: 'cached' as const, label: 'Cached Songs', count: cachedSongs.length }]
      : []),
    { id: 'albums', label: 'Albums', count: savedAlbums.length },
    { id: 'artists', label: 'Artists', count: libraryArtists.length },
  ];

  const handleBackFromDedicatedSection = () => {
    setSelectedPlaylistId(null);
    setTab('overview');
    if (
      activeSection === 'local' ||
      activeSection === 'downloads' ||
      activeSection === 'spotify'
    ) {
      setActiveSection('library');
    }
  };

  if (tab === 'playlists' && activePlaylist) {
    return (
      <PlaylistDetailView
        playlist={activePlaylist}
        onBack={() => setSelectedPlaylistId(null)}
      />
    );
  }

  if (tab === 'replay') {
    return <ReplayDetailView onBack={() => setTab('overview')} />;
  }

  if (tab === 'offline') {
    return <LibraryDownloadsView onBack={handleBackFromDedicatedSection} />;
  }

  if (tab === 'local') {
    return <LibraryLocalMusicView onBack={handleBackFromDedicatedSection} />;
  }

  if (tab === 'spotify') {
    return <LibrarySpotifyView onBack={handleBackFromDedicatedSection} />;
  }

  return (
    <div className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
      {/* Progressive transparent top blur surface */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
      />

      {/* Floating History and Profile Capsule (fixed top-right) */}
      <div
        className="fixed z-40 right-4 sm:right-7 lg:right-10 flex items-center gap-1 rounded-full wc-floating-glass-btn px-1.5 py-1"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <button
          type="button"
          onClick={() => setTab('recent')}
          aria-label="Recently played history"
          className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-900 dark:text-white hover:bg-black/[0.07] dark:hover:bg-white/15 transition-colors"
        >
          <AppIcon name="history" className="w-[18px] h-[18px]" />
        </button>
        <span className="w-px h-5 bg-black/15 dark:bg-white/20" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setAccountMenuOpen(true)}
          aria-label="Account menu"
          className="w-9 h-9 rounded-full bg-zinc-200 dark:bg-zinc-800 border border-black/10 dark:border-white/20 flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden"
        >
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Profile'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <AppIcon name="account" className="w-4 h-4 text-zinc-900 dark:text-white/90" />
          )}
        </button>
      </div>

      {/* Hidden JSON playlist import input */}
      <input
        ref={playlistJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const count = await importPlaylistsJson(file);
            pushToast(`Imported ${count} playlist${count === 1 ? '' : 's'} from JSON.`, 'success');
          } catch (err) {
            pushToast(
              err instanceof Error ? err.message : 'Unable to import playlists JSON.',
              'error'
            );
          }
        }}
      />

      <div className="w-full max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 space-y-10 pb-16">
        {/* Scrollable Bold Library Heading */}
        <header
          className="pr-28 flex items-center justify-between gap-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 18px)' }}
        >
          {tab !== 'overview' ? (
            <button
              type="button"
              onClick={() => {
                setSelectedPlaylistId(null);
                setTab('overview');
              }}
              className="inline-flex items-center gap-1.5 rounded-full wc-glass-control px-4 py-2 text-xs font-semibold text-zinc-950 dark:text-white transition-all active:scale-[0.98]"
            >
              <AppIcon name="back" className="w-4 h-4" />
              Library
            </button>
          ) : (
            <h1 className="font-display text-[36px] sm:text-[38px] font-extrabold tracking-[-0.025em] leading-[1.08] text-zinc-950 dark:text-white">
              Library
            </h1>
          )}
        </header>

        {/* OVERVIEW DASHBOARD (BitChord 17-point reference match) */}
        {tab === 'overview' && (
          <div className="space-y-10">
            {/* 1. Your Listening Experience Cards (4 horizontally scrollable cards ~78% width, aspect 1.6:1) */}
            <section aria-label="Listening experience statistics" className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
              {/* Card 1: Minutes Listened */}
              <button
                type="button"
                onClick={() => setTab('replay')}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #10192D 0%, #173852 55%, #0B121A 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <ReplayCardLogo />
                </div>

                <div className="my-auto">
                  <p className="font-display text-[38px] sm:text-[42px] font-extrabold leading-none tabular-nums tracking-tight">
                    {listeningMetrics.totalMinutes.toLocaleString()}
                  </p>
                  <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                    MINUTES LISTENED
                  </p>
                </div>

                <div className="flex items-end justify-between gap-3 w-full pt-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                      {listeningMetrics.memberLabel}
                    </p>
                    <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                      {listeningMetrics.playCount.toLocaleString()} plays · All time
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                    <p className="text-xs font-semibold tabular-nums mt-0.5">{listeningMetrics.memberSince}</p>
                  </div>
                </div>
              </button>

              {/* Card 2: Top Song */}
              <button
                type="button"
                onClick={() => setTab('replay')}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #1B152C 0%, #2E1E46 55%, #12121A 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <ReplayCardLogo />
                </div>

                <div className="my-auto min-w-0 w-full">
                  <AutoMarqueeText
                    as="p"
                    text={listeningMetrics.topSong ? listeningMetrics.topSong.track.title : 'No plays yet'}
                    resetKey={listeningMetrics.topSong?.track.id}
                    className="font-display text-xl sm:text-2xl font-bold leading-tight text-white"
                  />
                  <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                    TOP SONG
                  </p>
                </div>

                <div className="flex items-end justify-between gap-3 w-full pt-2">
                  <div className="min-w-0 flex-1">
                    <AutoMarqueeText
                      as="p"
                      text={listeningMetrics.topSong ? listeningMetrics.topSong.track.artist : listeningMetrics.memberLabel}
                      resetKey={listeningMetrics.topSong ? `${listeningMetrics.topSong.track.id}_art` : 'member'}
                      className="font-mono text-[11px] font-bold tracking-[0.1em] text-white"
                    />
                    <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                      {listeningMetrics.topSong ? `${listeningMetrics.topSong.count} plays` : 'Play music to track stats'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                    <p className="text-xs font-semibold tabular-nums mt-0.5">{listeningMetrics.memberSince}</p>
                  </div>
                </div>
              </button>

              {/* Card 3: Top Artist */}
              <button
                type="button"
                onClick={() => setTab('replay')}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #11222E 0%, #1A444E 55%, #0B151C 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <ReplayCardLogo />
                </div>

                <div className="my-auto min-w-0 w-full">
                  <AutoMarqueeText
                    as="p"
                    text={listeningMetrics.topArtist ? listeningMetrics.topArtist.name : 'Discover artists'}
                    className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-white"
                  />
                  <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                    TOP ARTIST
                  </p>
                </div>

                <div className="flex items-end justify-between gap-3 w-full pt-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                      {listeningMetrics.memberLabel}
                    </p>
                    <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                      {listeningMetrics.topArtist
                        ? `${listeningMetrics.topArtist.durationStr} · ${listeningMetrics.topArtist.plays} plays`
                        : '0m · 0 plays'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                    <p className="text-xs font-semibold tabular-nums mt-0.5">{listeningMetrics.memberSince}</p>
                  </div>
                </div>
              </button>

              {/* Card 4: Top Album */}
              <button
                type="button"
                onClick={() => setTab('replay')}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #18132B 0%, #352148 55%, #100C16 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <ReplayCardLogo />
                </div>

                <div className="my-auto min-w-0 w-full">
                  <AutoMarqueeText
                    as="p"
                    text={listeningMetrics.topAlbum ? listeningMetrics.topAlbum.title : 'Explore albums'}
                    className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-white"
                  />
                  <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                    TOP ALBUM
                  </p>
                </div>

                <div className="flex items-end justify-between gap-3 w-full pt-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                      {listeningMetrics.memberLabel}
                    </p>
                    <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                      {listeningMetrics.topAlbum
                        ? `${listeningMetrics.topAlbum.artist} · ${listeningMetrics.topAlbum.durationStr}`
                        : 'No album history yet'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                    <p className="text-xs font-semibold tabular-nums mt-0.5">{listeningMetrics.memberSince}</p>
                  </div>
                </div>
              </button>
            </section>

            {/* 3, 4, 5. Downloads, Local Music, Spotify Navigation Rows */}
            <section aria-label="Library sources" className="rounded-[22px] wc-glass-group overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              <button
                type="button"
                onClick={() => setTab('offline')}
                className="w-full min-h-[56px] flex items-center justify-between py-3.5 px-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <AppIcon name="download" className="w-5 h-5" />
                  <span className="font-display text-[17px] font-medium">Downloads</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {completedOfflineFiles.length > 0 && (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {completedOfflineFiles.length}
                    </span>
                  )}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('local')}
                className="w-full min-h-[56px] flex items-center justify-between py-3.5 px-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <Folder className="w-5 h-5 fill-current" />
                  <span className="font-display text-[17px] font-medium">Local Music</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {combinedLocalTracks.length > 0 && (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {combinedLocalTracks.length}
                    </span>
                  )}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>

              {showCachedSongsFolder && (
                <button
                  type="button"
                  onClick={() => setTab('cached')}
                  className="w-full min-h-[56px] flex items-center justify-between py-3.5 px-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors group"
                >
                  <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                    <RefreshCw className="w-5 h-5" />
                    <span className="font-display text-[17px] font-medium">Cached Songs</span>
                  </span>
                  <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                    {cachedSongs.length > 0 && (
                      <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                        {cachedSongs.length}
                      </span>
                    )}
                    <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setTab('spotify')}
                className="w-full min-h-[56px] flex items-center justify-between py-3.5 px-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <SpotifyBrandIcon className="w-5 h-5 text-[#1ed760]" />
                  <span className="font-display text-[17px] font-medium">Spotify</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {spotifyCollectionCount > 0 && (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {spotifyCollectionCount}
                    </span>
                  )}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setImportTracksModalOpen(true)}
                className="w-full min-h-[56px] flex items-center justify-between py-3.5 px-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <FileSpreadsheet className="w-5 h-5" />
                  <span className="font-display text-[17px] font-medium">Import from CSV / list</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {importJob && (importJob.status === 'running' || importJob.status === 'paused_resumable') ? (
                    <span className="text-xs tabular-nums font-medium text-zinc-700 dark:text-zinc-200">
                      {importJob.processedCount}/{importJob.totalCount}
                    </span>
                  ) : importedPlaylists.length > 0 ? (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                      {importedPlaylists.length}
                    </span>
                  ) : null}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>
            </section>

            {/* Active / Resumable Background Import Progress Banner */}
            {importJob && (importJob.status === 'running' || importJob.status === 'paused_resumable') && (
              <section
                aria-label="Import progress"
                className="rounded-[22px] wc-glass-group p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      {importJob.status === 'paused_resumable'
                        ? `Import paused · ${importJob.playlistName}`
                        : `Importing ${importJob.playlistName}`}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums mt-0.5 truncate">
                      {importJob.processedCount} / {importJob.totalCount} · {importJob.matchedCount} matched, {importJob.unmatchedCount} not found
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setImportTracksModalOpen(true)}
                      className="rounded-xl wc-glass-control px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-white"
                    >
                      {importJob.status === 'paused_resumable' ? 'Resume' : 'View'}
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelImportJob(user?.uid)}
                      className="rounded-xl wc-glass-control px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-zinc-900 dark:bg-white transition-all duration-300"
                    style={{
                      width: `${
                        importJob.totalCount > 0
                          ? Math.min(100, Math.round((importJob.processedCount / importJob.totalCount) * 100))
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </section>
            )}

            {/* 6. On Device Section (Horizontal Carousel) */}
            <section aria-label="On Device collections" className="space-y-3.5">
              <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                On Device
              </h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
                {/* Liked Songs Lavender Tile with White Thumbs-Up */}
                <button
                  type="button"
                  onClick={() => setTab('liked')}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div
                    className="aspect-square w-full rounded-[14px] flex items-center justify-center shadow-md group-hover:scale-[1.02] transition-transform"
                    style={{
                      backgroundImage: 'linear-gradient(150deg, #9C6BF6 0%, #BF6BE6 58%, #E45CAF 100%)',
                    }}
                  >
                    <ThumbsUp className="w-16 h-16 text-white fill-white" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      Liked songs
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                      Downloaded playlist · {likedTracks.length}
                    </p>
                  </div>
                </button>

                {/* Local Music Card */}
                <button
                  type="button"
                  onClick={() => setTab('local')}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    {combinedLocalTracks.length > 0 ? (
                      <CollageArtwork
                        tracks={combinedLocalTracks}
                        alt="Local Music"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                        <FolderOpen className="w-8 h-8" />
                        <span className="text-[11px] font-medium">Import Audio</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      Local Music
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                      {combinedLocalTracks.length} {combinedLocalTracks.length === 1 ? 'track' : 'tracks'}
                    </p>
                  </div>
                </button>

                {/* Offline Downloads Card */}
                <button
                  type="button"
                  onClick={() => setTab('offline')}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    {completedOfflineFiles.length > 0 ? (
                      <CollageArtwork
                        tracks={completedOfflineFiles.map((f) => f.track)}
                        alt="Offline Downloads"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                        <AppIcon name="storage" className="w-8 h-8" />
                        <span className="text-[11px] font-medium">Offline Cache</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      Downloads
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                      {completedOfflineFiles.length} tracks · {formatBytes(storageStats.totalBytes)}
                    </p>
                  </div>
                </button>

                {/* Cached Songs Folder Card (visible only when Show cached songs folder is ON) */}
                {showCachedSongsFolder && (
                  <button
                    type="button"
                    onClick={() => setTab('cached')}
                    className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                  >
                    <div className="aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                      {cachedSongs.length > 0 ? (
                        <CollageArtwork
                          tracks={cachedSongs.map((item) => item.track)}
                          alt="Cached Songs"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                          <RefreshCw className="w-8 h-8" />
                          <span className="text-[11px] font-medium">Song Cache</span>
                        </div>
                      )}
                    </div>
                    <div>
                      <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                        Cached Songs
                      </p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                        {cachedSongs.length} {cachedSongs.length === 1 ? 'song' : 'songs'} · {formatStorageSize(cachedSongsTotalBytes)}
                      </p>
                    </div>
                  </button>
                )}
              </div>
            </section>

            {/* 7. Playlists Section */}
            <section aria-label="Playlists carousel" className="space-y-3.5">
              <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Playlists
              </h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x overscroll-x-contain -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
                {regularPlaylists.map((pl) => {
                  const displayCount =
                    pl.tracks.length > 0 ? pl.tracks.length : (pl.trackCount ?? 0);
                  const ownerLabel = pl.ownerName || user?.displayName || 'Personal';
                  const isPinned = pinnedIds.includes(pl.id);
                  return (
                    <PlaylistInteractiveCard
                      key={pl.id}
                      playlist={pl}
                      onOpen={() => {
                        setSelectedPlaylistId(pl.id);
                        setTab('playlists');
                      }}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="relative aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface group-hover:scale-[1.02] transition-transform">
                        <CollageArtwork
                          tracks={pl.tracks}
                          fallbackSrc={pl.artwork}
                          alt={pl.name}
                        />
                      </div>
                      <div className="min-w-0 w-full">
                        <div className="flex items-center gap-1 min-w-0">
                          {isPinned && (
                            <Pin
                              aria-label="Pinned playlist"
                              className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400 rotate-45"
                            />
                          )}
                          <AutoMarqueeText
                            as="p"
                            text={pl.name}
                            resetKey={pl.id}
                            containerClassName="flex-1 min-w-0"
                            className="font-display text-sm font-bold text-zinc-950 dark:text-white"
                          />
                        </div>
                        <AutoMarqueeText
                          as="p"
                          text={`${ownerLabel} · ${displayCount} ${displayCount === 1 ? 'track' : 'tracks'}`}
                          resetKey={`${pl.id}_sub`}
                          containerClassName="mt-0.5"
                          className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums"
                        />
                      </div>
                    </PlaylistInteractiveCard>
                  );
                })}

                {/* Liked Music Playlist Tile */}
                <button
                  type="button"
                  onClick={() => setTab('liked')}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div
                    className="aspect-square w-full rounded-[16px] flex items-center justify-center shadow-md group-hover:scale-[1.02] transition-transform"
                    style={{
                      backgroundImage: 'linear-gradient(150deg, #9C6BF6 0%, #BF6BE6 58%, #E45CAF 100%)',
                    }}
                  >
                    <ThumbsUp className="w-16 h-16 text-white fill-white" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      Liked Music
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                      Auto playlist · {likedTracks.length}
                    </p>
                  </div>
                </button>

                {/* New Playlist Card */}
                <button
                  type="button"
                  onClick={() => setOverviewCreateOpen(true)}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-[16px] bg-[#EAE9EE] dark:bg-[#1E1E22] ring-1 ring-black/[0.06] dark:ring-white/[0.08] flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    <Plus className="w-9 h-9 text-zinc-900 dark:text-white" strokeWidth={2.2} />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      New playlist
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                      Saved to Library
                    </p>
                  </div>
                </button>

                {/* Import from CSV / list Card */}
                <button
                  type="button"
                  onClick={() => setImportTracksModalOpen(true)}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-[16px] bg-[#EAE9EE] dark:bg-[#1E1E22] ring-1 ring-black/[0.06] dark:ring-white/[0.08] flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    <FileSpreadsheet className="w-9 h-9 text-zinc-900 dark:text-white" strokeWidth={2} />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      Import from CSV / list
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                      CSV file or text list
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* 7b. Separate Imported Playlists Section */}
            {importedPlaylists.length > 0 && (
              <section aria-label="Imported playlists carousel" className="space-y-3.5">
                <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                  Imported
                </h2>
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x overscroll-x-contain -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
                  {importedPlaylists.map((pl) => {
                    const matchedCount = pl.tracks.filter((t) => t.importStatus !== 'not_found').length;
                    const unmatchedCount = pl.tracks.length - matchedCount;
                    const isPinned = pinnedIds.includes(pl.id);
                    const subLabel =
                      unmatchedCount > 0
                        ? `${matchedCount} matched · ${unmatchedCount} not found`
                        : `${pl.tracks.length} ${pl.tracks.length === 1 ? 'track' : 'tracks'}`;
                    return (
                      <PlaylistInteractiveCard
                        key={pl.id}
                        playlist={pl}
                        onOpen={() => {
                          setSelectedPlaylistId(pl.id);
                          setTab('playlists');
                        }}
                        className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                      >
                        <div className="relative aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface group-hover:scale-[1.02] transition-transform">
                          <CollageArtwork
                            tracks={pl.tracks}
                            fallbackSrc={pl.artwork}
                            alt={pl.name}
                          />
                        </div>
                        <div className="min-w-0 w-full">
                          <div className="flex items-center gap-1 min-w-0">
                            {isPinned && (
                              <Pin
                                aria-label="Pinned playlist"
                                className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400 rotate-45"
                              />
                            )}
                            <AutoMarqueeText
                              as="p"
                              text={pl.name}
                              resetKey={pl.id}
                              containerClassName="flex-1 min-w-0"
                              className="font-display text-sm font-bold text-zinc-950 dark:text-white"
                            />
                          </div>
                          <AutoMarqueeText
                            as="p"
                            text={subLabel}
                            resetKey={`${pl.id}_imp_sub`}
                            containerClassName="mt-0.5"
                            className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums"
                          />
                        </div>
                      </PlaylistInteractiveCard>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 8. Artists Section */}
            {libraryArtists.length > 0 && (
              <section aria-label="Artists carousel" className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                    Artists
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('artists')}
                    className="text-xs font-semibold text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                  >
                    See all
                  </button>
                </div>
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
                  {libraryArtists.slice(0, 12).map((artist) => (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface group-hover:scale-[1.02] transition-transform">
                        <Artwork
                          src={artist.artwork}
                          alt={artist.name}
                          className="w-full h-full"
                          rounded="rounded-[14px]"
                        />
                      </div>
                      <div className="min-w-0 w-full">
                        <AutoMarqueeText
                          as="p"
                          text={artist.name}
                          resetKey={artist.id}
                          className="font-display text-sm font-bold text-zinc-950 dark:text-white"
                        />
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums mt-0.5 truncate">
                          {artist.trackCount > 0
                            ? `${artist.trackCount} ${artist.trackCount === 1 ? 'song' : 'songs'}`
                            : 'Following'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 9. Subscriptions Section */}
            {favoriteArtists.length > 0 && (
              <section aria-label="Subscriptions carousel" className="space-y-3.5">
                <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                  Subscriptions
                </h2>
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
                  {favoriteArtists.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => navigateToArtist({ name: sub.name, artwork: sub.artwork })}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="aspect-square w-full rounded-[16px] overflow-hidden wc-card-surface group-hover:scale-[1.02] transition-transform">
                        <Artwork
                          src={sub.artwork}
                          alt={sub.name}
                          className="w-full h-full"
                          rounded="rounded-[14px]"
                        />
                      </div>
                      <div className="min-w-0 w-full">
                        <AutoMarqueeText
                          as="p"
                          text={sub.name}
                          resetKey={sub.id}
                          className="font-display text-sm font-bold text-zinc-950 dark:text-white"
                        />
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums mt-0.5 truncate">
                          {typeof sub.followerCount === 'number' && sub.followerCount > 0
                            ? `${(sub.followerCount / 1000).toFixed(1)}K subscribers`
                            : 'Subscribed'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* DETAIL SUBVIEW TAB STRIP */}
        {tab !== 'overview' && (
          <div className="space-y-6">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {detailTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    if (t.id !== 'playlists') setSelectedPlaylistId(null);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs transition-all whitespace-nowrap shrink-0 active:scale-[0.97] ${
                    tab === t.id
                      ? 'wc-glass-chip-active font-bold'
                      : 'wc-glass-chip font-medium'
                  }`}
                >
                  <span>{t.label}</span>
                  <span className="font-mono tabular-nums opacity-75">{t.count}</span>
                </button>
              ))}
            </div>

            {/* PLAYLISTS TAB */}
            {tab === 'playlists' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {!creating && (
                      <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-3.5 py-2 text-xs font-bold transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        New Playlist
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={exportPlaylistsJson}
                      className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => playlistJsonInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportTracksModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97]"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Import from CSV / list
                    </button>
                  </div>
                </div>
                {creating && (
                  <form
                    onSubmit={handleCreatePlaylist}
                    className="rounded-[22px] wc-glass-group p-5 space-y-3"
                  >
                    <h3 className="font-display text-sm font-semibold text-zinc-950 dark:text-white">
                      Create custom playlist
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={newPlName}
                        onChange={(e) => setNewPlName(e.target.value)}
                        placeholder="Playlist name"
                        maxLength={120}
                        className="rounded-xl wc-glass-input px-3.5 py-2 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newPlDesc}
                        onChange={(e) => setNewPlDesc(e.target.value)}
                        placeholder="Description (optional)"
                        maxLength={500}
                        className="rounded-xl wc-glass-input px-3.5 py-2 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                      >
                        Save Playlist
                      </button>
                      <button
                        type="button"
                        onClick={() => setCreating(false)}
                        className="rounded-xl wc-glass-control px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {regularPlaylists.map((pl) => {
                    const displayCount =
                      pl.tracks.length > 0 ? pl.tracks.length : (pl.trackCount ?? 0);
                    const isPinned = pinnedIds.includes(pl.id);
                    return (
                      <PlaylistInteractiveCard
                        key={pl.id}
                        playlist={pl}
                        onOpen={() => setSelectedPlaylistId(pl.id)}
                        className="group min-w-0 overflow-hidden text-left rounded-[22px] wc-card-surface p-3.5 space-y-3 transition-transform active:scale-[0.985]"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                          <CollageArtwork tracks={pl.tracks} fallbackSrc={pl.artwork} alt={pl.name} />
                        </div>
                        <div className="min-w-0 w-full">
                          <div className="flex items-center gap-1 min-w-0">
                            {isPinned && (
                              <Pin
                                aria-label="Pinned playlist"
                                className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400 rotate-45"
                              />
                            )}
                            <AutoMarqueeText
                              as="p"
                              text={pl.name}
                              resetKey={pl.id}
                              containerClassName="flex-1 min-w-0"
                              className="text-sm font-semibold text-zinc-950 dark:text-white"
                            />
                          </div>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                            {displayCount} {displayCount === 1 ? 'track' : 'tracks'}
                          </p>
                        </div>
                      </PlaylistInteractiveCard>
                    );
                  })}
                </div>

                {importedPlaylists.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <h3 className="font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-white">
                      Imported
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {importedPlaylists.map((pl) => {
                        const matchedCount = pl.tracks.filter((t) => t.importStatus !== 'not_found').length;
                        const unmatchedCount = pl.tracks.length - matchedCount;
                        const isPinned = pinnedIds.includes(pl.id);
                        return (
                          <PlaylistInteractiveCard
                            key={pl.id}
                            playlist={pl}
                            onOpen={() => setSelectedPlaylistId(pl.id)}
                            className="group min-w-0 overflow-hidden text-left rounded-[22px] wc-card-surface p-3.5 space-y-3 transition-transform active:scale-[0.985]"
                          >
                            <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                              <CollageArtwork tracks={pl.tracks} fallbackSrc={pl.artwork} alt={pl.name} />
                            </div>
                            <div className="min-w-0 w-full">
                              <div className="flex items-center gap-1 min-w-0">
                                {isPinned && (
                                  <Pin
                                    aria-label="Pinned playlist"
                                    className="w-3 h-3 shrink-0 text-zinc-500 dark:text-zinc-400 rotate-45"
                                  />
                                )}
                                <AutoMarqueeText
                                  as="p"
                                  text={pl.name}
                                  resetKey={pl.id}
                                  containerClassName="flex-1 min-w-0"
                                  className="text-sm font-semibold text-zinc-950 dark:text-white"
                                />
                              </div>
                              <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                                {unmatchedCount > 0
                                  ? `${matchedCount} matched · ${unmatchedCount} not found`
                                  : `${pl.tracks.length} ${pl.tracks.length === 1 ? 'track' : 'tracks'}`}
                              </p>
                            </div>
                          </PlaylistInteractiveCard>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* LIKED SONGS TAB */}
            {tab === 'liked' && (
              <div className="space-y-4">
                {likedTracks.length > 0 && (
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">{likedTracks.length} saved tracks</p>
                    <button
                      type="button"
                      onClick={() => playTrack(likedTracks[0], likedTracks)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                    >
                      <AppIcon name="play" className="w-3.5 h-3.5" />
                      Play Liked Songs
                    </button>
                  </div>
                )}
                {likedTracks.length === 0 ? (
                  <div className="rounded-[22px] wc-glass-group p-12 text-center space-y-2">
                    <AppIcon name="favorite" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No liked songs yet</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-[22px] wc-glass-group p-2 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                      {likedTracks.map((t, idx) => (
                        <TrackRow key={t.id} track={t} index={idx} contextQueue={likedTracks} />
                      ))}
                    </div>
                    {activeLikedPagination?.hasMore && activeLikedPagination.nextContinuation && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          disabled={loadingMoreLiked}
                          onClick={() => void loadMoreYtmLikedTracks()}
                          className="rounded-xl wc-glass-control px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97] disabled:opacity-50"
                        >
                          {loadingMoreLiked ? 'Loading more liked songs...' : 'Load more liked songs'}
                        </button>
                      </div>
                    )}
                    {activeLikedPagination?.incompleteReason && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center">
                        {activeLikedPagination.incompleteReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* RECENT HISTORY TAB */}
            {tab === 'recent' && (
              <div className="space-y-4">
                {combinedHistory.length > 0 && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {combinedHistory.length} {combinedHistory.length === 1 ? 'played track' : 'played tracks'}
                      {remoteHistoryCount > 0 && (
                        <span>
                          {' '}
                          · {history.length} on device · {remoteHistoryCount} YouTube Music
                        </span>
                      )}
                    </p>
                    {history.length > 0 && (
                      <button
                        type="button"
                        onClick={clearHistory}
                        className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        Clear listening history
                      </button>
                    )}
                  </div>
                )}
                {combinedHistory.length === 0 ? (
                  <div className="rounded-[22px] wc-glass-group p-12 text-center space-y-2">
                    <AppIcon name="history" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No listening history yet</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-[22px] wc-glass-group p-2 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                      {combinedHistory.map((entry, idx) => (
                        <div key={entry.eventId} data-history-source={entry.source}>
                          <TrackRow
                            track={entry.track}
                            index={idx}
                            contextQueue={combinedHistoryTracks}
                          />
                        </div>
                      ))}
                    </div>
                    {activeHistoryPagination?.hasMore && activeHistoryPagination.nextContinuation && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          disabled={loadingMoreHistory}
                          onClick={() => void loadMoreYtmHistoryTracks()}
                          className="rounded-xl wc-glass-control px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97] disabled:opacity-50"
                        >
                          {loadingMoreHistory ? 'Loading more history...' : 'Load more history'}
                        </button>
                      </div>
                    )}
                    {activeHistoryPagination?.incompleteReason && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center">
                        {activeHistoryPagination.incompleteReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}



            {/* CACHED SONGS TAB (visible only when Show cached songs folder is ON) */}
            {tab === 'cached' && showCachedSongsFolder && (
              <div className="space-y-4">
                {cachedSongs.length > 0 && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {cachedSongs.length} cached {cachedSongs.length === 1 ? 'song' : 'songs'} ·{' '}
                      {formatStorageSize(cachedSongsTotalBytes)} (disposable song cache — separate from Downloads)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        playTrack(
                          cachedSongs[0].track,
                          cachedSongs.map((item) => item.track)
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                    >
                      <AppIcon name="play" className="w-3.5 h-3.5" />
                      Play Cached Songs
                    </button>
                  </div>
                )}

                {cachedSongs.length === 0 ? (
                  <div className="rounded-[22px] wc-glass-group p-12 text-center space-y-2">
                    <RefreshCw className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      No cached songs yet
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
                      Play music from YouTube Music, JioSaavn, or other supported music sources to cache audio for instant seeking and replays.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-[22px] wc-glass-group p-2 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {cachedSongs.map((entry, idx) => (
                      <TrackRow
                        key={entry.trackId}
                        track={entry.track}
                        index={idx}
                        contextQueue={cachedSongs.map((item) => item.track)}
                        onRemove={() => {
                          void mediaCache.removeCachedSong(entry.trackId).then((res) => {
                            if (res.removed) {
                              pushToast(
                                `Removed "${entry.track.title}" from song cache (${formatStorageSize(res.freedBytes)}).`,
                                'info'
                              );
                            }
                          });
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ALBUMS TAB */}
            {tab === 'albums' && (
              <div className="space-y-4">
                {ytMusicSyncing && savedAlbums.length === 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="rounded-[22px] wc-card-surface p-3.5 space-y-3"
                      >
                        <div className="aspect-square w-full rounded-xl wc-glass-skeleton" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-3/4 rounded wc-glass-skeleton" />
                          <div className="h-3 w-1/2 rounded wc-glass-skeleton" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : savedAlbums.length === 0 ? (
                  <div className="rounded-[22px] wc-glass-group p-12 text-center space-y-2">
                    <Disc3 className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No saved albums yet</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
                      {ytMusicStatus?.connected &&
                      ytMusicLibrary?.collectionSupport?.savedAlbums === 'empty_or_unsupported'
                        ? ytMusicLibrary.collectionSupport.note ||
                          'Albums saved in WaveChord appear here. YouTube Music TV sign-in may not expose saved albums.'
                        : 'Save albums from search or artist pages to keep them in your library.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {savedAlbums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() =>
                          navigateToAlbum({
                            title: album.title,
                            artist: album.artist,
                            artwork: album.artwork,
                          })
                        }
                        className="group min-w-0 overflow-hidden text-left rounded-[22px] wc-card-surface p-3.5 space-y-3 transition-transform active:scale-[0.985]"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/[0.04] dark:bg-white/[0.04]">
                          <Artwork
                            src={album.artwork}
                            alt={album.title}
                            className="w-full h-full"
                            rounded="rounded-xl"
                          />
                        </div>
                        <div className="min-w-0 w-full">
                          <AutoMarqueeText
                            as="p"
                            text={album.title}
                            resetKey={album.id}
                            className="text-sm font-semibold text-zinc-950 dark:text-white"
                          />
                          <AutoMarqueeText
                            as="p"
                            text={`${album.artist}${album.releaseYear ? ` · ${album.releaseYear}` : ''}`}
                            resetKey={`${album.id}_sub`}
                            containerClassName="mt-0.5"
                            className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums"
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ARTISTS TAB */}
            {tab === 'artists' && (
              <div className="space-y-4">
                {libraryArtists.length === 0 ? (
                  <div className="rounded-[22px] wc-glass-group p-12 text-center space-y-2">
                    <AppIcon name="account" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No artists in your library yet</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {libraryArtists.slice(0, visibleArtistCount).map((artist) => (
                        <button
                          key={artist.id}
                          type="button"
                          onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                          className="group min-w-0 overflow-hidden text-left rounded-[22px] wc-card-surface p-3.5 space-y-3 transition-transform active:scale-[0.985]"
                        >
                          <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/[0.04] dark:bg-white/[0.04]">
                            <Artwork src={artist.artwork} alt={artist.name} className="w-full h-full" rounded="rounded-xl" />
                          </div>
                          <div className="min-w-0 w-full">
                            <AutoMarqueeText
                              as="p"
                              text={artist.name}
                              resetKey={artist.id}
                              className="text-sm font-semibold text-zinc-950 dark:text-white"
                            />
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                              {artist.trackCount > 0
                                ? `${artist.trackCount} ${artist.trackCount === 1 ? 'song' : 'songs'}`
                                : typeof artist.followerCount === 'number' && artist.followerCount > 0
                                ? `${(artist.followerCount / 1000).toFixed(1)}K subscribers`
                                : 'Following'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                    {visibleArtistCount < libraryArtists.length && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => setVisibleArtistCount((prev) => prev + 24)}
                          className="rounded-xl wc-glass-control px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-all active:scale-[0.97]"
                        >
                          Show more artists ({libraryArtists.length - visibleArtistCount} remaining)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {overviewCreateOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Create playlist"
          >
            <div
              onClick={() => {
                if (!creatingSubmitting) setOverviewCreateOpen(false);
              }}
              className="fixed inset-0 bg-black/35 dark:bg-black/58 backdrop-blur-[6px]"
            />
            <form
              onSubmit={handleCreatePlaylist}
              className="relative z-10 w-full max-w-md rounded-[28px] wc-glass-dialog wc-liquid-rim p-6 space-y-4 text-zinc-950 dark:text-white"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-[18px] font-bold tracking-tight">
                  New playlist
                </h2>
                <button
                  type="button"
                  onClick={() => setOverviewCreateOpen(false)}
                  disabled={creatingSubmitting}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white flex items-center justify-center transition-colors"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  autoFocus
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  placeholder="Playlist name"
                  maxLength={120}
                  className="w-full rounded-2xl wc-glass-input px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={newPlDesc}
                  onChange={(e) => setNewPlDesc(e.target.value)}
                  placeholder="Description (optional)"
                  maxLength={500}
                  className="w-full rounded-2xl wc-glass-input px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOverviewCreateOpen(false)}
                  disabled={creatingSubmitting}
                  className="rounded-xl wc-glass-control px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newPlName.trim() || creatingSubmitting}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors disabled:opacity-40"
                >
                  {creatingSubmitting ? 'Saving...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        )}
        <ImportTracksModal
          open={importTracksModalOpen}
          onClose={() => setImportTracksModalOpen(false)}
          onOpenPlaylist={(playlistId) => {
            setSelectedPlaylistId(playlistId);
            setTab('playlists');
          }}
        />
      </div>
    </div>
  );
};
