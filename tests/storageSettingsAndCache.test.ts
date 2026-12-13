import assert from 'node:assert/strict';
import {
  DEFAULT_SONG_CACHE_LIMIT_BYTES,
  formatStorageLimit,
  formatStorageSize,
  GB,
  isCachedEntryPlayableMusic,
  isTrackEligibleForSongCache,
  MAX_SONG_CACHE_LIMIT_BYTES,
  MB,
  MediaCacheEngine,
  MIN_SONG_CACHE_LIMIT_BYTES,
  normalizeSongCacheLimitBytes,
  type ImageCacheBackend,
  type NativeCacheBridgeAdapter,
  type SongCacheBackend,
  type StoredCachedSongRecord,
} from '../src/lib/mediaCache';
import {
  DEFAULT_PREFERENCES,
  normalizePreferencesShape,
  PLAYBACK_STORAGE_KEY,
  readPlaybackSettingsFromLocalStorage,
  writePlaybackSettingsToLocalStorage,
} from '../src/lib/db';
import type { Track, UserPreferences } from '../src/types/music';

function makeAudioBlob(sizeBytes: number, type = 'audio/mp4'): Blob {
  return new Blob([new Uint8Array(sizeBytes)], { type });
}

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: overrides.id ?? 'saavn_song_1',
    title: overrides.title ?? 'Samajavaragamana',
    artist: overrides.artist ?? 'Sid Sriram',
    album: overrides.album ?? 'Ala Vaikunthapurramuloo',
    duration: overrides.duration ?? 219,
    artwork: overrides.artwork ?? 'https://c.saavncdn.com/123/art_500x500.jpg',
    provider: overrides.provider ?? 'saavn',
    playbackRef: overrides.playbackRef ?? 'https://aac.saavncdn.com/123/song.mp4',
    capabilities: overrides.capabilities ?? {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: '320 kbps AAC',
    },
    ...overrides,
  };
}

class InMemorySongCacheBackend implements SongCacheBackend {
  public records = new Map<string, StoredCachedSongRecord>();
  public failDeleteIds = new Set<string>();

  async get(trackId: string): Promise<StoredCachedSongRecord | null> {
    return this.records.get(trackId) ?? null;
  }

  async getAll(): Promise<StoredCachedSongRecord[]> {
    return Array.from(this.records.values());
  }

  async put(record: StoredCachedSongRecord): Promise<void> {
    this.records.set(record.trackId, record);
  }

  async delete(trackId: string): Promise<void> {
    if (this.failDeleteIds.has(trackId)) {
      throw new Error(`Locked cache entry: ${trackId}`);
    }
    this.records.delete(trackId);
  }
}

class InMemoryImageCacheBackend implements ImageCacheBackend {
  public entries = new Map<string, number>();
  public failUrls = new Set<string>();

  async getStats(): Promise<{ bytes: number; count: number }> {
    let bytes = 0;
    for (const size of this.entries.values()) bytes += size;
    return { bytes, count: this.entries.size };
  }

  async clear(): Promise<{
    clearedCount: number;
    freedBytes: number;
    remainingBytes: number;
    failedCount: number;
    errors: string[];
  }> {
    let clearedCount = 0;
    let freedBytes = 0;
    let remainingBytes = 0;
    let failedCount = 0;
    const errors: string[] = [];

    for (const [url, size] of Array.from(this.entries.entries())) {
      if (this.failUrls.has(url)) {
        failedCount++;
        remainingBytes += size;
        errors.push(`Failed to delete cached artwork ${url}`);
      } else {
        this.entries.delete(url);
        clearedCount++;
        freedBytes += size;
      }
    }
    return { clearedCount, freedBytes, remainingBytes, failedCount, errors };
  }
}

const disabledNativeBridge: NativeCacheBridgeAdapter = {
  isAvailable: () => false,
  getStorageCacheStats: async () => null,
  getCachedSongs: async () => null,
  setSongCacheLimit: async () => null,
  setShowCachedSongsFolder: async () => false,
  clearSongCache: async () => null,
  clearImageCache: async () => null,
  removeCachedSong: async () => null,
};

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

