import React, { useEffect, useRef } from 'react';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === 'function') prevReady();
        resolve();
      };
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        document.head.appendChild(script);
      } else {
        const check = window.setInterval(() => {
          if (window.YT?.Player) {
            window.clearInterval(check);
            resolve();
          }
        }, 120);
      }
    });
  }
  return ytApiPromise;
}

function isPlayerInstanceAlive(player: any): boolean {
  if (!player) return false;
  try {
    if (typeof player.getIframe === 'function') {
      const iframe = player.getIframe();
      if (!iframe || !iframe.parentNode || !iframe.src) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface YouTubeController {
  play: () => void;
  pause: () => void;
  seekTo: (sec: number) => void;
  setVolume: (vol01: number) => void;
  setPlaybackRate: (rate: number) => void;
}

interface YouTubePlayerSurfaceProps {
  videoId: string;
  volume: number;
  playbackSpeed: number;
  onReady: (controller: YouTubeController | null) => void;
  onStateChange: (isPlaying: boolean) => void;
  onBufferingChange?: (isBuffering: boolean) => void;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  className?: string;
}

/**
 * Official YouTube IFrame Player API surface.
 * Safely guards every command against unmounted or destroyed iframe instances.
 */
export const YouTubePlayerSurface: React.FC<YouTubePlayerSurfaceProps> = ({
  videoId,
  volume,
  playbackSpeed,
  onReady,
  onStateChange,
  onBufferingChange,
  onTimeUpdate,
  onEnded,
  onError,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);
  const pollRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const volumeRef = useRef(volume);
  const speedRef = useRef(playbackSpeed);
  const callbacksRef = useRef({
    onReady,
    onStateChange,
    onBufferingChange,
    onTimeUpdate,
    onEnded,
    onError,
  });

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    speedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  useEffect(() => {
    callbacksRef.current = {
      onReady,
      onStateChange,
      onBufferingChange,
      onTimeUpdate,
      onEnded,
      onError,
    };
  }, [onReady, onStateChange, onBufferingChange, onTimeUpdate, onEnded, onError]);

  useEffect(() => {
    let active = true;
    mountedRef.current = true;
    callbacksRef.current.onBufferingChange?.(true);

    const safeCall = (fn: (p: any) => void) => {
      if (!active || !mountedRef.current) return;
      const p = playerRef.current;
      if (!isPlayerInstanceAlive(p)) return;
      try {
        fn(p);
      } catch {
        // Ignore transient YouTube postMessage errors when iframe is transitioning
      }
    };

    loadYouTubeIframeApi().then(() => {
      if (!active || !containerRef.current || !window.YT?.Player) return;

      const mountNode = document.createElement('div');
      containerRef.current.innerHTML = '';
      containerRef.current.appendChild(mountNode);

      const player = new window.YT.Player(mountNode, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev: any) => {
            if (!active || !mountedRef.current) return;
            playerRef.current = ev.target;
            safeCall((p) => p.setVolume?.(Math.round(volumeRef.current * 100)));
            safeCall((p) => p.setPlaybackRate?.(speedRef.current));

            callbacksRef.current.onReady({
              play: () => safeCall((p) => p.playVideo?.()),
              pause: () => safeCall((p) => p.pauseVideo?.()),
              seekTo: (sec: number) => safeCall((p) => p.seekTo?.(sec, true)),
              setVolume: (vol01: number) =>
                safeCall((p) => p.setVolume?.(Math.round(Math.max(0, Math.min(1, vol01)) * 100))),
              setPlaybackRate: (rate: number) => safeCall((p) => p.setPlaybackRate?.(rate)),
            });

            safeCall((p) => p.playVideo?.());

            if (pollRef.current !== null) window.clearInterval(pollRef.current);
            pollRef.current = window.setInterval(() => {
              safeCall((p) => {
                if (typeof p.getCurrentTime !== 'function') return;
                const cur = Number(p.getCurrentTime()) || 0;
                const dur = Number(p.getDuration?.()) || 0;
                callbacksRef.current.onTimeUpdate(cur, dur);
              });
            }, 350);
          },
          onStateChange: (ev: any) => {
            if (!active || !window.YT?.PlayerState) return;
            const PS = window.YT.PlayerState;
            if (ev.data === PS.PLAYING) {
              callbacksRef.current.onBufferingChange?.(false);
              callbacksRef.current.onStateChange(true);
            } else if (ev.data === PS.PAUSED) {
              callbacksRef.current.onBufferingChange?.(false);
              callbacksRef.current.onStateChange(false);
            } else if (ev.data === PS.BUFFERING) {
              callbacksRef.current.onBufferingChange?.(true);
            } else if (ev.data === PS.ENDED) {
              callbacksRef.current.onBufferingChange?.(false);
              callbacksRef.current.onStateChange(false);
              callbacksRef.current.onEnded();
            }
          },
          onError: (ev: any) => {
            if (!active) return;
            callbacksRef.current.onBufferingChange?.(false);
            const code = Number(ev?.data);
            const msg =
              code === 101 || code === 150
                ? 'This official video disables embedded playback.'
                : 'Official video could not be loaded right now.';
            callbacksRef.current.onError(msg);
          },
        },
      });
      playerRef.current = player;
    });

    return () => {
      active = false;
      mountedRef.current = false;
      callbacksRef.current.onReady(null);
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
      const p = playerRef.current;
      playerRef.current = null;
      try {
        p?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [videoId]);

  useEffect(() => {
    const p = playerRef.current;
    if (!mountedRef.current || !isPlayerInstanceAlive(p)) return;
    try {
      p.setVolume?.(Math.round(Math.max(0, Math.min(1, volume)) * 100));
    } catch {
      // Ignore transient iframe errors
    }
  }, [volume]);

  useEffect(() => {
    const p = playerRef.current;
    if (!mountedRef.current || !isPlayerInstanceAlive(p)) return;
    try {
      p.setPlaybackRate?.(playbackSpeed);
    } catch {
      // Ignore unsupported rate or transient errors
    }
  }, [playbackSpeed]);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full bg-black overflow-hidden ${className}`}
    />
  );
};
