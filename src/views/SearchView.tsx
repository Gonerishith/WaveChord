import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Bookmark,
  ListMusic,
  Loader2,
  UserPlus,
  Video,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { searchYtmSongsOnDevice } from '../services/ytmClient';
import type { SearchPlaylistSummary, SearchResponsePayload, Track } from '../types/music';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';

type SearchScope = 'catalog' | 'library' | 'sources';

const CATALOG_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'remixes', label: 'Remixes' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'videos', label: 'Videos' },
] as const;

const clientSearchCache = new Map<string, SearchResponsePayload>();
const MAX_CLIENT_SEARCH_CACHE = 60;

function setClientCachedSearch(key: string, data: SearchResponsePayload): void {
  if (clientSearchCache.has(key)) {
    clientSearchCache.delete(key);
  } else if (clientSearchCache.size >= MAX_CLIENT_SEARCH_CACHE) {
    const oldestKey = clientSearchCache.keys().next().value;
    if (oldestKey) clientSearchCache.delete(oldestKey);
  }
  clientSearchCache.set(key, data);
}

const LANGUAGES = ['All', 'Telugu', 'Hindi', 'Tamil', 'Malayalam', 'Kannada', 'English', 'Punjabi', 'Korean'];

const QUICK_GENRES = [
  'Telugu Melody',
  'Lo-Fi Beats',
  'Hindi Acoustic',
  'Synthwave',
  'Tamil Classical',
  'K-Pop Dance',
  'Indie Rock',
  'Punjabi Pop',
  'Ambient Piano',
  'Deep Focus',
];

