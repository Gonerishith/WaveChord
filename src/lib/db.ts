import { Preferences } from '@capacitor/preferences';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AlbumSummary,
  ArtistSummary,
  AudioCodec,
  DownloadQualityTier,
  DownloadTaskItem,
  HistoryEntry,
  LyricsPayload,
  LyricsProviderId,
  Playlist,
  Track,
  UserPreferences,
  YouTubeMusicLibrarySync,
  YouTubeMusicPlaylistDetail,
} from '../types/music';
import { DEFAULT_LYRICS_PROVIDER_ORDER, normalizeLyricsProviderOrder } from './lyricsProviders';
import { DEFAULT_AUDIO_SOURCE_ORDER } from './audioSources';
import { clampBandDb, EQ_PRESETS, migrateLegacyEqBands } from './audioPresets';
import {
  DEFAULT_SONG_CACHE_LIMIT_BYTES,
  normalizeSongCacheLimitBytes,
} from './mediaCache';
import { isValidAccentKey, normalizeAccentKey, readPersistedAccentKey } from './accentColors';
// Preserve extracted videoId on playlist tracks when loading or persisting playlists
import { ensureTrackPreservesVideoId } from './audioMetadataExport';

export interface StoredAudioFile {
  id: string;
  track: Track;
  blob: Blob;
  sizeBytes: number;
  addedAt: number;
  kind: 'local' | 'offline';
  mimeType?: string;
  artworkBlob?: Blob;
  artworkDataUrl?: string;
  artworkBytes?: number;
  lyricsPayload?: LyricsPayload;
  lyricsBytes?: number;
  downloadQuality?: DownloadQualityTier;
  actualQualityLabel?: string;
  actualCodec?: AudioCodec;
  actualBitrateKbps?: number;
  isLossless?: boolean;
  resolvedTrackTitle?: string;
  resolvedTrackArtist?: string;
  resolvedTrackAlbum?: string;
  resolvedTrackDuration?: number;
  resolvedSourceId?: string;
  resolvedProvider?: string;
}

export interface StoredCustomLyrics {
  trackId: string;
  lrcText: string;
  updatedAt: number;
  lyricsPayload?: LyricsPayload;
  isOfflineCached?: boolean;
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
  autoplay?: boolean;
}

export interface DailyListeningBucket {
  dateKey: string;
  totalActiveSeconds: number;
  countedPlays: number;
  trackStats: Record<string, { track: Track; plays: number; activeSeconds: number }>;
  hourlySeconds?: Record<string, number>;
}

export interface ListeningStats {
  totalActiveSeconds: number;
  countedPlays: number;
  trackStats: Record<string, { track: Track; plays: number; activeSeconds: number }>;
  dailyStats?: Record<string, DailyListeningBucket>;
  hourlySeconds?: Record<string, number>;
}

interface ScopedAudioFileRecord extends StoredAudioFile {
  storageKey: string;
  ownerUid: string;
}

interface ScopedCustomLyricsRecord extends StoredCustomLyrics {
  storageKey: string;
  ownerUid: string;
}

interface ScopedLikedTrackRecord {
  storageKey: string;
  ownerUid: string;
  id: string;
  track: Track;
  addedAt: number;
}

interface ScopedSavedAlbumRecord {
  storageKey: string;
  ownerUid: string;
  id: string;
  album: AlbumSummary;
  savedAt: number;
}

interface ScopedFavoriteArtistRecord {
  storageKey: string;
  ownerUid: string;
  id: string;
  artist: ArtistSummary;
  savedAt: number;
}

interface ScopedHistoryRecord {
  storageKey: string;
  ownerUid: string;
  id: string;
  track: Track;
  playedAt: number;
}

export interface LegacyRecoveryCounts {
  playlists: number;
  likedTracks: number;
  savedAlbums: number;
  favoriteArtists: number;
  history: number;
  recentSearches: number;
  audioFiles: number;
  customLyrics: number;
  hasListeningStats: boolean;
  hasQueueState: boolean;
}

export interface LegacyRecoveryRecord {
  id: 'legacy_v1_archive';
  capturedAt: number;
  counts: LegacyRecoveryCounts;
  totalItems: number;
  preservedPrefsPlaylists: Playlist[];
  preservedGuestKvPlaylists: Playlist[];
  preservedRecentSearches: string[];
  preservedListeningStats: ListeningStats | null;
  preservedQueueState: PersistedQueueState | null;
  preservedTrackLyricsSources: Record<string, 'auto' | LyricsProviderId>;
  importedByUids: Record<string, number>;
}

export interface LegacyRecoverySummary {
  hasLegacyData: boolean;
  counts: LegacyRecoveryCounts;
  totalItems: number;
  capturedAt: number | null;
  importedForCurrentAccount: boolean;
}

interface WaveChordDB extends DBSchema {
  // Legacy v1 un-scoped stores — preserved intact (NEVER deleted or overwritten by v2 writes)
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

