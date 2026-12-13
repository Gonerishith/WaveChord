import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Track } from '../types/music';
import { classifyTrackForMusicOnly } from './musicFilter';
import { clearArtworkPaletteCache, getArtworkPaletteCacheCount } from './colorExtract';
import { clearNowPlayingThemeCache, getNowPlayingThemeCacheCount } from './nowPlayingTheme';
import {
  androidAudioBridge,
  type NativeCachedSongRecord,
  type NativeCacheClearResult,
  type NativeCacheEvictionResult,
  type NativeStorageCacheStats,
} from './androidAudioBridge';

// ---------------------------------------------------------------------------
// Constants & Formatting Helpers
// ---------------------------------------------------------------------------

export const MB = 1024 * 1024;
export const GB = 1024 * 1024 * 1024;

export const DEFAULT_SONG_CACHE_LIMIT_BYTES = 1 * GB; // 1 GB default
export const MIN_SONG_CACHE_LIMIT_BYTES = 256 * MB; // 256 MB minimum
export const MAX_SONG_CACHE_LIMIT_BYTES = 8 * GB; // 8 GB maximum
export const SONG_CACHE_STEP_BYTES = 256 * MB; // 256 MB increments

export const WAVECHORD_SONG_CACHE_DB_NAME = 'wavechord-media-cache-v1';
export const WAVECHORD_SONG_CACHE_STORE = 'songCache';
export const WAVECHORD_IMAGE_CACHE_NAME = 'wavechord-image-cache-v1';

// Maximum size of disposable web image cache (kept bounded automatically)
const MAX_WEB_IMAGE_CACHE_ENTRIES = 260;

// Supported streaming music sources eligible for the Cached Songs folder
const SUPPORTED_CACHED_MUSIC_PROVIDERS = new Set<string>([
  'youtube',
  'saavn',
  'audius',
  'jamendo',
  'archive',
  'internetarchive',
  'itunes',
  'deezer',
  'spotify',
  'soundcloud',
  'tidal',
  'navidrome',
]);

export function normalizeSongCacheLimitBytes(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_SONG_CACHE_LIMIT_BYTES;
  const clamped = Math.max(MIN_SONG_CACHE_LIMIT_BYTES, Math.min(MAX_SONG_CACHE_LIMIT_BYTES, num));
  return Math.round(clamped / SONG_CACHE_STEP_BYTES) * SONG_CACHE_STEP_BYTES;
}

export function formatStorageLimit(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe >= GB) {
    const gbVal = safe / GB;
    return Number.isInteger(gbVal) ? `${gbVal} GB` : `${parseFloat(gbVal.toFixed(2))} GB`;
  }
  const mbVal = Math.round(safe / MB);
  return `${mbVal} MB`;
}

export function formatStorageSize(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe === 0) return '0 B';
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < MB) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < GB) return `${(safe / MB).toFixed(1)} MB`;
  return `${(safe / GB).toFixed(2)} GB`;
}

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface CachedSongMetadata {
  trackId: string;
  track: Track;
  sourceProvider: Track['provider'];
  mimeType: string;
  sizeBytes: number;
  expectedBytes?: number;
  complete: boolean;
  cachedAt: number;
  lastAccessedAt: number;
  streamUrl?: string;
  storageOrigin: 'web' | 'android';
  localFileUri?: string;
}

export interface StoredCachedSongRecord extends CachedSongMetadata {
  blob?: Blob;
}

export interface MediaCacheStats {
  songCacheBytes: number;
  songCacheCount: number;
  playableSongCacheCount: number;
  imageCacheBytes: number;
  imageCacheCount: number;
  inMemoryImageCacheCount: number;
  storageBackend: 'web' | 'android-hybrid';
}

export interface CacheEvictionResult {
  evictedTrackIds: string[];
  evictedCount: number;
  freedBytes: number;
  remainingBytes: number;
  errors: string[];
}

export interface CacheClearResult {
  clearedCount: number;
  freedBytes: number;
  remainingBytes: number;
  failedCount: number;
  errors: string[];
  partialFailure: boolean;
}

// ---------------------------------------------------------------------------
// Pluggable Backends (Real Browser IndexedDB + Cache Storage, injectable for tests)
// ---------------------------------------------------------------------------

export interface SongCacheBackend {
  get(trackId: string): Promise<StoredCachedSongRecord | null>;
  getAll(): Promise<StoredCachedSongRecord[]>;
  put(record: StoredCachedSongRecord): Promise<void>;
  delete(trackId: string): Promise<void>;
}

export interface ImageCacheBackend {
  getStats(): Promise<{ bytes: number; count: number }>;
  put?(url: string, response: Response): Promise<boolean>;
  clear(): Promise<{ clearedCount: number; freedBytes: number; remainingBytes: number; failedCount: number; errors: string[] }>;
}

