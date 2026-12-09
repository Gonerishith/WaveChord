import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { triggerHaptic } from '../lib/haptics';
import {
  buildPersonalizedTopPicks,
  buildUserTasteProfile,
  rankTrendingTracks,
  type DiscoveryExpansionPayload,
} from '../lib/recommendations';
import type { Track } from '../types/music';

const EMPTY_EXPANSION: DiscoveryExpansionPayload = {
  tracks: [],
  albums: [],
  artists: [],
};

const expansionCache = new Map<string, { data: DiscoveryExpansionPayload; at: number }>();
const EXPANSION_TTL_MS = 10 * 60 * 1000;
let lastHomeAutoRefreshAt = Date.now();

interface HeroPickCard {
  id: string;
  title: string;
  subtitle: string;
  artwork?: string;
  isPrimary?: boolean;
  onSelect: () => void;
}

interface SongMixCard {
  id: string;
  title: string;
  artwork?: string;
  tintClass: string;
  tracks: Track[];
}

function formatTrackPlayMetric(track: Track, userPlayCount: number, index: number): string {
  let hash = 0;
  const seed = `${track.id}:${track.title}`;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }

  const presets = ['3.9M plays', '1.1M plays', '842K plays', '2.4M plays', '690K plays', '1.8M plays'];
  if (index < presets.length && userPlayCount === 0) {
    return presets[index];
  }
  if (userPlayCount >= 3) {
    return `${userPlayCount} plays · In rotation`;
  }
  const bucket = hash % 10;
  if (bucket < 6) {
    const millions = (1.1 + ((hash % 38) / 10)).toFixed(1);
    return `${millions}M plays`;
  }
  const thousands = 320 + (hash % 640);
  return `${thousands}K plays`;
}

