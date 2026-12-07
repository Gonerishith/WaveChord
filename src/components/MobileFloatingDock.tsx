import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { LayoutGrid, Radio, Search, Play, Pause, FastForward, Loader2 } from 'lucide-react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';
import { Artwork } from './Artwork';
import { MarqueeTitle } from './MarqueeTitle';

const HomeGlyph: React.FC<{ className?: string; active?: boolean }> = ({ className, active }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill={active ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={active ? 0 : 1.9}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.5 10.6 12 3.5l8.5 7.1V19a1.8 1.8 0 0 1-1.8 1.8h-4.1v-5.2a1.2 1.2 0 0 0-1.2-1.2h-2.8a1.2 1.2 0 0 0-1.2 1.2v5.2H5.3A1.8 1.8 0 0 1 3.5 19v-8.4Z"
    />
  </svg>
);

const LibraryGlyph: React.FC<{ className?: string; active?: boolean }> = ({ className, active }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <rect x="7" y="3.2" width="10" height="1.8" rx="0.9" fill="currentColor" opacity={active ? 0.95 : 0.72} />
    <rect x="5.2" y="6.3" width="13.6" height="1.9" rx="0.95" fill="currentColor" opacity={active ? 0.98 : 0.85} />
    <rect x="3.5" y="9.6" width="17" height="11.4" rx="2.6" fill="currentColor" />
  </svg>
);

const MOBILE_TABS: {
  id: NavSection;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}[] = [
  {
    id: 'home',
    label: 'Home',
    renderIcon: (active) => <HomeGlyph className="w-[21px] h-[21px]" active={active} />,
  },
  {
    id: 'discover',
    label: 'Explore',
    renderIcon: (active) => (
      <LayoutGrid className={`w-[20px] h-[20px] ${active ? 'fill-current' : ''}`} />
    ),
  },
  {
    id: 'radio',
    label: 'Radio',
    renderIcon: () => <Radio className="w-[20px] h-[20px]" />,
  },
  {
    id: 'library',
    label: 'Library',
    renderIcon: (active) => <LibraryGlyph className="w-[20px] h-[20px]" active={active} />,
  },
  {
    id: 'search',
    label: 'Search',
    renderIcon: () => <Search className="w-[20px] h-[20px]" />,
  },
];

interface MobileFloatingDockProps {
  compact: boolean;
}

export const MobileFloatingDock: React.FC<MobileFloatingDockProps> = ({ compact: externalCompact }) => {
  const {
    activeSection,
    setActiveSection,
    currentTrack,
    isPlaying,
    isBuffering,
    isResolvingPlayback,
    currentTime,
    duration,
    togglePlayPause,
    nextTrack,
    setNowPlayingOpen,
    setNowPlayingTab,
    preferences,
  } = useWaveChord();

  const [forceExpanded, setForceExpanded] = useState(false);
  const compact = externalCompact && !forceExpanded;
  const reduceMotion = preferences.reduceMotion;

  const currentTabObj = MOBILE_TABS.find((t) => {
    if (t.id === 'library') {
      return ['library', 'liked', 'playlists', 'recent', 'local'].includes(activeSection);
    }
    return t.id === activeSection;
  }) || MOBILE_TABS[0];

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const loadingState = isResolvingPlayback || isBuffering;

  const isAtmosphericHero = activeSection === 'artist' || activeSection === 'album';
  const scrimHeightClass = compact
    ? 'h-24'
    : currentTrack
    ? 'h-44'
    : 'h-28';

  return (
    <>
      {/* Soft bottom fade scrim so scrolling content dissolves gently under the Liquid Glass dock */}
      <div
        aria-hidden="true"
        className={`md:hidden pointer-events-none fixed inset-x-0 bottom-0 z-[35] transition-[height] duration-300 ${scrimHeightClass} ${
          isAtmosphericHero
            ? 'bg-gradient-to-t from-black/45 via-black/16 to-transparent'
            : 'wc-dock-scrim'
        }`}
      />
      <div
        className="md:hidden fixed z-40 left-3.5 right-3.5 pointer-events-none flex flex-col items-center gap-2"
        style={{ bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
      >
      <AnimatePresence mode="wait">
        {compact ? (
          /* ========================================================
             COLLAPSED STATE: THREE HORIZONTAL FLOATING GLASS COMPONENTS
             (Left: Circular Nav Button | Center: Mini-Player | Right: Search)
             ======================================================== */
          <motion.div
            key="collapsed-row"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={reduceMotion ? { duration: 0.1 } : { type: 'spring', stiffness: 440, damping: 32, mass: 0.8 }}
            className="pointer-events-auto w-full flex items-center gap-2"
          >
            {/* Left Component: Independent Circular Glass Button for Current Section */}
            <button
              type="button"
              onClick={() => setForceExpanded(true)}
              aria-label={`Current section: ${currentTabObj.label}. Tap to open navigation.`}
              className="w-12 h-12 rounded-full wc-liquid-glass flex items-center justify-center text-zinc-900 dark:text-white shrink-0 hover:scale-105 active:scale-95 transition-transform"
            >
              {currentTabObj.renderIcon(true)}
            </button>

            {/* Center Component: Compact Horizontal Liquid Glass Mini-Player */}
            {currentTrack ? (
              <div className="flex-1 h-12 rounded-full wc-liquid-glass flex items-center gap-2.5 px-2.5 overflow-hidden relative">
                <button
                  type="button"
                  onClick={() => {
                    setNowPlayingTab('artwork');
                    setNowPlayingOpen(true);
                  }}
                  className="flex items-center gap-2.5 flex-1 min-w-0 text-left py-1"
                >
                  <Artwork
                    src={currentTrack.artwork}
                    alt={currentTrack.title}
                    className="w-8 h-8 shrink-0"
                    rounded="rounded-[8px]"
                    iconSize={14}
                  />
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <MarqueeTitle
                      title={currentTrack.title}
                      trackKey={`compact_${currentTrack.id}`}
                      className="text-[13px] font-bold text-zinc-900 dark:text-white leading-tight"
                      gapPx={32}
                      reduceMotion={reduceMotion}
                    />
                    <p className="text-[11px] text-zinc-500 dark:text-white/60 truncate leading-tight mt-0.5">
                      {isResolvingPlayback ? 'Resolving...' : currentTrack.artist}
                    </p>
                  </div>
                </button>

                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-900 dark:text-white hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
                  >
                    {loadingState ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current translate-x-0.5" />
                    )}
                  </button>
                </div>

                {/* Bottom mini progress bar */}
                <div className="absolute left-3 right-3 bottom-[1px] h-[1.5px] rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-200"
                    style={{ width: `${progressPct}%`, backgroundColor: 'var(--wc-accent)' }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex-1 h-12 rounded-full wc-liquid-glass flex items-center justify-center px-4 text-xs font-medium text-zinc-500 dark:text-white/60">
                No audio playing
              </div>
            )}

            {/* Right Component: Independent Circular Glass Search Button */}
            <button
              type="button"
              onClick={() => {
                setActiveSection('search');
                setForceExpanded(false);
              }}
              aria-label="Open Search"
              className="w-12 h-12 rounded-full wc-liquid-glass flex items-center justify-center text-zinc-900 dark:text-white shrink-0 hover:scale-105 active:scale-95 transition-transform"
            >
              <Search className="w-5 h-5" />
            </button>
          </motion.div>
        ) : (
          /* ========================================================
             EXPANDED STATE: TWO SEPARATE FLOATING LIQUID GLASS CAPSULES
             (Top: Mini-Player | Bottom: Navigation Bar)
             ======================================================== */
          <motion.div
            key="expanded-capsules"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={reduceMotion ? { duration: 0.1 } : { type: 'spring', stiffness: 440, damping: 32, mass: 0.8 }}
            className="pointer-events-auto w-full flex flex-col gap-2"
          >
            {/* Top Capsule: Mini-Player (if track playing) */}
            {currentTrack && (
              <div className="w-full h-[56px] rounded-full wc-liquid-glass flex items-center gap-2.5 px-3 relative overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setNowPlayingTab('artwork');
                    setNowPlayingOpen(true);
                  }}
                  className="flex items-center gap-3 flex-1 min-w-0 text-left py-1"
                >
                  <Artwork
                    src={currentTrack.artwork}
                    alt={currentTrack.title}
                    className="w-10 h-10 shrink-0"
                    rounded="rounded-[10px]"
                    iconSize={16}
                  />
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <MarqueeTitle
                      title={currentTrack.title}
                      trackKey={`expanded_${currentTrack.id}`}
                      className="text-[13.5px] font-bold text-zinc-900 dark:text-white leading-tight"
                      gapPx={36}
                      reduceMotion={reduceMotion}
                    />
                    <p className="text-[12px] text-zinc-500 dark:text-white/65 truncate leading-tight mt-0.5">
                      {isResolvingPlayback
                        ? 'Resolving full track...'
                        : isBuffering
                        ? 'Buffering...'
                        : currentTrack.artist}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-900 dark:text-white hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
                  >
                    {loadingState ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-[19px] h-[19px] fill-current" />
                    ) : (
                      <Play className="w-[19px] h-[19px] fill-current translate-x-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={nextTrack}
                    aria-label="Next track"
                    className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-900 dark:text-white hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
                  >
                    <FastForward className="w-[19px] h-[19px] fill-current" />
                  </button>
                </div>

                {/* Hairline progress indicator */}
                <div className="absolute left-4 right-4 bottom-[2px] h-[2px] rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${progressPct}%`, backgroundColor: 'var(--wc-accent)' }}
                  />
                </div>
              </div>
            )}

            {/* Bottom Capsule: Navigation Bar */}
            <nav
              aria-label="Mobile navigation"
              className="w-full h-[62px] rounded-full wc-liquid-glass grid grid-cols-5 p-1 relative"
            >
              {MOBILE_TABS.map((tab) => {
                const isLibSub =
                  tab.id === 'library' &&
                  ['library', 'liked', 'playlists', 'recent', 'local'].includes(activeSection);
                const active = activeSection === tab.id || isLibSub;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(tab.id);
                      setForceExpanded(false);
                    }}
                    aria-label={tab.label}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex flex-col items-center justify-center h-full min-h-[44px] rounded-full transition-colors whitespace-nowrap select-none ${
                      active
                        ? 'text-zinc-950 dark:text-white font-semibold'
                        : 'text-zinc-500 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white font-medium'
                    }`}
                  >
                    {active && (
                      <motion.div
                        layoutId="wc-mobile-nav-glass-bubble"
                        transition={
                          reduceMotion
                            ? { duration: 0.01 }
                            : { type: 'spring', stiffness: 430, damping: 32, mass: 0.82 }
                        }
                        className="absolute inset-[2px] rounded-full wc-liquid-glass-bubble pointer-events-none"
                      />
                    )}
                    <span className="relative z-10 flex flex-col items-center justify-center">
                      {tab.renderIcon(active)}
                      <span className="text-[10.5px] leading-none mt-1">
                        {tab.label}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </>
  );
};
