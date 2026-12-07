import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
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
    }, 300);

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

  const isSearching = query.trim().length > 0;

  return (
    <div className="space-y-4 pb-28 pt-2 px-4 max-w-4xl mx-auto w-full bg-black text-white min-h-screen">
      {/* Top Search Bar + Profile Ring */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <SearchIcon className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Artists, Songs, Lyrics and More"
            aria-label="Artists, Songs, Lyrics and More"
            className="w-full h-12 rounded-full bg-zinc-900/80 dark:bg-zinc-900/90 border border-white/10 backdrop-blur-2xl pl-11 pr-11 text-[15px] text-white placeholder:text-zinc-400 focus:outline-none focus:border-white/30 transition-all shadow-lg"
            autoFocus
          />
          {loading ? (
            <Loader2 className="w-4 h-4 text-zinc-300 animate-spin absolute right-4 top-1/2 -translate-y-1/2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="p-1.5 rounded-full text-zinc-400 hover:text-white absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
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
          className="w-11 h-11 rounded-full bg-white/[0.08] border border-white/14 backdrop-blur-md flex items-center justify-center text-zinc-200 overflow-hidden shrink-0 shadow-md hover:bg-white/[0.12] transition-colors"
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

      {/* 3-Segment Capsule Switcher (Hidden during active search suggestion state, matching BitChord reference) */}
      {!isSearching && (
        <div
          role="tablist"
          aria-label="Search scope"
          className="grid grid-cols-3 rounded-full bg-zinc-900/90 border border-white/10 backdrop-blur-2xl p-1"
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
                    ? 'bg-white/15 text-white shadow-md'
                    : 'text-zinc-400 hover:text-white'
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
                    onClick={() => setFilter(f.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      filter === f.id
                        ? 'bg-white text-black font-bold'
                        : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {results?.providerErrors && results.providerErrors.length > 0 && (
            <div className="space-y-2">
              {results.providerErrors.map((pe, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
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
                    <h2 className="text-[17px] font-bold tracking-tight text-white">
                      Recent searches
                    </h2>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-sm font-medium text-zinc-400 hover:text-white px-2 py-1 transition-colors"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="divide-y divide-white/[0.06]">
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
                              <p className="text-[15px] font-semibold text-white truncate">
                                {item}
                              </p>
                              <p className="text-xs text-zinc-400 truncate mt-0.5">
                                {meta.subtitle}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRecentSearch(item)}
                            aria-label={`Remove ${item} from recent searches`}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-white shrink-0 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-3 pt-2">
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-white">
                    Explore genres &amp; worldwide scenes
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Discover Indian regional hits, global pop, soundtracks, and independent releases.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {QUICK_GENRES.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => setQuery(genre)}
                      className="rounded-xl bg-zinc-900/80 border border-white/10 px-4 py-3.5 text-left text-sm font-semibold text-zinc-100 hover:border-white/30 hover:bg-zinc-900 transition-all shadow-sm"
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Active Query: Live Suggestions & Direct Results matching BitChord reference */}
          {isSearching && (
            <div className="space-y-6 pt-1">
              {/* Live Query Suggestions (matching screenshot 2 with magnifying glass on left and diagonal arrow on right) */}
              {results?.suggestions && results.suggestions.length > 0 && (
                <div className="divide-y divide-white/[0.06]">
                  {results.suggestions.slice(0, 4).map((s) => (
                    <div key={s} className="flex items-center justify-between py-3 group">
                      <button
                        type="button"
                        onClick={() => setQuery(s)}
                        className="flex items-center gap-3.5 flex-1 min-w-0 text-left"
                      >
                        <SearchIcon className="w-4 h-4 text-zinc-400 shrink-0" />
                        <span className="text-[15px] font-medium text-white truncate flex-1">
                          {s}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setQuery(s);
                        }}
                        aria-label={`Fill query ${s}`}
                        className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-white shrink-0 transition-colors"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Direct Music Results */}
              {(filter === 'all' || filter === 'songs' || filter === 'videos') && (
                <section className="space-y-3">
                  {results?.tracks && results.tracks.length > 0 && (
                    <div className="rounded-2xl bg-zinc-950 p-1 divide-y divide-white/[0.06]">
                      {results.tracks.map((track, idx) => (
                        <TrackRow key={track.id} track={track} index={idx} contextQueue={results.tracks} />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {filter === 'all' && results?.videos && results.videos.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-zinc-400" />
                    <h2 className="text-base font-semibold text-white">
                      Music videos
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {results.videos.slice(0, 6).map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => playTrack(vid, results.videos)}
                        className="group rounded-2xl bg-zinc-900/80 border border-white/10 overflow-hidden text-left hover:border-white/30 transition-all"
                      >
                        <div className="aspect-video w-full overflow-hidden">
                          <Artwork src={vid.artwork} alt={vid.title} className="w-full h-full" rounded="rounded-none" />
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-semibold text-white line-clamp-1">
                            {vid.title}
                          </p>
                          <p className="text-xs text-zinc-400 mt-0.5 truncate">{vid.artist}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(filter === 'all' || filter === 'artists') && results?.artists && results.artists.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold text-white">
                    Artists
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {results.artists.slice(0, 5).map((artist) => {
                      const followed = isArtistFavorited(artist.id);
                      return (
                        <div
                          key={artist.id}
                          className="flex flex-col items-center text-center gap-2.5 p-3.5 rounded-2xl bg-zinc-900/80 border border-white/10"
                        >
                          <button
                            type="button"
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="w-20 h-20 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                          >
                            <Artwork src={artist.artwork} alt={artist.name} className="w-20 h-20" rounded="rounded-full" />
                          </button>
                          <p
                            onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                            className="text-sm font-semibold text-white truncate w-full cursor-pointer hover:underline"
                          >
                            {artist.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => toggleFavoriteArtist(artist)}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                              followed
                                ? 'bg-white text-black font-bold'
                                : 'border border-white/15 text-zinc-300 hover:bg-white/10 hover:text-white'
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
                  <h2 className="text-base font-semibold text-white">
                    Albums
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {results.albums.slice(0, 5).map((album) => {
                      const saved = isAlbumSaved(album.id);
                      return (
                        <div
                          key={album.id}
                          className="flex flex-col gap-2 p-3 rounded-2xl bg-zinc-900/80 border border-white/10"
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
                              <p className="text-sm font-semibold text-white truncate">
                                {album.title}
                              </p>
                              <p className="text-xs text-zinc-400 truncate">{album.artist}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleSaveAlbum(album)}
                              aria-label={saved ? 'Unsave album' : 'Save album'}
                              className={saved ? 'text-amber-400 p-1' : 'text-zinc-400 hover:text-white p-1'}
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

              {results && !loading && results.tracks.length === 0 && results.artists.length === 0 && results.albums.length === 0 && (
                <div className="rounded-2xl bg-zinc-900/80 border border-white/10 p-12 text-center text-zinc-400">
                  <p className="text-base font-medium text-white">No results found for &ldquo;{query}&rdquo;</p>
                  <p className="text-xs text-zinc-400 mt-1">Check spelling or try searching for another track, artist, or album.</p>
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
              <h2 className="text-base font-bold text-white">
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
                    className="rounded-2xl bg-zinc-900/80 border border-white/10 p-3 text-left space-y-2 hover:border-white/30 transition-all"
                  >
                    <Artwork
                      src={pl.artwork || pl.tracks[0]?.artwork}
                      alt={pl.name}
                      className="w-full aspect-square"
                      rounded="rounded-xl"
                    />
                    <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                    <p className="text-xs text-zinc-400 tabular-nums">{pl.tracks.length} tracks</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-bold text-white">
              Saved &amp; Offline Tracks
            </h2>
            {libraryMatches.tracks.length === 0 ? (
              <p className="rounded-2xl bg-zinc-900/80 border border-white/10 p-10 text-center text-sm text-zinc-400">
                No matching tracks in your liked songs, local audio, or history.
              </p>
            ) : (
              <div className="rounded-2xl bg-zinc-950 border border-white/10 p-2 divide-y divide-white/[0.06]">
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
            <h2 className="text-lg font-bold text-white">
              Connected Music Sources
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection('settings')}
              className="text-xs font-semibold text-amber-400 hover:underline"
            >
              Manage in Settings
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {providerStatuses.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl bg-zinc-900/80 border border-white/10 p-4 flex items-start gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0">
                  {p.configured ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                  ) : (
                    <Radio className="w-5 h-5 text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white truncate">
                      {p.name}
                    </p>
                    <span className="text-[11px] font-medium text-zinc-400 shrink-0">
                      {p.configured ? 'Ready' : 'Optional'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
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
