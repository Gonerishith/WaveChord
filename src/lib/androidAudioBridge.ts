import type {
  AudioHardwareCapabilities,
  AudioStreamInfo,
  AutomixPerformanceMode,
  BitPerfectMode,
  DynamicToneSpread,
  EqMode,
  OutputPrecision,
  Track,
} from '../types/music';
import type { AutomixTrackAnalysis } from './automixAnalyzer';
// Use unified getBestArtworkUrl helper for MediaSession & native queue artwork
import { getBestArtworkUrl } from './audioMetadataExport';

export type AudioRouteType =
  | 'phone-speaker'
  | 'wired-headphones'
  | 'bluetooth-earbuds'
  | 'bluetooth-headphones'
  | 'neckband'
  | 'usb-dac'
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

export interface NativeDspSettingsPayload {
  outputPrecision: OutputPrecision;
  preferUsbDac: boolean;
  bitPerfectMode: BitPerfectMode;
  loudnessNormalization: boolean;
  disableNormalizationOnSpeaker: boolean;
  loudnessGainDb?: number;
  automixEnabled: boolean;
  automixPerformance: AutomixPerformanceMode;
  skipSilenceEnabled: boolean;
  fadeOutBeforePausing: boolean;
  spatialAudioEnabled: boolean;
  eqEnabled: boolean;
  eqMode: EqMode;
  eqPreset: string;
  eqBands: number[];
  dynamicToneWarmth: number;
  dynamicToneMidrange: number;
  dynamicToneSpread: DynamicToneSpread;
  stereoBalance: number;
  bassBoost: number;
  crossfadeSeconds?: number;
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
    crossfadeSeconds?: number;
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
  stop?: () => Promise<void>;
  seekTo?: (options: { seconds: number }) => Promise<void>;
  setVolume?: (options: { volume: number }) => Promise<void>;
  setPlaybackSpeed?: (options: { speed: number }) => Promise<void>;
  setCrossfadeSeconds?: (options: { seconds: number }) => Promise<void>;
  setSleepFadeOut?: (options: { remainingMs: number; enabled: boolean }) => Promise<void>;
  setDspSettings?: (options: NativeDspSettingsPayload) => Promise<{ applied?: boolean; warning?: string }>;
  saveAudioSettings?: (options: NativeDspSettingsPayload) => Promise<{ saved?: boolean }>;
  getAudioSettings?: () => Promise<Partial<NativeDspSettingsPayload> | null>;
  getAudioHardwareCapabilities?: () => Promise<AudioHardwareCapabilities>;
  requestUsbDacPermission?: () => Promise<{ granted: boolean; deviceName?: string; reason?: string }>;
  openSystemEqualizer?: () => Promise<{ opened: boolean; audioSessionId?: number; reason?: string }>;
  analyzeTrackForAutomix?: (options: {
    trackId: string;
    streamUrl: string;
    performanceMode: AutomixPerformanceMode;
  }) => Promise<AutomixTrackAnalysis | null>;
  getAudioOutputRoutes?: () => Promise<{
    routes?: NativeAudioRoute[];
    activeDeviceName?: string;
    activeRouteType?: AudioRouteType;
  }>;
  selectAudioOutputRoute?: (options: { routeId: string }) => Promise<{ success?: boolean }>;
  promptCastPicker?: () => Promise<{ connected?: boolean; deviceName?: string }>;
  getStorageCacheStats?: () => Promise<NativeStorageCacheStats>;
  getCachedSongs?: () => Promise<{ entries?: NativeCachedSongRecord[] }>;
  setSongCacheLimit?: (options: { limitBytes: number }) => Promise<NativeCacheEvictionResult>;
  setShowCachedSongsFolder?: (options: { enabled: boolean }) => Promise<{ saved?: boolean }>;
  clearSongCache?: () => Promise<NativeCacheClearResult>;
  clearImageCache?: () => Promise<NativeCacheClearResult>;
  removeCachedSong?: (options: { trackId: string }) => Promise<{ removed?: boolean; freedBytes?: number }>;
  checkAudioPermission?: () => Promise<{ granted?: boolean; permission?: string }>;
  requestAudioPermission?: () => Promise<{ granted?: boolean; permission?: string }>;
  scanDeviceAudio?: () => Promise<{
    permissionGranted?: boolean;
    tracks?: NativeLocalTrackRecord[];
    reason?: string;
  }>;
  pickAudioFolder?: () => Promise<{
    cancelled?: boolean;
    folderPath?: string;
    tracks?: NativeLocalTrackRecord[];
  }>;
  addListener?: (
    eventName: string,
    listenerFunc: (data: Record<string, unknown>) => void
  ) => Promise<{ remove: () => void }>;
}