  // Phase 4A v2 strict UID-namespaced personal stores
  accountAudioFiles: {
    key: string;
    value: ScopedAudioFileRecord;
    indexes: {
      'by-owner': string;
      'by-owner-kind': [string, string];
    };
  };
  accountCustomLyrics: {
    key: string;
    value: ScopedCustomLyricsRecord;
    indexes: { 'by-owner': string };
  };
  accountLikedTracks: {
    key: string;
    value: ScopedLikedTrackRecord;
    indexes: { 'by-owner': string };
  };
  accountSavedAlbums: {
    key: string;
    value: ScopedSavedAlbumRecord;
    indexes: { 'by-owner': string };
  };
  accountFavoriteArtists: {
    key: string;
    value: ScopedFavoriteArtistRecord;
    indexes: { 'by-owner': string };
  };
  accountHistory: {
    key: string;
    value: ScopedHistoryRecord;
    indexes: { 'by-owner': string };
  };
  legacyRecovery: {
    key: string;
    value: LegacyRecoveryRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<WaveChordDB>> | null = null;
let legacyVaultChecked = false;

function getDb(): Promise<IDBPDatabase<WaveChordDB>> {
  if (!dbPromise) {
    dbPromise = openDB<WaveChordDB>('wavechord-db-v1', 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const audioStore = db.createObjectStore('audioFiles', { keyPath: 'id' });
          audioStore.createIndex('by-kind', 'kind');
          db.createObjectStore('customLyrics', { keyPath: 'trackId' });
          db.createObjectStore('playlists', { keyPath: 'id' });
          db.createObjectStore('likedTracks', { keyPath: 'id' });
          db.createObjectStore('savedAlbums', { keyPath: 'id' });
          db.createObjectStore('favoriteArtists', { keyPath: 'id' });
          db.createObjectStore('history', { keyPath: 'id' });
          db.createObjectStore('kv', { keyPath: 'key' });
        }

        if (oldVersion < 2) {
          if (!db.objectStoreNames.contains('accountAudioFiles')) {
            const store = db.createObjectStore('accountAudioFiles', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
            store.createIndex('by-owner-kind', ['ownerUid', 'kind']);
          }
          if (!db.objectStoreNames.contains('accountCustomLyrics')) {
            const store = db.createObjectStore('accountCustomLyrics', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
          }
          if (!db.objectStoreNames.contains('accountLikedTracks')) {
            const store = db.createObjectStore('accountLikedTracks', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
          }
          if (!db.objectStoreNames.contains('accountSavedAlbums')) {
            const store = db.createObjectStore('accountSavedAlbums', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
          }
          if (!db.objectStoreNames.contains('accountFavoriteArtists')) {
            const store = db.createObjectStore('accountFavoriteArtists', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
          }
          if (!db.objectStoreNames.contains('accountHistory')) {
            const store = db.createObjectStore('accountHistory', { keyPath: 'storageKey' });
            store.createIndex('by-owner', 'ownerUid');
          }
          if (!db.objectStoreNames.contains('legacyRecovery')) {
            db.createObjectStore('legacyRecovery', { keyPath: 'id' });
          }
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Normalizes a verified Firebase Auth UID for device-local storage namespacing.
 * Rejects empty, guest, default, or anonymous identifiers so personal data
 * can never fall back to a shared global bucket.
 */
export function normalizeVerifiedUid(ownerUid?: string | null): string | null {
  const raw = String(ownerUid || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === 'guest' || lower === 'default' || lower === 'anonymous' || lower === 'shared') {
    return null;
  }
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return clean.length > 0 ? clean : null;
}

function sanitizeProfileKey(profileId?: string | null): string {
  const clean = String(profileId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return clean || 'default';
}

function makeScopedRecordKey(uid: string, itemId: string): string {
  return `${uid}::${itemId}`;
}

function makeScopedKvKey(uid: string, suffix: string): string {
  return `u:${uid}:${suffix}`;
}

/**
 * Preference keys that belong to an individual signed-in account rather than
 * being shared across accounts on the device. Device-specific preferences
 * (theme, accent, EQ, audio quality, glass blur, sources, etc.) remain shared.
 */
export const ACCOUNT_SCOPED_PREF_KEYS: ReadonlyArray<keyof UserPreferences> = [
  'cloudSyncEnabled',
  'ytMusicLibrarySyncEnabled',
  'ytMusicSelectedPageId',
  'ytMusicPremiumAudio',
  'listenBrainzEnabled',
  'listenBrainzUsername',
  'lastFmEnabled',
  'lastFmUsername',
  'discordRichPresenceEnabled',
  'discordLeadWithSong',
  'discordShowAudioQuality',
  'discordCustomizeCard',
  'discordCustomStatusText',
  'discordCustomActivityPrefix',
  'discordShowListenButton',
  'discordShowVisitButton',
  'discordNoticeDismissed',
  'activeAccountHandle',
  'activeAccountName',
];

const ACCOUNT_SCOPED_PREF_SET = new Set<string>(ACCOUNT_SCOPED_PREF_KEYS);

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  accentColor: 'amber',
  glassIntensity: 'rich',
  glassIntensityLevel: 88,
  blurIntensity: 16,
  dynamicArtworkColors: true,
  audioQuality: 'high',
  crossfadeSeconds: 3,
  gaplessPlayback: true,
  preferredLanguages: ['Telugu', 'Hindi', 'English', 'Tamil'],
  explicitFilter: false,
  eqEnabled: false,
  eqMode: 'manual',
  eqPreset: 'Flat',
  eqBands: [0, 0, 0, 0, 0, 0, 0],
  dynamicToneWarmth: 0,
  dynamicToneMidrange: 0,
  dynamicToneSpread: 'broad',
  stereoBalance: 0,
  bassBoost: 0,
  outputPrecision: 'float32',
  preferUsbDac: true,
  bitPerfectMode: 'off',
  loudnessNormalization: true,
  disableNormalizationOnSpeaker: true,
  automixEnabled: false,
  artTransitionEnabled: true,
  miniPlayerArtTransitionEnabled: false,
  automixPerformance: 'balanced',
  skipSilenceEnabled: false,
  fadeOutBeforePausing: true,
  spatialAudioEnabled: false,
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
  smbSources: [],
  sourceConfigs: {},
  trackLengthToleranceSec: 5,
  directSourceStream: true,
  wifiAudioQuality: 'Lossless',
  mobileAudioQuality: 'High',
  dolbyAtmosEnabled: false,
  downloadQuality: 'lossless',
  downloadOverWifiOnly: false,
  exportCompatibleDownloads: true,
  keepPlaylistsUpdated: true,
  downloadLikedSongs: true,
  showYtmHistoryInRecent: false,
  showYtmLikedSongs: false,
  preferMusicOnlyVersion: true,
  hideRecents: false,
  hideVideosFromHome: false,
  hideTopPicksForYou: false,
  hideFindYourMood: false,
  squareVideoThumbnails: false,
  fontStyle: 'default',
  reduceAnimation: false,
  reduceDynamicBlur: false,
  disableBlendEffects: false,
  liquidGlassEnabled: true,
  betterPerformanceForGlass: false,
  progressiveBlurEnabled: false,
  fullScreenCoverArt: true,
  fullScreenAlbumCover: false,
  showTotalDuration: false,
  playerTheme: 'default',
  animatedCoverArt: false,
  artistSignaturesEnabled: true,
  artistSignatureApiUrl: 'https://artistsignature.velixir.run',
  blurUnfocusedLyrics: true,
  prioritizeSyllableLyrics: true,
  translationLanguage: 'en',
  highPerformanceMode: false,
  showCachedSongsFolder: false,
  songCacheLimitBytes: DEFAULT_SONG_CACHE_LIMIT_BYTES,
  playNextOnSwipe: true,
  dontRepeatSessionSongs: true,
  stopMusicOnCloseRecents: false,
  hideVolumeBar: false,
  showListenTogetherButton: false,
  hideStatusBarInPlayer: true,
  showQueueHistory: true,
  hideSongStatus: false,
  smartAudioAlignment: true,
  bestPartButton: true,
  showStatsForNerds: true,
  appIcon: 'Default',
};

export function stripAccountScopedPreferences(prefs: UserPreferences): UserPreferences {
  const next: Record<string, unknown> = { ...prefs };
  for (const key of ACCOUNT_SCOPED_PREF_KEYS) {
    if (key in DEFAULT_PREFERENCES) {
      next[key] = (DEFAULT_PREFERENCES as unknown as Record<string, unknown>)[key];
    } else {
      delete next[key];
    }
  }
  return next as unknown as UserPreferences;
}

export function normalizePreferencesShape(raw: Partial<UserPreferences>): UserPreferences {
  const merged = { ...DEFAULT_PREFERENCES, ...raw };
  if (!['light', 'dark', 'system', 'amoled'].includes(String(merged.theme))) {
    merged.theme = DEFAULT_PREFERENCES.theme;
  }
  merged.accentColor = normalizeAccentKey(merged.accentColor, DEFAULT_PREFERENCES.accentColor);
  if (!['subtle', 'balanced', 'rich'].includes(String(merged.glassIntensity))) {
    merged.glassIntensity = DEFAULT_PREFERENCES.glassIntensity;
  }
  if (!['default', 'legacy'].includes(String(merged.fontStyle))) {
    merged.fontStyle = 'default';
  }
  if (!['default', 'legacy', 'simple'].includes(String(merged.playerTheme))) {
    merged.playerTheme = 'default';
  }
  if (!merged.translationLanguage || typeof merged.translationLanguage !== 'string') {
    merged.translationLanguage = 'en';
  }
  if (raw.artistSignatureApiUrl !== undefined) {
    merged.artistSignatureApiUrl = String(raw.artistSignatureApiUrl);
  }
  if (typeof raw.glassIntensityLevel === 'number' && Number.isFinite(raw.glassIntensityLevel)) {
    merged.glassIntensityLevel = Math.max(0, Math.min(100, Math.round(raw.glassIntensityLevel)));
  } else {
    merged.glassIntensityLevel =
      merged.glassIntensity === 'subtle'
        ? 25
        : merged.glassIntensity === 'balanced'
        ? 58
        : 88;
  }
  merged.lyricsSourceOrder = normalizeLyricsProviderOrder(merged.lyricsSourceOrder);
  merged.disabledLyricsProviders = Array.isArray(merged.disabledLyricsProviders)
    ? merged.disabledLyricsProviders
    : [];
  if (typeof merged.lyricsAutoSelect !== 'boolean') {
    merged.lyricsAutoSelect = true;
  }
  const rawOrder =
    Array.isArray(merged.audioSourceOrder) && merged.audioSourceOrder.length > 0
      ? merged.audioSourceOrder.filter((id) => id !== 'spotify')
      : [...DEFAULT_AUDIO_SOURCE_ORDER];
  for (const builtinId of DEFAULT_AUDIO_SOURCE_ORDER) {
    if (!rawOrder.includes(builtinId)) {
      if (builtinId === 'youtube_music') {
        rawOrder.push(builtinId);
      } else {
        const ytIdx = rawOrder.indexOf('youtube_music');
        if (ytIdx >= 0) {
          rawOrder.splice(ytIdx, 0, builtinId);
        } else {
          rawOrder.push(builtinId);
        }
      }
    }
  }
  const orderWithoutYt = rawOrder.filter((id) => id !== 'youtube_music');
  orderWithoutYt.push('youtube_music');
  merged.audioSourceOrder = orderWithoutYt;

  merged.disabledAudioSources = Array.isArray(merged.disabledAudioSources)
    ? merged.disabledAudioSources.filter((id) => id !== 'spotify' && id !== 'youtube_music')
    : [];
  merged.customAudioAddons = Array.isArray(merged.customAudioAddons)
    ? merged.customAudioAddons
    : [];
  merged.webdavSources = Array.isArray(merged.webdavSources)
    ? merged.webdavSources
    : [];
  merged.smbSources = Array.isArray(merged.smbSources)
    ? merged.smbSources
    : [];
  merged.sourceConfigs =
    merged.sourceConfigs && typeof merged.sourceConfigs === 'object'
      ? merged.sourceConfigs
      : {};
  const rawTol = Number(merged.trackLengthToleranceSec);
  merged.trackLengthToleranceSec =
    Number.isFinite(rawTol) && rawTol >= 1 && rawTol <= 15 ? Math.round(rawTol) : 5;

  // Migrate legacy 5-band EQ to 7-band EQ and normalize new playback/DSP preferences
  merged.eqBands = migrateLegacyEqBands(raw.eqBands ?? merged.eqBands);
  if (typeof merged.eqPreset === 'string' && merged.eqPreset in EQ_PRESETS) {
    // Keep named preset consistent
  } else if (merged.eqPreset === 'Bass Rich') {
    merged.eqPreset = 'Bass boost';
  } else if (merged.eqPreset === 'Vocal Clarity') {
    merged.eqPreset = 'Vocal';
  } else if (!merged.eqPreset) {
    merged.eqPreset = 'Flat';
  }
  merged.eqBands = merged.eqBands.map(clampBandDb);
  merged.eqMode = merged.eqMode === 'dynamic' ? 'dynamic' : 'manual';
  merged.dynamicToneWarmth = Math.max(-10, Math.min(10, Math.round(Number(merged.dynamicToneWarmth) || 0)));
  merged.dynamicToneMidrange = Math.max(-10, Math.min(10, Math.round(Number(merged.dynamicToneMidrange) || 0)));
  merged.dynamicToneSpread = merged.dynamicToneSpread === 'focused' ? 'focused' : 'broad';
  const rawBal = Number(merged.stereoBalance);
  merged.stereoBalance = Number.isFinite(rawBal) ? Math.max(-1, Math.min(1, Math.round(rawBal * 100) / 100)) : 0;
  merged.outputPrecision = merged.outputPrecision === 'pcm16' ? 'pcm16' : 'float32';
  merged.bitPerfectMode = ['off', 'usb_direct', 'aaudio_exclusive', 'android14_usb'].includes(
    String(merged.bitPerfectMode)
  )
    ? merged.bitPerfectMode
    : 'off';
  merged.automixPerformance = ['efficient', 'balanced', 'performance'].includes(
    String(merged.automixPerformance)
  )
    ? merged.automixPerformance
    : 'balanced';
  merged.preferUsbDac = merged.preferUsbDac !== false;
  merged.loudnessNormalization = merged.loudnessNormalization !== false;
  merged.disableNormalizationOnSpeaker = merged.disableNormalizationOnSpeaker !== false;
  merged.automixEnabled = Boolean(merged.automixEnabled);
  merged.artTransitionEnabled = merged.artTransitionEnabled !== false;
  merged.miniPlayerArtTransitionEnabled = Boolean(merged.miniPlayerArtTransitionEnabled);
  merged.skipSilenceEnabled =
    merged.bitPerfectMode === 'off' ? Boolean(merged.skipSilenceEnabled) : false;
  merged.fadeOutBeforePausing = merged.fadeOutBeforePausing !== false;
  merged.spatialAudioEnabled = Boolean(merged.spatialAudioEnabled);
  merged.preferMusicOnlyVersion = merged.preferMusicOnlyVersion !== false;
  merged.hideRecents = Boolean(merged.hideRecents);
  merged.hideVideosFromHome = Boolean(merged.hideVideosFromHome);
  merged.hideTopPicksForYou = Boolean(merged.hideTopPicksForYou);
  merged.hideFindYourMood = Boolean(merged.hideFindYourMood);
  merged.squareVideoThumbnails = Boolean(merged.squareVideoThumbnails);
  merged.highPerformanceMode = Boolean(merged.highPerformanceMode);
  merged.showCachedSongsFolder = Boolean(merged.showCachedSongsFolder);
  merged.songCacheLimitBytes = normalizeSongCacheLimitBytes(merged.songCacheLimitBytes);

  delete (merged as Record<string, unknown>).listenBrainzToken;
  return merged;
}

export const PLAYBACK_STORAGE_KEY = 'wc_playback_settings_v1';

const PLAYBACK_PREF_KEYS: ReadonlyArray<keyof UserPreferences> = [
  'audioQuality',
  'wifiAudioQuality',
  'mobileAudioQuality',
  'directSourceStream',
  'outputPrecision',
  'preferUsbDac',
  'bitPerfectMode',
  'loudnessNormalization',
  'disableNormalizationOnSpeaker',
  'automixEnabled',
  'artTransitionEnabled',
  'miniPlayerArtTransitionEnabled',
  'automixPerformance',
  'skipSilenceEnabled',
  'fadeOutBeforePausing',
  'spatialAudioEnabled',
  'preferMusicOnlyVersion',
  'hideRecents',
  'hideVideosFromHome',
  'hideTopPicksForYou',
  'hideFindYourMood',
  'squareVideoThumbnails',
  'fontStyle',
  'reduceAnimation',
  'reduceDynamicBlur',
  'disableBlendEffects',
  'liquidGlassEnabled',
  'betterPerformanceForGlass',
  'progressiveBlurEnabled',
  'fullScreenCoverArt',
  'fullScreenAlbumCover',
  'showTotalDuration',
  'playerTheme',
  'animatedCoverArt',
  'artistSignaturesEnabled',
  'artistSignatureApiUrl',
  'blurUnfocusedLyrics',
  'prioritizeSyllableLyrics',
  'translationLanguage',
  'highPerformanceMode',
  'eqEnabled',
  'eqMode',
  'eqPreset',
  'eqBands',
  'dynamicToneWarmth',
  'dynamicToneMidrange',
  'dynamicToneSpread',
  'stereoBalance',
  'bassBoost',
  'crossfadeSeconds',
  'gaplessPlayback',
  'autoplay',
  'showCachedSongsFolder',
  'songCacheLimitBytes',
];

export function readPlaybackSettingsFromLocalStorage(): Partial<UserPreferences> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PLAYBACK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const patch: Record<string, unknown> = {};
    for (const key of PLAYBACK_PREF_KEYS) {
      if (key in parsed) {
        patch[key] = parsed[key];
      }
    }
    return patch as Partial<UserPreferences>;
  } catch {
    return {};
  }
}

export function writePlaybackSettingsToLocalStorage(prefs: Partial<UserPreferences>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const existing = readPlaybackSettingsFromLocalStorage() as Record<string, unknown>;
    const payload: Record<string, unknown> = { ...existing };
    for (const key of PLAYBACK_PREF_KEYS) {
      if (key in prefs) {
        payload[key] = (prefs as Record<string, unknown>)[key];
      }
    }
    localStorage.setItem(PLAYBACK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore localStorage quota / private mode failures
  }
}

/**
 * Loads only device-shared preferences (theme, accent, EQ, audio quality, sources, etc.)
 * with account-specific fields cleanly stripped to defaults, merging localStorage playback settings.
 */
export async function loadDevicePreferences(): Promise<UserPreferences> {
  const localPlayback = readPlaybackSettingsFromLocalStorage();
  const persistedAccent = readPersistedAccentKey();
  const db = await getDb();
  const row = await db.get('kv', 'preferences');
  if (!row || typeof row.data !== 'object' || !row.data) {
    return normalizePreferencesShape({
      ...DEFAULT_PREFERENCES,
      ...(persistedAccent ? { accentColor: persistedAccent } : {}),
      ...localPlayback,
    });
  }
  const raw = { ...(row.data as Record<string, unknown>) };
  let hadLegacyToken = false;
  if ('listenBrainzToken' in raw) {
    delete raw.listenBrainzToken;
    hadLegacyToken = true;
  }
  const deviceOnly: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ACCOUNT_SCOPED_PREF_SET.has(key)) {
      deviceOnly[key] = value;
    }
  }
  if (!isValidAccentKey(deviceOnly.accentColor) && persistedAccent) {
    deviceOnly.accentColor = persistedAccent;
  }
  if (hadLegacyToken) {
    await db.put('kv', { key: 'preferences', data: deviceOnly }).catch(() => {});
  }
  return normalizePreferencesShape({
    ...(deviceOnly as Partial<UserPreferences>),
    ...localPlayback,
  });
}

/**
 * Loads device-shared preferences merged with the verified account's isolated
 * account-scoped preferences. When no valid UID is provided, returns device
 * preferences with clean default account-scoped fields.
 */
export async function loadPreferences(ownerUid?: string | null): Promise<UserPreferences> {
  const devicePrefs = await loadDevicePreferences();
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) {
    return devicePrefs;
  }
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'accountPrefs'));
  if (!row || typeof row.data !== 'object' || !row.data) {
    return devicePrefs;
  }
  const accountRaw = row.data as Record<string, unknown>;
  const accountPatch: Record<string, unknown> = {};
  for (const key of ACCOUNT_SCOPED_PREF_KEYS) {
    if (key in accountRaw) {
      accountPatch[key] = accountRaw[key];
    }
  }
  return normalizePreferencesShape({ ...devicePrefs, ...(accountPatch as Partial<UserPreferences>) });
}

export async function savePreferences(
  prefs: UserPreferences,
  ownerUid?: string | null
): Promise<void> {
  writePlaybackSettingsToLocalStorage(prefs);
  const db = await getDb();
  const devicePart: Record<string, unknown> = {};
  const accountPart: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(prefs as unknown as Record<string, unknown>)) {
    if (key === 'listenBrainzToken') continue;
    if (ACCOUNT_SCOPED_PREF_SET.has(key)) {
      accountPart[key] = value;
    } else {
      devicePart[key] = value;
    }
  }

  await db.put('kv', { key: 'preferences', data: devicePart });

  const safeUid = normalizeVerifiedUid(ownerUid);
  if (safeUid) {
    await db.put('kv', { key: makeScopedKvKey(safeUid, 'accountPrefs'), data: accountPart });
  }
}

// ============================================================================
// Playback Queue (strictly UID-namespaced)
// ============================================================================

export async function loadQueueState(ownerUid?: string | null): Promise<PersistedQueueState | null> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return null;
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'queueState'));
  return (row?.data as PersistedQueueState) || null;
}