export interface NativeCacheBridgeAdapter {
  isAvailable(): boolean;
  getStorageCacheStats(): Promise<NativeStorageCacheStats | null>;
  getCachedSongs(): Promise<NativeCachedSongRecord[] | null>;
  setSongCacheLimit(limitBytes: number): Promise<NativeCacheEvictionResult | null>;
  setShowCachedSongsFolder(enabled: boolean): Promise<boolean>;
  clearSongCache(): Promise<NativeCacheClearResult | null>;
  clearImageCache(): Promise<NativeCacheClearResult | null>;
  removeCachedSong(trackId: string): Promise<{ removed: boolean; freedBytes: number } | null>;
}

interface MediaCacheDBSchema extends DBSchema {
  [WAVECHORD_SONG_CACHE_STORE]: {
    key: string;
    value: StoredCachedSongRecord;
    indexes: {
      'by-lastAccessedAt': number;
      'by-provider': string;
    };
  };
}

class IndexedDbSongCacheBackend implements SongCacheBackend {
  private dbPromise: Promise<IDBPDatabase<MediaCacheDBSchema>> | null = null;

  private async getDb(): Promise<IDBPDatabase<MediaCacheDBSchema> | null> {
    if (typeof indexedDB === 'undefined') return null;
    if (!this.dbPromise) {
      this.dbPromise = openDB<MediaCacheDBSchema>(WAVECHORD_SONG_CACHE_DB_NAME, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(WAVECHORD_SONG_CACHE_STORE)) {
            const store = db.createObjectStore(WAVECHORD_SONG_CACHE_STORE, {
              keyPath: 'trackId',
            });
            store.createIndex('by-lastAccessedAt', 'lastAccessedAt');
            store.createIndex('by-provider', 'sourceProvider');
          }
        },
      });
    }
    try {
      return await this.dbPromise;
    } catch {
      this.dbPromise = null;
      return null;
    }
  }

  async get(trackId: string): Promise<StoredCachedSongRecord | null> {
    const db = await this.getDb();
    if (!db) return null;
    return (await db.get(WAVECHORD_SONG_CACHE_STORE, trackId)) ?? null;
  }

  async getAll(): Promise<StoredCachedSongRecord[]> {
    const db = await this.getDb();
    if (!db) return [];
    return await db.getAll(WAVECHORD_SONG_CACHE_STORE);
  }

  async put(record: StoredCachedSongRecord): Promise<void> {
    const db = await this.getDb();
    if (!db) throw new Error('IndexedDB song cache is unavailable on this device.');
    await db.put(WAVECHORD_SONG_CACHE_STORE, record);
  }

  async delete(trackId: string): Promise<void> {
    const db = await this.getDb();
    if (!db) return;
    await db.delete(WAVECHORD_SONG_CACHE_STORE, trackId);
  }
}

function isDisposableImageCacheBucketName(name: string): boolean {
  return (
    name === WAVECHORD_IMAGE_CACHE_NAME ||
    name.startsWith('wavechord-image-cache-') ||
    name.startsWith('wavechord-artwork-cache-')
  );
}

async function measureResponseBytes(response: Response): Promise<number> {
  const headerLen = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(headerLen) && headerLen > 0) {
    return headerLen;
  }
  try {
    const blob = await response.clone().blob();
    return blob.size || 0;
  } catch {
    return 0;
  }
}

class CacheStorageImageCacheBackend implements ImageCacheBackend {
  private isSupported(): boolean {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
  }

  private async getDisposableCacheNames(): Promise<string[]> {
    if (!this.isSupported()) return [];
    try {
      const names = await caches.keys();
      return names.filter(isDisposableImageCacheBucketName);
    } catch {
      return [];
    }
  }

