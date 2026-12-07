import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AlbumSummary,
  ArtistSummary,
  LyricsProviderId,
  Playlist,
  Track,
  UserPreferences,
} from '../types/music';
import { DEFAULT_LYRICS_PROVIDER_ORDER, normalizeLyricsProviderOrder } from './lyricsProviders';
import { DEFAULT_AUDIO_SOURCE_ORDER } from './audioSources';

export interface StoredAudioFile {
  id: string;
  track: Track;
  blob: Blob;
  sizeBytes: number;
  addedAt: number;
  kind: 'local' | 'offline';
}

export interface StoredCustomLyrics {
  trackId: string;
  lrcText: string;
  updatedAt: number;
}

export interface PersistedQueueState {
  id: 'current';
  queue: Track[];
  currentIndex: number;
  currentTime: number;
  volume: number;
  shuffle: boolean;
  repeatMode: 'off' | 'queue' | 'track';
  playbackSpeed: number;
}

interface WaveChordDB extends DBSchema {
  audioFiles: {
    key: string;
    value: StoredAudioFile;
    indexes: { 'by-kind': string };
  };
  customLyrics: {
    key: string;
    value: StoredCustomLyrics;
  };
  playlists: {
    key: string;
    value: Playlist;
  };
  likedTracks: {
    key: string;
    value: { id: string; track: Track; addedAt: number };
  };
  savedAlbums: {
    key: string;
    value: { id: string; album: AlbumSummary; savedAt: number };
  };
  favoriteArtists: {
    key: string;
    value: { id: string; artist: ArtistSummary; savedAt: number };
  };
  history: {
    key: string;
    value: { id: string; track: Track; playedAt: number };
  };
  kv: {
    key: string;
    value: { key: string; data: unknown };
  };
}

let dbPromise: Promise<IDBPDatabase<WaveChordDB>> | null = null;

function getDb(): Promise<IDBPDatabase<WaveChordDB>> {
  if (!dbPromise) {
    dbPromise = openDB<WaveChordDB>('wavechord-db-v1', 1, {
      upgrade(db) {
        const audioStore = db.createObjectStore('audioFiles', { keyPath: 'id' });
        audioStore.createIndex('by-kind', 'kind');
        db.createObjectStore('customLyrics', { keyPath: 'trackId' });
        db.createObjectStore('playlists', { keyPath: 'id' });
        db.createObjectStore('likedTracks', { keyPath: 'id' });
        db.createObjectStore('savedAlbums', { keyPath: 'id' });
        db.createObjectStore('favoriteArtists', { keyPath: 'id' });
        db.createObjectStore('history', { keyPath: 'id' });
        db.createObjectStore('kv', { keyPath: 'key' });
      },
    });
  }
  return dbPromise;
}

export interface ListeningStats {
  totalActiveSeconds: number;
  countedPlays: number;
  trackStats: Record<string, { track: Track; plays: number; activeSeconds: number }>;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  accentColor: 'amber',
  glassIntensity: 'balanced',
  blurIntensity: 20,
  dynamicArtworkColors: true,
  audioQuality: 'high',
  crossfadeSeconds: 3,
  gaplessPlayback: true,
  preferredLanguages: ['Telugu', 'Hindi', 'English', 'Tamil'],
  explicitFilter: false,
  eqEnabled: false,
  eqPreset: 'Flat',
  eqBands: [0, 0, 0, 0, 0],
  bassBoost: 0,
  cloudSyncEnabled: true,
  reduceMotion: false,
  lyricsOffsetMs: 0,
  hideLyricsPreview: false,
  romanizedLyrics: false,
  musicRegion: 'Worldwide',
  lyricsAutoSelect: true,
  lyricsSourceOrder: DEFAULT_LYRICS_PROVIDER_ORDER,
  disabledLyricsProviders: [],
  audioSourceOrder: DEFAULT_AUDIO_SOURCE_ORDER,
  disabledAudioSources: [],
  customAudioAddons: [],
  webdavSources: [],
  sourceConfigs: {},
};