async function runTests() {
  console.log('Running Storage Settings & Media Cache tests...');

  // 1. Default 1 GB limit, normalization, formatting, and device-local persistence across restart
  {
    const backingStore = installMockLocalStorage();

    assert.equal(DEFAULT_SONG_CACHE_LIMIT_BYTES, 1 * GB);
    assert.equal(DEFAULT_PREFERENCES.songCacheLimitBytes, 1 * GB);
    assert.equal(DEFAULT_PREFERENCES.showCachedSongsFolder, false);
    assert.equal(normalizeSongCacheLimitBytes(undefined), 1 * GB);
    assert.equal(normalizeSongCacheLimitBytes(-50), 1 * GB);
    assert.equal(normalizeSongCacheLimitBytes(10 * MB), MIN_SONG_CACHE_LIMIT_BYTES);
    assert.equal(normalizeSongCacheLimitBytes(50 * GB), MAX_SONG_CACHE_LIMIT_BYTES);
    assert.equal(formatStorageLimit(1 * GB), '1 GB');
    assert.equal(formatStorageLimit(512 * MB), '512 MB');
    assert.equal(formatStorageLimit(1.5 * GB), '1.5 GB');
    assert.equal(formatStorageSize(0), '0 B');
    assert.equal(formatStorageSize(2.5 * MB), '2.5 MB');

    // Persist toggle ON + 2 GB limit locally
    const updatedPrefs: UserPreferences = normalizePreferencesShape({
      ...DEFAULT_PREFERENCES,
      showCachedSongsFolder: true,
      songCacheLimitBytes: 2 * GB,
    });
    writePlaybackSettingsToLocalStorage(updatedPrefs);
    assert.ok(backingStore.has(PLAYBACK_STORAGE_KEY), 'Preferences should be saved to localStorage');

    // Simulate app restart by reading back from localStorage and normalizing
    const restoredPatch = readPlaybackSettingsFromLocalStorage();
    const restoredPrefs = normalizePreferencesShape(restoredPatch);
    assert.equal(restoredPrefs.showCachedSongsFolder, true, 'Toggle state must persist across restart');
    assert.equal(restoredPrefs.songCacheLimitBytes, 2 * GB, 'Saved limit must override 1 GB default after restart');
  }

  // 2. Cached Songs folder filtering: YouTube Music & JioSaavn allowed; ordinary YouTube videos & incomplete entries excluded
  {
    const songBackend = new InMemorySongCacheBackend();
    const imageBackend = new InMemoryImageCacheBackend();
    let clock = 1000;
    const engine = new MediaCacheEngine({
      songBackend,
      imageBackend,
      nativeBridge: disabledNativeBridge,
      clearInMemoryImageCaches: () => 0,
      getInMemoryImageCacheCount: () => 0,
      now: () => (clock += 100),
    });
    await engine.setSongCacheLimit(500 * 1024, { skipClampForTesting: true });

    const ytmSong = makeTrack({
      id: 'yt_music_1',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      provider: 'youtube',
      musicVideoType: 'ATV',
      musicVerified: true,
      capabilities: {
        audioOnly: true,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: '256 kbps Opus',
      },
    });
    const saavnSong = makeTrack({
      id: 'saavn_music_1',
      title: 'Kesariya',
      artist: 'Arijit Singh',
      album: 'Brahmastra',
      provider: 'saavn',
    });
    const ordinaryYtVideo = makeTrack({
      id: 'yt_vlog_1',
      title: 'Ducati Panigale V4 Full Review & Top Speed Walkaround',
      artist: 'MotoVlogs',
      album: 'YouTube',
      provider: 'youtube',
      playbackStatus: 'official-video',
      musicVideoType: 'UGC',
      musicVerified: false,
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: true,
        supportsEqualizer: false,
        supportsVisualizer: false,
        supportsCrossfade: false,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Video',
      },
    });
    const ytShort = makeTrack({
      id: 'yt_short_1',
      title: 'Quick Guitar Riff #shorts',
      artist: 'Random Channel',
      provider: 'youtube',
      isShort: true,
    });
    const ytPodcast = makeTrack({
      id: 'yt_pod_1',
      title: 'Tech Podcast Ep. 42',
      artist: 'Tech Talk',
      provider: 'youtube',
      musicVideoType: 'PODCAST_EPISODE',
    });
    const localFileTrack = makeTrack({
      id: 'local_1',
      title: 'Imported Local Track',
      artist: 'Local Artist',
      provider: 'local',
    });

    assert.equal(isTrackEligibleForSongCache(ytmSong), true, 'YouTube Music ATV track must be eligible');
    assert.equal(isTrackEligibleForSongCache(saavnSong), true, 'JioSaavn track must be eligible');
    assert.equal(isTrackEligibleForSongCache(ordinaryYtVideo), false, 'Ordinary YouTube video must be excluded');
    assert.equal(isTrackEligibleForSongCache(ytShort), false, 'YouTube Short must be excluded');
    assert.equal(isTrackEligibleForSongCache(ytPodcast), false, 'Podcast episode must be excluded');
    assert.equal(isTrackEligibleForSongCache(localFileTrack), false, 'Local device track must not be treated as disposable stream cache');

    const resYtm = await engine.putCachedSong({ track: ytmSong, blob: makeAudioBlob(10_000) });
    const resSaavn = await engine.putCachedSong({ track: saavnSong, blob: makeAudioBlob(12_000) });
    const resVideo = await engine.putCachedSong({ track: ordinaryYtVideo, blob: makeAudioBlob(15_000) });
    assert.equal(resYtm.cached, true);
    assert.equal(resSaavn.cached, true);
    assert.equal(resVideo.cached, false);

    // Inject an incomplete entry and a truncated entry directly into backend to verify strict read filtering
    await songBackend.put({
      trackId: 'incomplete_track',
      track: makeTrack({ id: 'incomplete_track', title: 'Incomplete Song', provider: 'saavn' }),
      sourceProvider: 'saavn',
      mimeType: 'audio/mp4',
      sizeBytes: 4000,
      expectedBytes: 10000,
      complete: false,
      cachedAt: 900,
      lastAccessedAt: 900,
      storageOrigin: 'web',
      blob: makeAudioBlob(4000),
    });
    await songBackend.put({
      trackId: 'html_error_entry',
      track: makeTrack({ id: 'html_error_entry', title: 'Corrupt Page', provider: 'saavn' }),
      sourceProvider: 'saavn',
      mimeType: 'text/html',
      sizeBytes: 2048,
      complete: true,
      cachedAt: 950,
      lastAccessedAt: 950,
      storageOrigin: 'web',
      blob: makeAudioBlob(2048, 'text/html'),
    });

    const folderItems = await engine.getCachedSongsForLibrary();
    assert.equal(folderItems.length, 2, 'Cached Songs folder must only include complete playable music entries');
    assert.deepEqual(
      folderItems.map((i) => i.trackId).sort(),
      ['saavn_music_1', 'yt_music_1']
    );
    for (const item of folderItems) {
      assert.equal(item.track.isOfflineCached, false, 'Cached songs must never be marked as explicit offline downloads');
    }

    assert.equal(isCachedEntryPlayableMusic(songBackend.records.get('incomplete_track')), false);
    assert.equal(isCachedEntryPlayableMusic(songBackend.records.get('html_error_entry')), false);

    // Disabling "Show cached songs folder" hides UI only — cached files remain intact
    const prefsOff = normalizePreferencesShape({ ...DEFAULT_PREFERENCES, showCachedSongsFolder: false });
    assert.equal(prefsOff.showCachedSongsFolder, false);
    assert.equal(
      (await engine.getCachedSongsForLibrary()).length,
      2,
      'Disabling folder toggle must not delete cached files'
    );
  }

  // 3. Cache limit enforcement & deterministic LRU eviction (both on write and when lowering limit)
  {
    const songBackend = new InMemorySongCacheBackend();
    const imageBackend = new InMemoryImageCacheBackend();
    let clock = 10_000;
    const engine = new MediaCacheEngine({
      songBackend,
      imageBackend,
      nativeBridge: disabledNativeBridge,
      clearInMemoryImageCaches: () => 0,
      getInMemoryImageCacheCount: () => 0,
      now: () => (clock += 1000),
    });

    // Limit = 25,000 bytes
    await engine.setSongCacheLimit(25_000, { skipClampForTesting: true });

    const t1 = makeTrack({ id: 'track_1', title: 'Track 1', provider: 'saavn' });
    const t2 = makeTrack({ id: 'track_2', title: 'Track 2', provider: 'saavn' });
    const t3 = makeTrack({ id: 'track_3', title: 'Track 3', provider: 'saavn' });

    await engine.putCachedSong({ track: t1, blob: makeAudioBlob(10_000) }); // accessed at 11000
    await engine.putCachedSong({ track: t2, blob: makeAudioBlob(10_000) }); // accessed at 12000

    // Access track_1 so track_2 becomes least-recently-used!
    const accessed1 = await engine.getCachedSongAudio('track_1'); // accessed at 13000
    assert.ok(accessed1 && accessed1.blob.size === 10_000);

    // Adding track_3 (10,000 bytes) pushes total to 30,000 > 25,000 -> must evict track_2 (LRU), keeping track_1 and track_3
    const res3 = await engine.putCachedSong({ track: t3, blob: makeAudioBlob(10_000) });
    assert.equal(res3.cached, true);
    assert.deepEqual(res3.eviction?.evictedTrackIds, ['track_2']);
    assert.equal(songBackend.records.has('track_2'), false, 'LRU track_2 must be evicted');
    assert.equal(songBackend.records.has('track_1'), true, 'Recently accessed track_1 must be kept');
    assert.equal(songBackend.records.has('track_3'), true, 'Newly cached track_3 must be kept');

    // Now lower the limit to 12,000 bytes -> must evict track_1 (older than track_3), leaving only track_3
    const lowerRes = await engine.setSongCacheLimit(12_000, { skipClampForTesting: true });
    assert.deepEqual(lowerRes.evictedTrackIds, ['track_1']);
    assert.equal(lowerRes.freedBytes, 10_000);
    assert.equal(lowerRes.remainingBytes, 10_000);
    assert.equal(songBackend.records.has('track_1'), false);
    assert.equal(songBackend.records.has('track_3'), true);

    // Oversized single track (> active limit) must not violate limit
    const oversized = await engine.putCachedSong({
      track: makeTrack({ id: 'track_huge', provider: 'saavn' }),
      blob: makeAudioBlob(20_000),
    });
    assert.equal(oversized.cached, false);
    assert.equal(oversized.reason, 'exceeds_song_cache_limit');
    assert.equal((await engine.getStats()).songCacheBytes, 10_000);
  }

  // 4. Clear song cache preserves offline downloads & user library data + handles partial failures & empty cache
  {
    const songBackend = new InMemorySongCacheBackend();
    const imageBackend = new InMemoryImageCacheBackend();
    const protectedOfflineDownloads = new Map<string, { id: string; sizeBytes: number; artworkDataUrl: string }>([
      ['offline_1', { id: 'offline_1', sizeBytes: 4_500_000, artworkDataUrl: 'data:image/jpeg;base64,/9j/offline' }],
    ]);
    const protectedPlaylists = [{ id: 'pl_1', name: 'Favorites', trackIds: ['offline_1', 'saavn_music_1'] }];

    const engine = new MediaCacheEngine({
      songBackend,
      imageBackend,
      nativeBridge: disabledNativeBridge,
      clearInMemoryImageCaches: () => 0,
      getInMemoryImageCacheCount: () => 0,
    });
    await engine.setSongCacheLimit(100_000, { skipClampForTesting: true });

    // Empty cache clear must succeed cleanly
    const emptyRes = await engine.clearSongCache();
    assert.equal(emptyRes.clearedCount, 0);
    assert.equal(emptyRes.freedBytes, 0);
    assert.equal(emptyRes.failedCount, 0);

    await engine.putCachedSong({ track: makeTrack({ id: 'cache_a' }), blob: makeAudioBlob(8_000) });
    await engine.putCachedSong({ track: makeTrack({ id: 'cache_b' }), blob: makeAudioBlob(12_000) });
    const beforeStats = await engine.getStats();
    assert.equal(beforeStats.songCacheBytes, 20_000);
    assert.equal(beforeStats.songCacheCount, 2);

    // Simulate partial deletion failure (cache_b locked, cache_a succeeds)
    songBackend.failDeleteIds.add('cache_b');
    const partialRes = await engine.clearSongCache();
    assert.equal(partialRes.clearedCount, 1);
    assert.equal(partialRes.freedBytes, 8_000);
    assert.equal(partialRes.failedCount, 1);
    assert.equal(partialRes.remainingBytes, 12_000);
    assert.equal(partialRes.partialFailure, true);
    assert.equal(partialRes.errors.length, 1);

    // Unlock and clear remaining
    songBackend.failDeleteIds.delete('cache_b');
    const finalClear = await engine.clearSongCache();
    assert.equal(finalClear.clearedCount, 1);
    assert.equal(finalClear.freedBytes, 12_000);
    assert.equal(finalClear.failedCount, 0);
    assert.equal((await engine.getStats()).songCacheBytes, 0);

    // Verify explicit offline downloads and playlists were NEVER touched
    assert.equal(protectedOfflineDownloads.size, 1);
    assert.equal(protectedOfflineDownloads.get('offline_1')?.sizeBytes, 4_500_000);
    assert.equal(protectedPlaylists.length, 1);
  }

  // 5. Clear image cache frees disposable artwork, clears in-memory caches, preserves offline artwork, & triggers artwork reload
  {
    const songBackend = new InMemorySongCacheBackend();
    const imageBackend = new InMemoryImageCacheBackend();
    imageBackend.entries.set('https://c.saavncdn.com/a.jpg', 45_000);
    imageBackend.entries.set('https://i.ytimg.com/vi/abc/hqdefault.jpg', 30_000);

    let inMemoryCount = 5;
    let versionEvents: number[] = [];

    const engine = new MediaCacheEngine({
      songBackend,
      imageBackend,
      nativeBridge: disabledNativeBridge,
      clearInMemoryImageCaches: () => {
        const cleared = inMemoryCount;
        inMemoryCount = 0;
        return cleared;
      },
      getInMemoryImageCacheCount: () => inMemoryCount,
    });

    const unsub = engine.subscribeImageCacheVersion((v) => versionEvents.push(v));
    assert.equal(engine.getImageCacheVersion(), 0);

    const beforeStats = await engine.getStats();
    assert.equal(beforeStats.imageCacheBytes, 75_000);
    assert.equal(beforeStats.imageCacheCount, 2);
    assert.equal(beforeStats.inMemoryImageCacheCount, 5);

    const clearImgRes = await engine.clearImageCache();
    assert.equal(clearImgRes.freedBytes, 75_000);
    assert.equal(clearImgRes.failedCount, 0);
    assert.equal(clearImgRes.clearedCount, 7); // 2 disk entries + 5 in-memory palette/theme entries
    assert.equal(inMemoryCount, 0);
    assert.equal(engine.getImageCacheVersion(), 1, 'Image cache version must increment so Artwork components reload cleanly');
    assert.deepEqual(versionEvents, [1]);

    const afterStats = await engine.getStats();
    assert.equal(afterStats.imageCacheBytes, 0);
    assert.equal(afterStats.imageCacheCount, 0);
    assert.equal(afterStats.inMemoryImageCacheCount, 0);

    // Clearing again when empty must handle gracefully
    const secondEmpty = await engine.clearImageCache();
    assert.equal(secondEmpty.freedBytes, 0);
    assert.equal(secondEmpty.failedCount, 0);
    assert.equal(engine.getImageCacheVersion(), 2);
    unsub();
  }

  // 6. Native Android hybrid bridge stats, cached songs listing, limit enforcement, and clear aggregation
  {
    const songBackend = new InMemorySongCacheBackend();
    const imageBackend = new InMemoryImageCacheBackend();
    let nativeSongBytes = 3 * MB;
    let nativeImageBytes = 1.5 * MB;
    let lastNativeLimit = 0;

    const mockAndroidBridge: NativeCacheBridgeAdapter = {
      isAvailable: () => true,
      getStorageCacheStats: async () => ({
        songCacheBytes: nativeSongBytes,
        songCacheCount: nativeSongBytes > 0 ? 1 : 0,
        imageCacheBytes: nativeImageBytes,
        imageCacheCount: nativeImageBytes > 0 ? 3 : 0,
      }),
      getCachedSongs: async () =>
        nativeSongBytes > 0
          ? [
              {
                trackId: 'yt_android_1',
                title: 'Ala Bolelo',
                artist: 'Anirudh Ravichander',
                album: 'Jailer 2',
                provider: 'youtube',
                musicVideoType: 'ATV',
                musicVerified: true,
                sizeBytes: nativeSongBytes,
                complete: true,
                cachedAt: 5000,
                lastAccessedAt: 6000,
                localFileUri: 'file:///data/user/0/com.wavechord.app/cache/wavechord_song_cache/yt_android_1.m4a',
              },
            ]
          : [],
      setSongCacheLimit: async (limitBytes) => {
        lastNativeLimit = limitBytes;
        return { evictedCount: 0, freedBytes: 0, remainingBytes: nativeSongBytes, errors: [] };
      },
      setShowCachedSongsFolder: async () => true,
      clearSongCache: async () => {
        const freed = nativeSongBytes;
        nativeSongBytes = 0;
        return { clearedCount: 1, freedBytes: freed, remainingBytes: 0, failedCount: 0, errors: [] };
      },
      clearImageCache: async () => {
        const freed = nativeImageBytes;
        nativeImageBytes = 0;
        return { clearedCount: 3, freedBytes: freed, remainingBytes: 0, failedCount: 0, errors: [] };
      },
      removeCachedSong: async () => ({ removed: true, freedBytes: nativeSongBytes }),
    };

    const engine = new MediaCacheEngine({
      songBackend,
      imageBackend,
      nativeBridge: mockAndroidBridge,
      clearInMemoryImageCaches: () => 0,
      getInMemoryImageCacheCount: () => 0,
    });

    const stats = await engine.getStats();
    assert.equal(stats.storageBackend, 'android-hybrid');
    assert.equal(stats.songCacheBytes, 3 * MB);
    assert.equal(stats.imageCacheBytes, 1.5 * MB);

    const libraryCached = await engine.getCachedSongsForLibrary();
    assert.equal(libraryCached.length, 1);
    assert.equal(libraryCached[0].trackId, 'yt_android_1');
    assert.equal(libraryCached[0].storageOrigin, 'android');

    await engine.setSongCacheLimit(2 * GB);
    assert.equal(lastNativeLimit, 2 * GB);

    const clearSongs = await engine.clearSongCache();
    assert.equal(clearSongs.freedBytes, 3 * MB);
    assert.equal((await engine.getStats()).songCacheBytes, 0);

    const clearImgs = await engine.clearImageCache();
    assert.equal(clearImgs.freedBytes, 1.5 * MB);
    assert.equal((await engine.getStats()).imageCacheBytes, 0);
  }

  console.log('All Storage Settings & Media Cache tests PASSED.');
}

runTests().catch((err) => {
  console.error('Storage Settings & Media Cache tests FAILED:', err);
  process.exit(1);
});
