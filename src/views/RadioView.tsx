import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Radio as RadioIcon } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { AutoMarqueeText } from '../components/AutoMarqueeText';
import { TrackRow } from '../components/TrackRow';
import { PlaylistDetailView } from '../components/playlist/PlaylistDetailView';
import { useWaveChord } from '../context/WaveChordContext';
import { triggerHaptic } from '../lib/haptics';
import { WAVECHORD_HEADER_DARK_LOGO } from '../lib/homeHeader';
import { loadDislikedTrackIds, subscribeDislikedTracks } from '../lib/playlistPins';
import { filterHomeVideos, filterMusicOnlyTracks, isMusicOnlyTrack } from '../lib/musicFilter';
import {
  buildUserTasteProfile,
  type DiscoveryExpansionPayload,
} from '../lib/recommendations';
import {
  buildRadioStationsAndMixes,
  FEATURED_RADIO_CARDS,
  type FeaturedRadioCardDef,
  type FeaturedRadioStationId,
  type PersonalMixCardModel,
} from '../lib/radioMixes';
import type { Playlist, Track } from '../types/music';

interface MoodSectionDef {
  id: string;
  title: string;
  query: string;
  fallbackGradient: string;
  mixes: {
    id: string;
    title: string;
    subtitle: string;
    query: string;
  }[];
}

