import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FastForward,
  Gauge,
  Headphones,
  ListMusic,
  Loader2,
  Maximize,
  MessageSquareQuote,
  Mic2,
  MoonStar,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Rewind,
  Share2,
  Shuffle,
  Sliders,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { EQ_LABELS, EQ_PRESETS } from '../lib/audioEngine';
import { Artwork } from './Artwork';
import { AudioVisualizer } from './AudioVisualizer';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';
import { formatTime } from './TrackRow';
import { MarqueeTitle } from './MarqueeTitle';
import { SongOptionsSheet } from './SongOptionsSheet';
import { computeAtmosphericPalette } from '../lib/blending';
import { AtmosphericBackdrop } from './AtmosphericBackdrop';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS = [null, 15, 30, 45, 60];

export const NowPlayingOverlay: React.FC = () => {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingTab,
    currentTrack,
    currentIndex,
    queue,
    isPlaying,
    isBuffering,
    isResolvingPlayback,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    playbackSpeed,
    sleepTimerMinutes,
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
    setPlaybackSpeed,
    setSleepTimer,
    playTrack,
    removeFromQueue,
    reorderQueue,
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

  const [lyricsFullscreen, setLyricsFullscreen] = useState(false);
  const [lyricsDisplayMode, setLyricsDisplayMode] = useState<'normal' | 'immersive'>('normal');
  const [mobileSheet, setMobileSheet] = useState<'none' | 'queue' | 'audio' | 'more'>('none');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);

  const isSplitLyricsActive = nowPlayingTab === 'lyrics';
  const isLyricsViewActive = nowPlayingOpen && (isSplitLyricsActive || lyricsFullscreen);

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

  return (
    <AnimatePresence>
      {nowPlayingOpen && (
        <motion.div
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 36 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          className="fixed inset-0 h-[100dvh] z-50 flex flex-col overflow-hidden text-white"
          style={{
            backgroundColor: atmosphere.deep,
          }}
        >
          {/* Unified Atmospheric Artwork Backdrop (Now Playing & Lyrics Mode) */}
          <AtmosphericBackdrop
            artwork={currentTrack.artwork || '/pwa-512x512.png'}
            atmosphere={atmosphere}
            variant={isSplitLyricsActive || lyricsFullscreen ? 'lyrics' : 'now-playing'}
            reduceMotion={preferences.reduceMotion}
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
                    onClick={() => toggleLikeTrack(currentTrack)}
                    aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                    className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                  >
                    <Star className={`w-4 h-4 ${liked ? 'fill-white text-white' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSheet('more')}
                    aria-label="More track options"
                    className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                  >
                    <MoreHorizontal className="w-4 h-4" />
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
                      <span className="font-sans text-[11px] font-medium text-white/80 tracking-wide">
                        {shortQualityLabel}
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
                        <Rewind className="w-9 h-9 fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={togglePlayPause}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        className="w-18 h-18 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        {isPlaying ? (
                          <Pause className="w-12 h-12 fill-current" />
                        ) : (
                          <Play className="w-12 h-12 fill-current translate-x-0.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={nextTrack}
                        aria-label="Next track"
                        className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <FastForward className="w-9 h-9 fill-current" />
                      </button>
                    </div>

                    <div className="mt-4 flex items-center gap-3 px-1">
                      <VolumeX className="w-4 h-4 text-white/50 shrink-0" />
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
                      <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
                    </div>

                    <div className="mt-4 flex items-center justify-around px-2">
                      <button
                        type="button"
                        onClick={() => setLyricsFullscreen(false)}
                        aria-label="Exit full-screen lyrics"
                        className="p-2.5 rounded-full bg-white/20 text-white transition-colors"
                      >
                        <MessageSquareQuote className="w-6 h-6" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileSheet('audio')}
                        aria-label="Audio output"
                        className="p-2.5 text-white/80 hover:text-white transition-colors"
                      >
                        <Headphones className="w-6 h-6" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileSheet('queue')}
                        aria-label="Open playback queue"
                        className="p-2.5 text-white/80 hover:text-white transition-colors"
                      >
                        <ListMusic className="w-6 h-6" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* ========================================================================== */}
              {/* MOBILE PORTRAIT NOW PLAYING (matches Screenshots 1 & 2 faithfully)         */}
              {/* ========================================================================== */}
              <div className="lg:hidden relative flex-1 min-h-0 flex flex-col">
                {/* Seamless Dissolving Full-Bleed Artwork Backdrop (0% horizontal edge) */}
                {!isSplitLyricsActive && (
                  <>
                    <div className="absolute inset-x-0 top-0 h-[66%] pointer-events-none overflow-hidden">
                      <div className="w-full h-full wc-hero-dissolve">
                        <img
                          src={currentTrack.artwork || '/pwa-512x512.png'}
                          alt={currentTrack.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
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

                {/* Upper Region: Artwork Mode vs Split Lyrics Mode */}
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
                            className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <Star className={`w-4 h-4 ${liked ? 'fill-white text-white' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setMobileSheet('more')}
                            aria-label="More track options"
                            style={atmosphere.glassControlStyle}
                            className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <MoreHorizontal className="w-4 h-4" />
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
                            className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <Star className={`w-4 h-4 ${liked ? 'fill-white text-white' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setMobileSheet('more')}
                            aria-label="More track options"
                            className="w-9 h-9 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <MoreHorizontal className="w-4 h-4" />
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
                          <span className="font-sans text-[11px] font-medium text-white/80 tracking-wide">
                            {shortQualityLabel}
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
                            <Rewind className="w-9 h-9 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={togglePlayPause}
                            aria-label={isPlaying ? 'Pause' : 'Play'}
                            className="w-18 h-18 flex items-center justify-center text-white active:scale-95 transition-transform"
                          >
                            {isPlaying ? (
                              <Pause className="w-12 h-12 fill-current" />
                            ) : (
                              <Play className="w-12 h-12 fill-current translate-x-0.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={nextTrack}
                            aria-label="Next track"
                            className="w-14 h-14 flex items-center justify-center text-white active:scale-95 transition-transform"
                          >
                            <FastForward className="w-9 h-9 fill-current" />
                          </button>
                        </div>

                        {/* Apple Music Volume Slider Bar */}
                        <div className="mt-4 flex items-center gap-3 px-1">
                          <VolumeX className="w-4 h-4 text-white/50 shrink-0" />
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
                          <Volume2 className="w-4 h-4 text-white/80 shrink-0" />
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
                            <MessageSquareQuote className="w-6 h-6" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setMobileSheet('audio')}
                            aria-label="Audio output"
                            className="p-2.5 text-white/80 hover:text-white transition-colors"
                          >
                            <Headphones className="w-6 h-6" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setMobileSheet('queue')}
                            aria-label="Open playback queue"
                            className="p-2.5 text-white/80 hover:text-white transition-colors"
                          >
                            <ListMusic className="w-6 h-6" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ========================================================================== */}
              {/* DESKTOP WIDE-SCREEN SPLIT PLAYER (lg+)                                     */}
              {/* ========================================================================== */}
              <div className="hidden lg:flex relative z-10 flex-col flex-1 min-h-0">
                <header className="flex items-center justify-between gap-4 px-8 py-4 shrink-0 bg-gradient-to-b from-black/28 via-black/10 to-transparent">
                  <button
                    type="button"
                    onClick={() => setNowPlayingOpen(false)}
                    aria-label="Minimize Now Playing"
                    className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-white/80 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
                  >
                    <ChevronDown className="w-4 h-4" />
                    Minimize
                  </button>

                  <p className="text-xs font-mono text-white/65">{currentTrack.capabilities.qualityLabel}</p>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label="Share track"
                      className="p-2 rounded-xl text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={toggleBrowserFullscreen}
                      aria-label="Toggle fullscreen listening mode"
                      className="p-2 rounded-xl text-white/75 hover:text-white hover:bg-white/10 transition-colors"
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
                            className="w-10 h-10 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <Star className={`w-4 h-4 ${liked ? 'fill-amber-400 text-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlaylistModalTrack(currentTrack)}
                            aria-label="Add to playlist"
                            className="w-10 h-10 rounded-full wc-glass-control flex items-center justify-center text-white transition-all"
                          >
                            <Plus className="w-4 h-4" />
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
                            ) : (
                              <Headphones className="w-3 h-3" />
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
                          className={`p-2.5 rounded-xl transition-colors ${
                            shuffle ? 'text-amber-400 bg-white/10' : 'text-white/60 hover:text-white'
                          }`}
                        >
                          <Shuffle className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={prevTrack}
                          aria-label="Previous track"
                          className="p-3 rounded-xl text-white hover:bg-white/10 transition-colors"
                        >
                          <Rewind className="w-7 h-7 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={togglePlayPause}
                          aria-label={isPlaying ? 'Pause' : 'Play'}
                          className="w-16 h-16 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
                        >
                          {isPlaying ? (
                            <Pause className="w-10 h-10 fill-current" />
                          ) : (
                            <Play className="w-10 h-10 fill-current translate-x-0.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={nextTrack}
                          aria-label="Next track"
                          className="p-3 rounded-xl text-white hover:bg-white/10 transition-colors"
                        >
                          <FastForward className="w-7 h-7 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={cycleRepeat}
                          aria-label="Cycle repeat mode"
                          className={`p-2.5 rounded-xl transition-colors ${
                            repeatMode !== 'off' ? 'text-amber-400 bg-white/10' : 'text-white/60 hover:text-white'
                          }`}
                        >
                          {repeatMode === 'track' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
                        </button>
                      </div>

                      <div className="w-full max-w-md flex items-center justify-between gap-4 pt-1">
                        <div className="flex items-center gap-2.5 flex-1">
                          <button
                            type="button"
                            onClick={toggleMute}
                            aria-label={muted ? 'Unmute' : 'Mute'}
                            className="text-white/75 hover:text-white"
                          >
                            {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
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
                            <label className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white/85">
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

                          <label className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white/85">
                            <MoonStar className="w-3.5 h-3.5" />
                            <select
                              value={sleepTimerMinutes ?? ''}
                              onChange={(e) => setSleepTimer(e.target.value ? Number(e.target.value) : null)}
                              aria-label="Sleep timer"
                              className="bg-transparent text-xs font-mono focus:outline-none"
                            >
                              {SLEEP_OPTIONS.map((m) => (
                                <option key={String(m)} value={m ?? ''} className="bg-zinc-900 text-white">
                                  {m ? `${m}m` : 'Sleep'}
                                </option>
                              ))}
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
                          : 'rounded-3xl wc-glass-surface'
                      }`}
                    >
                      <div className="flex items-center gap-2 pb-4 shrink-0">
                        <button
                          type="button"
                          onClick={() => setNowPlayingTab('lyrics')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                            nowPlayingTab === 'lyrics' || nowPlayingTab === 'artwork'
                              ? 'bg-white text-zinc-950'
                              : 'bg-white/10 text-white/75 hover:text-white'
                          }`}
                        >
                          <Mic2 className="w-3.5 h-3.5" />
                          Synced Lyrics
                        </button>
                        <button
                          type="button"
                          onClick={() => setNowPlayingTab('queue')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                            nowPlayingTab === 'queue'
                              ? 'bg-white text-zinc-950'
                              : 'bg-white/10 text-white/75 hover:text-white'
                          }`}
                        >
                          <ListMusic className="w-3.5 h-3.5" />
                          Queue ({queue.length})
                        </button>
                        {currentTrack.capabilities.supportsEqualizer && (
                          <button
                            type="button"
                            onClick={() => setNowPlayingTab('eq')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                              nowPlayingTab === 'eq'
                                ? 'bg-white text-zinc-950'
                                : 'bg-white/10 text-white/75 hover:text-white'
                            }`}
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            Equalizer
                          </button>
                        )}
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
                        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
                          {queue.map((item, idx) => {
                            const isCur = idx === currentIndex;
                            return (
                              <div
                                key={`${item.id}_${idx}`}
                                className={`flex items-center gap-3 p-2 rounded-xl transition-colors ${
                                  isCur ? 'bg-white/15' : 'hover:bg-white/10'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => playTrack(item)}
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
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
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
                              onClick={() => updatePreferences({ eqEnabled: !preferences.eqEnabled })}
                              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                                preferences.eqEnabled ? 'bg-amber-500' : 'bg-white/20'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                  preferences.eqEnabled ? 'translate-x-6' : 'translate-x-1'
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
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                                  preferences.eqPreset === preset
                                    ? 'bg-white text-zinc-950'
                                    : 'bg-white/10 text-white/75 hover:text-white'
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
              {/* MOBILE ACTION SHEETS (Queue / Audio & EQ / Track Actions)                  */}
              {/* ========================================================================== */}
              {mobileSheet === 'more' && (
                <SongOptionsSheet isOpen={true} onClose={() => setMobileSheet('none')} />
              )}

              {mobileSheet !== 'none' && mobileSheet !== 'more' && (
                <div
                  className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end"
                  onClick={() => setMobileSheet('none')}
                >
                  <div
                    className="w-full max-h-[75vh] rounded-t-[28px] border-t border-white/14 wc-glass-sheet p-5 overflow-y-auto space-y-4"
                    style={{ backgroundImage: atmosphere.sheetGradient }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-white">
                        {mobileSheet === 'queue'
                          ? `Playback Queue (${queue.length})`
                          : mobileSheet === 'audio'
                          ? 'Audio Engine & Equalizer'
                          : 'Track Options'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setMobileSheet('none')}
                        aria-label="Close sheet"
                        className="p-2 rounded-full bg-white/10 text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {mobileSheet === 'queue' && (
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
                    )}

                    {mobileSheet === 'audio' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs text-white/75">Volume</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={muted ? 0 : volume}
                            onChange={(e) => setVolume(Number(e.target.value))}
                            className="flex-1 wc-slider bg-white/20 rounded-full h-1"
                          />
                        </div>
                        <div className="flex items-center gap-3">
                          {currentTrack.capabilities.supportsPlaybackSpeed && (
                            <label className="flex-1 flex items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-xs">
                              <span>Speed</span>
                              <select
                                value={playbackSpeed}
                                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                                className="bg-transparent font-mono focus:outline-none"
                              >
                                {SPEEDS.map((s) => (
                                  <option key={s} value={s} className="bg-zinc-900">
                                    {s}x
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          <label className="flex-1 flex items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-xs">
                            <span>Sleep Timer</span>
                            <select
                              value={sleepTimerMinutes ?? ''}
                              onChange={(e) => setSleepTimer(e.target.value ? Number(e.target.value) : null)}
                              className="bg-transparent font-mono focus:outline-none"
                            >
                              {SLEEP_OPTIONS.map((m) => (
                                <option key={String(m)} value={m ?? ''} className="bg-zinc-900">
                                  {m ? `${m}m` : 'Off'}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {currentTrack.capabilities.supportsEqualizer ? (
                          <div className="space-y-3 pt-2 border-t border-white/10">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold">5-Band Equalizer</span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={preferences.eqEnabled}
                                aria-label="Toggle 5-Band Equalizer"
                                onClick={() => updatePreferences({ eqEnabled: !preferences.eqEnabled })}
                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                                  preferences.eqEnabled ? 'bg-amber-500' : 'bg-white/20'
                                }`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                    preferences.eqEnabled ? 'translate-x-6' : 'translate-x-1'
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
                                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                                    preferences.eqPreset === preset
                                      ? 'bg-white text-zinc-950'
                                      : 'bg-white/10 text-white/75'
                                  }`}
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-white/60 pt-2 border-t border-white/10 leading-relaxed">
                            The 5-band Web Audio equalizer and spectrum visualizer apply to Audius, Jamendo, and imported local audio files. YouTube tracks stream through the official YouTube player.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