export async function saveQueueState(
  state: PersistedQueueState,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', { key: makeScopedKvKey(safeUid, 'queueState'), data: state });
}

// ============================================================================
// Recent Searches (strictly UID-namespaced)
// ============================================================================

export async function loadRecentSearches(ownerUid?: string | null): Promise<string[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'recentSearches'));
  return Array.isArray(row?.data) ? (row.data as string[]) : [];
}

export async function saveRecentSearches(
  searches: string[],
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'recentSearches'),
    data: searches.slice(0, 12),
  });
}

// ============================================================================
// Local & Offline Audio Files / Downloads (strictly UID-namespaced)
// ============================================================================

function unwrapScopedAudioFile(record: ScopedAudioFileRecord): StoredAudioFile {
  return {
    id: record.id,
    track: record.track,
    blob: record.blob,
    sizeBytes: record.sizeBytes,
    addedAt: record.addedAt,
    kind: record.kind,
    mimeType: record.mimeType,
    artworkBlob: record.artworkBlob,
    artworkDataUrl: record.artworkDataUrl,
    artworkBytes: record.artworkBytes,
    lyricsPayload: record.lyricsPayload,
    lyricsBytes: record.lyricsBytes,
    downloadQuality: record.downloadQuality,
    actualQualityLabel: record.actualQualityLabel,
    actualCodec: record.actualCodec,
    actualBitrateKbps: record.actualBitrateKbps,
    isLossless: record.isLossless,
    resolvedTrackTitle: record.resolvedTrackTitle,
    resolvedTrackArtist: record.resolvedTrackArtist,
    resolvedTrackAlbum: record.resolvedTrackAlbum,
    resolvedTrackDuration: record.resolvedTrackDuration,
    resolvedSourceId: record.resolvedSourceId,
    resolvedProvider: record.resolvedProvider,
  };
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    ) {
      return true;
    }
  }
  const anyErr = err as { name?: string; code?: number; message?: string };
  if (
    anyErr?.name === 'QuotaExceededError' ||
    anyErr?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    anyErr?.code === 22 ||
    anyErr?.code === 1014
  ) {
    return true;
  }
  const msg = String(anyErr?.message || err || '').toLowerCase();
  return msg.includes('quota') && (msg.includes('exceed') || msg.includes('storage'));
}