export async function loadPreferences(): Promise<UserPreferences> {
  const db = await getDb();
  const row = await db.get('kv', 'preferences');
  if (!row || typeof row.data !== 'object' || !row.data) {
    return DEFAULT_PREFERENCES;
  }
  const merged = { ...DEFAULT_PREFERENCES, ...(row.data as Partial<UserPreferences>) };
  merged.lyricsSourceOrder = normalizeLyricsProviderOrder(merged.lyricsSourceOrder);
  merged.disabledLyricsProviders = Array.isArray(merged.disabledLyricsProviders)
    ? merged.disabledLyricsProviders
    : [];
  if (typeof merged.lyricsAutoSelect !== 'boolean') {
    merged.lyricsAutoSelect = true;
  }
  const rawOrder =
    Array.isArray(merged.audioSourceOrder) && merged.audioSourceOrder.length > 0
      ? merged.audioSourceOrder.filter((id) => id !== 'smb')
      : [...DEFAULT_AUDIO_SOURCE_ORDER];
  for (const builtinId of DEFAULT_AUDIO_SOURCE_ORDER) {
    if (!rawOrder.includes(builtinId)) {
      if (builtinId === 'spotify') {
        const localIdx = rawOrder.indexOf('local');
        rawOrder.splice(localIdx >= 0 ? localIdx + 1 : 0, 0, 'spotify');
      } else {
        rawOrder.push(builtinId);
      }
    }
  }
  merged.audioSourceOrder = rawOrder;
  merged.disabledAudioSources = Array.isArray(merged.disabledAudioSources)
    ? merged.disabledAudioSources.filter((id) => id !== 'smb')
    : [];
  merged.customAudioAddons = Array.isArray(merged.customAudioAddons)
    ? merged.customAudioAddons
    : [];
  merged.webdavSources = Array.isArray(merged.webdavSources)
    ? merged.webdavSources
    : [];
  merged.sourceConfigs =
    merged.sourceConfigs && typeof merged.sourceConfigs === 'object'
      ? merged.sourceConfigs
      : {};
  return merged;
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key: 'preferences', data: prefs });
}

export async function loadQueueState(): Promise<PersistedQueueState | null> {
  const db = await getDb();
  const row = await db.get('kv', 'queueState');
  return (row?.data as PersistedQueueState) || null;
}

export async function saveQueueState(state: PersistedQueueState): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key: 'queueState', data: state });
}

export async function loadRecentSearches(): Promise<string[]> {
  const db = await getDb();
  const row = await db.get('kv', 'recentSearches');
  return Array.isArray(row?.data) ? (row.data as string[]) : [];
}

export async function saveRecentSearches(searches: string[]): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key: 'recentSearches', data: searches.slice(0, 12) });
}

// Local & Offline Audio Files
export async function saveAudioFile(record: StoredAudioFile): Promise<void> {
  const db = await getDb();
  await db.put('audioFiles', record);
}

export async function getAudioFile(id: string): Promise<StoredAudioFile | undefined> {
  const db = await getDb();
  return db.get('audioFiles', id);
}

export async function listAudioFiles(kind?: 'local' | 'offline'): Promise<StoredAudioFile[]> {
  const db = await getDb();
  if (kind) {
    return db.getAllFromIndex('audioFiles', 'by-kind', kind);
  }
  return db.getAll('audioFiles');
}

export async function deleteAudioFile(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('audioFiles', id);
}

export async function getStorageStats(): Promise<{
  localCount: number;
  offlineCount: number;
  totalBytes: number;
  quotaBytes?: number;
  usageBytes?: number;
}> {
  const all = await listAudioFiles();
  let localCount = 0;
  let offlineCount = 0;
  let totalBytes = 0;
  for (const item of all) {
    totalBytes += item.sizeBytes || item.blob.size || 0;
    if (item.kind === 'local') localCount++;
    else offlineCount++;
  }
  let quotaBytes: number | undefined;
  let usageBytes: number | undefined;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      quotaBytes = est.quota;
      usageBytes = est.usage;
    } catch {
      // Ignore if unsupported
    }
  }
  return { localCount, offlineCount, totalBytes, quotaBytes, usageBytes };
}

// Custom .lrc Lyrics per Track
export async function saveCustomLyrics(trackId: string, lrcText: string): Promise<void> {
  const db = await getDb();
  await db.put('customLyrics', { trackId, lrcText, updatedAt: Date.now() });
}

export async function getCustomLyrics(trackId: string): Promise<StoredCustomLyrics | undefined> {
  const db = await getDb();
  return db.get('customLyrics', trackId);
}

// Per-song Lyrics Source Override ('auto' | LyricsProviderId)
export async function getTrackLyricsSource(trackId: string): Promise<'auto' | LyricsProviderId> {
  const db = await getDb();
  const row = await db.get('kv', `lyrics_source:${trackId}`);
  const val = row?.data;
  if (typeof val === 'string' && val.length > 0) {
    return val as 'auto' | LyricsProviderId;
  }
  return 'auto';
}

export async function saveTrackLyricsSource(
  trackId: string,
  source: 'auto' | LyricsProviderId
): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key: `lyrics_source:${trackId}`, data: source });
}