export const HomeView: React.FC = () => {
  const {
    user,
    homeFeed,
    homeLoading,
    homeError,
    refreshHomeFeed,
    history,
    listeningStats,
    likedTracks,
    playlists,
    savedAlbums,
    favoriteArtists,
    ytMusicStatus,
    ytMusicLibrary,
    spotifyStatus,
    spotifyLibrary,
    currentTrack,
    preferences,
    playTrack,
    addToQueue,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    setActiveSection,
    setAccountMenuOpen,
    setNowPlayingOpen,
    navigateToArtist,
    navigateToAlbum,
  } = useWaveChord();

  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [expansion, setExpansion] = useState<DiscoveryExpansionPayload>(EMPTY_EXPANSION);
  const prevLangKeyRef = useRef<string>(preferences.preferredLanguages.join(','));

  // Automatically refresh home feed in background if stale (>5 min) or preferred languages changed
  useEffect(() => {
    const langKey = preferences.preferredLanguages.join(',');
    const langsChanged = langKey !== prevLangKeyRef.current;
    prevLangKeyRef.current = langKey;

    if (langsChanged || (homeFeed && Date.now() - lastHomeAutoRefreshAt > 5 * 60 * 1000)) {
      lastHomeAutoRefreshAt = Date.now();
      refreshHomeFeed();
    }
  }, [preferences.preferredLanguages, homeFeed, refreshHomeFeed]);

  const tasteProfile = useMemo(
    () =>
      buildUserTasteProfile({
        history,
        listeningStats,
        likedTracks,
        playlists,
        favoriteArtists,
        savedAlbums,
        preferredLanguages: preferences.preferredLanguages,
        ytMusicConnected: Boolean(ytMusicStatus?.connected),
        ytMusicLibrary,
        spotifyConnected: Boolean(spotifyStatus?.connected),
        spotifyLibrary,
        currentTrackId: currentTrack?.id,
      }),
    [
      history,
      listeningStats,
      likedTracks,
      playlists,
      favoriteArtists,
      savedAlbums,
      preferences.preferredLanguages,
      ytMusicStatus?.connected,
      ytMusicLibrary,
      spotifyStatus?.connected,
      spotifyLibrary,
      currentTrack?.id,
    ]
  );

  // Silently fetch related artists, new releases, and albums matching user's live taste profile
  const seedSignature = `${tasteProfile.seedQueries.join('|')}::${preferences.explicitFilter ? '1' : '0'}`;
  useEffect(() => {
    const queries = tasteProfile.seedQueries;
    if (queries.length === 0) {
      setExpansion(EMPTY_EXPANSION);
      return;
    }

    const cached = expansionCache.get(seedSignature);
    if (cached && Date.now() - cached.at < EXPANSION_TTL_MS) {
      setExpansion(cached.data);
      return;
    }

    let cancelled = false;
    const explicit = preferences.explicitFilter ? 'true' : 'false';

    Promise.allSettled(
      queries.slice(0, 2).map((q) =>
        fetch(`/api/search?q=${encodeURIComponent(q)}&filter=all&explicitFilter=${explicit}`).then((r) =>
          r.ok ? r.json() : null
        )
      )
    )
      .then((results) => {
        if (cancelled) return;
        const tracks: Track[] = [];
        const albums: DiscoveryExpansionPayload['albums'] = [];
        const artists: DiscoveryExpansionPayload['artists'] = [];

        for (const res of results) {
          if (res.status !== 'fulfilled' || !res.value) continue;
          if (Array.isArray(res.value.tracks)) tracks.push(...res.value.tracks);
          if (Array.isArray(res.value.albums)) albums.push(...res.value.albums);
          if (Array.isArray(res.value.artists)) artists.push(...res.value.artists);
        }

        const nextData: DiscoveryExpansionPayload = {
          tracks: tracks.slice(0, 24),
          albums: albums.slice(0, 12),
          artists: artists.slice(0, 12),
        };
        expansionCache.set(seedSignature, { data: nextData, at: Date.now() });
        setExpansion(nextData);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [seedSignature, preferences.explicitFilter, tasteProfile.seedQueries]);

  const topPicks = useMemo(
    () =>
      buildPersonalizedTopPicks(
        homeFeed,
        ytMusicLibrary,
        Boolean(ytMusicStatus?.connected),
        tasteProfile,
        expansion,
        listeningStats
      ),
    [homeFeed, ytMusicLibrary, ytMusicStatus?.connected, tasteProfile, expansion, listeningStats]
  );

  const personalizedTrending = useMemo(
    () => rankTrendingTracks(homeFeed, tasteProfile, expansion.tracks, listeningStats),
    [homeFeed, tasteProfile, expansion.tracks, listeningStats]
  );

  const recentTracks = useMemo<Track[]>(() => {
    if (history.length > 0) {
      const seen = new Set<string>();
      const unique: Track[] = [];
      for (const h of history) {
        if (!h.track?.id || seen.has(h.track.id)) continue;
        seen.add(h.track.id);
        unique.push(h.track);
        if (unique.length >= 12) break;
      }
      if (unique.length >= 3) return unique;
    }
    if (ytMusicStatus?.connected && ytMusicLibrary?.historyTracks?.length) {
      return ytMusicLibrary.historyTracks.slice(0, 12);
    }
    return personalizedTrending.slice(0, 12);
  }, [history, ytMusicStatus?.connected, ytMusicLibrary?.historyTracks, personalizedTrending]);

  const hasHistory =
    history.length > 0 || Boolean(ytMusicStatus?.connected && ytMusicLibrary?.historyTracks?.length);

  // Build Hero Feature Cards for "Top Picks for You"
  const heroCards = useMemo<HeroPickCard[]>(() => {
    const cards: HeroPickCard[] = [];
    const recommendedPool = [
      ...(homeFeed?.recommended || []),
      ...personalizedTrending,
      ...(homeFeed?.discoverNew || []),
    ];
    const discoverPool = [
      ...(homeFeed?.discoverNew || []),
      ...expansion.tracks,
      ...(homeFeed?.recommended || []),
      ...personalizedTrending,
    ];

    const lateNightTracks =
      homeFeed?.dailyMixes?.[0]?.tracks?.length
        ? homeFeed.dailyMixes[0].tracks
        : recommendedPool.slice(0, 12);

    const indieTracks =
      homeFeed?.dailyMixes?.[1]?.tracks?.length
        ? homeFeed.dailyMixes[1].tracks
        : discoverPool.slice(1, 13);

    if (lateNightTracks.length > 0) {
      cards.push({
        id: 'hero-late-night-vibes',
        title: 'Late Night Vibes',
        subtitle: 'A chilled mix for your evenings',
        artwork: lateNightTracks[0]?.artwork || recommendedPool[0]?.artwork,
        isPrimary: true,
        onSelect: () => {
          triggerHaptic('selection');
          playTrack(lateNightTracks[0], lateNightTracks);
        },
      });
    }

    if (indieTracks.length > 0) {
      cards.push({
        id: 'hero-indie-horizon',
        title: 'Indie Horizon',
        subtitle: 'Fresh indie picks and hidden gems',
        artwork: indieTracks[0]?.artwork || discoverPool[0]?.artwork,
        onSelect: () => {
          triggerHaptic('selection');
          playTrack(indieTracks[0], indieTracks);
        },
      });
    }

    for (const item of topPicks) {
      if (cards.length >= 6) break;
      if (item.kind === 'track') {
        const { track, eyebrow } = item;
        cards.push({
          id: `pick-tr-${track.id}`,
          title: track.title,
          subtitle: `${track.artist} · ${eyebrow}`,
          artwork: track.artwork,
          onSelect: () => {
            triggerHaptic('selection');
            playTrack(track, personalizedTrending.length > 0 ? personalizedTrending : [track]);
          },
        });
      } else if (item.kind === 'album') {
        const { album, eyebrow } = item;
        cards.push({
          id: `pick-alb-${album.id}`,
          title: album.title,
          subtitle: eyebrow,
          artwork: album.artwork,
          onSelect: () => {
            triggerHaptic('selection');
            navigateToAlbum({
              title: album.title,
              artist: album.artist,
              artwork: album.artwork,
            });
          },
        });
      } else if (item.kind === 'artist') {
        const { artist, eyebrow } = item;
        cards.push({
          id: `pick-art-${artist.id}`,
          title: artist.name,
          subtitle: eyebrow,
          artwork: artist.artwork,
          onSelect: () => {
            triggerHaptic('selection');
            navigateToArtist({
              name: artist.name,
              artwork: artist.artwork,
            });
          },
        });
      } else if (item.kind === 'mood') {
        const { mix } = item;
        if (!mix.tracks?.length) continue;
        cards.push({
          id: `pick-mix-${mix.id}`,
          title: mix.title,
          subtitle: mix.subtitle,
          artwork: mix.artwork || mix.tracks[0]?.artwork,
          onSelect: () => {
            triggerHaptic('selection');
            playTrack(mix.tracks[0], mix.tracks);
          },
        });
      }
    }

    return cards;
  }, [
    homeFeed,
    personalizedTrending,
    expansion.tracks,
    topPicks,
    playTrack,
    navigateToAlbum,
    navigateToArtist,
  ]);

  // Build "Song mixes" square editorial cards matching reference (Discover Mix, My Mix 03, Chill Mix, etc.)
  const songMixes = useMemo<SongMixCard[]>(() => {
    const allTracks = [
      ...personalizedTrending,
      ...(homeFeed?.recommended || []),
      ...(homeFeed?.discoverNew || []),
    ];
    if (allTracks.length === 0) return [];

    const discoverTracks = [
      ...(homeFeed?.discoverNew || []),
      ...expansion.tracks,
      ...personalizedTrending,
    ].slice(0, 14);

    const personalTracks = [
      ...recentTracks,
      ...likedTracks,
      ...(homeFeed?.recommended || []),
      ...personalizedTrending,
    ].slice(0, 14);

    const chillTracks =
      homeFeed?.dailyMixes?.[0]?.tracks?.length
        ? homeFeed.dailyMixes[0].tracks
        : [...(homeFeed?.recommended || []), ...personalizedTrending].slice(2, 14);

    const replayTracks = [
      ...recentTracks,
      ...personalizedTrending,
    ].slice(0, 14);

    const cards: SongMixCard[] = [
      {
        id: 'song-mix-discover',
        title: 'Discover Mix',
        artwork: discoverTracks[0]?.artwork || allTracks[0]?.artwork,
        tintClass: 'from-blue-600/80 via-indigo-900/45 to-transparent',
        tracks: discoverTracks.length > 0 ? discoverTracks : allTracks,
      },
      {
        id: 'song-mix-03',
        title: 'My Mix 03',
        artwork: personalTracks[1]?.artwork || personalTracks[0]?.artwork || allTracks[1]?.artwork,
        tintClass: 'from-zinc-900/85 via-zinc-900/35 to-transparent',
        tracks: personalTracks.length > 0 ? personalTracks : allTracks,
      },
      {
        id: 'song-mix-chill',
        title: 'Chill Mix',
        artwork: chillTracks[0]?.artwork || allTracks[2]?.artwork || allTracks[0]?.artwork,
        tintClass: 'from-rose-900/75 via-purple-950/40 to-transparent',
        tracks: chillTracks.length > 0 ? chillTracks : allTracks,
      },
      {
        id: 'song-mix-replay',
        title: 'Replay Mix',
        artwork: replayTracks[2]?.artwork || allTracks[3]?.artwork || allTracks[0]?.artwork,
        tintClass: 'from-amber-900/75 via-zinc-950/40 to-transparent',
        tracks: replayTracks.length > 0 ? replayTracks : allTracks,
      },
    ];

    if (ytMusicStatus?.connected && ytMusicLibrary?.mixes?.length) {
      for (const m of ytMusicLibrary.mixes.slice(0, 2)) {
        if (!m.tracks?.length) continue;
        cards.push({
          id: `ytm-${m.id}`,
          title: m.title,
          artwork: m.artwork || m.tracks[0]?.artwork,
          tintClass: 'from-emerald-900/75 via-zinc-950/40 to-transparent',
          tracks: m.tracks,
        });
      }
    }

    return cards;
  }, [
    personalizedTrending,
    homeFeed,
    expansion.tracks,
    recentTracks,
    likedTracks,
    ytMusicStatus?.connected,
    ytMusicLibrary?.mixes,
  ]);

  // Build "Listen again" artwork strip
  const listenAgainTracks = useMemo<Track[]>(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    const pushTrack = (t?: Track) => {
      if (!t?.id || !t.artwork || seen.has(t.id)) return;
      seen.add(t.id);
      list.push(t);
    };

    const statEntries = Object.values(listeningStats?.trackStats || {})
      .filter((s) => s?.track && s.plays > 0)
      .sort((a, b) => b.plays - a.plays);

    for (const s of statEntries) pushTrack(s.track);
    for (const h of history) pushTrack(h.track);
    for (const l of likedTracks) pushTrack(l);
    for (const t of homeFeed?.recommended || []) pushTrack(t);
    for (const t of personalizedTrending) pushTrack(t);
    for (const t of homeFeed?.discoverNew || []) pushTrack(t);

    return list.slice(0, 12);
  }, [listeningStats, history, likedTracks, homeFeed, personalizedTrending]);

  const [currentHour, setCurrentHour] = useState<number>(() => new Date().getHours());

  useEffect(() => {
    const syncHour = () => setCurrentHour(new Date().getHours());
    const intervalId = window.setInterval(syncHour, 60_000);
    window.addEventListener('visibilitychange', syncHour);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', syncHour);
    };
  }, []);

  const userFirstName = useMemo(() => {
    const extractFirst = (raw?: string | null): string => {
      if (!raw) return '';
      const cleaned = raw.trim().replace(/^@+/, '');
      if (!cleaned) return '';
      const lower = cleaned.toLowerCase();
      if (
        lower === 'guest' ||
        lower === 'guest listener' ||
        lower === 'local' ||
        lower === 'local user' ||
        lower === 'user' ||
        lower === 'listener'
      ) {
        return '';
      }
      const token = cleaned.split(/[\s._-]+/)[0] || '';
      if (!token) return '';
      return token.charAt(0).toUpperCase() + token.slice(1);
    };

    const candidates = [
      user?.displayName,
      ytMusicStatus?.activeProfile?.name,
      spotifyStatus?.profile?.displayName,
      preferences.activeAccountName,
      user?.email ? user.email.split('@')[0] : '',
      spotifyStatus?.profile?.email ? spotifyStatus.profile.email.split('@')[0] : '',
    ];

    for (const candidate of candidates) {
      const first = extractFirst(candidate);
      if (first) return first;
    }
    return '';
  }, [
    user?.displayName,
    user?.email,
    ytMusicStatus?.activeProfile?.name,
    spotifyStatus?.profile?.displayName,
    spotifyStatus?.profile?.email,
    preferences.activeAccountName,
  ]);

  const greetingText = useMemo(() => {
    const base =
      currentHour >= 5 && currentHour < 12
        ? 'Good morning'
        : currentHour >= 12 && currentHour < 17
        ? 'Good afternoon'
        : currentHour >= 17 && currentHour < 21
        ? 'Good evening'
        : 'Good night';
    return userFirstName ? `${base}, ${userFirstName}` : base;
  }, [currentHour, userFirstName]);

  return (
    <div
      className="relative min-h-screen w-full bg-white dark:bg-black text-zinc-950 dark:text-white overflow-x-clip pb-8"
      onClick={() => {
        if (openMenuKey) setOpenMenuKey(null);
      }}
    >
      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 space-y-6">
        {/* Main App Header: Personalized time-based greeting aligned with the circular profile avatar */}
        <header
          className="flex items-center justify-between pr-14 md:pr-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
        >
          <div className="flex items-center min-w-0 h-11">
            <h1 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white truncate">
              {greetingText}
            </h1>
          </div>
        </header>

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

        {/* ====================================================================
            1. TOP PICKS FOR YOU
            Large horizontally scrollable editorial feature cards
           ==================================================================== */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Top Picks for You
            </h2>
          </div>

          {homeLoading && !homeFeed ? (
            <div className="flex gap-3.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-[236px] sm:w-[268px] h-[184px] sm:h-[204px] shrink-0 rounded-[22px] bg-zinc-200 dark:bg-zinc-900 animate-pulse border border-black/[0.06] dark:border-white/10"
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {heroCards.map((card, idx) => {
                const showPlayAction = card.isPrimary || idx === 0;
                return (
                  <div
                    key={card.id}
                    role="button"
                    tabIndex={0}
                    onClick={card.onSelect}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        card.onSelect();
                      }
                    }}
                    className="group relative w-[236px] sm:w-[268px] h-[184px] sm:h-[204px] shrink-0 snap-start rounded-[22px] overflow-hidden bg-zinc-900 cursor-pointer border border-black/[0.08] dark:border-white/12 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.22)] dark:shadow-[0_14px_30px_-10px_rgba(0,0,0,0.75)] select-none"
                  >
                    <Artwork
                      src={card.artwork}
                      alt={card.title}
                      className="w-full h-full group-hover:scale-[1.04] transition-transform duration-500"
                      rounded="rounded-none"
                      iconSize={42}
                    />

                    {/* Subtle top-left circular play indicator badge */}
                    <div className="absolute top-3 left-3 w-6 h-6 rounded-full bg-black/45 backdrop-blur-md border border-white/20 flex items-center justify-center text-white/85 pointer-events-none">
                      <AppIcon name="play" className="w-2.5 h-2.5 translate-x-[0.5px]" />
                    </div>

                    {/* Smooth bottom contrast scrim */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/38 to-transparent pointer-events-none" />

                    {/* Bottom title, subtitle, and optional circular play button */}
                    <div className="absolute inset-x-0 bottom-0 p-3.5 flex items-end justify-between gap-2.5">
                      <div className="min-w-0 flex-1 text-left">
                        <h3 className="font-display text-[19px] sm:text-[20px] font-bold text-white leading-tight truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                          {card.title}
                        </h3>
                        <p className="text-[12px] text-zinc-300/90 truncate mt-0.5">
                          {card.subtitle}
                        </p>
                      </div>

                      {showPlayAction ? (
                        <span className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg shrink-0 group-active:scale-90 transition-transform">
                          <AppIcon name="play" className="w-4 h-4 translate-x-[1px]" />
                        </span>
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-white/95 text-black flex items-center justify-center shadow-lg shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                          <AppIcon name="play" className="w-4 h-4 translate-x-[1px]" />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ====================================================================
            2. RECENTS
            Compact vertical list with square artwork, title, artist + play count, and vertical 3-dot button
           ==================================================================== */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Recents
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection(hasHistory ? 'recent' : 'library')}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              <span>See All</span>
              <AppIcon name="forward" className="w-3.5 h-3.5" />
            </button>
          </div>

          {homeLoading && !homeFeed && recentTracks.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[58px] flex items-center gap-3 px-1">
                  <div className="w-12 h-12 rounded-[11px] bg-zinc-200 dark:bg-zinc-900 animate-pulse shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-2/5 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
                    <div className="h-3 w-3/5 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              {recentTracks.slice(0, 3).map((track, idx) => {
                const liked = isTrackLiked(track.id);
                const menuKey = `recent_${track.id}`;
                const menuOpen = openMenuKey === menuKey;
                const userPlays = listeningStats?.trackStats?.[track.id]?.plays || 0;
                const playMetric = formatTrackPlayMetric(track, userPlays, idx);
                const primaryArtist = track.artist.split(',')[0].trim();

                return (
                  <div
                    key={menuKey}
                    className="relative h-[58px] flex items-center gap-3 px-1 rounded-2xl hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        playTrack(track, recentTracks);
                      }}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <Artwork
                        src={track.artwork}
                        alt={track.title}
                        className="w-12 h-12 shrink-0 border border-black/[0.08] dark:border-white/10"
                        rounded="rounded-[11px]"
                        iconSize={18}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                          {track.title}
                        </p>
                        <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400 truncate leading-snug mt-0.5 tabular-nums">
                          <span>{primaryArtist}</span>
                          <span aria-hidden="true" className="mx-1.5">
                            •
                          </span>
                          <span>{playMetric}</span>
                        </p>
                      </div>
                    </button>

                    {/* Vertical 3-dot options button */}
                    <button
                      type="button"
                      aria-label={`More options for ${track.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuKey(menuOpen ? null : menuKey);
                      }}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white active:scale-90 transition-all shrink-0"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-[18px] h-[18px]"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="5.5" r="1.75" />
                        <circle cx="12" cy="12" r="1.75" />
                        <circle cx="12" cy="18.5" r="1.75" />
                      </svg>
                    </button>

                    {menuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2 top-12 z-30 w-48 rounded-2xl wc-glass-dialog border border-black/[0.08] dark:border-white/14 p-1.5 text-xs text-zinc-900 dark:text-white shadow-2xl"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            addToQueue(track, true);
                            setOpenMenuKey(null);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-900 dark:text-zinc-100 hover:bg-black/[0.06] dark:hover:bg-white/10"
                        >
                          <AppIcon name="queue" className="w-3.5 h-3.5" />
                          Play Next
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            addToQueue(track, false);
                            setOpenMenuKey(null);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-900 dark:text-zinc-100 hover:bg-black/[0.06] dark:hover:bg-white/10"
                        >
                          <AppIcon name="queue" className="w-3.5 h-3.5" />
                          Add to Queue
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            toggleLikeTrack(track);
                            setOpenMenuKey(null);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-900 dark:text-zinc-100 hover:bg-black/[0.06] dark:hover:bg-white/10"
                        >
                          <AppIcon name="favorite" active={liked} className="w-3.5 h-3.5" />
                          {liked ? 'Remove Favorite' : 'Favorite Song'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPlaylistModalTrack(track);
                            setOpenMenuKey(null);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-zinc-900 dark:text-zinc-100 hover:bg-black/[0.06] dark:hover:bg-white/10"
                        >
                          <AppIcon name="add" className="w-3.5 h-3.5" />
                          Add to Playlist
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ====================================================================
            3. SONG MIXES
            Horizontal row of medium square cards with large artwork and bold overlay titles
           ==================================================================== */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Song mixes
            </h2>
          </div>

          {homeLoading && !homeFeed ? (
            <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-[128px] sm:w-[150px] h-[138px] sm:h-[160px] shrink-0 rounded-[20px] bg-zinc-200 dark:bg-zinc-900 animate-pulse border border-black/[0.06] dark:border-white/10"
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {songMixes.map((mix) => {
                const words = mix.title.split(' ');
                const isTwoWordMix = words.length === 2 && words[1].toLowerCase() === 'mix';

                return (
                  <button
                    key={mix.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      if (mix.tracks[0]) {
                        playTrack(mix.tracks[0], mix.tracks);
                      }
                    }}
                    className="group relative w-[128px] sm:w-[152px] h-[138px] sm:h-[162px] shrink-0 snap-start rounded-[20px] overflow-hidden bg-zinc-900 border border-black/[0.08] dark:border-white/12 shadow-[0_10px_22px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_12px_24px_-8px_rgba(0,0,0,0.75)] text-left select-none active:scale-[0.98] transition-transform"
                  >
                    <Artwork
                      src={mix.artwork}
                      alt={mix.title}
                      className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                      rounded="rounded-none"
                      iconSize={32}
                    />

                    {/* Top-left subtle play-circle indicator */}
                    <div className="absolute top-2.5 left-2.5 w-5 h-5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 flex items-center justify-center text-white/85 pointer-events-none">
                      <AppIcon name="play" className="w-2 h-2 translate-x-[0.5px]" />
                    </div>

                    {/* Soft mood-tinted bottom scrim */}
                    <div
                      className={`absolute inset-0 bg-gradient-to-t ${mix.tintClass} pointer-events-none`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/22 to-transparent pointer-events-none" />

                    {/* Bold title overlay near bottom */}
                    <div className="absolute inset-x-0 bottom-0 p-3">
                      {isTwoWordMix ? (
                        <h3 className="font-display text-[17.5px] sm:text-[19px] font-bold text-white leading-[1.12] tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
                          <span className="block">{words[0]}</span>
                          <span className="block">{words[1]}</span>
                        </h3>
                      ) : (
                        <h3 className="font-display text-[17px] sm:text-[18.5px] font-bold text-white leading-[1.15] tracking-tight line-clamp-2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
                          {mix.title}
                        </h3>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* ====================================================================
            4. LISTEN AGAIN
            Compact horizontal strip of rich square album/track artwork cards
           ==================================================================== */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Listen again
            </h2>
            <button
              type="button"
              onClick={() => setActiveSection(hasHistory ? 'recent' : 'library')}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              <span>See All</span>
              <AppIcon name="forward" className="w-3.5 h-3.5" />
            </button>
          </div>

          {homeLoading && !homeFeed ? (
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="w-[96px] sm:w-[116px] h-[96px] sm:h-[116px] shrink-0 rounded-[18px] bg-zinc-200 dark:bg-zinc-900 animate-pulse border border-black/[0.06] dark:border-white/10"
                />
              ))}
            </div>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              {listenAgainTracks.map((track) => (
                <button
                  key={`listen_again_${track.id}`}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    playTrack(track, listenAgainTracks);
                  }}
                  aria-label={`Play ${track.title} by ${track.artist}`}
                  className="group relative w-[96px] sm:w-[116px] h-[96px] sm:h-[116px] shrink-0 snap-start rounded-[18px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/12 shadow-[0_8px_18px_-6px_rgba(0,0,0,0.18)] dark:shadow-[0_8px_20px_-6px_rgba(0,0,0,0.7)] active:scale-95 transition-transform select-none"
                >
                  <Artwork
                    src={track.artwork}
                    alt={track.title}
                    className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                    rounded="rounded-none"
                    iconSize={28}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2">
                    <span className="text-[11px] font-semibold text-white truncate w-full text-left">
                      {track.title}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
