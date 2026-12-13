import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
// Use unified getBestArtworkUrl helper for track artwork on Home screen
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';
import { Artwork } from '../components/Artwork';
import { AutoMarqueeText } from '../components/AutoMarqueeText';
import { triggerHaptic } from '../lib/haptics';
import {
  buildPersonalizedTopPicks,
  buildUserTasteProfile,
  rankTrendingTracks,
  type DiscoveryExpansionPayload,
} from '../lib/recommendations';
import { buildRecentlyPlayedTracks } from '../lib/libraryHelpers';
import { filterMusicOnlyTracks, filterHomeVideos, isMusicOnlyTrack } from '../lib/musicFilter';
import { getTimeGreetingText, getWaveChordHeaderLogoSrc } from '../lib/homeHeader';
import { TopPicksCarousel } from '../components/home/TopPicksCarousel';
import { RecentsCarousel } from '../components/home/RecentsCarousel';
import { SongOptionsMenu } from '../components/SongOptionsMenu';
import { loadDislikedTrackIds, subscribeDislikedTracks } from '../lib/playlistPins';
import { AllMoodsModal, FindYourMoodCarousel } from '../components/home/FindYourMoodCarousel';
import { AlbumsAndSinglesCarousel } from '../components/home/AlbumsAndSinglesCarousel';
import {
  buildAlbumsAndSinglesList,
  type AlbumsAndSinglesItem,
} from '../lib/albumsAndSingles';
import { buildDisplayMoodCategories } from '../lib/moodRecommendations';
import {
  buildTopPicksCards,
  normalizeArtistLookupKey,
  selectTopPickArtistSeeds,
  type ArtistEnrichmentRecord,
  type TopPickCardModel,
} from '../lib/topPicksCards';
import type { Track } from '../types/music';

const EMPTY_EXPANSION: DiscoveryExpansionPayload = {
  tracks: [],
  albums: [],
  artists: [],
};

const expansionCache = new Map<string, { data: DiscoveryExpansionPayload; at: number }>();
const artistEnrichmentCache = new Map<string, { data: ArtistEnrichmentRecord; at: number }>();
const EXPANSION_TTL_MS = 10 * 60 * 1000;
const ARTIST_ENRICH_TTL_MS = 30 * 60 * 1000;
let lastHomeAutoRefreshAt = Date.now();