// Playlists
export async function loadPlaylists(): Promise<Playlist[]> {
  const db = await getDb();
  const rows = await db.getAll('playlists');
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  const db = await getDb();
  await db.put('playlists', playlist);
}

export async function deletePlaylistLocal(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('playlists', id);
}

// Liked Tracks
export async function loadLikedTracks(): Promise<Track[]> {
  const db = await getDb();
  const rows = await db.getAll('likedTracks');
  return rows.sort((a, b) => b.addedAt - a.addedAt).map((r) => r.track);
}

export async function setLikedTrackLocal(track: Track, liked: boolean): Promise<void> {
  const db = await getDb();
  if (liked) {
    await db.put('likedTracks', { id: track.id, track, addedAt: Date.now() });
  } else {
    await db.delete('likedTracks', track.id);
  }
}

// Saved Albums
export async function loadSavedAlbums(): Promise<AlbumSummary[]> {
  const db = await getDb();
  const rows = await db.getAll('savedAlbums');
  return rows.sort((a, b) => b.savedAt - a.savedAt).map((r) => r.album);
}

export async function setSavedAlbumLocal(album: AlbumSummary, saved: boolean): Promise<void> {
  const db = await getDb();
  if (saved) {
    await db.put('savedAlbums', { id: album.id, album, savedAt: Date.now() });
  } else {
    await db.delete('savedAlbums', album.id);
  }
}

// Favorite Artists
export async function loadFavoriteArtists(): Promise<ArtistSummary[]> {
  const db = await getDb();
  const rows = await db.getAll('favoriteArtists');
  return rows.sort((a, b) => b.savedAt - a.savedAt).map((r) => r.artist);
}

export async function setFavoriteArtistLocal(artist: ArtistSummary, saved: boolean): Promise<void> {
  const db = await getDb();
  if (saved) {
    await db.put('favoriteArtists', { id: artist.id, artist, savedAt: Date.now() });
  } else {
    await db.delete('favoriteArtists', artist.id);
  }
}

// Listening History
export async function loadHistory(): Promise<{ track: Track; playedAt: number }[]> {
  const db = await getDb();
  const rows = await db.getAll('history');
  return rows.sort((a, b) => b.playedAt - a.playedAt).map((r) => ({ track: r.track, playedAt: r.playedAt }));
}

export async function recordHistoryLocal(track: Track): Promise<void> {
  const db = await getDb();
  await db.put('history', { id: track.id, track, playedAt: Date.now() });
}

export async function clearHistoryLocal(): Promise<void> {
  const db = await getDb();
  await db.clear('history');
}

export const EMPTY_LISTENING_STATS: ListeningStats = {
  totalActiveSeconds: 0,
  countedPlays: 0,
  trackStats: {},
};

export async function loadListeningStats(): Promise<ListeningStats> {
  const db = await getDb();
  const row = await db.get('kv', 'listeningStats');
  if (!row || typeof row.data !== 'object' || !row.data) {
    return EMPTY_LISTENING_STATS;
  }
  const parsed = row.data as Partial<ListeningStats>;
  return {
    totalActiveSeconds: Math.max(0, Number(parsed.totalActiveSeconds) || 0),
    countedPlays: Math.max(0, Number(parsed.countedPlays) || 0),
    trackStats: parsed.trackStats && typeof parsed.trackStats === 'object' ? parsed.trackStats : {},
  };
}

export async function recordActivePlaybackDelta(
  track: Track,
  deltaSeconds: number,
  incrementPlayCount: boolean
): Promise<ListeningStats> {
  const current = await loadListeningStats();
  const safeDelta = Math.max(0, Math.min(30, deltaSeconds));
  const prevEntry = current.trackStats[track.id] || { track, plays: 0, activeSeconds: 0 };
  const next: ListeningStats = {
    totalActiveSeconds: current.totalActiveSeconds + safeDelta,
    countedPlays: current.countedPlays + (incrementPlayCount ? 1 : 0),
    trackStats: {
      ...current.trackStats,
      [track.id]: {
        track,
        plays: prevEntry.plays + (incrementPlayCount ? 1 : 0),
        activeSeconds: prevEntry.activeSeconds + safeDelta,
      },
    },
  };
  const db = await getDb();
  await db.put('kv', { key: 'listeningStats', data: next });
  return next;
}

export async function resetListeningStatsLocal(): Promise<void> {
  const db = await getDb();
  await db.put('kv', { key: 'listeningStats', data: EMPTY_LISTENING_STATS });
}
