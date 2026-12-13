import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Gauge,
  Maximize,
  MoonStar,
  Sliders,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from './AppIcon';
import { EQ_LABELS, EQ_PRESETS } from '../lib/audioEngine';
import { formatBandGainDb, migrateLegacyEqBands } from '../lib/audioPresets';
import { Artwork } from './Artwork';
import { AudioVisualizer } from './AudioVisualizer';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';
import { formatTime } from './TrackRow';
import { AutoMarqueeText } from './AutoMarqueeText';
import { MarqueeTitle } from './MarqueeTitle';
import { SongOptionsSheet } from './SongOptionsSheet';
import { AudioOutputSheet, mapRouteTypeToTriggerIcon } from './AudioOutputSheet';
import { computeAtmosphericPalette } from '../lib/blending';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import { useAudioOutputDevice } from '../hooks/useAudioOutputDevice';
// Unified artwork candidate chain (w1440 for googleusercontent/ggpht, maxres->sd->hq for YouTube)
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';
import {
  extractNowPlayingTheme,
  getCachedNowPlayingTheme,
  NEUTRAL_DARK_GLASS_THEME,
  type NowPlayingTheme,
} from '../lib/nowPlayingTheme';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS = [null, 5, 10, 15, 30, 45, 60, 90];

interface NowPlayingArtLayer {
  id: string;
  primary: string;
  fallback: string;
  candidates: string[];
  isWide?: boolean;
}

// Wrap shared getBestArtworkCandidates with local fallback icon for Now Playing layers
function getNowPlayingArtCandidates(
  track: Parameters<typeof getBestArtworkCandidates>[0]
): { primary: string; fallback: string; candidates: string[]; isWide: boolean } {
  const best = getBestArtworkCandidates(track);
  const candidates = best.includes('/pwa-512x512.png') ? best : [...best, '/pwa-512x512.png'];
  const primary = candidates[0] || '/pwa-512x512.png';
  return {
    primary,
    fallback: candidates[1] || '/pwa-512x512.png',
    candidates,
    isWide: /i\.ytimg\.com\/vi(?:_webp)?\//i.test(primary),
  };
}

// Step sequentially through artwork resolution candidates on load error
function handleNowPlayingArtError(
  e: React.SyntheticEvent<HTMLImageElement>,
  candidates: string[]
) {
  const el = e.currentTarget;
  const currentIdx = Number(el.dataset.fbIdx || '0');
  const nextIdx = currentIdx + 1;
  if (nextIdx < candidates.length) {
    el.dataset.fbIdx = String(nextIdx);
    el.src = candidates[nextIdx];
  }
}