  async getStats(): Promise<{ bytes: number; count: number }> {
    const names = await this.getDisposableCacheNames();
    let bytes = 0;
    let count = 0;
    for (const name of names) {
      try {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          count++;
          try {
            const res = await cache.match(req);
            if (res) {
              bytes += await measureResponseBytes(res);
            }
          } catch {
            // Skip unreadable entry without breaking stats
          }
        }
      } catch {
        // Skip unreadable bucket
      }
    }
    return { bytes, count };
  }

  async put(url: string, response: Response): Promise<boolean> {
    if (!this.isSupported() || !url) return false;
    try {
      const cache = await caches.open(WAVECHORD_IMAGE_CACHE_NAME);
      const keys = await cache.keys();
      if (keys.length >= MAX_WEB_IMAGE_CACHE_ENTRIES) {
        const overflow = keys.length - MAX_WEB_IMAGE_CACHE_ENTRIES + 1;
        for (let i = 0; i < overflow; i++) {
          await cache.delete(keys[i]).catch(() => {});
        }
      }
      await cache.put(url, response);
      return true;
    } catch {
      return false;
    }
  }

  async clear(): Promise<{
    clearedCount: number;
    freedBytes: number;
    remainingBytes: number;
    failedCount: number;
    errors: string[];
  }> {
    const names = await this.getDisposableCacheNames();
    let clearedCount = 0;
    let freedBytes = 0;
    let remainingBytes = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const name of names) {
      try {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          let entryBytes = 0;
          try {
            const res = await cache.match(req);
            if (res) entryBytes = await measureResponseBytes(res);
          } catch {
            // Ignore size read error
          }
          try {
            const deleted = await cache.delete(req);
            if (deleted) {
              clearedCount++;
              freedBytes += entryBytes;
            } else {
              failedCount++;
              remainingBytes += entryBytes;
              errors.push(`Could not remove cached image entry (${req.url.slice(0, 64)})`);
            }
          } catch (err) {
            failedCount++;
            remainingBytes += entryBytes;
            errors.push(err instanceof Error ? err.message : 'Failed to delete cached image entry');
          }
        }
        // Only remove empty cache bucket
        const leftover = await cache.keys();
        if (leftover.length === 0) {
          await caches.delete(name).catch(() => {});
        }
      } catch (err) {
        failedCount++;
        errors.push(err instanceof Error ? err.message : `Failed to clear image cache bucket ${name}`);
      }
    }

    return { clearedCount, freedBytes, remainingBytes, failedCount, errors };
  }
}

const defaultNativeBridgeAdapter: NativeCacheBridgeAdapter = {
  isAvailable: () => androidAudioBridge.isNativeAndroidMedia3Available(),
  getStorageCacheStats: () => androidAudioBridge.getStorageCacheStatsNative(),
  getCachedSongs: () => androidAudioBridge.getCachedSongsNative(),
  setSongCacheLimit: (limitBytes) => androidAudioBridge.setSongCacheLimitNative(limitBytes),
  setShowCachedSongsFolder: (enabled) => androidAudioBridge.setShowCachedSongsFolderNative(enabled),
  clearSongCache: () => androidAudioBridge.clearSongCacheNative(),
  clearImageCache: () => androidAudioBridge.clearImageCacheNative(),
  removeCachedSong: (trackId) => androidAudioBridge.removeCachedSongNative(trackId),
};

// ---------------------------------------------------------------------------
// Eligibility & Integrity Validation
// ---------------------------------------------------------------------------

/**
 * Checks whether a Track is eligible to be stored in the disposable song cache
 * and surfaced in the "Cached Songs" Library folder.
 *
 * Rules:
 * - Includes real music tracks from supported sources (YouTube Music, JioSaavn, etc.).
 * - Excludes ordinary YouTube videos, Shorts, podcasts, visible-video-only embeds,
 *   unverified UGC/general YouTube videos, and local device files.
 */
export function isTrackEligibleForSongCache(track: Track | null | undefined): boolean {
  if (!track || !track.id || !track.title?.trim()) return false;
  if (track.provider === 'local') return false;
  if (!SUPPORTED_CACHED_MUSIC_PROVIDERS.has(track.provider)) return false;

  if (track.provider === 'youtube') {
    // Exclude Shorts, podcasts, explicit non-music, and ordinary visible YouTube videos
    if (track.isShort === true) return false;
    if (track.musicVideoType === 'PODCAST_EPISODE') return false;
    if (track.musicVerified === false) return false;
    if (track.capabilities?.requiresVisibleVideo === true) return false;
    if (track.playbackStatus === 'official-video' && track.musicVideoType !== 'ATV') {
      return false;
    }
    if (track.musicVideoType === 'UGC' && track.musicVerified !== true) {
      return false;
    }
    // Reuse WaveChord's authoritative music-only classifier
    const classification = classifyTrackForMusicOnly(track, 'library');
    if (!classification.allowed) return false;
  }

  return true;
}

/**
 * Validates that a cached song entry is complete, non-empty, playable audio,
 * and passes music-only eligibility checks (never surfacing incomplete/corrupt
 * cache entries or ordinary YouTube videos).
 */
export function isCachedEntryPlayableMusic(record: StoredCachedSongRecord | null | undefined): boolean {
  if (!record || !record.trackId || !record.track) return false;
  if (record.complete !== true) return false;

  const actualSize = record.blob ? record.blob.size : record.sizeBytes;
  if (!Number.isFinite(actualSize) || actualSize <= 0) return false;
  if (record.sizeBytes <= 0) return false;
  if (
    typeof record.expectedBytes === 'number' &&
    record.expectedBytes > 0 &&
    actualSize < record.expectedBytes
  ) {
    return false;
  }

  // Reject HTML / JSON error pages accidentally cached as audio
  const mime = String(record.mimeType || '').toLowerCase();
  if (mime && (mime.startsWith('text/') || mime.includes('html') || mime.includes('json'))) {
    return false;
  }

  // For Web records, verify actual Blob payload exists and is non-empty
  if (record.storageOrigin === 'web' && (!record.blob || record.blob.size <= 0)) {
    return false;
  }

  return isTrackEligibleForSongCache(record.track);
}

