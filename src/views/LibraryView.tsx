import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileAudio,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Heart,
  History,
  ListMusic,
  Play,
  Plus,
  Radio,
  ThumbsUp,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';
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
    likedTracks,
    savedAlbums,
    favoriteArtists,
    playlists,
    selectedPlaylistId,
    setSelectedPlaylistId,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    history,
    listeningStats,
    clearHistory,
    localFiles,
    offlineFiles,
    storageStats,
    importLocalAudioFiles,
    removeStoredAudio,
    importTrackLrc,
    playTrack,
    triggerQuickSearch,
    navigateToArtist,
    toggleSaveAlbum,
    toggleFavoriteArtist,
  } = useWaveChord();

  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingPl, setEditingPl] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [lrcTargetId, setLrcTargetId] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  // Real statistics computed strictly from actual elapsed active playback telemetry
  const listeningMetrics = useMemo(() => {
    const totalMinutes = Math.floor((listeningStats?.totalActiveSeconds || 0) / 60);
    const playCount = listeningStats?.countedPlays || 0;

    const topStat = Object.values(listeningStats?.trackStats || {}).sort(
      (a, b) => b.activeSeconds - a.activeSeconds || b.plays - a.plays
    )[0];

    const topSong = topStat
      ? { track: topStat.track, count: Math.max(1, topStat.plays) }
      : null;

    const createdMs = user?.metadata?.creationTime ? Date.parse(user.metadata.creationTime) : Date.now();
    const dt = Number.isFinite(createdMs) ? new Date(createdMs) : new Date();
    const memberSince = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(-2)}`;
    const memberLabel = (user?.displayName || 'Guest Listener').toUpperCase();

    return { totalMinutes, playCount, topSong, memberSince, memberLabel };
  }, [listeningStats, user]);

  // Derived artist showcase from followed artists + liked/played history
  const libraryArtists = useMemo(() => {
    const map = new Map<string, { id: string; name: string; artwork?: string; trackCount: number }>();
    for (const a of favoriteArtists) {
      map.set(a.name.toLowerCase(), {
        id: a.id,
        name: a.name,
        artwork: a.artwork,
        trackCount: 1,
      });
    }
    for (const t of [...likedTracks, ...history.map((h) => h.track), ...localFiles.map((f) => f.track)]) {
      const key = t.artist.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.trackCount += 1;
        if (!existing.artwork && t.artwork) existing.artwork = t.artwork;
      } else {
        map.set(key, {
          id: `art_${key}`,
          name: t.artist,
          artwork: t.artwork,
          trackCount: 1,
        });
      }
    }
    return Array.from(map.values()).slice(0, 12);
  }, [favoriteArtists, likedTracks, history, localFiles]);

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
    { id: 'recent', label: 'History', count: history.length },
    { id: 'local', label: 'Local Music', count: localFiles.length },
    { id: 'offline', label: 'Downloads', count: offlineFiles.length },
    { id: 'albums', label: 'Albums', count: savedAlbums.length },
    { id: 'artists', label: 'Artists', count: favoriteArtists.length },
  ];

  return (
    <div className="space-y-6 pb-12">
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

      {/* Top Frosted Capsule (History + Avatar) */}
      <div className="flex items-center justify-between gap-3 pt-1">
        {tab !== 'overview' ? (
          <button
            type="button"
            onClick={() => {
              setSelectedPlaylistId(null);
              setTab('overview');
            }}
            className="inline-flex items-center gap-1.5 rounded-full wc-card-surface backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:text-white hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.1] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            Library
          </button>
        ) : (
          <span />
        )}

        <div className="inline-flex items-center gap-1 rounded-full wc-card-surface backdrop-blur-xl px-1.5 py-1">
          <button
            type="button"
            onClick={() => setTab('recent')}
            aria-label="Recently played history"
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-800 dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <History className="w-[18px] h-[18px]" />
          </button>
          <span className="w-px h-5 bg-zinc-900/10 dark:bg-white/14" aria-hidden="true" />
          <button
            type="button"
            onClick={() => (user ? setActiveSection('settings') : setAuthModalOpen(true))}
            aria-label={user ? 'Account settings' : 'Sign in'}
            className="w-9 h-9 rounded-full bg-zinc-900/[0.06] dark:bg-white/[0.08] border border-zinc-900/10 dark:border-white/15 flex items-center justify-center text-zinc-800 dark:text-zinc-200 overflow-hidden"
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Profile'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Page Heading + Action Buttons */}
      <div className="flex items-end justify-between gap-3">
        <h1 className="font-display text-[32px] leading-tight font-extrabold tracking-tight text-zinc-900 dark:text-white">
          Library
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full wc-card-surface px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.1] whitespace-nowrap shrink-0 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Audio
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('playlists');
              setCreating(true);
            }}
            style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
            className="inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Playlist
          </button>
        </div>
      </div>

      {/* OVERVIEW DASHBOARD (Matches Reference Screenshots 3 & 4) */}
      {tab === 'overview' && (
        <div className="space-y-8">
          {/* Your Listening Experience Gradient Stat Cards */}
          <section className="flex gap-3.5 overflow-x-auto pb-1 snap-x" aria-label="Your Listening Experience">
            <button
              type="button"
              onClick={() => setTab('recent')}
              className="min-w-[300px] sm:w-[340px] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-xl flex flex-col justify-between min-h-[192px] border border-white/10 transition-transform active:scale-[0.99]"
              style={{
                backgroundImage: 'linear-gradient(135deg, #131B2E 0%, #193A52 60%, #101722 100%)',
              }}
            >
              <div className="flex items-center justify-between gap-3 w-full">
                <span className="text-[11px] font-semibold tracking-[0.14em] text-white/75 uppercase">
                  Your Listening Experience
                </span>
                <WaveTripleGlyph className="w-7 h-5 text-white shrink-0" />
              </div>

              <div className="my-4">
                <p className="font-display text-[36px] font-bold leading-none tabular-nums">
                  {listeningMetrics.totalMinutes.toLocaleString()}
                </p>
                <p className="text-[11px] font-medium tracking-[0.12em] text-white/75 uppercase mt-1.5">
                  Minutes Listened
                </p>
              </div>

              <div className="flex items-end justify-between gap-4 w-full">
                <div className="min-w-0">
                  <p className="text-xs font-bold tracking-[0.12em] text-white truncate">
                    {listeningMetrics.memberLabel}
                  </p>
                  <p className="text-[11px] text-white/70 tabular-nums mt-0.5">
                    {listeningMetrics.playCount.toLocaleString()} {listeningMetrics.playCount === 1 ? 'play' : 'plays'} · All time
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] tracking-[0.12em] text-white/60 uppercase">Member Since</p>
                  <p className="text-sm font-semibold tabular-nums mt-0.5">{listeningMetrics.memberSince}</p>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                if (listeningMetrics.topSong) {
                  playTrack(
                    listeningMetrics.topSong.track,
                    history.map((h) => h.track)
                  );
                } else {
                  setTab('recent');
                }
              }}
              className="min-w-[270px] sm:w-[310px] shrink-0 snap-start rounded-[20px] p-5 text-left text-white shadow-xl flex flex-col justify-between min-h-[192px] border border-white/10 transition-transform active:scale-[0.99]"
              style={{
                backgroundImage: 'linear-gradient(135deg, #1E1730 0%, #32214A 60%, #181822 100%)',
              }}
            >
              <div className="flex items-center justify-between gap-3 w-full">
                <span className="text-[11px] font-semibold tracking-[0.14em] text-white/75 uppercase">
                  Your Listening Experience
                </span>
                <WaveTripleGlyph className="w-7 h-5 text-white shrink-0" />
              </div>

              <div className="my-4">
                <p className="font-display text-2xl font-bold leading-tight line-clamp-2">
                  {listeningMetrics.topSong ? listeningMetrics.topSong.track.title : 'No plays yet'}
                </p>
                <p className="text-[11px] font-medium tracking-[0.12em] text-white/75 uppercase mt-1.5">
                  Top Song
                </p>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-bold tracking-[0.1em] text-white/90 truncate">
                  {listeningMetrics.topSong
                    ? listeningMetrics.topSong.track.artist
                    : 'Start listening to track favorites'}
                </p>
                <p className="text-[11px] text-white/70 tabular-nums mt-0.5">
                  {listeningMetrics.topSong
                    ? `${listeningMetrics.topSong.count} ${listeningMetrics.topSong.count === 1 ? 'play' : 'plays'}`
                    : 'History updates live'}
                </p>
              </div>
            </button>
          </section>

          {/* Hairline-Divided Chevron Rows */}
          <section className="divide-y divide-zinc-900/[0.07] dark:divide-white/[0.08] border-y border-zinc-900/[0.07] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setTab('offline')}
              className="w-full flex items-center justify-between py-3.5 px-1 text-left hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
            >
              <span className="flex items-center gap-3.5 text-zinc-900 dark:text-white">
                <Download className="w-5 h-5" />
                <span className="font-display text-[17px] font-medium">Downloads</span>
              </span>
              <span className="flex items-center gap-2 text-zinc-400">
                {offlineFiles.length > 0 && (
                  <span className="text-xs tabular-nums">{offlineFiles.length}</span>
                )}
                <ChevronRight className="w-5 h-5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('local')}
              className="w-full flex items-center justify-between py-3.5 px-1 text-left hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
            >
              <span className="flex items-center gap-3.5 text-zinc-900 dark:text-white">
                <Folder className="w-5 h-5 fill-current" />
                <span className="font-display text-[17px] font-medium">Local Music</span>
              </span>
              <span className="flex items-center gap-2 text-zinc-400">
                {localFiles.length > 0 && (
                  <span className="text-xs tabular-nums">{localFiles.length}</span>
                )}
                <ChevronRight className="w-5 h-5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('playlists')}
              className="w-full flex items-center justify-between py-3.5 px-1 text-left hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
            >
              <span className="flex items-center gap-3.5 text-zinc-900 dark:text-white">
                <ListMusic className="w-5 h-5" />
                <span className="font-display text-[17px] font-medium">Playlists</span>
              </span>
              <span className="flex items-center gap-2 text-zinc-400">
                {playlists.length > 0 && (
                  <span className="text-xs tabular-nums">{playlists.length}</span>
                )}
                <ChevronRight className="w-5 h-5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSection('settings')}
              className="w-full flex items-center justify-between py-3.5 px-1 text-left hover:bg-zinc-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
            >
              <span className="flex items-center gap-3.5 text-zinc-900 dark:text-white">
                <Radio className="w-5 h-5" />
                <span className="font-display text-[17px] font-medium">Connected Accounts</span>
              </span>
              <ChevronRight className="w-5 h-5 text-zinc-400" />
            </button>
          </section>

          {/* On Device Carousel */}
          <section className="space-y-3">
            <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
              On Device
            </h2>
            <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
              {/* Downloaded / Liked Music Lavender Tile */}
              <button
                type="button"
                onClick={() => setTab('liked')}
                className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
              >
                <div
                  className="aspect-square w-full rounded-2xl flex items-center justify-center shadow-md group-hover:scale-[1.02] transition-transform"
                  style={{
                    backgroundImage: 'linear-gradient(150deg, #9C6BF6 0%, #BF6BE6 58%, #E45CAF 100%)',
                  }}
                >
                  <ThumbsUp className="w-16 h-16 text-white fill-white" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    Liked songs
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                    Saved playlist · {likedTracks.length}
                  </p>
                </div>
              </button>

              {/* Local Device Files Card */}
              <button
                type="button"
                onClick={() => setTab('local')}
                className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
              >
                <div className="aspect-square w-full rounded-2xl overflow-hidden wc-card-surface flex items-center justify-center">
                  {localFiles.length > 0 ? (
                    <CollageArtwork
                      tracks={localFiles.map((f) => f.track)}
                      alt="Local Music"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                      <FolderOpen className="w-9 h-9" />
                      <span className="text-[11px] font-medium">Import Audio</span>
                    </div>
                  )}
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    Local Music
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                    {localFiles.length} {localFiles.length === 1 ? 'track' : 'tracks'}
                  </p>
                </div>
              </button>

              {/* Offline Downloads Card */}
              <button
                type="button"
                onClick={() => setTab('offline')}
                className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
              >
                <div className="aspect-square w-full rounded-2xl overflow-hidden wc-card-surface flex items-center justify-center">
                  {offlineFiles.length > 0 ? (
                    <CollageArtwork
                      tracks={offlineFiles.map((f) => f.track)}
                      alt="Offline Downloads"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-zinc-500 dark:text-zinc-400">
                      <HardDrive className="w-9 h-9" />
                      <span className="text-[11px] font-medium">Offline Cache</span>
                    </div>
                  )}
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    Offline Downloads
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                    {offlineFiles.length} tracks · {formatBytes(storageStats.totalBytes)}
                  </p>
                </div>
              </button>
            </div>
          </section>

          {/* Playlists Horizontal Collage Carousel */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                Playlists
              </h2>
              <button
                type="button"
                onClick={() => setTab('playlists')}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                See all
              </button>
            </div>
            <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    setSelectedPlaylistId(pl.id);
                    setTab('playlists');
                  }}
                  className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
                >
                  <div className="aspect-square w-full rounded-2xl overflow-hidden border border-black/10 dark:border-white/10 group-hover:scale-[1.02] transition-transform">
                    <CollageArtwork
                      tracks={pl.tracks}
                      fallbackSrc={pl.artwork}
                      alt={pl.name}
                    />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                      {pl.name}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                      {(user?.displayName || 'Personal')} · {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                    </p>
                  </div>
                </button>
              ))}

              {/* Auto Liked Music Tile */}
              <button
                type="button"
                onClick={() => setTab('liked')}
                className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
              >
                <div
                  className="aspect-square w-full rounded-2xl flex items-center justify-center shadow-md group-hover:scale-[1.02] transition-transform"
                  style={{
                    backgroundImage: 'linear-gradient(150deg, #9C6BF6 0%, #BF6BE6 58%, #E45CAF 100%)',
                  }}
                >
                  <ThumbsUp className="w-16 h-16 text-white fill-white" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    Liked Music
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                    Auto playlist · {likedTracks.length}
                  </p>
                </div>
              </button>
            </div>
          </section>

          {/* Artists Carousel */}
          {libraryArtists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                  Artists
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('artists')}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  See all
                </button>
              </div>
              <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
                {libraryArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => triggerQuickSearch(artist.name)}
                    className="w-[158px] shrink-0 snap-start text-left space-y-2 group"
                  >
                    <div className="aspect-square w-full rounded-2xl overflow-hidden wc-card-surface group-hover:scale-[1.02] transition-transform">
                      <Artwork
                        src={artist.artwork}
                        alt={artist.name}
                        className="w-full h-full"
                        rounded="rounded-2xl"
                      />
                    </div>
                    <div>
                      <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                        {artist.name}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {artist.trackCount} {artist.trackCount === 1 ? 'song' : 'songs'}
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
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {detailTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== 'playlists') setSelectedPlaylistId(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                  : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <span>{t.label}</span>
              <span className="font-mono tabular-nums opacity-70">{t.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* PLAYLISTS TAB */}
      {tab === 'playlists' && (
        <div className="space-y-6">
          {creating && (
            <form
              onSubmit={handleCreatePlaylist}
              className="rounded-2xl wc-card-surface p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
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
                  className="rounded-xl border border-zinc-900/12 dark:border-white/12 bg-zinc-900/[0.03] dark:bg-white/[0.04] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <input
                  type="text"
                  value={newPlDesc}
                  onChange={(e) => setNewPlDesc(e.target.value)}
                  placeholder="Description (optional)"
                  maxLength={500}
                  className="rounded-xl border border-zinc-900/12 dark:border-white/12 bg-zinc-900/[0.03] dark:bg-white/[0.04] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                  className="rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Save Playlist
                </button>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-xl border border-zinc-900/12 dark:border-white/12 px-4 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {activePlaylist ? (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => setSelectedPlaylistId(null)}
                className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                &larr; All playlists
              </button>

              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-5 rounded-2xl wc-card-surface p-5">
                <div className="w-28 h-28 shrink-0">
                  <CollageArtwork
                    tracks={activePlaylist.tracks}
                    fallbackSrc={activePlaylist.artwork}
                    alt={activePlaylist.name}
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  {editingPl === activePlaylist.id ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full rounded-lg border border-zinc-900/12 dark:border-white/14 bg-zinc-900/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                      />
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Playlist description"
                        className="w-full rounded-lg border border-zinc-900/12 dark:border-white/14 bg-zinc-900/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await renamePlaylist(activePlaylist.id, editName, editDesc);
                            setEditingPl(null);
                          }}
                          style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                          className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPl(null)}
                          className="rounded-lg border border-zinc-900/12 dark:border-white/12 px-3 py-1.5 text-xs text-zinc-500"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        {activePlaylist.name}
                      </h2>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        {activePlaylist.description || 'Custom WaveChord playlist'} ·{' '}
                        <span className="tabular-nums">{activePlaylist.tracks.length} tracks</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        {activePlaylist.tracks[0] && (
                          <button
                            type="button"
                            onClick={() => playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                            style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Play All
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPl(activePlaylist.id);
                            setEditName(activePlaylist.name);
                            setEditDesc(activePlaylist.description);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.06]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePlaylist(activePlaylist.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {activePlaylist.tracks.length === 0 ? (
                <div className="rounded-2xl wc-card-surface p-10 text-center space-y-2">
                  <ListMusic className="w-8 h-8 text-zinc-400 mx-auto" />
                  <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                    This playlist has no tracks yet
                  </p>
                  <p className="text-xs text-zinc-500">
                    Click the + button on any track in Home, Search, or AI Mix to add songs here.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
                  {activePlaylist.tracks.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      index={idx}
                      contextQueue={activePlaylist.tracks}
                      onMoveUp={
                        idx > 0
                          ? () => reorderPlaylistTracks(activePlaylist.id, idx, idx - 1)
                          : undefined
                      }
                      onMoveDown={
                        idx < activePlaylist.tracks.length - 1
                          ? () => reorderPlaylistTracks(activePlaylist.id, idx, idx + 1)
                          : undefined
                      }
                      onRemove={() => removeTrackFromPlaylist(activePlaylist.id, track.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : playlists.length === 0 ? (
            <div className="rounded-2xl wc-card-surface p-12 text-center space-y-3">
              <ListMusic className="w-9 h-9 text-zinc-400 mx-auto" />
              <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                No playlists yet
              </h3>
              <p className="text-sm text-zinc-500 max-w-sm mx-auto">
                Build custom playlists that persist automatically in IndexedDB and sync to Firestore when signed in.
              </p>
              <button
                type="button"
                onClick={() => setCreating(true)}
                style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                Create your first playlist
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(pl.id)}
                  className="group text-left rounded-2xl wc-card-surface p-3.5 space-y-3 hover:border-amber-500/50 transition-colors"
                >
                  <div className="aspect-square w-full overflow-hidden rounded-xl">
                    <CollageArtwork tracks={pl.tracks} fallbackSrc={pl.artwork} alt={pl.name} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {pl.name}
                    </p>
                    <p className="text-xs text-zinc-500 truncate mt-0.5 tabular-nums">
                      {pl.tracks.length} tracks
                      {pl.description ? ` · ${pl.description}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* LIKED SONGS TAB */}
      {tab === 'liked' && (
        <div className="space-y-4">
          {likedTracks.length > 0 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-500 tabular-nums">{likedTracks.length} saved tracks</p>
              <button
                type="button"
                onClick={() => playTrack(likedTracks[0], likedTracks)}
                style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play Liked Songs
              </button>
            </div>
          )}
          {likedTracks.length === 0 ? (
            <div className="rounded-2xl wc-card-surface p-12 text-center space-y-2">
              <Heart className="w-8 h-8 text-zinc-400 mx-auto" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No liked songs yet</p>
              <p className="text-xs text-zinc-500">Tap the star or heart icon on any track to save it here.</p>
            </div>
          ) : (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
              {likedTracks.map((t, idx) => (
                <TrackRow key={t.id} track={t} index={idx} contextQueue={likedTracks} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* RECENTLY PLAYED TAB */}
      {tab === 'recent' && (
        <div className="space-y-4">
          {history.length > 0 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-500 tabular-nums">{history.length} played tracks</p>
              <button
                type="button"
                onClick={clearHistory}
                className="text-xs font-medium text-rose-500 hover:underline"
              >
                Clear listening history
              </button>
            </div>
          )}
          {history.length === 0 ? (
            <div className="rounded-2xl wc-card-surface p-12 text-center space-y-2">
              <History className="w-8 h-8 text-zinc-400 mx-auto" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No listening history yet</p>
              <p className="text-xs text-zinc-500">Tracks you play appear here automatically.</p>
            </div>
          ) : (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
              {history.map(({ track }, idx) => (
                <TrackRow
                  key={`${track.id}_${idx}`}
                  track={track}
                  index={idx}
                  contextQueue={history.map((h) => h.track)}
                />
              ))}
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
            className="rounded-2xl wc-card-surface border-dashed p-8 text-center space-y-3"
          >
            <FolderOpen className="w-8 h-8 text-zinc-400 mx-auto" />
            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Drop local audio files here or browse your device
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Supports MP3, FLAC, WAV, OGG, M4A, AAC · Stored locally in IndexedDB for 100% offline listening with EQ and visualizer
              </p>
            </div>
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <FileAudio className="w-4 h-4" />
              Select Audio Files
            </button>
          </div>

          {localFiles.length > 0 && (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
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
                    className="mr-2 inline-flex items-center gap-1 rounded-lg border border-zinc-900/12 dark:border-white/12 px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08] shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    .LRC
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* OFFLINE LIBRARY TAB */}
      {tab === 'offline' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl wc-card-surface p-4">
            <div className="flex items-center gap-3">
              <HardDrive className="w-5 h-5 text-zinc-400" />
              <div>
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Offline Device Storage
                </p>
                <p className="text-xs text-zinc-500 tabular-nums">
                  {formatBytes(storageStats.totalBytes)} used · {storageStats.offlineCount} downloaded licensed tracks · {storageStats.localCount} local imports
                </p>
              </div>
            </div>
            <p className="text-xs text-zinc-500">
              Only user-uploaded files and explicitly licensed downloadable streams are stored offline.
            </p>
          </div>

          {offlineFiles.length === 0 ? (
            <div className="rounded-2xl wc-card-surface p-10 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No downloaded licensed tracks yet
              </p>
              <p className="text-xs text-zinc-500">
                Tracks on Audius or Jamendo that permit offline downloads display a download button on their row.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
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

      {/* SAVED ALBUMS TAB */}
      {tab === 'albums' && (
        <div>
          {savedAlbums.length === 0 ? (
            <p className="rounded-2xl wc-card-surface p-10 text-center text-sm text-zinc-500">
              No saved albums yet. Bookmark any album from Home or Search.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {savedAlbums.map((album) => (
                <div
                  key={album.id}
                  className="rounded-2xl wc-card-surface p-3 space-y-2.5"
                >
                  <button
                    type="button"
                    onClick={() => triggerQuickSearch(`${album.title} ${album.artist}`)}
                    className="aspect-square w-full overflow-hidden rounded-xl"
                  >
                    <Artwork src={album.artwork} alt={album.title} className="w-full h-full" />
                  </button>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {album.title}
                      </p>
                      <p className="text-xs text-zinc-500 truncate">{album.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSaveAlbum(album)}
                      aria-label="Remove album"
                      className="text-zinc-400 hover:text-rose-500 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FAVORITE ARTISTS TAB */}
      {tab === 'artists' && (
        <div>
          {favoriteArtists.length === 0 ? (
            <p className="rounded-2xl wc-card-surface p-10 text-center text-sm text-zinc-500">
              No favorite artists yet. Follow any artist from Home or Search.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {favoriteArtists.map((artist) => (
                <div
                  key={artist.id}
                  className="flex flex-col items-center text-center gap-2.5 rounded-2xl wc-card-surface p-4"
                >
                  <button
                    type="button"
                    onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                    className="w-20 h-20 rounded-full overflow-hidden"
                  >
                    <Artwork src={artist.artwork} alt={artist.name} className="w-20 h-20" rounded="rounded-full" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                    className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate w-full hover:underline"
                  >
                    {artist.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavoriteArtist(artist)}
                    className="text-xs text-zinc-500 hover:text-rose-500"
                  >
                    Unfollow
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