const MOOD_SECTIONS: MoodSectionDef[] = [
  {
    id: 'sleep',
    title: 'Sleep',
    query: 'ambient sleep piano calm',
    fallbackGradient: 'linear-gradient(135deg, #1e293b 0%, #0891b2 100%)',
    mixes: [
      { id: 'sleep-supermix', title: 'Sleep Supermix', subtitle: 'Calm ambient piano & deep sleep soundscapes', query: 'ambient sleep piano calm' },
      { id: 'sleep-1', title: 'Peaceful Bedtime', subtitle: 'Soft melodies for drifting off', query: 'peaceful bedtime piano' },
      { id: 'sleep-2', title: 'Midnight Starlight', subtitle: 'Drifting synth & night acoustics', query: 'night ambient chill' },
    ],
  },
  {
    id: 'energy',
    title: 'Energy',
    query: 'pump up pop dance hits',
    fallbackGradient: 'linear-gradient(135deg, #15803d 0%, #ca8a04 100%)',
    mixes: [
      { id: 'energy-supermix', title: 'Energy Supermix', subtitle: 'High-voltage anthems & electrifying beats', query: 'pump up pop dance hits' },
      { id: 'energy-1', title: 'Electric Rush', subtitle: 'Upbeat club & electronic pulses', query: 'electric dance hits' },
      { id: 'energy-2', title: 'Power Drive', subtitle: 'Fast-paced rock & festival pop', query: 'festival pop workout' },
    ],
  },
  {
    id: 'chill',
    title: 'Chill',
    query: 'chill coffee shop acoustic blend',
    fallbackGradient: 'linear-gradient(135deg, #0e7490 0%, #1d4ed8 100%)',
    mixes: [
      { id: 'chill-supermix', title: 'Chill Supermix', subtitle: 'Laid-back grooves & warm coffeehouse acoustics', query: 'chill coffee shop acoustic blend' },
      { id: 'chill-1', title: 'Sunset Lounge', subtitle: 'Smooth downtempo & breeze electronic', query: 'downtempo lounge chill' },
      { id: 'chill-2', title: 'Cozy Afternoon', subtitle: 'Acoustic guitar & mellow jazz vibes', query: 'cozy acoustic jazz' },
    ],
  },
  {
    id: 'focus',
    title: 'Focus',
    query: 'lofi loft study instrumental',
    fallbackGradient: 'linear-gradient(135deg, #1d4ed8 0%, #3b82f6 100%)',
    mixes: [
      { id: 'focus-supermix', title: 'Focus Supermix', subtitle: 'Continuous instrumental flow for deep concentration', query: 'lofi loft study instrumental' },
      { id: 'focus-1', title: 'Deep Focus', subtitle: 'Minimal electronic & study soundscapes', query: 'deep focus instrumental' },
      { id: 'focus-2', title: 'Vinyl Study', subtitle: 'Warm vinyl crackle & soft keys', query: 'lofi study beats' },
    ],
  },
  {
    id: 'feel-good',
    title: 'Feel Good',
    query: 'sunshine indie pop',
    fallbackGradient: 'linear-gradient(135deg, #db2777 0%, #9333ea 100%)',
    mixes: [
      { id: 'feelgood-supermix', title: 'Feel Good Supermix', subtitle: 'Sunny melodies & joyful feel-good anthems', query: 'sunshine indie pop' },
      { id: 'feelgood-1', title: 'Pure Sunshine', subtitle: 'Upbeat feel-good pop & indie', query: 'happy feel good pop' },
      { id: 'feelgood-2', title: 'Good Vibes Only', subtitle: 'Optimistic grooves & bright rhythms', query: 'uplifting pop hits' },
    ],
  },
  {
    id: 'workout',
    title: 'Workout',
    query: 'high energy workout gym beats',
    fallbackGradient: 'linear-gradient(135deg, #ea580c 0%, #dc2626 100%)',
    mixes: [
      { id: 'workout-supermix', title: 'Workout Supermix', subtitle: 'High-octane gym beats & training rhythms', query: 'high energy workout gym beats' },
      { id: 'workout-1', title: 'Cardio Push', subtitle: 'Relentless bass & running motivation', query: 'cardio running beats' },
      { id: 'workout-2', title: 'Heavy Iron', subtitle: 'Powerlifting hip-hop & electronic', query: 'gym workout electronic' },
    ],
  },
  {
    id: 'sad',
    title: 'Sad Songs',
    query: 'melancholy piano ballad',
    fallbackGradient: 'linear-gradient(135deg, #4b5563 0%, #374151 100%)',
    mixes: [
      { id: 'sad-supermix', title: 'Sad Songs Supermix', subtitle: 'Tearful piano ballads & reflective vocals', query: 'melancholy piano ballad' },
      { id: 'sad-1', title: 'Late Night Tears', subtitle: 'Heartbreak melodies & lonely acoustics', query: 'sad heartbreak acoustic' },
      { id: 'sad-2', title: 'Melancholy Echoes', subtitle: 'Slow tempo & emotional strings', query: 'sad emotional songs' },
    ],
  },
  {
    id: 'romance',
    title: 'Romance',
    query: 'romantic love melody',
    fallbackGradient: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
    mixes: [
      { id: 'romance-supermix', title: 'Romance Supermix', subtitle: 'Intimate love songs & candlelit melodies', query: 'romantic love melody' },
      { id: 'romance-1', title: 'Twilight Romance', subtitle: 'Soft R&B & dreamy serenades', query: 'romantic r&b soul' },
      { id: 'romance-2', title: 'Starlit Evening', subtitle: 'Sensual strings & acoustic devotion', query: 'love acoustic ballads' },
    ],
  },
  {
    id: 'party',
    title: 'Party',
    query: 'party dance club hits',
    fallbackGradient: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)',
    mixes: [
      { id: 'party-supermix', title: 'Party Supermix', subtitle: 'Ultimate club anthems & dancefloor bangers', query: 'party dance club hits' },
      { id: 'party-1', title: 'Weekend Night', subtitle: 'High-energy dance & radio smash hits', query: 'party hits dance' },
      { id: 'party-2', title: 'Floor Filler', subtitle: 'Electronic bass & unstoppable rhythm', query: 'club dance hits' },
    ],
  },
];

const EMPTY_EXPANSION: DiscoveryExpansionPayload = {
  tracks: [],
  albums: [],
  artists: [],
};

const radioExpansionCache = new Map<string, { data: DiscoveryExpansionPayload; at: number }>();
const stationTracksCache = new Map<string, Track[]>();
const EXPANSION_TTL_MS = 10 * 60 * 1000;

interface MixArtworkSquareProps {
  mix: PersonalMixCardModel;
}