function isAudioContentType(contentType: string | null): boolean {
  if (!contentType) return true; // Some CDNs omit content-type on binary audio streams
  const lower = contentType.toLowerCase();
  if (lower.startsWith('text/') || lower.includes('html') || lower.includes('json') || lower.includes('xml')) {
    return false;
  }
  return (
    lower.startsWith('audio/') ||
    lower.includes('mp4') ||
    lower.includes('mpeg') ||
    lower.includes('webm') ||
    lower.includes('ogg') ||
    lower.includes('flac') ||
    lower.includes('octet-stream')
  );
}

function mapNativeRecordToMetadata(rec: NativeCachedSongRecord): StoredCachedSongRecord {
  const provider = (rec.provider || 'youtube') as Track['provider'];
  const track: Track = {
    id: rec.trackId,
    title: rec.title || 'Unknown Track',
    artist: rec.artist || 'Unknown Artist',
    album: rec.album || 'Cached Songs',
    duration: Number(rec.duration || 0),
    artwork: rec.artwork || '',
    provider,
    playbackRef: rec.localFileUri || '',
    musicVideoType: rec.musicVideoType as Track['musicVideoType'],
    musicVerified: rec.musicVerified,
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: false,
      isPreviewOnly: false,
      qualityLabel: 'Cached Audio',
    },
  };
  return {
    trackId: rec.trackId,
    track,
    sourceProvider: provider,
    mimeType: rec.mimeType || 'audio/mp4',
    sizeBytes: Number(rec.sizeBytes || 0),
    complete: Boolean(rec.complete),
    cachedAt: Number(rec.cachedAt || Date.now()),
    lastAccessedAt: Number(rec.lastAccessedAt || rec.cachedAt || Date.now()),
    storageOrigin: 'android',
    localFileUri: rec.localFileUri,
  };
}

// ---------------------------------------------------------------------------
// Core MediaCacheEngine
// ---------------------------------------------------------------------------

type CacheChangeListener = () => void;
type ImageCacheVersionListener = (version: number) => void;

export interface MediaCacheEngineOptions {
  songBackend?: SongCacheBackend;
  imageBackend?: ImageCacheBackend;
  nativeBridge?: NativeCacheBridgeAdapter;
  clearInMemoryImageCaches?: () => number;
  getInMemoryImageCacheCount?: () => number;
  now?: () => number;
}

export class MediaCacheEngine {
  private songBackend: SongCacheBackend;
  private imageBackend: ImageCacheBackend;
  private nativeBridge: NativeCacheBridgeAdapter;
  private clearInMemoryImages: () => number;
  private getInMemoryImageCount: () => number;
  private now: () => number;

  private activeLimitBytes = DEFAULT_SONG_CACHE_LIMIT_BYTES;
  private imageCacheVersion = 0;
  private inflightAudioCaches = new Map<string, AbortController>();
  private inflightImageCaches = new Set<string>();
  private listeners = new Set<CacheChangeListener>();
  private imageVersionListeners = new Set<ImageCacheVersionListener>();

  constructor(options: MediaCacheEngineOptions = {}) {
    this.songBackend = options.songBackend ?? new IndexedDbSongCacheBackend();
    this.imageBackend = options.imageBackend ?? new CacheStorageImageCacheBackend();
    this.nativeBridge = options.nativeBridge ?? defaultNativeBridgeAdapter;
    this.clearInMemoryImages =
      options.clearInMemoryImageCaches ??
      (() => clearArtworkPaletteCache() + clearNowPlayingThemeCache());
    this.getInMemoryImageCount =
      options.getInMemoryImageCacheCount ??
      (() => getArtworkPaletteCacheCount() + getNowPlayingThemeCacheCount());
    this.now = options.now ?? (() => Date.now());
  }

