import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Music2, Share, X } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { Artwork } from '../Artwork';
import { getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import type { ReplayMetricsSummary } from '../../lib/replayStats';
import {
  REPLAY_STORY_GRADIENTS,
  buildReplayCollageTiles,
  type CollageTileData,
  type ReplayStorySlideId,
} from '../../lib/replayPosterExport';
import { ReplayBrandMark } from './ReplayBrandMark';
import { ReplayShareSheet } from './ReplayShareSheet';

const STORY_SLIDES: ReplayStorySlideId[] = [
  'intro',
  'listening_time',
  'top_artist',
  'top_song',
  'top_album',
  'top_genres',
  'summary',
];

const STORY_DURATION_MS = 6500;

interface ReplayStoriesOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  metrics: ReplayMetricsSummary;
  artistArtworkResolver: (artistName: string, fallback?: string) => string | undefined;
}

const CollageArtworkShowcase: React.FC<{
  tiles: CollageTileData[];
  reduceMotion: boolean;
}> = ({ tiles, reduceMotion }) => {
  if (tiles.length === 0) {
    return (
      <div className="relative flex-1 flex items-center justify-center">
        <div className="w-52 h-52 rounded-3xl bg-white/[0.08] ring-1 ring-white/15 flex flex-col items-center justify-center gap-3 shadow-2xl">
          <Music2 className="w-12 h-12 text-white/60" />
          <p className="text-xs font-medium text-white/65 px-6 text-center">
            Play music to build your cover collage
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 w-full max-w-[360px] mx-auto flex items-center justify-center my-2">
      <div className="relative w-full aspect-[4/4.3] max-h-[380px]">
        {/* Main central square artwork */}
        {tiles[0] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -4, 0] }}
            transition={{ duration: 5.4, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute left-1/2 top-[48%] -translate-x-1/2 -translate-y-1/2 w-[56%] aspect-square z-10 -rotate-[2deg] shadow-[0_24px_48px_rgba(0,0,0,0.55)] rounded-xl overflow-hidden"
          >
            <Artwork
              src={tiles[0].url}
              alt="Top track artwork"
              className="w-full h-full"
              rounded="rounded-xl"
            />
          </motion.div>
        )}

        {/* Top-left tilted square artwork */}
        {tiles[1] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -6, 0] }}
            transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut', delay: 0.35 }}
            className="absolute left-[4%] top-[10%] w-[29%] aspect-square z-20 -rotate-[6deg] shadow-[0_18px_36px_rgba(0,0,0,0.5)] rounded-lg overflow-hidden"
          >
            <Artwork
              src={tiles[1].url}
              alt="Top song artwork"
              className="w-full h-full"
              rounded="rounded-lg"
            />
          </motion.div>
        )}

        {/* Top-right tilted square artwork */}
        {tiles[2] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, 5, 0] }}
            transition={{ duration: 5.2, repeat: Infinity, ease: 'easeInOut', delay: 0.7 }}
            className="absolute right-[10%] top-[6%] w-[26%] aspect-square z-10 rotate-[5deg] shadow-[0_18px_36px_rgba(0,0,0,0.45)] rounded-lg overflow-hidden"
          >
            <Artwork
              src={tiles[2].url}
              alt="Top album artwork"
              className="w-full h-full"
              rounded="rounded-lg"
            />
          </motion.div>
        )}

        {/* Bottom-left circular artist artwork */}
        {tiles[3] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
            className="absolute left-[2%] bottom-[17%] w-[21%] aspect-square z-20 shadow-[0_14px_30px_rgba(0,0,0,0.48)] rounded-full overflow-hidden"
          >
            <Artwork
              src={tiles[3].url}
              alt="Featured artist"
              className="w-full h-full"
              rounded="rounded-full"
            />
          </motion.div>
        )}

        {/* Right-middle circular artist artwork */}
        {tiles[4] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, 6, 0] }}
            transition={{ duration: 5.0, repeat: Infinity, ease: 'easeInOut', delay: 0.55 }}
            className="absolute right-[2%] top-[36%] w-[25%] aspect-square z-20 shadow-[0_16px_34px_rgba(0,0,0,0.52)] rounded-full overflow-hidden"
          >
            <Artwork
              src={tiles[4].url}
              alt="Featured artist"
              className="w-full h-full"
              rounded="rounded-full"
            />
          </motion.div>
        )}

        {/* Bottom-center circular badge artwork */}
        {tiles[5] && (
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -4, 0] }}
            transition={{ duration: 4.7, repeat: Infinity, ease: 'easeInOut', delay: 0.9 }}
            className="absolute left-[43%] bottom-[8%] w-[21%] aspect-square z-30 shadow-[0_16px_34px_rgba(0,0,0,0.55)] rounded-full overflow-hidden"
          >
            <Artwork
              src={tiles[5].url}
              alt="Featured highlight"
              className="w-full h-full"
              rounded="rounded-full"
            />
          </motion.div>
        )}
      </div>
    </div>
  );
};