const MixArtworkSquare: React.FC<MixArtworkSquareProps> = ({ mix }) => {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const uniqueArtworks = useMemo(
    () =>
      Array.from(
        new Set(
          mix.tracks
            .map((t) => t.artwork)
            .filter((src): src is string => Boolean(src) && !failedUrls[src])
        )
      ),
    [mix.tracks, failedUrls]
  );

  const markFailed = (url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  if (uniqueArtworks.length >= 4) {
    return (
      <div className="grid grid-cols-2 grid-rows-2 gap-0 w-full h-full group-hover:scale-[1.03] transition-transform duration-500">
        {uniqueArtworks.slice(0, 4).map((src, i) => (
          <img
            key={`${mix.id}_art_${i}`}
            src={src}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => markFailed(src)}
            className="w-full h-full object-cover block"
          />
        ))}
      </div>
    );
  }

  return (
    <Artwork
      imgKey={mix.id}
      src={uniqueArtworks[0] || mix.artwork}
      alt={mix.title}
      className="w-full h-full group-hover:scale-[1.03] transition-transform duration-500"
      rounded="rounded-none"
      iconSize={36}
    />
  );
};

export const RadioView: React.FC = () => {
  const {
    homeFeed,
    homeLoading,
    history,
    listeningStats,
    likedTracks,
    playlists,
    favoriteArtists,
    savedAlbums,
    localFiles,
    offlineFiles,
    ytMusicStatus,
    ytMusicLibrary,
    spotifyStatus,
    spotifyLibrary,
    currentTrack,
    preferences,
    user,
    setAccountMenuOpen,
    playTrack,
    pushToast,
  } = useWaveChord();

  const [selectedMixPlaylist, setSelectedMixPlaylist] = useState<Playlist | null>(null);
  const [loadingStationId, setLoadingStationId] = useState<string | null>(null);
  const [activeStationTitle, setActiveStationTitle] = useState<string | null>(null);
  const [stationTracks, setStationTracks] = useState<Track[]>([]);
  const [emptyStationNotice, setEmptyStationNotice] = useState<{
    id: FeaturedRadioStationId;
    title: string;
    message: string;
  } | null>(null);
  const [expansion, setExpansion] = useState<DiscoveryExpansionPayload>(EMPTY_EXPANSION);
  const [isScrolled, setIsScrolled] = useState(false);

  const accountScopeKey = `${user?.uid || 'anon'}::${
    ytMusicStatus?.connected ? ytMusicStatus?.activeProfile?.id || 'default' : 'none'
  }`;
  const activeScopeRef = useRef(accountScopeKey);

  useEffect(() => {
    if (activeScopeRef.current !== accountScopeKey) {
      activeScopeRef.current = accountScopeKey;
      radioExpansionCache.clear();
      setExpansion(EMPTY_EXPANSION);
      setSelectedMixPlaylist(null);
      setEmptyStationNotice(null);
    }
  }, [accountScopeKey]);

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

  const [dislikedIds, setDislikedIds] = useState<string[]>(() =>
    loadDislikedTrackIds(user?.uid || 'default')
  );

  useEffect(() => {
    const owner = user?.uid || 'default';
    setDislikedIds(loadDislikedTrackIds(owner));
    return subscribeDislikedTracks(() => {
      setDislikedIds(loadDislikedTrackIds(owner));
    });
  }, [user?.uid]);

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

  // Silent worldwide search expansion seeded by user's live taste profile
  const seedSignature = `radio_v1::${accountScopeKey}::${tasteProfile.seedQueries.join('|')}::${
    preferences.explicitFilter ? '1' : '0'
  }`;
  useEffect(() => {
    const queries = tasteProfile.seedQueries;
    if (queries.length === 0) {
      setExpansion(EMPTY_EXPANSION);
      return;
    }

    const cached = radioExpansionCache.get(seedSignature);
    if (cached && Date.now() - cached.at < EXPANSION_TTL_MS) {
      setExpansion(cached.data);
      return;
    }

    let cancelled = false;
    const requestScope = accountScopeKey;
    const explicit = preferences.explicitFilter ? 'true' : 'false';

    Promise.allSettled(
      queries.slice(0, 2).map((q) =>
        fetch(`/api/search?q=${encodeURIComponent(q)}&filter=all&explicitFilter=${explicit}`).then(
          (r) => (r.ok ? r.json() : null)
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

        const nextData: DiscoveryExpansionPayload = {
          tracks: filterMusicOnlyTracks(tracks, 'recommendation').slice(0, 24),
          albums: albums.slice(0, 12),
          artists: artists.slice(0, 12),
        };
        radioExpansionCache.set(seedSignature, { data: nextData, at: Date.now() });
        setExpansion(nextData);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [accountScopeKey, seedSignature, preferences.explicitFilter, tasteProfile.seedQueries]);

  const radioBundle = useMemo(
    () =>
      buildRadioStationsAndMixes({
        homeFeed,
        expansion,
        tasteProfile,
        history,
        listeningStats,
        likedTracks,
        favoriteArtists,
        savedAlbums,
        localTracks: localFiles.map((f) => f.track),
        offlineTracks: offlineFiles.map((f) => f.track),
        ytMusicConnected: Boolean(ytMusicStatus?.connected),
        ytMusicLibrary,
        spotifyConnected: Boolean(spotifyStatus?.connected),
        spotifyLibrary,
        preferredLanguages: preferences.preferredLanguages,
        hideVideosFromHome: Boolean(preferences.hideVideosFromHome),
        ownerName: user?.displayName || ytMusicStatus?.activeProfile?.name || 'WaveChord',
      }),
    [
      homeFeed,
      expansion,
      tasteProfile,
      history,
      listeningStats,
      likedTracks,
      favoriteArtists,
      savedAlbums,
      localFiles,
      offlineFiles,
      ytMusicStatus?.connected,
      ytMusicStatus?.activeProfile?.name,
      ytMusicLibrary,
      spotifyStatus?.connected,
      spotifyLibrary,
      preferences.preferredLanguages,
      preferences.hideVideosFromHome,
      user?.displayName,
    ]
  );

  // Open Mix Detail View using existing PlaylistDetailView when tapping any card in "Your Mixes"
  if (selectedMixPlaylist) {
    return (
      <PlaylistDetailView
        playlist={selectedMixPlaylist}
        onBack={() => setSelectedMixPlaylist(null)}
      />
    );
  }

  const startStationPlayback = async (title: string, tracks: Track[]) => {
    if (tracks.length === 0) return;
    setEmptyStationNotice(null);
    setActiveStationTitle(title);
    setStationTracks(tracks);
    await playTrack(tracks[0], tracks);
  };

  const handleFeaturedCardPress = async (card: FeaturedRadioCardDef) => {
    triggerHaptic('selection');
    setEmptyStationNotice(null);
    const cachedStation = stationTracksCache.get(`featured_${card.id}`);
    const baseTracks =
      radioBundle.stations[card.id].length > 0
        ? radioBundle.stations[card.id]
        : cachedStation || [];

    // Instant playback when station already has verified tracks
    if (card.id === 'supermix' || card.id === 'replay' || card.id === 'liked') {
      if (baseTracks.length === 0) {
        setEmptyStationNotice({
          id: card.id,
          title: card.emptyTitle,
          message: card.emptyMessage,
        });
        pushToast(card.emptyMessage, 'info');
        return;
      }
      await startStationPlayback(card.title, baseTracks);
      return;
    }

    // Discover Mix: use real discovery tracks, or dynamically search worldwide taste seeds if pool is sparse
    if (card.id === 'discover') {
      if (baseTracks.length >= 6) {
        await startStationPlayback(card.title, baseTracks);
        return;
      }
      const query =
        tasteProfile.seedQueries[0] ||
        tasteProfile.topGenres[0] ||
        `${preferences.preferredLanguages[0] || 'English'} new indie pop`;
      setLoadingStationId(card.id);
      try {
        const explicit = preferences.explicitFilter ? 'true' : 'false';
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query)}&filter=songs&explicitFilter=${explicit}`
        );
        const data = res.ok ? await res.json() : null;
        const fetched = filterHomeVideos(
          filterMusicOnlyTracks(Array.isArray(data?.tracks) ? data.tracks : [], 'recommendation'),
          Boolean(preferences.hideVideosFromHome)
        );
        const merged = [...baseTracks, ...fetched].filter(
          (t, i, arr) => t?.id && arr.findIndex((x) => x.id === t.id) === i
        );
        if (merged.length === 0) {
          setEmptyStationNotice({
            id: card.id,
            title: card.emptyTitle,
            message: card.emptyMessage,
          });
          pushToast(card.emptyMessage, 'info');
          return;
        }
        stationTracksCache.set(`featured_${card.id}`, merged);
        await startStationPlayback(card.title, merged);
      } catch {
        if (baseTracks.length > 0) {
          await startStationPlayback(card.title, baseTracks);
        } else {
          setEmptyStationNotice({
            id: card.id,
            title: card.emptyTitle,
            message: card.emptyMessage,
          });
        }
      } finally {
        setLoadingStationId(null);
      }
      return;
    }

    // New Release Mix: use verified recent-year tracks, or resolve real tracks from verified recent AlbumSummary seeds
    if (card.id === 'new-release') {
      if (baseTracks.length >= 4) {
        await startStationPlayback(card.title, baseTracks);
        return;
      }
      if (radioBundle.recentAlbumSeeds.length > 0) {
        setLoadingStationId(card.id);
        try {
          const settled = await Promise.allSettled(
            radioBundle.recentAlbumSeeds.slice(0, 3).map((alb) => {
              const params = new URLSearchParams({
                title: alb.title,
                artist: alb.artist,
              });
              return fetch(`/api/album?${params.toString()}`).then((r) =>
                r.ok ? r.json() : null
              );
            })
          );
          const resolvedTracks: Track[] = [];
          const minYear = new Date().getFullYear() - 2;
          for (const res of settled) {
            if (res.status !== 'fulfilled' || !res.value) continue;
            const albYear = String(res.value?.album?.releaseYear || '').slice(0, 4);
            const rawList = Array.isArray(res.value.tracks) ? res.value.tracks : [];
            for (const tr of rawList) {
              const yr = Number(String(tr?.releaseYear || albYear || '').slice(0, 4));
              if (Number.isFinite(yr) && yr >= minYear) {
                resolvedTracks.push({
                  ...tr,
                  releaseYear: tr.releaseYear || albYear,
                });
              }
            }
          }
          const cleanResolved = filterHomeVideos(
            filterMusicOnlyTracks(resolvedTracks, 'recommendation'),
            Boolean(preferences.hideVideosFromHome)
          );
          const merged = [...baseTracks, ...cleanResolved].filter(
            (t, i, arr) => t?.id && arr.findIndex((x) => x.id === t.id) === i
          );
          if (merged.length > 0) {
            stationTracksCache.set(`featured_${card.id}`, merged);
            await startStationPlayback(card.title, merged);
            return;
          }
        } catch {
          // Fall through to honest empty notice if network unavailable
        } finally {
          setLoadingStationId(null);
        }
      }

      if (baseTracks.length > 0) {
        await startStationPlayback(card.title, baseTracks);
      } else {
        setEmptyStationNotice({
          id: card.id,
          title: card.emptyTitle,
          message: card.emptyMessage,
        });
        pushToast(card.emptyMessage, 'info');
      }
    }
  };

  const handleLaunchMoodMix = async (id: string, title: string, query: string) => {
    triggerHaptic('selection');
    setEmptyStationNotice(null);
    const cached = stationTracksCache.get(id);
    if (cached && cached.length > 0) {
      await startStationPlayback(title, cached);
      return;
    }

    setLoadingStationId(id);
    try {
      const explicit = preferences.explicitFilter ? 'true' : 'false';
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(query)}&filter=songs&explicitFilter=${explicit}`
      );
      if (!res.ok) throw new Error('Unable to tune station.');
      const data = await res.json();
      const tracks = filterHomeVideos(
        filterMusicOnlyTracks((data.tracks || []) as Track[], 'recommendation'),
        Boolean(preferences.hideVideosFromHome)
      );
      if (tracks.length === 0) {
        pushToast(`No playable tracks found for ${title}.`, 'error');
        return;
      }
      stationTracksCache.set(id, tracks);
      await startStationPlayback(title, tracks);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Radio stream error.', 'error');
    } finally {
      setLoadingStationId(null);
    }
  };

  const globalArtworkPool = useMemo(() => {
    return [
      ...(homeFeed?.discoverNew || []),
      ...(homeFeed?.trending || []),
      ...(homeFeed?.recommended || []),
      ...likedTracks,
    ]
      .filter((t) => isMusicOnlyTrack(t, 'recommendation'))
      .map((t) => t.artwork)
      .filter((src): src is string => Boolean(src));
  }, [homeFeed, likedTracks]);

  const profileAvatar =
    user?.photoURL ||
    ytMusicStatus?.activeProfile?.avatarUrl ||
    spotifyStatus?.profile?.avatarUrl ||
    null;

  return (
    <div className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
      {/* Progressive transparent top blur surface */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
      />

      {/* Floating circular user profile button at top-right */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic('selection');
          setAccountMenuOpen(true);
        }}
        aria-label="Account menu"
        className="fixed z-40 right-4 sm:right-7 lg:right-10 w-11 h-11 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim p-[3px] flex items-center justify-center text-zinc-900 dark:text-white active:scale-95 transition-transform"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        {profileAvatar ? (
          <img
            src={profileAvatar}
            alt={user?.displayName || 'Profile'}
            referrerPolicy="no-referrer"
            className="w-full h-full rounded-full object-cover"
          />
        ) : (
          <span className="w-full h-full rounded-full flex items-center justify-center">
            <AppIcon name="account" className="w-[18px] h-[18px] text-zinc-900 dark:text-white/90" />
          </span>
        )}
      </button>

      {/* Main Radio Container */}
      <div className="w-full max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 space-y-8 sm:space-y-9 pb-20">
        {/* 1. Radio Header */}
        <header
          className="pr-14"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 18px)' }}
        >
          <h1 className="font-display text-[34px] sm:text-[38px] font-extrabold tracking-[-0.028em] leading-[1.08] text-zinc-950 dark:text-white">
            Radio
          </h1>
        </header>

        {/* 2. Featured Radio Cards — 3-Column Grid with Exact 5 Cards */}
        <section aria-label="Featured Radio Stations" className="space-y-4">
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3.5 md:gap-4 md:max-w-[600px]">
            {FEATURED_RADIO_CARDS.map((card) => {
              const isLoading = loadingStationId === card.id;
              const isPlayingCard = activeStationTitle === card.title && stationTracks.length > 0;

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => void handleFeaturedCardPress(card)}
                  aria-label={`Play ${card.title}`}
                  aria-busy={isLoading}
                  className={`group relative aspect-square w-full rounded-[20px] p-2.5 sm:p-3.5 flex flex-col items-center justify-between text-white overflow-hidden select-none cursor-pointer transition-transform duration-150 active:scale-[0.97] shadow-[0_12px_26px_-12px_rgba(0,0,0,0.28)] dark:shadow-[0_14px_30px_-10px_rgba(0,0,0,0.72)] ring-1 ring-inset ${
                    isPlayingCard ? 'ring-white/60' : 'ring-white/25'
                  }`}
                  style={{
                    backgroundImage: `${card.accentGlow}, ${card.gradient}`,
                  }}
                >
                  <span className="h-1 sm:h-2" aria-hidden="true" />

                  <div className="flex-1 w-full flex items-center justify-center">
                    {isLoading ? (
                      <Loader2 className="w-8 h-8 sm:w-10 sm:h-10 text-white animate-spin drop-shadow-md" />
                    ) : (
                      <img
                        src={WAVECHORD_HEADER_DARK_LOGO}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        draggable={false}
                        className="w-[42px] h-[42px] sm:w-[54px] sm:h-[54px] object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.22)] group-hover:scale-[1.06] transition-transform duration-300 pointer-events-none select-none"
                      />
                    )}
                  </div>

                  <AutoMarqueeText
                    as="span"
                    text={card.title}
                    resetKey={card.id}
                    align="center"
                    containerClassName="w-full px-0.5"
                    className="font-display text-[11.5px] sm:text-[13.5px] font-bold tracking-[-0.015em] leading-[1.15] text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.34)]"
                  />
                </button>
              );
            })}
          </div>

          {/* Helpful Empty State when a featured station lacks real backing data */}
          {emptyStationNotice && (
            <div
              role="status"
              className="md:max-w-[600px] rounded-[18px] border border-black/[0.08] dark:border-white/12 bg-zinc-100/90 dark:bg-white/[0.05] px-4 py-3 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <RadioIcon className="w-5 h-5 text-zinc-600 dark:text-zinc-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-display text-[14px] font-bold text-zinc-950 dark:text-white">
                    {emptyStationNotice.title}
                  </p>
                  <p className="text-[13px] text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                    {emptyStationNotice.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmptyStationNotice(null)}
                aria-label="Dismiss message"
                className="p-1.5 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10 text-zinc-500 dark:text-zinc-400 shrink-0 cursor-pointer"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>

        {/* 3. Your Mixes Section */}
        <section aria-label="Your Mixes" className="space-y-3.5">
          <h2 className="font-display text-[21px] sm:text-[22px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
            Your Mixes
          </h2>

          {homeLoading && !homeFeed && radioBundle.yourMixes.length === 0 ? (
            <div className="flex gap-3.5 sm:gap-4 overflow-hidden -mx-5 px-5 sm:mx-0 sm:px-0">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={`ym_skel_${idx}`}
                  className="w-[46vw] min-w-[162px] max-w-[198px] sm:w-[196px] md:w-[210px] shrink-0"
                >
                  <div className="w-full aspect-square rounded-[18px] bg-zinc-200 dark:bg-white/[0.06] animate-pulse" />
                  <div className="mt-2.5 h-4 w-1/2 rounded bg-zinc-200 dark:bg-white/[0.06] animate-pulse" />
                  <div className="mt-1.5 h-3.5 w-4/5 rounded bg-zinc-200 dark:bg-white/[0.05] animate-pulse" />
                </div>
              ))}
            </div>
          ) : radioBundle.yourMixes.length > 0 ? (
            <div className="flex gap-3.5 sm:gap-4 overflow-x-auto snap-x snap-mandatory no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
              {radioBundle.yourMixes.map((mix) => (
                <button
                  key={mix.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSelectedMixPlaylist(mix.asPlaylist);
                  }}
                  aria-label={`Open ${mix.title} with ${mix.tracks.length} tracks`}
                  className="group w-[46vw] min-w-[162px] max-w-[198px] sm:w-[196px] md:w-[210px] shrink-0 snap-start text-left space-y-2.5 select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white"
                >
                  <div className="relative aspect-square w-full rounded-[18px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 ring-1 ring-inset ring-black/[0.06] dark:ring-white/10 shadow-[0_12px_26px_-12px_rgba(0,0,0,0.28)] dark:shadow-[0_14px_28px_-10px_rgba(0,0,0,0.72)] transition-transform duration-150 active:scale-[0.97]">
                    <MixArtworkSquare mix={mix} />

                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/15 pointer-events-none" />

                    {/* Editorial Mix Stamp */}
                    <div className="absolute inset-x-0 bottom-0 px-3 pb-2.5 pt-8 flex items-baseline justify-between pointer-events-none">
                      <span className="font-display text-[21px] sm:text-[23px] leading-none font-light tracking-tight text-white/95 drop-shadow">
                        My Mix
                      </span>
                      <span className="font-display text-[22px] sm:text-[24px] leading-none font-semibold text-white/90 tabular-nums drop-shadow">
                        {mix.numberLabel.padStart(2, '0')}
                      </span>
                    </div>
                  </div>

                  <div className="px-0.5 space-y-0.5 min-w-0 w-full">
                    <AutoMarqueeText
                      as="p"
                      text={mix.title}
                      resetKey={mix.id}
                      className="font-display text-[15px] font-bold tracking-[-0.015em] text-zinc-950 dark:text-white"
                    />
                    <AutoMarqueeText
                      as="p"
                      text={mix.subtitle}
                      resetKey={`${mix.id}_sub`}
                      className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.32]"
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-[18px] border border-black/[0.08] dark:border-white/10 bg-zinc-100/80 dark:bg-white/[0.04] p-4 text-[13px] text-zinc-600 dark:text-zinc-400">
              Your personalized mixes will appear here as soon as your music feed or listening history loads.
            </div>
          )}
        </section>

        {/* Live Active Station Queue when playing a featured or mood radio station */}
        {stationTracks.length > 0 && activeStationTitle && (
          <section className="space-y-3" aria-label={`Queue for ${activeStationTitle}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white truncate">
                Up Next on {activeStationTitle}
              </h2>
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                {stationTracks.length} {stationTracks.length === 1 ? 'track' : 'tracks'}
              </span>
            </div>
            <div className="rounded-[22px] wc-glass-group p-2 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {stationTracks.slice(0, 15).map((t, idx) => (
                <TrackRow
                  key={`${t.id}_${idx}`}
                  track={t}
                  index={idx}
                  contextQueue={stationTracks}
                  compact
                />
              ))}
            </div>
          </section>
        )}

        {/* 4. Preserved Mood-Based Radio Stations */}
        {MOOD_SECTIONS.map((section, secIdx) => (
          <section key={section.id} aria-label={`${section.title} radio`} className="space-y-3.5">
            <h2 className="font-display text-[20px] sm:text-[21px] font-bold tracking-[-0.02em] text-zinc-950 dark:text-white">
              {section.title}
            </h2>
            <div className="flex gap-3.5 overflow-x-auto pb-1 no-scrollbar snap-x snap-mandatory -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0">
              {section.mixes.map((mix, mixIdx) => {
                const uniqueKey = `${section.id}_${mix.id}`;
                const isLoading = loadingStationId === uniqueKey;
                const poolIdx = (secIdx * 3 + mixIdx) % Math.max(globalArtworkPool.length, 1);
                const artwork = globalArtworkPool[poolIdx];

                return (
                  <button
                    key={uniqueKey}
                    type="button"
                    onClick={() => void handleLaunchMoodMix(uniqueKey, mix.title, mix.query)}
                    className="group w-[40vw] min-w-[144px] max-w-[178px] sm:w-[178px] shrink-0 snap-start text-left space-y-2 select-none cursor-pointer"
                  >
                    <div
                      className="relative aspect-square w-full rounded-[16px] overflow-hidden ring-1 ring-inset ring-black/[0.06] dark:ring-white/10 shadow-sm dark:shadow-md transition-transform duration-150 active:scale-[0.97]"
                      style={{ background: section.fallbackGradient }}
                    >
                      {artwork && (
                        <img
                          src={artwork}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-black/25 pointer-events-none" />
                      <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full wc-glass-control flex items-center justify-center text-white shadow-md">
                        {isLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <AppIcon name="play" className="w-3.5 h-3.5 translate-x-[1px]" />
                        )}
                      </span>
                    </div>
                    <div className="px-0.5 space-y-0.5 min-w-0 w-full">
                      <AutoMarqueeText
                        as="p"
                        text={mix.title}
                        resetKey={uniqueKey}
                        className="font-display text-[14px] font-bold text-zinc-950 dark:text-white"
                      />
                      <AutoMarqueeText
                        as="p"
                        text={mix.subtitle}
                        resetKey={`${uniqueKey}_sub`}
                        className="text-xs text-zinc-500 dark:text-zinc-400 leading-snug"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
