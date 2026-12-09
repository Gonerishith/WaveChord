import type { AudioStreamInfo, Track } from '../types/music';

export type AudioRouteType =
  | 'phone-speaker'
  | 'wired-headphones'
  | 'bluetooth-earbuds'
  | 'bluetooth-headphones'
  | 'neckband'
  | 'cast'
  | 'external-speaker';

export interface NativeAudioRoute {
  id: string;
  name: string;
  routeType: AudioRouteType;
  isActive: boolean;
  isCast?: boolean;
  subtitle?: string;
  sampleRates?: number[];
}

interface CapacitorMedia3Plugin {
  connect?: () => Promise<void>;
  loadAndPlay?: (options: {
    trackId: string;
    streamUrl: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    durationSeconds: number;
    startTimeSeconds?: number;
    autoplay?: boolean;
  }) => Promise<void>;
  syncQueue?: (options: {
    items: {
      id: string;
      streamUrl: string;
      title: string;
      artist: string;
      album: string;
      artwork: string;
    }[];
    startIndex: number;
  }) => Promise<void>;
  play?: () => Promise<void>;
  pause?: () => Promise<void>;
  seekTo?: (options: { seconds: number }) => Promise<void>;
  setVolume?: (options: { volume: number }) => Promise<void>;
  setPlaybackSpeed?: (options: { speed: number }) => Promise<void>;
  getAudioOutputRoutes?: () => Promise<{
    routes?: NativeAudioRoute[];
    activeDeviceName?: string;
    activeRouteType?: AudioRouteType;
  }>;
  selectAudioOutputRoute?: (options: { routeId: string }) => Promise<{ success?: boolean }>;
  promptCastPicker?: () => Promise<{ connected?: boolean; deviceName?: string }>;
  addListener?: (
    eventName: string,
    listenerFunc: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => void }>;
}

declare global {
  interface Window {
    WaveChordAudio?: {
      getOutputDeviceName?: () => string | null;
      getAudioOutputRoutes?: () => NativeAudioRoute[] | null;
      selectAudioOutputRoute?: (routeId: string) => boolean | Promise<boolean>;
      promptCastPicker?: () => Promise<{ connected?: boolean; deviceName?: string }>;
    };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        WaveChordMedia3?: CapacitorMedia3Plugin;
        WaveChordAudio?: {
          getOutputDeviceName?: () => Promise<{ name?: string }>;
          getAudioOutputRoutes?: () => Promise<{ routes?: NativeAudioRoute[] }>;
        };
      };
    };
  }
}

export interface AndroidAudioBridgeHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPreviousTrack: () => void;
  onNextTrack: () => void;
  onSeekTo: (seconds: number) => void;
  onNativeTimeUpdate?: (currentTime: number, duration: number) => void;
  onNativeEnded?: () => void;
}

/**
 * Android-ready Media3 / ExoPlayer & Web MediaSession bridge.
 *
 * - On Android APK (Capacitor + WaveChordMediaService): delegates background audio,
 *   lock-screen controls, notification media session, Bluetooth AVRCP metadata,
 *   queue synchronization, and audio focus to AndroidX Media3 + ExoPlayer.
 * - On Web Development Preview: synchronizes with standard `navigator.mediaSession`
 *   so hardware media keys, lock-screen notifications, and OS media controls work
 *   identically in both environments.
 */
class WaveChordAndroidAudioBridge {
  private handlers: AndroidAudioBridgeHandlers | null = null;
  private initialized = false;