export const SearchView: React.FC = () => {
  const {
    user,
    setActiveSection,
    setAuthModalOpen,
    setAccountMenuOpen,
    quickSearchQuery,
    recentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    preferences,
    providerStatuses,
    likedTracks,
    playlists,
    localFiles,
    offlineFiles,
    history,
    isAlbumSaved,
    toggleSaveAlbum,
    isArtistFavorited,
    toggleFavoriteArtist,
    setSelectedPlaylistId,
    navigateToArtist,
    navigateToAlbum,
    playTrack,
    pushToast,
  } = useWaveChord();

  const [scope, setScope] = useState<SearchScope>('catalog');
  const [query, setQuery] = useState(quickSearchQuery || '');
  const [filter, setFilter] = useState<string>('all');
  const [language, setLanguage] = useState<string>('All');
  const [isSubmitted, setIsSubmitted] = useState<boolean>(Boolean(quickSearchQuery));
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResponsePayload | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (quickSearchQuery) {
      setQuery(quickSearchQuery);
      setIsSubmitted(true);
      setPage(1);
      setScope('catalog');
    }
  }, [quickSearchQuery]);

  const submitSearchQuery = (targetQuery?: string) => {
    const nextQ = (targetQuery !== undefined ? targetQuery : query).trim();
    if (targetQuery !== undefined) {
      setQuery(targetQuery);
    }
    if (!nextQ) return;
    setIsSubmitted(true);
    setPage(1);
    addRecentSearch(nextQ);
    inputRef.current?.blur();
  };

  const handleOpenCatalogPlaylist = async (pl: SearchPlaylistSummary) => {
    if (loadingPlaylistId) return;
    setLoadingPlaylistId(pl.id);
    try {
      const res = await fetch(
        `/api/explore/playlist?provider=${encodeURIComponent(pl.provider || 'youtube')}&playlistId=${encodeURIComponent(pl.playlistId)}`
      );
      if (!res.ok) throw new Error('Unable to load playlist');
      const data = (await res.json()) as { title: string; artwork: string; tracks: Track[] };
      if (Array.isArray(data.tracks) && data.tracks.length > 0) {
        await playTrack(data.tracks[0], data.tracks);
      } else {
        pushToast('No playable songs found in this playlist.', 'info');
      }
    } catch {
      pushToast('Unable to open this playlist right now.', 'error');
    } finally {
      setLoadingPlaylistId(null);
    }
  };

  // Debounced real-time provider catalog search with AbortController & client cache
  useEffect(() => {
    if (scope !== 'catalog') return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setError(null);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const cacheKey = `${trimmed.toLowerCase()}::${filter}::${language}::${Boolean(preferences.explicitFilter)}::${page}`;
    const cached = clientSearchCache.get(cacheKey);
    if (cached) {
      setResults(cached);
      setError(null);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const controller = new AbortController();
    const delayMs = page > 1 || isSubmitted ? 40 : 240;

    const timer = window.setTimeout(async () => {
      if (page > 1) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          filter,
          language,
          explicitFilter: preferences.explicitFilter ? 'true' : 'false',
          page: String(page),
          limit: '24',
        });
        const [res, onDeviceYtmSongs] = await Promise.all([
          fetch(`/api/search?${params.toString()}`, {
            signal: controller.signal,
          }),
          page === 1 && (filter === 'all' || filter === 'songs')
            ? searchYtmSongsOnDevice(trimmed, 10).catch(() => [])
            : Promise.resolve([] as Track[]),
        ]);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Search failed.');
        }
        const payload = data as SearchResponsePayload;
        if (onDeviceYtmSongs.length > 0) {
          const seenKeys = new Set(
            payload.tracks.map(
              (t) => t.videoId || `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`
            )
          );
          const uniqueDeviceTracks = onDeviceYtmSongs.filter((t) => {
            const key = t.videoId || `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
            if (seenKeys.has(key)) return false;
            seenKeys.add(key);
            return true;
          });
          if (uniqueDeviceTracks.length > 0) {
            payload.tracks = [...uniqueDeviceTracks, ...payload.tracks];
          }
        }
        setClientCachedSearch(cacheKey, payload);
        setResults(payload);
        if (page === 1) {
          addRecentSearch(trimmed);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setError(err?.message || 'Unable to reach search providers.');
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, filter, language, preferences.explicitFilter, scope, page, isSubmitted, user?.uid]);

  // Real-time Library filtering
  const libraryMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allPersonalTracks = [
      ...likedTracks,
      ...localFiles.map((f) => f.track),
      ...offlineFiles.map((f) => f.track),
      ...history.map((h) => h.track),
    ].filter((t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx);

    const matchedTracks = !q
      ? allPersonalTracks.slice(0, 20)
      : allPersonalTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q)
        );

    const matchedPlaylists = !q
      ? playlists
      : playlists.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.tracks.some((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
        );

    return { tracks: matchedTracks, playlists: matchedPlaylists };
  }, [query, likedTracks, localFiles, offlineFiles, history, playlists]);

  // Match artwork for recent searches if a track in history/liked matches
  const recentArtworkFor = (term: string): { artwork?: string; subtitle: string } => {
    const lower = term.toLowerCase();
    const hit = [...history.map((h) => h.track), ...likedTracks].find(
      (t) => t.title.toLowerCase().includes(lower) || t.artist.toLowerCase().includes(lower)
    );
    return {
      artwork: hit?.artwork,
      subtitle: hit ? `${hit.artist}${hit.album ? ` · ${hit.album}` : ''}` : 'Recent search',
    };
  };

  const isSearching = query.trim().length > 0;

  return (
    <div className="space-y-4 wc-dock-clearance pb-28 pt-2 px-4 max-w-4xl mx-auto w-full bg-white dark:bg-black text-zinc-950 dark:text-white min-h-screen">
      {/* Top Search Bar + Profile Ring */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <AppIcon name="search" className="w-4 h-4 text-zinc-500 dark:text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsSubmitted(false);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitSearchQuery();
              }
            }}
            placeholder="Artists, Songs, Lyrics and More"
            aria-label="Artists, Songs, Lyrics and More"
            className="w-full h-12 rounded-full bg-[#f4f4f7] dark:bg-zinc-900/90 border border-black/[0.08] dark:border-white/10 backdrop-blur-2xl pl-11 pr-11 text-[15px] text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-black/25 dark:focus:border-white/30 transition-all shadow-sm dark:shadow-lg"
            autoFocus
          />
          {loading ? (
            <Loader2 className="w-4 h-4 text-zinc-500 dark:text-zinc-300 animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setIsSubmitted(false);
                  setPage(1);
                }}
                aria-label="Clear search"
                className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => setAccountMenuOpen(true)}
          aria-label="Account menu"
          className="w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden shrink-0"
        >
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Profile'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <AppIcon name="account" className="w-[18px] h-[18px]" />
          )}
        </button>
      </div>

      {/* 3-Segment Capsule Switcher (Hidden during active search suggestion state, matching BitChord reference) */}
      {!isSearching && (
        <div
          role="tablist"
          aria-label="Search scope"
          className="grid grid-cols-3 rounded-full bg-[#f4f4f7] dark:bg-zinc-900/90 border border-black/[0.07] dark:border-white/10 backdrop-blur-2xl p-1"
        >
          {(
            [
              { id: 'catalog', label: 'YouTube' },
              { id: 'library', label: 'Library' },
              { id: 'sources', label: 'Addons' },
            ] as const
          ).map((seg) => {
            const active = scope === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScope(seg.id)}
                className={`py-2.5 rounded-full text-xs font-bold tracking-wide transition-all whitespace-nowrap ${
                  active
                    ? 'bg-white text-zinc-950 shadow-sm dark:bg-white/15 dark:text-white dark:shadow-md'
                    : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
                }`}
              >
                {seg.label}
              </button>
            );
          })}
        </div>
      )}

      {/* SCOPE 1: CATALOG */}
      {scope === 'catalog' && (
        <>
          {/* Filter Bar (shown when querying) */}
          {isSearching && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {CATALOG_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setFilter(f.id);
                      setPage(1);
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      filter === f.id
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-black font-bold'
                        : 'bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09] hover:text-zinc-950 dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.12] dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {results?.providerErrors && results.providerErrors.length > 0 && (
            <div className="space-y-2">
              {results.providerErrors.map((pe, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>{pe.provider}:</strong> {pe.message}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Empty Query: Recent searches vertical list with thumbnails & individual X remove */}
          {!isSearching && (
            <div className="space-y-6 pt-2">
              {recentSearches.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[17px] font-bold tracking-tight text-zinc-950 dark:text-white">
                      Recent searches
                    </h2>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-sm font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white px-2 py-1 transition-colors"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {recentSearches.map((item) => {
                      const meta = recentArtworkFor(item);
                      return (
                        <div key={item} className="flex items-center gap-3 py-2.5 group">
                          <button
                            type="button"
                            onClick={() => submitSearchQuery(item)}
                            className="flex items-center gap-3.5 flex-1 min-w-0 text-left"
                          >
                            <Artwork
                              src={meta.artwork}
                              alt={item}
                              className="w-12 h-12 shrink-0"
                              rounded="rounded-lg"
                              iconSize={18}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[15px] font-semibold text-zinc-950 dark:text-white truncate">
                                {item}
                              </p>
                              <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                                {meta.subtitle}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRecentSearch(item)}
                            aria-label={`Remove ${item} from recent searches`}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white shrink-0 transition-colors"
                          >
                            <AppIcon name="close" className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-3 pt-2">
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                    Explore genres &amp; worldwide scenes
                  </h2>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Discover Indian regional hits, global pop, soundtracks, and independent releases.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {QUICK_GENRES.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => submitSearchQuery(genre)}
                      className="rounded-xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 px-4 py-3.5 text-left text-sm font-semibold text-zinc-900 dark:text-zinc-100 hover:border-black/20 dark:hover:border-white/30 hover:bg-[#eaecef] dark:hover:bg-zinc-900 transition-all shadow-sm"
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Active Query: Live Suggestions (while typing) & Direct Results */}
          {isSearching && (
            <div className="space-y-6 pt-1">
              {/* Live Query Suggestions — shown while typing, hidden once submitted so complete song results appear directly at the top */}
              {!isSubmitted &&
                (filter === 'all' || filter === 'songs' || filter === 'remixes') &&
                results?.suggestions &&
                results.suggestions.length > 0 && (
                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                    {results.suggestions.slice(0, 4).map((s) => (
                      <div key={s} className="flex items-center justify-between py-3 group">
                        <button
                          type="button"
                          onClick={() => submitSearchQuery(s)}
                          className="flex items-center gap-3.5 flex-1 min-w-0 text-left"
                        >
                          <AppIcon name="search" className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                          <span className="text-[15px] font-medium text-zinc-950 dark:text-white truncate flex-1">
                            {s}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuery(s);
                            setIsSubmitted(false);
                            setPage(1);
                            inputRef.current?.focus();
                          }}
                          aria-label={`Fill query ${s}`}
                          className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white shrink-0 transition-colors"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

              {/* Direct Music Results (All, Songs, Remixes, Videos) */}
              {(filter === 'all' ||
                filter === 'songs' ||
                filter === 'remixes' ||
                filter === 'videos') && (
                <section className="space-y-3">
                  {results?.tracks && results.tracks.length > 0 && (
                    <>
                      <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950 border border-black/[0.05] dark:border-transparent p-1 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                        {results.tracks.map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx}
                            contextQueue={results.tracks}
                          />
                        ))}
                      </div>
                      {results.hasMore && (
                        <div className="flex justify-center pt-1">
                          <button
                            type="button"
                            disabled={loadingMore}
                            onClick={() => setPage((p) => p + 1)}
                            className="inline-flex items-center gap-2 rounded-full bg-black/[0.05] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] border border-black/10 dark:border-white/10 px-5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-50"
                          >
                            {loadingMore ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                Loading more...
                              </>
                            ) : (
                              'Load more results'
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {filter === 'all' && results?.videos && results.videos.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                    <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                      Music videos
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {results.videos.slice(0, 6).map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => playTrack(vid, results.videos)}
                        className="group rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 overflow-hidden text-left hover:border-black/20 dark:hover:border-white/30 transition-all"
                      >
                        <div className="aspect-video w-full overflow-hidden">
                          <Artwork src={vid.artwork} alt={vid.title} className="w-full h-full" rounded="rounded-none" />
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-semibold text-zinc-950 dark:text-white line-clamp-1">
                            {vid.title}
                          </p>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 truncate">{vid.artist}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'artists') && results?.artists && results.artists.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                    Artists
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {results.artists.slice(0, filter === 'artists' ? 15 : 5).map((artist) => {
                      const followed = isArtistFavorited(artist.id);
                      return (
                        <div
                          key={artist.id}
                          className="flex flex-col items-center text-center gap-2.5 p-3.5 rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10"
                        >
                          <button
                            type="button"
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="w-20 h-20 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/40 dark:focus-visible:ring-white/50"
                          >
                            <Artwork src={artist.artwork} alt={artist.name} className="w-20 h-20" rounded="rounded-full" />
                          </button>
                          <p
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="text-sm font-semibold text-zinc-950 dark:text-white truncate w-full cursor-pointer hover:underline"
                          >
                            {artist.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => toggleFavoriteArtist(artist)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                              followed
                                ? 'bg-zinc-900 text-white dark:bg-white dark:text-black font-bold'
                                : 'border border-black/15 dark:border-white/15 text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/10 hover:text-zinc-950 dark:hover:text-white'
                            }`}
                          >
                            <UserPlus className="w-3 h-3" />
                            {followed ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'albums') && results?.albums && results.albums.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                    Albums
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {results.albums.slice(0, filter === 'albums' ? 15 : 5).map((album) => {
                      const saved = isAlbumSaved(album.id);
                      return (
                        <div
                          key={album.id}
                          className="flex flex-col gap-2 p-3 rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10"
                        >
                          <button
                            type="button"
                            onClick={() => navigateToAlbum({ title: album.title, artist: album.artist, artwork: album.artwork })}
                            className="aspect-square w-full overflow-hidden rounded-xl"
                          >
                            <Artwork src={album.artwork} alt={album.title} className="w-full h-full" />
                          </button>
                          <div className="flex items-start justify-between gap-1.5">
                            <div
                              className="min-w-0 flex-1 cursor-pointer"
                              onClick={() => navigateToAlbum({ title: album.title, artist: album.artist, artwork: album.artwork })}
                            >
                              <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                                {album.title}
                              </p>
                              <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">{album.artist}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleSaveAlbum(album)}
                              aria-label={saved ? 'Unsave album' : 'Save album'}
                              className={saved ? 'text-amber-500 dark:text-amber-400 p-1' : 'text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white p-1'}
                            >
                              <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'playlists') &&
                results?.playlists &&
                results.playlists.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center gap-2">
                      <ListMusic className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                      <h2 className="text-base font-semibold text-zinc-950 dark:text-white">
                        Playlists
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {results.playlists
                        .slice(0, filter === 'playlists' ? 16 : 4)
                        .map((pl) => {
                          const isOpening = loadingPlaylistId === pl.id;
                          return (
                            <button
                              key={pl.id}
                              type="button"
                              disabled={isOpening}
                              onClick={() => void handleOpenCatalogPlaylist(pl)}
                              className="flex flex-col gap-2 p-3 rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 text-left hover:border-black/20 dark:hover:border-white/30 transition-all disabled:opacity-60"
                            >
                              <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                                <Artwork src={pl.artwork} alt={pl.title} className="w-full h-full" />
                                {isOpening && (
                                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                    <Loader2 className="w-5 h-5 text-white animate-spin" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 w-full">
                                <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                                  {pl.title}
                                </p>
                                <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                                  {pl.subtitle}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </section>
                )}

              {results &&
                !loading &&
                results.tracks.length === 0 &&
                results.artists.length === 0 &&
                results.albums.length === 0 &&
                (!results.playlists || results.playlists.length === 0) &&
                results.videos.length === 0 && (
                  <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-12 text-center text-zinc-600 dark:text-zinc-400">
                    <p className="text-base font-medium text-zinc-950 dark:text-white">No results found for &ldquo;{query}&rdquo;</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">Check spelling or try searching for another track, artist, remix, or album.</p>
                  </div>
                )}
            </div>
          )}
        </>
      )}

      {/* SCOPE 2: PERSONAL LIBRARY SEARCH */}
      {scope === 'library' && (
        <div className="space-y-6 pt-2">
          {libraryMatches.playlists.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-bold text-zinc-950 dark:text-white">
                Playlists
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {libraryMatches.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlaylistId(pl.id);
                      setActiveSection('playlists');
                    }}
                    className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-3 text-left space-y-2 hover:border-black/20 dark:hover:border-white/30 transition-all"
                  >
                    <Artwork
                      src={pl.artwork || pl.tracks[0]?.artwork}
                      alt={pl.name}
                      className="w-full aspect-square"
                      rounded="rounded-xl"
                    />
                    <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">{pl.name}</p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">{pl.tracks.length} tracks</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-bold text-zinc-950 dark:text-white">
              Saved &amp; Offline Tracks
            </h2>
            {libraryMatches.tracks.length === 0 ? (
              <p className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-10 text-center text-sm text-zinc-600 dark:text-zinc-400">
                No matching tracks in your liked songs, local audio, or history.
              </p>
            ) : (
              <div className="rounded-2xl bg-[#f4f4f7]/90 dark:bg-zinc-950 border border-black/[0.07] dark:border-white/10 p-2 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {libraryMatches.tracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    contextQueue={libraryMatches.tracks}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SCOPE 3: ADDONS & INTEGRATIONS */}
      {scope === 'sources' && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-zinc-950 dark:text-white">
              Connected Music Sources
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection('settings')}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
            >
              Manage in Settings
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {providerStatuses.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-900/80 border border-black/[0.07] dark:border-white/10 p-4 flex items-start gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.06] flex items-center justify-center shrink-0">
                  {p.configured ? (
                    <AppIcon name="check-circle" className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AppIcon name="radio" className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-zinc-950 dark:text-white truncate">
                      {p.name}
                    </p>
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 shrink-0">
                      {p.configured ? 'Ready' : 'Optional'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 leading-relaxed">
                    {p.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
