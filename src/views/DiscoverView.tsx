import React, { useMemo, useState } from 'react';
import { Loader2, Play, User as UserIcon } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { TrackCard } from '../components/TrackCard';
import { TrackRow } from '../components/TrackRow';

interface MoodTile {
  id: string;
  label: string;
  query: string;
  tint: string;
}

const MOOD_TILES: MoodTile[] = [
  { id: 'chill', label: 'Chill', query: 'chill coffee shop acoustic blend', tint: '#7A92CC' },
  { id: 'commute', label: 'Commute', query: 'feel good hip hop r&b', tint: '#C99B00' },
  { id: 'energize', label: 'Energize', query: 'pump up pop dance hits', tint: '#BA9E43' },
  { id: 'feel-good', label: 'Feel good', query: 'sunshine indie pop', tint: '#74BD6A' },
  { id: 'focus', label: 'Focus', query: 'lofi loft study instrumental', tint: '#96969C' },
  { id: 'gaming', label: 'Gaming', query: 'gaming hits electronic synth', tint: '#3F3F46' },
  { id: 'acoustic', label: 'Acoustic', query: 'acoustic guitar indie folk', tint: '#3977EB' },
  { id: 'party', label: 'Party', query: 'party dance bollywood electronic', tint: '#9D62C7' },
  { id: 'romance', label: 'Romance', query: 'romantic love melody', tint: '#B30D12' },
  { id: 'sad', label: 'Sad', query: 'melancholy piano ballad', tint: '#636368' },
  { id: 'sleep', label: 'Sleep', query: 'ambient sleep piano calm', tint: '#4D459B' },
  { id: 'workout', label: 'Workout', query: 'high energy workout gym beats', tint: '#BE4D1C' },
];

export const DiscoverView: React.FC = () => {
  const { homeFeed, user, setActiveSection, setAuthModalOpen, playTrack, triggerQuickSearch } =
    useWaveChord();
  const [selectedLang, setSelectedLang] = useState<string>('All');
  const [launchingMoodId, setLaunchingMoodId] = useState<string | null>(null);
  const [failedMoodIds, setFailedMoodIds] = useState<Record<string, boolean>>({});

  const moodArtPool = useMemo(() => {
    const pool = [
      ...(homeFeed?.trending || []),
      ...(homeFeed?.discoverNew || []),
      ...(homeFeed?.languageCollections.flatMap((c) => c.tracks) || []),
    ]
      .map((t) => t.artwork)
      .filter((src): src is string => Boolean(src));
    return Array.from(new Set(pool));
  }, [homeFeed]);

  const collections = homeFeed?.languageCollections || [];
  const filteredCollections =
    selectedLang === 'All'
      ? collections
      : collections.filter((c) => c.language === selectedLang);

  const handleMoodClick = (mood: MoodTile) => {
    setLaunchingMoodId(mood.id);
    triggerQuickSearch(mood.query);
    window.setTimeout(() => setLaunchingMoodId(null), 250);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Top Title & Circular Avatar Ring */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <h1 className="font-display text-[32px] leading-tight font-extrabold tracking-tight text-zinc-900 dark:text-white">
          Explore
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

      {/* 2-Column Split-Tint Mood & Genre Grid */}
      <section aria-label="Explore moods and genres">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {MOOD_TILES.map((mood, idx) => {
            const artwork = moodArtPool.length > 0 ? moodArtPool[idx % moodArtPool.length] : undefined;
            const showImage = Boolean(artwork) && !failedMoodIds[mood.id];
            const isLoading = launchingMoodId === mood.id;
            return (
              <button
                key={mood.id}
                type="button"
                onClick={() => handleMoodClick(mood)}
                className="group relative h-[96px] rounded-[14px] overflow-hidden text-left shadow-sm ring-1 ring-inset ring-white/12 transition-transform active:scale-[0.98]"
                style={{ backgroundColor: mood.tint }}
              >
                {/* Right monochrome-tinted catalog artwork with feathered left edge */}
                <div
                  className="absolute inset-y-0 right-0 w-[80%] overflow-hidden wc-artwork-mask-right"
                  style={{ backgroundColor: mood.tint }}
                >
                  {showImage ? (
                    <img
                      src={artwork}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedMoodIds((prev) => ({ ...prev, [mood.id]: true }))
                      }
                      className="w-full h-full object-cover grayscale contrast-125 opacity-65 group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <svg
                      viewBox="0 0 120 96"
                      className="w-full h-full opacity-25 text-white"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle cx="88" cy="48" r="34" stroke="currentColor" strokeWidth="6" />
                      <circle cx="88" cy="48" r="18" stroke="currentColor" strokeWidth="5" />
                    </svg>
                  )}
                  <div
                    className="absolute inset-0 opacity-55 mix-blend-multiply"
                    style={{ backgroundColor: mood.tint }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/12" />
                </div>

                {/* Smooth horizontal tint dissolve from left label into artwork */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background: `linear-gradient(to right, ${mood.tint} 0%, ${mood.tint} 22%, transparent 74%)`,
                  }}
                />

                {/* Top-left crisp white label */}
                <div className="relative z-10 flex items-start justify-between p-3">
                  <span className="font-display text-[15px] font-bold tracking-tight text-white drop-shadow-sm">
                    {mood.label}
                  </span>
                  {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-white/90" />}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Fresh Full-Length Streams */}
      {homeFeed && homeFeed.discoverNew.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Fresh Releases
            </h2>
            {homeFeed.discoverNew[0] && (
              <button
                type="button"
                onClick={() => playTrack(homeFeed.discoverNew[0], homeFeed.discoverNew)}
                style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Play className="w-3 h-3 fill-current" />
                Play All
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {homeFeed.discoverNew.slice(0, 10).map((track) => (
              <TrackCard key={track.id} track={track} contextQueue={homeFeed.discoverNew} />
            ))}
          </div>
        </section>
      )}

      {/* Regional & Global Language Scenes */}
      {collections.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Regional Scenes
            </h2>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedLang('All')}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedLang === 'All'
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  All
                </button>
                {collections.map((c) => (
                  <button
                    key={c.language}
                    type="button"
                    onClick={() => setSelectedLang(c.language)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selectedLang === c.language
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                        : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                >
                  {c.language}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            {filteredCollections.map((col) => (
              <div key={col.language} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    {col.label}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      if (col.tracks[0]) playTrack(col.tracks[0], col.tracks);
                    }}
                    className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    Play all
                  </button>
                </div>
                <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
                  {col.tracks.slice(0, 5).map((t, idx) => (
                    <TrackRow key={t.id} track={t} index={idx} contextQueue={col.tracks} compact />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
