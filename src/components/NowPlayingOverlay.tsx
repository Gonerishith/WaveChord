import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Gauge,
  Loader2,
  Maximize,
  MoonStar,
  Sliders,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from './AppIcon';
import { EQ_LABELS, EQ_PRESETS } from '../lib/audioEngine';
import { Artwork } from './Artwork';
import { AudioVisualizer } from './AudioVisualizer';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';
import { formatTime } from './TrackRow';
import { MarqueeTitle } from './MarqueeTitle';
import { SongOptionsSheet } from './SongOptionsSheet';
import { AudioOutputSheet, mapRouteTypeToTriggerIcon } from './AudioOutputSheet';
import { computeAtmosphericPalette } from '../lib/blending';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import { AtmosphericBackdrop } from './AtmosphericBackdrop';
import { useAudioOutputDevice } from '../hooks/useAudioOutputDevice';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS = [null, 5, 10, 15, 30, 45, 60, 90];

function isLetterboxedYtThumb(url?: string | null): boolean {
  if (!url) return false;
  return /i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/(?:hqdefault|sddefault|default)\.(?:jpg|webp)/i.test(url);
}

export const NowPlayingOverlay: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingTab,
    currentTrack,
    currentIndex,
    queue,
    history,
    isPlaying,
    isBuffering,
    isResolvingPlayback,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    autoplay,
    playbackSpeed,
    sleepTimerMinutes,
    sleepTimerEndsAt,
    sleepTimerEndOfTrack,
    dynamicPalette,
    lyrics,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleAutoplay,
    setPlaybackSpeed,
    setSleepTimer,
    setSleepTimerEndOfTrack,
    playTrack,
    playQueueIndex,
    removeFromQueue,
    removeQueueIndices,
    reorderQueue,
    clearQueue,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    preferences,
    updatePreferences,
    applyEqPreset,
    pushToast,
    navigateToAlbum,
    navigateToArtist,
    activeAudioInfo,
  } = useWaveChord();

  const audioOutput = useAudioOutputDevice();
  const {
    deviceName: detectedAudioDevice,
    activeRouteType,
  } = audioOutput;
  const outputTriggerIcon = mapRouteTypeToTriggerIcon(activeRouteType);

  const [lyricsFullscreen, setLyricsFullscreen] = useState(false);
  const [lyricsDisplayMode, setLyricsDisplayMode] = useState<'normal' | 'immersive'>('normal');
  const [mobileSheet, setMobileSheet] = useState<'none' | 'queue' | 'audio' | 'more'>('none');
  const [isSelectingQueue, setIsSelectingQueue] = useState(false);
  const [selectedQueueIndices, setSelectedQueueIndices] = useState<number[]>([]);
  const [showPreviouslyPlayed, setShowPreviouslyPlayed] = useState(true);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);

  const isSplitLyricsActive = nowPlayingTab === 'lyrics';
  const isQueueTabActive = nowPlayingTab === 'queue';
  const isLyricsViewActive = nowPlayingOpen && (isSplitLyricsActive || lyricsFullscreen);

  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const [heroPrevArt, setHeroPrevArt] = useState<string | null>(null);
  const [heroCurrArt, setHeroCurrArt] = useState<string>(currentTrack?.artwork || '/pwa-512x512.png');
  const [heroCurrReady, setHeroCurrReady] = useState<boolean>(true);

  useEffect(() => {
    const nextArt = currentTrack?.artwork || '/pwa-512x512.png';
    if (nextArt === heroCurrArt) return;
    setHeroPrevArt(heroCurrArt);
    setHeroCurrArt(nextArt);
    if (reduceMotion) {
      setHeroCurrReady(true);
      setHeroPrevArt(null);
      return;
    }
    setHeroCurrReady(false);
    let cancelled = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setHeroCurrReady(true);
    }, 750);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      if (!cancelled) {
        window.clearTimeout(fallbackTimer);
        setHeroCurrReady(true);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        window.clearTimeout(fallbackTimer);
        setHeroCurrReady(true);
      }
    };
    img.src = nextArt;
    if (img.complete) {
      window.clearTimeout(fallbackTimer);
      setHeroCurrReady(true);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [currentTrack?.artwork, heroCurrArt, reduceMotion]);

  useEffect(() => {
    if (!heroCurrReady || !heroPrevArt) return;
    const id = window.setTimeout(() => setHeroPrevArt(null), reduceMotion ? 0 : 620);
    return () => window.clearTimeout(id);
  }, [heroCurrReady, heroPrevArt, reduceMotion]);

  // Reset multi-select and transient sub-views when closing Now Playing
  useEffect(() => {
    if (!isQueueTabActive && !nowPlayingOpen) {
      setIsSelectingQueue(false);
      setSelectedQueueIndices([]);
    }
    if (!nowPlayingOpen) {
      setMobileSheet('none');
      setLyricsFullscreen(false);
    }
  }, [isQueueTabActive, nowPlayingOpen]);

  // Lock background page scroll and clear stray horizontal offset while Now Playing is open
  const isOverlayVisible = nowPlayingOpen && Boolean(currentTrack);
  useEffect(() => {
    if (!isOverlayVisible || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (typeof window !== 'undefined' && window.scrollX !== 0) {
      window.scrollTo(0, window.scrollY);
    }
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [isOverlayVisible]);

  useEffect(() => {
    setSelectedQueueIndices((prev) => prev.filter((idx) => idx >= 0 && idx < queue.length && idx !== currentIndex));
  }, [queue.length, currentIndex]);

  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  const startInactivityTimer = useCallback(() => {
    clearInactivityTimer();
    if (!isLyricsViewActive || !isPlaying || mobileSheet !== 'none') {
      return;
    }
    inactivityTimerRef.current = window.setTimeout(() => {
      setLyricsDisplayMode('immersive');
    }, 3000);
  }, [clearInactivityTimer, isLyricsViewActive, isPlaying, mobileSheet]);

  // Lifecycle management for centralized 3000ms inactivity timer (independent of currentTime / lyric ticks)
  useEffect(() => {
    if (!isLyricsViewActive || !isPlaying || mobileSheet !== 'none') {
      clearInactivityTimer();
      setLyricsDisplayMode('normal');
      return;
    }
    startInactivityTimer();
    return () => {
      clearInactivityTimer();
    };
  }, [isLyricsViewActive, isPlaying, mobileSheet, startInactivityTimer, clearInactivityTimer]);

  // Ensure normal controls appear immediately whenever Lyrics is first opened
  useEffect(() => {
    if (isLyricsViewActive) {
      setLyricsDisplayMode('normal');
    }
  }, [isLyricsViewActive]);

  const handleLyricsEmptyTap = useCallback(() => {
    setLyricsDisplayMode('normal');
    startInactivityTimer();
  }, [startInactivityTimer]);

  const handleControlInteraction = useCallback(() => {
    if (isLyricsViewActive) {
      setLyricsDisplayMode('normal');
      startInactivityTimer();
    }
  }, [isLyricsViewActive, startInactivityTimer]);

  const handleLyricsUserActivity = useCallback(() => {
    if (lyricsDisplayMode === 'normal') {
      startInactivityTimer();
    }
  }, [lyricsDisplayMode, startInactivityTimer]);

  const activeLyricPreview = useMemo(() => {
    if (!lyrics) return 'Lyrics not available';
    if (lyrics.status === 'synced' && lyrics.lines.length > 0) {
      let curText = lyrics.lines[0].text;
      for (const line of lyrics.lines) {
        if (currentTime + 0.15 >= line.time) curText = line.text;
        else break;
      }
      return curText;
    }
    if (lyrics.status === 'plain') return 'Lyrics available · Tap to view';
    return 'Lyrics not available';
  }, [lyrics, currentTime]);

  const atmosphere = useMemo(
    () =>
      computeAtmosphericPalette(
        dynamicPalette.rgb,
        dynamicPalette.secondaryRgb,
        dynamicPalette.bottomRgb
      ),
    [dynamicPalette]
  );

  // Real playback data for Previously played & Upcoming queue items
  const { previouslyPlayedEntries, upcomingEntries } = useMemo(() => {
    const safeIdx = currentIndex >= 0 && currentIndex < queue.length ? currentIndex : -1;
    const prevQueue =
      safeIdx > 0
        ? queue.slice(0, safeIdx).map((track, idx) => ({ track, queueIndex: idx as number | null }))
        : [];
    const upcoming =
      safeIdx >= 0
        ? queue.slice(safeIdx + 1).map((track, offset) => ({ track, queueIndex: safeIdx + 1 + offset }))
        : queue.map((track, idx) => ({ track, queueIndex: idx }));

    if (prevQueue.length > 0) {
      return { previouslyPlayedEntries: prevQueue, upcomingEntries: upcoming };
    }

    const curId = currentTrack?.id;
    const upcomingIds = new Set(upcoming.map((u) => u.track.id));
    const seen = new Set<string>();
    const fromHistory: Array<{ track: typeof queue[number]; queueIndex: number | null }> = [];
    for (const h of history) {
      if (!h.track || h.track.id === curId || upcomingIds.has(h.track.id) || seen.has(h.track.id)) {
        continue;
      }
      seen.add(h.track.id);
      fromHistory.push({ track: h.track, queueIndex: null });
      if (fromHistory.length >= 10) break;
    }
    return { previouslyPlayedEntries: fromHistory, upcomingEntries: upcoming };
  }, [queue, currentIndex, history, currentTrack?.id]);

  const hasAvailableLyrics = Boolean(
    lyrics &&
      (lyrics.status === 'synced' || lyrics.status === 'plain') &&
      !preferences.hideLyricsPreview
  );

  const toggleSelectQueueIndex = useCallback((idx: number) => {
    setSelectedQueueIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  }, []);

  if (!currentTrack) return null;

  const liked = isTrackLiked(currentTrack.id);
  const safeDuration = Math.max(duration || currentTrack.duration || 0, 1);
  const clampedTime = Math.min(currentTime, safeDuration);
  const remainingSec = Math.max(0, safeDuration - clampedTime);
  const progressPct = safeDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / safeDuration) * 100)) : 0;
  const volumePct = (muted ? 0 : volume) * 100;
  const honestBadge = activeAudioInfo
    ? activeAudioInfo.isLossless
      ? `Lossless ${activeAudioInfo.codec}${activeAudioInfo.bitDepth && activeAudioInfo.sampleRateHz ? ` · ${activeAudioInfo.bitDepth}-bit/${(activeAudioInfo.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')}kHz` : ''}`
      : `${activeAudioInfo.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps ` : ''}${activeAudioInfo.codec !== 'UNKNOWN' ? activeAudioInfo.codec : 'Audio'} · ${activeAudioInfo.sourceName}`
    : currentTrack.provider === 'youtube' && currentTrack.capabilities.requiresVisibleVideo
    ? 'Official Music Video'
    : currentTrack.capabilities.qualityLabel;

  const shortQualityLabel = activeAudioInfo
    ? activeAudioInfo.isLossless
      ? `Lossless ${activeAudioInfo.codec}`
      : `${activeAudioInfo.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps ` : ''}${activeAudioInfo.codec !== 'UNKNOWN' ? activeAudioInfo.codec : 'Audio'}`
    : currentTrack.provider === 'youtube' && currentTrack.capabilities.requiresVisibleVideo
    ? 'Official Video'
    : 'Audio Stream';

  const handleShare = async () => {
    const shareText = `${currentTrack.title} — ${currentTrack.artist}${
      currentTrack.externalUrl ? ` (${currentTrack.externalUrl})` : ''
    }`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: currentTrack.title,
          text: shareText,
          url: currentTrack.externalUrl || window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(shareText);
        pushToast('Track link copied to clipboard.', 'success');
      }
    } catch {
      // User cancelled share dialog
    }
  };

  const toggleBrowserFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (dy > 95 && Math.abs(dy) > Math.abs(dx)) {
      if (lyricsFullscreen) setLyricsFullscreen(false);
      else setNowPlayingOpen(false);
    } else if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) nextTrack();
      else prevTrack();
    }
  };

  const overlayContent = (
    <AnimatePresence>
      {nowPlayingOpen && (
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          className={`fixed inset-0 w-full h-full z-[49] flex flex-col overflow-hidden text-white ${
            reduceMotion ? '' : 'transition-colors duration-[520ms] ease-out'
          }`}
          style={{
            backgroundColor: atmosphere.deep,
          }}
        >
          {/* Unified Atmospheric Artwork Backdrop (Now Playing, Lyrics & Queue Mode) */}
          <AtmosphericBackdrop
            artwork={currentTrack.artwork || '/pwa-512x512.png'}
            atmosphere={atmosphere}
            variant={isSplitLyricsActive || lyricsFullscreen || isQueueTabActive ? 'lyrics' : 'now-playing'}
            reduceMotion={reduceMotion}
          />

          {/* FULL-SCREEN SYNCED LYRICS SHEET */}
          {lyricsFullscreen ? (
            <div className="relative z-10 flex-1 min-h-0 px-6 sm:px-10 pb-safe max-w-2xl w-full mx-auto flex flex-col">
              {/* Top Drag Pill */}
              <div className="flex justify-center pt-3 pb-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLyricsFullscreen(false)}
                  aria-label="Close full-screen lyrics"
                  className="w-10 h-1 rounded-full bg-white/50 hover:bg-white transition-colors"
                />
              </div>

              {/* Compact Song Header */}
              <div
                onClick={handleControlInteraction}
                className="flex items-center justify-between gap-3 py-2 shrink-0"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Artwork
                    src={currentTrack.artwork}
                    alt={currentTrack.title}
                    className="w-12 h-12 shrink-0"
                    rounded="rounded-lg"
                    iconSize={20}
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigateToAlbum({ title: currentTrack.album || currentTrack.title, artist: currentTrack.artist, artwork: currentTrack.artwork });
                        setLyricsFullscreen(false);
                        setNowPlayingOpen(false);
                      }}
                      className="text-left w-full block cursor-pointer"
                    >
                      <MarqueeTitle
                        title={currentTrack.title}
                        trackKey={currentTrack.id}
                        className="text-[15px] font-bold text-white"
                        reduceMotion={preferences.reduceMotion}
                      />
                    </button>
                    <p className="text-[13px] text-white/65 truncate">{currentTrack.artist}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      toggleLikeTrack(currentTrack);
                    }}
                    aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                    className="w-11 h-11 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                  >
                    <AppIcon name="favorite" filled={liked} className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSheet('more')}
                    aria-label="More track options"
                    className="relative w-11 h-11 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                  >
                    <AppIcon name="more" className="w-[18px] h-[18px]" />
                    {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-300 ring-2 ring-black/40"
                      />
                    )}
                  </button>
                </div>
              </div>

              {/* Transparent Expanding Lyrics Viewport */}
              <div className="flex-1 min-h-0 flex flex-col">
                <SyncedLyricsPanel
                  minimalSplit
                  immersive={lyricsDisplayMode === 'immersive'}
                  onToggleFullscreen={() => setLyricsFullscreen(false)}
                  onShareTrack={handleShare}
                  onTapEmptyArea={handleLyricsEmptyTap}
                  onLyricSeek={handleLyricsUserActivity}
                  onUserScroll={handleLyricsUserActivity}
                />
              </div>

              {/* Smoothly Collapsible Playback Controls */}
              <div
                className={`grid shrink-0 transition-[grid-template-rows,opacity,transform] duration-[350ms] ease-out ${
                  lyricsDisplayMode === 'immersive'
                    ? 'grid-rows-[0fr] opacity-0 translate-y-6 pointer-events-none'
                    : 'grid-rows-[1fr] opacity-100 translate-y-0'
                }`}
              >
                <div className="overflow-hidden min-h-0">
                  <div className="pb-4 pt-1" onClick={handleControlInteraction}>
                    <input
                      type="range"
                      min={0}
                      max={safeDuration}
                      step={0.5}
                      value={clampedTime}
                      onChange={(e) => {
                        seekTo(Number(e.target.value));
                        handleControlInteraction();
                      }}
                      aria-label="Seek track position"
                      className="w-full wc-slider-thumbless rounded-full h-1.5"
                      style={{
                        background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255, 255, 255, 0.28) ${progressPct}%)`,
                      }}
                    />
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/60">
                      <span>{formatTime(clampedTime)}</span>
                      <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-white/80 tracking-wide">
                        {activeAudioInfo?.isLossless && (
                          <AppIcon name="lossless" className="w-4 h-3.5 text-white/90" title="Lossless" />
                        )}
                        <span>{shortQualityLabel}</span>
                        {preferences.crossfadeSeconds > 0 && (
                          <AppIcon
                            name="crossfade"
                            className="w-3.5 h-3.5 text-white/75"
                            title={`Crossfade ${preferences.crossfadeSeconds}s`}
                          />
                        )}
                      </span>
                      <span>-{formatTime(remainingSec)}</span>
                    </div>

                    <div className="mt-4 flex items-center justify-evenly">
                      <button
                        type="button"
                        onClick={prevTrack}
                        aria-label="Previous track"
                        className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <AppIcon name="previous" className="w-9 h-9" />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlayPause}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        className="w-18 h-18 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        {isPlaying ? (
                          <AppIcon name="pause" className="w-12 h-12" />
                        ) : (
                          <AppIcon name="play" className="w-12 h-12 translate-x-0.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={nextTrack}
                        aria-label="Next track"
                        className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <AppIcon name="next" className="w-9 h-9" />
                      </button>
                    </div>

                    <div className="mt-4 flex items-center gap-3 px-1">
                      <AppIcon name="volume-low" className="w-4 h-4 text-white/50 shrink-0" />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={muted ? 0 : volume}
                        onChange={(e) => {
                          setVolume(Number(e.target.value));
                          handleControlInteraction();
                        }}
                        aria-label="Volume"
                        className="flex-1 wc-slider-thumbless rounded-full h-1"
                        style={{
                          background: `linear-gradient(to right, #ffffff ${volumePct}%, rgba(255, 255, 255, 0.28) ${volumePct}%)`,
                        }}
                      />
                      <AppIcon name="volume" className="w-4 h-4 text-white/80 shrink-0" />
                    </div>

                    <div className="mt-4 flex items-center justify-around px-2">
                      <button
                        type="button"
                        onClick={() => setLyricsFullscreen(false)}
                        aria-label="Exit full-screen lyrics"
                        className="p-2.5 rounded-full bg-white/20 text-white transition-colors"
                      >
                        <AppIcon name="lyrics" filled className="w-6 h-6" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileSheet('audio')}
                        aria-label={detectedAudioDevice ? `Audio output: ${detectedAudioDevice}` : 'Audio output'}
                        className={`p-2.5 rounded-full transition-colors ${
                          activeRouteType !== 'phone-speaker'
                            ? 'text-white'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.span
                            key={outputTriggerIcon}
                            initial={{ opacity: 0, scale: 0.84 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.84 }}
                            transition={{ duration: 0.16, ease: 'easeOut' }}
                            className="inline-flex items-center justify-center"
                          >
                            <AppIcon name={outputTriggerIcon} className="w-6 h-6" />
                          </motion.span>
                        </AnimatePresence>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLyricsFullscreen(false);
                          setMobileSheet('none');
                          setNowPlayingTab('queue');
                        }}
                        aria-label="Open playback queue"
                        className="p-2.5 text-white/80 hover:text-white transition-colors"
                      >
                        <AppIcon name="queue" className="w-6 h-6" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* ========================================================================== */}
              {/* MOBILE PORTRAIT NOW PLAYING (Artwork / Split Lyrics / Immersive Queue)     */}
              {/* ========================================================================== */}
              <div className="lg:hidden relative flex-1 min-h-0 flex flex-col">
                {/* Seamless Dissolving Full-Bleed Artwork Backdrop (Artwork tab only, 0% horizontal edge) */}
                {!isSplitLyricsActive && !isQueueTabActive && (
                  <>
                    <div className="absolute inset-x-0 top-0 h-[66%] pointer-events-none overflow-hidden">
                      <div className="relative w-full h-full wc-hero-dissolve">
                        {heroPrevArt && heroPrevArt !== heroCurrArt && (
                          <img
                            src={heroPrevArt}
                            alt=""
                            referrerPolicy="no-referrer"
                            className={`absolute inset-0 w-full h-full object-cover opacity-100 ${
                              isLetterboxedYtThumb(heroPrevArt) ? 'scale-[1.36]' : ''
                            }`}
                          />
                        )}
                        <img
                          key={heroCurrArt}
                          src={heroCurrArt}
                          alt={currentTrack.title}
                          referrerPolicy="no-referrer"
                          className={`absolute inset-0 w-full h-full object-cover ${
                            isLetterboxedYtThumb(heroCurrArt) ? 'scale-[1.36]' : ''
                          } ${
                            preferences.reduceMotion ? '' : 'transition-opacity duration-[550ms] ease-out'
                          } ${heroCurrReady ? 'opacity-100' : 'opacity-0'}`}
                        />
                      </div>
                    </div>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        backgroundImage: atmosphere.nowPlayingScrimGradient,
                      }}
                    />
                  </>
                )}

                {/* Top Drag Pill */}
                <div className="relative z-10 flex justify-center pt-3 pb-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setNowPlayingOpen(false)}
                    aria-label="Minimize Now Playing"
                    className="w-10 h-1 rounded-full bg-white/50 hover:bg-white transition-colors"
                  />
                </div>

                {isQueueTabActive ? (
                  /* ====================================================================== */
                  /* IMMERSIVE MOBILE QUEUE VIEW (Matches BitChord Reference Screenshot 1)   */
                  /* ====================================================================== */
                  <div className="relative z-10 flex-1 min-h-0 flex flex-col px-6 pb-safe">
                    {/* Compact Current Song Header */}
                    <div className="flex items-center justify-between gap-3 py-1.5 shrink-0">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Artwork
                          src={currentTrack.artwork}
                          alt={currentTrack.title}
                          className="w-12 h-12 shrink-0 shadow-md"
                          rounded="rounded-lg"
                          iconSize={20}
                        />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              navigateToAlbum({
                                title: currentTrack.album || currentTrack.title,
                                artist: currentTrack.artist,
                                artwork: currentTrack.artwork,
                              });
                              setNowPlayingOpen(false);
                            }}
                            className="text-left w-full block cursor-pointer"
                          >
                            <MarqueeTitle
                              title={currentTrack.title}
                              trackKey={currentTrack.id}
                              className="text-[15px] font-bold text-white"
                              reduceMotion={preferences.reduceMotion}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigateToArtist({
                                name: currentTrack.artist,
                                artwork: currentTrack.artwork,
                              });
                              setNowPlayingOpen(false);
                            }}
                            className="text-left w-full text-[13px] text-white/65 hover:text-white truncate block cursor-pointer"
                          >
                            {currentTrack.artist}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleLikeTrack(currentTrack)}
                          aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                          style={atmosphere.glassControlStyle}
                          className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                        >
                          <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMobileSheet('more')}
                          aria-label="More track options"
                          style={atmosphere.glassControlStyle}
                          className="relative w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                        >
                          <AppIcon name="more" className="w-4 h-4" />
                          {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                            <span
                              aria-hidden="true"
                              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-300 ring-1 ring-black/40"
                            />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Queue Heading + Select Action */}
                    <div className="mt-3 flex items-center justify-between gap-2 shrink-0">
                      <h2 className="font-display text-[19px] font-bold tracking-tight text-white">
                        Queue
                      </h2>
                      <div className="flex items-center gap-2">
                        {isSelectingQueue && upcomingEntries.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedQueueIndices.length > 0) {
                                removeQueueIndices(selectedQueueIndices);
                                setSelectedQueueIndices([]);
                              } else {
                                const upcomingIdxList = upcomingEntries
                                  .map((e) => e.queueIndex)
                                  .filter((i): i is number => i !== null);
                                setSelectedQueueIndices(upcomingIdxList);
                              }
                            }}
                            className="text-[12.5px] font-semibold text-white/85 hover:text-white px-2.5 py-1 rounded-full bg-white/12 transition-colors"
                          >
                            {selectedQueueIndices.length > 0
                              ? `Remove (${selectedQueueIndices.length})`
                              : 'Select Next'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setIsSelectingQueue((prev) => !prev);
                            setSelectedQueueIndices([]);
                          }}
                          className="text-[14px] font-semibold text-white/85 hover:text-white px-1.5 py-0.5 transition-colors"
                        >
                          {isSelectingQueue ? 'Done' : 'Select'}
                        </button>
                      </div>
                    </div>

                    {/* Independently Scrollable Queue List with Soft Lower-Edge Fade */}
                    <div
                      onTouchStart={(e) => e.stopPropagation()}
                      onTouchEnd={(e) => e.stopPropagation()}
                      className="mt-2.5 flex-1 min-h-0 overflow-y-auto no-scrollbar wc-queue-scroll-fade pr-0.5 pb-6 space-y-4"
                    >
                      {previouslyPlayedEntries.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 pt-0.5 pb-1">
                            <button
                              type="button"
                              onClick={() => setShowPreviouslyPlayed((prev) => !prev)}
                              className="text-[13.5px] font-semibold text-white/80 hover:text-white transition-colors"
                            >
                              Previously played
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowPreviouslyPlayed((prev) => !prev)}
                              aria-label={
                                showPreviouslyPlayed
                                  ? 'Collapse previously played'
                                  : 'Show previously played'
                              }
                              className="p-1 text-white/75 hover:text-white transition-colors"
                            >
                              <AppIcon name="playlist" className="w-[18px] h-[18px]" />
                            </button>
                          </div>

                          {showPreviouslyPlayed &&
                            previouslyPlayedEntries.map((entry, idx) => {
                              const qIdx = entry.queueIndex;
                              const isSelected = qIdx !== null && selectedQueueIndices.includes(qIdx);
                              return (
                                <div
                                  key={`prev_${entry.track.id}_${qIdx ?? idx}`}
                                  className={`flex items-center gap-3 py-1 px-1 rounded-xl transition-colors ${
                                    isSelected ? 'bg-white/14' : 'hover:bg-white/[0.06]'
                                  }`}
                                >
                                  {isSelectingQueue && qIdx !== null && (
                                    <button
                                      type="button"
                                      onClick={() => toggleSelectQueueIndex(qIdx)}
                                      aria-label={isSelected ? 'Deselect track' : 'Select track'}
                                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                                        isSelected
                                          ? 'bg-white border-white text-zinc-950'
                                          : 'border-white/40 text-transparent'
                                      }`}
                                    >
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isSelectingQueue && qIdx !== null) {
                                        toggleSelectQueueIndex(qIdx);
                                      } else if (qIdx !== null) {
                                        playQueueIndex(qIdx);
                                      } else {
                                        playTrack(entry.track);
                                      }
                                    }}
                                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                                  >
                                    <Artwork
                                      src={entry.track.artwork}
                                      alt={entry.track.title}
                                      className="w-11 h-11 shrink-0 shadow-sm"
                                      rounded="rounded-lg"
                                      iconSize={16}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[14px] font-semibold text-white truncate">
                                        {entry.track.title}
                                      </p>
                                      <p className="text-[12.5px] text-white/60 truncate">
                                        {entry.track.artist}
                                      </p>
                                    </div>
                                  </button>
                                  {isSelectingQueue && qIdx !== null && (
                                    <button
                                      type="button"
                                      onClick={() => removeFromQueue(qIdx)}
                                      aria-label="Remove from queue"
                                      className="p-1.5 rounded-lg text-white/60 hover:text-rose-300 shrink-0"
                                    >
                                      <AppIcon name="remove" className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        {(previouslyPlayedEntries.length > 0 || upcomingEntries.length > 0) && (
                          <div className="flex items-center justify-between gap-2 pt-1 pb-0.5">
                            <span className="text-[13.5px] font-semibold text-white/80">
                              Playing Next
                            </span>
                            {isSelectingQueue && upcomingEntries.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const upcomingIdxList = upcomingEntries
                                    .map((e) => e.queueIndex)
                                    .filter((i): i is number => i !== null);
                                  removeQueueIndices(upcomingIdxList);
                                  setIsSelectingQueue(false);
                                  setSelectedQueueIndices([]);
                                }}
                                className="text-[12px] font-medium text-white/65 hover:text-white transition-colors"
                              >
                                Clear up next
                              </button>
                            )}
                          </div>
                        )}

                        {upcomingEntries.length === 0 ? (
                          <p className="text-xs text-white/55 py-2">
                            {autoplay
                              ? 'End of queue · Autoplay will continue with similar music'
                              : 'No upcoming songs queued'}
                          </p>
                        ) : (
                          upcomingEntries.map((entry, offset) => {
                            const qIdx = entry.queueIndex!;
                            const isSelected = selectedQueueIndices.includes(qIdx);
                            const minUpcomingIdx = currentIndex >= 0 ? currentIndex + 1 : 0;
                            return (
                              <div
                                key={`next_${entry.track.id}_${qIdx}`}
                                className={`flex items-center gap-3 py-1 px-1 rounded-xl transition-colors ${
                                  isSelected ? 'bg-white/14' : 'hover:bg-white/[0.06]'
                                }`}
                              >
                                {isSelectingQueue && (
                                  <button
                                    type="button"
                                    onClick={() => toggleSelectQueueIndex(qIdx)}
                                    aria-label={isSelected ? 'Deselect track' : 'Select track'}
                                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                                      isSelected
                                        ? 'bg-white border-white text-zinc-950'
                                        : 'border-white/40 text-transparent'
                                    }`}
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isSelectingQueue) {
                                      toggleSelectQueueIndex(qIdx);
                                    } else {
                                      playQueueIndex(qIdx);
                                    }
                                  }}
                                  className="flex items-center gap-3 flex-1 min-w-0 text-left"
                                >
                                  <Artwork
                                    src={entry.track.artwork}
                                    alt={entry.track.title}
                                    className="w-11 h-11 shrink-0 shadow-sm"
                                    rounded="rounded-lg"
                                    iconSize={16}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[14px] font-semibold text-white truncate">
                                      {entry.track.title}
                                    </p>
                                    <p className="text-[12.5px] text-white/60 truncate">
                                      {entry.track.artist}
                                    </p>
                                  </div>
                                </button>
                                {isSelectingQueue && (
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {qIdx > minUpcomingIdx && (
                                      <button
                                        type="button"
                                        onClick={() => reorderQueue(qIdx, qIdx - 1)}
                                        aria-label="Move up in queue"
                                        className="p-1.5 rounded-lg text-white/65 hover:text-white"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {offset < upcomingEntries.length - 1 && (
                                      <button
                                        type="button"
                                        onClick={() => reorderQueue(qIdx, qIdx + 1)}
                                        aria-label="Move down in queue"
                                        className="p-1.5 rounded-lg text-white/65 hover:text-white"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeFromQueue(qIdx)}
                                      aria-label="Remove from queue"
                                      className="p-1.5 rounded-lg text-white/65 hover:text-rose-300"
                                    >
                                      <AppIcon name="remove" className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Optional Current Lyric Preview (only shown when lyrics exist) */}
                    {hasAvailableLyrics && (
                      <button
                        type="button"
                        onClick={() => setNowPlayingTab('lyrics')}
                        className="mt-1 mb-2.5 flex items-center gap-1.5 text-left group shrink-0 max-w-full"
                      >
                        <span className="text-[13.5px] font-semibold text-white/90 group-hover:text-white truncate">
                          {activeLyricPreview}
                        </span>
                        <ChevronRight className="w-4 h-4 text-white/55 group-hover:text-white shrink-0" />
                      </button>
                    )}

                    {/* Progress Scrubber + Audio Quality Info */}
                    <div className="shrink-0">
                      <input
                        type="range"
                        min={0}
                        max={safeDuration}
                        step={0.5}
                        value={clampedTime}
                        onChange={(e) => seekTo(Number(e.target.value))}
                        aria-label="Seek track position"
                        className="w-full wc-slider-thumbless rounded-full h-1.5"
                        style={{
                          background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255, 255, 255, 0.28) ${progressPct}%)`,
                        }}
                      />
                      <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/70">
                        <span>{formatTime(clampedTime)}</span>
                        <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-white/85 tracking-wide">
                          {activeAudioInfo?.isLossless ? (
                            <AppIcon name="lossless" className="w-4 h-3.5 text-white/90" title="Lossless" />
                          ) : (
                            <AppIcon name={outputTriggerIcon} className="w-3.5 h-3.5 text-white/85" />
                          )}
                          <span>{shortQualityLabel}</span>
                          {preferences.crossfadeSeconds > 0 && (
                            <AppIcon
                              name="crossfade"
                              className="w-3.5 h-3.5 text-white/75"
                              title={`Crossfade ${preferences.crossfadeSeconds}s`}
                            />
                          )}
                        </span>
                        <span>-{formatTime(remainingSec)}</span>
                      </div>
                    </div>

                    {/* Large Transport Controls */}
                    <div className="mt-3.5 flex items-center justify-evenly shrink-0">
                      <button
                        type="button"
                        onClick={prevTrack}
                        aria-label="Previous track"
                        className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <AppIcon name="previous" className="w-9 h-9" />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlayPause}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        className="w-18 h-18 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        {isPlaying ? (
                          <AppIcon name="pause" className="w-12 h-12" />
                        ) : (
                          <AppIcon name="play" className="w-12 h-12 translate-x-0.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={nextTrack}
                        aria-label="Next track"
                        className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <AppIcon name="next" className="w-9 h-9" />
                      </button>
                    </div>

                    {/* Bottom Controls Row: Lyrics | [Shuffle | Repeat | Autoplay] Glass Capsule | Highlighted Queue */}
                    <div className="mt-4 flex items-center justify-between gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setNowPlayingTab('lyrics')}
                        aria-label="Show lyrics"
                        className="w-11 h-11 rounded-2xl flex items-center justify-center text-white/80 hover:text-white transition-colors"
                      >
                        <AppIcon name="lyrics" className="w-6 h-6" />
                      </button>

                      <div className="relative flex items-center rounded-full wc-liquid-glass wc-liquid-refract-pill wc-liquid-rim p-1">
                        <button
                          type="button"
                          onClick={toggleShuffle}
                          aria-label="Toggle shuffle"
                          aria-pressed={shuffle}
                          className={`px-4 py-2 rounded-full transition-all active:scale-95 flex items-center justify-center ${
                            shuffle
                              ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <AppIcon name="shuffle" className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={cycleRepeat}
                          aria-label={`Repeat mode: ${repeatMode}`}
                          aria-pressed={repeatMode !== 'off'}
                          className={`px-4 py-2 rounded-full transition-all active:scale-95 flex items-center justify-center ${
                            repeatMode !== 'off'
                              ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <AppIcon
                            name={repeatMode === 'track' ? 'repeat-one' : 'repeat'}
                            className="w-5 h-5"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={toggleAutoplay}
                          aria-label={autoplay ? 'Disable autoplay' : 'Enable autoplay'}
                          aria-pressed={autoplay}
                          className={`px-4 py-2 rounded-full transition-all active:scale-95 flex items-center justify-center ${
                            autoplay
                              ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <AppIcon name="autoplay" className="w-5 h-5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setNowPlayingTab('artwork')}
                        aria-label="Return to Now Playing artwork"
                        style={{ backgroundColor: atmosphere.highlightColor }}
                        className="w-11 h-11 rounded-full flex items-center justify-center text-zinc-950 shadow-[0_8px_20px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] transition-transform active:scale-95"
                      >
                        <AppIcon name="queue" className="w-6 h-6" />
                      </button>
                    </div>

                    {/* Actual Connected Audio Output Device Name (when detectable) */}
                    <div className="mt-2.5 pb-1 flex justify-center shrink-0 min-h-[18px]">
                      {detectedAudioDevice && (
                        <button
                          type="button"
                          onClick={() => setMobileSheet('audio')}
                          className="text-[11px] font-medium text-white/70 hover:text-white transition-colors truncate max-w-[240px]"
                        >
                          {detectedAudioDevice}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Upper Region: Artwork Mode vs Split Lyrics Mode */
                  <div
                    className={`relative z-10 flex-1 min-h-0 flex flex-col px-6 justify-end ${
                      isSplitLyricsActive && lyricsDisplayMode === 'immersive' ? 'pb-safe' : 'pb-4 pb-safe'
                    }`}
                  >
                    {!isSplitLyricsActive ? (
                      <div className="flex-1 min-h-0 flex flex-col justify-end">
                        {/* Title + Artist + Favorite & More Options */}
                        <div className="flex items-center justify-between gap-3 mb-3.5">
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => {
                                navigateToAlbum({ title: currentTrack.album || currentTrack.title, artist: currentTrack.artist, artwork: currentTrack.artwork });
                                setNowPlayingOpen(false);
                              }}
                              className="text-left w-full block group cursor-pointer"
                            >
                              <MarqueeTitle
                                title={currentTrack.title}
                                trackKey={currentTrack.id}
                                className="font-display text-2xl font-bold text-white group-hover:underline"
                                reduceMotion={preferences.reduceMotion}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                navigateToArtist({ name: currentTrack.artist, artwork: currentTrack.artwork });
                                setNowPlayingOpen(false);
                              }}
                              className="text-left w-full text-base text-white/75 hover:text-white hover:underline truncate mt-0.5 cursor-pointer block"
                            >
                              {currentTrack.artist}
                            </button>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleLikeTrack(currentTrack)}
                              aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                              style={atmosphere.glassControlStyle}
                              className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                            >
                              <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setMobileSheet('more')}
                              aria-label="More track options"
                              style={atmosphere.glassControlStyle}
                              className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                            >
                              <AppIcon name="more" className="w-4 h-4" />
                              {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                                <span
                                  aria-hidden="true"
                                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-300 ring-1 ring-black/40"
                                />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* SPLIT LYRICS MODE */
                      <div className="flex-1 min-h-0 flex flex-col">
                        <div
                          onClick={handleControlInteraction}
                          className="flex items-center justify-between gap-3 py-2 shrink-0"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <Artwork
                              src={currentTrack.artwork}
                              alt={currentTrack.title}
                              className="w-12 h-12 shrink-0"
                              rounded="rounded-lg"
                              iconSize={20}
                            />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigateToAlbum({ title: currentTrack.album || currentTrack.title, artist: currentTrack.artist, artwork: currentTrack.artwork });
                                  setNowPlayingOpen(false);
                                }}
                                className="text-left w-full block cursor-pointer"
                              >
                                <MarqueeTitle
                                  title={currentTrack.title}
                                  trackKey={currentTrack.id}
                                  className="text-[15px] font-bold text-white"
                                  reduceMotion={preferences.reduceMotion}
                                />
                              </button>
                              <p className="text-[13px] text-white/65 truncate">{currentTrack.artist}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleLikeTrack(currentTrack)}
                              aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                              className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                            >
                              <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setMobileSheet('more')}
                              aria-label="More track options"
                              className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                            >
                              <AppIcon name="more" className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="flex-1 min-h-0 flex flex-col">
                          <SyncedLyricsPanel
                            minimalSplit
                            immersive={lyricsDisplayMode === 'immersive'}
                            onToggleFullscreen={() => setLyricsFullscreen(true)}
                            onShareTrack={handleShare}
                            onTapEmptyArea={handleLyricsEmptyTap}
                            onLyricSeek={handleLyricsUserActivity}
                            onUserScroll={handleLyricsUserActivity}
                          />
                        </div>
                      </div>
                    )}

                    {/* Lower Transport + Thumbless Progress Bar + Volume Slider + 3-Icon Dock */}
                    <div
                      className={`grid shrink-0 transition-[grid-template-rows,opacity,transform] duration-[350ms] ease-out ${
                        isSplitLyricsActive && lyricsDisplayMode === 'immersive'
                          ? 'grid-rows-[0fr] opacity-0 translate-y-6 pointer-events-none'
                          : 'grid-rows-[1fr] opacity-100 translate-y-0'
                      }`}
                    >
                      <div className="overflow-hidden min-h-0">
                        <div className="pb-2 pt-1" onClick={handleControlInteraction}>
                          {/* Thumbless Progress Scrubber */}
                          <input
                            type="range"
                            min={0}
                            max={safeDuration}
                            step={0.5}
                            value={clampedTime}
                            onChange={(e) => {
                              seekTo(Number(e.target.value));
                              handleControlInteraction();
                            }}
                            aria-label="Seek track position"
                            className="w-full wc-slider-thumbless rounded-full h-1.5"
                            style={{
                              background: `linear-gradient(to right, #ffffff ${progressPct}%, rgba(255, 255, 255, 0.28) ${progressPct}%)`,
                            }}
                          />
                          <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/60">
                            <span>{formatTime(clampedTime)}</span>
                            <span className="inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-white/80 tracking-wide">
                              {activeAudioInfo?.isLossless && (
                                <AppIcon name="lossless" className="w-4 h-3.5 text-white/90" title="Lossless" />
                              )}
                              <span>{shortQualityLabel}</span>
                              {preferences.crossfadeSeconds > 0 && (
                                <AppIcon
                                  name="crossfade"
                                  className="w-3.5 h-3.5 text-white/75"
                                  title={`Crossfade ${preferences.crossfadeSeconds}s`}
                                />
                              )}
                            </span>
                            <span>-{formatTime(remainingSec)}</span>
                          </div>

                          {/* Vector Transport Controls */}
                          <div className="mt-4 flex items-center justify-evenly">
                            <button
                              type="button"
                              onClick={prevTrack}
                              aria-label="Previous track"
                              className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                            >
                              <AppIcon name="previous" className="w-9 h-9" />
                            </button>
                            <button
                              type="button"
                              onClick={togglePlayPause}
                              aria-label={isPlaying ? 'Pause' : 'Play'}
                              className="w-18 h-18 flex items-center justify-center text-white active:scale-95 transition-transform"
                            >
                              {isPlaying ? (
                                <AppIcon name="pause" className="w-12 h-12" />
                              ) : (
                                <AppIcon name="play" className="w-12 h-12 translate-x-0.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={nextTrack}
                              aria-label="Next track"
                              className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                            >
                              <AppIcon name="next" className="w-9 h-9" />
                            </button>
                          </div>

                          {/* Apple Music Volume Slider Bar */}
                          <div className="mt-4 flex items-center gap-3 px-1">
                            <AppIcon name="volume-low" className="w-4 h-4 text-white/50 shrink-0" />
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={muted ? 0 : volume}
                              onChange={(e) => {
                                setVolume(Number(e.target.value));
                                handleControlInteraction();
                              }}
                              aria-label="Volume"
                              className="flex-1 wc-slider-thumbless rounded-full h-1"
                              style={{
                                background: `linear-gradient(to right, #ffffff ${volumePct}%, rgba(255, 255, 255, 0.28) ${volumePct}%)`,
                              }}
                            />
                            <AppIcon name="volume" className="w-4 h-4 text-white/80 shrink-0" />
                          </div>

                          {/* 3-Icon Bottom Utility Dock */}
                          <div className="mt-4 flex items-center justify-around px-2">
                            <button
                              type="button"
                              onClick={() => setNowPlayingTab(isSplitLyricsActive ? 'artwork' : 'lyrics')}
                              aria-label="Toggle inline synced lyrics"
                              className={`p-2.5 rounded-full transition-colors ${
                                isSplitLyricsActive
                                  ? 'bg-white/20 text-white'
                                  : 'text-white/80 hover:text-white'
                              }`}
                            >
                              <AppIcon name="lyrics" filled={isSplitLyricsActive} className="w-6 h-6" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setMobileSheet('audio')}
                              aria-label={detectedAudioDevice ? `Audio output: ${detectedAudioDevice}` : 'Audio output'}
                              className={`p-2.5 rounded-full transition-colors ${
                                activeRouteType !== 'phone-speaker'
                                  ? 'text-white'
                                  : 'text-white/80 hover:text-white'
                              }`}
                            >
                              <AnimatePresence mode="wait" initial={false}>
                                <motion.span
                                  key={outputTriggerIcon}
                                  initial={{ opacity: 0, scale: 0.84 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.84 }}
                                  transition={{ duration: 0.16, ease: 'easeOut' }}
                                  className="inline-flex items-center justify-center"
                                >
                                  <AppIcon name={outputTriggerIcon} className="w-6 h-6" />
                                </motion.span>
                              </AnimatePresence>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setMobileSheet('none');
                                setNowPlayingTab('queue');
                              }}
                              aria-label="Open playback queue"
                              className="p-2.5 text-white/80 hover:text-white transition-colors"
                            >
                              <AppIcon name="queue" className="w-6 h-6" />
                            </button>
                          </div>

                          {/* Actual Connected Audio Output Device Label (when exposed by OS/bridge) */}
                          {detectedAudioDevice && (
                            <div className="mt-1 flex justify-center">
                              <button
                                type="button"
                                onClick={() => setMobileSheet('audio')}
                                className="text-[11px] font-medium text-white/65 hover:text-white transition-colors truncate max-w-[240px]"
                              >
                                {detectedAudioDevice}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ========================================================================== */}
              {/* DESKTOP WIDE-SCREEN SPLIT PLAYER (lg+)                                     */}
              {/* ========================================================================== */}
              <div className="hidden lg:flex relative z-10 flex-col flex-1 min-h-0">
                <header className="flex items-center justify-between gap-4 px-8 py-4 shrink-0 bg-gradient-to-b from-black/24 via-black/8 to-transparent">
                  <button
                    type="button"
                    onClick={() => setNowPlayingOpen(false)}
                    aria-label="Minimize Now Playing"
                    className="relative inline-flex items-center gap-2 rounded-full wc-glass-control wc-liquid-refract-pill wc-liquid-rim px-3.5 py-2 text-xs font-medium text-white/85 hover:text-white active:scale-95 transition-all whitespace-nowrap"
                  >
                    <AppIcon name="down" className="w-4 h-4" />
                    Minimize
                  </button>

                  <p className="text-xs font-mono text-white/65">{currentTrack.capabilities.qualityLabel}</p>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMobileSheet('audio')}
                      aria-label={detectedAudioDevice ? `Audio output: ${detectedAudioDevice}` : 'Audio output'}
                      title={detectedAudioDevice || 'Audio output'}
                      className="relative inline-flex items-center gap-1.5 px-3 py-2 rounded-full wc-glass-control wc-liquid-refract-pill wc-liquid-rim text-white/85 hover:text-white active:scale-95 transition-all"
                    >
                      <AppIcon name={outputTriggerIcon} className="w-4 h-4" />
                      {detectedAudioDevice && (
                        <span className="text-xs font-medium max-w-[140px] truncate">
                          {detectedAudioDevice}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label="Share track"
                      className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white/85 hover:text-white active:scale-95 transition-all"
                    >
                      <AppIcon name="share" className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileSheet('more')}
                      aria-label="Player options"
                      title="Player options"
                      className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white/85 hover:text-white active:scale-95 transition-all"
                    >
                      <AppIcon name="more" className="w-4 h-4" />
                      {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-300"
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={toggleBrowserFullscreen}
                      aria-label="Toggle fullscreen listening mode"
                      className="relative w-9 h-9 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white/85 hover:text-white active:scale-95 transition-all"
                    >
                      <Maximize className="w-4 h-4" />
                    </button>
                  </div>
                </header>

                <div className="flex-1 min-h-0 overflow-y-auto px-10 py-6">
                  <div className="max-w-6xl mx-auto h-full grid grid-cols-12 gap-8 items-center">
                    {/* Left Column */}
                    <div className="col-span-6 flex flex-col items-center gap-5">
                      <motion.div
                        key={currentTrack.id}
                        initial={{ opacity: 0.4, scale: 0.96 }}
                        animate={{ opacity: 1, scale: isPlaying ? 1 : 0.96 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className="w-full max-w-[360px] aspect-square rounded-3xl overflow-hidden shadow-2xl shadow-black/60 border border-white/10"
                      >
                        <Artwork
                          src={currentTrack.artwork}
                          alt={currentTrack.title}
                          className="w-full h-full"
                          rounded="rounded-3xl"
                          iconSize={64}
                        />
                      </motion.div>

                      <div className="w-full max-w-md flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              navigateToAlbum({ title: currentTrack.album || currentTrack.title, artist: currentTrack.artist, artwork: currentTrack.artwork });
                              setNowPlayingOpen(false);
                            }}
                            className="text-left w-full block group cursor-pointer"
                          >
                            <MarqueeTitle
                              title={currentTrack.title}
                              trackKey={currentTrack.id}
                              className="font-display text-2xl font-bold text-white group-hover:underline"
                              reduceMotion={preferences.reduceMotion}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigateToArtist({ name: currentTrack.artist, artwork: currentTrack.artwork });
                              setNowPlayingOpen(false);
                            }}
                            className="text-left w-full text-sm text-white/75 hover:text-white hover:underline truncate mt-0.5 cursor-pointer block"
                          >
                            {currentTrack.artist}
                            {currentTrack.album ? ` · ${currentTrack.album}` : ''}
                          </button>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleLikeTrack(currentTrack)}
                            aria-label={liked ? 'Remove from favorites' : 'Favorite song'}
                            className="relative w-10 h-10 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                          >
                            <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlaylistModalTrack(currentTrack)}
                            aria-label="Add to playlist"
                            className="relative w-10 h-10 rounded-full wc-glass-control wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white transition-all"
                          >
                            <AppIcon name="add" className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {currentTrack.capabilities.supportsVisualizer && (
                        <div className="w-full max-w-md">
                          <AudioVisualizer
                            isPlaying={isPlaying}
                            accentRgb={dynamicPalette.rgb}
                            height={40}
                            barCount={36}
                          />
                        </div>
                      )}

                      <div className="w-full max-w-md space-y-1.5">
                        <input
                          type="range"
                          min={0}
                          max={safeDuration}
                          step={0.5}
                          value={clampedTime}
                          onChange={(e) => seekTo(Number(e.target.value))}
                          aria-label="Seek track position"
                          className="w-full wc-slider bg-white/20 rounded-full h-1.5"
                        />
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-white/65">
                          <span>{formatTime(clampedTime)}</span>
                          <span className="inline-flex items-center gap-1.5 text-white/75 font-sans">
                            {(isResolvingPlayback || isBuffering) ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : activeAudioInfo?.isLossless ? (
                              <AppIcon name="lossless" className="w-4 h-3.5" />
                            ) : (
                              <AppIcon name={outputTriggerIcon} className="w-3.5 h-3.5" />
                            )}
                            {isResolvingPlayback
                              ? 'Resolving full track…'
                              : isBuffering
                              ? 'Buffering…'
                              : honestBadge}
                          </span>
                          <span>-{formatTime(remainingSec)}</span>
                        </div>
                      </div>

                      <div className="w-full max-w-md flex items-center justify-between">
                        <button
                          type="button"
                          onClick={toggleShuffle}
                          aria-label="Toggle shuffle"
                          className={`p-2.5 rounded-full transition-all active:scale-90 ${
                            shuffle
                              ? 'bg-white/24 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.42)]'
                              : 'text-white/65 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <AppIcon name="shuffle" className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={prevTrack}
                          aria-label="Previous track"
                          className="p-3 rounded-full text-white hover:bg-white/12 active:scale-95 transition-all"
                        >
                          <AppIcon name="previous" className="w-7 h-7" />
                        </button>
                        <button
                          type="button"
                          onClick={togglePlayPause}
                          aria-label={isPlaying ? 'Pause' : 'Play'}
                          className="w-16 h-16 rounded-full flex items-center justify-center text-white hover:bg-white/14 active:scale-95 transition-all"
                        >
                          {isPlaying ? (
                            <AppIcon name="pause" className="w-10 h-10" />
                          ) : (
                            <AppIcon name="play" className="w-10 h-10 translate-x-0.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={nextTrack}
                          aria-label="Next track"
                          className="p-3 rounded-full text-white hover:bg-white/12 active:scale-95 transition-all"
                        >
                          <AppIcon name="next" className="w-7 h-7" />
                        </button>
                        <button
                          type="button"
                          onClick={cycleRepeat}
                          aria-label="Cycle repeat mode"
                          className={`p-2.5 rounded-full transition-all active:scale-90 ${
                            repeatMode !== 'off'
                              ? 'bg-white/24 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.42)]'
                              : 'text-white/65 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <AppIcon name={repeatMode === 'track' ? 'repeat-one' : 'repeat'} className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="w-full max-w-md flex items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-2.5 flex-1">
                          <button
                            type="button"
                            onClick={toggleMute}
                            aria-label={muted ? 'Unmute' : 'Mute'}
                            className="text-white/75 hover:text-white transition-colors"
                          >
                            <AppIcon name={muted || volume === 0 ? 'mute' : 'volume'} className="w-4 h-4" />
                          </button>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={muted ? 0 : volume}
                            onChange={(e) => setVolume(Number(e.target.value))}
                            aria-label="Volume"
                            className="flex-1 wc-slider bg-white/20 rounded-full h-1"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          {currentTrack.capabilities.supportsPlaybackSpeed && (
                            <label className="inline-flex items-center gap-1.5 rounded-full wc-glass-control px-3 py-1.5 text-xs text-white/90">
                              <Gauge className="w-3.5 h-3.5" />
                              <select
                                value={playbackSpeed}
                                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                                aria-label="Playback speed"
                                className="bg-transparent text-xs font-mono focus:outline-none"
                              >
                                {SPEEDS.map((s) => (
                                  <option key={s} value={s} className="bg-zinc-900 text-white">
                                    {s}x
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}

                          <label className="inline-flex items-center gap-1.5 rounded-full wc-glass-control px-3 py-1.5 text-xs text-white/90">
                            <MoonStar className={`w-3.5 h-3.5 ${(sleepTimerEndsAt || sleepTimerEndOfTrack) ? 'text-amber-300' : ''}`} />
                            <select
                              value={sleepTimerEndOfTrack ? 'eot' : sleepTimerMinutes ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'eot') {
                                  setSleepTimerEndOfTrack(true);
                                } else {
                                  setSleepTimer(val ? Number(val) : null);
                                }
                              }}
                              aria-label="Sleep timer"
                              className="bg-transparent text-xs font-mono focus:outline-none"
                            >
                              {SLEEP_OPTIONS.map((m) => (
                                <option key={String(m)} value={m ?? ''} className="bg-zinc-900 text-white">
                                  {m ? `${m}m` : 'Sleep'}
                                </option>
                              ))}
                              <option value="eot" className="bg-zinc-900 text-white">
                                End of track
                              </option>
                            </select>
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Synced Lyrics / Queue / Equalizer */}
                    <div
                      className={`col-span-6 h-[580px] flex flex-col min-h-0 p-6 ${
                        nowPlayingTab === 'lyrics' || nowPlayingTab === 'artwork'
                          ? 'bg-transparent border-0 shadow-none rounded-none backdrop-blur-none'
                          : 'rounded-[28px] wc-glass-surface'
                      }`}
                    >
                      <div className="flex items-center gap-2 pb-4 shrink-0">
                        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white/[0.08] border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                          <button
                            type="button"
                            onClick={() => setNowPlayingTab('lyrics')}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 whitespace-nowrap ${
                              nowPlayingTab === 'lyrics' || nowPlayingTab === 'artwork'
                                ? 'bg-white/24 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                : 'text-white/70 hover:text-white'
                            }`}
                          >
                            <AppIcon name="lyrics" className="w-3.5 h-3.5" />
                            Synced Lyrics
                          </button>
                          <button
                            type="button"
                            onClick={() => setNowPlayingTab('queue')}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 whitespace-nowrap ${
                              nowPlayingTab === 'queue'
                                ? 'bg-white/24 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                : 'text-white/70 hover:text-white'
                            }`}
                          >
                            <AppIcon name="queue" className="w-3.5 h-3.5" />
                            Queue ({queue.length})
                          </button>
                          {currentTrack.capabilities.supportsEqualizer && (
                            <button
                              type="button"
                              onClick={() => setNowPlayingTab('eq')}
                              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 whitespace-nowrap ${
                                nowPlayingTab === 'eq'
                                  ? 'bg-white/24 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                  : 'text-white/70 hover:text-white'
                              }`}
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              Equalizer
                            </button>
                          )}
                        </div>
                      </div>

                      {(nowPlayingTab === 'lyrics' || nowPlayingTab === 'artwork') && (
                        <div className="flex-1 min-h-0">
                          <SyncedLyricsPanel
                            onToggleFullscreen={() => setLyricsFullscreen(true)}
                            onShareTrack={handleShare}
                          />
                        </div>
                      )}

                      {nowPlayingTab === 'queue' && (
                        <div className="flex-1 min-h-0 flex flex-col">
                          <div className="flex items-center justify-between gap-2 pb-2.5 shrink-0">
                            <span className="text-xs font-semibold text-white/75">
                              {queue.length} track{queue.length === 1 ? '' : 's'}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={toggleAutoplay}
                                aria-pressed={autoplay}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                                  autoplay
                                    ? 'bg-white/20 text-white'
                                    : 'bg-white/8 text-white/60 hover:text-white'
                                }`}
                              >
                                <AppIcon name="autoplay" className="w-3.5 h-3.5" />
                                Autoplay
                              </button>
                              {selectedQueueIndices.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    removeQueueIndices(selectedQueueIndices);
                                    setSelectedQueueIndices([]);
                                  }}
                                  className="px-2.5 py-1 rounded-full bg-rose-500/25 text-rose-200 hover:bg-rose-500/35 text-[11px] font-semibold"
                                >
                                  Remove ({selectedQueueIndices.length})
                                </button>
                              )}
                              {isSelectingQueue && queue.length > 1 && (
                                <button
                                  type="button"
                                  onClick={clearQueue}
                                  className="px-2.5 py-1 rounded-full bg-white/10 text-white/75 hover:text-white text-[11px] font-medium"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsSelectingQueue((p) => !p);
                                  setSelectedQueueIndices([]);
                                }}
                                className="px-2 py-1 text-xs font-semibold text-white/85 hover:text-white"
                              >
                                {isSelectingQueue ? 'Done' : 'Select'}
                              </button>
                            </div>
                          </div>

                          <div className="flex-1 min-h-0 overflow-y-auto wc-queue-scroll-fade space-y-1.5 pr-1 pb-4">
                            {queue.map((item, idx) => {
                              const isCur = idx === currentIndex;
                              const isSelected = selectedQueueIndices.includes(idx);
                              return (
                                <div
                                  key={`${item.id}_${idx}`}
                                  className={`flex items-center gap-3 p-2 rounded-xl transition-colors ${
                                    isCur ? 'bg-white/15' : isSelected ? 'bg-white/12' : 'hover:bg-white/10'
                                  }`}
                                >
                                  {isSelectingQueue && !isCur && (
                                    <button
                                      type="button"
                                      onClick={() => toggleSelectQueueIndex(idx)}
                                      aria-label={isSelected ? 'Deselect track' : 'Select track'}
                                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                        isSelected
                                          ? 'bg-white border-white text-zinc-950'
                                          : 'border-white/40 text-transparent'
                                      }`}
                                    >
                                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isSelectingQueue && !isCur) toggleSelectQueueIndex(idx);
                                      else playQueueIndex(idx);
                                    }}
                                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                                  >
                                    <Artwork
                                      src={item.artwork}
                                      alt={item.title}
                                      className="w-10 h-10 shrink-0"
                                      rounded="rounded-lg"
                                      iconSize={16}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <p className={`text-sm font-medium truncate ${isCur ? 'text-amber-300' : 'text-white'}`}>
                                        {item.title}
                                      </p>
                                      <p className="text-xs text-white/60 truncate">{item.artist}</p>
                                    </div>
                                  </button>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {idx > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => reorderQueue(idx, idx - 1)}
                                        aria-label="Move up in queue"
                                        className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {idx < queue.length - 1 && (
                                      <button
                                        type="button"
                                        onClick={() => reorderQueue(idx, idx + 1)}
                                        aria-label="Move down in queue"
                                        className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => removeFromQueue(idx)}
                                      aria-label="Remove from queue"
                                      className="p-1.5 rounded-lg text-white/60 hover:text-rose-300 hover:bg-white/10"
                                    >
                                      <AppIcon name="remove" className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {nowPlayingTab === 'eq' && currentTrack.capabilities.supportsEqualizer && (
                        <div className="flex-1 overflow-y-auto space-y-5">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-white">5-Band Studio Equalizer</p>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={preferences.eqEnabled}
                              aria-label="Enable 5-Band Studio Equalizer"
                              data-checked={preferences.eqEnabled ? 'true' : 'false'}
                              onClick={() => updatePreferences({ eqEnabled: !preferences.eqEnabled })}
                              className="wc-glass-switch"
                            >
                              <span
                                className={`wc-glass-switch-thumb ${
                                  preferences.eqEnabled ? 'translate-x-[23px]' : 'translate-x-[3px]'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {Object.keys(EQ_PRESETS).map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => applyEqPreset(preset)}
                                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 ${
                                  preferences.eqPreset === preset
                                    ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                                    : 'bg-white/10 text-white/75 hover:text-white hover:bg-white/16'
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>

                          <div className="space-y-3">
                            {EQ_LABELS.map((label, idx) => (
                              <div key={label} className="grid grid-cols-12 items-center gap-3">
                                <span className="col-span-3 text-xs font-mono text-white/70">{label}</span>
                                <input
                                  type="range"
                                  min={-12}
                                  max={12}
                                  step={1}
                                  value={preferences.eqBands[idx] || 0}
                                  onChange={(e) => {
                                    const next = [...preferences.eqBands];
                                    next[idx] = Number(e.target.value);
                                    updatePreferences({ eqEnabled: true, eqPreset: 'Custom', eqBands: next });
                                  }}
                                  className="col-span-7 wc-slider bg-white/20 rounded-full h-1"
                                />
                                <span className="col-span-2 text-right text-xs font-mono tabular-nums text-white/80">
                                  {preferences.eqBands[idx] > 0 ? `+${preferences.eqBands[idx]}` : preferences.eqBands[idx]}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="pt-3 border-t border-white/10 space-y-2">
                            <div className="flex justify-between text-xs">
                              <span className="text-white/80">Bass Boost (95 Hz)</span>
                              <span className="font-mono tabular-nums text-amber-300">+{preferences.bassBoost} dB</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={12}
                              step={1}
                              value={preferences.bassBoost}
                              onChange={(e) => updatePreferences({ eqEnabled: true, bassBoost: Number(e.target.value) })}
                              className="w-full wc-slider bg-white/20 rounded-full h-1"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* ========================================================================== */}
              {/* ACTION SHEETS (More Options / BitCard Audio Output / Fallback Queue)       */}
              {/* ========================================================================== */}
              {mobileSheet === 'more' && (
                <SongOptionsSheet isOpen={true} onClose={() => setMobileSheet('none')} />
              )}

              <AudioOutputSheet
                isOpen={mobileSheet === 'audio'}
                onClose={() => setMobileSheet('none')}
                atmosphere={atmosphere}
                currentTrack={currentTrack}
                activeAudioInfo={activeAudioInfo}
                volume={volume}
                muted={muted}
                setVolume={setVolume}
                toggleMute={toggleMute}
                playbackSpeed={playbackSpeed}
                setPlaybackSpeed={setPlaybackSpeed}
                sleepTimerMinutes={sleepTimerMinutes}
                setSleepTimer={setSleepTimer}
                preferences={preferences}
                updatePreferences={updatePreferences}
                applyEqPreset={applyEqPreset}
                routes={audioOutput.routes}
                activeRouteType={audioOutput.activeRouteType}
                deviceName={audioOutput.deviceName}
                localDeviceLabel={audioOutput.localDeviceLabel}
                canSelectOutput={audioOutput.canSelectOutput}
                isCastActive={audioOutput.isCastActive}
                castDeviceName={audioOutput.castDeviceName}
                engineSampleRateHz={audioOutput.engineSampleRateHz}
                selectOutput={audioOutput.selectOutput}
                selectRoute={audioOutput.selectRoute}
                promptCast={audioOutput.promptCast}
              />

              {mobileSheet === 'queue' && (
                <div
                  className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end"
                  onClick={() => setMobileSheet('none')}
                >
                  <div
                    className="dark relative w-full max-h-[75vh] rounded-t-[28px] wc-glass-sheet wc-liquid-rim p-5 overflow-y-auto space-y-4"
                    style={{ backgroundImage: atmosphere.sheetGradient }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-white">
                        Playing Next ({queue.length})
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={toggleShuffle}
                          aria-label="Toggle shuffle"
                          className={`p-2 rounded-full transition-colors ${
                            shuffle ? 'bg-white text-black' : 'bg-white/10 text-white/80'
                          }`}
                        >
                          <AppIcon name="shuffle" className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={cycleRepeat}
                          aria-label="Cycle repeat mode"
                          className={`p-2 rounded-full transition-colors ${
                            repeatMode !== 'off' ? 'bg-white text-black' : 'bg-white/10 text-white/80'
                          }`}
                        >
                          <AppIcon name={repeatMode === 'track' ? 'repeat-one' : 'repeat'} className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={toggleAutoplay}
                          aria-label={autoplay ? 'Disable autoplay' : 'Enable autoplay'}
                          className={`p-2 rounded-full transition-colors ${
                            autoplay ? 'bg-white text-black' : 'bg-white/10 text-white/80'
                          }`}
                        >
                          <AppIcon name="autoplay" className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMobileSheet('none')}
                          aria-label="Close sheet"
                          className="p-2 rounded-full bg-white/10 text-white"
                        >
                          <AppIcon name="close" className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {queue.map((item, idx) => (
                        <button
                          key={`${item.id}_${idx}`}
                          type="button"
                          onClick={() => {
                            playTrack(item);
                            setMobileSheet('none');
                          }}
                          className={`w-full flex items-center gap-3 p-2 rounded-xl text-left ${
                            idx === currentIndex ? 'bg-white/15' : 'hover:bg-white/10'
                          }`}
                        >
                          <Artwork src={item.artwork} alt={item.title} className="w-10 h-10 shrink-0" rounded="rounded-lg" iconSize={16} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-white truncate">{item.title}</p>
                            <p className="text-xs text-white/60 truncate">{item.artist}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return overlayContent;
  return createPortal(overlayContent, document.body);
};
