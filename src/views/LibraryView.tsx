import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Download,
  Edit3,
  FileAudio,
  Folder,
  FolderOpen,
  Plus,
  ThumbsUp,
  Upload,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';
import { AppIcon } from '../components/AppIcon';
import { SpotifyBrandIcon } from '../components/BrandIcons';
import { buildLibraryArtistsList } from '../lib/libraryHelpers';
import { canTrackAttemptOfflineDownload } from '../lib/audioMetadataExport';
import type { Track } from '../types/music';

type LibraryTab = 'overview' | 'playlists' | 'liked' | 'recent' | 'local' | 'offline' | 'albums' | 'artists';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const WaveTripleGlyph: React.FC<{ className?: string }> = ({ className = 'w-8 h-6' }) => (
  <svg viewBox="0 0 64 46" className={className} fill="none" aria-hidden="true">
    <path d="M12 10C22 14.5 42 14.5 52 10" stroke="currentColor" strokeWidth="5.2" strokeLinecap="round" />
    <path d="M8 22C21 27.5 43 27.5 56 22" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
    <path d="M4 35C20 41.5 44 41.5 60 35" stroke="currentColor" strokeWidth="5.8" strokeLinecap="round" />
  </svg>
);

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
    setActiveSection,
    setAuthModalOpen,
    setAccountMenuOpen,
    likedTracks,
    savedAlbums,
    favoriteArtists,
    playlists,
    loadingRemotePlaylistId,
    loadingMorePlaylistId,
    remotePlaylistErrors,
    loadRemotePlaylistTracks,
    loadMoreRemotePlaylistTracks,
    selectedPlaylistId,
    setSelectedPlaylistId,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    history,
    combinedHistory,
    listeningStats,
    clearHistory,
    ytMusicStatus,
    ytMusicLibrary,
    ytMusicSyncing,
    loadingMoreLiked,
    loadingMoreHistory,
    loadMoreYtmLikedTracks,
    loadMoreYtmHistoryTracks,
    localFiles,
    offlineFiles,
    storageStats,
    importLocalAudioFiles,
    removeStoredAudio,
    importTrackLrc,
    playTrack,
    triggerQuickSearch,
    navigateToAlbum,
    navigateToArtist,
    toggleSaveAlbum,
    toggleFavoriteArtist,
    exportPlaylistsJson,
    importPlaylistsJson,
    downloadPlaylistForOffline,
    togglePlaylistOfflineSubscription,
    isPlaylistSubscribedForOffline,
    downloadQueue,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    retryDownload,
    clearCompletedAndFailedDownloads,
    pushToast,
  } = useWaveChord();

  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingPl, setEditingPl] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [lrcTargetId, setLrcTargetId] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [visibleArtistCount, setVisibleArtistCount] = useState(24);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const playlistJsonInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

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

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;
  const activePlaylistLoading = Boolean(
    activePlaylist && loadingRemotePlaylistId === activePlaylist.id
  );
  const activePlaylistError = activePlaylist ? remotePlaylistErrors[activePlaylist.id] || null : null;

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

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    const pl = await createPlaylist(newPlName, newPlDesc);
    setNewPlName('');
    setNewPlDesc('');
    setCreating(false);
    setSelectedPlaylistId(pl.id);
    setTab('playlists');
  };

  const detailTabs: { id: Exclude<LibraryTab, 'overview'>; label: string; count: number }[] = [
    { id: 'playlists', label: 'Playlists', count: playlists.length },
    { id: 'liked', label: 'Liked Songs', count: likedTracks.length },
    { id: 'recent', label: 'History', count: combinedHistory.length },
    { id: 'local', label: 'Local Music', count: localFiles.length },
    { id: 'offline', label: 'Downloads', count: offlineFiles.length },
    { id: 'albums', label: 'Albums', count: savedAlbums.length },
    { id: 'artists', label: 'Artists', count: libraryArtists.length },
  ];

  return (
    <div className="bg-white dark:bg-black text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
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

      {/* Hidden file inputs */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            importLocalAudioFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={lrcInputRef}
        type="file"
        accept=".lrc,.txt"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && lrcTargetId) {
            importTrackLrc(lrcTargetId, file);
          }
          e.target.value = '';
          setLrcTargetId(null);
        }}
      />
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

      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 space-y-10 pb-16">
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
              className="inline-flex items-center gap-1.5 rounded-full bg-black/[0.06] border border-black/10 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-black/[0.1] dark:bg-zinc-900/80 dark:border-white/12 dark:text-white dark:hover:bg-zinc-800 transition-colors"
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
            <section aria-label="Listening experience statistics" className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
              {/* Card 1: Minutes Listened */}
              <button
                type="button"
                onClick={() => setTab('recent')}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-lg dark:shadow-2xl flex flex-col justify-between border border-black/[0.08] dark:border-white/12 transition-transform active:scale-[0.99]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #10192D 0%, #173852 55%, #0B121A 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <WaveTripleGlyph className="w-7 h-5 text-white/90 shrink-0" />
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
                onClick={() => {
                  if (listeningMetrics.topSong) {
                    void playTrack(listeningMetrics.topSong.track, history.map((h) => h.track));
                  } else {
                    setTab('recent');
                  }
                }}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-lg dark:shadow-2xl flex flex-col justify-between border border-black/[0.08] dark:border-white/12 transition-transform active:scale-[0.99]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #1B152C 0%, #2E1E46 55%, #12121A 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <WaveTripleGlyph className="w-7 h-5 text-white/90 shrink-0" />
                </div>

                <div className="my-auto">
                  <p className="font-display text-xl sm:text-2xl font-bold leading-tight line-clamp-2">
                    {listeningMetrics.topSong ? listeningMetrics.topSong.track.title : 'No plays yet'}
                  </p>
                  <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                    TOP SONG
                  </p>
                </div>

                <div className="flex items-end justify-between gap-3 w-full pt-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                      {listeningMetrics.topSong ? listeningMetrics.topSong.track.artist : listeningMetrics.memberLabel}
                    </p>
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
                onClick={() => {
                  if (listeningMetrics.topArtist) {
                    navigateToArtist({ name: listeningMetrics.topArtist.name });
                  } else {
                    setActiveSection('discover');
                  }
                }}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-lg dark:shadow-2xl flex flex-col justify-between border border-black/[0.08] dark:border-white/12 transition-transform active:scale-[0.99]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #11222E 0%, #1A444E 55%, #0B151C 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <WaveTripleGlyph className="w-7 h-5 text-white/90 shrink-0" />
                </div>

                <div className="my-auto">
                  <p className="font-display text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                    {listeningMetrics.topArtist ? listeningMetrics.topArtist.name : 'Discover artists'}
                  </p>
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
                onClick={() => {
                  if (listeningMetrics.topAlbum) {
                    navigateToAlbum({
                      title: listeningMetrics.topAlbum.title,
                      artist: listeningMetrics.topAlbum.artist,
                    });
                  } else {
                    setActiveSection('discover');
                  }
                }}
                className="w-[78vw] sm:w-[330px] aspect-[1.6/1] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-lg dark:shadow-2xl flex flex-col justify-between border border-black/[0.08] dark:border-white/12 transition-transform active:scale-[0.99]"
                style={{
                  backgroundImage: 'linear-gradient(135deg, #18132B 0%, #352148 55%, #100C16 100%)',
                }}
              >
                <div className="flex items-center justify-between gap-3 w-full">
                  <span className="text-[10px] font-semibold tracking-[0.16em] text-white/75 uppercase">
                    YOUR LISTENING EXPERIENCE
                  </span>
                  <WaveTripleGlyph className="w-7 h-5 text-white/90 shrink-0" />
                </div>

                <div className="my-auto">
                  <p className="font-display text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                    {listeningMetrics.topAlbum ? listeningMetrics.topAlbum.title : 'Explore albums'}
                  </p>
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
            <section aria-label="Library sources" className="divide-y divide-black/[0.08] dark:divide-white/[0.08] border-y border-black/[0.08] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setTab('offline')}
                className="w-full flex items-center justify-between py-4 px-1 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <AppIcon name="download" className="w-5 h-5" />
                  <span className="font-display text-[17px] font-medium">Downloads</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {offlineFiles.length > 0 && (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{offlineFiles.length}</span>
                  )}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('local')}
                className="w-full flex items-center justify-between py-4 px-1 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <Folder className="w-5 h-5 fill-current" />
                  <span className="font-display text-[17px] font-medium">Local Music</span>
                </span>
                <span className="flex items-center gap-2 text-zinc-500 dark:text-zinc-400">
                  {localFiles.length > 0 && (
                    <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{localFiles.length}</span>
                  )}
                  <AppIcon name="forward" className="w-5 h-5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('settings')}
                className="w-full flex items-center justify-between py-4 px-1 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors group"
              >
                <span className="flex items-center gap-3.5 text-zinc-950 dark:text-white">
                  <SpotifyBrandIcon className="w-5 h-5 text-[#1ed760]" />
                  <span className="font-display text-[17px] font-medium">Spotify</span>
                </span>
                <AppIcon name="forward" className="w-5 h-5 text-zinc-500 dark:text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </section>

            {/* 6. On Device Section (Horizontal Carousel) */}
            <section aria-label="On Device collections" className="space-y-3.5">
              <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                On Device
              </h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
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
                  <div className="aspect-square w-full rounded-[14px] overflow-hidden bg-[#f4f4f7] dark:bg-zinc-900 border border-black/[0.07] dark:border-white/10 flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    {localFiles.length > 0 ? (
                      <CollageArtwork
                        tracks={localFiles.map((f) => f.track)}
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
                      {localFiles.length} {localFiles.length === 1 ? 'track' : 'tracks'}
                    </p>
                  </div>
                </button>

                {/* Offline Downloads Card */}
                <button
                  type="button"
                  onClick={() => setTab('offline')}
                  className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-[14px] overflow-hidden bg-[#f4f4f7] dark:bg-zinc-900 border border-black/[0.07] dark:border-white/10 flex items-center justify-center group-hover:scale-[1.02] transition-transform">
                    {offlineFiles.length > 0 ? (
                      <CollageArtwork
                        tracks={offlineFiles.map((f) => f.track)}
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
                      {offlineFiles.length} tracks · {formatBytes(storageStats.totalBytes)}
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* 7. Playlists Section */}
            <section aria-label="Playlists carousel" className="space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                  Playlists
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={exportPlaylistsJson}
                    className="rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 px-3 py-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors"
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => playlistJsonInputRef.current?.click()}
                    className="rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 px-3 py-1 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors"
                  >
                    Import JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('playlists')}
                    className="text-xs font-semibold text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white ml-1"
                  >
                    See all
                  </button>
                </div>
              </div>
              <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
                {playlists.map((pl) => {
                  const displayCount =
                    pl.tracks.length > 0 ? pl.tracks.length : (pl.trackCount ?? 0);
                  const ownerLabel = pl.ownerName || user?.displayName || 'Personal';
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlaylistId(pl.id);
                        setTab('playlists');
                      }}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="aspect-square w-full rounded-[14px] overflow-hidden border border-black/[0.07] dark:border-white/10 group-hover:scale-[1.02] transition-transform">
                        <CollageArtwork
                          tracks={pl.tracks}
                          fallbackSrc={pl.artwork}
                          alt={pl.name}
                        />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                          {ownerLabel} · {displayCount} {displayCount === 1 ? 'track' : 'tracks'}
                        </p>
                      </div>
                    </button>
                  );
                })}

                {/* Liked Music Playlist Tile */}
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
                      Liked Music
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                      Auto playlist · {likedTracks.length}
                    </p>
                  </div>
                </button>
              </div>
            </section>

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
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
                  {libraryArtists.slice(0, 12).map((artist) => (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="aspect-square w-full rounded-[14px] overflow-hidden bg-[#f4f4f7] dark:bg-zinc-900 border border-black/[0.07] dark:border-white/10 group-hover:scale-[1.02] transition-transform">
                        <Artwork
                          src={artist.artwork}
                          alt={artist.name}
                          className="w-full h-full"
                          rounded="rounded-[14px]"
                        />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                          {artist.name}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums mt-0.5">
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
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
                  {favoriteArtists.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => navigateToArtist({ name: sub.name, artwork: sub.artwork })}
                      className="w-[40vw] sm:w-[172px] shrink-0 snap-start text-left space-y-2 group"
                    >
                      <div className="aspect-square w-full rounded-[14px] overflow-hidden bg-[#f4f4f7] dark:bg-zinc-900 border border-black/[0.07] dark:border-white/10 group-hover:scale-[1.02] transition-transform">
                        <Artwork
                          src={sub.artwork}
                          alt={sub.name}
                          className="w-full h-full"
                          rounded="rounded-[14px]"
                        />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                          {sub.name}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums mt-0.5">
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
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tab === t.id
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-black font-bold'
                      : 'bg-black/[0.06] text-zinc-700 hover:bg-black/[0.1] dark:bg-white/10 dark:text-zinc-300 dark:hover:bg-white/15'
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
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={exportPlaylistsJson}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/15 dark:border-white/14 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => playlistJsonInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-black/15 dark:border-white/14 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import JSON
                    </button>
                  </div>
                </div>
                {creating && (
                  <form
                    onSubmit={handleCreatePlaylist}
                    className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-5 space-y-3"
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
                        className="rounded-xl border border-black/15 dark:border-white/14 bg-white dark:bg-white/5 px-3.5 py-2 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-white"
                      />
                      <input
                        type="text"
                        value={newPlDesc}
                        onChange={(e) => setNewPlDesc(e.target.value)}
                        placeholder="Description (optional)"
                        maxLength={500}
                        className="rounded-xl border border-black/15 dark:border-white/14 bg-white dark:bg-white/5 px-3.5 py-2 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-white"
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
                        className="rounded-xl border border-black/15 dark:border-white/14 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/10"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {activePlaylist ? (
                  <div className="space-y-5 min-w-0 max-w-full">
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylistId(null)}
                      className="text-xs font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    >
                      &larr; All playlists
                    </button>

                    <div className="flex flex-col sm:flex-row items-start sm:items-end gap-5 rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-5 overflow-hidden max-w-full">
                      <div className="w-28 h-28 shrink-0">
                        <CollageArtwork
                          tracks={activePlaylist.tracks}
                          fallbackSrc={activePlaylist.artwork}
                          alt={activePlaylist.name}
                        />
                      </div>
                      <div className="w-full max-w-full flex-1 min-w-0 space-y-2">
                        {editingPl === activePlaylist.id ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full rounded-lg border border-black/15 dark:border-white/14 bg-white dark:bg-white/5 px-3 py-1.5 text-sm font-semibold text-zinc-950 dark:text-white"
                            />
                            <input
                              type="text"
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              placeholder="Playlist description"
                              className="w-full rounded-lg border border-black/15 dark:border-white/14 bg-white dark:bg-white/5 px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await renamePlaylist(activePlaylist.id, editName, editDesc);
                                  setEditingPl(null);
                                }}
                                className="rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-3 py-1.5 text-xs font-bold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPl(null)}
                                className="rounded-lg border border-black/15 dark:border-white/14 px-3 py-1.5 text-xs text-zinc-600 dark:text-zinc-400"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <h2 className="w-full font-display text-2xl font-bold text-zinc-950 dark:text-white truncate">
                              {activePlaylist.name}
                            </h2>
                            <p className="w-full text-sm text-zinc-600 dark:text-zinc-400 break-words [overflow-wrap:anywhere]">
                              {activePlaylist.source === 'youtube_music'
                                ? [activePlaylist.ownerName || 'YouTube Music', activePlaylist.description]
                                    .filter(Boolean)
                                    .join(' · ')
                                : activePlaylist.description || 'Custom WaveChord playlist'}{' '}
                              ·{' '}
                              <span className="tabular-nums">
                                {(activePlaylist.tracks.length > 0
                                  ? activePlaylist.tracks.length
                                  : activePlaylist.trackCount ?? 0)}{' '}
                                {(activePlaylist.tracks.length > 0
                                  ? activePlaylist.tracks.length
                                  : activePlaylist.trackCount ?? 0) === 1
                                  ? 'track'
                                  : 'tracks'}
                              </span>
                            </p>
                            <div className="flex flex-wrap items-center gap-2 pt-2">
                              {activePlaylist.tracks[0] && (
                                <button
                                  type="button"
                                  onClick={() => playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                                >
                                  <AppIcon name="play" className="w-3.5 h-3.5" />
                                  Play All
                                </button>
                              )}
                              {activePlaylist.tracks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => void downloadPlaylistForOffline(activePlaylist)}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/15 dark:border-white/14 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/10"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Download Playlist
                                </button>
                              )}
                              {activePlaylist.tracks.some((t) => canTrackAttemptOfflineDownload(t)) && (
                                <button
                                  type="button"
                                  onClick={() => void togglePlaylistOfflineSubscription(activePlaylist.id)}
                                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                                    isPlaylistSubscribedForOffline(activePlaylist.id)
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                      : 'border-black/15 dark:border-white/14 text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/10'
                                  }`}
                                >
                                  <AppIcon
                                    name={isPlaylistSubscribedForOffline(activePlaylist.id) ? 'downloaded' : 'download'}
                                    className="w-3.5 h-3.5"
                                  />
                                  {isPlaylistSubscribedForOffline(activePlaylist.id)
                                    ? 'Auto-Update Offline: On'
                                    : 'Auto-Update Offline'}
                                </button>
                              )}
                              {!activePlaylist.readOnly && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPl(activePlaylist.id);
                                      setEditName(activePlaylist.name);
                                      setEditDesc(activePlaylist.description);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-black/15 dark:border-white/14 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/10"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    Rename
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deletePlaylist(activePlaylist.id)}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                                  >
                                    <AppIcon name="remove" className="w-3.5 h-3.5" />
                                    Delete
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {activePlaylistLoading && activePlaylist.tracks.length === 0 ? (
                      <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-10 text-center space-y-2">
                        <AppIcon name="playlist" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto animate-pulse" />
                        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                          Loading playlist tracks from YouTube Music...
                        </p>
                      </div>
                    ) : activePlaylistError && activePlaylist.tracks.length === 0 ? (
                      <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-10 text-center space-y-3">
                        <AppIcon name="playlist" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                          {activePlaylistError}
                        </p>
                        <button
                          type="button"
                          onClick={() => void loadRemotePlaylistTracks(activePlaylist.id, true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-black/15 dark:border-white/14 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                        >
                          Try again
                        </button>
                      </div>
                    ) : activePlaylist.tracks.length === 0 ? (
                      <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-10 text-center space-y-2">
                        <AppIcon name="playlist" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                          This playlist has no tracks yet
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="w-full min-w-0 overflow-hidden rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/10">
                          {activePlaylist.tracks.map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              contextQueue={activePlaylist.tracks}
                              onMoveUp={
                                !activePlaylist.readOnly && idx > 0
                                  ? () => reorderPlaylistTracks(activePlaylist.id, idx, idx - 1)
                                  : undefined
                              }
                              onMoveDown={
                                !activePlaylist.readOnly && idx < activePlaylist.tracks.length - 1
                                  ? () => reorderPlaylistTracks(activePlaylist.id, idx, idx + 1)
                                  : undefined
                              }
                              onRemove={
                                !activePlaylist.readOnly
                                  ? () => removeTrackFromPlaylist(activePlaylist.id, track.id)
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                        {activePlaylist.source === 'youtube_music' &&
                          activePlaylist.hasMore &&
                          activePlaylist.nextContinuation && (
                            <div className="flex justify-center pt-1">
                              <button
                                type="button"
                                disabled={loadingMorePlaylistId === activePlaylist.id}
                                onClick={() => void loadMoreRemotePlaylistTracks(activePlaylist.id)}
                                className="rounded-xl border border-black/15 dark:border-white/14 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                              >
                                {loadingMorePlaylistId === activePlaylist.id
                                  ? 'Loading more tracks...'
                                  : 'Load more tracks'}
                              </button>
                            </div>
                          )}
                        {activePlaylist.incompleteReason && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center">
                            {activePlaylist.incompleteReason}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {playlists.map((pl) => {
                      const displayCount =
                        pl.tracks.length > 0 ? pl.tracks.length : (pl.trackCount ?? 0);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className="group min-w-0 overflow-hidden text-left rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-3.5 space-y-3 hover:border-black/20 dark:hover:border-white/30 transition-colors"
                        >
                          <div className="aspect-square w-full overflow-hidden rounded-xl">
                            <CollageArtwork tracks={pl.tracks} fallbackSrc={pl.artwork} alt={pl.name} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                              {pl.name}
                            </p>
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                              {displayCount} {displayCount === 1 ? 'track' : 'tracks'}
                            </p>
                          </div>
                        </button>
                      );
                    })}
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
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-12 text-center space-y-2">
                    <AppIcon name="favorite" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No liked songs yet</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/10">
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
                          className="rounded-xl border border-black/15 dark:border-white/14 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors disabled:opacity-50"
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
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-12 text-center space-y-2">
                    <AppIcon name="history" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No listening history yet</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/10">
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
                          className="rounded-xl border border-black/15 dark:border-white/14 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors disabled:opacity-50"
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

            {/* LOCAL MUSIC TAB */}
            {tab === 'local' && (
              <div className="space-y-5">
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files?.length) {
                      importLocalAudioFiles(e.dataTransfer.files);
                    }
                  }}
                  className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/15 dark:border-white/12 border-dashed p-8 text-center space-y-3"
                >
                  <FolderOpen className="w-8 h-8 text-zinc-500 dark:text-zinc-400 mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                      Drop local audio files here or browse your device
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
                      Supports MP3, FLAC, WAV, OGG, M4A, AAC
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                  >
                    <FileAudio className="w-4 h-4" />
                    Select Audio Files
                  </button>
                </div>

                {localFiles.length > 0 && (
                  <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/10">
                    {localFiles.map((record, idx) => (
                      <div key={record.id} className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <TrackRow
                            track={record.track}
                            index={idx}
                            contextQueue={localFiles.map((f) => f.track)}
                            onRemove={() => removeStoredAudio(record.id)}
                          />
                        </div>
                        <button
                          type="button"
                          title="Attach .lrc synchronized lyrics"
                          onClick={() => {
                            setLrcTargetId(record.id);
                            lrcInputRef.current?.click();
                          }}
                          className="mr-2 inline-flex items-center gap-1 rounded-lg border border-black/15 dark:border-white/14 px-2.5 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/10"
                        >
                          Lyrics
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* OFFLINE DOWNLOADS TAB */}
            {tab === 'offline' && (
              <div className="space-y-4">
                {downloadQueue.some((t) => t.status !== 'completed' && t.status !== 'cancelled') && (
                  <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        Download Queue
                      </p>
                      {downloadQueue.some(
                        (t) => t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled'
                      ) && (
                        <button
                          type="button"
                          onClick={clearCompletedAndFailedDownloads}
                          className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                        >
                          Clear finished
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-black/[0.06] dark:divide-white/10">
                      {downloadQueue
                        .filter((t) => t.status !== 'completed' && t.status !== 'cancelled')
                        .map((task) => (
                          <div key={task.trackId} className="py-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                  {task.track.title}
                                </p>
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                  {task.track.artist}
                                  {task.actualQualityLabel ? ` · ${task.actualQualityLabel}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {task.status === 'downloading' && (
                                  <button
                                    type="button"
                                    onClick={() => pauseDownload(task.trackId)}
                                    className="px-2.5 py-1 rounded-lg text-xs font-medium border border-black/15 dark:border-white/14 text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                                  >
                                    Pause
                                  </button>
                                )}
                                {task.status === 'paused' && (
                                  <button
                                    type="button"
                                    onClick={() => resumeDownload(task.trackId)}
                                    className="px-2.5 py-1 rounded-lg text-xs font-medium border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                                  >
                                    Resume
                                  </button>
                                )}
                                {task.status === 'failed' && (
                                  <button
                                    type="button"
                                    onClick={() => retryDownload(task.trackId)}
                                    className="px-2.5 py-1 rounded-lg text-xs font-medium border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                                  >
                                    Retry
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => cancelDownload(task.trackId)}
                                  className="px-2.5 py-1 rounded-lg text-xs font-medium border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                            {(task.status === 'downloading' || task.status === 'paused' || task.status === 'queued') && (
                              <div className="space-y-1">
                                <div className="h-1.5 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-200 ${
                                      task.status === 'paused' ? 'bg-amber-500' : 'bg-[#1ed760]'
                                    }`}
                                    style={{ width: `${Math.max(2, task.progressPct || 0)}%` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                                  <span>
                                    {task.status === 'queued'
                                      ? 'Queued'
                                      : task.status === 'paused'
                                      ? `Paused at ${task.progressPct}%`
                                      : `Downloading · ${task.progressPct}%`}
                                  </span>
                                  <span>
                                    {task.totalBytes && task.totalBytes > 0
                                      ? `${formatBytes(task.receivedBytes)} / ${formatBytes(task.totalBytes)}`
                                      : task.receivedBytes > 0
                                      ? formatBytes(task.receivedBytes)
                                      : ''}
                                  </span>
                                </div>
                              </div>
                            )}
                            {task.status === 'failed' && task.errorMessage && (
                              <p className="text-xs text-rose-600 dark:text-rose-400">
                                {task.errorMessage}
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {offlineFiles.length > 0 && (
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {offlineFiles.length} offline tracks · {formatBytes(storageStats.totalBytes)}
                    </p>
                    <button
                      type="button"
                      onClick={() => playTrack(offlineFiles[0].track, offlineFiles.map((f) => f.track))}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                    >
                      <AppIcon name="play" className="w-3.5 h-3.5" />
                      Play Downloads
                    </button>
                  </div>
                )}
                {offlineFiles.length === 0 ? (
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-12 text-center space-y-2">
                    <AppIcon name="storage" className="w-8 h-8 text-zinc-400 dark:text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No offline downloads yet</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">Download licensed catalog tracks for offline playback.</p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/10">
                    {offlineFiles.map((record, idx) => (
                      <TrackRow
                        key={record.id}
                        track={record.track}
                        index={idx}
                        contextQueue={offlineFiles.map((f) => f.track)}
                        onRemove={() => removeStoredAudio(record.id)}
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
                        className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-3.5 space-y-3 animate-pulse"
                      >
                        <div className="aspect-square w-full rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                          <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : savedAlbums.length === 0 ? (
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-12 text-center space-y-2">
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
                        className="group min-w-0 overflow-hidden text-left rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-3.5 space-y-3 hover:border-black/20 dark:hover:border-white/30 transition-colors"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-900">
                          <Artwork
                            src={album.artwork}
                            alt={album.title}
                            className="w-full h-full"
                            rounded="rounded-xl"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                            {album.title}
                          </p>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
                            {album.artist}
                            {album.releaseYear ? ` · ${album.releaseYear}` : ''}
                          </p>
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
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/12 p-12 text-center space-y-2">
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
                          className="group min-w-0 overflow-hidden text-left rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-3.5 space-y-3 hover:border-black/20 dark:hover:border-white/30 transition-colors"
                        >
                          <div className="aspect-square w-full overflow-hidden rounded-xl bg-zinc-200 dark:bg-zinc-900">
                            <Artwork src={artist.artwork} alt={artist.name} className="w-full h-full" rounded="rounded-xl" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">{artist.name}</p>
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
                          className="rounded-xl border border-black/15 dark:border-white/14 px-4 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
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
      </div>
    </div>
  );
};