interface SongMixCard {
  id: string;
  title: string;
  artwork?: string;
  tintClass: string;
  tracks: Track[];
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
    exploreCategories,
    playTrack,
    setActiveSection,
    setAccountMenuOpen,
    setNowPlayingOpen,
    navigateToArtist,
    navigateToAlbum,
    navigateToCategory,
    pushToast,
  } = useWaveChord();

  const [recentsMenuState, setRecentsMenuState] = useState<{
    track: Track;
    anchorY: number | null;
  } | null>(null);
  const [dislikedIds, setDislikedIds] = useState<string[]>(() =>
    loadDislikedTrackIds(user?.uid || 'default')
  );
  const [allMoodsOpen, setAllMoodsOpen] = useState(false);
  const [expansion, setExpansion] = useState<DiscoveryExpansionPayload>(EMPTY_EXPANSION);
  const [artistEnrichments, setArtistEnrichments] = useState<
    Record<string, ArtistEnrichmentRecord>
  >({});
  const prevLangKeyRef = useRef<string>(preferences.preferredLanguages.join(','));

  useEffect(() => {
    const owner = user?.uid || 'default';
    setDislikedIds(loadDislikedTrackIds(owner));
    return subscribeDislikedTracks(() => {
      setDislikedIds(loadDislikedTrackIds(owner));
    });
  }, [user?.uid]);

  useEffect(() => {
    if (!allMoodsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAllMoodsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allMoodsOpen]);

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
        dislikedTrackIds: dislikedIds,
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
      dislikedIds,
    ]
  );

  // Scope discovery expansion cache strictly by verified Firebase UID and active YTM profile ID
  const accountScopeKey = `${user?.uid || 'anon'}::${
    ytMusicStatus?.connected ? ytMusicStatus?.activeProfile?.id || 'default' : 'none'
  }`;
  const activeScopeRef = useRef<string>(accountScopeKey);

  useEffect(() => {
    if (activeScopeRef.current !== accountScopeKey) {
      activeScopeRef.current = accountScopeKey;
      expansionCache.clear();
      setExpansion(EMPTY_EXPANSION);
    }
  }, [accountScopeKey]);

  // Silently fetch related artists, new releases, and albums matching user's live taste profile
  const seedSignature = `music_v4::${accountScopeKey}::${tasteProfile.seedQueries.join('|')}::${
    preferences.explicitFilter ? '1' : '0'
  }`;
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
    const requestScope = accountScopeKey;
    const explicit = preferences.explicitFilter ? 'true' : 'false';

    Promise.allSettled(
      queries.slice(0, 2).map((q) =>
        fetch(`/api/search?q=${encodeURIComponent(q)}&filter=all&explicitFilter=${explicit}`).then((r) =>
          r.ok ? r.json() : null
        )
      )
    )
      .then((results) => {
        if (cancelled || activeScopeRef.current !== requestScope) return;
        const tracks: Track[] = [];
        const albums: DiscoveryExpansionPayload['albums'] = [];
        const artists: DiscoveryExpansionPayload['artists'] = [];

        for (const res of results) {
          if (res.status !== 'fulfilled' || !res.value) continue;
          if (Array.isArray(res.value.tracks)) tracks.push(...res.value.tracks);
          if (Array.isArray(res.value.albums)) albums.push(...res.value.albums);
          if (Array.isArray(res.value.artists)) artists.push(...res.value.artists);
        }

        const musicExpansionTracks = filterMusicOnlyTracks(tracks, 'recommendation');
        const nextData: DiscoveryExpansionPayload = {
          tracks: musicExpansionTracks.slice(0, 24),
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
  }, [accountScopeKey, seedSignature, preferences.explicitFilter, tasteProfile.seedQueries]);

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
    const remoteHistory = ytMusicStatus?.connected
      ? filterMusicOnlyTracks(ytMusicLibrary?.historyTracks || [], 'history')
      : [];
    return buildRecentlyPlayedTracks(history, remoteHistory, [], 12);
  }, [history, ytMusicStatus?.connected, ytMusicLibrary?.historyTracks]);

  const hasHistory =
    history.some((h) => isMusicOnlyTrack(h.track, 'history')) ||
    Boolean(
      ytMusicStatus?.connected &&
        filterMusicOnlyTracks(ytMusicLibrary?.historyTracks || [], 'history').length > 0
    );

  const artistSeedNames = useMemo(
    () =>
      selectTopPickArtistSeeds({
        tasteProfile,
        topPicks,
        favoriteArtists,
        expansion,
        homeFeed,
      }),
    [tasteProfile, topPicks, favoriteArtists, expansion, homeFeed]
  );

  const artistSeedKey = artistSeedNames.join('|');
  useEffect(() => {
    if (artistSeedNames.length === 0) return;

    const immediate: Record<string, ArtistEnrichmentRecord> = {};
    const toFetch: string[] = [];
    const now = Date.now();

    for (const seed of artistSeedNames) {
      const k = normalizeArtistLookupKey(seed);
      if (!k) continue;
      const cached = artistEnrichmentCache.get(k);
      if (cached && now - cached.at < ARTIST_ENRICH_TTL_MS) {
        immediate[k] = cached.data;
      } else {
        toFetch.push(seed);
      }
    }

    if (Object.keys(immediate).length > 0) {
      setArtistEnrichments((prev) => ({ ...prev, ...immediate }));
    }

    if (toFetch.length === 0) return;
    let cancelled = false;
    const requestScope = accountScopeKey;

    Promise.allSettled(
      toFetch.map((name) =>
        fetch(`/api/artist?name=${encodeURIComponent(name)}`).then((r) => (r.ok ? r.json() : null))
      )
    )
      .then((results) => {
        if (cancelled || activeScopeRef.current !== requestScope) return;
        const fresh: Record<string, ArtistEnrichmentRecord> = {};
        results.forEach((res, idx) => {
          if (res.status !== 'fulfilled' || !res.value?.artist?.name) return;
          const seedKey = normalizeArtistLookupKey(toFetch[idx]);
          const canonicalKey = normalizeArtistLookupKey(res.value.artist.name);
          const record: ArtistEnrichmentRecord = {
            name: res.value.artist.name,
            artwork: res.value.artist.artwork || '',
            followerCount: res.value.artist.followerCount,
            genre: res.value.artist.genre,
            relatedArtists: Array.isArray(res.value.relatedArtists)
              ? res.value.relatedArtists
              : [],
            tracks: Array.isArray(res.value.tracks) ? res.value.tracks : [],
            latestRelease: res.value.latestRelease || null,
            albums: Array.isArray(res.value.albums) ? res.value.albums : [],
            singles: Array.isArray(res.value.singles) ? res.value.singles : [],
          };
          if (seedKey) {
            artistEnrichmentCache.set(seedKey, { data: record, at: Date.now() });
            fresh[seedKey] = record;
          }
          if (canonicalKey && canonicalKey !== seedKey) {
            artistEnrichmentCache.set(canonicalKey, { data: record, at: Date.now() });
            fresh[canonicalKey] = record;
          }
        });
        if (Object.keys(fresh).length > 0) {
          setArtistEnrichments((prev) => ({ ...prev, ...fresh }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [accountScopeKey, artistSeedKey, artistSeedNames]);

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
        const cleanMixTracks = filterMusicOnlyTracks(m.tracks || [], 'recommendation');
        if (!cleanMixTracks.length) continue;
        cards.push({
          id: `ytm-${m.id}`,
          title: m.title,
          artwork: m.artwork || cleanMixTracks[0]?.artwork,
          tintClass: 'from-emerald-900/75 via-zinc-950/40 to-transparent',
          tracks: cleanMixTracks,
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
      if (!t?.id || !t.artwork || seen.has(t.id) || !isMusicOnlyTrack(t, 'history')) return;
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
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );

  useEffect(() => {
    const syncHour = () => setCurrentHour(new Date().getHours());
    const intervalId = window.setInterval(syncHour, 60_000);
    window.addEventListener('visibilitychange', syncHour);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', syncHour);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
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

  const greetingText = useMemo(
    () => getTimeGreetingText(currentHour, userFirstName),
    [currentHour, userFirstName]
  );

  const headerLogoSrc = useMemo(
    () => getWaveChordHeaderLogoSrc(preferences.theme, systemPrefersDark),
    [preferences.theme, systemPrefersDark]
  );

  const moodCategories = useMemo(
    () => buildDisplayMoodCategories(exploreCategories),
    [exploreCategories]
  );

  const topPickCards = useMemo<TopPickCardModel[]>(
    () =>
      buildTopPicksCards({
        userFirstName,
        topPicks,
        homeFeed,
        personalizedTrending,
        recentTracks,
        likedTracks,
        favoriteArtists,
        exploreCategories,
        tasteProfile,
        expansion,
        artistEnrichments,
        hideVideosFromHome: Boolean(preferences.hideVideosFromHome),
      }),
    [
      userFirstName,
      topPicks,
      homeFeed,
      personalizedTrending,
      recentTracks,
      likedTracks,
      favoriteArtists,
      exploreCategories,
      tasteProfile,
      expansion,
      artistEnrichments,
      preferences.hideVideosFromHome,
    ]
  );

  const handleSelectTopPickCard = (card: TopPickCardModel) => {
    triggerHaptic('selection');
    const action = card.action;
    if (action.kind === 'play') {
      playTrack(action.track, action.queue);
    } else if (action.kind === 'album') {
      navigateToAlbum(action.album);
    } else if (action.kind === 'artist') {
      navigateToArtist(action.artist);
    } else if (action.kind === 'category') {
      navigateToCategory?.(action.category);
    }
  };

  const filteredRecentTracks = useMemo(
    () => filterHomeVideos(recentTracks, Boolean(preferences.hideVideosFromHome)),
    [recentTracks, preferences.hideVideosFromHome]
  );

  const albumsAndSingles = useMemo<AlbumsAndSinglesItem[]>(
    () =>
      buildAlbumsAndSinglesList({
        homeFeed,
        expansion,
        artistEnrichments,
        tasteProfile,
        savedAlbums,
        ytMusicConnected: Boolean(ytMusicStatus?.connected),
        ytMusicLibrary,
        spotifyConnected: Boolean(spotifyStatus?.connected),
        spotifyLibrary,
        likedTracks,
        recentTracks,
        personalizedTrending,
        hideVideosFromHome: Boolean(preferences.hideVideosFromHome),
      }),
    [
      homeFeed,
      expansion,
      artistEnrichments,
      tasteProfile,
      savedAlbums,
      ytMusicStatus?.connected,
      ytMusicLibrary,
      spotifyStatus?.connected,
      spotifyLibrary,
      likedTracks,
      recentTracks,
      personalizedTrending,
      preferences.hideVideosFromHome,
    ]
  );

  const handleSelectAlbumOrSingle = (item: AlbumsAndSinglesItem) => {
    triggerHaptic('selection');
    if (item.action.kind === 'album') {
      navigateToAlbum(item.action.album);
    } else if (item.action.kind === 'play') {
      playTrack(item.action.track, [item.action.track]);
    }
  };

  const filteredSongMixes = useMemo(
    () =>
      songMixes
        .map((mix) => ({
          ...mix,
          tracks: filterHomeVideos(mix.tracks, Boolean(preferences.hideVideosFromHome)),
        }))
        .filter((m) => m.tracks.length > 0),
    [songMixes, preferences.hideVideosFromHome]
  );

  const filteredListenAgain = useMemo(
    () => filterHomeVideos(listenAgainTracks, Boolean(preferences.hideVideosFromHome)),
    [listenAgainTracks, preferences.hideVideosFromHome]
  );

  return (
    <div className="relative min-h-screen w-full wc-canvas-bg text-zinc-950 dark:text-white overflow-x-clip pb-8">
      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 space-y-6">
        {/* Phase 1 Compact Home Header (Part A logo size correction: ~18% larger) */}
        <header
          className="flex items-center justify-between gap-3 pr-12 sm:pr-14"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0 h-11">
            <img
              src={headerLogoSrc}
              alt="WaveChord"
              decoding="async"
              draggable={false}
              className="w-[31px] h-[31px] sm:w-[33px] sm:h-[33px] object-contain shrink-0 select-none"
            />
            <h1 className="font-display text-[15px] sm:text-[16px] font-semibold tracking-[-0.01em] leading-none text-zinc-900 dark:text-white truncate">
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
            1. TOP PICKS FOR YOU (Phase 2 Portrait Carousel)
           ==================================================================== */}
        {!preferences.hideTopPicksForYou && (topPickCards.length > 0 || (homeLoading && !homeFeed)) && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
                Top Picks for You
              </h2>
            </div>

            <TopPicksCarousel
              cards={topPickCards}
              loading={Boolean(homeLoading && !homeFeed && topPickCards.length === 0)}
              onSelectCard={handleSelectTopPickCard}
              reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
            />
          </section>
        )}

        {/* ====================================================================
            2. RECENTS (Phase 3 4-Row Column Carousel directly below Top Picks)
           ==================================================================== */}
        {!preferences.hideRecents && filteredRecentTracks.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
              Recents
            </h2>

            <RecentsCarousel
              tracks={filteredRecentTracks}
              reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
              onPlayTrack={(track) => {
                triggerHaptic('selection');
                playTrack(track, filteredRecentTracks);
              }}
              onOpenTrackMenu={(track, anchorY) => {
                triggerHaptic('selection');
                setRecentsMenuState({ track, anchorY: anchorY ?? null });
              }}
            />
          </section>
        )}

        {/* ====================================================================
            3. FIND YOUR MOOD (Phase 4 Worldwide Square Mood Carousel)
           ==================================================================== */}
        {!preferences.hideFindYourMood && moodCategories.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
                Find Your Mood
              </h2>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setAllMoodsOpen(true);
                }}
                className="text-[14px] font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition-colors cursor-pointer"
              >
                Show all
              </button>
            </div>

            <FindYourMoodCarousel
              categories={moodCategories}
              onSelectCategory={(cat) => {
                triggerHaptic('selection');
                navigateToCategory?.(cat);
              }}
            />
          </section>
        )}

        {/* ====================================================================
            4. ALBUMS & SINGLES (Worldwide Albums, Singles & EPs Carousel)
           ==================================================================== */}
        {(albumsAndSingles.length > 0 || (homeLoading && !homeFeed)) && (
          <section className="space-y-3" aria-label="Albums & Singles">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
                Albums &amp; Singles
              </h2>
            </div>

            <AlbumsAndSinglesCarousel
              items={albumsAndSingles}
              loading={Boolean(homeLoading && !homeFeed && albumsAndSingles.length === 0)}
              onSelectItem={handleSelectAlbumOrSingle}
              reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
            />
          </section>
        )}

        {/* ====================================================================
            5. SONG MIXES
           ==================================================================== */}
        {songMixes.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[20px] sm:text-[22px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Song mixes
              </h2>
            </div>

            <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
              {songMixes
                .map((mix) => ({
                  ...mix,
                  tracks: filterHomeVideos(mix.tracks, Boolean(preferences.hideVideosFromHome)),
                }))
                .filter((mix) => mix.tracks.length > 0)
                .map((mix) => (
                    <button
                      key={mix.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        if (mix.tracks[0]) {
                          playTrack(mix.tracks[0], mix.tracks);
                        }
                      }}
                      className="group relative w-[128px] sm:w-[152px] h-[138px] sm:h-[162px] shrink-0 snap-start rounded-[20px] overflow-hidden bg-zinc-900 ring-1 ring-inset ring-white/15 shadow-[0_12px_24px_-10px_rgba(0,0,0,0.26)] dark:shadow-[0_14px_26px_-10px_rgba(0,0,0,0.75)] text-left select-none active:scale-[0.98] transition-transform"
                    >
                      <Artwork
                        src={mix.artwork}
                        alt={mix.title}
                        className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                        rounded="rounded-none"
                        iconSize={32}
                      />

                      <div className="absolute top-2.5 left-2.5 w-5 h-5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 flex items-center justify-center text-white/85 pointer-events-none">
                        <AppIcon name="play" className="w-2 h-2 translate-x-[0.5px]" />
                      </div>

                      <div
                        className={`absolute inset-0 bg-gradient-to-t ${mix.tintClass} pointer-events-none`}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/22 to-transparent pointer-events-none" />

                      <div className="absolute inset-x-0 bottom-0 p-3 min-w-0">
                        <AutoMarqueeText
                          as="h3"
                          text={mix.title}
                          resetKey={mix.id}
                          reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
                          className="font-display text-[17px] sm:text-[18.5px] font-bold text-white leading-[1.15] tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
                        />
                      </div>
                    </button>
                  ))}
            </div>
          </section>
        )}

        {/* ====================================================================
            5. LISTEN AGAIN
           ==================================================================== */}
        {filteredListenAgain.length > 0 && (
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

            <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
              {filteredListenAgain.map((track) => (
                <button
                  key={`listen_again_${track.id}`}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    playTrack(track, filteredListenAgain);
                  }}
                  aria-label={`Play ${track.title} by ${track.artist}`}
                  className="group relative w-[96px] sm:w-[116px] h-[96px] sm:h-[116px] shrink-0 snap-start rounded-[18px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 ring-1 ring-inset ring-white/15 shadow-[0_10px_20px_-8px_rgba(0,0,0,0.2)] dark:shadow-[0_10px_22px_-8px_rgba(0,0,0,0.72)] active:scale-95 transition-transform select-none"
                >
                  <Artwork
                    src={getBestArtworkUrl(track)}
                    fallbackUrls={getBestArtworkCandidates(track)}
                    alt={track.title}
                    className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                    rounded="rounded-none"
                    iconSize={28}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2 min-w-0">
                    <AutoMarqueeText
                      as="span"
                      text={track.title}
                      resetKey={`la_${track.id}`}
                      reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
                      className="text-[11px] font-semibold text-white"
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <SongOptionsMenu
        track={recentsMenuState?.track || null}
        anchorY={recentsMenuState?.anchorY ?? null}
        context="recents"
        contextQueue={filteredRecentTracks}
        onClose={() => setRecentsMenuState(null)}
        reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
      />

      <AllMoodsModal
        open={allMoodsOpen}
        categories={moodCategories}
        onClose={() => setAllMoodsOpen(false)}
        onSelectCategory={(cat) => {
          triggerHaptic('selection');
          navigateToCategory?.(cat);
        }}
      />
    </div>
  );
};
