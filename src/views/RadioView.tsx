import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';
import type { Track } from '../types/music';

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

const WaveStackGlyph: React.FC<{ className?: string }> = ({ className = 'w-14 h-12' }) => (
  <svg viewBox="0 0 64 46" className={className} fill="none" aria-hidden="true">
    <path
      d="M12 10C22 14.5 42 14.5 52 10"
      stroke="currentColor"
      strokeWidth="5.2"
      strokeLinecap="round"
    />
    <path
      d="M8 22C21 27.5 43 27.5 56 22"
      stroke="currentColor"
      strokeWidth="5.5"
      strokeLinecap="round"
    />
    <path
      d="M4 35C20 41.5 44 41.5 60 35"
      stroke="currentColor"
      strokeWidth="5.8"
      strokeLinecap="round"
    />
  </svg>
);

const stationTracksCache = new Map<string, Track[]>();

export const RadioView: React.FC = () => {
  const {
    homeFeed,
    likedTracks,
    history,
    user,
    setActiveSection,
    setAuthModalOpen,
    setAccountMenuOpen,
    playTrack,
    pushToast,
  } = useWaveChord();

  const [loadingStationId, setLoadingStationId] = useState<string | null>(null);
  const [activeStationTitle, setActiveStationTitle] = useState<string | null>(null);
  const [stationTracks, setStationTracks] = useState<Track[]>([]);
  const [isScrolled, setIsScrolled] = useState(false);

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

  // Combine user history + liked tracks + catalog trending for My Supermix
  const supermixTracks = useMemo(() => {
    const merged = [
      ...likedTracks,
      ...history.map((h) => h.track),
      ...(homeFeed?.trending || []),
      ...(homeFeed?.discoverNew || []),
    ];
    const seen = new Set<string>();
    return merged.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [likedTracks, history, homeFeed]);

  // Build Your Mixes cards from real daily mixes + language collections
  const yourMixes = useMemo(() => {
    const baseMixes = homeFeed?.dailyMixes || [];
    const mapped = baseMixes.map((mix, index) => {
      const uniqueArtists = Array.from(new Set(mix.tracks.map((t) => t.artist))).slice(0, 3);
      return {
        id: mix.id,
        numberLabel: String(index + 1).padStart(2, '0'),
        title: `My Mix ${index + 1}`,
        subtitle: uniqueArtists.length > 0 ? uniqueArtists.join(', ') : mix.subtitle,
        artwork: mix.artwork || mix.tracks[0]?.artwork,
        tracks: mix.tracks,
      };
    });

    if (mapped.length >= 2 || !homeFeed?.languageCollections.length) return mapped;

    const extra = homeFeed.languageCollections
      .filter((c) => c.tracks.length > 0)
      .slice(0, 4 - mapped.length)
      .map((col, idx) => {
        const num = mapped.length + idx + 1;
        const uniqueArtists = Array.from(new Set(col.tracks.map((t) => t.artist))).slice(0, 3);
        return {
          id: `col_mix_${col.language}`,
          numberLabel: String(num).padStart(2, '0'),
          title: `My Mix ${num}`,
          subtitle: uniqueArtists.join(', '),
          artwork: col.tracks[0]?.artwork,
          tracks: col.tracks,
        };
      });

    return [...mapped, ...extra];
  }, [homeFeed]);

  const handlePlaySupermix = async () => {
    if (supermixTracks.length === 0) {
      pushToast('Catalog is loading. Try again in a moment.', 'info');
      return;
    }
    setActiveStationTitle('My Supermix');
    setStationTracks(supermixTracks);
    await playTrack(supermixTracks[0], supermixTracks);
  };

  const handlePlayLikedRadio = async () => {
    if (likedTracks.length === 0) {
      pushToast('Like songs as you listen to build your Liked Music station.', 'info');
      return;
    }
    setActiveStationTitle('Liked Music Radio');
    setStationTracks(likedTracks);
    await playTrack(likedTracks[0], likedTracks);
  };

  const handleLaunchMix = async (id: string, title: string, query: string) => {
    const cached = stationTracksCache.get(id);
    if (cached && cached.length > 0) {
      setActiveStationTitle(title);
      setStationTracks(cached);
      await playTrack(cached[0], cached);
      return;
    }

    setLoadingStationId(id);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&filter=songs`);
      if (!res.ok) throw new Error('Unable to tune station.');
      const data = await res.json();
      const tracks = (data.tracks || []) as Track[];
      if (tracks.length === 0) {
        pushToast(`No playable tracks found for ${title}.`, 'error');
        return;
      }
      stationTracksCache.set(id, tracks);
      setActiveStationTitle(title);
      setStationTracks(tracks);
      await playTrack(tracks[0], tracks);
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
      .map((t) => t.artwork)
      .filter((src): src is string => Boolean(src));
  }, [homeFeed, likedTracks]);

  return (
    <div className="bg-white dark:bg-black text-zinc-950 dark:text-white min-h-screen">
      {/* Progressive transparent top blur surface (masked fade, zero hard border) */}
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

      {/* Main Radio Container (16px mobile horizontal padding) */}
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 space-y-10 pb-16">
        {/* Scrollable Bold Radio Heading */}
        <header
          className="pr-14"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 18px)' }}
        >
          <h1 className="font-display text-[36px] sm:text-[38px] font-extrabold tracking-[-0.025em] leading-[1.08] text-zinc-950 dark:text-white">
            Radio
          </h1>
        </header>

        {/* 1. My Supermix and Liked Music (Square Quick-Access Cards) */}
        <section aria-label="Quick access stations" className="grid grid-cols-2 sm:max-w-md gap-3.5">
          <button
            type="button"
            onClick={handlePlaySupermix}
            className="group relative aspect-square rounded-[18px] sm:rounded-[20px] p-4 flex flex-col items-center justify-between text-white shadow-[0_10px_24px_rgba(0,0,0,0.18)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.6)] border border-black/[0.08] dark:border-white/14 overflow-hidden transition-transform active:scale-[0.98]"
            style={{
              backgroundImage: 'linear-gradient(155deg, #A8A8B3 0%, #6E6E78 50%, #454550 100%)',
            }}
          >
            <span className="h-2" aria-hidden="true" />
            <WaveStackGlyph className="w-16 h-12 text-white drop-shadow-md group-hover:scale-105 transition-transform" />
            <span className="font-display text-[15px] font-bold tracking-tight text-white drop-shadow-sm">
              My Supermix
            </span>
          </button>

          <button
            type="button"
            onClick={handlePlayLikedRadio}
            className="group relative aspect-square rounded-[18px] sm:rounded-[20px] p-4 flex flex-col items-center justify-between text-white shadow-[0_10px_24px_rgba(0,0,0,0.18)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.6)] border border-black/[0.08] dark:border-white/14 overflow-hidden transition-transform active:scale-[0.98]"
            style={{
              backgroundImage: 'linear-gradient(155deg, #8A64E8 0%, #B85AD4 50%, #D44198 100%)',
            }}
          >
            <span className="h-2" aria-hidden="true" />
            <WaveStackGlyph className="w-16 h-12 text-white drop-shadow-md group-hover:scale-105 transition-transform" />
            <span className="font-display text-[15px] font-bold tracking-tight text-white drop-shadow-sm">
              Liked Music
            </span>
          </button>
        </section>

        {/* 2. Your Mixes Carousel */}
        {yourMixes.length > 0 && (
          <section aria-label="Your Mixes carousel" className="space-y-3.5">
            <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
              Your Mixes
            </h2>
            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
              {yourMixes.map((mix) => (
                <button
                  key={mix.id}
                  type="button"
                  onClick={() => {
                    if (mix.tracks[0]) {
                      setActiveStationTitle(mix.title);
                      setStationTracks(mix.tracks);
                      void playTrack(mix.tracks[0], mix.tracks);
                    }
                  }}
                  className="group w-[64vw] sm:w-[260px] shrink-0 snap-start text-left space-y-2.5"
                >
                  <div className="relative aspect-square w-full rounded-[18px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 border border-black/[0.08] dark:border-white/10 shadow-md dark:shadow-lg">
                    {(() => {
                      const artList = Array.from(
                        new Set(
                          mix.tracks
                            .map((t) => t.artwork)
                            .filter((src): src is string => Boolean(src))
                        )
                      ).slice(0, 4);
                      if (artList.length >= 4) {
                        return (
                          <div className="grid grid-cols-2 grid-rows-2 w-full h-full group-hover:scale-105 transition-transform duration-500">
                            {artList.map((src, i) => (
                              <img
                                key={`${src}_${i}`}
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
                          src={artList[0] || mix.artwork}
                          alt={mix.title}
                          className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                          rounded="rounded-none"
                        />
                      );
                    })()}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
                    <span className="absolute top-3 left-3 w-8 h-8 rounded-full wc-glass-control flex items-center justify-center text-white shadow-md">
                      <AppIcon name="play" className="w-4 h-4 translate-x-[1px]" />
                    </span>

                    {/* Editorial Mix Stamp */}
                    <div className="absolute inset-x-0 bottom-0 px-3.5 pb-2.5 pt-8 flex items-baseline justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent">
                      <span className="font-display text-[26px] leading-none font-light tracking-tight text-white/95">
                        My Mix
                      </span>
                      <span className="font-display text-[26px] leading-none font-semibold text-white/90 tabular-nums">
                        {mix.numberLabel}
                      </span>
                    </div>
                  </div>

                  <div className="px-0.5 space-y-1">
                    <p className="font-display text-sm font-bold text-zinc-950 dark:text-white truncate">
                      {mix.title}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                      {mix.subtitle}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 3. Mood-Based Radio Sections (Exact BitChord Order) */}
        {MOOD_SECTIONS.map((section, secIdx) => {
          return (
            <section key={section.id} aria-label={`${section.title} radio`} className="space-y-3.5">
              <h2 className="font-display text-[22px] sm:text-[24px] font-bold tracking-tight text-zinc-950 dark:text-white">
                {section.title}
              </h2>
              <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar snap-x -mx-4 px-4 sm:mx-0 sm:px-0">
                {section.mixes.map((mix, mixIdx) => {
                  const uniqueKey = `${section.id}_${mix.id}`;
                  const isLoading = loadingStationId === uniqueKey;
                  const poolIdx = (secIdx * 3 + mixIdx) % Math.max(globalArtworkPool.length, 1);
                  const artwork = globalArtworkPool[poolIdx];

                  return (
                    <button
                      key={uniqueKey}
                      type="button"
                      onClick={() => void handleLaunchMix(uniqueKey, mix.title, mix.query)}
                      className="group w-[40vw] sm:w-[178px] shrink-0 snap-start text-left space-y-2"
                    >
                      <div
                        className="relative aspect-square w-full rounded-[14px] overflow-hidden border border-black/[0.08] dark:border-white/10 shadow-sm dark:shadow-md"
                        style={{ background: section.fallbackGradient }}
                      >
                        {artwork && (
                          <img
                            src={artwork}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-black/25" />
                        <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full wc-glass-control flex items-center justify-center text-white shadow-md">
                          {isLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <AppIcon name="play" className="w-3.5 h-3.5 translate-x-[1px]" />
                          )}
                        </span>
                      </div>
                      <div className="px-0.5 space-y-0.5">
                        <p className="font-display text-[14px] font-bold text-zinc-950 dark:text-white truncate">
                          {mix.title}
                        </p>
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate leading-snug">
                          {mix.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Live Active Station Queue */}
        {stationTracks.length > 0 && activeStationTitle && (
          <section className="space-y-3 pt-4">
            <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-white">
              Up Next on {activeStationTitle}
            </h2>
            <div className="rounded-2xl bg-[#f4f4f7] dark:bg-zinc-950/90 border border-black/[0.06] dark:border-white/[0.08] p-2 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {stationTracks.slice(0, 15).map((t, idx) => (
                <TrackRow key={`${t.id}_${idx}`} track={t} index={idx} contextQueue={stationTracks} compact />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