export async function checkPersistentStorage(): Promise<{
  persisted: boolean;
  supported: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return { persisted: false, supported: false };
  }
  try {
    const persisted = await navigator.storage.persisted();
    return { persisted: Boolean(persisted), supported: true };
  } catch {
    return { persisted: false, supported: false };
  }
}

export async function requestPersistentStorage(): Promise<{
  granted: boolean;
  supported: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return { granted: false, supported: false };
  }
  try {
    const existing = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (existing) {
      return { granted: true, supported: true };
    }
    const granted = await navigator.storage.persist();
    return { granted: Boolean(granted), supported: true };
  } catch {
    return { granted: false, supported: false };
  }
}

export async function saveAudioFile(
  record: StoredAudioFile,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('accountAudioFiles', {
    ...record,
    storageKey: makeScopedRecordKey(safeUid, record.id),
    ownerUid: safeUid,
  });
}

export async function getAudioFile(
  id: string,
  ownerUid?: string | null
): Promise<StoredAudioFile | undefined> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return undefined;
  const db = await getDb();
  const row = await db.get('accountAudioFiles', makeScopedRecordKey(safeUid, id));
  return row ? unwrapScopedAudioFile(row) : undefined;
}

export async function listAudioFiles(
  kind?: 'local' | 'offline',
  ownerUid?: string | null
): Promise<StoredAudioFile[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const rows = kind
    ? await db.getAllFromIndex('accountAudioFiles', 'by-owner-kind', [safeUid, kind])
    : await db.getAllFromIndex('accountAudioFiles', 'by-owner', safeUid);
  return rows.map(unwrapScopedAudioFile);
}

export async function deleteAudioFile(
  id: string,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.delete('accountAudioFiles', makeScopedRecordKey(safeUid, id));
  // If lyrics were auto-cached for this offline download (and not user-uploaded .lrc), clean them up too
  const lyricsRow = await db.get('accountCustomLyrics', makeScopedRecordKey(safeUid, id));
  if (lyricsRow?.isOfflineCached) {
    await db.delete('accountCustomLyrics', makeScopedRecordKey(safeUid, id));
  }
}

export interface StorageStatsSummary {
  localCount: number;
  offlineCount: number;
  totalBytes: number;
  audioBytes: number;
  offlineAudioBytes: number;
  localAudioBytes: number;
  artworkBytes: number;
  lyricsBytes: number;
  quotaBytes?: number;
  usageBytes?: number;
  availableBytes?: number;
  isPersisted?: boolean;
  persistenceSupported?: boolean;
}

export async function getStorageStats(ownerUid?: string | null): Promise<StorageStatsSummary> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  const all = await listAudioFiles(undefined, safeUid);
  let localCount = 0;
  let offlineCount = 0;
  let offlineAudioBytes = 0;
  let localAudioBytes = 0;
  let artworkBytes = 0;
  let lyricsBytes = 0;
  const countedLyricsTrackIds = new Set<string>();

  for (const item of all) {
    const itemAudioBytes = item.sizeBytes || item.blob?.size || 0;
    const itemArtBytes =
      typeof item.artworkBytes === 'number'
        ? item.artworkBytes
        : item.artworkBlob?.size || (item.artworkDataUrl ? item.artworkDataUrl.length : 0);
    const itemLyricsBytes =
      typeof item.lyricsBytes === 'number'
        ? item.lyricsBytes
        : item.lyricsPayload?.plainLyrics
        ? new Blob([item.lyricsPayload.plainLyrics]).size
        : 0;

    artworkBytes += itemArtBytes;
    if (itemLyricsBytes > 0) {
      lyricsBytes += itemLyricsBytes;
      countedLyricsTrackIds.add(item.id);
    }

    if (item.kind === 'local') {
      localCount++;
      localAudioBytes += itemAudioBytes;
    } else {
      offlineCount++;
      offlineAudioBytes += itemAudioBytes;
    }
  }

  if (safeUid) {
    try {
      const db = await getDb();
      const customLyricsRows = await db.getAllFromIndex('accountCustomLyrics', 'by-owner', safeUid);
      for (const row of customLyricsRows) {
        if (!countedLyricsTrackIds.has(row.trackId) && row.lrcText) {
          lyricsBytes += new Blob([row.lrcText]).size;
        }
      }
    } catch {
      // Ignore lyrics scan failure
    }
  }

  const audioBytes = offlineAudioBytes + localAudioBytes;
  const totalBytes = audioBytes + artworkBytes + lyricsBytes;

  let quotaBytes: number | undefined;
  let usageBytes: number | undefined;
  let availableBytes: number | undefined;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      quotaBytes = est.quota;
      usageBytes = est.usage;
      if (typeof quotaBytes === 'number' && typeof usageBytes === 'number') {
        availableBytes = Math.max(0, quotaBytes - usageBytes);
      }
    } catch {
      // Ignore if unsupported
    }
  }

  const { persisted, supported } = await checkPersistentStorage();

  return {
    localCount,
    offlineCount,
    totalBytes,
    audioBytes,
    offlineAudioBytes,
    localAudioBytes,
    artworkBytes,
    lyricsBytes,
    quotaBytes,
    usageBytes,
    availableBytes,
    isPersisted: persisted,
    persistenceSupported: supported,
  };
}

// ============================================================================
// Custom .lrc Lyrics & Offline Cached Lyrics (strictly UID-namespaced)
// ============================================================================

export async function saveCustomLyrics(
  trackId: string,
  lrcText: string,
  ownerUid?: string | null,
  options?: { lyricsPayload?: LyricsPayload; isOfflineCached?: boolean }
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const storageKey = makeScopedRecordKey(safeUid, trackId);
  // Do not overwrite user-uploaded custom .lrc with auto-cached offline lyrics
  if (options?.isOfflineCached) {
    const existing = await db.get('accountCustomLyrics', storageKey);
    if (existing && !existing.isOfflineCached) {
      return;
    }
  }
  await db.put('accountCustomLyrics', {
    storageKey,
    ownerUid: safeUid,
    trackId,
    lrcText,
    updatedAt: Date.now(),
    lyricsPayload: options?.lyricsPayload,
    isOfflineCached: Boolean(options?.isOfflineCached),
  });
}

export async function getCustomLyrics(
  trackId: string,
  ownerUid?: string | null
): Promise<StoredCustomLyrics | undefined> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return undefined;
  const db = await getDb();
  const row = await db.get('accountCustomLyrics', makeScopedRecordKey(safeUid, trackId));
  if (!row) return undefined;
  return {
    trackId: row.trackId,
    lrcText: row.lrcText,
    updatedAt: row.updatedAt,
    lyricsPayload: row.lyricsPayload,
    isOfflineCached: row.isOfflineCached,
  };
}

// ============================================================================
// Persistent Download Queue & Offline Playlist Subscriptions (UID-namespaced)
// ============================================================================

export async function loadDownloadQueueState(
  ownerUid?: string | null
): Promise<DownloadTaskItem[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'downloadQueue'));
  if (!row || !Array.isArray(row.data)) return [];
  return (row.data as DownloadTaskItem[])
    .filter((item) => item && typeof item.trackId === 'string' && item.track?.id)
    .map((item) => {
      // Any task that was mid-stream when the page closed must be reset to queued
      // with 0 received bytes so it safely restarts without corrupt partial state.
      if (item.status === 'downloading') {
        return {
          ...item,
          status: 'queued' as const,
          receivedBytes: 0,
          progressPct: 0,
          speedBytesPerSec: 0,
          etaSeconds: null,
          updatedAt: Date.now(),
        };
      }
      if (item.status === 'paused') {
        return {
          ...item,
          speedBytesPerSec: 0,
          etaSeconds: null,
        };
      }
      return item;
    });
}

export async function saveDownloadQueueState(
  items: DownloadTaskItem[],
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'downloadQueue'),
    data: items,
  });
}

export async function loadOfflineSubscribedPlaylistIds(
  ownerUid?: string | null
): Promise<string[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'offlinePlaylistIds'));
  if (!row || !Array.isArray(row.data)) return [];
  return (row.data as unknown[]).filter((id): id is string => typeof id === 'string' && id.length > 0);
}

