import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Music2, Play, Sparkles, UserRound } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { ReplayStoriesOverlay } from '../components/replay/ReplayStoriesOverlay';
import { ReplayCardLogo } from '../components/replay/ReplayBrandMark';
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';
import {
  computeReplayMetrics,
  upgradeArtistOrAlbumArtworkUrl,
  type ReplayTimeRange,
} from '../lib/replayStats';

const TIME_RANGES: Array<{ id: ReplayTimeRange; label: string }> = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'lifetime', label: 'Lifetime' },
];

// Session-scoped cache for authentic artist portraits fetched via /api/artist
const artistPortraitCache = new Map<string, string>();

export const ReplayDetailView: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    user,
    setAccountMenuOpen,
    listeningStats,
    history,
    likedTracks,
    localFiles,
    offlineFiles,
    favoriteArtists,
    savedAlbums,
    ytMusicLibrary,
    playTrack,
    navigateToArtist,
    navigateToAlbum,
  } = useWaveChord();

  const [timeRange, setTimeRange] = useState<ReplayTimeRange>('lifetime');
  const [showAllSongs, setShowAllSongs] = useState(false);
  const [showAllArtists, setShowAllArtists] = useState(false);
  const [showAllAlbums, setShowAllAlbums] = useState(false);
  const [resolvedArtistArtworks, setResolvedArtistArtworks] = useState<Record<string, string>>({});
  const [isScrolled, setIsScrolled] = useState(false);
  const [storiesOpen, setStoriesOpen] = useState(false);
  const savedScrollYRef = useRef(0);

  // Scroll to top when opening Replay Details
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    setShowAllSongs(false);
    setShowAllArtists(false);
    setShowAllAlbums(false);
  }, [timeRange]);

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 12;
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

  const memberMetadata = useMemo(() => {
    const createdMs = user?.metadata?.creationTime ? Date.parse(user.metadata.creationTime) : Date.now();
    const dt = Number.isFinite(createdMs) ? new Date(createdMs) : new Date();
    const memberSince = `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(-2)}`;
    const memberLabel = (user?.displayName || 'WAVECHORD LISTENER').toUpperCase();
    return { memberLabel, memberSince };
  }, [user]);

  const combinedFavoriteArtists = useMemo(() => {
    const followed = Array.isArray(ytMusicLibrary?.followedArtists) ? ytMusicLibrary.followedArtists : [];
    return [...favoriteArtists, ...followed];
  }, [favoriteArtists, ytMusicLibrary?.followedArtists]);

  const metrics = useMemo(
    () =>
      computeReplayMetrics({
        timeRange,
        listeningStats,
        history,
        likedTracks,
        localTracks: localFiles.map((f) => f.track),
        offlineTracks: offlineFiles.map((f) => f.track),
        favoriteArtists: combinedFavoriteArtists,
        savedAlbums,
        memberLabel: memberMetadata.memberLabel,
        memberSince: memberMetadata.memberSince,
      }),
    [
      timeRange,
      listeningStats,
      history,
      likedTracks,
      localFiles,
      offlineFiles,
      combinedFavoriteArtists,
      savedAlbums,
      memberMetadata,
    ]
  );

  // Build lookup set of verified library artist portraits so we only query missing ones
  const knownArtistPortraitKeys = useMemo(() => {
    const map = new Map<string, string>();
    for (const art of combinedFavoriteArtists) {
      const key = String(art?.name || '').trim().toLowerCase();
      if (key && art.artwork) {
        map.set(key, upgradeArtistOrAlbumArtworkUrl(art.artwork));
      }
    }
    return map;
  }, [combinedFavoriteArtists]);

  // Lazily resolve authentic circular artist portraits for top ranked artists
  useEffect(() => {
    let cancelled = false;
    const candidates = metrics.topArtists.slice(0, showAllArtists ? 20 : 10);
    const missing = candidates.filter((artist) => {
      const key = artist.name.toLowerCase();
      if (knownArtistPortraitKeys.has(key)) return false;
      if (artistPortraitCache.has(key)) return false;
      return !resolvedArtistArtworks[key];
    });

    if (missing.length === 0) return;

    (async () => {
      for (const artist of missing) {
        if (cancelled) return;
        const key = artist.name.toLowerCase();
        try {
          const res = await fetch(`/api/artist?${new URLSearchParams({ name: artist.name }).toString()}`);
          if (!res.ok) continue;
          const data = (await res.json()) as {
            artist?: { name?: string; artwork?: string };
          };
          const resolvedName = String(data?.artist?.name || '').trim().toLowerCase();
          const rawArt = String(data?.artist?.artwork || '').trim();
          if (!rawArt) continue;
          // Guard against mismatched artist name returns
          if (
            resolvedName &&
            resolvedName !== key &&
            !resolvedName.includes(key) &&
            !key.includes(resolvedName)
          ) {
            continue;
          }
          const upgraded = upgradeArtistOrAlbumArtworkUrl(rawArt);
          artistPortraitCache.set(key, upgraded);
          if (!cancelled) {
            setResolvedArtistArtworks((prev) =>
              prev[key] === upgraded ? prev : { ...prev, [key]: upgraded }
            );
          }
        } catch {
          // Non-fatal: artist keeps its own top track artwork fallback
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [metrics.topArtists, showAllArtists, knownArtistPortraitKeys, resolvedArtistArtworks]);

  const topSongTracks = useMemo(() => metrics.topSongs.map((item) => item.track), [metrics.topSongs]);
  const topSong = metrics.topSongs[0] || null;
  const topArtist = metrics.topArtists[0] || null;
  const topAlbum = metrics.topAlbums[0] || null;

  const displayedSongs = showAllSongs ? metrics.topSongs : metrics.topSongs.slice(0, 10);
  const displayedArtists = showAllArtists ? metrics.topArtists : metrics.topArtists.slice(0, 10);
  const displayedAlbums = showAllAlbums ? metrics.topAlbums : metrics.topAlbums.slice(0, 10);

  const resolveArtistArtwork = useCallback(
    (artistName: string, fallback?: string): string | undefined => {
      const key = artistName.trim().toLowerCase();
      return (
        knownArtistPortraitKeys.get(key) ||
        resolvedArtistArtworks[key] ||
        artistPortraitCache.get(key) ||
        fallback
      );
    },
    [knownArtistPortraitKeys, resolvedArtistArtworks]
  );

  const handleOpenReplayStories = useCallback(() => {
    savedScrollYRef.current = window.scrollY || window.pageYOffset || 0;
    setStoriesOpen(true);
  }, []);

  const handleCloseReplayStories = useCallback(() => {
    setStoriesOpen(false);
    const y = savedScrollYRef.current;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: 'auto' });
    });
  }, []);

  const handlePlayTopSongsPlaylist = () => {
    if (topSongTracks.length === 0) return;
    playTrack(topSongTracks[0], topSongTracks);
  };

  return (
    <div className="relative wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
      {/* Atmospheric top gradient backdrop inspired by Replay aesthetic */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[440px] dark:opacity-100 opacity-35"
        style={{
          backgroundImage:
            'radial-gradient(110% 80% at 50% -10%, rgba(30, 88, 128, 0.55) 0%, rgba(16, 36, 56, 0.35) 52%, transparent 100%)',
        }}
      />

      {/* Scrolled sticky blur strip */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      />

      {/* Top Navigation Bar: Circular Back Button + Circular Profile Avatar */}
      <div
        className="fixed top-0 inset-x-0 md:left-64 z-40 pointer-events-none flex items-center justify-between px-5 sm:px-7 lg:px-10"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Library"
          className="pointer-events-auto w-10 h-10 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white transition-transform active:scale-95"
        >
          <AppIcon name="back" className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setAccountMenuOpen(true)}
          aria-label="Account menu"
          className="pointer-events-auto w-10 h-10 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden transition-transform active:scale-95"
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

      {/* Scrollable Replay Content */}
      <div
        className="relative z-10 w-full max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 space-y-6 pb-[calc(176px+env(safe-area-inset-bottom,0px))] md:pb-28"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      >
        {/* Replay Heading & Timeframe Subtitle */}
        <header className="space-y-1">
          <h1 className="font-display text-[38px] sm:text-[42px] font-extrabold tracking-[-0.03em] leading-[1.04] text-zinc-950 dark:text-white">
            Replay
          </h1>
          <p className="text-[15px] font-medium text-zinc-600 dark:text-zinc-400">
            {metrics.rangeSubtitle}
          </p>
        </header>

        {/* Segmented Time Filter: Weekly | Monthly | Yearly | Lifetime */}
        <div
          role="tablist"
          aria-label="Replay timeframe"
          className="grid grid-cols-4 items-center rounded-full p-1 bg-black/[0.07] dark:bg-white/[0.11] backdrop-blur-xl ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.12] max-w-xl"
        >
          {TIME_RANGES.map((item) => {
            const active = timeRange === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTimeRange(item.id)}
                className={`py-2 px-2 rounded-full text-[13px] transition-all truncate ${
                  active
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold shadow-sm'
                    : 'text-zinc-700 hover:text-zinc-950 dark:text-white/75 dark:hover:text-white font-medium'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Replay Experience Summary Cards Carousel */}
        <section
          aria-label="Your listening experience summary cards"
          className="flex gap-4 overflow-x-auto pb-1 no-scrollbar snap-x -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0"
        >
          {/* Card 1: Minutes Listened */}
          <button
            type="button"
            onClick={handleOpenReplayStories}
            aria-label={`Play Replay Stories for ${metrics.rangeSubtitle}: ${metrics.totalMinutes.toLocaleString()} minutes listened, ${metrics.playCount.toLocaleString()} plays`}
            className="w-[78vw] sm:w-[320px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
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
                {metrics.totalMinutes.toLocaleString()}
              </p>
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                MINUTES LISTENED
              </p>
            </div>

            <div className="flex items-end justify-between gap-3 w-full pt-2">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                  {metrics.memberLabel}
                </p>
                <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                  {metrics.playCount.toLocaleString()} plays · {metrics.rangeSubtitle}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                <p className="text-xs font-semibold tabular-nums mt-0.5">{metrics.memberSince}</p>
              </div>
            </div>
          </button>

          {/* Card 2: Top Song */}
          <button
            type="button"
            disabled={!topSong}
            onClick={() => topSong && playTrack(topSong.track, topSongTracks)}
            className="w-[78vw] sm:w-[320px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985] disabled:opacity-90"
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

            <div className="my-auto">
              <p className="font-display text-xl sm:text-2xl font-bold leading-tight line-clamp-2">
                {topSong ? topSong.track.title : 'No plays yet'}
              </p>
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                TOP SONG
              </p>
            </div>

            <div className="flex items-end justify-between gap-3 w-full pt-2">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                  {topSong ? topSong.track.artist : metrics.memberLabel}
                </p>
                <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                  {topSong
                    ? `${topSong.durationLabel} · ${topSong.plays} ${topSong.plays === 1 ? 'play' : 'plays'}`
                    : 'Play music to track stats'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                <p className="text-xs font-semibold tabular-nums mt-0.5">{metrics.memberSince}</p>
              </div>
            </div>
          </button>

          {/* Card 3: Top Artist */}
          <button
            type="button"
            disabled={!topArtist}
            onClick={() => {
              if (!topArtist) return;
              const key = topArtist.name.toLowerCase();
              const art =
                knownArtistPortraitKeys.get(key) ||
                resolvedArtistArtworks[key] ||
                artistPortraitCache.get(key) ||
                topArtist.artwork;
              navigateToArtist({ name: topArtist.name, artwork: art });
            }}
            className="w-[78vw] sm:w-[320px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985] disabled:opacity-90"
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

            <div className="my-auto">
              <p className="font-display text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                {topArtist ? topArtist.name : 'Discover artists'}
              </p>
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                TOP ARTIST
              </p>
            </div>

            <div className="flex items-end justify-between gap-3 w-full pt-2">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                  {metrics.memberLabel}
                </p>
                <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                  {topArtist
                    ? `${topArtist.durationLabel} · ${topArtist.plays} ${topArtist.plays === 1 ? 'play' : 'plays'}`
                    : '0m · 0 plays'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                <p className="text-xs font-semibold tabular-nums mt-0.5">{metrics.memberSince}</p>
              </div>
            </div>
          </button>

          {/* Card 4: Top Album */}
          <button
            type="button"
            disabled={!topAlbum}
            onClick={() => {
              if (!topAlbum) return;
              navigateToAlbum({
                title: topAlbum.title,
                artist: topAlbum.artist,
                artwork: topAlbum.artwork,
              });
            }}
            className="w-[78vw] sm:w-[320px] aspect-[1.6/1] shrink-0 snap-start rounded-[22px] p-5 text-left text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.45)] flex flex-col justify-between ring-1 ring-inset ring-white/18 transition-transform active:scale-[0.985] disabled:opacity-90"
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

            <div className="my-auto">
              <p className="font-display text-2xl sm:text-3xl font-extrabold leading-tight truncate">
                {topAlbum ? topAlbum.title : 'Explore albums'}
              </p>
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-white/75 uppercase mt-1.5">
                TOP ALBUM
              </p>
            </div>

            <div className="flex items-end justify-between gap-3 w-full pt-2">
              <div className="min-w-0">
                <p className="font-mono text-[11px] font-bold tracking-[0.1em] text-white truncate">
                  {metrics.memberLabel}
                </p>
                <p className="text-[11px] text-white/75 tabular-nums mt-0.5">
                  {topAlbum ? `${topAlbum.artist} · ${topAlbum.durationLabel}` : 'No album history yet'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[9.5px] tracking-[0.12em] text-white/60 uppercase">MEMBER SINCE</p>
                <p className="text-xs font-semibold tabular-nums mt-0.5">{metrics.memberSince}</p>
              </div>
            </div>
          </button>
        </section>

        {/* Full-Width "Play your Replay" Action Row -> Opens Full-Screen Replay Stories */}
        <button
          type="button"
          onClick={handleOpenReplayStories}
          className="w-full flex items-center justify-between rounded-[20px] wc-glass-group px-4 py-3.5 text-left transition-all hover:bg-black/[0.04] dark:hover:bg-white/[0.08] active:scale-[0.99] group"
        >
          <span className="flex items-center gap-3.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-zinc-950/10 dark:bg-white/10 flex items-center justify-center shrink-0">
              <Play className="w-4 h-4 fill-current text-zinc-950 dark:text-white ml-0.5" />
            </span>
            <span className="font-display text-[16px] font-semibold text-zinc-950 dark:text-white truncate">
              Play your Replay
            </span>
          </span>
          <AppIcon
            name="forward"
            className="w-5 h-5 text-zinc-500 dark:text-zinc-400 group-hover:translate-x-0.5 transition-transform shrink-0"
          />
        </button>

        {/* Honest Telemetry Notice when a selected period lacks duration buckets */}
        {metrics.missingTrackingNotice && (
          <div className="rounded-[20px] wc-glass-group px-4 py-3.5 flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
              {metrics.missingTrackingNotice}
            </p>
          </div>
        )}

        {/* Ranked Sections Grid: Single column on mobile, clean 2-column grid on desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-10 pt-2">
          {/* 1. TOP SONGS */}
          <section aria-label="Top songs" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Top songs
              </h2>
              <div className="flex items-center gap-3">
                {topSongTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={handlePlayTopSongsPlaylist}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white whitespace-nowrap"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    Play all
                  </button>
                )}
                {metrics.topSongs.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSongs((prev) => !prev)}
                    className="text-xs font-semibold text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white whitespace-nowrap"
                  >
                    {showAllSongs ? 'Show top 10' : `Show all (${metrics.topSongs.length})`}
                  </button>
                )}
              </div>
            </div>

            {displayedSongs.length === 0 ? (
              <div className="rounded-[20px] wc-glass-group p-6 flex items-center gap-3 text-zinc-600 dark:text-zinc-400">
                <Music2 className="w-5 h-5 shrink-0 opacity-75" />
                <p className="text-xs">No song listening duration recorded in this period yet.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {displayedSongs.map((item) => (
                  <button
                    key={`${item.track.id}_${item.rank}`}
                    type="button"
                    onClick={() => playTrack(item.track, topSongTracks)}
                    className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-2xl text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors active:scale-[0.99]"
                  >
                    <span
                      className={`w-6 text-center font-display text-[15px] font-bold tabular-nums shrink-0 ${
                        item.rank === 1
                          ? 'text-[#ff3b5c]'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {item.rank}
                    </span>

                    <Artwork
                      src={getBestArtworkUrl(item.track)}
                      fallbackUrls={getBestArtworkCandidates(item.track)}
                      alt={item.track.title}
                      className="w-[50px] h-[50px] shrink-0"
                      rounded="rounded-[10px]"
                      iconSize={20}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white truncate">
                        {item.track.title}
                      </p>
                      <p className="text-[13px] text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                        {item.track.artist} · {item.durationLabel}
                      </p>
                    </div>

                    <span className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0 pl-2">
                      {item.plays}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2. TOP ARTISTS */}
          <section aria-label="Top artists" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Top artists
              </h2>
              {metrics.topArtists.length > 10 && (
                <button
                  type="button"
                  onClick={() => setShowAllArtists((prev) => !prev)}
                  className="text-xs font-semibold text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  {showAllArtists ? 'Show top 10' : `Show all (${metrics.topArtists.length})`}
                </button>
              )}
            </div>

            {displayedArtists.length === 0 ? (
              <div className="rounded-[20px] wc-glass-group p-6 flex items-center gap-3 text-zinc-600 dark:text-zinc-400">
                <UserRound className="w-5 h-5 shrink-0 opacity-75" />
                <p className="text-xs">No artist listening duration recorded in this period yet.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {displayedArtists.map((item) => {
                  const key = item.name.toLowerCase();
                  const artistArtwork =
                    knownArtistPortraitKeys.get(key) ||
                    resolvedArtistArtworks[key] ||
                    artistPortraitCache.get(key) ||
                    item.artwork;
                  return (
                    <button
                      key={`${item.name}_${item.rank}`}
                      type="button"
                      onClick={() =>
                        navigateToArtist({
                          name: item.name,
                          artwork: artistArtwork,
                        })
                      }
                      className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-2xl text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors active:scale-[0.99]"
                    >
                      <span
                        className={`w-6 text-center font-display text-[15px] font-bold tabular-nums shrink-0 ${
                          item.rank === 1
                            ? 'text-[#ff3b5c]'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {item.rank}
                      </span>

                      <Artwork
                        src={artistArtwork}
                        fallbackUrls={item.artwork ? [item.artwork] : undefined}
                        alt={item.name}
                        className="w-[50px] h-[50px] shrink-0"
                        rounded="rounded-full"
                        iconSize={20}
                      />

                      <div className="min-w-0 flex-1">
                        <p className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white truncate">
                          {item.name}
                        </p>
                        <p className="text-[13px] text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                          {item.durationLabel}
                        </p>
                      </div>

                      <span className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0 pl-2">
                        {item.plays}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. TOP ALBUMS */}
          <section aria-label="Top albums" className="space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Top albums
              </h2>
              {metrics.topAlbums.length > 10 && (
                <button
                  type="button"
                  onClick={() => setShowAllAlbums((prev) => !prev)}
                  className="text-xs font-semibold text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  {showAllAlbums ? 'Show top 10' : `Show all (${metrics.topAlbums.length})`}
                </button>
              )}
            </div>

            {displayedAlbums.length === 0 ? (
              <div className="rounded-[20px] wc-glass-group p-6 flex items-center gap-3 text-zinc-600 dark:text-zinc-400">
                <Disc3 className="w-5 h-5 shrink-0 opacity-75" />
                <p className="text-xs">No album listening duration recorded in this period yet.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {displayedAlbums.map((item) => (
                  <button
                    key={`${item.title}_${item.rank}`}
                    type="button"
                    onClick={() =>
                      navigateToAlbum({
                        title: item.title,
                        artist: item.artist,
                        artwork: item.artwork,
                      })
                    }
                    className="w-full flex items-center gap-3 py-2 px-1.5 -mx-1.5 rounded-2xl text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors active:scale-[0.99]"
                  >
                    <span
                      className={`w-6 text-center font-display text-[15px] font-bold tabular-nums shrink-0 ${
                        item.rank === 1
                          ? 'text-[#ff3b5c]'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {item.rank}
                    </span>

                    <Artwork
                      src={item.artwork}
                      alt={item.title}
                      className="w-[50px] h-[50px] shrink-0"
                      rounded="rounded-[10px]"
                      iconSize={20}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[13px] text-zinc-600 dark:text-zinc-400 truncate tabular-nums mt-0.5">
                        {item.artist} · {item.durationLabel}
                      </p>
                    </div>

                    <span className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0 pl-2">
                      {item.plays}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 4. TOP GENRES */}
          <section aria-label="Top genres" className="space-y-3 min-w-0">
            <h2 className="font-display text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Top genres
            </h2>

            {metrics.topGenres.length === 0 ? (
              <div className="rounded-[20px] wc-glass-group p-6 flex items-start gap-3 text-zinc-600 dark:text-zinc-400">
                <Disc3 className="w-5 h-5 shrink-0 opacity-75 mt-0.5" />
                <p className="text-xs leading-relaxed">
                  {metrics.genreMissingNotice ||
                    'No genre listening duration recorded in this period yet.'}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {metrics.topGenres.map((item) => (
                  <div
                    key={`${item.genre}_${item.rank}`}
                    className="w-full flex items-center gap-3 py-2.5 px-1.5 -mx-1.5 rounded-2xl"
                  >
                    <span
                      className={`w-6 text-center font-display text-[15px] font-bold tabular-nums shrink-0 ${
                        item.rank === 1
                          ? 'text-[#ff3b5c]'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {item.rank}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[15px] font-semibold text-zinc-950 dark:text-white truncate">
                        {item.genre}
                      </p>
                    </div>

                    <span className="text-[13px] font-medium text-zinc-600 dark:text-zinc-400 tabular-nums shrink-0">
                      {item.durationLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <ReplayStoriesOverlay
        isOpen={storiesOpen}
        onClose={handleCloseReplayStories}
        metrics={metrics}
        artistArtworkResolver={resolveArtistArtwork}
      />
    </div>
  );
};
