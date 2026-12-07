import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Loader2,
  Radio,
  Search as SearchIcon,
  User as UserIcon,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import type { SearchResponsePayload } from '../types/music';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';

type SearchScope = 'catalog' | 'library' | 'sources';

const CATALOG_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'videos', label: 'Videos' },
] as const;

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
  } = useWaveChord();

  const [scope, setScope] = useState<SearchScope>('catalog');
  const [query, setQuery] = useState(quickSearchQuery || '');
  const [filter, setFilter] = useState<string>('all');
  const [language, setLanguage] = useState<string>('All');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResponsePayload | null>(null);

  useEffect(() => {
    if (quickSearchQuery) {
      setQuery(quickSearchQuery);
      setScope('catalog');
    }
  }, [quickSearchQuery]);

  // Debounced real-time provider catalog search
  useEffect(() => {
    if (scope !== 'catalog') return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          q: trimmed,
          filter,
          language,
          explicitFilter: preferences.explicitFilter ? 'true' : 'false',
        });
        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Search failed.');
        }
        setResults(data as SearchResponsePayload);
        addRecentSearch(trimmed);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setError(err?.message || 'Unable to reach search providers.');
        }
      } finally {
        setLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, filter, language, preferences.explicitFilter, scope]);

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

  return (
    <div className="space-y-5 pb-12">
      {/* Top Pill Search Input + Profile Ring */}
      <div className="flex items-center gap-3 pt-1">
        <div className="relative flex-1">
          <SearchIcon className="w-[18px] h-[18px] text-zinc-500 dark:text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Artists, Songs, Lyrics and More"
            aria-label="Artists, Songs, Lyrics and More"
            className="w-full h-11 rounded-full wc-card-surface backdrop-blur-xl pl-11 pr-11 text-[15px] text-zinc-900 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400 dark:focus:border-white/25 transition-colors"
          />
          {loading ? (
            <Loader2 className="w-4 h-4 text-zinc-500 dark:text-zinc-300 animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white absolute right-2.5 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => (user ? setActiveSection('settings') : setAuthModalOpen(true))}
          aria-label={user ? 'Account settings' : 'Sign in'}
          className="w-10 h-10 rounded-full bg-zinc-900/[0.06] dark:bg-white/[0.08] border border-zinc-900/10 dark:border-white/14 backdrop-blur-md flex items-center justify-center text-zinc-700 dark:text-zinc-200 overflow-hidden shrink-0"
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

      {/* 3-Segment Capsule Switcher (Catalog | Library | Sources) */}
      <div
        role="tablist"
        aria-label="Search scope"
        className="grid grid-cols-3 rounded-full wc-card-surface backdrop-blur-xl p-1"
      >
        {(
          [
            { id: 'catalog', label: 'Catalog' },
            { id: 'library', label: 'Library' },
            { id: 'sources', label: 'Sources' },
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
              className={`py-2 rounded-full text-sm font-semibold transition-all whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-white/[0.16] text-zinc-950 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              {seg.label}
            </button>
          );
        })}
      </div>

      {/* SCOPE 1: CATALOG */}
      {scope === 'catalog' && (
        <>
          {/* Filter & Language Bar (shown when querying) */}
          {query.trim() && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {CATALOG_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filter === f.id
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label htmlFor="search-lang-select" className="text-xs text-zinc-500 whitespace-nowrap">
                  Language
                </label>
                <select
                  id="search-lang-select"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="rounded-full wc-card-surface px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-amber-500"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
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
          {!query.trim() && (
            <div className="space-y-8 pt-1">
              {recentSearches.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-white">
                      Recent searches
                    </h2>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-sm font-medium text-zinc-500 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white px-2 py-1"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                    {recentSearches.map((item) => {
                      const meta = recentArtworkFor(item);
                      return (
                        <div key={item} className="flex items-center gap-3 py-2.5 group">
                          <button
                            type="button"
                            onClick={() => setQuery(item)}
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
                              <p className="text-[15px] font-semibold text-zinc-900 dark:text-white truncate">
                                {item}
                              </p>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                {meta.subtitle}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRecentSearch(item)}
                            aria-label={`Remove ${item} from recent searches`}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <div className="space-y-0.5">
                  <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white">
                    Browse genres &amp; regional scenes
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Search songs, movie soundtracks like Taxiwaala, or Telugu, Hindi &amp; global artists for full-length playback.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                  {QUICK_GENRES.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => setQuery(genre)}
                      className="rounded-xl wc-card-surface px-4 py-3.5 text-left text-sm font-semibold text-zinc-900 dark:text-zinc-100 hover:border-amber-500/50 transition-colors"
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Live Catalog Results */}
          {results && query.trim() && (
            <div className="space-y-8">
              {results.suggestions.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <span className="text-xs text-zinc-500 shrink-0">Related:</span>
                  {results.suggestions.slice(0, 6).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setQuery(s)}
                      className="px-3 py-1 rounded-full border border-zinc-900/10 dark:border-white/12 bg-zinc-900/[0.03] dark:bg-white/[0.04] text-xs text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 whitespace-nowrap shrink-0"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {(filter === 'all' || filter === 'songs' || filter === 'videos') && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      {filter === 'videos' ? 'Official music videos' : 'Tracks'}
                    </h2>
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {results.tracks.length} results
                    </span>
                  </div>

                  {results.tracks.length === 0 ? (
                    <p className="rounded-2xl wc-card-surface p-8 text-center text-sm text-zinc-500">
                      No playable tracks found for &ldquo;{query}&rdquo;. Try another title, artist, or language filter.
                    </p>
                  ) : (
                    <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
                      {results.tracks.map((track, idx) => (
                        <TrackRow key={track.id} track={track} index={idx} contextQueue={results.tracks} />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {filter === 'all' && results.videos.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-zinc-400" />
                    <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                      Music videos (YouTube)
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {results.videos.slice(0, 6).map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => playTrack(vid, results.videos)}
                        className="group rounded-2xl wc-card-surface overflow-hidden text-left hover:border-amber-500/50 transition-colors"
                      >
                        <div className="aspect-video w-full overflow-hidden">
                          <Artwork src={vid.artwork} alt={vid.title} className="w-full h-full" rounded="rounded-none" />
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1">
                            {vid.title}
                          </p>
                          <p className="text-xs text-zinc-500 mt-0.5 truncate">{vid.artist}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'artists') && results.artists.length > 0 && (
                <section className="space-y-3">
                  <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Artists
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
                    {results.artists.slice(0, 5).map((artist) => {
                      const followed = isArtistFavorited(artist.id);
                      return (
                        <div
                          key={artist.id}
                          className="flex flex-col items-center text-center gap-2.5 p-3.5 rounded-2xl wc-card-surface"
                        >
                          <button
                            type="button"
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="w-20 h-20 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                          >
                            <Artwork src={artist.artwork} alt={artist.name} className="w-20 h-20" rounded="rounded-full" />
                          </button>
                          <p
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate w-full cursor-pointer hover:underline"
                          >
                            {artist.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => toggleFavoriteArtist(artist)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium ${
                              followed
                                ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                : 'border border-zinc-900/12 dark:border-white/12 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08]'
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

              {(filter === 'all' || filter === 'albums') && results.albums.length > 0 && (
                <section className="space-y-3">
                  <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Albums
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
                    {results.albums.slice(0, 5).map((album) => {
                      const saved = isAlbumSaved(album.id);
                      return (
                        <div
                          key={album.id}
                          className="flex flex-col gap-2 p-3 rounded-2xl wc-card-surface"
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
                              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {album.title}
                              </p>
                              <p className="text-xs text-zinc-500 truncate">{album.artist}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleSaveAlbum(album)}
                              aria-label={saved ? 'Unsave album' : 'Save album'}
                              className={saved ? 'text-amber-500 p-1' : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 p-1'}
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
            </div>
          )}
        </>
      )}

      {/* SCOPE 2: PERSONAL LIBRARY SEARCH */}
      {scope === 'library' && (
        <div className="space-y-6">
          {libraryMatches.playlists.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white">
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
                    className="rounded-2xl wc-card-surface p-3 text-left space-y-2 hover:border-amber-500/50 transition-colors"
                  >
                    <Artwork
                      src={pl.artwork || pl.tracks[0]?.artwork}
                      alt={pl.name}
                      className="w-full aspect-square"
                      rounded="rounded-xl"
                    />
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white truncate">{pl.name}</p>
                    <p className="text-xs text-zinc-500 tabular-nums">{pl.tracks.length} tracks</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-zinc-900 dark:text-white">
              Saved &amp; Offline Tracks
            </h2>
            {libraryMatches.tracks.length === 0 ? (
              <p className="rounded-2xl wc-card-surface p-10 text-center text-sm text-zinc-500">
                No matching tracks in your liked songs, local audio, or history.
              </p>
            ) : (
              <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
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

      {/* SCOPE 3: MUSIC SOURCES & INTEGRATIONS */}
      {scope === 'sources' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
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
                className="rounded-2xl wc-card-surface p-4 flex items-start gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-white/[0.06] flex items-center justify-center shrink-0">
                  {p.configured ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  ) : (
                    <Radio className="w-5 h-5 text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                      {p.name}
                    </p>
                    <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 shrink-0">
                      {p.configured ? 'Ready' : 'Optional'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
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
