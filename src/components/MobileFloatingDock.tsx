import React, { useState, useRef, useEffect, useCallback } from 'react';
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

  const navRef = useRef<HTMLDivElement>(null);

  // Gesture state for movable optical Liquid Glass lens
  const [isLensExpanded, setIsLensExpanded] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragX, setDragX] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dragVelocity, setDragVelocity] = useState(0);

  const longPressTimerRef = useRef<number | null>(null);
  const startPointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastXRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  // Helper to map active section to tab index (0..4)
  const getTabIndex = useCallback((section: NavSection): number => {
    if (section === 'home') return 0;
    if (section === 'discover' || section === 'category') return 1;
    if (section === 'radio') return 2;
    if (['library', 'liked', 'playlists', 'recent', 'local'].includes(section)) return 3;
    if (section === 'search') return 4;
    return 0;
  }, []);

  const activeTabIndex = getTabIndex(activeSection);
  const currentTabObj = MOBILE_TABS[activeTabIndex] || MOBILE_TABS[0];

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const loadingState = isResolvingPlayback || isBuffering;

  const isAtmosphericHero = activeSection === 'artist' || activeSection === 'album';
  const isExploreBlackSurface =
    activeSection === 'discover' ||
    activeSection === 'category' ||
    activeSection === 'radio' ||
    activeSection === 'library' ||
    activeSection === 'liked' ||
    activeSection === 'playlists' ||
    activeSection === 'recent' ||
    activeSection === 'local' ||
    activeSection === 'search';

  const scrimHeightClass = compact
    ? 'h-24'
    : currentTrack
    ? 'h-44'
    : 'h-28';

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  // Compute layout dimensions for bubble positioning
  const getNavMetrics = useCallback(() => {
    if (!navRef.current) return { width: 340, slotWidth: 68 };
    const rect = navRef.current.getBoundingClientRect();
    const width = rect.width;
    const slotWidth = width / 5;
    return { width, slotWidth };
  }, []);

  // Pointer event handlers for long-press & continuous horizontal dragging
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    startPointerRef.current = { x: e.clientX, y: e.clientY };
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();

    const slotWidth = rect.width / 5;
    const clickedIdx = Math.max(0, Math.min(4, Math.floor(relX / slotWidth)));

    // Start long-press activation timer (~220ms)
    longPressTimerRef.current = window.setTimeout(() => {
      setIsLensExpanded(true);
      setIsDragging(true);
      setDragX(relX);
      setHoverIndex(clickedIdx);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(10);
        } catch {}
      }
    }, 220);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPointerRef.current) return;

    const dx = e.clientX - startPointerRef.current.x;
    const now = performance.now();
    const dt = Math.max(1, now - lastTimeRef.current);
    const vx = (e.clientX - lastXRef.current) / dt;
    lastXRef.current = e.clientX;
    lastTimeRef.current = now;
    setDragVelocity(vx);

    // If moved horizontally past 7px before the timer fired, activate dragging immediately
    if (!isDragging && Math.abs(dx) > 7) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      setIsLensExpanded(true);
      setIsDragging(true);
    }

    if (isDragging && navRef.current) {
      const rect = navRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const slotWidth = rect.width / 5;

      // Clamped horizontal center with subtle elastic resistance past ends
      const minX = slotWidth * 0.5;
      const maxX = rect.width - slotWidth * 0.5;
      let clampedX = relX;
      if (relX < minX) {
        clampedX = minX + (relX - minX) * 0.25;
      } else if (relX > maxX) {
        clampedX = maxX + (relX - maxX) * 0.25;
      }

      setDragX(clampedX);

      // Determine nearest tab under the optical bubble
      const nearestIdx = Math.max(0, Math.min(4, Math.round((clampedX / rect.width) * 5 - 0.5)));
      setHoverIndex(nearestIdx);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    if (isDragging && hoverIndex !== null) {
      // Released after dragging or holding: commit target tab navigation
      const targetTab = MOBILE_TABS[hoverIndex];
      if (targetTab) {
        setActiveSection(targetTab.id);
        setForceExpanded(false);
      }
    } else if (startPointerRef.current && navRef.current) {
      // Quick tap without drag: navigate directly to tapped tab
      const rect = navRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const slotWidth = rect.width / 5;
      const tappedIdx = Math.max(0, Math.min(4, Math.floor(relX / slotWidth)));
      const targetTab = MOBILE_TABS[tappedIdx];
      if (targetTab) {
        setActiveSection(targetTab.id);
        setForceExpanded(false);
      }
    }

    // Reset gesture state and spring-settle into target
    setIsDragging(false);
    setIsLensExpanded(false);
    setDragX(null);
    setHoverIndex(null);
    setDragVelocity(0);
    startPointerRef.current = null;
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    setIsDragging(false);
    setIsLensExpanded(false);
    setDragX(null);
    setHoverIndex(null);
    setDragVelocity(0);
    startPointerRef.current = null;
  };

  // Calculate wide horizontal Liquid Glass bubble geometry (1.4:1 to 1.6:1 ratio)
  const { width: navWidth, slotWidth } = getNavMetrics();
  // Resting: wide horizontal rounded capsule covering icon and label
  const restingHeight = 46;
  const restingWidth = Math.max(66, Math.min(Math.round(restingHeight * 1.5), slotWidth - 2));

  // Expanded (long-press and continuous drag): wide horizontal capsule with slight 1px boundary extension
  const expandedHeight = 64; // Slight 1px extension above & below 62px capsule
  const expandedWidth = Math.max(88, Math.round(expandedHeight * 1.5)); // 96px width for 1.5:1 ratio

  // Compute position (always vertically centered over 62px navigation bar)
  let bubbleX = activeTabIndex * slotWidth + (slotWidth - restingWidth) / 2;
  let bubbleWidth = restingWidth;
  let bubbleHeight = restingHeight;
  let bubbleY = (62 - restingHeight) / 2; // 8px from top, perfectly centered

  if (isLensExpanded) {
    bubbleWidth = expandedWidth;
    bubbleHeight = expandedHeight;
    bubbleY = (62 - expandedHeight) / 2; // -1px, slight extension beyond bar boundaries

    if (dragX !== null) {
      bubbleX = dragX - expandedWidth / 2;
    } else {
      bubbleX = activeTabIndex * slotWidth + (slotWidth - expandedWidth) / 2;
    }
  }

  // Elastic deformation: stretch HORIZONTALLY, strictly not vertically, during fast dragging
  const stretchX = isDragging ? 1 + Math.min(0.2, Math.abs(dragVelocity) * 0.05) : 1;
  const stretchY = 1; // Strict 1.0 vertical scale to avoid unwanted vertical expansion

  const currentHighlightIdx = isDragging && hoverIndex !== null ? hoverIndex : activeTabIndex;

  return (
    <>
      {/* Soft bottom fade scrim so scrolling content dissolves gently under the Liquid Glass dock */}
      <div
        aria-hidden="true"
        className={`md:hidden pointer-events-none fixed inset-x-0 bottom-0 z-[35] transition-[height] duration-300 ${scrimHeightClass} ${
          isAtmosphericHero
            ? 'bg-gradient-to-t from-black/45 via-black/16 to-transparent'
            : isExploreBlackSurface
            ? 'bg-gradient-to-t from-black/78 via-black/26 to-transparent'
            : 'wc-dock-scrim'
        }`}
      />
      <div
        className={`md:hidden fixed z-40 left-3.5 right-3.5 pointer-events-none flex flex-col items-center gap-2 ${
          isExploreBlackSurface ? 'dark' : ''
        }`}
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
               (Top: Mini-Player | Bottom: Interactive Optical Liquid Glass Dock)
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

              {/* Bottom Capsule: Interactive Liquid Glass Navigation Bar with Persistent Movable Lens */}
              <nav
                ref={navRef}
                aria-label="Mobile navigation"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                style={{ touchAction: 'none' }}
                className="w-full h-[62px] rounded-full wc-liquid-nav-dock relative select-none cursor-pointer overflow-visible"
              >
                {/* Single Persistent Animated Liquid Glass Indicator */}
                <motion.div
                  className={`absolute pointer-events-none transition-colors duration-200 ${
                    isLensExpanded
                      ? 'wc-liquid-lens-bubble rounded-full z-[5]'
                      : 'wc-liquid-resting-bubble rounded-full z-[5]'
                  }`}
                  animate={{
                    x: bubbleX,
                    y: bubbleY,
                    width: bubbleWidth,
                    height: bubbleHeight,
                    scaleX: stretchX,
                    scaleY: stretchY,
                  }}
                  transition={
                    reduceMotion
                      ? { duration: 0.01 }
                      : isDragging
                      ? { type: 'spring', stiffness: 950, damping: 55, mass: 0.08 }
                      : { type: 'spring', stiffness: 440, damping: 32, mass: 0.75 }
                  }
                >
                  {/* Specular curved reflections on the raised wide optical lens */}
                  {isLensExpanded && (
                    <>
                      {/* Top rim specular crescent reflection */}
                      <div className="absolute top-1 inset-x-5 h-[2px] rounded-full bg-gradient-to-r from-transparent via-white/80 to-transparent pointer-events-none" />
                      {/* Bottom rim specular highlight */}
                      <div className="absolute bottom-1.5 inset-x-8 h-[1px] rounded-full bg-gradient-to-r from-transparent via-white/30 to-transparent pointer-events-none" />
                    </>
                  )}
                </motion.div>

                {/* Fixed underlying tab icons & labels (stationary in their slots, highlighting under the lens) */}
                <div className="absolute inset-0 grid grid-cols-5 pointer-events-none z-10 px-1">
                  {MOBILE_TABS.map((tab, idx) => {
                    const isSelected = currentHighlightIdx === idx;
                    return (
                      <div
                        key={tab.id}
                        className={`flex flex-col items-center justify-center h-full transition-all duration-200 ${
                          isSelected
                            ? 'text-white font-bold scale-[1.08]'
                            : 'text-white/60 font-medium scale-100'
                        }`}
                      >
                        <span className="flex flex-col items-center justify-center">
                          {tab.renderIcon(isSelected)}
                          <span className="text-[10.5px] leading-none mt-1">
                            {tab.label}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
};
