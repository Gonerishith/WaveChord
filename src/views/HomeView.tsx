import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  ChevronRight,
  Heart,
  ListEnd,
  ListPlus,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { TrackCard } from '../components/TrackCard';
import { TrackRow } from '../components/TrackRow';
import type { HomeFeedPayload, Track } from '../types/music';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

type DailyMixItem = HomeFeedPayload['dailyMixes'][number];

type TopPickItem =
  | { kind: 'track'; track: Track; eyebrow: string }
  | { kind: 'mood'; mix: DailyMixItem; variant: 'sky' | 'emerald' | 'amber' };

export const HomeView: React.FC = () => {
  const {
    user,
    homeFeed,
    homeLoading,
    homeError,
    refreshHomeFeed,
    history,
    playTrack,
    addToQueue,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    setActiveSection,
    triggerQuickSearch,
    navigateToArtist,
    navigateToAlbum,
    isAlbumSaved,
    toggleSaveAlbum,
    isArtistFavorited,
    toggleFavoriteArtist,
  } = useWaveChord();

  const [selectedLang, setSelectedLang] = useState<string>('Telugu');
  const [openMenuTrackId, setOpenMenuTrackId] = useState<string | null>(null);

  const activeLangCollection = useMemo(() => {
    if (!homeFeed?.languageCollections.length) return null;
    return (
      homeFeed.languageCollections.find((c) => c.language === selectedLang) ||
      homeFeed.languageCollections[0]
    );
  }, [homeFeed, selectedLang]);

  const topPicks = useMemo<TopPickItem[]>(() => {
    if (!homeFeed) return [];
    const items: TopPickItem[] = [];
    const trending = [
      ...(homeFeed.trending || []).filter((t) => Boolean(t.artwork)),
      ...(homeFeed.trending || []).filter((t) => !t.artwork),
    ];
    const mixes = homeFeed.dailyMixes || [];

    if (trending[0]) {
      items.push({
        kind: 'track',
        track: trending[0],
        eyebrow: `Featured · ${trending[0].artist}`,
      });
    }
    if (mixes[0]) {
      items.push({
        kind: 'mood',
        mix: mixes[0],
        variant: 'sky',
      });
    }
    if (trending[1]) {
      items.push({
        kind: 'track',
        track: trending[1],
        eyebrow: `Top Pick · ${trending[1].artist}`,
      });
    }
    if (mixes[1]) {
      items.push({
        kind: 'mood',
        mix: mixes[1],
        variant: 'amber',
      });
    }
    if (trending[2]) {
      items.push({
        kind: 'track',
        track: trending[2],
        eyebrow: `Trending · ${trending[2].artist}`,
      });
    }
    if (mixes[2]) {
      items.push({
        kind: 'mood',
        mix: mixes[2],
        variant: 'emerald',
      });
    }
    if (trending[3]) {
      items.push({
        kind: 'track',
        track: trending[3],
        eyebrow: `Discover · ${trending[3].artist}`,
      });
    }
    return items;
  }, [homeFeed]);

  const recentTracks = useMemo<Track[]>(() => {
    if (history.length > 0) {
      return history.slice(0, 12).map((h) => h.track);
    }
    return (homeFeed?.recommended || homeFeed?.trending || []).slice(0, 12);
  }, [history, homeFeed]);

  const hasHistory = history.length > 0;
  const greetingName = user?.displayName ? `, ${user.displayName.split(' ')[0]}` : '';
  const rowCount = Math.max(1, Math.min(4, recentTracks.length));

  return (
    <div
      className="space-y-9 pb-10"
      onClick={() => {
        if (openMenuTrackId) setOpenMenuTrackId(null);
      }}
    >
      {/* Compact Greeting & Refresh Bar */}
      <section className="flex items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white truncate">
            {getGreeting()}
            {greetingName}
          </h1>
        </div>
        <button
          type="button"
          onClick={refreshHomeFeed}
          disabled={homeLoading}
          aria-label="Refresh home feed"
          className="inline-flex items-center gap-1.5 rounded-full wc-card-surface px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.09] transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${homeLoading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </section>

      {homeError && (
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{homeError}</span>
          </div>
          <button
            type="button"
            onClick={refreshHomeFeed}
            className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top Picks for You — Tall Portrait Editorial Carousel */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">
            Top Picks for You
          </h2>
        </div>

        {homeLoading && !homeFeed ? (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-[240px] sm:w-[270px] h-[275px] sm:h-[310px] shrink-0 rounded-2xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
            {topPicks.map((item) => {
              if (item.kind === 'track') {
                const { track, eyebrow } = item;
                return (
                  <div
                    key={track.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => playTrack(track, homeFeed?.trending || [track])}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        playTrack(track, homeFeed?.trending || [track]);
                      }
                    }}
                    className="group relative w-[240px] sm:w-[270px] h-[275px] sm:h-[310px] shrink-0 snap-start rounded-2xl overflow-hidden bg-zinc-900 cursor-pointer border border-black/10 dark:border-white/10"
                  >
                    <Artwork
                      src={track.artwork}
                      alt={track.title}
                      className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                      rounded="rounded-none"
                      iconSize={48}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/32 to-transparent" />
                    <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="w-10 h-10 rounded-full bg-white/95 text-black flex items-center justify-center shadow-lg">
                        <Play className="w-4 h-4 fill-current translate-x-0.5" />
                      </span>
                    </div>
                    <div className="absolute inset-x-0 bottom-0 p-4 text-left">
                      <p className="text-[11px] font-medium text-zinc-300 truncate">{eyebrow}</p>
                      <h3 className="font-display text-lg font-bold text-white leading-snug line-clamp-2 mt-0.5">
                        {track.title}
                      </h3>
                      <p className="text-xs text-zinc-300/90 truncate mt-1">
                        {track.album && track.album !== track.title ? track.album : 'Single'} ·{' '}
                        {track.releaseYear || new Date().getFullYear()}
                      </p>
                    </div>
                  </div>
                );
              }

              const { mix, variant } = item;
              const isSky = variant === 'sky';

              return (
                <div
                  key={mix.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (mix.tracks[0]) playTrack(mix.tracks[0], mix.tracks);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (mix.tracks[0]) playTrack(mix.tracks[0], mix.tracks);
                    }
                  }}
                  className={`group relative w-[240px] sm:w-[270px] h-[275px] sm:h-[310px] shrink-0 snap-start rounded-2xl overflow-hidden cursor-pointer border border-black/10 dark:border-white/10 ${
                    isSky
                      ? 'bg-gradient-to-b from-[#49bcf9] via-[#34a9f4] to-[#248ee6]'
                      : variant === 'amber'
                      ? 'bg-gradient-to-b from-[#f59e0b]/80 via-[#b45309]/90 to-zinc-950'
                      : 'bg-gradient-to-b from-[#10b981]/80 via-[#047857]/90 to-zinc-950'
                  }`}
                >
                  {isSky ? (
                    <div className="absolute inset-0 flex items-center justify-center pb-16 pointer-events-none">
                      <svg
                        viewBox="0 0 260 220"
                        className="w-full h-full text-white/95"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M-10 138 C 35 128, 70 80, 125 82 C 165 84, 178 122, 154 146 C 132 168, 92 152, 98 118 C 106 78, 168 48, 212 72 C 242 88, 250 120, 275 112"
                          stroke="currentColor"
                          strokeWidth="12"
                          strokeLinecap="round"
                        />
                        <path
                          d="M155 42 C 175 18, 215 16, 224 46 C 232 72, 198 106, 168 88"
                          stroke="currentColor"
                          strokeWidth="12"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                  ) : (
                    <>
                      <Artwork
                        src={mix.artwork || mix.tracks[0]?.artwork}
                        alt={mix.title}
                        className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                        rounded="rounded-none"
                        iconSize={48}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/34 to-transparent" />
                    </>
                  )}

                  <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="w-10 h-10 rounded-full bg-white/95 text-black flex items-center justify-center shadow-lg">
                      <Play className="w-4 h-4 fill-current translate-x-0.5" />
                    </span>
                  </div>

                  <div className="absolute inset-x-0 bottom-0 p-4 text-left">
                    <p
                      className={`text-[11px] font-medium truncate ${
                        isSky ? 'text-white/90' : 'text-zinc-300'
                      }`}
                    >
                      Mood for You · {mix.tracks.length} tracks
                    </p>
                    <h3 className="font-display text-lg font-bold text-white leading-snug truncate mt-0.5">
                      {mix.title}
                    </h3>
                    <p
                      className={`text-xs line-clamp-2 mt-1 ${
                        isSky ? 'text-white/90' : 'text-zinc-300/90'
                      }`}
                    >
                      {mix.subtitle}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recents / Quick Picks — Horizontal Paged 4-Row Columns */}
      {recentTracks.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveSection(hasHistory ? 'recent' : 'discover')}
              className="group inline-flex items-center gap-1 font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-white"
            >
              <span>{hasHistory ? 'Recents' : 'Quick Picks'}</span>
              <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>

          <div
            style={{ gridTemplateRows: `repeat(${rowCount}, minmax(0, 1fr))` }}
            className="grid grid-flow-col auto-cols-[84%] sm:auto-cols-[345px] gap-x-4 gap-y-1.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1"
          >
            {recentTracks.map((track) => {
              const liked = isTrackLiked(track.id);
              const menuOpen = openMenuTrackId === track.id;
              return (
                <div
                  key={track.id}
                  className="relative flex items-center gap-3 py-1.5 px-1.5 rounded-xl hover:bg-zinc-200/60 dark:hover:bg-white/6 transition-colors snap-start"
                >
                  <button
                    type="button"
                    onClick={() => playTrack(track, recentTracks)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <Artwork
                      src={track.artwork}
                      alt={track.title}
                      className="w-12 h-12 shrink-0"
                      rounded="rounded-lg"
                      iconSize={18}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {track.title}
                      </p>
                      <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {track.artist}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`More actions for ${track.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuTrackId(menuOpen ? null : track.id);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white shrink-0"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {menuOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-2 top-11 z-30 w-48 rounded-2xl wc-glass-sheet bg-white/92 dark:bg-[#14141a]/90 border border-zinc-900/10 dark:border-white/12 p-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          addToQueue(track, true);
                          setOpenMenuTrackId(null);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                        Play Next
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          addToQueue(track, false);
                          setOpenMenuTrackId(null);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10"
                      >
                        <ListEnd className="w-3.5 h-3.5" />
                        Add to Queue
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          toggleLikeTrack(track);
                          setOpenMenuTrackId(null);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10"
                      >
                        <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
                        {liked ? 'Remove Like' : 'Like Song'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaylistModalTrack(track);
                          setOpenMenuTrackId(null);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-white/10"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add to Playlist
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Trending Now */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
              Trending now
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Full-length audio streams with Web Audio equalizer support
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('discover')}
            className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
          >
            Explore all
          </button>
        </div>

        {homeLoading && !homeFeed ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="space-y-2.5 p-3 rounded-2xl wc-card-surface"
              >
                <div className="aspect-square rounded-xl bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
                <div className="h-4 w-3/4 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
                <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {(homeFeed?.trending || []).slice(0, 10).map((track) => (
              <TrackCard key={track.id} track={track} contextQueue={homeFeed?.trending} />
            ))}
          </div>
        )}
      </section>

      {/* Language-Based Music Collections */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
              Collections by language
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Regional cinema, independent releases, and global soundtracks
            </p>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {(homeFeed?.languageCollections || []).map((col) => {
              const active = activeLangCollection?.language === col.language;
              return (
                <button
                  key={col.language}
                  type="button"
                  onClick={() => setSelectedLang(col.language)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {col.language}
                </button>
              );
            })}
          </div>
        </div>

        {activeLangCollection && (
          <div className="rounded-2xl wc-card-surface p-3 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
            {activeLangCollection.tracks.slice(0, 8).map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                contextQueue={activeLangCollection.tracks}
              />
            ))}
          </div>
        )}
      </section>

      {/* Made For You */}
      {homeFeed && homeFeed.recommended.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
              Made for you
            </h2>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {homeFeed.recommended.slice(0, 8).map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                contextQueue={homeFeed.recommended}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* Popular Artists */}
      {homeFeed && homeFeed.popularArtists.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
            Popular artists
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {homeFeed.popularArtists.slice(0, 6).map((artist) => {
              const followed = isArtistFavorited(artist.id);
              return (
                <div
                  key={artist.id}
                  className="flex flex-col items-center text-center gap-2.5 p-3.5 rounded-2xl wc-card-surface"
                >
                  <button
                    type="button"
                    onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                    className="w-24 h-24 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <Artwork
                      src={artist.artwork}
                      alt={artist.name}
                      className="w-24 h-24"
                      rounded="rounded-full"
                    />
                  </button>
                  <div className="min-w-0 w-full">
                    <p
                      onClick={() => navigateToArtist({ name: artist.name, artwork: artist.artwork })}
                      className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate cursor-pointer hover:underline"
                    >
                      {artist.name}
                    </p>
                    <p className="text-xs text-zinc-500 truncate mt-0.5">
                      {artist.genre || 'Artist'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFavoriteArtist(artist)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      followed
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'border border-zinc-900/12 dark:border-white/12 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08]'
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

      {/* Featured Albums */}
      {homeFeed && homeFeed.featuredAlbums.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 dark:text-white">
            Featured albums
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {homeFeed.featuredAlbums.slice(0, 6).map((album) => {
              const saved = isAlbumSaved(album.id);
              return (
                <div
                  key={album.id}
                  className="flex flex-col gap-2.5 p-3 rounded-2xl wc-card-surface"
                >
                  <button
                    type="button"
                    onClick={() => navigateToAlbum({ title: album.title, artist: album.artist, artwork: album.artwork })}
                    className="aspect-square w-full overflow-hidden rounded-xl"
                  >
                    <Artwork src={album.artwork} alt={album.title} className="w-full h-full" />
                  </button>
                  <div className="flex items-start justify-between gap-1.5 min-w-0">
                    <div
                      className="min-w-0 flex-1 cursor-pointer"
                      onClick={() => navigateToAlbum({ title: album.title, artist: album.artist, artwork: album.artwork })}
                    >
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {album.title}
                      </p>
                      <p className="text-xs text-zinc-500 truncate mt-0.5">
                        {album.artist}
                        {album.releaseYear ? ` · ${album.releaseYear}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleSaveAlbum(album)}
                      aria-label={saved ? `Remove ${album.title}` : `Save ${album.title}`}
                      className={`p-1.5 rounded-lg shrink-0 transition-colors ${
                        saved
                          ? 'text-amber-500'
                          : 'text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                      }`}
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
  );
};