export async function saveOfflineSubscribedPlaylistIds(
  playlistIds: string[],
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const uniqueIds = Array.from(new Set(playlistIds.filter(Boolean)));
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'offlinePlaylistIds'),
    data: uniqueIds,
  });
}

export async function loadNativeLocalTracks(ownerUid?: string | null): Promise<Track[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'nativeLocalTracks'));
  if (!row || !Array.isArray(row.data)) return [];
  return (row.data as Track[]).filter((t) => Boolean(t && t.id && t.playbackRef));
}

export async function saveNativeLocalTracks(
  tracks: Track[],
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'nativeLocalTracks'),
    data: tracks,
  });
}

export async function getTrackLyricsSource(
  trackId: string,
  ownerUid?: string | null
): Promise<'auto' | LyricsProviderId> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return 'auto';
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, `lyrics_source:${trackId}`));
  const val = row?.data;
  if (typeof val === 'string' && val.length > 0) {
    return val as 'auto' | LyricsProviderId;
  }
  return 'auto';
}

export async function saveTrackLyricsSource(
  trackId: string,
  source: 'auto' | LyricsProviderId,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', { key: makeScopedKvKey(safeUid, `lyrics_source:${trackId}`), data: source });
}

// ============================================================================
// Locally Created Playlists (strictly UID-namespaced in Capacitor Preferences)
// ============================================================================

const PLAYLISTS_PREFS_V2_PREFIX = 'wc_playlists_v2_';
const LEGACY_PLAYLISTS_PREFS_V1_PREFIX = 'wc_playlists_v1_';

function getPlaylistsPrefsV2Key(safeUid: string): string {
  return `${PLAYLISTS_PREFS_V2_PREFIX}${safeUid}`;
}

function getLegacyPlaylistsPrefsV1Key(safeUid: string): string {
  return `${LEGACY_PLAYLISTS_PREFS_V1_PREFIX}${safeUid}`;
}

function getLegacyScopedPlaylistsKvKey(safeUid: string): string {
  return `playlists_by_uid:${safeUid}`;
}

// Normalize playlist tracks on load/save so each song keeps its extracted videoId
// and local playlist trackCount stays accurately synchronized with tracks.length
function sortPlaylists(list: Playlist[]): Playlist[] {
  return list
    .map((pl) => {
      const tracks = Array.isArray(pl.tracks) ? pl.tracks.map(ensureTrackPreservesVideoId) : [];
      return {
        ...pl,
        tracks,
        trackCount: tracks.length,
      };
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

const playlistWriteQueues = new Map<string, Promise<void>>();

function enqueuePlaylistWrite<T>(safeUid: string, task: () => Promise<T>): Promise<T> {
  const prev = playlistWriteQueues.get(safeUid) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  const tail = next.then(
    () => undefined,
    () => undefined
  );
  playlistWriteQueues.set(safeUid, tail);
  void tail.finally(() => {
    if (playlistWriteQueues.get(safeUid) === tail) {
      playlistWriteQueues.delete(safeUid);
    }
  });
  return next;
}

async function readScopedPlaylists(ownerUid?: string | null): Promise<Playlist[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];

  const v2Key = getPlaylistsPrefsV2Key(safeUid);
  try {
    const { value } = await Preferences.get({ key: v2Key });
    if (value) {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return sortPlaylists(parsed as Playlist[]);
      }
    }
  } catch {
    // Fall through to verified-UID-only migration check
  }

  // Reliably established ownership migration ONLY:
  // Only check prior keys that already carry this exact verified Firebase UID
  // (NEVER fall back to 'default', 'guest', or un-scoped IndexedDB 'playlists').
  try {
    const { value: v1Value } = await Preferences.get({ key: getLegacyPlaylistsPrefsV1Key(safeUid) });
    if (v1Value) {
      const parsed = JSON.parse(v1Value);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sorted = sortPlaylists(parsed as Playlist[]);
        await Preferences.set({ key: v2Key, value: JSON.stringify(sorted) });
        return sorted;
      }
    }
  } catch {
    // Ignore malformed legacy entry
  }

  try {
    const db = await getDb();
    const row = await db.get('kv', getLegacyScopedPlaylistsKvKey(safeUid));
    if (row && Array.isArray(row.data) && row.data.length > 0) {
      const sorted = sortPlaylists(row.data as Playlist[]);
      await Preferences.set({ key: v2Key, value: JSON.stringify(sorted) });
      return sorted;
    }
  } catch {
    // Ignore IndexedDB fallback errors
  }

  return [];
}

export async function loadPlaylists(ownerUid?: string | null): Promise<Playlist[]> {
  return readScopedPlaylists(ownerUid);
}

async function writeAllPlaylistsRaw(playlists: Playlist[], safeUid: string): Promise<void> {
  const sorted = sortPlaylists(playlists);
  await Preferences.set({
    key: getPlaylistsPrefsV2Key(safeUid),
    value: JSON.stringify(sorted),
  });
}

export async function saveAllPlaylists(
  playlists: Playlist[],
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  await enqueuePlaylistWrite(safeUid, () => writeAllPlaylistsRaw(playlists, safeUid));
}

export async function savePlaylist(
  playlist: Playlist,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  await enqueuePlaylistWrite(safeUid, async () => {
    const current = await readScopedPlaylists(safeUid);
    const next = sortPlaylists([playlist, ...current.filter((p) => p.id !== playlist.id)]);
    await writeAllPlaylistsRaw(next, safeUid);
  });
}

export async function deletePlaylistLocal(
  id: string,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  await enqueuePlaylistWrite(safeUid, async () => {
    const current = await readScopedPlaylists(safeUid);
    const next = current.filter((p) => p.id !== id);
    await writeAllPlaylistsRaw(next, safeUid);
  });
}

// ============================================================================
// Locally Liked Tracks (strictly UID-namespaced)
// ============================================================================

export async function loadLikedTracks(ownerUid?: string | null): Promise<Track[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('accountLikedTracks', 'by-owner', safeUid);
  return rows.sort((a, b) => b.addedAt - a.addedAt).map((r) => r.track);
}

export async function setLikedTrackLocal(
  track: Track,
  liked: boolean,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const storageKey = makeScopedRecordKey(safeUid, track.id);
  if (liked) {
    await db.put('accountLikedTracks', {
      storageKey,
      ownerUid: safeUid,
      id: track.id,
      track,
      addedAt: Date.now(),
    });
  } else {
    await db.delete('accountLikedTracks', storageKey);
  }
}

// ============================================================================
// Saved Albums (strictly UID-namespaced)
// ============================================================================

export async function loadSavedAlbums(ownerUid?: string | null): Promise<AlbumSummary[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('accountSavedAlbums', 'by-owner', safeUid);
  return rows.sort((a, b) => b.savedAt - a.savedAt).map((r) => r.album);
}

export async function setSavedAlbumLocal(
  album: AlbumSummary,
  saved: boolean,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const storageKey = makeScopedRecordKey(safeUid, album.id);
  if (saved) {
    await db.put('accountSavedAlbums', {
      storageKey,
      ownerUid: safeUid,
      id: album.id,
      album,
      savedAt: Date.now(),
    });
  } else {
    await db.delete('accountSavedAlbums', storageKey);
  }
}

// ============================================================================
// Favorite Artists (strictly UID-namespaced)
// ============================================================================

export async function loadFavoriteArtists(ownerUid?: string | null): Promise<ArtistSummary[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('accountFavoriteArtists', 'by-owner', safeUid);
  return rows.sort((a, b) => b.savedAt - a.savedAt).map((r) => r.artist);
}

export async function setFavoriteArtistLocal(
  artist: ArtistSummary,
  saved: boolean,
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const storageKey = makeScopedRecordKey(safeUid, artist.id);
  if (saved) {
    await db.put('accountFavoriteArtists', {
      storageKey,
      ownerUid: safeUid,
      id: artist.id,
      artist,
      savedAt: Date.now(),
    });
  } else {
    await db.delete('accountFavoriteArtists', storageKey);
  }
}

// ============================================================================
// Listening History / Recently Played (strictly UID-namespaced)
// ============================================================================

const HISTORY_REPEAT_DEDUP_WINDOW_MS = 30 * 1000;
const MAX_LOCAL_HISTORY_EVENTS = 500;

export async function loadHistory(
  ownerUid?: string | null
): Promise<HistoryEntry[]> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return [];
  const db = await getDb();
  const rows = await db.getAllFromIndex('accountHistory', 'by-owner', safeUid);
  return rows
    .sort((a, b) => b.playedAt - a.playedAt)
    .map((r) => ({
      eventId: r.storageKey || `${safeUid}::${r.id}::${r.playedAt}`,
      track: r.track,
      playedAt: Number.isFinite(r.playedAt) ? r.playedAt : null,
      source: 'local' as const,
    }));
}

