import React, { useMemo, useState } from 'react';
import { Loader2, Play, User as UserIcon } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from '../components/Artwork';
import { TrackRow } from '../components/TrackRow';
import type { Track } from '../types/music';

interface FocusMixDef {
  id: string;
  title: string;
  query: string;
  fallbackArtists: string;
}

const FOCUS_MIXES: FocusMixDef[] = [
  {
    id: 'focus-deep',
    title: 'Focus Mix',
    query: 'deep focus ambient instrumental beats',
    fallbackArtists: 'Ambient, Chillwave & Study Instrumentals',
  },
  {
    id: 'focus-lofi',
    title: 'Lo-Fi Study Mix',
    query: 'lofi chill beats piano study',
    fallbackArtists: 'Lo-Fi Beats, Soft Keys & Vinyl Loops',
  },
  {
    id: 'focus-acoustic',
    title: 'Acoustic Flow',
    query: 'acoustic guitar folk calm',
    fallbackArtists: 'Acoustic Strings & Indie Ballads',
  },
  {
    id: 'focus-synth',
    title: 'Midnight Drift',
    query: 'synthwave night electronic chill',
    fallbackArtists: 'Synthwave, Downtempo & Electronic',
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

export const RadioView: React.FC = () => {
  const {
    homeFeed,
    likedTracks,
    history,
    user,
    setActiveSection,
    setAuthModalOpen,
    playTrack,
    pushToast,
  } = useWaveChord();

  const [loadingStationId, setLoadingStationId] = useState<string | null>(null);
  const [activeStationTitle, setActiveStationTitle] = useState<string | null>(null);
  const [stationTracks, setStationTracks] = useState<Track[]>([]);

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

  // Build "Your Mixes" cards from real daily mixes + language collections
  const yourMixes = useMemo(() => {
    const baseMixes = homeFeed?.dailyMixes || [];
    const mapped = baseMixes.map((mix, index) => {
      const uniqueArtists = Array.from(new Set(mix.tracks.map((t) => t.artist))).slice(0, 4);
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
        const uniqueArtists = Array.from(new Set(col.tracks.map((t) => t.artist))).slice(0, 4);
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
      pushToast('Catalog is still loading. Try again in a moment.', 'info');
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

  const handleLaunchFocusMix = async (mix: FocusMixDef) => {
    setLoadingStationId(mix.id);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(mix.query)}&filter=songs`);
      if (!res.ok) throw new Error('Unable to tune station.');
      const data = await res.json();
      const tracks = (data.tracks || []) as Track[];
      if (tracks.length === 0) {
        pushToast(`No playable tracks found for ${mix.title}.`, 'error');
        return;
      }
      setActiveStationTitle(mix.title);
      setStationTracks(tracks);
      await playTrack(tracks[0], tracks);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Radio stream error.', 'error');
    } finally {
      setLoadingStationId(null);
    }
  };

  const focusArtworkPool = useMemo(() => {
    return [...(homeFeed?.discoverNew || []), ...(homeFeed?.trending || [])]
      .map((t) => t.artwork)
      .filter((src): src is string => Boolean(src));
  }, [homeFeed]);

  return (
    <div className="space-y-8 pb-12">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <h1 className="font-display text-[32px] leading-tight font-extrabold tracking-tight text-zinc-900 dark:text-white">
          Radio
        </h1>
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

      {/* Top 2 Signature Square Tiles: My Supermix & Liked Music */}
      <section className="grid grid-cols-2 sm:max-w-md gap-3.5">
        <button
          type="button"
          onClick={handlePlaySupermix}
          className="group relative aspect-square rounded-[20px] p-4 flex flex-col items-center justify-between text-white shadow-lg ring-1 ring-inset ring-white/15 overflow-hidden transition-transform active:scale-[0.98]"
          style={{
            backgroundImage: 'linear-gradient(155deg, #D17A83 0%, #7F75A5 55%, #3B5577 100%)',
          }}
        >
          <span className="h-3" aria-hidden="true" />
          <WaveStackGlyph className="w-16 h-12 text-white drop-shadow-sm group-hover:scale-105 transition-transform" />
          <span className="font-display text-sm font-semibold tracking-tight text-white/95">
            My Supermix
          </span>
        </button>

        <button
          type="button"
          onClick={handlePlayLikedRadio}
          className="group relative aspect-square rounded-[20px] p-4 flex flex-col items-center justify-between text-white shadow-lg ring-1 ring-inset ring-white/15 overflow-hidden transition-transform active:scale-[0.98]"
          style={{
            backgroundImage: 'linear-gradient(155deg, #7464F0 0%, #B466D8 55%, #A63689 100%)',
          }}
        >
          <span className="h-3" aria-hidden="true" />
          <WaveStackGlyph className="w-16 h-12 text-white drop-shadow-sm group-hover:scale-105 transition-transform" />
          <span className="font-display text-sm font-semibold tracking-tight text-white/95">
            Liked Music
          </span>
        </button>
      </section>

      {/* Your Mixes: Tall Editorial Portrait Cards */}
      {yourMixes.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
            Your Mixes
          </h2>
          <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
            {yourMixes.map((mix) => (
              <button
                key={mix.id}
                type="button"
                onClick={() => {
                  if (mix.tracks[0]) {
                    setActiveStationTitle(mix.title);
                    setStationTracks(mix.tracks);
                    playTrack(mix.tracks[0], mix.tracks);
                  }
                }}
                className="group relative w-[228px] shrink-0 snap-start rounded-[18px] overflow-hidden text-left wc-card-surface transition-transform active:scale-[0.99]"
              >
                <div className="relative h-[214px] w-full overflow-hidden">
                  <div className="w-full h-full wc-artwork-mask-bottom">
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
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-b from-black/22 via-transparent to-black/55 pointer-events-none" />

                  {/* Top-left circular Play indicator */}
                  <span className="absolute top-3 left-3 w-7 h-7 rounded-full wc-glass-control flex items-center justify-center text-white">
                    <Play className="w-3.5 h-3.5 fill-current translate-x-[1px]" />
                  </span>

                  {/* Editorial Mix Stamp */}
                  <div className="absolute inset-x-0 bottom-0 px-3.5 pb-2.5 pt-8 flex items-baseline justify-between bg-gradient-to-t from-black/60 via-black/20 to-transparent">
                    <span className="font-display text-[26px] leading-none font-light tracking-tight text-white/95 drop-shadow-sm">
                      My Mix
                    </span>
                    <span className="font-display text-[26px] leading-none font-semibold text-white/90 tabular-nums drop-shadow-sm">
                      {mix.numberLabel}
                    </span>
                  </div>
                </div>

                {/* Blended Bottom Footer */}
                <div className="p-3.5 pt-2.5 space-y-1">
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    {mix.title}
                  </p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300/80 line-clamp-2 leading-relaxed">
                    {mix.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Focus Mix Carousel */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
          Focus
        </h2>
        <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
          {FOCUS_MIXES.map((mix, idx) => {
            const isLoading = loadingStationId === mix.id;
            const art = focusArtworkPool[idx % Math.max(focusArtworkPool.length, 1)];
            return (
              <button
                key={mix.id}
                type="button"
                onClick={() => handleLaunchFocusMix(mix)}
                className="group w-[166px] shrink-0 snap-start text-left space-y-2"
              >
                <div className="relative aspect-square w-full rounded-[16px] overflow-hidden bg-zinc-200 dark:bg-zinc-900 border border-black/10 dark:border-white/10">
                  <Artwork
                    src={art}
                    alt={mix.title}
                    className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                    rounded="rounded-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-black/20" />
                  <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full wc-glass-control flex items-center justify-center text-white">
                    {isLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current translate-x-[1px]" />
                    )}
                  </span>
                </div>
                <div className="px-0.5">
                  <p className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    {mix.title}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 mt-0.5 leading-snug">
                    {mix.fallbackArtists}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Station Queue */}
      {stationTracks.length > 0 && activeStationTitle && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
            Up Next on {activeStationTitle}
          </h2>
          <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
            {stationTracks.slice(0, 12).map((t, idx) => (
              <TrackRow key={t.id} track={t} index={idx} contextQueue={stationTracks} compact />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