  subscribe(listener: CacheChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeImageCacheVersion(listener: ImageCacheVersionListener): () => void {
    this.imageVersionListeners.add(listener);
    return () => {
      this.imageVersionListeners.delete(listener);
    };
  }

  getImageCacheVersion(): number {
    return this.imageCacheVersion;
  }

  getSongCacheLimitBytes(): number {
    return this.activeLimitBytes;
  }

  private emitChange(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  private emitImageVersionBump(): void {
    this.imageCacheVersion += 1;
    for (const listener of this.imageVersionListeners) {
      try {
        listener(this.imageCacheVersion);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  /**
   * Updates the active byte limit and immediately enforces LRU eviction
   * if current song cache usage exceeds the new limit.
   */
  async setSongCacheLimit(
    limitBytes: number,
    options?: { skipClampForTesting?: boolean }
  ): Promise<CacheEvictionResult> {
    const resolvedLimit = options?.skipClampForTesting
      ? Math.max(0, Math.floor(limitBytes))
      : normalizeSongCacheLimitBytes(limitBytes);
    this.activeLimitBytes = resolvedLimit;

    const webResult = await this.enforceSongCacheLimit(resolvedLimit);

    if (this.nativeBridge.isAvailable()) {
      const nativeRes = await this.nativeBridge.setSongCacheLimit(resolvedLimit);
      if (nativeRes) {
        webResult.evictedCount += nativeRes.evictedCount || 0;
        webResult.freedBytes += nativeRes.freedBytes || 0;
        webResult.remainingBytes += nativeRes.remainingBytes || 0;
        if (Array.isArray(nativeRes.errors)) {
          webResult.errors.push(...nativeRes.errors);
        }
      }
    }

    this.emitChange();
    return webResult;
  }

  async syncShowCachedSongsFolderPreference(enabled: boolean): Promise<void> {
    if (this.nativeBridge.isAvailable()) {
      await this.nativeBridge.setShowCachedSongsFolder(enabled).catch(() => {});
    }
  }

  /**
   * Stores a complete, verified audio Blob in the disposable song cache and
   * enforces the active song cache limit via LRU eviction.
   */
  async putCachedSong(params: {
    track: Track;
    blob: Blob;
    mimeType?: string;
    expectedBytes?: number;
    complete?: boolean;
    streamUrl?: string;
    limitBytes?: number;
  }): Promise<{ cached: boolean; reason?: string; eviction?: CacheEvictionResult }> {
    const { track, blob, expectedBytes, streamUrl } = params;
    const complete = params.complete !== false;
    const mimeType = params.mimeType || blob.type || 'audio/mp4';

    if (!isTrackEligibleForSongCache(track)) {
      return { cached: false, reason: 'track_not_eligible_for_music_cache' };
    }
    if (!complete || !blob || blob.size <= 0) {
      return { cached: false, reason: 'incomplete_or_empty_audio_blob' };
    }
    if (typeof expectedBytes === 'number' && expectedBytes > 0 && blob.size < expectedBytes) {
      return { cached: false, reason: 'truncated_audio_blob' };
    }
    if (!isAudioContentType(mimeType)) {
      return { cached: false, reason: 'invalid_audio_mime_type' };
    }

    const effectiveLimit =
      typeof params.limitBytes === 'number' ? Math.max(0, params.limitBytes) : this.activeLimitBytes;
    if (effectiveLimit <= 0 || blob.size > effectiveLimit) {
      return { cached: false, reason: 'exceeds_song_cache_limit' };
    }

    const timestamp = this.now();
    // Sanitize track snapshot so we never mark cached songs as explicit offline downloads
    const cleanTrack: Track = {
      ...track,
      isOfflineCached: false,
    };

    const record: StoredCachedSongRecord = {
      trackId: track.id,
      track: cleanTrack,
      sourceProvider: track.provider,
      mimeType,
      sizeBytes: blob.size,
      expectedBytes: expectedBytes ?? blob.size,
      complete: true,
      cachedAt: timestamp,
      lastAccessedAt: timestamp,
      streamUrl,
      storageOrigin: 'web',
      blob,
    };

    await this.songBackend.put(record);
    const eviction = await this.enforceSongCacheLimit(effectiveLimit, track.id);
    this.emitChange();
    return { cached: true, eviction };
  }

  /**
   * Retrieves a complete cached audio blob for instant replay/seeking and
   * updates its LRU lastAccessedAt timestamp.
   */
  async getCachedSongAudio(trackId: string): Promise<{ blob: Blob; entry: CachedSongMetadata } | null> {
    if (!trackId) return null;
    try {
      const record = await this.songBackend.get(trackId);
      if (!record || !isCachedEntryPlayableMusic(record) || !record.blob) {
        return null;
      }
      const touched: StoredCachedSongRecord = {
        ...record,
        lastAccessedAt: this.now(),
      };
      await this.songBackend.put(touched).catch(() => {});
      const { blob, ...metadata } = touched;
      return { blob: blob!, entry: metadata };
    } catch {
      return null;
    }
  }

  /**
   * Enforces the song cache byte limit using deterministic LRU eviction:
   * 1. Removes any corrupt or incomplete entries first.
   * 2. Evicts entries with the oldest `lastAccessedAt` (tie-break `cachedAt`)
   *    until total cached audio bytes <= limitBytes.
   * Never touches explicit offline downloads, playlists, or user library data.
   */
  async enforceSongCacheLimit(
    limitBytes: number = this.activeLimitBytes,
    protectedTrackId?: string
  ): Promise<CacheEvictionResult> {
    const safeLimit = Math.max(0, Math.floor(limitBytes));
    const entries = await this.songBackend.getAll();
    const evictedTrackIds: string[] = [];
    const errors: string[] = [];
    let freedBytes = 0;

    // 1. Purge any incomplete or invalid entries first
    const validEntries: StoredCachedSongRecord[] = [];
    for (const entry of entries) {
      const entryBytes = entry.blob?.size ?? entry.sizeBytes ?? 0;
      if (!entry.complete || entryBytes <= 0 || (entry.storageOrigin === 'web' && !entry.blob)) {
        try {
          await this.songBackend.delete(entry.trackId);
          evictedTrackIds.push(entry.trackId);
          freedBytes += Math.max(0, entryBytes);
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to remove incomplete cache entry ${entry.trackId}`
          );
        }
      } else {
        validEntries.push(entry);
      }
    }

    let totalBytes = validEntries.reduce((sum, e) => sum + (e.blob?.size ?? e.sizeBytes ?? 0), 0);

    if (totalBytes > safeLimit) {
      // Sort least-recently-used first (oldest lastAccessedAt, then oldest cachedAt)
      const sorted = [...validEntries].sort((a, b) => {
        if (protectedTrackId) {
          if (a.trackId === protectedTrackId && b.trackId !== protectedTrackId) return 1;
          if (b.trackId === protectedTrackId && a.trackId !== protectedTrackId) return -1;
        }
        if (a.lastAccessedAt !== b.lastAccessedAt) {
          return a.lastAccessedAt - b.lastAccessedAt;
        }
        return a.cachedAt - b.cachedAt;
      });

      for (const candidate of sorted) {
        if (totalBytes <= safeLimit) break;
        const candidateBytes = candidate.blob?.size ?? candidate.sizeBytes ?? 0;
        try {
          await this.songBackend.delete(candidate.trackId);
          evictedTrackIds.push(candidate.trackId);
          freedBytes += candidateBytes;
          totalBytes = Math.max(0, totalBytes - candidateBytes);
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Failed to evict cached song ${candidate.trackId}`
          );
        }
      }
    }

    return {
      evictedTrackIds,
      evictedCount: evictedTrackIds.length,
      freedBytes,
      remainingBytes: totalBytes,
      errors,
    };
  }

  /**
   * Lists actual complete, playable cached music entries for the Library "Cached Songs" folder.
   * Excludes ordinary YouTube videos, incomplete/corrupt entries, and local files.
   * Never marks entries as explicit offline downloads.
   */
  async getCachedSongsForLibrary(): Promise<CachedSongMetadata[]> {
    const byTrackId = new Map<string, CachedSongMetadata>();

    try {
      const webEntries = await this.songBackend.getAll();
      for (const rec of webEntries) {
        if (!isCachedEntryPlayableMusic(rec)) continue;
        const { blob: _blob, ...meta } = rec;
        byTrackId.set(meta.trackId, {
          ...meta,
          track: {
            ...meta.track,
            isOfflineCached: false,
          },
        });
      }
    } catch {
      // Fall through cleanly if IndexedDB read fails
    }

    if (this.nativeBridge.isAvailable()) {
      const nativeEntries = await this.nativeBridge.getCachedSongs();
      if (Array.isArray(nativeEntries)) {
        for (const raw of nativeEntries) {
          const mapped = mapNativeRecordToMetadata(raw);
          if (!isCachedEntryPlayableMusic(mapped)) continue;
          const existing = byTrackId.get(mapped.trackId);
          if (!existing || mapped.lastAccessedAt > existing.lastAccessedAt) {
            const { blob: _blob, ...meta } = mapped;
            byTrackId.set(meta.trackId, meta);
          }
        }
      }
    }

    return Array.from(byTrackId.values()).sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
  }

  /**
   * Checks whether a single song currently has cached audio in web or native disposable storage.
   */
  async hasCachedSong(trackId: string): Promise<boolean> {
    if (!trackId) return false;
    try {
      const existing = await this.songBackend.get(trackId);
      if (existing && isCachedEntryPlayableMusic(existing)) {
        return true;
      }
    } catch {
      // Fall through to native check
    }

    if (this.nativeBridge.isAvailable()) {
      try {
        const nativeEntries = await this.nativeBridge.getCachedSongs();
        if (Array.isArray(nativeEntries)) {
          return nativeEntries.some(
            (raw) => raw.trackId === trackId && isCachedEntryPlayableMusic(mapNativeRecordToMetadata(raw))
          );
        }
      } catch {
        // Ignore native read failure
      }
    }

    return false;
  }

  /**
   * Removes a single song from the disposable cache (without touching explicit offline downloads).
   */
  async removeCachedSong(trackId: string): Promise<{ removed: boolean; freedBytes: number }> {
    let removed = false;
    let freedBytes = 0;

    try {
      const existing = await this.songBackend.get(trackId);
      if (existing) {
        const bytes = existing.blob?.size ?? existing.sizeBytes ?? 0;
        await this.songBackend.delete(trackId);
        removed = true;
        freedBytes += bytes;
      }
    } catch {
      // Ignore web removal error if native succeeds
    }

    if (this.nativeBridge.isAvailable()) {
      const nativeRes = await this.nativeBridge.removeCachedSong(trackId);
      if (nativeRes?.removed) {
        removed = true;
        freedBytes += nativeRes.freedBytes || 0;
      }
    }

    if (removed) this.emitChange();
    return { removed, freedBytes };
  }

  /**
   * Returns accurate, real storage statistics across both disposable song cache
   * and disposable image cache (never counting explicit offline downloads or user data).
   */
  async getStats(): Promise<MediaCacheStats> {
    let songCacheBytes = 0;
    let songCacheCount = 0;
    let playableSongCacheCount = 0;

    try {
      const webEntries = await this.songBackend.getAll();
      for (const rec of webEntries) {
        const size = rec.blob?.size ?? rec.sizeBytes ?? 0;
        songCacheBytes += Math.max(0, size);
        songCacheCount += 1;
        if (isCachedEntryPlayableMusic(rec)) {
          playableSongCacheCount += 1;
        }
      }
    } catch {
      // Ignore read error
    }

    let imageCacheBytes = 0;
    let imageCacheCount = 0;
    try {
      const imgStats = await this.imageBackend.getStats();
      imageCacheBytes = Math.max(0, imgStats.bytes);
      imageCacheCount = Math.max(0, imgStats.count);
    } catch {
      // Ignore read error
    }

    let storageBackend: MediaCacheStats['storageBackend'] = 'web';
    if (this.nativeBridge.isAvailable()) {
      storageBackend = 'android-hybrid';
      const nativeStats = await this.nativeBridge.getStorageCacheStats();
      if (nativeStats) {
        songCacheBytes += Math.max(0, nativeStats.songCacheBytes || 0);
        songCacheCount += Math.max(0, nativeStats.songCacheCount || 0);
        playableSongCacheCount += Math.max(0, nativeStats.songCacheCount || 0);
        imageCacheBytes += Math.max(0, nativeStats.imageCacheBytes || 0);
        imageCacheCount += Math.max(0, nativeStats.imageCacheCount || 0);
      }
    }

    return {
      songCacheBytes,
      songCacheCount,
      playableSongCacheCount,
      imageCacheBytes,
      imageCacheCount,
      inMemoryImageCacheCount: this.getInMemoryImageCount(),
      storageBackend,
    };
  }

  /**
   * Clears ONLY disposable cached audio entries.
   * Explicitly preserves offline downloads (accountAudioFiles / filesDir/offline_audio),
   * local music, playlists, and all user library data.
   * Handles partial failures gracefully without crashing.
   */
  async clearSongCache(): Promise<CacheClearResult> {
    // Abort any in-flight background song caching so cleared space stays cleared
    for (const controller of this.inflightAudioCaches.values()) {
      try {
        controller.abort();
      } catch {
        // Ignore abort error
      }
    }
    this.inflightAudioCaches.clear();

    let clearedCount = 0;
    let freedBytes = 0;
    let remainingBytes = 0;
    let failedCount = 0;
    const errors: string[] = [];

    try {
      const entries = await this.songBackend.getAll();
      for (const entry of entries) {
        const entryBytes = Math.max(0, entry.blob?.size ?? entry.sizeBytes ?? 0);
        try {
          await this.songBackend.delete(entry.trackId);
          clearedCount += 1;
          freedBytes += entryBytes;
        } catch (err) {
          failedCount += 1;
          remainingBytes += entryBytes;
          errors.push(
            err instanceof Error
              ? err.message
              : `Failed to delete cached track ${entry.trackId}`
          );
        }
      }
    } catch (err) {
      failedCount += 1;
      errors.push(err instanceof Error ? err.message : 'Unable to read song cache entries');
    }

    if (this.nativeBridge.isAvailable()) {
      const nativeRes = await this.nativeBridge.clearSongCache();
      if (nativeRes) {
        clearedCount += nativeRes.clearedCount || 0;
        freedBytes += nativeRes.freedBytes || 0;
        remainingBytes += nativeRes.remainingBytes || 0;
        failedCount += nativeRes.failedCount || 0;
        if (Array.isArray(nativeRes.errors)) {
          errors.push(...nativeRes.errors);
        }
      }
    }

    this.emitChange();
    return {
      clearedCount,
      freedBytes,
      remainingBytes,
      failedCount,
      errors,
      partialFailure: failedCount > 0 && clearedCount > 0,
    };
  }

  /**
   * Clears ONLY disposable cached artwork and thumbnails:
   * - Disposable Cache Storage image buckets (wavechord-image-cache-v1)
   * - In-memory artwork palette & Now Playing theme caches
   * - Native Android Coil / disk image cache directories
   * Never deletes user-owned images or required offline track artwork embedded in
   * accountAudioFiles or Android filesDir.
   * Increments imageCacheVersion so visible Artwork components reload cleanly when needed.
   */
  async clearImageCache(): Promise<CacheClearResult> {
    this.inflightImageCaches.clear();

    let clearedCount = 0;
    let freedBytes = 0;
    let remainingBytes = 0;
    let failedCount = 0;
    const errors: string[] = [];

    try {
      const webImgRes = await this.imageBackend.clear();
      clearedCount += webImgRes.clearedCount;
      freedBytes += webImgRes.freedBytes;
      remainingBytes += webImgRes.remainingBytes;
      failedCount += webImgRes.failedCount;
      errors.push(...webImgRes.errors);
    } catch (err) {
      failedCount += 1;
      errors.push(err instanceof Error ? err.message : 'Unable to clear browser image cache');
    }

    try {
      const memCleared = this.clearInMemoryImages();
      clearedCount += memCleared;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Unable to clear in-memory artwork cache');
    }

    if (this.nativeBridge.isAvailable()) {
      const nativeRes = await this.nativeBridge.clearImageCache();
      if (nativeRes) {
        clearedCount += nativeRes.clearedCount || 0;
        freedBytes += nativeRes.freedBytes || 0;
        remainingBytes += nativeRes.remainingBytes || 0;
        failedCount += nativeRes.failedCount || 0;
        if (Array.isArray(nativeRes.errors)) {
          errors.push(...nativeRes.errors);
        }
      }
    }

    this.emitImageVersionBump();
    this.emitChange();
    return {
      clearedCount,
      freedBytes,
      remainingBytes,
      failedCount,
      errors,
      partialFailure: failedCount > 0 && clearedCount > 0,
    };
  }

  /**
   * Non-invasively caches a streamable music URL in the background on Web after
   * playback starts, so instant seeking/replays and the Cached Songs folder work
   * with real audio bytes without touching playback state or download manager logic.
   */
  cacheAudioStreamInBackground(track: Track, streamUrl: string): void {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
    if (!track?.id || !streamUrl) return;
    if (streamUrl.startsWith('blob:') || streamUrl.startsWith('data:')) return;
    if (!isTrackEligibleForSongCache(track)) return;
    if (this.activeLimitBytes <= 0) return;
    if (this.inflightAudioCaches.has(track.id)) return;

    const controller = new AbortController();
    this.inflightAudioCaches.set(track.id, controller);

    void (async () => {
      try {
        const existing = await this.songBackend.get(track.id);
        if (existing && isCachedEntryPlayableMusic(existing)) {
          // Already cached & complete — simply refresh LRU timestamp
          await this.songBackend
            .put({ ...existing, lastAccessedAt: this.now() })
            .catch(() => {});
          return;
        }

        const response = await fetch(streamUrl, {
          signal: controller.signal,
          credentials: streamUrl.startsWith('/') ? 'same-origin' : 'omit',
        });
        if (!response.ok || response.status === 206) return;

        const contentType = response.headers.get('content-type');
        if (!isAudioContentType(contentType)) return;

        const expectedBytes = Number(response.headers.get('content-length') || 0);
        if (expectedBytes > 0 && expectedBytes > this.activeLimitBytes) return;

        const blob = await response.blob();
        if (controller.signal.aborted || !blob || blob.size <= 0) return;
        if (expectedBytes > 0 && blob.size < expectedBytes) return;

        await this.putCachedSong({
          track,
          blob,
          mimeType: contentType || blob.type || 'audio/mp4',
          expectedBytes: expectedBytes > 0 ? expectedBytes : blob.size,
          complete: true,
          streamUrl,
        });
      } catch {
        // Never disrupt playback on background cache fetch/CORS/abort error
      } finally {
        if (this.inflightAudioCaches.get(track.id) === controller) {
          this.inflightAudioCaches.delete(track.id);
        }
      }
    })();
  }

  /**
   * Opportunistically caches a disposable remote album artwork response into
   * Cache Storage (`wavechord-image-cache-v1`). Never caches data: or blob: URLs
   * (offline/user artwork).
   */
  cacheArtworkUrlInBackground(url?: string): void {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
    if (!url || !this.imageBackend.put) return;
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/api/img')) return;
    if (this.inflightImageCaches.has(url)) return;

    this.inflightImageCaches.add(url);
    void (async () => {
      try {
        const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!response.ok) return;
        const ct = (response.headers.get('content-type') || '').toLowerCase();
        if (ct && !ct.startsWith('image/')) return;
        const stored = await this.imageBackend.put?.(url, response.clone());
        if (stored) this.emitChange();
      } catch {
        // Ignore CORS or transient network errors; browser <img> handles display
      } finally {
        this.inflightImageCaches.delete(url);
      }
    })();
  }
}

export const mediaCache = new MediaCacheEngine();