export async function recordHistoryLocal(
  track: Track,
  ownerUid?: string | null,
  playedAtOverride?: number
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid || !track?.id) return;
  const now =
    typeof playedAtOverride === 'number' && Number.isFinite(playedAtOverride)
      ? playedAtOverride
      : Date.now();
  const db = await getDb();
  const existingRows = await db.getAllFromIndex('accountHistory', 'by-owner', safeUid);

  // Deduplicate rapid accidental re-triggers of the exact same play event within 30 seconds,
  // while preserving all legitimate repeated listens of the same track over time.
  let recentSameTrackRow: ScopedHistoryRecord | null = null;
  for (const row of existingRows) {
    if (
      row.track?.id === track.id &&
      Math.abs(now - row.playedAt) <= HISTORY_REPEAT_DEDUP_WINDOW_MS
    ) {
      if (!recentSameTrackRow || row.playedAt > recentSameTrackRow.playedAt) {
        recentSameTrackRow = row;
      }
    }
  }

  if (recentSameTrackRow) {
    await db.put('accountHistory', {
      ...recentSameTrackRow,
      track,
      playedAt: Math.max(recentSameTrackRow.playedAt, now),
    });
    return;
  }

  const eventSuffix = `${track.id}::${now}`;
  await db.put('accountHistory', {
    storageKey: makeScopedRecordKey(safeUid, eventSuffix),
    ownerUid: safeUid,
    id: eventSuffix,
    track,
    playedAt: now,
  });

  // Keep per-account local history bounded to prevent unbounded IndexedDB growth
  if (existingRows.length + 1 > MAX_LOCAL_HISTORY_EVENTS) {
    const sortedOldest = [...existingRows].sort((a, b) => a.playedAt - b.playedAt);
    const excess = existingRows.length + 1 - MAX_LOCAL_HISTORY_EVENTS;
    const tx = db.transaction('accountHistory', 'readwrite');
    for (let i = 0; i < excess && i < sortedOldest.length; i++) {
      await tx.store.delete(sortedOldest[i].storageKey);
    }
    await tx.done;
  }
}

export async function clearHistoryLocal(ownerUid?: string | null): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const tx = db.transaction('accountHistory', 'readwrite');
  const keys = await tx.store.index('by-owner').getAllKeys(safeUid);
  for (const key of keys) {
    await tx.store.delete(key);
  }
  await tx.done;
}

// ============================================================================
// Listening Statistics (strictly UID-namespaced)
// ============================================================================

export function getLocalDateKey(timestampMs = Date.now()): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const EMPTY_LISTENING_STATS: ListeningStats = {
  totalActiveSeconds: 0,
  countedPlays: 0,
  trackStats: {},
  dailyStats: {},
  hourlySeconds: {},
};

export async function loadListeningStats(ownerUid?: string | null): Promise<ListeningStats> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return EMPTY_LISTENING_STATS;
  const db = await getDb();
  const row = await db.get('kv', makeScopedKvKey(safeUid, 'listeningStats'));
  if (!row || typeof row.data !== 'object' || !row.data) {
    return EMPTY_LISTENING_STATS;
  }
  const parsed = row.data as Partial<ListeningStats>;
  return {
    totalActiveSeconds: Math.max(0, Number(parsed.totalActiveSeconds) || 0),
    countedPlays: Math.max(0, Number(parsed.countedPlays) || 0),
    trackStats: parsed.trackStats && typeof parsed.trackStats === 'object' ? parsed.trackStats : {},
    dailyStats: parsed.dailyStats && typeof parsed.dailyStats === 'object' ? parsed.dailyStats : {},
    hourlySeconds:
      parsed.hourlySeconds && typeof parsed.hourlySeconds === 'object' ? parsed.hourlySeconds : {},
  };
}

export async function recordActivePlaybackDelta(
  track: Track,
  deltaSeconds: number,
  incrementPlayCount: boolean,
  ownerUid?: string | null
): Promise<ListeningStats> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return EMPTY_LISTENING_STATS;
  const current = await loadListeningStats(safeUid);
  const safeDelta = Math.max(0, Math.min(30, deltaSeconds));
  const prevEntry = current.trackStats[track.id] || { track, plays: 0, activeSeconds: 0 };
  const mergedTrack: Track = {
    ...prevEntry.track,
    ...track,
    artwork: track.artwork || prevEntry.track?.artwork || '',
    album: track.album || prevEntry.track?.album || '',
    genre: track.genre || prevEntry.track?.genre,
  };

  const hourKey = String(new Date().getHours()).padStart(2, '0');
  const todayKey = getLocalDateKey();
  const cutoffKey = getLocalDateKey(Date.now() - 400 * 24 * 60 * 60 * 1000);
  const existingDaily = current.dailyStats || {};
  const nextDaily: Record<string, DailyListeningBucket> = {};
  for (const [k, bucket] of Object.entries(existingDaily)) {
    if (k >= cutoffKey && bucket && typeof bucket === 'object') {
      nextDaily[k] = bucket;
    }
  }
  const prevDay = nextDaily[todayKey] || {
    dateKey: todayKey,
    totalActiveSeconds: 0,
    countedPlays: 0,
    trackStats: {},
    hourlySeconds: {},
  };
  const prevDayHourly = prevDay.hourlySeconds || {};
  const prevDayTrack = prevDay.trackStats[track.id] || { track: mergedTrack, plays: 0, activeSeconds: 0 };
  nextDaily[todayKey] = {
    dateKey: todayKey,
    totalActiveSeconds: prevDay.totalActiveSeconds + safeDelta,
    countedPlays: prevDay.countedPlays + (incrementPlayCount ? 1 : 0),
    trackStats: {
      ...prevDay.trackStats,
      [track.id]: {
        track: mergedTrack,
        plays: prevDayTrack.plays + (incrementPlayCount ? 1 : 0),
        activeSeconds: prevDayTrack.activeSeconds + safeDelta,
      },
    },
    hourlySeconds: {
      ...prevDayHourly,
      [hourKey]: Math.max(0, Number(prevDayHourly[hourKey]) || 0) + safeDelta,
    },
  };

  const prevGlobalHourly = current.hourlySeconds || {};
  const next: ListeningStats = {
    totalActiveSeconds: current.totalActiveSeconds + safeDelta,
    countedPlays: current.countedPlays + (incrementPlayCount ? 1 : 0),
    trackStats: {
      ...current.trackStats,
      [track.id]: {
        track: mergedTrack,
        plays: prevEntry.plays + (incrementPlayCount ? 1 : 0),
        activeSeconds: prevEntry.activeSeconds + safeDelta,
      },
    },
    dailyStats: nextDaily,
    hourlySeconds: {
      ...prevGlobalHourly,
      [hourKey]: Math.max(0, Number(prevGlobalHourly[hourKey]) || 0) + safeDelta,
    },
  };
  const db = await getDb();
  await db.put('kv', { key: makeScopedKvKey(safeUid, 'listeningStats'), data: next });
  return next;
}

export async function resetListeningStatsLocal(ownerUid?: string | null): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'listeningStats'),
    data: EMPTY_LISTENING_STATS,
  });
}

// ============================================================================
// Account Integration & Profile-Scoped YouTube Music Caches
// ============================================================================

export interface AccountIntegrationCache {
  ytMusicLibrary?: YouTubeMusicLibrarySync | null;
  lastYtProfileId?: string | null;
  spotifySessionId?: string | null;
  spotifyLibrary?: unknown;
  updatedAt?: number;
}

export async function loadAccountIntegrationCache(
  ownerUid?: string | null
): Promise<AccountIntegrationCache> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return {};
  const db = await getDb();
  const v2Key = makeScopedKvKey(safeUid, 'integrations');
  const row = await db.get('kv', v2Key);
  if (row && typeof row.data === 'object' && row.data) {
    return row.data as AccountIntegrationCache;
  }

  // Reliable ownership one-time migration from verified-UID v1 key `integrations:${safeUid}`
  const legacyRow = await db.get('kv', `integrations:${safeUid}`);
  if (legacyRow && typeof legacyRow.data === 'object' && legacyRow.data) {
    const data = legacyRow.data as AccountIntegrationCache;
    await db.put('kv', { key: v2Key, data }).catch(() => {});
    return data;
  }
  return {};
}

export async function saveAccountIntegrationCache(
  ownerUid: string | null | undefined,
  patch: Partial<AccountIntegrationCache>
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const current = await loadAccountIntegrationCache(safeUid);
  await db.put('kv', {
    key: makeScopedKvKey(safeUid, 'integrations'),
    data: {
      ...current,
      ...patch,
      updatedAt: Date.now(),
    },
  });
}

function getYtmProfileCacheKey(safeUid: string, profileId?: string | null): string {
  return makeScopedKvKey(safeUid, `ytm_lib:${sanitizeProfileKey(profileId)}`);
}

/**
 * Loads cached imported YouTube Music library strictly scoped to BOTH
 * the verified Firebase UID and the connected YouTube Music profile ID.
 */
export async function loadYtmLibraryCache(
  ownerUid?: string | null,
  ytProfileId?: string | null
): Promise<YouTubeMusicLibrarySync | null> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return null;
  const db = await getDb();
  const profileKey = sanitizeProfileKey(ytProfileId);
  const row = await db.get('kv', getYtmProfileCacheKey(safeUid, profileKey));
  if (row && typeof row.data === 'object' && row.data) {
    return row.data as YouTubeMusicLibrarySync;
  }

  // Fallback to UID's integration cache ONLY if its activeProfile matches
  const integ = await loadAccountIntegrationCache(safeUid);
  const legacyLib = integ.ytMusicLibrary as YouTubeMusicLibrarySync | null | undefined;
  if (legacyLib && typeof legacyLib === 'object') {
    const libProf = sanitizeProfileKey(legacyLib.activeProfile?.id);
    if (profileKey === 'default' || libProf === profileKey) {
      return legacyLib;
    }
  }
  return null;
}

