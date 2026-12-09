import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, Video } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { YouTubePlayerSurface } from './YouTubePlayerSurface';

interface SlotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const UnifiedYouTubePlayer: React.FC = () => {
  const {
    currentTrack,
    activePlaybackEngine,
    isPlaying,
    volume,
    muted,
    playbackSpeed,
    nowPlayingOpen,
    setNowPlayingOpen,
    registerYouTubeController,
    handleYouTubeState,
    handleYouTubeBuffering,
    handleYouTubeTime,
    handleYouTubeEnded,
    handleYouTubeError,
  } = useWaveChord();

  const [slotRect, setSlotRect] = useState<SlotRect | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [windowWidth, setWindowWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  const isYouTubeActive =
    Boolean(currentTrack) &&
    (activePlaybackEngine === 'youtube' ||
      currentTrack?.provider === 'youtube' ||
      currentTrack?.playbackStatus === 'official-video' ||
      Boolean(currentTrack?.capabilities?.requiresVisibleVideo));

  const videoId =
    currentTrack?.videoId ||
    (currentTrack?.provider === 'youtube' ? currentTrack?.playbackRef : undefined);

  // Track window resizing
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Measure Now Playing video slot when Now Playing is open
  useEffect(() => {
    if (!nowPlayingOpen || !isYouTubeActive) {
      setSlotRect(null);
      return;
    }

    let rafId: number | null = null;
    let observer: ResizeObserver | null = null;

    const measureSlot = () => {
      const slotEl = document.getElementById('wc-now-playing-video-slot');
      if (slotEl) {
        const rect = slotEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setSlotRect({
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          });
        }
      }
    };

    // Measure initially and on animation frame
    rafId = requestAnimationFrame(measureSlot);
    const retryTimer = setTimeout(measureSlot, 60);

    const slotEl = document.getElementById('wc-now-playing-video-slot');
    if (slotEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measureSlot);
      observer.observe(slotEl);
    }

    window.addEventListener('resize', measureSlot);
    window.addEventListener('scroll', measureSlot, true);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearTimeout(retryTimer);
      if (observer) observer.disconnect();
      window.removeEventListener('resize', measureSlot);
      window.removeEventListener('scroll', measureSlot, true);
    };
  }, [nowPlayingOpen, isYouTubeActive]);

  const handleMiniExpand = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setNowPlayingOpen(true);
    },
    [setNowPlayingOpen]
  );

  if (!isYouTubeActive || !videoId) {
    return null;
  }

  const isDesktop = windowWidth >= 1024;

  // Determine container positioning:
  // When Now Playing is open, anchor over the dedicated video slot.
  // When Now Playing is minimized, float as a sleek mini video PIP compliant with YouTube API.
  let containerStyle: React.CSSProperties;

  if (nowPlayingOpen && slotRect && slotRect.width > 100) {
    containerStyle = {
      position: 'fixed',
      top: `${slotRect.top}px`,
      left: `${slotRect.left}px`,
      width: `${slotRect.width}px`,
      height: `${slotRect.height}px`,
      zIndex: 65,
      borderRadius: isDesktop ? '24px' : '16px',
      overflow: 'hidden',
      boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.12)',
      transition: 'top 0.22s ease-out, left 0.22s ease-out, width 0.22s ease-out, height 0.22s ease-out, border-radius 0.22s ease-out',
    };
  } else if (nowPlayingOpen) {
    // Now Playing is opening, slot not measured yet: center nicely
    containerStyle = {
      position: 'fixed',
      top: isDesktop ? '25%' : '15%',
      left: isDesktop ? '15%' : '5%',
      width: isDesktop ? '420px' : '90%',
      aspectRatio: '16/9',
      zIndex: 65,
      borderRadius: isDesktop ? '24px' : '16px',
      overflow: 'hidden',
      boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.12)',
      transition: 'all 0.22s ease-out',
    };
  } else {
    // Minimized mini-player PIP mode
    containerStyle = {
      position: 'fixed',
      bottom: isDesktop ? '92px' : '124px',
      right: isDesktop ? '24px' : '16px',
      width: isDesktop ? '280px' : '204px',
      height: isDesktop ? '158px' : '115px',
      zIndex: 48,
      borderRadius: isDesktop ? '18px' : '14px',
      overflow: 'hidden',
      boxShadow: '0 20px 40px -8px rgba(0, 0, 0, 0.9), 0 0 0 1px rgba(255, 255, 255, 0.15)',
      transition: 'all 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
    };
  }

  return (
    <div
      style={containerStyle}
      className="bg-black select-none group"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <YouTubePlayerSurface
        videoId={videoId}
        volume={muted ? 0 : volume}
        playbackSpeed={playbackSpeed}
        onReady={registerYouTubeController}
        onStateChange={handleYouTubeState}
        onBufferingChange={handleYouTubeBuffering}
        onTimeUpdate={handleYouTubeTime}
        onEnded={handleYouTubeEnded}
        onError={handleYouTubeError}
        className="w-full h-full"
      />

      {/* Mini Video Controls Overlay (when minimized) */}
      {!nowPlayingOpen && (
        <div
          onClick={handleMiniExpand}
          className={`absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40 flex flex-col justify-between p-2 cursor-pointer transition-opacity duration-200 ${
            isHovered ? 'opacity-100' : 'opacity-0 sm:opacity-0'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-md border border-white/10">
              <Video className="w-3 h-3 text-red-500" />
              <span>Official Video</span>
            </span>
            <button
              type="button"
              onClick={handleMiniExpand}
              aria-label="Expand Now Playing"
              className="p-1 rounded-full bg-black/60 hover:bg-white/20 text-white transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-white/80">
            <span className="truncate max-w-[140px] font-medium">{currentTrack?.title}</span>
            <span className="text-[10px] text-white/60">Tap to expand</span>
          </div>
        </div>
      )}
    </div>
  );
};