  isNativeAndroidMedia3Available(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.Capacitor?.isNativePlatform?.() &&
        window.Capacitor?.getPlatform?.() === 'android' &&
        window.Capacitor?.Plugins?.WaveChordMedia3
    );
  }

  private get nativePlugin(): CapacitorMedia3Plugin | undefined {
    if (!this.isNativeAndroidMedia3Available()) return undefined;
    return window.Capacitor?.Plugins?.WaveChordMedia3;
  }

  init(handlers: AndroidAudioBridgeHandlers): void {
    this.handlers = handlers;

    const plugin = this.nativePlugin;
    if (plugin && !this.initialized) {
      this.initialized = true;
      plugin.connect?.().catch(() => {});
      plugin
        .addListener?.('playbackStateChanged', (data) => {
          const cur = Number(data.currentTime);
          const dur = Number(data.duration);
          if (Number.isFinite(cur) && Number.isFinite(dur)) {
            this.handlers?.onNativeTimeUpdate?.(cur, dur);
          }
        })
        .catch(() => {});
      plugin
        .addListener?.('playerStatus', (data) => {
          if (data.isEnded === true) {
            this.handlers?.onNativeEnded?.();
          }
        })
        .catch(() => {});
    }

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      const safeSetHandler = (
        action: MediaSessionAction,
        fn: MediaSessionActionHandler | null
      ) => {
        try {
          ms.setActionHandler(action, fn);
        } catch {
          // Some browsers do not support all MediaSession actions
        }
      };

      safeSetHandler('play', () => this.handlers?.onPlay());
      safeSetHandler('pause', () => this.handlers?.onPause());
      safeSetHandler('previoustrack', () => this.handlers?.onPreviousTrack());
      safeSetHandler('nexttrack', () => this.handlers?.onNextTrack());
      safeSetHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          this.handlers?.onSeekTo(details.seekTime);
        }
      });
    }
  }

  updateTrackMetadata(track: Track | null, audioInfo?: AudioStreamInfo | null): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!track) {
      navigator.mediaSession.metadata = null;
      return;
    }

    try {
      const albumTitle = audioInfo?.codec
        ? `${track.album || 'Single'} · ${audioInfo.bitrateKbps ? `${audioInfo.bitrateKbps} kbps ` : ''}${audioInfo.codec}`
        : track.album || 'Single';

      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: albumTitle,
        artwork: track.artwork
          ? [
              { src: track.artwork, sizes: '512x512', type: 'image/jpeg' },
              { src: track.artwork, sizes: '256x256', type: 'image/jpeg' },
            ]
          : [],
      });
    } catch {
      // Ignore MediaMetadata construction errors
    }
  }

  updatePlaybackState(isPlaying: boolean): void {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      } catch {
        // Ignore
      }
    }
  }

  updatePositionState(currentTime: number, duration: number, playbackRate = 1): void {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      if (!Number.isFinite(duration) || duration <= 0) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: Math.max(0, duration),
          playbackRate: Math.max(0.5, Math.min(2.0, playbackRate)),
          position: Math.max(0, Math.min(currentTime, duration)),
        });
      } catch {
        // Ignore transient position state errors
      }
    }
  }

  syncQueueWithNative(queue: Track[], currentIndex: number): void {
    const plugin = this.nativePlugin;
    if (!plugin?.syncQueue) return;

    const items = queue
      .filter((t) => t.playbackRef && (t.playbackRef.startsWith('http') || t.playbackRef.startsWith('/')))
      .map((t) => ({
        id: t.id,
        streamUrl: t.playbackRef.startsWith('/')
          ? `${window.location.origin}${t.playbackRef}`
          : t.playbackRef,
        title: t.title,
        artist: t.artist,
        album: t.album || '',
        artwork: t.artwork || '',
      }));

    if (items.length > 0) {
      plugin.syncQueue({ items, startIndex: Math.max(0, currentIndex) }).catch(() => {});
    }
  }

  async getAudioOutputRoutes(): Promise<{
    routes: NativeAudioRoute[];
    activeDeviceName?: string;
    activeRouteType?: AudioRouteType;
  } | null> {
    try {
      const plugin = this.nativePlugin;
      if (plugin?.getAudioOutputRoutes) {
        const res = await plugin.getAudioOutputRoutes();
        if (res?.routes && res.routes.length > 0) {
          return {
            routes: res.routes,
            activeDeviceName: res.activeDeviceName,
            activeRouteType: res.activeRouteType,
          };
        }
      }

      const capAudio = window.Capacitor?.Plugins?.WaveChordAudio;
      if (capAudio?.getAudioOutputRoutes) {
        const res = await capAudio.getAudioOutputRoutes();
        if (res?.routes && res.routes.length > 0) {
          return { routes: res.routes };
        }
      }

      const syncRoutes = window.WaveChordAudio?.getAudioOutputRoutes?.();
      if (syncRoutes && syncRoutes.length > 0) {
        return { routes: syncRoutes };
      }

      if (capAudio?.getOutputDeviceName) {
        const res = await capAudio.getOutputDeviceName();
        if (res?.name && res.name.trim()) {
          return {
            routes: [
              {
                id: 'native-active',
                name: res.name.trim(),
                routeType: 'external-speaker',
                isActive: true,
              },
            ],
            activeDeviceName: res.name.trim(),
          };
        }
      }
    } catch {
      // Fall back gracefully to Web MediaDevices detection
    }
    return null;
  }

  async selectAudioOutputRoute(routeId: string): Promise<boolean> {
    try {
      const plugin = this.nativePlugin;
      if (plugin?.selectAudioOutputRoute) {
        const res = await plugin.selectAudioOutputRoute({ routeId });
        return Boolean(res?.success);
      }
      if (window.WaveChordAudio?.selectAudioOutputRoute) {
        const res = await window.WaveChordAudio.selectAudioOutputRoute(routeId);
        return Boolean(res);
      }
    } catch {
      // Ignore native failure
    }
    return false;
  }

  async promptCastPicker(): Promise<{ connected: boolean; deviceName?: string } | null> {
    try {
      const plugin = this.nativePlugin;
      if (plugin?.promptCastPicker) {
        const res = await plugin.promptCastPicker();
        return { connected: Boolean(res?.connected), deviceName: res?.deviceName };
      }
      if (window.WaveChordAudio?.promptCastPicker) {
        const res = await window.WaveChordAudio.promptCastPicker();
        return { connected: Boolean(res?.connected), deviceName: res?.deviceName };
      }
    } catch {
      // Fall back to W3C Remote Playback
    }
    return null;
  }

  subscribeAudioRouteChanges(listener: () => void): () => void {
    const cleanups: Array<() => void> = [];
    const plugin = this.nativePlugin;
    if (plugin?.addListener) {
      plugin
        .addListener('audioRouteChanged', () => listener())
        .then((handle) => cleanups.push(() => handle.remove()))
        .catch(() => {});
      plugin
        .addListener('audioDevicesChanged', () => listener())
        .then((handle) => cleanups.push(() => handle.remove()))
        .catch(() => {});
    }

    const onWindowEvent = () => listener();
    if (typeof window !== 'undefined') {
      window.addEventListener('wavechord:audio-route-changed', onWindowEvent);
      cleanups.push(() => window.removeEventListener('wavechord:audio-route-changed', onWindowEvent));
    }

    return () => {
      for (const fn of cleanups) {
        try {
          fn();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }
}

export const androidAudioBridge = new WaveChordAndroidAudioBridge();