export async function saveYtmLibraryCache(
  ownerUid: string | null | undefined,
  ytProfileId: string | null | undefined,
  library: YouTubeMusicLibrarySync | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const profileKey = sanitizeProfileKey(ytProfileId || library?.activeProfile?.id);
  const kvKey = getYtmProfileCacheKey(safeUid, profileKey);
  if (!library) {
    await db.delete('kv', kvKey);
    return;
  }
  await db.put('kv', { key: kvKey, data: library });
  await saveAccountIntegrationCache(safeUid, {
    lastYtProfileId: profileKey,
    ytMusicLibrary: library,
  });
}

const YTM_PLAYLIST_CACHE_TTL_MS = 30 * 60 * 1000;

interface CachedYtmPlaylistDetailRecord {
  schemaVersion: 1;
  detail: YouTubeMusicPlaylistDetail;
  cachedAt: number;
  expiresAt: number;
}

function sanitizeRemotePlaylistCacheId(rawId?: string | null): string {
  return String(rawId || '')
    .trim()
    .replace(/^VL/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
}

export function buildYtmPlaylistCacheKvKey(
  ownerUid: string,
  ytProfileId: string | null | undefined,
  remotePlaylistId: string
): string | null {
  const safeUid = normalizeVerifiedUid(ownerUid);
  const safePlaylistId = sanitizeRemotePlaylistCacheId(remotePlaylistId);
  if (!safeUid || !safePlaylistId) return null;
  return makeScopedKvKey(safeUid, `ytm_pl:${sanitizeProfileKey(ytProfileId)}:${safePlaylistId}`);
}

/**
 * Loads persisted imported YouTube Music playlist track metadata from IndexedDB,
 * strictly scoped to (verifiedUid, activeProfileId, remotePlaylistId) with TTL expiration.
 * Never caches credentials or tokens.
 */
export async function loadYtmPlaylistDetailCache(
  ownerUid: string | null | undefined,
  ytProfileId: string | null | undefined,
  remotePlaylistId: string
): Promise<YouTubeMusicPlaylistDetail | null> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return null;
  const kvKey = buildYtmPlaylistCacheKvKey(safeUid, ytProfileId, remotePlaylistId);
  if (!kvKey) return null;
  const db = await getDb();
  const row = await db.get('kv', kvKey);
  if (!row || typeof row.data !== 'object' || !row.data) {
    return null;
  }
  const parsed = row.data as Partial<CachedYtmPlaylistDetailRecord>;
  if (
    parsed.schemaVersion !== 1 ||
    !parsed.detail ||
    !Array.isArray(parsed.detail.tracks) ||
    typeof parsed.expiresAt !== 'number'
  ) {
    await db.delete('kv', kvKey).catch(() => {});
    return null;
  }
  if (Date.now() > parsed.expiresAt) {
    await db.delete('kv', kvKey).catch(() => {});
    return null;
  }
  return parsed.detail;
}

export async function saveYtmPlaylistDetailCache(
  ownerUid: string | null | undefined,
  ytProfileId: string | null | undefined,
  remotePlaylistId: string,
  detail: YouTubeMusicPlaylistDetail | null,
  ttlMs = YTM_PLAYLIST_CACHE_TTL_MS
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const kvKey = buildYtmPlaylistCacheKvKey(safeUid, ytProfileId, remotePlaylistId);
  if (!kvKey) return;
  const db = await getDb();
  if (!detail) {
    await db.delete('kv', kvKey).catch(() => {});
    return;
  }
  const now = Date.now();
  const record: CachedYtmPlaylistDetailRecord = {
    schemaVersion: 1,
    detail,
    cachedAt: now,
    expiresAt: now + Math.max(60_000, ttlMs),
  };
  await db.put('kv', { key: kvKey, data: record });
}

export async function clearYtmPlaylistDetailCachesForAccount(
  ownerUid?: string | null,
  ytProfileId?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const prefix = ytProfileId
    ? makeScopedKvKey(safeUid, `ytm_pl:${sanitizeProfileKey(ytProfileId)}:`)
    : makeScopedKvKey(safeUid, 'ytm_pl:');
  const allKeys = await db.getAllKeys('kv');
  const tx = db.transaction('kv', 'readwrite');
  for (const key of allKeys) {
    if (typeof key === 'string' && key.startsWith(prefix)) {
      await tx.store.delete(key);
    }
  }
  await tx.done;
}

export async function clearYtmLibraryCachesForAccount(
  ownerUid?: string | null
): Promise<void> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) return;
  const db = await getDb();
  const libPrefix = makeScopedKvKey(safeUid, 'ytm_lib:');
  const plPrefix = makeScopedKvKey(safeUid, 'ytm_pl:');
  const allKeys = await db.getAllKeys('kv');
  const tx = db.transaction('kv', 'readwrite');
  for (const key of allKeys) {
    if (typeof key === 'string' && (key.startsWith(libPrefix) || key.startsWith(plPrefix))) {
      await tx.store.delete(key);
    }
  }
  await tx.done;
  await saveAccountIntegrationCache(safeUid, {
    ytMusicLibrary: null,
    lastYtProfileId: null,
  });
}

// ============================================================================
// Device-Local Legacy Data Preservation & Explicit User-Confirmed Recovery
// ============================================================================

function computeLegacyCounts(params: {
  legacyPlaylists: Playlist[];
  likedCount: number;
  albumsCount: number;
  artistsCount: number;
  historyCount: number;
  recentSearches: string[];
  audioCount: number;
  lyricsCount: number;
  listeningStats: ListeningStats | null;
  queueState: PersistedQueueState | null;
}): { counts: LegacyRecoveryCounts; totalItems: number } {
  const hasStats = Boolean(
    params.listeningStats &&
      (params.listeningStats.countedPlays > 0 ||
        params.listeningStats.totalActiveSeconds > 0 ||
        Object.keys(params.listeningStats.trackStats || {}).length > 0)
  );
  const hasQueue = Boolean(
    params.queueState && Array.isArray(params.queueState.queue) && params.queueState.queue.length > 0
  );
  const counts: LegacyRecoveryCounts = {
    playlists: params.legacyPlaylists.length,
    likedTracks: params.likedCount,
    savedAlbums: params.albumsCount,
    favoriteArtists: params.artistsCount,
    history: params.historyCount,
    recentSearches: params.recentSearches.length,
    audioFiles: params.audioCount,
    customLyrics: params.lyricsCount,
    hasListeningStats: hasStats,
    hasQueueState: hasQueue,
  };
  const totalItems =
    counts.playlists +
    counts.likedTracks +
    counts.savedAlbums +
    counts.favoriteArtists +
    counts.history +
    counts.recentSearches +
    counts.audioFiles +
    counts.customLyrics +
    (counts.hasListeningStats ? 1 : 0);
  return { counts, totalItems };
}

async function readLegacyDefaultPrefsPlaylists(): Promise<Playlist[]> {
  try {
    const { value } = await Preferences.get({ key: `${LEGACY_PLAYLISTS_PREFS_V1_PREFIX}default` });
    if (!value) return [];
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as Playlist[]) : [];
  } catch {
    return [];
  }
}

function mergeUniquePlaylistsById(...lists: Playlist[][]): Playlist[] {
  const map = new Map<string, Playlist>();
  for (const list of lists) {
    for (const pl of list) {
      if (pl?.id && !map.has(pl.id)) {
        map.set(pl.id, pl);
      }
    }
  }
  return sortPlaylists(Array.from(map.values()));
}

/**
 * Inspects ambiguous pre-Phase-4A device-local stores and records a recovery
 * manifest in `legacyRecovery` WITHOUT deleting any legacy records or
 * auto-assigning them to any Google account.
 */
export async function preserveLegacyDataInRecoveryVault(): Promise<LegacyRecoveryRecord | null> {
  const db = await getDb();
  const existing = await db.get('legacyRecovery', 'legacy_v1_archive');
  if (existing && legacyVaultChecked) {
    return existing;
  }

  const [
    v1Playlists,
    v1Liked,
    v1Albums,
    v1Artists,
    v1History,
    v1Audio,
    v1Lyrics,
    guestKvPlaylistsRow,
    searchesRow,
    statsRow,
    queueRow,
    allKvRows,
    defaultPrefsPlaylists,
  ] = await Promise.all([
    db.getAll('playlists'),
    db.getAll('likedTracks'),
    db.getAll('savedAlbums'),
    db.getAll('favoriteArtists'),
    db.getAll('history'),
    db.getAll('audioFiles'),
    db.getAll('customLyrics'),
    db.get('kv', 'playlists_by_uid:guest'),
    db.get('kv', 'recentSearches'),
    db.get('kv', 'listeningStats'),
    db.get('kv', 'queueState'),
    db.getAll('kv'),
    readLegacyDefaultPrefsPlaylists(),
  ]);

  const guestKvPlaylists = Array.isArray(guestKvPlaylistsRow?.data)
    ? (guestKvPlaylistsRow.data as Playlist[])
    : [];
  const combinedLegacyPlaylists = mergeUniquePlaylistsById(
    defaultPrefsPlaylists,
    guestKvPlaylists,
    v1Playlists
  );
  const recentSearches = Array.isArray(searchesRow?.data) ? (searchesRow.data as string[]) : [];
  const listeningStats =
    statsRow?.data && typeof statsRow.data === 'object'
      ? (statsRow.data as ListeningStats)
      : null;
  const queueState =
    queueRow?.data && typeof queueRow.data === 'object'
      ? (queueRow.data as PersistedQueueState)
      : null;

  const trackLyricsSources: Record<string, 'auto' | LyricsProviderId> = {};
  for (const row of allKvRows) {
    if (typeof row.key === 'string' && row.key.startsWith('lyrics_source:') && typeof row.data === 'string') {
      const trackId = row.key.slice('lyrics_source:'.length);
      if (trackId) {
        trackLyricsSources[trackId] = row.data as 'auto' | LyricsProviderId;
      }
    }
  }

  const { counts, totalItems } = computeLegacyCounts({
    legacyPlaylists: combinedLegacyPlaylists,
    likedCount: v1Liked.length,
    albumsCount: v1Albums.length,
    artistsCount: v1Artists.length,
    historyCount: v1History.length,
    recentSearches,
    audioCount: v1Audio.length,
    lyricsCount: v1Lyrics.length,
    listeningStats,
    queueState,
  });

  legacyVaultChecked = true;
  if (totalItems === 0 && !counts.hasQueueState && !existing) {
    return null;
  }

  const record: LegacyRecoveryRecord = {
    id: 'legacy_v1_archive',
    capturedAt: existing?.capturedAt || Date.now(),
    counts,
    totalItems,
    preservedPrefsPlaylists: defaultPrefsPlaylists,
    preservedGuestKvPlaylists: guestKvPlaylists,
    preservedRecentSearches: recentSearches,
    preservedListeningStats: listeningStats,
    preservedQueueState: queueState,
    preservedTrackLyricsSources: trackLyricsSources,
    importedByUids: existing?.importedByUids || {},
  };

  await db.put('legacyRecovery', record);
  return record;
}