// Reject YouTube 120px placeholder thumbnails (maxresdefault/sddefault) and report final natural dimensions
function handleNowPlayingArtLoad(
  e: React.SyntheticEvent<HTMLImageElement>,
  candidates: string[],
  onValidLoad?: (finalUrl: string, naturalWidth: number, naturalHeight: number) => void
) {
  const el = e.currentTarget;
  const loadedUrl = el.currentSrc || el.src;
  const currentIdx = Number(el.dataset.fbIdx || '0');
  const isYtPlaceholder =
    /i\.ytimg\.com/i.test(loadedUrl) && el.naturalWidth <= 120;

  if (isYtPlaceholder && currentIdx + 1 < candidates.length) {
    const nextIdx = currentIdx + 1;
    el.dataset.fbIdx = String(nextIdx);
    el.src = candidates[nextIdx];
    return;
  }

  onValidLoad?.(loadedUrl, el.naturalWidth, el.naturalHeight);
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
    activeSection,
    playlists,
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
  const artTransitionEnabled = preferences.artTransitionEnabled !== false && !reduceMotion;
  // Derive best artwork URL and source classification (search / playlist / file) from unified helpers
  const currentArtwork = getBestArtworkUrl(currentTrack);
  const currentArtworkCandidates = useMemo(
    () => getBestArtworkCandidates(currentTrack),
    [currentTrack]
  );
  const currentTrackSource = useMemo<'file' | 'playlist' | 'search'>(() => {
    if (!currentTrack) return 'search';
    if (currentTrack.provider === 'local' || currentTrack.id.startsWith('local_')) {
      return 'file';
    }
    if (
      activeSection === 'playlists' ||
      playlists.some((pl) => pl.tracks?.some((t) => t.id === currentTrack.id))
    ) {
      return 'playlist';
    }
    return 'search';
  }, [currentTrack, activeSection, playlists]);

  // Build ordered cover candidates for the active track
  const currentArtLayer = useMemo<NowPlayingArtLayer>(() => {
    const resolved = getNowPlayingArtCandidates(currentTrack);
    return {
      id: currentTrack?.id ?? '',
      primary: resolved.primary,
      fallback: resolved.fallback,
      candidates: resolved.candidates,
      isWide: resolved.isWide,
    };
  }, [currentTrack]);

  // Track resolved URL, wide/square natural aspect ratio, natural width, and one-time song-change log
  const [resolvedCoverMeta, setResolvedCoverMeta] = useState<{
    trackId: string;
    url: string;
    isWide: boolean;
    width: number;
  } | null>(null);
  const loggedArtworkTrackRef = useRef<string | null>(null);

  const recordResolvedArtwork = useCallback(
    (
      trackId: string,
      trackTitle: string,
      originalArtwork: string | undefined,
      source: 'file' | 'playlist' | 'search',
      finalUrl: string,
      width: number,
      height: number
    ) => {
      const isWide = width > 0 && height > 0 && width > height * 1.05;
      setResolvedCoverMeta({ trackId, url: finalUrl, isWide, width });
      if (loggedArtworkTrackRef.current !== trackId) {
        loggedArtworkTrackRef.current = trackId;
        console.log('[NowPlayingArtwork]', {
          title: trackTitle,
          source,
          originalThumbnailUrl: originalArtwork || '(none)',
          finalUrl,
          dimensions: `${width}x${height}`,
        });
      }
    },
    []
  );

  // Two-layer transition state: holds the outgoing song's art for 700ms while the new art animates on top
  const [artTransition, setArtTransition] = useState<{
    trackId: string;
    current: NowPlayingArtLayer;
    previous: (NowPlayingArtLayer & { seq: number }) | null;
    seq: number;
  }>(() => ({
    trackId: currentArtLayer.id,
    current: currentArtLayer,
    previous: null,
    seq: 0,
  }));

  if (currentTrack && artTransition.trackId !== currentTrack.id) {
    const nextSeq = artTransition.seq + 1;
    const prevWasWide =
      resolvedCoverMeta?.trackId === artTransition.trackId
        ? resolvedCoverMeta.isWide
        : artTransition.current.isWide;
    setArtTransition({
      trackId: currentTrack.id,
      current: currentArtLayer,
      previous: artTransition.trackId
        ? { ...artTransition.current, isWide: prevWasWide, seq: nextSeq }
        : null,
      seq: nextSeq,
    });
  } else if (
    currentTrack &&
    artTransition.trackId === currentTrack.id &&
    (artTransition.current.primary !== currentArtLayer.primary ||
      artTransition.current.fallback !== currentArtLayer.fallback)
  ) {
    setArtTransition((prev) => ({
      ...prev,
      current: currentArtLayer,
    }));
  }

  // Preload highest-quality image in background and swap in on load with 300ms crossfade
  const [displayCoverUrl, setDisplayCoverUrl] = useState<string>(() => currentArtLayer.fallback || currentArtLayer.primary);
  const [isHighResLoaded, setIsHighResLoaded] = useState(false);

  useEffect(() => {
    if (!currentTrack?.id || typeof Image === 'undefined') return;
    const candidates = currentArtLayer.candidates;
    if (candidates.length === 0) return;

    setDisplayCoverUrl(currentArtLayer.fallback || candidates[candidates.length - 1] || candidates[0]);
    setIsHighResLoaded(false);

    let cancelled = false;
    let idx = 0;
    const highResImg = new Image();
    highResImg.decoding = 'async';
    highResImg.referrerPolicy = 'no-referrer';

    const tryNextHighRes = () => {
      if (cancelled || idx >= candidates.length) return;
      highResImg.src = candidates[idx];
    };

    highResImg.onload = () => {
      if (cancelled) return;
      const loaded = highResImg.currentSrc || highResImg.src;
      if (/i\.ytimg\.com/i.test(loaded) && highResImg.naturalWidth <= 120 && idx + 1 < candidates.length) {
        idx += 1;
        tryNextHighRes();
        return;
      }
      setDisplayCoverUrl(loaded);
      setIsHighResLoaded(true);
      recordResolvedArtwork(
        currentTrack.id,
        currentTrack.title,
        currentTrack.artwork,
        currentTrackSource,
        loaded,
        highResImg.naturalWidth,
        highResImg.naturalHeight
      );
    };

    highResImg.onerror = () => {
      if (cancelled) return;
      if (idx + 1 < candidates.length) {
        idx += 1;
        tryNextHighRes();
      }
    };

    tryNextHighRes();
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentArtLayer, currentTrackSource, recordResolvedArtwork]);

  // Removes the previous image layer once its 700ms fade-out completes
  const activeTransitionSeq = artTransition.previous?.seq ?? 0;
  useEffect(() => {
    if (!activeTransitionSeq) return;
    const delay = artTransitionEnabled ? 720 : 0;
    const timer = window.setTimeout(() => {
      setArtTransition((prev) =>
        prev.previous && prev.previous.seq === activeTransitionSeq
          ? { ...prev, previous: null }
          : prev
      );
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeTransitionSeq, artTransitionEnabled]);

  // Per-song dominant & accent theme colours (--theme-1, --theme-2) extracted via 32x32 canvas
  const themeSampleUrl = currentArtwork || currentArtLayer.fallback;
  const [songTheme, setSongTheme] = useState<NowPlayingTheme>(() => {
    if (currentTrack?.id && themeSampleUrl) {
      return getCachedNowPlayingTheme(currentTrack.id, themeSampleUrl) || NEUTRAL_DARK_GLASS_THEME;
    }
    return NEUTRAL_DARK_GLASS_THEME;
  });

  useEffect(() => {
    if (!currentTrack?.id) return;
    const trackId = currentTrack.id;
    const trackTitle = currentTrack.title;
    const targetUrl = themeSampleUrl;

    // Use cached per-track palette immediately when available
    const cached = targetUrl ? getCachedNowPlayingTheme(trackId, targetUrl) : null;
    if (cached) {
      setSongTheme(cached);
      console.log('[NowPlayingTheme]', {
        trackId,
        title: trackTitle,
        theme1: cached.theme1,
        theme2: cached.theme2,
        source: cached.source,
      });
      return;
    }

    let cancelled = false;
    extractNowPlayingTheme(trackId, targetUrl).then((extracted) => {
      if (cancelled) return;
      setSongTheme(extracted);
      console.log('[NowPlayingTheme]', {
        trackId,
        title: trackTitle,
        theme1: extracted.theme1,
        theme2: extracted.theme2,
        source: extracted.source,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.title, themeSampleUrl]);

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
      const effectiveTime = Math.max(0, currentTime + (preferences.lyricsOffsetMs || 0) / 1000);
      let curText = lyrics.lines[0].text;
      for (const line of lyrics.lines) {
        if (effectiveTime + 0.15 >= line.time) curText = line.text;
        else break;
      }
      return curText;
    }
    if (lyrics.status === 'plain') return 'Lyrics available · Tap to view';
    return 'Lyrics not available';
  }, [lyrics, currentTime, preferences.lyricsOffsetMs]);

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

  // Preload the next song's highest-resolution artwork via shared getNowPlayingArtCandidates helper
  const nextQueuedTrack = upcomingEntries[0]?.track ?? null;
  useEffect(() => {
    if (!nextQueuedTrack?.id || typeof Image === 'undefined') return;
    const { candidates } = getNowPlayingArtCandidates(nextQueuedTrack);
    if (candidates.length === 0) return;

    let cancelled = false;
    let idx = 0;
    const preloadImg = new Image();
    preloadImg.decoding = 'async';
    preloadImg.referrerPolicy = 'no-referrer';

    const tryNext = () => {
      if (cancelled || idx >= candidates.length) return;
      preloadImg.src = candidates[idx];
    };

    preloadImg.onload = () => {
      if (cancelled) return;
      const loaded = preloadImg.currentSrc || preloadImg.src;
      if (/i\.ytimg\.com/i.test(loaded) && preloadImg.naturalWidth <= 120 && idx + 1 < candidates.length) {
        idx += 1;
        tryNext();
      }
    };
    preloadImg.onerror = () => {
      if (cancelled) return;
      if (idx + 1 < candidates.length) {
        idx += 1;
        tryNext();
      }
    };

    tryNext();
    return () => {
      cancelled = true;
    };
  }, [nextQueuedTrack]);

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

  // CSS variables applied to the player root so all glass surfaces, progress fill, glows & washes glide over 700ms
  const themeVars = {
    '--theme-1': songTheme.theme1,
    '--theme-2': songTheme.theme2,
    '--theme-1-r': songTheme.theme1Rgb[0],
    '--theme-1-g': songTheme.theme1Rgb[1],
    '--theme-1-b': songTheme.theme1Rgb[2],
    '--theme-2-r': songTheme.theme2Rgb[0],
    '--theme-2-g': songTheme.theme2Rgb[1],
    '--theme-2-b': songTheme.theme2Rgb[2],
  } as React.CSSProperties;

  const progressTrackStyle: React.CSSProperties = {
    background: `linear-gradient(to right, var(--theme-2) ${progressPct}%, rgba(255, 255, 255, 0.24) ${progressPct}%)`,
    boxShadow: '0 0 12px rgba(var(--theme-2-r), var(--theme-2-g), var(--theme-2-b), 0.35)',
  };

  const volumeTrackStyle: React.CSSProperties = {
    background: `linear-gradient(to right, var(--theme-2) ${volumePct}%, rgba(255, 255, 255, 0.24) ${volumePct}%)`,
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
          style={themeVars}
          className="fixed inset-0 w-full h-full z-[49] flex flex-col overflow-hidden text-white wc-np-themed"
        >
          {/* Background blurred copy + sharp un-cropped top artwork layer */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
          >
            {/* Full-screen blurred dark copy of the same artwork filling below the sharp cover */}
            {artTransition.previous && (
              <img
                key={`blur-prev-${artTransition.previous.id}-${artTransition.previous.seq}`}
                src={artTransition.previous.primary}
                alt=""
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={(e) => handleNowPlayingArtLoad(e, artTransition.previous!.candidates)}
                onError={(e) => handleNowPlayingArtError(e, artTransition.previous!.candidates)}
                style={{
                  filter: 'blur(60px) saturate(1.3)',
                  transform: 'scale(1.4)',
                }}
                className={`fixed inset-0 z-0 w-full h-full object-cover ${
                  artTransitionEnabled ? 'wc-np-cover-out' : 'opacity-0'
                }`}
              />
            )}
            <img
              key={`blur-${currentTrack.id}`}
              src={
                resolvedCoverMeta?.trackId === currentTrack.id
                  ? resolvedCoverMeta.url
                  : currentArtLayer.primary
              }
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={(e) => handleNowPlayingArtLoad(e, currentArtLayer.candidates)}
              onError={(e) => handleNowPlayingArtError(e, currentArtLayer.candidates)}
              style={{
                filter: 'blur(60px) saturate(1.3)',
                transform: 'scale(1.4)',
              }}
              className={`fixed inset-0 z-[5] w-full h-full object-cover ${
                artTransition.previous && artTransitionEnabled ? 'wc-np-cover-in' : ''
              }`}
            />
            {/* Dark veil over blurred copy for rich contrast */}
            <div
              className="fixed inset-0 z-[8]"
              style={{ backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
            />

            {/* Sharp cover image preloaded in background and crossfaded over 300ms with high-priority compositing attributes */}
            {artTransition.previous && (
              <img
                key={`cover-prev-${artTransition.previous.id}-${artTransition.previous.seq}`}
                src={artTransition.previous.primary}
                alt=""
                decoding="async"
                loading="eager"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                onLoad={(e) => handleNowPlayingArtLoad(e, artTransition.previous!.candidates)}
                onError={(e) => handleNowPlayingArtError(e, artTransition.previous!.candidates)}
                style={{
                  width: '100%',
                  maxWidth: 'none',
                  height: 'auto',
                  ...(artTransition.previous.isWide ? { aspectRatio: '1 / 1' } : {}),
                  objectFit: 'cover',
                  objectPosition: artTransition.previous.isWide ? 'center center' : 'center top',
                  imageRendering: 'auto',
                  transform: 'translateZ(0)',
                  WebkitMaskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)',
                  maskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)',
                }}
                className={`fixed top-0 left-0 right-0 z-10 block ${
                  artTransitionEnabled ? 'wc-np-sharp-out' : 'opacity-0'
                }`}
              />
            )}
            <img
              key={currentTrack.id}
              src={displayCoverUrl}
              alt={currentTrack.title}
              decoding="async"
              loading="eager"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onLoad={(e) =>
                handleNowPlayingArtLoad(e, currentArtLayer.candidates, (finalUrl, width, height) => {
                  recordResolvedArtwork(
                    currentTrack.id,
                    currentTrack.title,
                    currentTrack.artwork,
                    currentTrackSource,
                    finalUrl,
                    width,
                    height
                  );
                })
              }
              onError={(e) => handleNowPlayingArtError(e, currentArtLayer.candidates)}
              style={{
                width: '100%',
                maxWidth: (() => {
                  const naturalW = resolvedCoverMeta?.trackId === currentTrack.id ? resolvedCoverMeta.width : 0;
                  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
                  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1024;
                  if (naturalW > 0 && naturalW < screenW * dpr) {
                    return `${naturalW}px`;
                  }
                  return 'none';
                })(),
                height: 'auto',
                ...((resolvedCoverMeta?.trackId === currentTrack.id
                  ? resolvedCoverMeta.isWide
                  : currentArtLayer.isWide)
                  ? { aspectRatio: '1 / 1' }
                  : {}),
                objectFit: 'cover',
                objectPosition: (resolvedCoverMeta?.trackId === currentTrack.id
                  ? resolvedCoverMeta.isWide
                  : currentArtLayer.isWide)
                  ? 'center center'
                  : 'center top',
                imageRendering: 'auto',
                transform: 'translateZ(0)',
                transition: 'opacity 300ms ease',
                opacity: isHighResLoaded ? 1 : 0.85,
                WebkitMaskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)',
                maskImage: 'linear-gradient(to bottom, black 75%, transparent 100%)',
              }}
              className={`fixed top-0 left-0 right-0 z-[15] block ${
                artTransition.previous && artTransitionEnabled ? 'wc-np-sharp-in' : ''
              }`}
            />

            {/* Per-song themed ambient wash */}
            <div className="fixed inset-0 z-20 wc-np-bg-wash" />
            {/* Readability veil only when full-screen Lyrics or Queue list is open */}
            {(isSplitLyricsActive || lyricsFullscreen || isQueueTabActive) && (
              <div
                className="fixed inset-0 z-20 backdrop-blur-2xl transition-opacity duration-300"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(var(--theme-1-r), var(--theme-1-g), var(--theme-1-b), 0.72) 0%, rgba(var(--theme-1-r), var(--theme-1-g), var(--theme-1-b), 0.9) 100%)',
                }}
              />
            )}
          </div>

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
                    key={currentTrack.id}
                    imgKey={currentTrack.id}
                    src={currentArtwork}
                    fallbackUrls={currentArtworkCandidates}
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
                    <AutoMarqueeText
                      as="p"
                      text={currentTrack.artist}
                      resetKey={`np_fs_art_${currentTrack.id}`}
                      className="text-[13px] text-white/65"
                      gapPx={28}
                      reduceMotion={preferences.reduceMotion}
                    />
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
                    style={liked ? { color: 'var(--theme-2)' } : undefined}
                    className="w-11 h-11 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
                  >
                    <AppIcon name="favorite" filled={liked} className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSheet('more')}
                    aria-label="More track options"
                    className="relative w-11 h-11 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
                  >
                    <AppIcon name="more" className="w-[18px] h-[18px]" />
                    {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: 'var(--theme-2)' }}
                        className="absolute top-2 right-2 w-2 h-2 rounded-full ring-2 ring-black/40"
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
                      style={progressTrackStyle}
                    />
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/65">
                      <span>{formatTime(clampedTime)}</span>
                      <span>{preferences.showTotalDuration ? formatTime(safeDuration) : `-${formatTime(remainingSec)}`}</span>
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
                        style={volumeTrackStyle}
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
                {/* Top Drag Pill: floats over top edge in Artwork mode, stays in flow for Queue & Lyrics */}
                <div
                  className={
                    !isSplitLyricsActive && !isQueueTabActive
                      ? 'pointer-events-none absolute top-0 inset-x-0 z-30 flex justify-center pt-3 pb-2'
                      : 'relative z-10 flex justify-center pt-3 pb-2 shrink-0'
                  }
                >
                  <button
                    type="button"
                    onClick={() => setNowPlayingOpen(false)}
                    aria-label="Minimize Now Playing"
                    className="pointer-events-auto w-10 h-1 rounded-full bg-white/60 hover:bg-white shadow-sm transition-colors"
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
                          key={currentTrack.id}
                          imgKey={currentTrack.id}
                          src={currentArtwork}
                          fallbackUrls={currentArtworkCandidates}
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
                            className="text-left w-full text-[13px] text-white/65 hover:text-white block cursor-pointer"
                          >
                            <AutoMarqueeText
                              as="span"
                              text={currentTrack.artist}
                              resetKey={`np_q_art_${currentTrack.id}`}
                              gapPx={28}
                              reduceMotion={preferences.reduceMotion}
                            />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleLikeTrack(currentTrack)}
                          aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                          style={liked ? { color: 'var(--theme-2)' } : undefined}
                          className="w-9 h-9 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
                        >
                          <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMobileSheet('more')}
                          aria-label="More track options"
                          className="relative w-9 h-9 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
                        >
                          <AppIcon name="more" className="w-4 h-4" />
                          {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                            <span
                              aria-hidden="true"
                              style={{ backgroundColor: 'var(--theme-2)' }}
                              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ring-1 ring-black/40"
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
                                      imgKey={entry.track.id}
                                      src={getBestArtworkUrl(entry.track)}
                                      fallbackUrls={getBestArtworkCandidates(entry.track)}
                                      alt={entry.track.title}
                                      className="w-11 h-11 shrink-0 shadow-sm"
                                      rounded="rounded-lg"
                                      iconSize={16}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <AutoMarqueeText
                                        as="p"
                                        text={entry.track.title}
                                        resetKey={`np_prev_${entry.track.id}_${qIdx ?? idx}`}
                                        className="text-[14px] font-semibold text-white"
                                        gapPx={28}
                                        reduceMotion={preferences.reduceMotion}
                                      />
                                      <AutoMarqueeText
                                        as="p"
                                        text={entry.track.artist}
                                        resetKey={`np_prev_art_${entry.track.id}_${qIdx ?? idx}`}
                                        className="text-[12.5px] text-white/60"
                                        gapPx={28}
                                        reduceMotion={preferences.reduceMotion}
                                      />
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
                                    imgKey={entry.track.id}
                                    src={getBestArtworkUrl(entry.track)}
                                    fallbackUrls={getBestArtworkCandidates(entry.track)}
                                    alt={entry.track.title}
                                    className="w-11 h-11 shrink-0 shadow-sm"
                                    rounded="rounded-lg"
                                    iconSize={16}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <AutoMarqueeText
                                      as="p"
                                      text={entry.track.title}
                                      resetKey={`np_next_${entry.track.id}_${qIdx}`}
                                      className="text-[14px] font-semibold text-white"
                                      gapPx={28}
                                      reduceMotion={preferences.reduceMotion}
                                    />
                                    <AutoMarqueeText
                                      as="p"
                                      text={entry.track.artist}
                                      resetKey={`np_next_art_${entry.track.id}_${qIdx}`}
                                      className="text-[12.5px] text-white/60"
                                      gapPx={28}
                                      reduceMotion={preferences.reduceMotion}
                                    />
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
                        style={progressTrackStyle}
                      />
                      <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/70">
                        <span>{formatTime(clampedTime)}</span>
                        <span>{preferences.showTotalDuration ? formatTime(safeDuration) : `-${formatTime(remainingSec)}`}</span>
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
                        style={{ backgroundColor: 'var(--theme-2)' }}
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
                  /* Artwork Mode (full-screen cover + bottom ~45% Glass Blend Panel) vs Split Lyrics Mode */
                  <div
                    className={`relative z-10 flex-1 min-h-0 flex flex-col ${
                      !isSplitLyricsActive
                        ? 'justify-end'
                        : lyricsDisplayMode === 'immersive'
                        ? 'px-6 pb-safe'
                        : 'px-6 pb-4 pb-safe'
                    }`}
                  >
                    {!isSplitLyricsActive ? (
                      /* Seamless Glass Blend Panel: overlaps cover by 2px with feathered top mask and zero border/shadow divider */
                      <div
                        style={{ marginTop: '-2px' }}
                        className="relative z-20 w-full min-h-[45%] flex flex-col justify-end"
                      >
                        {/* Feathered blur + --theme-1 gradient melting smoothly into the artwork without any straight edge */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 -top-12 bottom-0 wc-np-glass-backdrop"
                        />

                        {/* Foreground Title, Artist, Progress Bar & Controls sitting cleanly on top of the glass */}
                        <div className="relative z-10 px-6 pt-7 pb-4 pb-safe">
                          {/* Title + Artist + Favorite & More Options */}
                          <div className="flex items-center justify-between gap-3 mb-4">
                            <div className="min-w-0 flex-1 wc-np-text-shadow">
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
                                className="text-left w-full text-base text-white/80 hover:text-white hover:underline mt-0.5 cursor-pointer block"
                              >
                                <AutoMarqueeText
                                  as="span"
                                  text={currentTrack.artist}
                                  resetKey={`np_mob_art_${currentTrack.id}`}
                                  gapPx={32}
                                  reduceMotion={preferences.reduceMotion}
                                />
                              </button>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleLikeTrack(currentTrack)}
                                aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                                style={liked ? { color: 'var(--theme-2)' } : undefined}
                                className="relative w-10 h-10 rounded-full wc-np-glass-btn flex items-center justify-center text-white active:scale-95 transition-all"
                              >
                                <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMobileSheet('more')}
                                aria-label="More track options"
                                className="relative w-10 h-10 rounded-full wc-np-glass-btn flex items-center justify-center text-white active:scale-95 transition-all"
                              >
                                <AppIcon name="more" className="w-4 h-4" />
                                {(sleepTimerEndsAt || sleepTimerEndOfTrack) && (
                                  <span
                                    aria-hidden="true"
                                    style={{ backgroundColor: 'var(--theme-2)' }}
                                    className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ring-1 ring-black/40"
                                  />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Existing Playback Controls (Progress Scrubber, Transport, Volume, 3-Icon Dock) */}
                          <div className="pb-1 pt-0.5" onClick={handleControlInteraction}>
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
                              style={progressTrackStyle}
                            />
                            <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/70">
                              <span>{formatTime(clampedTime)}</span>
                              <span>{preferences.showTotalDuration ? formatTime(safeDuration) : `-${formatTime(remainingSec)}`}</span>
                            </div>

                            <div className="mt-4 flex items-center justify-evenly">
                              <button
                                type="button"
                                onClick={prevTrack}
                                aria-label="Previous track"
                                className="w-14 h-14 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
                              >
                                <AppIcon name="previous" className="w-9 h-9" />
                              </button>
                              <button
                                type="button"
                                onClick={togglePlayPause}
                                aria-label={isPlaying ? 'Pause' : 'Play'}
                                className="w-18 h-18 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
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
                                className="w-14 h-14 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
                              >
                                <AppIcon name="next" className="w-9 h-9" />
                              </button>
                            </div>

                            <div className="mt-4 flex items-center gap-3 px-1">
                              <AppIcon name="volume-low" className="w-4 h-4 text-white/55 shrink-0" />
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
                                style={volumeTrackStyle}
                              />
                              <AppIcon name="volume" className="w-4 h-4 text-white/85 shrink-0" />
                            </div>

                            <div className="mt-4 flex items-center justify-around px-2">
                              <button
                                type="button"
                                onClick={() => setNowPlayingTab('lyrics')}
                                aria-label="Toggle inline synced lyrics"
                                className="p-2.5 rounded-full text-white/80 hover:text-white transition-colors"
                              >
                                <AppIcon name="lyrics" filled={false} className="w-6 h-6" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setMobileSheet('audio')}
                                aria-label={detectedAudioDevice ? `Audio output: ${detectedAudioDevice}` : 'Audio output'}
                                className={`p-2.5 rounded-full transition-colors ${
                                  activeRouteType !== 'phone-speaker'
                                    ? 'text-white wc-np-btn-glow'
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

                            {detectedAudioDevice && (
                              <div className="mt-1 flex justify-center">
                                <button
                                  type="button"
                                  onClick={() => setMobileSheet('audio')}
                                  className="text-[11px] font-medium text-white/70 hover:text-white transition-colors truncate max-w-[240px]"
                                >
                                  {detectedAudioDevice}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* SPLIT LYRICS MODE */
                      <>
                        <div className="flex-1 min-h-0 flex flex-col">
                          <div
                            onClick={handleControlInteraction}
                            className="flex items-center justify-between gap-3 py-2 shrink-0"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <Artwork
                                key={currentTrack.id}
                                imgKey={currentTrack.id}
                                src={currentArtwork}
                                fallbackUrls={currentArtworkCandidates}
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
                                <AutoMarqueeText
                                  as="p"
                                  text={currentTrack.artist}
                                  resetKey={`np_split_art_${currentTrack.id}`}
                                  className="text-[13px] text-white/65"
                                  gapPx={28}
                                  reduceMotion={preferences.reduceMotion}
                                />
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleLikeTrack(currentTrack)}
                                aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
                                style={liked ? { color: 'var(--theme-2)' } : undefined}
                                className="relative w-9 h-9 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
                              >
                                <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMobileSheet('more')}
                                aria-label="More track options"
                                className="relative w-9 h-9 rounded-full wc-np-glass-btn flex items-center justify-center text-white transition-all"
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

                        {/* Collapsible Split-Lyrics Playback Controls */}
                        <div
                          className={`grid shrink-0 transition-[grid-template-rows,opacity,transform] duration-[350ms] ease-out ${
                            lyricsDisplayMode === 'immersive'
                              ? 'grid-rows-[0fr] opacity-0 translate-y-6 pointer-events-none'
                              : 'grid-rows-[1fr] opacity-100 translate-y-0'
                          }`}
                        >
                          <div className="overflow-hidden min-h-0">
                            <div className="pb-2 pt-1" onClick={handleControlInteraction}>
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
                                style={progressTrackStyle}
                              />
                              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/65">
                                <span>{formatTime(clampedTime)}</span>
                                <span>{preferences.showTotalDuration ? formatTime(safeDuration) : `-${formatTime(remainingSec)}`}</span>
                              </div>

                              <div className="mt-4 flex items-center justify-evenly">
                                <button
                                  type="button"
                                  onClick={prevTrack}
                                  aria-label="Previous track"
                                  className="w-14 h-14 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
                                >
                                  <AppIcon name="previous" className="w-9 h-9" />
                                </button>
                                <button
                                  type="button"
                                  onClick={togglePlayPause}
                                  aria-label={isPlaying ? 'Pause' : 'Play'}
                                  className="w-18 h-18 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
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
                                  className="w-14 h-14 flex items-center justify-center text-white wc-np-btn-glow active:scale-95 transition-transform"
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
                                  style={volumeTrackStyle}
                                />
                                <AppIcon name="volume" className="w-4 h-4 text-white/80 shrink-0" />
                              </div>

                              <div className="mt-4 flex items-center justify-around px-2">
                                <button
                                  type="button"
                                  onClick={() => setNowPlayingTab('artwork')}
                                  aria-label="Return to Now Playing artwork"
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
                                      ? 'text-white wc-np-btn-glow'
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
                      </>
                    )}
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
                          style={{ backgroundColor: 'var(--theme-2)' }}
                          className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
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
                  <div className="max-w-6xl mx-auto h-full grid grid-cols-12 gap-8 items-end pb-4">
                    {/* Left Column: Glass Blend Control Panel floating over the full-screen cover */}
                    <div className="col-span-6 flex flex-col items-center">
                      <div className="w-full max-w-[460px] rounded-[28px] wc-np-glass-card p-6 flex flex-col gap-5">
                        {/* Title + Artist + Favorite & Add to Playlist */}
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0 flex-1 wc-np-text-shadow">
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
                              className="text-left w-full text-sm text-white/80 hover:text-white hover:underline mt-0.5 cursor-pointer block"
                            >
                              <AutoMarqueeText
                                as="span"
                                text={
                                  currentTrack.album
                                    ? `${currentTrack.artist} · ${currentTrack.album}`
                                    : currentTrack.artist
                                }
                                resetKey={`np_desk_art_${currentTrack.id}`}
                                gapPx={32}
                                reduceMotion={preferences.reduceMotion}
                              />
                            </button>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleLikeTrack(currentTrack)}
                              aria-label={liked ? 'Remove from favorites' : 'Favorite song'}
                              style={liked ? { color: 'var(--theme-2)' } : undefined}
                              className="relative w-10 h-10 rounded-full wc-np-glass-btn flex items-center justify-center text-white active:scale-95 transition-all"
                            >
                              <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPlaylistModalTrack(currentTrack)}
                              aria-label="Add to playlist"
                              className="relative w-10 h-10 rounded-full wc-np-glass-btn flex items-center justify-center text-white active:scale-95 transition-all"
                            >
                              <AppIcon name="add" className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {currentTrack.capabilities.supportsVisualizer && (
                          <div className="w-full">
                            <AudioVisualizer
                              isPlaying={isPlaying}
                              accentRgb={songTheme.theme2Rgb}
                              height={40}
                              barCount={36}
                            />
                          </div>
                        )}

                        <div className="w-full space-y-1.5">
                          <input
                            type="range"
                            min={0}
                            max={safeDuration}
                            step={0.5}
                            value={clampedTime}
                            onChange={(e) => seekTo(Number(e.target.value))}
                            aria-label="Seek track position"
                            className="w-full wc-slider-thumbless rounded-full h-1.5"
                            style={progressTrackStyle}
                          />
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-white/70">
                            <span>{formatTime(clampedTime)}</span>
                            <span>{preferences.showTotalDuration ? formatTime(safeDuration) : `-${formatTime(remainingSec)}`}</span>
                          </div>
                        </div>

                        <div className="w-full flex items-center justify-between">
                          <button
                            type="button"
                            onClick={toggleShuffle}
                            aria-label="Toggle shuffle"
                            style={shuffle ? { color: 'var(--theme-2)' } : undefined}
                            className={`p-2.5 rounded-full transition-all active:scale-90 ${
                              shuffle
                                ? 'bg-white/20 wc-np-btn-glow shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                                : 'text-white/70 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <AppIcon name="shuffle" className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={prevTrack}
                            aria-label="Previous track"
                            className="p-3 rounded-full text-white wc-np-btn-glow hover:bg-white/12 active:scale-95 transition-all"
                          >
                            <AppIcon name="previous" className="w-7 h-7" />
                          </button>
                          <button
                            type="button"
                            onClick={togglePlayPause}
                            aria-label={isPlaying ? 'Pause' : 'Play'}
                            className="w-16 h-16 rounded-full flex items-center justify-center text-white wc-np-btn-glow hover:bg-white/14 active:scale-95 transition-all"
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
                            className="p-3 rounded-full text-white wc-np-btn-glow hover:bg-white/12 active:scale-95 transition-all"
                          >
                            <AppIcon name="next" className="w-7 h-7" />
                          </button>
                          <button
                            type="button"
                            onClick={cycleRepeat}
                            aria-label="Cycle repeat mode"
                            style={repeatMode !== 'off' ? { color: 'var(--theme-2)' } : undefined}
                            className={`p-2.5 rounded-full transition-all active:scale-90 ${
                              repeatMode !== 'off'
                                ? 'bg-white/20 wc-np-btn-glow shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                                : 'text-white/70 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <AppIcon name={repeatMode === 'track' ? 'repeat-one' : 'repeat'} className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="w-full flex items-center justify-between gap-4 pt-1">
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
                              className="flex-1 wc-slider-thumbless rounded-full h-1"
                              style={volumeTrackStyle}
                            />
                          </div>

                          <div className="flex items-center gap-2">
                            {currentTrack.capabilities.supportsPlaybackSpeed && (
                              <label className="inline-flex items-center gap-1.5 rounded-full wc-np-glass-btn px-3 py-1.5 text-xs text-white/90">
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

                            <label className="inline-flex items-center gap-1.5 rounded-full wc-np-glass-btn px-3 py-1.5 text-xs text-white/90">
                              <MoonStar
                                className="w-3.5 h-3.5"
                                style={sleepTimerEndsAt || sleepTimerEndOfTrack ? { color: 'var(--theme-2)' } : undefined}
                              />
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
                    </div>

                    {/* Right Column: Synced Lyrics / Queue / Equalizer on matching per-song glass */}
                    <div className="col-span-6 h-[580px] flex flex-col min-h-0 p-6 rounded-[28px] wc-np-glass-card">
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
                                      imgKey={item.id}
                                      src={getBestArtworkUrl(item)}
                                      fallbackUrls={getBestArtworkCandidates(item)}
                                      alt={item.title}
                                      className="w-10 h-10 shrink-0"
                                      rounded="rounded-lg"
                                      iconSize={16}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <AutoMarqueeText
                                        as="p"
                                        text={item.title}
                                        resetKey={`np_dq_${item.id}_${idx}`}
                                        style={isCur ? { color: 'var(--theme-2)' } : undefined}
                                        className="text-sm font-medium text-white"
                                        gapPx={28}
                                        reduceMotion={preferences.reduceMotion}
                                      />
                                      <AutoMarqueeText
                                        as="p"
                                        text={item.artist}
                                        resetKey={`np_dq_art_${item.id}_${idx}`}
                                        className="text-xs text-white/60"
                                        gapPx={28}
                                        reduceMotion={preferences.reduceMotion}
                                      />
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

                      {nowPlayingTab === 'eq' && currentTrack.capabilities.supportsEqualizer && (() => {
                        const eqBands7 = migrateLegacyEqBands(preferences.eqBands);
                        return (
                          <div className="flex-1 overflow-y-auto space-y-5">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-semibold text-white">Studio Equalizer</p>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={preferences.eqEnabled}
                                aria-label="Enable Studio Equalizer"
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
                              {EQ_LABELS.map((label, idx) => {
                                const gainVal = eqBands7[idx] ?? 0;
                                return (
                                  <div key={label} className="grid grid-cols-12 items-center gap-3">
                                    <span className="col-span-3 text-xs font-mono text-white/70">{label}</span>
                                    <input
                                      type="range"
                                      min={-12}
                                      max={12}
                                      step={0.5}
                                      value={gainVal}
                                      onChange={(e) => {
                                        const next = migrateLegacyEqBands(preferences.eqBands);
                                        next[idx] = Number(e.target.value);
                                        updatePreferences({ eqEnabled: true, eqMode: 'manual', eqPreset: 'Custom', eqBands: next });
                                      }}
                                      className="col-span-7 wc-slider bg-white/20 rounded-full h-1"
                                    />
                                    <span className="col-span-2 text-right text-xs font-mono tabular-nums text-white/80">
                                      {formatBandGainDb(gainVal)}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="pt-3 border-t border-white/10 space-y-2">
                              <div className="flex justify-between text-xs">
                                <span className="text-white/80">Bass Boost (95 Hz)</span>
                                <span
                                  style={{ color: 'var(--theme-2)' }}
                                  className="font-mono tabular-nums"
                                >
                                  +{preferences.bassBoost} dB
                                </span>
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
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </div>

              {/* ========================================================================== */}
              {/* ACTION SHEETS (More Options / BitCard Audio Output / Fallback Queue)       */}
              {/* ========================================================================== */}
              <SongOptionsSheet
                isOpen={mobileSheet === 'more'}
                onClose={() => setMobileSheet('none')}
              />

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
                    className="dark relative w-full max-h-[75vh] rounded-t-[28px] wc-np-glass-card p-5 overflow-y-auto space-y-4"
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
                          <Artwork imgKey={item.id} src={getBestArtworkUrl(item)} fallbackUrls={getBestArtworkCandidates(item)} alt={item.title} className="w-10 h-10 shrink-0" rounded="rounded-lg" iconSize={16} />
                          <div className="min-w-0 flex-1">
                            <AutoMarqueeText
                              as="p"
                              text={item.title}
                              resetKey={`np_mq_${item.id}_${idx}`}
                              className="text-sm font-medium text-white"
                              gapPx={28}
                              reduceMotion={preferences.reduceMotion}
                            />
                            <AutoMarqueeText
                              as="p"
                              text={item.artist}
                              resetKey={`np_mq_art_${item.id}_${idx}`}
                              className="text-xs text-white/60"
                              gapPx={28}
                              reduceMotion={preferences.reduceMotion}
                            />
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