export interface NativeLocalTrackRecord {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  durationSec: number;
  playbackRef: string;
  codec?: string;
  bitrateKbps?: number;
  qualityLabel?: string;
  folderPath?: string;
  folderName?: string;
}

interface CapacitorReplayPlugin {
  saveReplayPosterToGallery?: (options: {
    base64Png: string;
    filename: string;
  }) => Promise<{ saved?: boolean; filename?: string; uri?: string }>;
  shareReplayPosterImage?: (options: {
    base64Png: string;
    filename: string;
    title?: string;
    text?: string;
  }) => Promise<{ shared?: boolean; filename?: string; uri?: string }>;
}

export interface NativeStorageCacheStats {
  songCacheBytes: number;
  songCacheCount: number;
  imageCacheBytes: number;
  imageCacheCount: number;
  songCacheLimitBytes?: number;
  showCachedSongsFolder?: boolean;
}

export interface NativeCachedSongRecord {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  duration?: number;
  provider: string;
  musicVideoType?: string;
  musicVerified?: boolean;
  sizeBytes: number;
  mimeType?: string;
  complete: boolean;
  cachedAt: number;
  lastAccessedAt: number;
  localFileUri?: string;
}

export interface NativeCacheEvictionResult {
  evictedCount: number;
  freedBytes: number;
  remainingBytes: number;
  errors?: string[];
}

export interface NativeCacheClearResult {
  clearedCount: number;
  freedBytes: number;
  remainingBytes: number;
  failedCount: number;
  errors?: string[];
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
        WaveChordReplay?: CapacitorReplayPlugin;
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
  onNativePlayStateChange?: (isPlaying: boolean) => void;
  onNativeError?: (message: string) => void;
  onHardwareChanged?: () => void;
}

