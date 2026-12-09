import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Loader2,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { toFastBackdropUrl } from '../lib/colorExtract';
import { TrackRow } from '../components/TrackRow';
import {
  loadCachedCategoryDetail,
  loadCachedPlaylistTracks,
  saveCachedCategoryDetail,
  saveCachedPlaylistTracks,
} from '../lib/exploreCache';
import type {
  ExploreCategoryDetailPayload,
  ExploreCategoryPlaylist,
  Track,
} from '../types/music';

const categoryDetailClientCache = new Map<string, ExploreCategoryDetailPayload>();
const playlistTracksClientCache = new Map<string, { title: string; artwork: string; tracks: Track[] }>();

export const CategoryDetailView: React.FC = () => {
  const {
    selectedCategory,
    navigateBackFromCategory,
    navigateToAlbum,
    playTrack,
    pushToast,
    user,
    setActiveSection,
    setAuthModalOpen,
    setAccountMenuOpen,
    preferences,
  } = useWaveChord();

  const [detail, setDetail] = useState<ExploreCategoryDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [isScrolled, setIsScrolled] = useState(false);

  // Active expanded playlist state
  const [activePlaylist, setActivePlaylist] = useState<ExploreCategoryPlaylist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistLoading, setPlaylistLoading] = useState(false);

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

  useEffect(() => {
    if (!selectedCategory) {
      navigateBackFromCategory();
      return;
    }

    let cancelled = false;
    setActivePlaylist(null);
    setPlaylistTracks([]);

    const cacheKey = `${selectedCategory.id}::${preferences.explicitFilter ? '1' : '0'}`;
    const memCached = categoryDetailClientCache.get(cacheKey);
    if (memCached) {
      setDetail(memCached);
      setLoading(false);
      return;
    }

    const diskCached = loadCachedCategoryDetail(cacheKey);
    if (diskCached) {
      categoryDetailClientCache.set(cacheKey, diskCached.payload);
      setDetail(diskCached.payload);
      setLoading(false);
      if (diskCached.isFresh) {
        return;
      }
    } else {
      setLoading(true);
    }

    const params = new URLSearchParams({
      id: selectedCategory.id,
      title: selectedCategory.title,
      query: selectedCategory.query,
      color: selectedCategory.color,
    });
    if (selectedCategory.artwork) params.set('artwork', selectedCategory.artwork);
    if (selectedCategory.innertubeBrowseId) params.set('browseId', selectedCategory.innertubeBrowseId);
    if (selectedCategory.innertubeParams) params.set('params', selectedCategory.innertubeParams);
    if (selectedCategory.languageHint) params.set('language', selectedCategory.languageHint);
    if (preferences.explicitFilter) params.set('explicitFilter', 'true');

    fetch(`/api/explore/category?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error('Unable to load category');
        return res.json() as Promise<ExploreCategoryDetailPayload>;
      })
      .then((data) => {
        if (cancelled) return;
        categoryDetailClientCache.set(cacheKey, data);
        saveCachedCategoryDetail(cacheKey, data);
        setDetail(data);
      })
      .catch(() => {
        if (!cancelled && !diskCached) {
          pushToast('Could not refresh category catalog right now.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCategory, preferences.explicitFilter, navigateBackFromCategory, pushToast]);

  const openPlaylist = async (pl: ExploreCategoryPlaylist, autoPlayFirst = false) => {
    setActivePlaylist(pl);
    const key = `${pl.provider}:${pl.playlistId}`;
    const memCached = playlistTracksClientCache.get(key);
    if (memCached) {
      setPlaylistTracks(memCached.tracks);
      if (autoPlayFirst && memCached.tracks[0]) {
        void playTrack(memCached.tracks[0], memCached.tracks);
      }
      return;
    }

    const diskCached = loadCachedPlaylistTracks(key);
    if (diskCached && diskCached.isFresh) {
      playlistTracksClientCache.set(key, diskCached.data);
      setPlaylistTracks(diskCached.data.tracks);
      if (autoPlayFirst && diskCached.data.tracks[0]) {
        void playTrack(diskCached.data.tracks[0], diskCached.data.tracks);
      }
      return;
    }

    if (diskCached) {
      setPlaylistTracks(diskCached.data.tracks);
    } else {
      setPlaylistLoading(true);
    }
    try {
      const res = await fetch(
        `/api/explore/playlist?provider=${encodeURIComponent(pl.provider)}&playlistId=${encodeURIComponent(pl.playlistId)}`
      );
      if (!res.ok) throw new Error('Playlist unavailable');
      const data = (await res.json()) as { title: string; artwork: string; tracks: Track[] };
      playlistTracksClientCache.set(key, data);
      saveCachedPlaylistTracks(key, data);
      setPlaylistTracks(data.tracks || []);
      if (autoPlayFirst && data.tracks?.[0]) {
        void playTrack(data.tracks[0], data.tracks);
      }
    } catch {
      if (!diskCached) {
        pushToast('Unable to load tracks for this playlist right now.', 'error');
        setPlaylistTracks([]);
      }
    } finally {
      setPlaylistLoading(false);
    }
  };

  if (!selectedCategory) return null;

  const accentColor = detail?.category?.color || selectedCategory.color || '#C60D15';
  const heroArt = detail?.category?.artwork || selectedCategory.artwork || '';
  const tracks = detail?.tracks || [];
  const albums = detail?.albums || [];
  const sections = detail?.sections || [];

  const handlePlayAll = () => {
    if (tracks.length > 0) {
      void playTrack(tracks[0], tracks);
    } else if (detail?.playlists?.[0]) {
      void openPlaylist(detail.playlists[0], true);
    }
  };

  const handleShufflePlay = () => {
    if (tracks.length === 0) {
      handlePlayAll();
      return;
    }
    const shuffled = [...tracks].sort(() => Math.random() - 0.5);
    void playTrack(shuffled[0], shuffled);
  };

  return (
    <div className="relative bg-white dark:bg-black text-zinc-950 dark:text-white min-h-screen overflow-x-hidden">
      {/* Subtle category-tinted hero backdrop dissolving smoothly into theme canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[340px] overflow-hidden"
      >
        {heroArt && (
          <img
            src={toFastBackdropUrl(heroArt)}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-125 blur-[46px] opacity-28 dark:opacity-40 saturate-150 wc-backdrop-feather-bottom transform-gpu"
          />
        )}
        <div
          className="absolute inset-0 wc-backdrop-feather-bottom opacity-60 dark:opacity-100"
          style={{
            background: `radial-gradient(110% 90% at 22% 10%, ${accentColor}88 0%, ${accentColor}30 48%, transparent 100%)`,
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/10 via-white/55 to-white dark:from-black/25 dark:via-black/45 dark:to-black" />
      </div>

      {/* Progressive transparent top blur surface when scrolling */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      />

      {/* Floating Circular Back Button (top-left) */}
      <button
        type="button"
        onClick={navigateBackFromCategory}
        aria-label="Back to Explore"
        className="fixed z-40 left-4 md:left-[calc(16rem+1.75rem)] w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <AppIcon name="back" className="w-5 h-5 -translate-x-[1px]" />
      </button>

      {/* Floating Circular User Profile Button (top-right) */}
      <button
        type="button"
        onClick={() => setAccountMenuOpen(true)}
        aria-label="Account menu"
        className="fixed z-40 right-4 sm:right-7 lg:right-10 w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        {user?.photoURL ? (
          <img
            src={user.photoURL}
            alt={user.displayName || 'Profile'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <AppIcon name="account" className="w-[18px] h-[18px] text-zinc-900 dark:text-white/90" />
        )}
      </button>

      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 space-y-8 pb-8">
        {/* Category Header */}
        <header
          className="space-y-4"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 68px)' }}
        >
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <span
                className="inline-block w-8 h-1 rounded-full"
                style={{ backgroundColor: accentColor }}
              />
              <h1 className="font-display text-[34px] sm:text-[42px] font-extrabold tracking-[-0.025em] leading-[1.06] text-zinc-950 dark:text-white">
                {selectedCategory.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handlePlayAll}
              disabled={loading && tracks.length === 0}
              className="inline-flex items-center gap-2 rounded-full bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-5 py-2.5 text-sm font-bold shadow-lg active:scale-95 transition-all disabled:opacity-50"
            >
              <AppIcon name="play" className="w-4 h-4" />
              Play
            </button>
            <button
              type="button"
              onClick={handleShufflePlay}
              disabled={loading && tracks.length === 0}
              className="inline-flex items-center gap-2 rounded-full bg-black/[0.06] border border-black/[0.1] text-zinc-950 hover:bg-black/[0.12] dark:bg-white/12 dark:border-white/14 backdrop-blur-md dark:text-white px-5 py-2.5 text-sm font-semibold dark:hover:bg-white/20 active:scale-95 transition-all disabled:opacity-50"
            >
              <AppIcon name="shuffle" className="w-4 h-4" />
              Shuffle
            </button>
          </div>
        </header>

        {/* Inline Expanded Playlist Tracklist when a playlist card is selected */}
        {activePlaylist && (
          <section className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-950/90 border border-black/[0.07] dark:border-white/12 p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Artwork
                  src={activePlaylist.artwork}
                  alt={activePlaylist.title}
                  className="w-14 h-14 shrink-0"
                  rounded="rounded-xl"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                    Playlist
                  </p>
                  <h2 className="font-display text-base sm:text-lg font-bold text-zinc-950 dark:text-white truncate">
                    {activePlaylist.title}
                  </h2>
                  {activePlaylist.subtitle && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">{activePlaylist.subtitle}</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {playlistTracks[0] && (
                  <button
                    type="button"
                    onClick={() => void playTrack(playlistTracks[0], playlistTracks)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-3.5 py-2 text-xs font-bold transition-colors"
                  >
                    <AppIcon name="play" className="w-3.5 h-3.5" />
                    Play All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActivePlaylist(null)}
                  aria-label="Close playlist"
                  className="w-9 h-9 rounded-full bg-black/[0.07] text-zinc-700 hover:bg-black/[0.14] dark:bg-white/10 flex items-center justify-center dark:text-white/80 dark:hover:bg-white/20 transition-colors"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>

            {playlistLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading playlist tracks...
              </div>
            ) : playlistTracks.length > 0 ? (
              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {playlistTracks.slice(0, 25).map((t, idx) => (
                  <TrackRow
                    key={`${t.id}_${idx}`}
                    track={t}
                    index={idx}
                    contextQueue={playlistTracks}
                    compact
                  />
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-xs text-zinc-600 dark:text-zinc-400">
                No playable tracks found in this playlist.
              </p>
            )}
          </section>
        )}

        {loading && !detail ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div className="aspect-square rounded-2xl bg-zinc-200 dark:bg-zinc-900/80 animate-pulse" />
                  <div className="h-3.5 w-3/4 rounded bg-zinc-200 dark:bg-zinc-900/80 animate-pulse" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-14 rounded-xl bg-zinc-200 dark:bg-zinc-900/70 animate-pulse" />
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Curated Category Playlists & Shelves */}
            {sections.map((section) => (
              <section key={section.title} className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <AppIcon name="playlist" className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                  <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
                    {section.title}
                  </h2>
                </div>
                <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
                  {section.playlists.map((pl) => (
                    <div
                      key={pl.id}
                      className="w-[156px] sm:w-[176px] shrink-0 group cursor-pointer"
                    >
                      <div className="relative aspect-square rounded-2xl overflow-hidden bg-zinc-200 dark:bg-zinc-900">
                        <button
                          type="button"
                          onClick={() => void openPlaylist(pl, false)}
                          className="w-full h-full block text-left"
                        >
                          <Artwork
                            src={pl.artwork}
                            alt={pl.title}
                            className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                            rounded="rounded-2xl"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void openPlaylist(pl, true);
                          }}
                          aria-label={`Play ${pl.title}`}
                          className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-black/70 backdrop-blur-md border border-white/20 flex items-center justify-center text-white opacity-95 hover:scale-105 active:scale-95 transition-transform"
                        >
                          <AppIcon name="play" className="w-4 h-4 translate-x-[1px]" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openPlaylist(pl, false)}
                        className="mt-2 text-left w-full"
                      >
                        <p className="text-[13.5px] font-semibold text-zinc-950 dark:text-white truncate">
                          {pl.title}
                        </p>
                        {pl.subtitle && (
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">{pl.subtitle}</p>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ))}

            {/* Top Songs in Category */}
            {tracks.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
                  Songs
                </h2>
                <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950/90 border border-black/[0.06] dark:border-white/[0.08] p-2 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {tracks.slice(0, 24).map((track, idx) => (
                    <TrackRow
                      key={`${track.id}_${idx}`}
                      track={track}
                      index={idx}
                      contextQueue={tracks}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Albums in Category */}
            {albums.length > 0 && (
              <section className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <Disc3 className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                  <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white">
                    Albums
                  </h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                  {albums.map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() =>
                        navigateToAlbum({
                          title: alb.title,
                          artist: alb.artist,
                          artwork: alb.artwork,
                        })
                      }
                      className="text-left group"
                    >
                      <Artwork
                        src={alb.artwork}
                        alt={alb.title}
                        className="w-full aspect-square group-hover:scale-[1.03] transition-transform duration-300"
                        rounded="rounded-2xl"
                      />
                      <p className="mt-2 text-[13px] font-semibold text-zinc-950 dark:text-white truncate">
                        {alb.title}
                      </p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">{alb.artist}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