export async function inspectLegacyRecoveryArchive(
  ownerUid?: string | null
): Promise<LegacyRecoverySummary> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  const archive = await preserveLegacyDataInRecoveryVault();
  if (!archive || archive.totalItems === 0) {
    return {
      hasLegacyData: false,
      counts: {
        playlists: 0,
        likedTracks: 0,
        savedAlbums: 0,
        favoriteArtists: 0,
        history: 0,
        recentSearches: 0,
        audioFiles: 0,
        customLyrics: 0,
        hasListeningStats: false,
        hasQueueState: false,
      },
      totalItems: 0,
      capturedAt: null,
      importedForCurrentAccount: false,
    };
  }
  return {
    hasLegacyData: true,
    counts: archive.counts,
    totalItems: archive.totalItems,
    capturedAt: archive.capturedAt,
    importedForCurrentAccount: Boolean(safeUid && archive.importedByUids?.[safeUid]),
  };
}

/**
 * Explicitly copies preserved legacy device data into the specified verified
 * Google account's isolated storage upon explicit user confirmation.
 * Leaves the legacy recovery archive intact (non-destructive).
 */
export async function importLegacyRecoveryToAccount(
  ownerUid: string
): Promise<{ importedItems: number }> {
  const safeUid = normalizeVerifiedUid(ownerUid);
  if (!safeUid) {
    throw new Error('Sign in with a verified Google account before recovering legacy data.');
  }

  const archive = await preserveLegacyDataInRecoveryVault();
  if (!archive || archive.totalItems === 0) {
    return { importedItems: 0 };
  }

  const db = await getDb();
  let importedItems = 0;

  // 1. Playlists (merge without overwriting existing playlists in the target account)
  const v1Playlists = await db.getAll('playlists');
  const legacyPlaylists = mergeUniquePlaylistsById(
    archive.preservedPrefsPlaylists,
    archive.preservedGuestKvPlaylists,
    v1Playlists
  );
  if (legacyPlaylists.length > 0) {
    const existing = await loadPlaylists(safeUid);
    const existingIds = new Set(existing.map((p) => p.id));
    const toAdd = legacyPlaylists.filter((p) => !existingIds.has(p.id));
    if (toAdd.length > 0) {
      await saveAllPlaylists([...existing, ...toAdd], safeUid);
      importedItems += toAdd.length;
    }
  }

  // 2. Liked tracks
  const v1Liked = await db.getAll('likedTracks');
  for (const row of v1Liked) {
    const storageKey = makeScopedRecordKey(safeUid, row.id);
    const exists = await db.get('accountLikedTracks', storageKey);
    if (!exists && row.track?.id) {
      await db.put('accountLikedTracks', {
        storageKey,
        ownerUid: safeUid,
        id: row.id,
        track: row.track,
        addedAt: row.addedAt || Date.now(),
      });
      importedItems++;
    }
  }

  // 3. Saved albums
  const v1Albums = await db.getAll('savedAlbums');
  for (const row of v1Albums) {
    const storageKey = makeScopedRecordKey(safeUid, row.id);
    const exists = await db.get('accountSavedAlbums', storageKey);
    if (!exists && row.album?.id) {
      await db.put('accountSavedAlbums', {
        storageKey,
        ownerUid: safeUid,
        id: row.id,
        album: row.album,
        savedAt: row.savedAt || Date.now(),
      });
      importedItems++;
    }
  }

  // 4. Favorite artists
  const v1Artists = await db.getAll('favoriteArtists');
  for (const row of v1Artists) {
    const storageKey = makeScopedRecordKey(safeUid, row.id);
    const exists = await db.get('accountFavoriteArtists', storageKey);
    if (!exists && row.artist?.id) {
      await db.put('accountFavoriteArtists', {
        storageKey,
        ownerUid: safeUid,
        id: row.id,
        artist: row.artist,
        savedAt: row.savedAt || Date.now(),
      });
      importedItems++;
    }
  }

  // 5. History
  const v1History = await db.getAll('history');
  for (const row of v1History) {
    const storageKey = makeScopedRecordKey(safeUid, row.id);
    const exists = await db.get('accountHistory', storageKey);
    if (!exists && row.track?.id) {
      await db.put('accountHistory', {
        storageKey,
        ownerUid: safeUid,
        id: row.id,
        track: row.track,
        playedAt: row.playedAt || Date.now(),
      });
      importedItems++;
    }
  }

  // 6. Recent searches
  if (archive.preservedRecentSearches.length > 0) {
    const currentSearches = await loadRecentSearches(safeUid);
    const seenLower = new Set(currentSearches.map((s) => s.toLowerCase()));
    const mergedSearches = [...currentSearches];
    for (const q of archive.preservedRecentSearches) {
      if (q && !seenLower.has(q.toLowerCase())) {
        seenLower.add(q.toLowerCase());
        mergedSearches.push(q);
        importedItems++;
      }
    }
    await saveRecentSearches(mergedSearches.slice(0, 12), safeUid);
  }

  // 7. Audio files & downloads (blobs copied safely into accountAudioFiles)
  const v1Audio = await db.getAll('audioFiles');
  for (const rec of v1Audio) {
    const storageKey = makeScopedRecordKey(safeUid, rec.id);
    const exists = await db.get('accountAudioFiles', storageKey);
    if (!exists && rec.blob) {
      await db.put('accountAudioFiles', {
        ...rec,
        storageKey,
        ownerUid: safeUid,
      });
      importedItems++;
    }
  }

  // 8. Custom lyrics & per-track lyrics sources
  const v1Lyrics = await db.getAll('customLyrics');
  for (const rec of v1Lyrics) {
    const storageKey = makeScopedRecordKey(safeUid, rec.trackId);
    const exists = await db.get('accountCustomLyrics', storageKey);
    if (!exists && rec.lrcText) {
      await db.put('accountCustomLyrics', {
        ...rec,
        storageKey,
        ownerUid: safeUid,
      });
      importedItems++;
    }
  }

  for (const [trackId, source] of Object.entries(archive.preservedTrackLyricsSources || {})) {
    const existingSource = await getTrackLyricsSource(trackId, safeUid);
    if (existingSource === 'auto' && source !== 'auto') {
      await saveTrackLyricsSource(trackId, source, safeUid);
    }
  }

  // 9. Listening stats (only merge if account has not already imported this archive)
  if (
    archive.preservedListeningStats &&
    !archive.importedByUids?.[safeUid] &&
    (archive.preservedListeningStats.countedPlays > 0 ||
      archive.preservedListeningStats.totalActiveSeconds > 0)
  ) {
    const currentStats = await loadListeningStats(safeUid);
    const mergedTrackStats = { ...currentStats.trackStats };
    for (const [trackId, entry] of Object.entries(archive.preservedListeningStats.trackStats || {})) {
      const prev = mergedTrackStats[trackId];
      if (prev) {
        mergedTrackStats[trackId] = {
          track: prev.track || entry.track,
          plays: prev.plays + (entry.plays || 0),
          activeSeconds: prev.activeSeconds + (entry.activeSeconds || 0),
        };
      } else {
        mergedTrackStats[trackId] = entry;
      }
    }
    await db.put('kv', {
      key: makeScopedKvKey(safeUid, 'listeningStats'),
      data: {
        totalActiveSeconds:
          currentStats.totalActiveSeconds + (archive.preservedListeningStats.totalActiveSeconds || 0),
        countedPlays:
          currentStats.countedPlays + (archive.preservedListeningStats.countedPlays || 0),
        trackStats: mergedTrackStats,
      } satisfies ListeningStats,
    });
    importedItems++;
  }

  // Mark archive imported for this UID while preserving the recovery vault intact
  await db.put('legacyRecovery', {
    ...archive,
    importedByUids: {
      ...(archive.importedByUids || {}),
      [safeUid]: Date.now(),
    },
  });

  return { importedItems };
}
