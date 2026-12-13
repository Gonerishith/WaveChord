import React, { useState, useRef, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';
import { AutoMarqueeText } from './AutoMarqueeText';
import { MarqueeTitle } from './MarqueeTitle';
// Use unified getBestArtworkUrl helper for mobile floating mini-player artwork
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';

const MOBILE_TABS: {
  id: NavSection;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}[] = [
  {
    id: 'home',
    label: 'Home',
    renderIcon: (active) => <AppIcon name="home" filled={active} className="w-[20px] h-[20px]" />,
  },
  {
    id: 'discover',
    label: 'Explore',
    renderIcon: (active) => <AppIcon name="explore" filled={active} className="w-[20px] h-[20px]" />,
  },
  {
    id: 'radio',
    label: 'Radio',
    renderIcon: () => <AppIcon name="radio" className="w-[20px] h-[20px]" />,
  },
  {
    id: 'library',
    label: 'Library',
    renderIcon: (active) => <AppIcon name="library" filled={active} className="w-[20px] h-[20px]" />,
  },
  {
    id: 'search',
    label: 'Search',
    renderIcon: () => <AppIcon name="search" className="w-[20px] h-[20px]" />,
  },
];

interface MobileFloatingDockProps {
  compact: boolean;
  hidden?: boolean;
}

export const MobileFloatingDock: React.FC<MobileFloatingDockProps> = ({
  compact,
  hidden = false,
}) => {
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

  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  const navRef = useRef<HTMLDivElement>(null);
  const [navWidthPx, setNavWidthPx] = useState(340);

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
  const lastHoverIdxRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragRef = useRef<{ clampedX: number; nearestIdx: number; vx: number } | null>(null);

  // Helper to map active section to tab index (0..4)
  const getTabIndex = useCallback((section: NavSection): number => {
    if (section === 'home') return 0;
    if (section === 'discover' || section === 'category') return 1;
    if (section === 'radio') return 2;
    if (['library', 'liked', 'playlists', 'recent', 'local', 'downloads', 'spotify'].includes(section)) return 3;
    if (section === 'search') return 4;
    return 0;
  }, []);

  const activeTabIndex = getTabIndex(activeSection);
  const currentTabObj = MOBILE_TABS[activeTabIndex] || MOBILE_TABS[0];

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const loadingState = isResolvingPlayback || isBuffering;

  const isAtmosphericHero = activeSection === 'artist' || activeSection === 'album';

  const scrimHeightClass = compact
    ? 'h-24'
    : currentTrack
    ? 'h-44'
    : 'h-28';

  // Measure nav capsule width accurately across resizes and orientations
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setNavWidthPx(w);
    };

    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const resetGestureState = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pendingDragRef.current = null;
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      window.dispatchEvent(new CustomEvent('wc-nav-drag-end'));
    }
    lastHoverIdxRef.current = null;
    setIsDragging(false);
    setIsLensExpanded(false);
    setDragX(null);
    setHoverIndex(null);
    setDragVelocity(0);
    startPointerRef.current = null;
  }, []);

  // Cancel any active lens gesture cleanly if the dock collapses or hides for keyboard
  useEffect(() => {
    if (compact || hidden) {
      resetGestureState();
    }
  }, [compact, hidden, resetGestureState]);

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
      }
      if (isDraggingRef.current) {
        window.dispatchEvent(new CustomEvent('wc-nav-drag-end'));
      }
    };
  }, []);

  // Pointer event handlers for long-press & continuous horizontal dragging
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (compact || hidden) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    startPointerRef.current = { x: e.clientX, y: e.clientY };
    lastXRef.current = e.clientX;
    lastTimeRef.current = performance.now();

    const slotW = rect.width / 5;
    const clickedIdx = Math.max(0, Math.min(4, Math.floor(relX / slotW)));
    lastHoverIdxRef.current = clickedIdx;

    // Start long-press activation timer (~210ms)
    longPressTimerRef.current = window.setTimeout(() => {
      isDraggingRef.current = true;
      window.dispatchEvent(new CustomEvent('wc-nav-drag-active'));
      setIsLensExpanded(true);
      setIsDragging(true);
      setDragX(relX);
      setHoverIndex(clickedIdx);
      triggerHaptic('selection');
    }, 210);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startPointerRef.current || compact || hidden) return;

    const dx = e.clientX - startPointerRef.current.x;
    const dy = e.clientY - startPointerRef.current.y;
    const now = performance.now();
    const dt = Math.max(1, now - lastTimeRef.current);
    const vx = (e.clientX - lastXRef.current) / dt;
    lastXRef.current = e.clientX;
    lastTimeRef.current = now;

    // Cancel long-press if user starts moving predominantly vertically
    if (!isDraggingRef.current && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      return;
    }

    // Activate horizontal lens dragging when clear horizontal intent is detected
    if (!isDraggingRef.current && Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      isDraggingRef.current = true;
      window.dispatchEvent(new CustomEvent('wc-nav-drag-active'));
      setIsLensExpanded(true);
      setIsDragging(true);
      triggerHaptic('selection');
    }

    if (isDraggingRef.current && navRef.current) {
      const rect = navRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const slotW = rect.width / 5;

      // Clamped horizontal center with subtle elastic resistance past ends
      const minX = slotW * 0.5;
      const maxX = rect.width - slotW * 0.5;
      let clampedX = relX;
      if (relX < minX) {
        clampedX = minX + (relX - minX) * 0.25;
      } else if (relX > maxX) {
        clampedX = maxX + (relX - maxX) * 0.25;
      }

      const nearestIdx = Math.max(0, Math.min(4, Math.round((clampedX / rect.width) * 5 - 0.5)));
      if (nearestIdx !== lastHoverIdxRef.current) {
        lastHoverIdxRef.current = nearestIdx;
        triggerHaptic('selection');
      }

      pendingDragRef.current = { clampedX, nearestIdx, vx };
      if (dragRafRef.current === null) {
        dragRafRef.current = window.requestAnimationFrame(() => {
          dragRafRef.current = null;
          const next = pendingDragRef.current;
          if (!next) return;
          setDragX(next.clampedX);
          setHoverIndex(next.nearestIdx);
          setDragVelocity(next.vx);
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    const finalHoverIdx = lastHoverIdxRef.current ?? hoverIndex;
    if (isDraggingRef.current && finalHoverIdx !== null) {
      const targetTab = MOBILE_TABS[finalHoverIdx];
      if (targetTab) {
        setActiveSection(targetTab.id);
      }
    } else if (startPointerRef.current && navRef.current) {
      const rect = navRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const slotW = rect.width / 5;
      const tappedIdx = Math.max(0, Math.min(4, Math.floor(relX / slotW)));
      const targetTab = MOBILE_TABS[tappedIdx];
      if (targetTab) {
        triggerHaptic('selection');
        setActiveSection(targetTab.id);
      }
    }

    resetGestureState();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    resetGestureState();
  };

  // Calculate fitted convex Liquid Glass bubble geometry inside the 62px dock capsule
  const slotWidth = navWidthPx / 5;
  const restingHeight = 48;
  const restingWidth = Math.max(64, Math.min(Math.round(restingHeight * 1.48), slotWidth - 4));

  const expandedHeight = 64;
  const expandedWidth = Math.max(88, Math.round(expandedHeight * 1.5));

  let bubbleX = activeTabIndex * slotWidth + (slotWidth - restingWidth) / 2;
  let bubbleWidth = restingWidth;
  let bubbleHeight = restingHeight;
  let bubbleY = (62 - restingHeight) / 2;

  if (isLensExpanded) {
    bubbleWidth = expandedWidth;
    bubbleHeight = expandedHeight;
    bubbleY = (62 - expandedHeight) / 2;

    if (dragX !== null) {
      bubbleX = dragX - expandedWidth / 2;
    } else {
      bubbleX = activeTabIndex * slotWidth + (slotWidth - expandedWidth) / 2;
    }
  }

  // Elastic deformation: stretch HORIZONTALLY only during fast dragging
  const stretchX = isDragging ? 1 + Math.min(0.2, Math.abs(dragVelocity) * 0.05) : 1;
  const stretchY = 1;

  const currentHighlightIdx = isDragging && hoverIndex !== null ? hoverIndex : activeTabIndex;

  const morphTransition = reduceMotion
    ? { duration: 0.14, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] }
    : { type: 'spring' as const, stiffness: 390, damping: 34, mass: 0.82 };

  return (
    <>
      {/* Soft bottom fade scrim so scrolling content dissolves gently under the Liquid Glass dock */}
      <div
        aria-hidden="true"
        className={`md:hidden pointer-events-none fixed inset-x-0 bottom-0 z-[35] transition-[height,opacity] duration-200 ${scrimHeightClass} ${
          hidden ? 'opacity-0' : 'opacity-100'
        } ${
          isAtmosphericHero
            ? 'bg-gradient-to-t from-black/48 via-black/18 to-transparent'
            : 'wc-dock-scrim'
        }`}
      />
      <div
        aria-hidden={hidden || undefined}
        className={`md:hidden fixed z-40 left-3.5 right-3.5 pointer-events-none flex flex-col items-center transition-[transform,opacity] ${
          reduceMotion ? 'duration-75' : 'duration-200'
        } ${
          hidden ? 'wc-dock-hidden translate-y-[140px] opacity-0' : ''
        } ${isAtmosphericHero ? 'dark' : ''}`}
        style={{ bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
      >
        {/* ========================================================
            CONTINUOUS MORPHING ROW 1:
            Expanded: Full-width Mini-Player
            Compact: [Active Tab Circle] [Compact Mini-Player] [Search Circle]
           ======================================================== */}
        <div className={`${hidden ? 'pointer-events-none' : 'pointer-events-auto'} w-full flex items-center`}>
          {/* Left Circular Active-Section Glass Button (emerges in compact mode) */}
          <motion.button
            type="button"
            initial={false}
            animate={{
              width: compact ? 48 : 0,
              marginRight: compact ? 8 : 0,
              opacity: compact ? 1 : 0,
              scale: compact ? 1 : 0.72,
            }}
            transition={morphTransition}
            aria-hidden={!compact}
            tabIndex={compact ? 0 : -1}
            style={{ pointerEvents: compact ? 'auto' : 'none', borderWidth: compact ? undefined : 0 }}
            onClick={() => {
              triggerHaptic('selection');
              window.dispatchEvent(new CustomEvent('wc-dock-expand'));
            }}
            aria-label={`Current section: ${currentTabObj.label}. Tap to expand navigation.`}
            className="relative overflow-hidden h-12 rounded-full wc-liquid-glass wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-zinc-950 dark:text-white shrink-0 active:scale-95 transition-transform"
          >
            <span className="shrink-0 flex items-center justify-center">
              {currentTabObj.renderIcon(true)}
            </span>
          </motion.button>

          {/* Center Mini-Player Capsule (continuously morphs height, padding, artwork, and Next button) */}
          {currentTrack ? (
            <motion.div
              initial={false}
              animate={{
                height: compact ? 48 : 56,
                paddingLeft: compact ? 10 : 12,
                paddingRight: compact ? 6 : 10,
                opacity: 1,
              }}
              transition={morphTransition}
              className="flex-1 min-w-0 rounded-full wc-liquid-glass wc-liquid-refract-pill wc-liquid-rim flex items-center relative overflow-hidden"
            >
              {/* Artwork-derived subtle ambient wash inside glass capsule */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full opacity-90"
                style={{
                  backgroundImage:
                    'radial-gradient(62% 155% at 14% 50%, rgba(var(--wc-dynamic-r), var(--wc-dynamic-g), var(--wc-dynamic-b), calc(var(--wc-lg-tint, 0.22) * 0.9)) 0%, transparent 72%)',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setNowPlayingTab('artwork');
                  setNowPlayingOpen(true);
                }}
                className="relative z-10 flex items-center flex-1 min-w-0 text-left py-1"
              >
                <motion.div
                  initial={false}
                  animate={{
                    width: compact ? 32 : 40,
                    height: compact ? 32 : 40,
                    borderRadius: compact ? 8 : 10,
                    marginRight: compact ? 10 : 12,
                  }}
                  transition={morphTransition}
                  className="relative shrink-0 overflow-hidden ring-1 ring-black/10 dark:ring-white/15 shadow-sm"
                >
                  {preferences.miniPlayerArtTransitionEnabled && !reduceMotion ? (
                    <AnimatePresence mode="sync" initial={false}>
                      <motion.div
                        key={currentTrack.id}
                        initial={{ opacity: 0, scale: 1.08 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0"
                      >
                        <Artwork
                          key={currentTrack.id}
                          imgKey={currentTrack.id}
                          src={getBestArtworkUrl(currentTrack)}
                          fallbackUrls={getBestArtworkCandidates(currentTrack)}
                          alt={currentTrack.title}
                          className="w-full h-full"
                          rounded="rounded-none"
                          iconSize={compact ? 14 : 16}
                        />
                      </motion.div>
                    </AnimatePresence>
                  ) : (
                    <Artwork
                      key={currentTrack.id}
                      imgKey={currentTrack.id}
                      src={getBestArtworkUrl(currentTrack)}
                      fallbackUrls={getBestArtworkCandidates(currentTrack)}
                      alt={currentTrack.title}
                      className="w-full h-full"
                      rounded="rounded-none"
                      iconSize={compact ? 14 : 16}
                    />
                  )}
                </motion.div>

                <motion.div
                  key={currentTrack.id}
                  initial={reduceMotion ? false : { opacity: 0.35, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="min-w-0 flex-1 overflow-hidden"
                >
                  <MarqueeTitle
                    title={currentTrack.title}
                    trackKey={currentTrack.id}
                    className={`font-bold text-zinc-950 dark:text-white leading-tight dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] transition-[font-size] duration-200 ${
                      compact ? 'text-[13px]' : 'text-[13.5px]'
                    }`}
                    gapPx={34}
                    reduceMotion={reduceMotion}
                  />
                  <AutoMarqueeText
                    as="p"
                    text={
                      isResolvingPlayback
                        ? compact
                          ? 'Resolving...'
                          : 'Resolving full track...'
                        : isBuffering
                        ? 'Buffering...'
                        : currentTrack.artist
                    }
                    resetKey={`dock_art_${currentTrack.id}`}
                    className={`text-zinc-700/85 dark:text-white/75 leading-tight mt-0.5 transition-[font-size] duration-200 ${
                      compact ? 'text-[11px]' : 'text-[12px]'
                    }`}
                    gapPx={30}
                    reduceMotion={reduceMotion}
                  />
                </motion.div>
              </button>

              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    togglePlayPause();
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-11 h-11 rounded-full flex items-center justify-center text-zinc-950 dark:text-white hover:bg-black/10 dark:hover:bg-white/15 active:scale-90 transition-all shrink-0"
                >
                  {loadingState ? (
                    <Loader2 className="w-[18px] h-[18px] animate-spin" />
                  ) : isPlaying ? (
                    <AppIcon name="pause" className={compact ? 'w-4 h-4' : 'w-[19px] h-[19px]'} />
                  ) : (
                    <AppIcon
                      name="play"
                      className={`${compact ? 'w-4 h-4' : 'w-[19px] h-[19px]'} translate-x-0.5`}
                    />
                  )}
                </button>

                {/* Next Track button collapses smoothly in compact mode */}
                <motion.div
                  initial={false}
                  animate={{
                    width: compact ? 0 : 40,
                    opacity: compact ? 0 : 1,
                    scale: compact ? 0.65 : 1,
                  }}
                  transition={morphTransition}
                  style={{ pointerEvents: compact ? 'none' : 'auto' }}
                  className="overflow-hidden shrink-0 flex items-center justify-center"
                >
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      nextTrack();
                    }}
                    aria-label="Next track"
                    tabIndex={compact ? -1 : 0}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-950 dark:text-white hover:bg-black/10 dark:hover:bg-white/15 active:scale-90 transition-all shrink-0"
                  >
                    <AppIcon name="next" className="w-[19px] h-[19px]" />
                  </button>
                </motion.div>
              </div>

              {/* GPU-composited hairline progress indicator */}
              <div className="absolute left-5 right-5 bottom-[2px] h-[1.5px] rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                <div
                  className="h-full w-full rounded-full origin-left transition-transform duration-300 ease-out will-change-transform"
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`,
                    backgroundColor: 'var(--wc-accent)',
                  }}
                />
              </div>
            </motion.div>
          ) : (
            <motion.div
              initial={false}
              animate={{
                height: compact ? 48 : 0,
                opacity: compact ? 1 : 0,
              }}
              transition={morphTransition}
              style={{ pointerEvents: compact ? 'auto' : 'none', borderWidth: compact ? undefined : 0 }}
              className="relative overflow-hidden flex-1 min-w-0 rounded-full wc-liquid-glass wc-liquid-refract-pill wc-liquid-rim flex items-center justify-center px-4 text-xs font-medium text-zinc-700 dark:text-white/75"
            >
              <span className="truncate">No audio playing</span>
            </motion.div>
          )}

          {/* Right Circular Search Glass Button (emerges in compact mode) */}
          <motion.button
            type="button"
            initial={false}
            animate={{
              width: compact ? 48 : 0,
              marginLeft: compact ? 8 : 0,
              opacity: compact ? 1 : 0,
              scale: compact ? 1 : 0.72,
            }}
            transition={morphTransition}
            aria-hidden={!compact}
            tabIndex={compact ? 0 : -1}
            style={{ pointerEvents: compact ? 'auto' : 'none', borderWidth: compact ? undefined : 0 }}
            onClick={() => setActiveSection('search')}
            aria-label="Open Search"
            className="relative overflow-hidden h-12 rounded-full wc-liquid-glass wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-zinc-950 dark:text-white shrink-0 active:scale-95 transition-transform"
          >
            <span className="shrink-0 flex items-center justify-center">
              <AppIcon name="search" className="w-5 h-5" />
            </span>
          </motion.button>
        </div>

        {/* ========================================================
            CONTINUOUS MORPHING ROW 2:
            5-Tab Interactive Liquid Glass Navigation Dock
            (Unfolds smoothly when scrolling up; collapses when scrolling down)
           ======================================================== */}
        <motion.nav
          ref={navRef}
          aria-label="Mobile navigation"
          initial={false}
          animate={{
            height: compact ? 0 : 62,
            marginTop: !compact && currentTrack ? 10 : 0,
            opacity: compact ? 0 : 1,
            scale: compact ? 0.94 : 1,
            y: compact ? 12 : 0,
          }}
          transition={morphTransition}
          aria-hidden={compact}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          style={{
            touchAction: 'none',
            pointerEvents: compact ? 'none' : 'auto',
            borderWidth: compact ? 0 : undefined,
          }}
          className={`w-full rounded-full wc-liquid-nav-dock wc-liquid-refract-pill wc-liquid-rim relative select-none cursor-pointer ${
            compact ? 'overflow-hidden' : 'overflow-visible'
          }`}
        >
          {/* Single Persistent Animated Liquid Glass Indicator */}
          <motion.div
            className={`absolute pointer-events-none transition-colors duration-200 will-change-transform ${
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
                ? { type: 'spring', stiffness: 860, damping: 52, mass: 0.09 }
                : { type: 'spring', stiffness: 420, damping: 33, mass: 0.78 }
            }
          >
            {/* Specular curved reflections on the resting highlight pill & raised optical lens */}
            {isLensExpanded ? (
              <>
                <div className="absolute top-1 inset-x-5 h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-white/90 dark:via-white/65 to-transparent pointer-events-none" />
                <div className="absolute bottom-1.5 inset-x-8 h-[1px] rounded-full bg-gradient-to-r from-transparent via-black/10 dark:via-white/25 to-transparent pointer-events-none" />
              </>
            ) : (
              <div className="absolute top-[1px] inset-x-4 h-[1px] rounded-full bg-gradient-to-r from-transparent via-white/80 dark:via-white/40 to-transparent pointer-events-none" />
            )}
          </motion.div>

          {/* Fixed underlying tab icons & labels */}
          <div className="absolute inset-0 grid grid-cols-5 pointer-events-none z-10 px-1">
            {MOBILE_TABS.map((tab, idx) => {
              const isSelected = currentHighlightIdx === idx;
              return (
                <div
                  key={tab.id}
                  className={`flex flex-col items-center justify-center h-full transition-all duration-200 ${
                    isSelected
                      ? 'wc-accent-text font-semibold scale-[1.05] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]'
                      : 'text-zinc-900/80 dark:text-white/75 font-medium scale-100'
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
        </motion.nav>
      </div>
    </>
  );
};