export const ReplayStoriesOverlay: React.FC<ReplayStoriesOverlayProps> = ({
  isOpen,
  onClose,
  metrics,
  artistArtworkResolver,
}) => {
  const { preferences, pushToast } = useWaveChord();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  const [slideIndex, setSlideIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [progress, setProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [shareSheetSlideId, setShareSheetSlideId] = useState<ReplayStorySlideId | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const historyPushedRef = useRef(false);
  const closingViaPopStateRef = useRef(false);
  const shareHistoryPushedRef = useRef(false);
  const ignoreNextSharePopRef = useRef(false);
  const shareSheetOpenRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const heldDuringPressRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const progressRef = useRef(0);

  const shareSheetOpen = shareSheetSlideId !== null;
  shareSheetOpenRef.current = shareSheetOpen;

  const currentSlideId = STORY_SLIDES[slideIndex] || 'intro';
  const currentGradient = REPLAY_STORY_GRADIENTS[currentSlideId];

  const collageTiles = useMemo(
    () => buildReplayCollageTiles(metrics, artistArtworkResolver),
    [metrics, artistArtworkResolver]
  );

  // Always start at the beginning when Stories opens
  useEffect(() => {
    if (isOpen) {
      setSlideIndex(0);
      setDirection(1);
      setProgress(0);
      progressRef.current = 0;
      setIsHolding(false);
      setShareSheetSlideId(null);
    }
  }, [isOpen]);

  const closeShareSheet = useCallback(() => {
    setShareSheetSlideId(null);
    if (shareHistoryPushedRef.current) {
      shareHistoryPushedRef.current = false;
      try {
        if (window.history.state && window.history.state.__wcReplayShare) {
          ignoreNextSharePopRef.current = true;
          window.history.back();
        }
      } catch {
        ignoreNextSharePopRef.current = false;
      }
    }
  }, []);

  // Push dedicated history entry for Share sheet so Android Back dismisses Share sheet first
  useEffect(() => {
    if (!isOpen || !shareSheetOpen) return;
    if (!shareHistoryPushedRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __wcReplayShare: true },
          ''
        );
        shareHistoryPushedRef.current = true;
      } catch {
        shareHistoryPushedRef.current = false;
      }
    }
  }, [isOpen, shareSheetOpen]);

  // Android / browser Back navigation support + scroll lock while Stories open
  useEffect(() => {
    if (!isOpen) {
      if (shareHistoryPushedRef.current) {
        shareHistoryPushedRef.current = false;
      }
      if (historyPushedRef.current && !closingViaPopStateRef.current) {
        historyPushedRef.current = false;
        try {
          if (window.history.state && window.history.state.__wcReplayStories) {
            window.history.back();
          }
        } catch {
          // Ignore restricted history frames
        }
      }
      closingViaPopStateRef.current = false;
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (!historyPushedRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __wcReplayStories: true },
          ''
        );
        historyPushedRef.current = true;
      } catch {
        historyPushedRef.current = false;
      }
    }

    const onPopState = (e: PopStateEvent) => {
      if (ignoreNextSharePopRef.current) {
        ignoreNextSharePopRef.current = false;
        return;
      }
      if (shareSheetOpenRef.current) {
        shareHistoryPushedRef.current = false;
        setShareSheetSlideId(null);
        return;
      }
      if (e.state && e.state.__wcReplayStories) {
        return;
      }
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        closingViaPopStateRef.current = true;
        onClose();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (shareSheetOpenRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeShareSheet();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setDirection(1);
        setProgress(0);
        progressRef.current = 0;
        setSlideIndex((prev) => {
          if (prev + 1 >= STORY_SLIDES.length) {
            onClose();
            return prev;
          }
          return prev + 1;
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setDirection(-1);
        setProgress(0);
        progressRef.current = 0;
        setSlideIndex((prev) => Math.max(0, prev - 1));
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose, closeShareSheet]);

  const goNext = useCallback(() => {
    if (shareSheetOpenRef.current) return;
    triggerHaptic('selection');
    setDirection(1);
    setProgress(0);
    progressRef.current = 0;
    if (slideIndex + 1 >= STORY_SLIDES.length) {
      onClose();
    } else {
      setSlideIndex((prev) => Math.min(STORY_SLIDES.length - 1, prev + 1));
    }
  }, [slideIndex, onClose]);

  const goPrev = useCallback(() => {
    if (shareSheetOpenRef.current) return;
    triggerHaptic('selection');
    setDirection(-1);
    setProgress(0);
    progressRef.current = 0;
    setSlideIndex((prev) => Math.max(0, prev - 1));
  }, []);

  // Story timer loop using requestAnimationFrame; pauses while holding or Share sheet is open
  useEffect(() => {
    if (!isOpen || isHolding || shareSheetOpen) return;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(100, now - lastTs));
      lastTs = now;
      if (!document.hidden) {
        const nextProgress = progressRef.current + dt / STORY_DURATION_MS;
        if (nextProgress >= 1) {
          progressRef.current = 0;
          setProgress(0);
          if (slideIndex + 1 >= STORY_SLIDES.length) {
            onClose();
          } else {
            setDirection(1);
            setSlideIndex((prev) => Math.min(STORY_SLIDES.length - 1, prev + 1));
          }
          return;
        }
        progressRef.current = nextProgress;
        setProgress(nextProgress);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, isHolding, shareSheetOpen, slideIndex, onClose]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (shareSheetOpen) return;
    if ((e.target as HTMLElement | null)?.closest('[data-story-control="true"]')) {
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    clearHoldTimer();
    heldDuringPressRef.current = false;
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
    };

    holdTimerRef.current = window.setTimeout(() => {
      heldDuringPressRef.current = true;
      setIsHolding(true);
    }, 160);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 18 || dy > 18) {
      clearHoldTimer();
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    clearHoldTimer();
    const start = pointerStartRef.current;
    pointerStartRef.current = null;

    if (heldDuringPressRef.current) {
      heldDuringPressRef.current = false;
      setIsHolding(false);
      return;
    }

    if (cancelled || !start) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const elapsed = performance.now() - start.time;

    // Horizontal swipe gesture between stories
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
      return;
    }

    // Tap left (< 35% of stage width) -> back; tap right -> forward
    if (elapsed < 320 && Math.abs(dx) < 18 && Math.abs(dy) < 18) {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.35) {
        goPrev();
      } else {
        goNext();
      }
    }
  };

  const handleOpenShareSheet = (e: React.MouseEvent | React.PointerEvent) => {
    e.stopPropagation();
    triggerHaptic('selection');
    clearHoldTimer();
    setIsHolding(false);
    setShareSheetSlideId(currentSlideId);
  };

  if (!isOpen) return null;

  const topArtist = metrics.topArtists[0] || null;
  const topSong = metrics.topSongs[0] || null;
  const topAlbum = metrics.topAlbums[0] || null;
  const topGenre = metrics.topGenres[0] || null;

  const topArtistArtwork = topArtist
    ? artistArtworkResolver(topArtist.name, topArtist.artwork)
    : undefined;

  const hoursLabel =
    metrics.totalHours >= 1
      ? `${metrics.totalHours.toLocaleString()} ${metrics.totalHours === 1 ? 'hour' : 'hours'}`
      : `${metrics.totalMinutes.toLocaleString()} ${metrics.totalMinutes === 1 ? 'minute' : 'minutes'}`;

  const playsLabel = `${metrics.playCount.toLocaleString()} ${metrics.playCount === 1 ? 'play' : 'plays'}`;

  const periodWord =
    metrics.timeRange === 'weekly'
      ? 'week'
      : metrics.timeRange === 'monthly'
        ? 'month'
        : metrics.timeRange === 'yearly'
          ? 'year'
          : 'listening';

  const artistLeadPhrase =
    metrics.timeRange === 'weekly'
      ? 'All week, '
      : metrics.timeRange === 'monthly'
        ? 'All month, '
        : metrics.timeRange === 'yearly'
          ? 'All year, '
          : 'All along, ';

  const summaryRangeWord =
    metrics.timeRange === 'lifetime'
      ? 'All time'
      : metrics.timeRange === 'weekly'
        ? 'Weekly'
        : metrics.timeRange === 'monthly'
          ? 'Monthly'
          : 'Yearly';

  const renderSlideBody = () => {
    switch (currentSlideId) {
      case 'intro':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <h2 className="font-display text-[32px] sm:text-[35px] font-medium leading-[1.14] tracking-[-0.02em] text-white/80 max-w-[92%]">
              Your <span className="font-extrabold text-white">Replay</span> is ready.
            </h2>

            <CollageArtworkShowcase tiles={collageTiles} reduceMotion={reduceMotion} />

            <p className="text-[14px] leading-snug text-white/75 pr-16">
              Built privately from your listening history on this device.
            </p>
          </div>
        );

      case 'listening_time':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <h2 className="font-display text-[31px] sm:text-[34px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80 max-w-[96%]">
              You spent{' '}
              <span className="font-extrabold text-white tabular-nums">
                {metrics.totalMinutes > 0 || metrics.totalActiveSeconds === 0
                  ? `${metrics.totalMinutes.toLocaleString()} minutes`
                  : `${metrics.totalActiveSeconds} seconds`}
              </span>{' '}
              with music.
            </h2>

            <CollageArtworkShowcase tiles={collageTiles} reduceMotion={reduceMotion} />

            <p className="text-[14.5px] leading-snug text-white/80 pr-16 tabular-nums">
              {hoursLabel}, {playsLabel}
              {metrics.peakListeningHourLabel ? `, mostly around ${metrics.peakListeningHourLabel}` : ''}.
            </p>
          </div>
        );

      case 'top_artist':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <div className="space-y-6">
              <h2 className="font-display text-[30px] sm:text-[33px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80">
                {artistLeadPhrase}
                <span className="font-extrabold text-white">One artist</span> kept coming back.
              </h2>

              {topArtist ? (
                <div className="flex items-center gap-4 pt-1">
                  <Artwork
                    src={topArtistArtwork}
                    fallbackUrls={topArtist.artwork ? [topArtist.artwork] : undefined}
                    alt={topArtist.name}
                    className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] shrink-0 shadow-[0_20px_42px_rgba(0,0,0,0.45)]"
                    rounded="rounded-full"
                    iconSize={36}
                  />
                  <div className="min-w-0 space-y-1.5">
                    <p className="font-display text-[24px] sm:text-[26px] font-extrabold leading-tight text-white line-clamp-2">
                      {topArtist.name}
                    </p>
                    <p className="text-[14px] text-white/75 tabular-nums">
                      {topArtist.durationLabel} · {topArtist.plays}{' '}
                      {topArtist.plays === 1 ? 'play' : 'plays'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.08] p-5 text-sm text-white/75">
                  No artist plays recorded in this timeframe yet.
                </div>
              )}
            </div>

            {metrics.topArtists.length > 1 && (
              <div className="space-y-2.5 pr-14 pb-1">
                {metrics.topArtists.slice(1, 5).map((item) => {
                  const rowArt = artistArtworkResolver(item.name, item.artwork);
                  return (
                    <div key={`${item.name}_${item.rank}`} className="flex items-center gap-3">
                      <span className="w-4 text-center text-[13px] font-bold text-white/45 tabular-nums shrink-0">
                        {item.rank}
                      </span>
                      <Artwork
                        src={rowArt}
                        fallbackUrls={item.artwork ? [item.artwork] : undefined}
                        alt={item.name}
                        className="w-10 h-10 shrink-0"
                        rounded="rounded-full"
                        iconSize={16}
                      />
                      <span className="flex-1 min-w-0 font-display text-[14.5px] font-semibold text-white truncate">
                        {item.name}
                      </span>
                      <span className="text-[13px] font-medium text-white/70 tabular-nums shrink-0">
                        {item.durationLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

      case 'top_song':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <div className="space-y-6">
              <h2 className="font-display text-[30px] sm:text-[33px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80">
                In total,{' '}
                <span className="font-extrabold text-white tabular-nums">
                  {metrics.playCount.toLocaleString()}{' '}
                  {metrics.playCount === 1 ? 'song' : 'songs'}
                </span>{' '}
                filled your {periodWord}.
              </h2>

              {topSong ? (
                <div className="flex items-center gap-4 pt-1">
                  <Artwork
                    src={getBestArtworkUrl(topSong.track)}
                    fallbackUrls={getBestArtworkCandidates(topSong.track)}
                    alt={topSong.track.title}
                    className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] shrink-0 shadow-[0_20px_42px_rgba(0,0,0,0.48)]"
                    rounded="rounded-xl"
                    iconSize={36}
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-display text-[22px] sm:text-[24px] font-extrabold leading-tight text-white line-clamp-3">
                      {topSong.track.title}
                    </p>
                    <p className="text-[14px] text-white/80 truncate">{topSong.track.artist}</p>
                    <p className="text-[13.5px] text-white/70 tabular-nums">
                      {topSong.durationLabel} · {topSong.plays}{' '}
                      {topSong.plays === 1 ? 'play' : 'plays'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.08] p-5 text-sm text-white/75">
                  No song plays recorded in this timeframe yet.
                </div>
              )}
            </div>

            {metrics.topSongs.length > 1 && (
              <div className="space-y-2.5 pr-14 pb-1">
                {metrics.topSongs.slice(1, 5).map((item) => (
                  <div key={`${item.track.id}_${item.rank}`} className="flex items-center gap-3">
                    <span className="w-4 text-center text-[13px] font-bold text-white/45 tabular-nums shrink-0">
                      {item.rank}
                    </span>
                    <Artwork
                      src={getBestArtworkUrl(item.track)}
                      fallbackUrls={getBestArtworkCandidates(item.track)}
                      alt={item.track.title}
                      className="w-10 h-10 shrink-0"
                      rounded="rounded-lg"
                      iconSize={16}
                    />
                    <span className="flex-1 min-w-0 font-display text-[14.5px] font-semibold text-white truncate">
                      {item.track.title}
                    </span>
                    <span className="text-[13px] font-medium text-white/70 tabular-nums shrink-0">
                      {item.durationLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'top_album':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <div className="space-y-6">
              <h2 className="font-display text-[30px] sm:text-[33px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80">
                This time, <span className="font-extrabold text-white">One album</span> held your
                attention.
              </h2>

              {topAlbum ? (
                <div className="flex items-center gap-4 pt-1">
                  <Artwork
                    src={topAlbum.artwork}
                    alt={topAlbum.title}
                    className="w-[126px] h-[126px] sm:w-[138px] sm:h-[138px] shrink-0 shadow-[0_20px_42px_rgba(0,0,0,0.48)]"
                    rounded="rounded-xl"
                    iconSize={36}
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-display text-[22px] sm:text-[24px] font-extrabold leading-tight text-white line-clamp-3">
                      {topAlbum.title}
                    </p>
                    <p className="text-[14px] text-white/80 truncate">{topAlbum.artist}</p>
                    <p className="text-[13.5px] text-white/70 tabular-nums">
                      {topAlbum.durationLabel} · {topAlbum.plays}{' '}
                      {topAlbum.plays === 1 ? 'play' : 'plays'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.08] p-5 text-sm text-white/75">
                  No album metadata recorded in this timeframe yet.
                </div>
              )}
            </div>

            {metrics.topAlbums.length > 1 && (
              <div className="space-y-2.5 pr-14 pb-1">
                {metrics.topAlbums.slice(1, 5).map((item) => (
                  <div key={`${item.title}_${item.rank}`} className="flex items-center gap-3">
                    <span className="w-4 text-center text-[13px] font-bold text-white/45 tabular-nums shrink-0">
                      {item.rank}
                    </span>
                    <Artwork
                      src={item.artwork}
                      alt={item.title}
                      className="w-10 h-10 shrink-0"
                      rounded="rounded-lg"
                      iconSize={16}
                    />
                    <span className="flex-1 min-w-0 font-display text-[14.5px] font-semibold text-white truncate">
                      {item.title}
                    </span>
                    <span className="text-[13px] font-medium text-white/70 tabular-nums shrink-0">
                      {item.durationLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'top_genres':
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <h2 className="font-display text-[30px] sm:text-[33px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80">
              Together, <span className="font-extrabold text-white">Your genres</span> shaped your
              sound.
            </h2>

            {topGenre ? (
              <div className="space-y-6 pb-2 pr-14">
                <div>
                  <p className="font-display text-[46px] sm:text-[52px] font-extrabold leading-[1.02] tracking-tight text-white truncate">
                    {topGenre.genre}
                  </p>
                  <p className="text-[16px] font-semibold text-white/72 tabular-nums mt-1.5">
                    {topGenre.durationLabel}
                  </p>
                </div>

                {metrics.topGenres.length > 1 && (
                  <div className="space-y-2.5">
                    {metrics.topGenres.slice(1, 5).map((item) => (
                      <div key={`${item.genre}_${item.rank}`} className="flex items-center gap-3">
                        <span className="w-4 text-center text-[13px] font-bold text-white/45 tabular-nums shrink-0">
                          {item.rank}
                        </span>
                        <span className="flex-1 min-w-0 font-display text-[15px] font-semibold text-white truncate">
                          {item.genre}
                        </span>
                        <span className="text-[13.5px] font-medium text-white/72 tabular-nums shrink-0">
                          {item.durationLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="pb-4 pr-14 space-y-2">
                <p className="font-display text-2xl font-bold text-white">
                  No genre metadata recorded
                </p>
                <p className="text-sm leading-relaxed text-white/75">
                  {metrics.genreMissingNotice ||
                    'Played tracks in this period did not include genre tags.'}
                </p>
              </div>
            )}
          </div>
        );

      case 'summary':
      default:
        return (
          <div className="flex-1 flex flex-col justify-between min-h-0">
            <div className="space-y-6">
              <h2 className="font-display text-[31px] sm:text-[34px] font-medium leading-[1.15] tracking-[-0.02em] text-white/80">
                Your <span className="font-extrabold text-white">{summaryRangeWord}</span> in music.
              </h2>

              <dl className="space-y-4 text-[15px]">
                <div className="grid grid-cols-[100px_1fr] items-baseline gap-3">
                  <dt className="text-white/60 font-medium">Minutes</dt>
                  <dd className="font-display font-bold text-white tabular-nums truncate">
                    {metrics.totalMinutes > 0 || metrics.totalActiveSeconds === 0
                      ? metrics.totalMinutes.toLocaleString()
                      : `${metrics.totalActiveSeconds}s`}
                  </dd>
                </div>
                <div className="grid grid-cols-[100px_1fr] items-baseline gap-3">
                  <dt className="text-white/60 font-medium">Top song</dt>
                  <dd className="font-display font-bold text-white line-clamp-2">
                    {topSong ? topSong.track.title : 'Not recorded'}
                  </dd>
                </div>
                <div className="grid grid-cols-[100px_1fr] items-baseline gap-3">
                  <dt className="text-white/60 font-medium">Top artist</dt>
                  <dd className="font-display font-bold text-white truncate">
                    {topArtist ? topArtist.name : 'Not recorded'}
                  </dd>
                </div>
                <div className="grid grid-cols-[100px_1fr] items-baseline gap-3">
                  <dt className="text-white/60 font-medium">Top album</dt>
                  <dd className="font-display font-bold text-white line-clamp-2">
                    {topAlbum ? topAlbum.title : 'Not recorded'}
                  </dd>
                </div>
                <div className="grid grid-cols-[100px_1fr] items-baseline gap-3">
                  <dt className="text-white/60 font-medium">Top genre</dt>
                  <dd className="font-display font-bold text-white truncate">
                    {topGenre ? topGenre.genre : 'Not recorded'}
                  </dd>
                </div>
              </dl>
            </div>

            <p className="text-[14px] text-white/72 pr-16">Tap Share to create a picture.</p>
          </div>
        );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WaveChord Replay Stories"
      className="wc-replay-font fixed inset-0 z-[90] bg-black flex items-center justify-center overflow-hidden select-none !text-white"
    >
      {/* Desktop ambient backdrop behind portrait card */}
      <div
        aria-hidden="true"
        className="hidden md:block absolute inset-0 opacity-65 blur-3xl transition-colors duration-500"
        style={{ background: currentGradient.cssBackground }}
      />

      {/* Portrait Story Stage (full-screen edge-to-edge on mobile, 9:16 stage on desktop) */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerUpOrCancel(e, false)}
        onPointerCancel={(e) => handlePointerUpOrCancel(e, true)}
        onContextMenu={(e) => e.preventDefault()}
        className="relative w-full h-full md:max-w-[430px] md:h-[min(92vh,840px)] md:rounded-[32px] md:ring-1 md:ring-white/15 md:shadow-[0_28px_80px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col !text-white touch-none transition-[background] duration-300"
        style={{ background: currentGradient.cssBackground }}
      >
        {/* Top Controls & Segmented Progress Indicator */}
        <div
          className="relative z-20 px-4 sm:px-5 space-y-2.5 shrink-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)' }}
        >
          {/* Close Button at top right */}
          <div className="flex justify-end">
            <button
              type="button"
              data-story-control="true"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic('selection');
                onClose();
              }}
              aria-label="Close Replay Stories"
              className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 active:scale-95 transition-all"
            >
              <X className="w-6 h-6" />
            </button>
          </div>

          {/* 7-Segment Story Progress Bar */}
          <div className="grid grid-cols-7 gap-1.5" aria-hidden="true">
            {STORY_SLIDES.map((id, idx) => {
              const fillPct =
                idx < slideIndex ? 100 : idx === slideIndex ? Math.min(100, progress * 100) : 0;
              return (
                <div
                  key={id}
                  className="h-[2.5px] rounded-full bg-white/25 overflow-hidden"
                >
                  <div
                    className="h-full bg-white rounded-full"
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Replay · Timeframe + WaveChord Branding Row */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="font-display text-[15px] font-bold tracking-tight text-white whitespace-nowrap truncate">
              Replay · {metrics.rangeSubtitle}
            </span>
            <ReplayBrandMark />
          </div>
        </div>

        {/* Active Story Content with Smooth Transitions */}
        <div
          className="relative z-10 flex-1 flex flex-col min-h-0 px-5 pt-4"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentSlideId}
              initial={
                reduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: direction * 20, scale: 0.99 }
              }
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={
                reduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: -direction * 20, scale: 0.99 }
              }
              transition={{ duration: reduceMotion ? 0.08 : 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col min-h-0"
            >
              {renderSlideBody()}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Floating Liquid-Glass Share Button (Bottom Right) */}
        <button
          type="button"
          data-story-control="true"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={handleOpenShareSheet}
          aria-label="Open Share my Replay poster preview"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}
          className="absolute right-5 z-30 w-12 h-12 rounded-full bg-white/[0.16] hover:bg-white/[0.24] backdrop-blur-xl ring-1 ring-inset ring-white/25 !text-white shadow-[0_12px_30px_rgba(0,0,0,0.4)] flex items-center justify-center transition-all active:scale-95 cursor-pointer"
        >
          <Share className="w-5 h-5" />
        </button>
      </div>

      <AnimatePresence>
        {shareSheetSlideId && (
          <ReplayShareSheet
            slideId={shareSheetSlideId}
            metrics={metrics}
            artistArtworkResolver={artistArtworkResolver}
            reduceMotion={reduceMotion}
            onClose={closeShareSheet}
            onToast={pushToast}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