/**
 * Android-ready Media3 / ExoPlayer & Web MediaSession bridge.
 *
 * - On Android APK (Capacitor + WaveChordMediaService): delegates playback,
 *   background audio, AudioTrack/AAudio DSP, USB DAC exclusive routing, lock-screen
 *   controls, AutoMix multi-threaded analysis, and DataStore persistence to Kotlin Media3.
 * - On Web: synchronizes with standard `navigator.mediaSession`.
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

  isNativeAndroidReplayAvailable(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean(
      window.Capacitor?.isNativePlatform?.() &&
        window.Capacitor?.getPlatform?.() === 'android' &&
        window.Capacitor?.Plugins?.WaveChordReplay
    );
  }

  private get nativeReplayPlugin(): CapacitorReplayPlugin | undefined {
    if (!this.isNativeAndroidReplayAvailable()) return undefined;
    return window.Capacitor?.Plugins?.WaveChordReplay;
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
          if (typeof data.isPlaying === 'boolean') {
            this.handlers?.onNativePlayStateChange?.(data.isPlaying);
          }
        })
        .catch(() => {});
      plugin
        .addListener?.('playerStatus', (data) => {
          if (data.isEnded === true) {
            this.handlers?.onNativeEnded?.();
          }
          if (typeof data.error === 'string' && data.error) {
            this.handlers?.onNativeError?.(data.error);
          }
        })
        .catch(() => {});
      plugin
        .addListener?.('audioRouteChanged', () => {
          this.handlers?.onHardwareChanged?.();
        })
        .catch(() => {});
      plugin
        .addListener?.('audioDevicesChanged', () => {
          this.handlers?.onHardwareChanged?.();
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

  async loadAndPlayNative(options: {
    trackId: string;
    streamUrl: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    durationSeconds: number;
    startTimeSeconds?: number;
    crossfadeSeconds?: number;
    autoplay?: boolean;
  }): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.loadAndPlay) return false;
    await plugin.loadAndPlay(options);
    return true;
  }

  async playNative(): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.play) return false;
    await plugin.play();
    return true;
  }

  async pauseNative(): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.pause) return false;
    await plugin.pause();
    return true;
  }

  async stopNative(): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.stop) return false;
    await plugin.stop();
    return true;
  }

  async seekNative(seconds: number): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.seekTo) return false;
    await plugin.seekTo({ seconds });
    return true;
  }

  async setVolumeNative(volume: number): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.setVolume) return false;
    await plugin.setVolume({ volume });
    return true;
  }

  async setPlaybackSpeedNative(speed: number): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.setPlaybackSpeed) return false;
    await plugin.setPlaybackSpeed({ speed });
    return true;
  }

  async setCrossfadeNative(seconds: number): Promise<void> {
    const plugin = this.nativePlugin;
    if (!plugin?.setCrossfadeSeconds) return;
    await plugin.setCrossfadeSeconds({ seconds }).catch(() => {});
  }

  async setSleepFadeOutNative(remainingMs: number, enabled: boolean): Promise<void> {
    const plugin = this.nativePlugin;
    if (!plugin?.setSleepFadeOut) return;
    await plugin.setSleepFadeOut({ remainingMs, enabled }).catch(() => {});
  }

  async setDspSettings(settings: NativeDspSettingsPayload): Promise<{ applied: boolean; warning?: string }> {
    const plugin = this.nativePlugin;
    if (!plugin) return { applied: false };
    try {
      const res = await plugin.setDspSettings?.(settings);
      await plugin.saveAudioSettings?.(settings);
      return { applied: Boolean(res?.applied ?? true), warning: res?.warning };
    } catch {
      return { applied: false };
    }
  }

  async loadNativeAudioSettings(): Promise<Partial<NativeDspSettingsPayload> | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.getAudioSettings) return null;
    try {
      return await plugin.getAudioSettings();
    } catch {
      return null;
    }
  }

  async getAudioHardwareCapabilities(): Promise<AudioHardwareCapabilities | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.getAudioHardwareCapabilities) return null;
    try {
      return await plugin.getAudioHardwareCapabilities();
    } catch {
      return null;
    }
  }

  async requestUsbDacPermission(): Promise<{ granted: boolean; deviceName?: string; reason?: string }> {
    const plugin = this.nativePlugin;
    if (!plugin?.requestUsbDacPermission) {
      return { granted: false, reason: 'USB DAC permission control is only available on Android.' };
    }
    try {
      return await plugin.requestUsbDacPermission();
    } catch (err) {
      return { granted: false, reason: err instanceof Error ? err.message : 'Unable to request USB permission.' };
    }
  }

  async openSystemEqualizer(): Promise<{ opened: boolean; reason?: string }> {
    const plugin = this.nativePlugin;
    if (!plugin?.openSystemEqualizer) {
      return {
        opened: false,
        reason: 'System equalizer panel is only supported on Android devices.',
      };
    }
    try {
      return await plugin.openSystemEqualizer();
    } catch {
      return {
        opened: false,
        reason: 'No compatible system equalizer panel was found on this device.',
      };
    }
  }

  async analyzeTrackNativeForAutomix(
    trackId: string,
    streamUrl: string,
    performanceMode: AutomixPerformanceMode
  ): Promise<AutomixTrackAnalysis | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.analyzeTrackForAutomix) return null;
    try {
      return await plugin.analyzeTrackForAutomix({ trackId, streamUrl, performanceMode });
    } catch {
      return null;
    }
  }

  async getStorageCacheStatsNative(): Promise<NativeStorageCacheStats | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.getStorageCacheStats) return null;
    try {
      return await plugin.getStorageCacheStats();
    } catch {
      return null;
    }
  }

  async getCachedSongsNative(): Promise<NativeCachedSongRecord[] | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.getCachedSongs) return null;
    try {
      const res = await plugin.getCachedSongs();
      return Array.isArray(res?.entries) ? res.entries : [];
    } catch {
      return null;
    }
  }

  async setSongCacheLimitNative(limitBytes: number): Promise<NativeCacheEvictionResult | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.setSongCacheLimit) return null;
    try {
      return await plugin.setSongCacheLimit({ limitBytes });
    } catch {
      return null;
    }
  }

  async setShowCachedSongsFolderNative(enabled: boolean): Promise<boolean> {
    const plugin = this.nativePlugin;
    if (!plugin?.setShowCachedSongsFolder) return false;
    try {
      const res = await plugin.setShowCachedSongsFolder({ enabled });
      return Boolean(res?.saved ?? true);
    } catch {
      return false;
    }
  }

  async clearSongCacheNative(): Promise<NativeCacheClearResult | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.clearSongCache) return null;
    try {
      return await plugin.clearSongCache();
    } catch {
      return null;
    }
  }

  async clearImageCacheNative(): Promise<NativeCacheClearResult | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.clearImageCache) return null;
    try {
      return await plugin.clearImageCache();
    } catch {
      return null;
    }
  }

  async removeCachedSongNative(trackId: string): Promise<{ removed: boolean; freedBytes: number } | null> {
    const plugin = this.nativePlugin;
    if (!plugin?.removeCachedSong) return null;
    try {
      const res = await plugin.removeCachedSong({ trackId });
      return {
        removed: Boolean(res?.removed),
        freedBytes: Number(res?.freedBytes || 0),
      };
    } catch {
      return null;
    }
  }

  async saveReplayPosterToGalleryNative(options: {
    base64Png: string;
    filename: string;
  }): Promise<{ saved: boolean; filename?: string; uri?: string }> {
    const plugin = this.nativeReplayPlugin;
    if (!plugin?.saveReplayPosterToGallery) {
      throw new Error('Native Android gallery bridge is unavailable.');
    }
    const res = await plugin.saveReplayPosterToGallery(options);
    return {
      saved: Boolean(res?.saved ?? true),
      filename: res?.filename,
      uri: res?.uri,
    };
  }

  async shareReplayPosterImageNative(options: {
    base64Png: string;
    filename: string;
    title?: string;
    text?: string;
  }): Promise<{ shared: boolean; filename?: string; uri?: string }> {
    const plugin = this.nativeReplayPlugin;
    if (!plugin?.shareReplayPosterImage) {
      throw new Error('Native Android share bridge is unavailable.');
    }
    const res = await plugin.shareReplayPosterImage(options);
    return {
      shared: Boolean(res?.shared ?? true),
      filename: res?.filename,
      uri: res?.uri,
    };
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

      const resolvedArtwork = getBestArtworkUrl(track);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: albumTitle,
        artwork: resolvedArtwork
          ? [
              { src: resolvedArtwork, sizes: '512x512', type: 'image/jpeg' },
              { src: resolvedArtwork, sizes: '256x256', type: 'image/jpeg' },
            ]
          : [{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }],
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
        artwork: getBestArtworkUrl(t),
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

  async checkNativeAudioPermission(): Promise<{ supported: boolean; granted: boolean }> {
    const plugin = this.nativePlugin;
    if (!plugin?.checkAudioPermission) return { supported: false, granted: false };
    try {
      const res = await plugin.checkAudioPermission();
      return { supported: true, granted: Boolean(res?.granted) };
    } catch {
      return { supported: true, granted: false };
    }
  }

  async requestNativeAudioPermission(): Promise<{ supported: boolean; granted: boolean }> {
    const plugin = this.nativePlugin;
    if (!plugin?.requestAudioPermission) return { supported: false, granted: false };
    try {
      const res = await plugin.requestAudioPermission();
      return { supported: true, granted: Boolean(res?.granted) };
    } catch {
      return { supported: true, granted: false };
    }
  }

  async scanNativeDeviceAudio(): Promise<{
    supported: boolean;
    permissionGranted: boolean;
    tracks: NativeLocalTrackRecord[];
    reason?: string;
  }> {
    const plugin = this.nativePlugin;
    if (!plugin?.scanDeviceAudio) {
      return { supported: false, permissionGranted: false, tracks: [] };
    }
    try {
      const res = await plugin.scanDeviceAudio();
      return {
        supported: true,
        permissionGranted: Boolean(res?.permissionGranted),
        tracks: Array.isArray(res?.tracks) ? res.tracks : [],
        reason: res?.reason,
      };
    } catch (err) {
      return {
        supported: true,
        permissionGranted: false,
        tracks: [],
        reason: err instanceof Error ? err.message : 'Unable to scan device audio.',
      };
    }
  }

  async pickNativeAudioFolder(): Promise<{
    supported: boolean;
    cancelled: boolean;
    folderPath?: string;
    tracks: NativeLocalTrackRecord[];
  }> {
    const plugin = this.nativePlugin;
    if (!plugin?.pickAudioFolder) {
      return { supported: false, cancelled: true, tracks: [] };
    }
    try {
      const res = await plugin.pickAudioFolder();
      return {
        supported: true,
        cancelled: Boolean(res?.cancelled),
        folderPath: res?.folderPath,
        tracks: Array.isArray(res?.tracks) ? res.tracks : [],
      };
    } catch {
      return { supported: true, cancelled: true, tracks: [] };
    }
  }
}

export const androidAudioBridge = new WaveChordAndroidAudioBridge();
