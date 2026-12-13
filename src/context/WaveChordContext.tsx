import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { audioEngine, EQ_PRESETS } from '../lib/audioEngine';
import { computeReplayGainDb, migrateLegacyEqBands } from '../lib/audioPresets';
import { planAutomixTransition, type AutomixTrackAnalysis } from '../lib/automixAnalyzer';
import { automixEngine } from '../lib/automixEngine';
import { automixModelManager } from '../lib/automixModelManager';
import {
  extractArtworkPalette,
  getCachedArtworkPalette,
  hashFallbackPalette,
  preloadTrackArtworks,
  type DynamicPalette,
} from '../lib/colorExtract';
import { applyLiquidGlassTokens, clampGlassLevel, getPresetDefaultLevel } from '../lib/liquidGlass';
import {
  buildKnownMusicTrackIds,
  filterMusicOnlyTracks,
  sanitizeYtMusicLibrarySync,
} from '../lib/musicFilter';
import { mediaCache, normalizeSongCacheLimitBytes } from '../lib/mediaCache';
import {
  checkPersistentStorage,
  clearHistoryLocal,
  clearYtmLibraryCachesForAccount,
  clearYtmPlaylistDetailCachesForAccount,
  DEFAULT_PREFERENCES,
  deleteAudioFile,
  deletePlaylistLocal,
  EMPTY_LISTENING_STATS,
  getAudioFile,
  getCustomLyrics,
  getStorageStats,
  getTrackLyricsSource,
  importLegacyRecoveryToAccount,
  inspectLegacyRecoveryArchive,
  isQuotaExceededError,
  listAudioFiles,
  loadAccountIntegrationCache,
  loadDevicePreferences,
  loadDownloadQueueState,
  loadFavoriteArtists,
  loadHistory,
  loadLikedTracks,
  loadListeningStats,
  loadNativeLocalTracks,
  loadOfflineSubscribedPlaylistIds,
  loadPlaylists,
  loadPreferences,
  loadQueueState,
  loadRecentSearches,
  loadSavedAlbums,
  loadYtmLibraryCache,
  saveNativeLocalTracks,
  loadYtmPlaylistDetailCache,
  normalizeVerifiedUid,
  preserveLegacyDataInRecoveryVault,
  readPlaybackSettingsFromLocalStorage,
  recordActivePlaybackDelta,
  recordHistoryLocal,
  requestPersistentStorage,
  resetListeningStatsLocal,
  saveAccountIntegrationCache,
  saveAllPlaylists,
  writePlaybackSettingsToLocalStorage,
  saveAudioFile,
  saveCustomLyrics,
  saveDownloadQueueState,
  saveOfflineSubscribedPlaylistIds,
  savePlaylist,
  savePreferences,
  saveQueueState,
  saveRecentSearches,
  saveTrackLyricsSource,
  saveYtmLibraryCache,
  saveYtmPlaylistDetailCache,
  setFavoriteArtistLocal,
  setLikedTrackLocal,
  setSavedAlbumLocal,
  stripAccountScopedPreferences,
  type LegacyRecoverySummary,
  type ListeningStats,
  type StorageStatsSummary,
  type StoredAudioFile,
} from '../lib/db';
// Import unified artwork helper and playlist videoId preserver
import {
  canDownloadTrack,
  checkTrackDownloadEligibility,
  ensureTrackPreservesVideoId,
  evaluateWifiDownloadConstraint,
  extractValidTrackYoutubeVideoId,
  getBestArtworkUrl,
  prepareAudioBlobForExport,
  resolveSourceDownloadUrlAndQuality,
  resolveTrackArtwork,
  selectVerifiedDownloadCandidateFromPayload,
  serializeLyricsPayloadToLrc,
  validateStoredAudioAssociation,
  verifyDownloadCandidateMatch,
} from '../lib/audioMetadataExport';
import { mergeListeningHistory, mergeUniqueTracks } from '../lib/libraryHelpers';
import {
  handleImportAccountSwitch,
  registerImportRuntimeHooks,
} from '../lib/importJobManager';
import { isFirebaseConfigured } from '../lib/firebase';
import {
  DEFAULT_SELECTABLE_APP_ICON,
  isSelectableAppIconId,
  readPersistedAppIconId,
  syncAppIconWithNativeAndroid,
  writePersistedAppIconId,
} from '../lib/appIcons';
import {
  DEFAULT_ACCENT_KEY,
  LOCAL_STORAGE_ACCENT_KEY,
  isValidAccentKey,
  normalizeAccentKey,
  readPersistedAccentKey,
} from '../lib/accentColors';
import {
  getVerifiedFirebaseIdToken,
  signInWithGoogleAccount,
  signOutAppAccount,
  subscribeToAppAuth,
} from '../services/appAuthService';

function preserveDeviceAppIcon(prefs: UserPreferences): UserPreferences {
  const persisted = readPersistedAppIconId();
  if (persisted) {
    return prefs.appIcon === persisted ? prefs : { ...prefs, appIcon: persisted };
  }
  if (isSelectableAppIconId(prefs.appIcon)) {
    writePersistedAppIconId(prefs.appIcon);
    return prefs;
  }
  return prefs.appIcon === DEFAULT_SELECTABLE_APP_ICON.id
    ? prefs
    : { ...prefs, appIcon: DEFAULT_SELECTABLE_APP_ICON.id };
}
import {
  cancelYtmPrefetches,
  claimInFlightYtmPrefetch,
  clearYtmStreamUrlCache,
  disconnectYtm,
  getCachedYtmStreamUrl,
  getYtmHomeFeedOnDevice,
  getYtmLibraryPage,
  getYtmPlaylistDetails,
  getYtmStatus,
  getYtmUpNextOnDevice,
  invalidateCachedYtmStreamUrl,
  isAbortError,
  markCachedYtmStreamUsed,
  onYtmSessionExpired,
  prefetchYtmAudioStreamUrl,
  resolveYtmAudioStreamUrl,
  selectYtmProfile,
  setCachedYtmStreamUrl,
  startYtmDeviceLogin,
  syncYtmLibraryOnDevice,
} from '../services/ytmClient';
import { parseClientLrc } from '../lib/lrcParser';
import type {
  AiConversationTurn,
  AlbumSummary,
  ArtistSummary,
  AudioCodec,
  AudioSourceDescriptor,
  AudioStreamInfo,
  CustomAddonConfig,
  DiscordConnectionStatus,
  DownloadQualityTier,
  DownloadTaskItem,
  ExploreCategory,
  HistoryEntry,
  HomeFeedPayload,
  LastFmConnectionStatus,
  ListenBrainzConnectionStatus,
  ListenTogetherParticipantData,
  ListenTogetherSessionData,
  LyricsPayload,
  LyricsProviderId,
  OfficialVideoCandidate,
  Playlist,
  ProviderStatus,
  RepeatMode,
  ResolvedPlaybackPayload,
  ResolvedPlaybackSource,
  ResolvedStreamCandidate,
  SettingsSubView,
  SmbSourceConfig,
  SourceHealthState,
  SourceResolutionAttempt,
  SpotifyConnectionStatus,
  SpotifyLibrarySync,
  Track,
  UserPreferences,
  WebDavSourceConfig,
  YouTubeMusicAccountStatus,
  YouTubeMusicLibrarySync,
  YouTubeMusicPlaylistDetail,
} from '../types/music';
import {
  DEFAULT_AUDIO_SOURCE_ORDER,
  inspectLocalAudioBlob,
  matchLocalLibraryTrack,
} from '../lib/audioSources';
import {
  buildSyncPlaybackPayload,
  createListenTogetherSession,
  endListenTogetherSession,
  extractInviteCodeFromInput,
  inspectListenTogetherSession,
  isRemotePlaybackCompatible,
  joinListenTogetherSession,
  leaveListenTogetherSession,
  parseListenTogetherInviteFromLocation,
  playbackStateToTrack,
  resolveInviteBaseUrl,
  subscribeListenTogetherSession,
  updateSessionPlayback,
  type ListenTogetherInspectionResult,
} from '../lib/listenTogether';
import { spotifyPlayer } from '../lib/spotifyPlayer';
import { LYRICS_PROVIDER_CATALOG } from '../lib/lyricsProviders';
import { loadCachedExploreCategories, saveCachedExploreCategories } from '../lib/exploreCache';
import { androidAudioBridge, type NativeLocalTrackRecord } from '../lib/androidAudioBridge';
import { extractLocalFolderInfo, parseLocalAudioMetadata } from '../lib/localAudioMetadata';
import { getPlaylistEditability, removeTrackByIdFromPlaylist } from '../lib/playlistManagement';
import type { YouTubeController } from '../components/YouTubePlayerSurface';

export type NavSection =
  | 'home'
  | 'search'
  | 'discover'
  | 'radio'
  | 'library'
  | 'liked'
  | 'playlists'
  | 'recent'
  | 'local'
  | 'downloads'
  | 'spotify'
  | 'ai'
  | 'settings'
  | 'album'
  | 'artist'
  | 'category';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface YouTubeAnchorRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface WaveChordContextValue {
  // Navigation
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  selectedPlaylistId: string | null;
  setSelectedPlaylistId: (id: string | null) => void;
  selectedAlbum: { title: string; artist: string; artwork?: string } | null;
  setSelectedAlbum: (album: { title: string; artist: string; artwork?: string } | null) => void;
  navigateToAlbum: (album: { title: string; artist: string; artwork?: string }) => void;
  selectedArtist: { name: string; artwork?: string } | null;
  setSelectedArtist: (artist: { name: string; artwork?: string } | null) => void;
  navigateToArtist: (artist: { name: string; artwork?: string }) => void;
  selectedCategory: ExploreCategory | null;
  navigateToCategory: (category: ExploreCategory) => void;
  navigateBackFromCategory: () => void;
  exploreScrollTopRef: React.MutableRefObject<number>;
  exploreCategories: ExploreCategory[];
  exploreCategoriesLoading: boolean;
  refreshExploreCategories: (force?: boolean) => Promise<void>;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  nowPlayingTab: 'artwork' | 'lyrics' | 'queue' | 'eq';
  setNowPlayingTab: (tab: 'artwork' | 'lyrics' | 'queue' | 'eq') => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  accountMenuOpen: boolean;
  setAccountMenuOpen: (open: boolean) => void;
  playlistModalTrack: Track | null;
  setPlaylistModalTrack: (track: Track | null) => void;
  quickSearchQuery: string;
  triggerQuickSearch: (q: string) => void;
  aiOverlayOpen: boolean;
  openAiOverlay: () => void;
  closeAiOverlay: () => void;
  aiMessages: AiConversationTurn[];
  setAiMessages: React.Dispatch<React.SetStateAction<AiConversationTurn[]>>;
  aiDraftPrompt: string;
  setAiDraftPrompt: (prompt: string) => void;
  clearAiConversation: () => void;

  // Auth (Official Firebase Google Authentication — separate from YouTube Music authorization)
  user: User | null;
  authReady: boolean;
  authSigningIn: boolean;
  isGuestMode: boolean;
  firebaseAvailable: boolean;
  sessionExpiredNotice: string | null;
  clearSessionExpiredNotice: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;

  // Home & Providers
  homeFeed: HomeFeedPayload | null;
  homeLoading: boolean;
  homeError: string | null;
  refreshHomeFeed: () => Promise<void>;
  providerStatuses: ProviderStatus[];

  // Multi-Source Audio Architecture
  audioSources: AudioSourceDescriptor[];
  audioSourcesLoading: boolean;
  refreshAudioSources: (forceRefresh?: boolean) => Promise<void>;
  addCustomAddon: (addon: CustomAddonConfig) => Promise<void>;
  removeCustomAddon: (addonId: string) => Promise<void>;
  addWebDavSource: (source: WebDavSourceConfig) => Promise<void>;
  removeWebDavSource: (sourceId: string) => Promise<void>;
  addSmbSource: (source: SmbSourceConfig) => Promise<void>;
  removeSmbSource: (sourceId: string) => Promise<void>;
  restoreDefaultAudioSourceOrder: () => Promise<void>;
  activeAudioInfo: AudioStreamInfo | null;
  sourceResolutionAttempts: SourceResolutionAttempt[];
  availableStreamCandidates: ResolvedStreamCandidate[];
  activeOfficialVideoCandidate: OfficialVideoCandidate | null;
  switchActiveStreamSource: (candidate: ResolvedStreamCandidate) => Promise<void>;
  officialVideoModal: OfficialVideoCandidate | null;
  openOfficialVideoScreen: (candidate?: OfficialVideoCandidate) => void;
  closeOfficialVideoScreen: () => void;
  playOfficialVideoMode: () => Promise<void>;
  retryCurrentTrack: () => Promise<void>;
  settingsSubView: SettingsSubView;
  setSettingsSubView: (view: SettingsSubView) => void;
  openAudioSourcesSettings: () => void;

  // Listen Together (Firestore Real-Time Sync)
  publicAppOrigin: string | null;
  pendingInviteCode: string | null;
  setPendingInviteCode: (code: string | null) => void;
  joinPartySheetOpen: boolean;
  setJoinPartySheetOpen: (open: boolean) => void;
  openJoinPartySheet: (code?: string) => void;
  dismissJoinPartySheet: () => void;
  requestJoinAfterAuth: (code: string) => void;
  inspectListenTogetherRoom: (code: string) => Promise<ListenTogetherInspectionResult>;
  listenTogetherSession: ListenTogetherSessionData | null;
  listenTogetherParticipants: ListenTogetherParticipantData[];
  listenTogetherRole: 'host' | 'guest' | null;
  listenTogetherBusy: boolean;
  listenTogetherError: string | null;
  listenTogetherSyncNote: string | null;
  createListenTogetherRoom: () => Promise<ListenTogetherSessionData | null>;
  joinListenTogetherRoom: (code: string) => Promise<boolean>;
  leaveListenTogetherRoom: () => Promise<void>;
  endListenTogetherRoom: () => Promise<void>;

  // Optional Spotify Integration
  spotifyStatus: SpotifyConnectionStatus | null;
  spotifyConnecting: boolean;
  spotifySyncing: boolean;
  spotifyPlaylists: Playlist[];
  spotifyLibrary: SpotifyLibrarySync | null;
  connectSpotify: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  refreshSpotifyStatus: () => Promise<void>;
  syncSpotifyLibrary: () => Promise<void>;
  loadSpotifyPlaylistTracks: (playlistId: string) => Promise<Track[]>;
  loadSpotifySavedTracks: () => Promise<Track[]>;
  importPlaylistToLibrary: (
    name: string,
    description: string,
    tracks: Track[],
    artwork?: string
  ) => Promise<Playlist>;

  // Discord, ListenBrainz & Last.fm Integrations
  listenBrainzStatus: ListenBrainzConnectionStatus | null;
  lastFmStatus: LastFmConnectionStatus | null;
  discordStatus: DiscordConnectionStatus | null;
  discordConnecting: boolean;
  lastFmConnecting: boolean;
  refreshIntegrationsStatus: () => Promise<void>;
  connectListenBrainz: (token: string) => Promise<{ ok: boolean; message: string }>;
  disconnectListenBrainz: () => Promise<void>;
  connectLastFm: () => Promise<void>;
  disconnectLastFm: () => Promise<void>;
  connectDiscord: () => Promise<void>;
  disconnectDiscord: () => Promise<void>;

  // YouTube Music Account & Library Synchronization (BitChord)
  ytMusicStatus: YouTubeMusicAccountStatus | null;
  ytMusicConnecting: boolean;
  ytMusicSyncing: boolean;
  ytMusicLibrary: YouTubeMusicLibrarySync | null;
  startYtMusicSignIn: () => Promise<void>;
  refreshYtMusicStatus: () => Promise<void>;
  selectYtMusicProfile: (profileId?: string) => Promise<void>;
  disconnectYtMusic: () => Promise<void>;
  syncYtMusicLibrary: () => Promise<void>;

  // Player state
  activePlaybackEngine: 'audio' | 'youtube' | 'spotify';
  setActivePlaybackEngine: (engine: 'audio' | 'youtube' | 'spotify') => void;
  queue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  resolvedSource: ResolvedPlaybackSource | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isResolvingPlayback: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoplay: boolean;
  playbackSpeed: number;
  sleepTimerMinutes: number | null;
  sleepTimerEndsAt: number | null;
  sleepTimerEndOfTrack: boolean;
  dynamicPalette: DynamicPalette;
  playerError: string | null;

  // Player actions
  playTrack: (track: Track, newQueue?: Track[]) => Promise<void>;
  playQueueIndex: (index: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleAutoplay: () => void;
  setPlaybackSpeed: (rate: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  setSleepTimerEndOfTrack: (enabled: boolean) => void;
  extendSleepTimer: (extraMinutes: number) => void;
  addToQueue: (track: Track, playNext?: boolean) => void;
  addTracksToQueue: (tracks: Track[], playNext?: boolean, label?: string) => void;
  removeFromQueue: (index: number) => void;
  removeQueueIndices: (indices: number[]) => void;
  reorderQueue: (fromIdx: number, toIdx: number) => void;
  clearQueue: () => void;
  registerYouTubeController: (ctrl: YouTubeController | null) => void;
  youtubeAnchorRect: YouTubeAnchorRect | null;
  setYouTubeAnchorRect: (rect: YouTubeAnchorRect | null) => void;
  handleYouTubeState: (playing: boolean) => void;
  handleYouTubeBuffering: (buffering: boolean) => void;
  handleYouTubeTime: (cur: number, dur: number) => void;
  handleYouTubeEnded: () => void;
  handleYouTubeError: (msg: string) => void;

  // Lyrics
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;
  trackLyricsSource: 'auto' | LyricsProviderId;
  selectTrackLyricsSource: (source: 'auto' | LyricsProviderId) => Promise<void>;
  refreshTrackLyrics: () => Promise<void>;
  importTrackLrc: (trackId: string, lrcFile: File) => Promise<void>;

  // Library & Offline
  likedTracks: Track[];
  isTrackLiked: (trackId: string) => boolean;
  toggleLikeTrack: (track: Track) => Promise<void>;
  savedAlbums: AlbumSummary[];
  isAlbumSaved: (albumId: string) => boolean;
  toggleSaveAlbum: (album: AlbumSummary) => Promise<void>;
  favoriteArtists: ArtistSummary[];
  isArtistFavorited: (artistId: string) => boolean;
  toggleFavoriteArtist: (artist: ArtistSummary) => Promise<void>;
  playlists: Playlist[];
  loadingRemotePlaylistId: string | null;
  loadingMorePlaylistId: string | null;
  loadingMoreLiked: boolean;
  loadingMoreHistory: boolean;
  remotePlaylistErrors: Record<string, string>;
  loadRemotePlaylistTracks: (playlistId: string, forceRefresh?: boolean) => Promise<void>;
  loadMoreRemotePlaylistTracks: (playlistId: string) => Promise<void>;
  loadMoreYtmLikedTracks: () => Promise<void>;
  loadMoreYtmHistoryTracks: () => Promise<void>;
  createPlaylist: (name: string, description?: string, initialTracks?: Track[]) => Promise<Playlist>;
  saveImportedPlaylist: (playlist: Playlist) => Promise<Playlist | null>;
  renamePlaylist: (id: string, name: string, description: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeTrackFromPlaylist: (
    playlistId: string,
    trackId: string
  ) => Promise<{ ok: boolean; error?: string; removedTrackTitle?: string }>;
  reorderPlaylistTracks: (playlistId: string, fromIdx: number, toIdx: number) => Promise<void>;
  replacePlaylistTracks: (playlistId: string, orderedTracks: Track[]) => Promise<void>;
  history: HistoryEntry[];
  combinedHistory: HistoryEntry[];
  listeningStats: ListeningStats;
  clearHistory: () => Promise<void>;
  resetListeningStats: () => Promise<void>;
  recentSearches: string[];
  addRecentSearch: (q: string) => void;
  removeRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;

  // Local & Offline files + Advanced Download Manager
  localFiles: StoredAudioFile[];
  nativeLocalTracks: Track[];
  nativeAudioScanning: boolean;
  nativeAudioPermissionGranted: boolean | null;
  offlineFiles: StoredAudioFile[];
  downloadProgress: Record<string, number>;
  downloadQueue: DownloadTaskItem[];
  offlineSubscribedPlaylistIds: string[];
  storageStats: StorageStatsSummary;
  requestStoragePersistence: () => Promise<boolean>;
  importLocalAudioFiles: (files: FileList | File[]) => Promise<void>;
  scanNativeLocalAudio: () => Promise<void>;
  pickNativeLocalAudioFolder: () => Promise<void>;
  removeNativeLocalTrack: (trackId: string) => Promise<void>;
  downloadTrackForOffline: (
    track: Track,
    options?: { silent?: boolean; batchLabel?: string; batchId?: string }
  ) => Promise<void>;
  downloadPlaylistForOffline: (
    playlist: Playlist,
    options?: { subscribeForUpdates?: boolean }
  ) => Promise<void>;
  downloadAlbumForOffline: (
    albumTitle: string,
    artist: string,
    tracks: Track[]
  ) => Promise<void>;
  pauseDownload: (trackId: string) => void;
  resumeDownload: (trackId: string) => void;
  cancelDownload: (trackId: string) => void;
  retryDownload: (trackId: string) => void;
  clearCompletedAndFailedDownloads: () => void;
  togglePlaylistOfflineSubscription: (playlistId: string) => Promise<void>;
  isPlaylistSubscribedForOffline: (playlistId: string) => boolean;
  removeStoredAudio: (id: string) => Promise<void>;
  clearOfflineDownloads: () => Promise<void>;
  exportPlaylistsJson: () => void;
  importPlaylistsJson: (file: File) => Promise<number>;
  restoreBackupData: (payload: {
    playlists?: Playlist[];
    likedTracks?: Track[];
    savedAlbums?: AlbumSummary[];
    favoriteArtists?: ArtistSummary[];
    recentSearches?: string[];
    preferences?: Partial<UserPreferences>;
  }) => Promise<{ restoredItems: number }>;
  legacyRecovery: LegacyRecoverySummary | null;
  recoverLegacyDeviceData: () => Promise<{ importedItems: number }>;

  // Preferences
  preferences: UserPreferences;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  applyEqPreset: (presetName: string) => Promise<void>;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
}

const WaveChordContext = createContext<WaveChordContextValue | null>(null);

export const useWaveChord = (): WaveChordContextValue => {
  const ctx = useContext(WaveChordContext);
  if (!ctx) throw new Error('useWaveChord must be used within WaveChordProvider');
  return ctx;
};

async function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = new Audio();
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const dur = Number.isFinite(el.duration) ? Math.round(el.duration) : 0;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    el.src = url;
  });
}

function parseFilenameMetadata(filename: string): { title: string; artist: string } {
  const base = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const dashSplit = base.split(/\s+-\s+/);
  if (dashSplit.length >= 2) {
    return {
      artist: dashSplit[0].trim() || 'Local Artist',
      title: dashSplit.slice(1).join(' - ').trim() || base,
    };
  }
  return { title: base || 'Local Audio Track', artist: 'Local Library' };
}

const PENDING_LT_INVITE_KEY = 'wc_pending_lt_invite';
const PENDING_LT_RESUME_KEY = 'wc_pending_lt_resume';

function savePendingInviteToSession(code: string) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PENDING_LT_INVITE_KEY, JSON.stringify({ code }));
  } catch {
    // Ignore storage restriction
  }
}

function readPendingInviteFromSession(): { code: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_LT_INVITE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: unknown };
    return { code: typeof parsed?.code === 'string' ? parsed.code : '' };
  } catch {
    return null;
  }
}

function clearPendingInviteStorage() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_LT_INVITE_KEY);
    window.sessionStorage.removeItem(PENDING_LT_RESUME_KEY);
  } catch {
    // Ignore storage restriction
  }
}

function clearInviteParamsFromBrowserUrl() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    let mutated = false;
    for (const key of ['join', 'code', 'party', 'invite', 'session', 'listenTogether']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        mutated = true;
      }
    }
    const pathLower = url.pathname.toLowerCase();
    if (
      pathLower.startsWith('/listen-together') ||
      pathLower.startsWith('/party') ||
      pathLower.startsWith('/join')
    ) {
      url.pathname = '/';
      mutated = true;
    }
    if (mutated) {
      const next = `${url.pathname}${url.search}${url.hash}` || '/';
      window.history.replaceState(window.history.state, '', next);
    }
  } catch {
    // Ignore history error
  }
}

function readInitialListenTogetherBootState(): { open: boolean; code: string | null } {
  const fromUrl = parseListenTogetherInviteFromLocation();
  if (fromUrl.openListenTogether) {
    savePendingInviteToSession(fromUrl.code || '');
    return { open: true, code: fromUrl.code || '' };
  }
  const fromStorage = readPendingInviteFromSession();
  if (fromStorage) {
    return { open: true, code: fromStorage.code };
  }
  return { open: false, code: null };
}

export const WaveChordProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialInviteBootRef = useRef<{ open: boolean; code: string | null } | null>(null);
  if (!initialInviteBootRef.current) {
    initialInviteBootRef.current = readInitialListenTogetherBootState();
  }

  // Navigation
  const [activeSection, setActiveSectionState] = useState<NavSection>(() =>
    initialInviteBootRef.current?.open ? 'settings' : 'home'
  );
  const [aiOverlayOpen, setAiOverlayOpen] = useState(false);
  const [aiMessages, setAiMessages] = useState<AiConversationTurn[]>([]);
  const [aiDraftPrompt, setAiDraftPrompt] = useState('');
  const aiOverlayOpenRef = useRef(false);
  const pushedAiHistoryRef = useRef(false);
  useEffect(() => {
    aiOverlayOpenRef.current = aiOverlayOpen;
  }, [aiOverlayOpen]);

  const setActiveSection = useCallback((section: NavSection) => {
    if (aiOverlayOpenRef.current) {
      aiOverlayOpenRef.current = false;
      setAiOverlayOpen(false);
      if (pushedAiHistoryRef.current && typeof window !== 'undefined') {
        pushedAiHistoryRef.current = false;
        try {
          if (window.history.state && (window.history.state as Record<string, unknown>).wcOverlay === 'ai') {
            window.history.replaceState(null, '');
          }
        } catch {}
      }
    }
    setActiveSectionState(section);
  }, []);

  const openAiOverlay = useCallback(() => {
    if (!aiOverlayOpenRef.current) {
      if (typeof window !== 'undefined' && !pushedAiHistoryRef.current) {
        try {
          window.history.pushState({ wcOverlay: 'ai' }, '');
          pushedAiHistoryRef.current = true;
        } catch {}
      }
      aiOverlayOpenRef.current = true;
      setAiOverlayOpen(true);
    }
  }, []);

  const closeAiOverlay = useCallback(() => {
    if (!aiOverlayOpenRef.current) return;
    aiOverlayOpenRef.current = false;
    setAiOverlayOpen(false);
    if (pushedAiHistoryRef.current && typeof window !== 'undefined') {
      pushedAiHistoryRef.current = false;
      try {
        if (window.history.state && (window.history.state as Record<string, unknown>).wcOverlay === 'ai') {
          window.history.back();
        }
      } catch {}
    }
  }, []);

  const clearAiConversation = useCallback(() => {
    setAiMessages([]);
    setAiDraftPrompt('');
  }, []);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<{ title: string; artist: string; artwork?: string } | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<{ name: string; artwork?: string } | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<ExploreCategory | null>(null);
  const exploreScrollTopRef = useRef<number>(0);

  const navigateToAlbum = useCallback((album: { title: string; artist: string; artwork?: string }) => {
    setSelectedAlbum(album);
    setActiveSection('album');
  }, []);

  const navigateToArtist = useCallback((artist: { name: string; artwork?: string }) => {
    setSelectedArtist(artist);
    setActiveSection('artist');
  }, []);

  const navigateToCategory = useCallback((category: ExploreCategory) => {
    if (typeof window !== 'undefined') {
      exploreScrollTopRef.current = window.scrollY || window.pageYOffset || 0;
    }
    setSelectedCategory(category);
    setActiveSection('category');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigateBackFromCategory = useCallback(() => {
    setActiveSection('discover');
  }, []);

  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<'artwork' | 'lyrics' | 'queue' | 'eq'>('artwork');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');

  // Auth (Official Firebase Google Authentication — separate from YouTube Music authorization)
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authSigningIn, setAuthSigningIn] = useState(false);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(null);
  }, []);

  // Feed & Providers
  const [homeFeed, setHomeFeed] = useState<HomeFeedPayload | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatus[]>([]);
  const [exploreCategories, setExploreCategories] = useState<ExploreCategory[]>(
    () => loadCachedExploreCategories()?.categories || []
  );
  const [exploreCategoriesLoading, setExploreCategoriesLoading] = useState(false);

  // Player
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isResolvingPlayback, setIsResolvingPlayback] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [autoplay, setAutoplay] = useState(true);
  const [playbackSpeed, setPlaybackSpeedState] = useState(1);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepTimerEndOfTrack, setSleepTimerEndOfTrackState] = useState(false);
  const sleepTimerEndOfTrackRef = useRef(false);
  useEffect(() => {
    sleepTimerEndOfTrackRef.current = sleepTimerEndOfTrack;
  }, [sleepTimerEndOfTrack]);
  const [dynamicPalette, setDynamicPalette] = useState<DynamicPalette>({
    primary: '#d97706',
    secondary: '#78350f',
    rgb: [217, 119, 6],
    secondaryRgb: [146, 64, 14],
  });
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [youtubeAnchorRect, setYouTubeAnchorRect] = useState<YouTubeAnchorRect | null>(null);
  const [activePlaybackEngine, setActivePlaybackEngine] = useState<'audio' | 'youtube' | 'spotify'>('audio');
  const activePlaybackEngineRef = useRef<'audio' | 'youtube' | 'spotify'>('audio');

  useEffect(() => {
    activePlaybackEngineRef.current = activePlaybackEngine;
  }, [activePlaybackEngine]);

  const nativeMedia3ActiveRef = useRef(false);
  const [activeRouteType, setActiveRouteType] = useState<string>('phone-speaker');
  const activeLoudnessGainDbRef = useRef<number>(0);
  const activeTrackAnalysisRef = useRef<AutomixTrackAnalysis | null>(null);
  const nextTrackAnalysisRef = useRef<AutomixTrackAnalysis | null>(null);
  const automixTriggeredTrackIdRef = useRef<string | null>(null);
  const pendingAutomixTransitionRef = useRef<{ crossfadeSeconds?: number; startTime?: number } | null>(null);
  const activeTransitionOverrideRef = useRef<{ crossfadeSeconds?: number; startTime?: number } | null>(null);
  const nextTrackRef = useRef<() => Promise<void>>(async () => {});

  // Lyrics
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [trackLyricsSource, setTrackLyricsSource] = useState<'auto' | LyricsProviderId>('auto');

  // Library & Storage
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [savedAlbums, setSavedAlbums] = useState<AlbumSummary[]>([]);
  const [favoriteArtists, setFavoriteArtists] = useState<ArtistSummary[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [listeningStats, setListeningStats] = useState<ListeningStats>(EMPTY_LISTENING_STATS);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [localFiles, setLocalFiles] = useState<StoredAudioFile[]>([]);
  const [nativeLocalTracks, setNativeLocalTracks] = useState<Track[]>([]);
  const [nativeAudioScanning, setNativeAudioScanning] = useState(false);
  const [nativeAudioPermissionGranted, setNativeAudioPermissionGranted] = useState<boolean | null>(null);
  const [offlineFiles, setOfflineFiles] = useState<StoredAudioFile[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [downloadQueue, setDownloadQueue] = useState<DownloadTaskItem[]>([]);
  const [offlineSubscribedPlaylistIds, setOfflineSubscribedPlaylistIds] = useState<string[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStatsSummary>({
    localCount: 0,
    offlineCount: 0,
    totalBytes: 0,
    audioBytes: 0,
    offlineAudioBytes: 0,
    localAudioBytes: 0,
    artworkBytes: 0,
    lyricsBytes: 0,
  });
  const [legacyRecovery, setLegacyRecovery] = useState<LegacyRecoverySummary | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    try {
      const localPlayback = readPlaybackSettingsFromLocalStorage();
      const savedTheme = localStorage.getItem('wc_theme');
      const savedAccent = readPersistedAccentKey();
      const savedGlass = localStorage.getItem('wc_glass');
      const savedGlassLevelRaw = localStorage.getItem('wc_glass_level');
      const savedAppIcon = readPersistedAppIconId();
      const validGlass =
        savedGlass === 'subtle' || savedGlass === 'balanced' || savedGlass === 'rich'
          ? savedGlass
          : undefined;
      const parsedLevel =
        savedGlassLevelRaw !== null && savedGlassLevelRaw !== ''
          ? clampGlassLevel(Number(savedGlassLevelRaw), getPresetDefaultLevel(validGlass))
          : undefined;
      return {
        ...DEFAULT_PREFERENCES,
        ...localPlayback,
        appIcon: savedAppIcon || DEFAULT_SELECTABLE_APP_ICON.id,
        ...(savedTheme === 'light' ||
        savedTheme === 'dark' ||
        savedTheme === 'system' ||
        savedTheme === 'amoled'
          ? { theme: savedTheme }
          : {}),
        ...(savedAccent ? { accentColor: savedAccent } : {}),
        ...(validGlass ? { glassIntensity: validGlass } : {}),
        ...(typeof parsedLevel === 'number'
          ? { glassIntensityLevel: parsedLevel }
          : validGlass
          ? { glassIntensityLevel: getPresetDefaultLevel(validGlass) }
          : {}),
      };
    } catch {
      return {
        ...DEFAULT_PREFERENCES,
        appIcon: readPersistedAppIconId() || DEFAULT_SELECTABLE_APP_ICON.id,
      };
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Multi-Source Audio Architecture state
  const [audioSources, setAudioSources] = useState<AudioSourceDescriptor[]>([]);
  const [audioSourcesLoading, setAudioSourcesLoading] = useState(false);
  const [activeAudioInfo, setActiveAudioInfo] = useState<AudioStreamInfo | null>(null);
  const [resolvedSource, setResolvedSource] = useState<ResolvedPlaybackSource | null>(null);
  const [sourceResolutionAttempts, setSourceResolutionAttempts] = useState<SourceResolutionAttempt[]>([]);
  const [availableStreamCandidates, setAvailableStreamCandidates] = useState<ResolvedStreamCandidate[]>([]);
  const [activeOfficialVideoCandidate, setActiveOfficialVideoCandidate] = useState<OfficialVideoCandidate | null>(null);
  const [officialVideoModal, setOfficialVideoModal] = useState<OfficialVideoCandidate | null>(null);
  const [settingsSubView, setSettingsSubView] = useState<SettingsSubView>(() =>
    initialInviteBootRef.current?.open ? 'listenTogether' : 'main'
  );

  // Real Firestore Listen Together session state
  const [publicAppOrigin, setPublicAppOrigin] = useState<string | null>(() => resolveInviteBaseUrl(null));
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    initialInviteBootRef.current?.open ? initialInviteBootRef.current.code : null
  );
  const [joinPartySheetOpen, setJoinPartySheetOpen] = useState<boolean>(() =>
    Boolean(initialInviteBootRef.current?.open)
  );
  const [activeSessionCode, setActiveSessionCode] = useState<string | null>(null);
  const [listenTogetherSession, setListenTogetherSession] = useState<ListenTogetherSessionData | null>(null);
  const [listenTogetherParticipants, setListenTogetherParticipants] = useState<ListenTogetherParticipantData[]>([]);
  const [listenTogetherBusy, setListenTogetherBusy] = useState(false);
  const [listenTogetherError, setListenTogetherError] = useState<string | null>(null);
  const [listenTogetherSyncNote, setListenTogetherSyncNote] = useState<string | null>(null);
  const isGuestSyncingRef = useRef(false);
  const lastGuestSyncedKeyRef = useRef('');
  const lastHostBroadcastKeyRef = useRef('');
  const resumingPendingInviteRef = useRef(false);
  const listenTogetherSessionRef = useRef<ListenTogetherSessionData | null>(null);
  useEffect(() => {
    listenTogetherSessionRef.current = listenTogetherSession;
  }, [listenTogetherSession]);

  // YouTube Music Account & Library Sync state (authenticated Express backend + per-UID cache)
  const [ytMusicStatus, setYtMusicStatus] = useState<YouTubeMusicAccountStatus | null>(null);
  const [ytMusicConnecting, setYtMusicConnecting] = useState(false);
  const [ytMusicSyncing, setYtMusicSyncing] = useState(false);
  const [ytMusicLibrary, setYtMusicLibrary] = useState<YouTubeMusicLibrarySync | null>(null);
  const [ytmPlaylistDetailsByKey, setYtmPlaylistDetailsByKey] = useState<
    Record<string, YouTubeMusicPlaylistDetail>
  >({});
  const [loadingRemotePlaylistId, setLoadingRemotePlaylistId] = useState<string | null>(null);
  const [loadingMorePlaylistId, setLoadingMorePlaylistId] = useState<string | null>(null);
  const [loadingMoreLiked, setLoadingMoreLiked] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [remotePlaylistErrors, setRemotePlaylistErrors] = useState<Record<string, string>>({});
  const ytmPlaylistDetailsRef = useRef<Record<string, YouTubeMusicPlaylistDetail>>({});
  useEffect(() => {
    ytmPlaylistDetailsRef.current = ytmPlaylistDetailsByKey;
  }, [ytmPlaylistDetailsByKey]);
  const ytmPlaylistInFlightRef = useRef<Set<string>>(new Set());
  const ytmAutoSyncAttemptKeyRef = useRef<string>('');
  const ytmProfileGenRef = useRef<number>(0);
  const ytmLibraryPageInFlightRef = useRef<{ liked: boolean; history: boolean }>({
    liked: false,
    history: false,
  });

  // Optional Spotify OAuth state
  const [spotifyStatus, setSpotifyStatus] = useState<SpotifyConnectionStatus | null>(null);
  const [spotifyConnecting, setSpotifyConnecting] = useState(false);
  const [spotifySyncing, setSpotifySyncing] = useState(false);
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<Playlist[]>([]);
  const [spotifyLibrary, setSpotifyLibrary] = useState<SpotifyLibrarySync | null>(null);
  const [spotifySessionToken, setSpotifySessionToken] = useState<string | null>(null);

  // ListenBrainz, Last.fm & Discord OAuth / Scrobbling state
  const [listenBrainzStatus, setListenBrainzStatus] = useState<ListenBrainzConnectionStatus | null>(null);
  const [lastFmStatus, setLastFmStatus] = useState<LastFmConnectionStatus | null>(null);
  const [lastFmConnecting, setLastFmConnecting] = useState(false);
  const [discordStatus, setDiscordStatus] = useState<DiscordConnectionStatus | null>(null);
  const [discordConnecting, setDiscordConnecting] = useState(false);

  const ytControllerRef = useRef<YouTubeController | null>(null);
  const playbackAttemptRef = useRef(0);
  const paletteTokenRef = useRef(0);
  const paletteAbortRef = useRef<AbortController | null>(null);
  const activeSessionSecRef = useRef(0);
  const pendingStatsSecRef = useRef(0);
  const sessionPlayCountedRef = useRef(false);
  const sessionScrobbledRef = useRef(false);
  const playSessionIdRef = useRef('');
  const sessionTrackRef = useRef<Track | null>(null);
  const resolvedCandidatesRef = useRef<ResolvedStreamCandidate[]>([]);
  const resolvedSourceRef = useRef<ResolvedPlaybackSource | null>(null);
  const ytStartupTimerRef = useRef<number | null>(null);
  const ytPlaybackConfirmedAttemptRef = useRef<number>(0);
  const ytFallbackInFlightAttemptRef = useRef<number>(0);
  const ytResolveAbortRef = useRef<AbortController | null>(null);
  const ytFallbackAbortRef = useRef<AbortController | null>(null);
  const ytUsedCachedUrlAttemptRef = useRef<number>(0);
  const ytCacheRetriedAttemptRef = useRef<number>(0);
  const playbackTimingRef = useRef<{
    attemptId: number;
    trackId: string;
    videoId?: string;
    title: string;
    tapMs: number;
    resolvedMs: number | null;
    firstByteMs: number | null;
    firstByteLogged: boolean;
    firstPlayingLogged: boolean;
    cacheStatus: 'none' | 'cache' | 'prefetch' | 'prefetch-inflight';
  } | null>(null);
  const failedSourceIdsRef = useRef<Set<string>>(new Set());
  const isFailingOverRef = useRef(false);
  const currentTimeRef = useRef(0);
  const spotifyStatusRef = useRef<SpotifyConnectionStatus | null>(spotifyStatus);
  const spotifySessionTokenRef = useRef<string | null>(spotifySessionToken);
  const listenBrainzStatusRef = useRef<ListenBrainzConnectionStatus | null>(listenBrainzStatus);
  const lastFmStatusRef = useRef<LastFmConnectionStatus | null>(lastFmStatus);
  const activeUidRef = useRef<string | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const accountSessionGenRef = useRef(0);
  const accountAbortControllerRef = useRef<AbortController | null>(null);
  const homeFeedAbortRef = useRef<AbortController | null>(null);
  const downloadAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const downloadQueueRef = useRef<DownloadTaskItem[]>(downloadQueue);
  const offlineSubscribedPlaylistIdsRef = useRef<string[]>(offlineSubscribedPlaylistIds);
  const activeDownloadIdsRef = useRef<Set<string>>(new Set());
  const downloadActionIntentRef = useRef<Map<string, 'pause' | 'cancel' | 'account_switch'>>(new Map());
  const partialDownloadBuffersRef = useRef<
    Map<
      string,
      {
        chunks: Uint8Array[];
        receivedBytes: number;
        totalBytes: number | null;
        contentType: string;
        supportsRangeResume: boolean;
        actualQualityLabel?: string;
        actualCodec?: AudioCodec;
        actualBitrateKbps?: number;
        isLossless?: boolean;
      }
    >
  >(new Map());
  const isProcessingDownloadQueueRef = useRef(false);
  const playlistsRef = useRef(playlists);
  const likedTracksRef = useRef(likedTracks);
  const savedAlbumsRef = useRef(savedAlbums);
  const favoriteArtistsRef = useRef(favoriteArtists);
  const historyRef = useRef(history);
  const homeFeedRef = useRef<HomeFeedPayload | null>(homeFeed);
  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);
  const autoplayRef = useRef(autoplay);
  const prefsRef = useRef(preferences);
  const userRef = useRef<User | null>(user);
  const localFilesRef = useRef(localFiles);
  const offlineFilesRef = useRef(offlineFiles);
  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentTrackRef = useRef(currentTrack);

  useEffect(() => { homeFeedRef.current = homeFeed; }, [homeFeed]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { indexRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { shuffleRef.current = shuffle; }, [shuffle]);
  useEffect(() => { repeatRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { autoplayRef.current = autoplay; }, [autoplay]);
  useEffect(() => { prefsRef.current = preferences; }, [preferences]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { localFilesRef.current = localFiles; }, [localFiles]);
  useEffect(() => { offlineFilesRef.current = offlineFiles; }, [offlineFiles]);
  useEffect(() => { downloadQueueRef.current = downloadQueue; }, [downloadQueue]);
  useEffect(() => { offlineSubscribedPlaylistIdsRef.current = offlineSubscribedPlaylistIds; }, [offlineSubscribedPlaylistIds]);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);
  useEffect(() => { currentTimeRef.current = currentTime; }, [currentTime]);
  useEffect(() => { spotifyStatusRef.current = spotifyStatus; }, [spotifyStatus]);
  useEffect(() => { listenBrainzStatusRef.current = listenBrainzStatus; }, [listenBrainzStatus]);
  useEffect(() => { lastFmStatusRef.current = lastFmStatus; }, [lastFmStatus]);
  useEffect(() => { playlistsRef.current = playlists; }, [playlists]);
  useEffect(() => { likedTracksRef.current = likedTracks; }, [likedTracks]);
  useEffect(() => { savedAlbumsRef.current = savedAlbums; }, [savedAlbums]);
  useEffect(() => { favoriteArtistsRef.current = favoriteArtists; }, [favoriteArtists]);
  useEffect(() => { historyRef.current = history; }, [history]);
  useEffect(() => {
    spotifySessionTokenRef.current = spotifySessionToken;
    spotifyPlayer.setSessionToken(spotifySessionToken);
  }, [spotifySessionToken]);

  const getAccountOwnerKey = useCallback(
    () => normalizeVerifiedUid(activeUidRef.current || userRef.current?.uid) || '',
    []
  );

  const isActiveAccountSession = useCallback(
    (expectedUid: string | null | undefined, expectedGen: number) => {
      const normalized = normalizeVerifiedUid(expectedUid);
      if (!normalized) return false;
      return activeUidRef.current === normalized && accountSessionGenRef.current === expectedGen;
    },
    []
  );

  const buildIntegrationHeaders = useCallback(
    async (includeJsonContentType = false): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {};
      const idToken = await getVerifiedFirebaseIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      if (includeJsonContentType) {
        headers['Content-Type'] = 'application/json';
      }
      if (spotifySessionTokenRef.current) {
        headers['x-spotify-session'] = spotifySessionTokenRef.current;
      }
      return headers;
    },
    []
  );

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshStorageState = useCallback(
    async (explicitUid?: string | null, expectedGen?: number) => {
      const uid = normalizeVerifiedUid(explicitUid ?? getAccountOwnerKey());
      const gen = expectedGen ?? accountSessionGenRef.current;
      if (!uid) {
        setLocalFiles([]);
        setOfflineFiles([]);
        setStorageStats({
          localCount: 0,
          offlineCount: 0,
          totalBytes: 0,
          audioBytes: 0,
          offlineAudioBytes: 0,
          localAudioBytes: 0,
          artworkBytes: 0,
          lyricsBytes: 0,
        });
        return;
      }
      const [locals, offlines, stats] = await Promise.all([
        listAudioFiles('local', uid),
        listAudioFiles('offline', uid),
        getStorageStats(uid),
      ]);
      if (!isActiveAccountSession(uid, gen)) return;

      const validOfflines: StoredAudioFile[] = [];
      let invalidatedCount = 0;
      for (const record of offlines) {
        const validation = validateStoredAudioAssociation(record);
        if (!validation.valid) {
          invalidatedCount++;
          await deleteAudioFile(record.id, uid).catch(() => {});
          continue;
        }
        validOfflines.push(record);
      }
      if (!isActiveAccountSession(uid, gen)) return;

      const updatedStats = invalidatedCount > 0 ? await getStorageStats(uid) : stats;
      if (!isActiveAccountSession(uid, gen)) return;

      const hydratedLocals = locals
        .map((record) =>
          record.artworkDataUrl
            ? {
                ...record,
                track: {
                  ...record.track,
                  artwork: record.artworkDataUrl,
                },
              }
            : record
        )
        .sort((a, b) => b.addedAt - a.addedAt);
      const hydratedOfflines = validOfflines
        .map((record) =>
          record.artworkDataUrl
            ? {
                ...record,
                track: {
                  ...record.track,
                  artwork: record.artworkDataUrl,
                },
              }
            : record
        )
        .sort((a, b) => b.addedAt - a.addedAt);
      setLocalFiles(hydratedLocals);
      setOfflineFiles(hydratedOfflines);
      setStorageStats(updatedStats);
    },
    [getAccountOwnerKey, isActiveAccountSession]
  );

  const requestStoragePersistence = useCallback(async (): Promise<boolean> => {
    const uid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    const res = await requestPersistentStorage();
    if (uid && isActiveAccountSession(uid, gen)) {
      await refreshStorageState(uid, gen);
    }
    if (!res.supported) {
      pushToast('Persistent storage API is not supported by this browser.', 'info');
      return false;
    }
    if (res.granted) {
      pushToast('Persistent browser storage granted for your offline music library.', 'success');
    } else {
      pushToast(
        'Browser kept storage in best-effort mode. Bookmark or install WaveChord as a PWA to grant persistence.',
        'info'
      );
    }
    return res.granted;
  }, [getAccountOwnerKey, isActiveAccountSession, pushToast, refreshStorageState]);

  // Apply theme (including live System preference), AMOLED, accent, Liquid Glass, and reduced motion classes cleanly to <html>
  useEffect(() => {
    const root = document.documentElement;
    const mq = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

    const applyResolvedTheme = () => {
      const mode = preferences.theme;
      const resolved =
        mode === 'system' ? (mq?.matches ? 'dark' : 'light') : mode;
      const isDark = resolved === 'dark' || resolved === 'amoled';

      root.classList.toggle('dark', isDark);
      root.classList.toggle('amoled', resolved === 'amoled');
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = isDark ? 'dark' : 'light';

      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#000000' : '#ffffff');
      }
    };

    applyResolvedTheme();

    const safeAccent = normalizeAccentKey(preferences.accentColor, DEFAULT_ACCENT_KEY);
    try {
      localStorage.setItem('wc_theme', preferences.theme);
      localStorage.setItem(LOCAL_STORAGE_ACCENT_KEY, safeAccent);
      localStorage.setItem('wc_glass', preferences.glassIntensity || 'rich');
      if (typeof preferences.glassIntensityLevel === 'number') {
        localStorage.setItem('wc_glass_level', String(clampGlassLevel(preferences.glassIntensityLevel)));
      }
    } catch {}

    root.setAttribute('data-accent', safeAccent);
    const applyGlass = () => {
      applyLiquidGlassTokens(
        root,
        preferences.glassIntensity,
        preferences.glassIntensityLevel,
        Boolean(preferences.reduceMotion)
      );
    };
    applyGlass();

    const rtMq =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-transparency: reduce)')
        : null;

    if (!preferences.dynamicArtworkColors) {
      root.style.setProperty('--wc-dynamic-r', '140');
      root.style.setProperty('--wc-dynamic-g', '145');
      root.style.setProperty('--wc-dynamic-b', '165');
      root.style.setProperty('--wc-dynamic2-r', '96');
      root.style.setProperty('--wc-dynamic2-g', '104');
      root.style.setProperty('--wc-dynamic2-b', '128');
    } else {
      root.style.setProperty('--wc-dynamic-r', String(dynamicPalette.rgb[0]));
      root.style.setProperty('--wc-dynamic-g', String(dynamicPalette.rgb[1]));
      root.style.setProperty('--wc-dynamic-b', String(dynamicPalette.rgb[2]));
      const sec = dynamicPalette.secondaryRgb || dynamicPalette.rgb;
      root.style.setProperty('--wc-dynamic2-r', String(sec[0]));
      root.style.setProperty('--wc-dynamic2-g', String(sec[1]));
      root.style.setProperty('--wc-dynamic2-b', String(sec[2]));
    }

    // Appearance Settings: Font, Motion, Blur, Blend & Glass Modifiers
    root.setAttribute('data-font', preferences.fontStyle || 'default');
    root.classList.toggle('wc-font-legacy', preferences.fontStyle === 'legacy');

    root.classList.toggle('wc-reduce-animation', Boolean(preferences.reduceAnimation));
    root.setAttribute('data-reduce-animation', String(Boolean(preferences.reduceAnimation)));

    root.classList.toggle('wc-reduce-dynamic-blur', Boolean(preferences.reduceDynamicBlur));
    root.setAttribute('data-reduce-dynamic-blur', String(Boolean(preferences.reduceDynamicBlur)));

    root.classList.toggle('wc-disable-blend', Boolean(preferences.disableBlendEffects));
    root.setAttribute('data-disable-blend', String(Boolean(preferences.disableBlendEffects)));

    root.classList.toggle('wc-no-liquid-glass', preferences.liquidGlassEnabled === false);
    root.classList.toggle('wc-perf-glass', Boolean(preferences.betterPerformanceForGlass));
    root.classList.toggle('wc-progressive-blur', Boolean(preferences.progressiveBlurEnabled));
    root.classList.toggle('wc-high-performance', Boolean(preferences.highPerformanceMode));
    root.setAttribute('data-high-performance', String(Boolean(preferences.highPerformanceMode)));

    if (preferences.reduceMotion || preferences.reduceAnimation) {
      root.classList.add('reduce-motion');
    } else {
      root.classList.remove('reduce-motion');
    }

    const cleanups: Array<() => void> = [];
    if (preferences.theme === 'system' && mq) {
      const onThemeChange = () => applyResolvedTheme();
      mq.addEventListener('change', onThemeChange);
      cleanups.push(() => mq.removeEventListener('change', onThemeChange));
    }
    if (rtMq) {
      const onTransparencyChange = () => applyGlass();
      rtMq.addEventListener('change', onTransparencyChange);
      cleanups.push(() => rtMq.removeEventListener('change', onTransparencyChange));
    }
    if (cleanups.length > 0) {
      return () => cleanups.forEach((fn) => fn());
    }
  }, [
    preferences.theme,
    preferences.accentColor,
    preferences.glassIntensity,
    preferences.glassIntensityLevel,
    preferences.dynamicArtworkColors,
    preferences.reduceMotion,
    preferences.fontStyle,
    preferences.reduceAnimation,
    preferences.reduceDynamicBlur,
    preferences.disableBlendEffects,
    preferences.liquidGlassEnabled,
    preferences.betterPerformanceForGlass,
    preferences.progressiveBlurEnabled,
    dynamicPalette,
  ]);

  // Track active audio output route for speaker-aware DSP (e.g., Disable Loudness Normalization on Phone Speaker)
  useEffect(() => {
    let active = true;
    const refreshRouteType = async () => {
      try {
        const nativeInfo = await androidAudioBridge.getAudioOutputRoutes();
        if (!active) return;
        if (nativeInfo?.activeRouteType) {
          setActiveRouteType(nativeInfo.activeRouteType);
          return;
        }
        if (nativeInfo?.routes?.length) {
          const activeRoute = nativeInfo.routes.find((r) => r.isActive) || nativeInfo.routes[0];
          if (activeRoute?.routeType) {
            setActiveRouteType(activeRoute.routeType);
            return;
          }
        }
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!active) return;
          const outputs = devices.filter((d) => d.kind === 'audiooutput');
          const primary = outputs.find((d) => d.deviceId === 'default') || outputs[0];
          const label = (primary?.label || '').toLowerCase();
          if (/usb|dac|dongle|fiio|moondrop|chord|topping/.test(label)) {
            setActiveRouteType('usb-dac');
          } else if (/bluetooth|airpods|buds|wf-|wh-|headset|earbuds/.test(label)) {
            setActiveRouteType('bluetooth-earbuds');
          } else if (/headphone|wired|aux|3\.5mm|line out/.test(label)) {
            setActiveRouteType('wired-headphones');
          } else if (outputs.length > 0 && /hdmi|display|bose|sonos|marshall/.test(label)) {
            setActiveRouteType('external-speaker');
          } else {
            setActiveRouteType('phone-speaker');
          }
        }
      } catch {
        // Keep current route type if enumeration is restricted
      }
    };

    refreshRouteType();
    const unsubscribeNativeRoutes = androidAudioBridge.subscribeAudioRouteChanges(() => {
      void refreshRouteType();
    });
    const onDeviceChange = () => {
      void refreshRouteType();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      active = false;
      unsubscribeNativeRoutes();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, []);

  // Sync full DSP graph & native Kotlin Media3 DSP processor whenever audio settings or active route change
  useEffect(() => {
    const normalizedBands = migrateLegacyEqBands(preferences.eqBands);
    const bitPerfect = preferences.bitPerfectMode || 'off';
    const precision = preferences.outputPrecision || 'float32';
    const eqMode = preferences.eqMode || 'manual';
    const dynWarmth = preferences.dynamicToneWarmth ?? 0;
    const dynMid = preferences.dynamicToneMidrange ?? 0;
    const dynSpread = preferences.dynamicToneSpread || 'broad';
    const balance = preferences.stereoBalance ?? 0;

    audioEngine.setDspConfig({
      eqEnabled: Boolean(preferences.eqEnabled),
      eqMode,
      eqGains: normalizedBands,
      dynamicToneWarmth: dynWarmth,
      dynamicToneMidrange: dynMid,
      dynamicToneSpread: dynSpread,
      stereoBalance: balance,
      bassBoostDb: Math.max(0, Math.min(12, preferences.bassBoost || 0)),
      spatialAudioEnabled: Boolean(preferences.spatialAudioEnabled),
      loudnessNormalization: preferences.loudnessNormalization !== false,
      disableNormalizationOnSpeaker: preferences.disableNormalizationOnSpeaker !== false,
      activeRouteType,
      loudnessGainDb: activeLoudnessGainDbRef.current,
      bitPerfectMode: bitPerfect,
      outputPrecision: precision,
      skipSilenceEnabled: Boolean(preferences.skipSilenceEnabled),
    });

    androidAudioBridge
      .setDspSettings({
        outputPrecision: precision,
        preferUsbDac: Boolean(preferences.preferUsbDac),
        bitPerfectMode: bitPerfect,
        loudnessNormalization: preferences.loudnessNormalization !== false,
        disableNormalizationOnSpeaker: preferences.disableNormalizationOnSpeaker !== false,
        loudnessGainDb: activeLoudnessGainDbRef.current,
        automixEnabled: Boolean(preferences.automixEnabled),
        automixPerformance: preferences.automixPerformance || 'balanced',
        skipSilenceEnabled: Boolean(preferences.skipSilenceEnabled),
        fadeOutBeforePausing: preferences.fadeOutBeforePausing !== false,
        spatialAudioEnabled: Boolean(preferences.spatialAudioEnabled),
        eqEnabled: Boolean(preferences.eqEnabled),
        eqMode,
        eqPreset: preferences.eqPreset || 'Flat',
        eqBands: normalizedBands,
        dynamicToneWarmth: dynWarmth,
        dynamicToneMidrange: dynMid,
        dynamicToneSpread: dynSpread,
        stereoBalance: balance,
        bassBoost: Math.max(0, Math.min(12, preferences.bassBoost || 0)),
        crossfadeSeconds: preferences.crossfadeSeconds || 0,
      })
      .catch(() => {});

    androidAudioBridge.setCrossfadeNative(preferences.crossfadeSeconds || 0).catch(() => {});
  }, [
    preferences.eqEnabled,
    preferences.eqMode,
    preferences.eqPreset,
    preferences.eqBands,
    preferences.dynamicToneWarmth,
    preferences.dynamicToneMidrange,
    preferences.dynamicToneSpread,
    preferences.stereoBalance,
    preferences.bassBoost,
    preferences.spatialAudioEnabled,
    preferences.loudnessNormalization,
    preferences.disableNormalizationOnSpeaker,
    preferences.bitPerfectMode,
    preferences.outputPrecision,
    preferences.preferUsbDac,
    preferences.automixEnabled,
    preferences.automixPerformance,
    preferences.skipSilenceEnabled,
    preferences.fadeOutBeforePausing,
    preferences.crossfadeSeconds,
    activeRouteType,
  ]);

  // Keep Automix thread-pool limit and model manager hydrated
  useEffect(() => {
    automixModelManager.init().catch(() => {});
  }, []);

  useEffect(() => {
    automixEngine.setPerformanceMode(preferences.automixPerformance || 'balanced');
  }, [preferences.automixPerformance]);

  // Analyze current & upcoming tracks for LUFS loudness normalization, Skip Silence, and AutoMix transition planning
  useEffect(() => {
    activeTrackAnalysisRef.current = null;
    nextTrackAnalysisRef.current = null;
    automixTriggeredTrackIdRef.current = null;
    activeLoudnessGainDbRef.current = 0;
    audioEngine.setTrackLoudnessLufs(null);
    audioEngine.setSilenceIntervals([]);

    const cur = currentTrack;
    if (!cur || activePlaybackEngine !== 'audio') return;

    const needsAnalysis =
      Boolean(preferences.automixEnabled) ||
      Boolean(preferences.skipSilenceEnabled) ||
      preferences.loudnessNormalization !== false;
    if (!needsAnalysis) return;

    const currentUrl =
      resolvedSource?.trackId === cur.id && resolvedSource.playbackRef
        ? resolvedSource.playbackRef
        : cur.playbackRef;
    const isAnalyzeableUrl =
      Boolean(currentUrl) &&
      (currentUrl.startsWith('http://') ||
        currentUrl.startsWith('https://') ||
        currentUrl.startsWith('/') ||
        currentUrl.startsWith('blob:'));
    if (!isAnalyzeableUrl) return;

    let cancelled = false;
    const analysisAbort = new AbortController();
    const perfMode = preferences.automixPerformance || 'balanced';

    const analyzeUrl = async (trackId: string, url: string) => {
      if (androidAudioBridge.isNativeAndroidMedia3Available() && !url.startsWith('blob:')) {
        const resolved = url.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${url}`
          : url;
        const nativeAnalysis = await androidAudioBridge.analyzeTrackNativeForAutomix(trackId, resolved, perfMode);
        if (nativeAnalysis) return nativeAnalysis;
      }
      return automixEngine.analyzeTrack(trackId, url, analysisAbort.signal);
    };

    void analyzeUrl(cur.id, currentUrl).then((analysis) => {
      if (cancelled || !analysis) return;
      activeTrackAnalysisRef.current = analysis;
      const gainDb = computeReplayGainDb(analysis.integratedLufs);
      activeLoudnessGainDbRef.current = gainDb;
      audioEngine.setTrackLoudnessLufs(analysis.integratedLufs);
      audioEngine.setSilenceIntervals(analysis.silentSegments);
      if (androidAudioBridge.isNativeAndroidMedia3Available()) {
        const p = prefsRef.current;
        androidAudioBridge
          .setDspSettings({
            outputPrecision: p.outputPrecision || 'float32',
            preferUsbDac: Boolean(p.preferUsbDac),
            bitPerfectMode: p.bitPerfectMode || 'off',
            loudnessNormalization: p.loudnessNormalization !== false,
            disableNormalizationOnSpeaker: p.disableNormalizationOnSpeaker !== false,
            loudnessGainDb: gainDb,
            automixEnabled: Boolean(p.automixEnabled),
            automixPerformance: p.automixPerformance || 'balanced',
            skipSilenceEnabled: Boolean(p.skipSilenceEnabled),
            fadeOutBeforePausing: p.fadeOutBeforePausing !== false,
            spatialAudioEnabled: Boolean(p.spatialAudioEnabled),
            eqEnabled: Boolean(p.eqEnabled),
            eqMode: p.eqMode || 'manual',
            eqPreset: p.eqPreset || 'Flat',
            eqBands: migrateLegacyEqBands(p.eqBands),
            dynamicToneWarmth: p.dynamicToneWarmth ?? 0,
            dynamicToneMidrange: p.dynamicToneMidrange ?? 0,
            dynamicToneSpread: p.dynamicToneSpread || 'broad',
            stereoBalance: p.stereoBalance ?? 0,
            bassBoost: Math.max(0, Math.min(12, p.bassBoost || 0)),
            crossfadeSeconds: p.crossfadeSeconds || 0,
          })
          .catch(() => {});
      }
    });

    if (preferences.automixEnabled && currentIndex >= 0 && currentIndex + 1 < queue.length) {
      const nextItem = queue[currentIndex + 1];
      const nextYtId = nextItem ? extractValidTrackYoutubeVideoId(nextItem) : null;
      const cachedEntry = nextYtId ? getCachedYtmStreamUrl(nextYtId) : null;
      const cachedNextYtUrl = cachedEntry?.result?.ok ? cachedEntry.result.url : undefined;
      const nextAnalyzableUrl =
        nextItem?.playbackRef &&
        (nextItem.playbackRef.startsWith('http://') ||
          nextItem.playbackRef.startsWith('https://') ||
          nextItem.playbackRef.startsWith('/') ||
          nextItem.playbackRef.startsWith('blob:'))
          ? nextItem.playbackRef
          : cachedNextYtUrl;
      if (nextItem && nextAnalyzableUrl) {
        audioEngine.preloadTrack(nextAnalyzableUrl).catch(() => {});
        void analyzeUrl(nextItem.id, nextAnalyzableUrl).then((nextAnalysis) => {
          if (cancelled || !nextAnalysis) return;
          nextTrackAnalysisRef.current = nextAnalysis;
        });
      }
    }

    return () => {
      cancelled = true;
      analysisAbort.abort();
    };
  }, [
    currentTrack,
    currentIndex,
    queue,
    resolvedSource?.trackId,
    resolvedSource?.playbackRef,
    activePlaybackEngine,
    preferences.automixEnabled,
    preferences.automixPerformance,
    preferences.skipSilenceEnabled,
    preferences.loudnessNormalization,
  ]);

  // Boot: hydrate device-shared preferences only (theme, accent, EQ, sources) + native Android DataStore settings
  // Personal library data is strictly hydrated per verified Firebase UID after authReady.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [devicePrefs, nativeAudioPrefs] = await Promise.all([
          loadDevicePreferences(),
          androidAudioBridge.loadNativeAudioSettings(),
          preserveLegacyDataInRecoveryVault().catch(() => null),
        ]);
        if (!active) return;
        const mergedDevicePrefs: UserPreferences = nativeAudioPrefs
          ? {
              ...devicePrefs,
              ...(nativeAudioPrefs.outputPrecision ? { outputPrecision: nativeAudioPrefs.outputPrecision } : {}),
              ...(typeof nativeAudioPrefs.preferUsbDac === 'boolean' ? { preferUsbDac: nativeAudioPrefs.preferUsbDac } : {}),
              ...(nativeAudioPrefs.bitPerfectMode ? { bitPerfectMode: nativeAudioPrefs.bitPerfectMode } : {}),
              ...(typeof nativeAudioPrefs.loudnessNormalization === 'boolean'
                ? { loudnessNormalization: nativeAudioPrefs.loudnessNormalization }
                : {}),
              ...(typeof nativeAudioPrefs.disableNormalizationOnSpeaker === 'boolean'
                ? { disableNormalizationOnSpeaker: nativeAudioPrefs.disableNormalizationOnSpeaker }
                : {}),
              ...(typeof nativeAudioPrefs.automixEnabled === 'boolean' ? { automixEnabled: nativeAudioPrefs.automixEnabled } : {}),
              ...(nativeAudioPrefs.automixPerformance ? { automixPerformance: nativeAudioPrefs.automixPerformance } : {}),
              ...(typeof nativeAudioPrefs.skipSilenceEnabled === 'boolean'
                ? { skipSilenceEnabled: nativeAudioPrefs.skipSilenceEnabled }
                : {}),
              ...(typeof nativeAudioPrefs.fadeOutBeforePausing === 'boolean'
                ? { fadeOutBeforePausing: nativeAudioPrefs.fadeOutBeforePausing }
                : {}),
              ...(typeof nativeAudioPrefs.spatialAudioEnabled === 'boolean'
                ? { spatialAudioEnabled: nativeAudioPrefs.spatialAudioEnabled }
                : {}),
              ...(typeof nativeAudioPrefs.eqEnabled === 'boolean' ? { eqEnabled: nativeAudioPrefs.eqEnabled } : {}),
              ...(nativeAudioPrefs.eqMode ? { eqMode: nativeAudioPrefs.eqMode } : {}),
              ...(nativeAudioPrefs.eqPreset ? { eqPreset: nativeAudioPrefs.eqPreset } : {}),
              ...(Array.isArray(nativeAudioPrefs.eqBands) && nativeAudioPrefs.eqBands.length > 0
                ? { eqBands: migrateLegacyEqBands(nativeAudioPrefs.eqBands) }
                : {}),
              ...(typeof nativeAudioPrefs.dynamicToneWarmth === 'number'
                ? { dynamicToneWarmth: nativeAudioPrefs.dynamicToneWarmth }
                : {}),
              ...(typeof nativeAudioPrefs.dynamicToneMidrange === 'number'
                ? { dynamicToneMidrange: nativeAudioPrefs.dynamicToneMidrange }
                : {}),
              ...(nativeAudioPrefs.dynamicToneSpread ? { dynamicToneSpread: nativeAudioPrefs.dynamicToneSpread } : {}),
              ...(typeof nativeAudioPrefs.stereoBalance === 'number' ? { stereoBalance: nativeAudioPrefs.stereoBalance } : {}),
              ...(typeof nativeAudioPrefs.bassBoost === 'number' ? { bassBoost: nativeAudioPrefs.bassBoost } : {}),
            }
          : devicePrefs;
        // Only apply device preferences before an account has hydrated its merged preferences
        const syncedDevicePrefs = preserveDeviceAppIcon(mergedDevicePrefs);
        if (!hydratedUidRef.current) {
          setPreferences(syncedDevicePrefs);
        }
        try {
          localStorage.setItem('wc_theme', syncedDevicePrefs.theme);
          localStorage.setItem('wc_accent', syncedDevicePrefs.accentColor);
          localStorage.setItem('wc_glass', syncedDevicePrefs.glassIntensity || 'rich');
          if (typeof syncedDevicePrefs.glassIntensityLevel === 'number') {
            localStorage.setItem('wc_glass_level', String(clampGlassLevel(syncedDevicePrefs.glassIntensityLevel)));
          }
        } catch {}
        // Reconcile native Android launcher icon alias with WebView storage independently of auth
        const nativeIconId = await syncAppIconWithNativeAndroid();
        if (active && nativeIconId && isSelectableAppIconId(nativeIconId)) {
          setPreferences((prev) =>
            prev.appIcon === nativeIconId ? prev : { ...prev, appIcon: nativeIconId }
          );
        }
      } catch (err) {
        console.warn('Device preferences hydration warning:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Boot: subscribe to official Firebase Authentication state and listen for YouTube Music session expiry
  useEffect(() => {
    let active = true;
    const unsubExpired = onYtmSessionExpired((reason) => {
      if (!active || !activeUidRef.current) return;
      setSessionExpiredNotice(
        reason || 'Your YouTube Music session has expired. Please reconnect in Settings.'
      );
      setYtMusicStatus((prev) => ({
        connected: false,
        expired: true,
        authMode: 'innertube-device',
        authPending: false,
        deviceCode: null,
        activeProfile: null,
        availableProfiles: [],
        supportedQualityLabel: prev?.supportedQualityLabel || 'High (256 kbps AAC / 160 kbps Opus)',
        error: reason || 'Your YouTube Music session has expired. Please reconnect in Settings.',
      }));
    });

    const unsubAuth = subscribeToAppAuth((firebaseUser) => {
      if (!active) return;
      userRef.current = firebaseUser;
      setUser(firebaseUser);
      setAuthReady(true);
    });

    return () => {
      active = false;
      unsubAuth();
      unsubExpired();
    };
  }, []);

  // Fetch provider statuses & home feed (enriched with YouTube Music feed when available)
  const refreshHomeFeed = useCallback(async () => {
    homeFeedAbortRef.current?.abort();
    const controller = new AbortController();
    homeFeedAbortRef.current = controller;
    const reqGen = accountSessionGenRef.current;
    const reqProfileGen = ytmProfileGenRef.current;
    const reqUid = activeUidRef.current;

    setHomeLoading(true);
    setHomeError(null);
    try {
      const langs = prefsRef.current.preferredLanguages.join(',');
      const explicit = prefsRef.current.explicitFilter ? 'true' : 'false';
      const [statusRes, homeRes, onDeviceYtmHome] = await Promise.all([
        fetch('/api/providers/status', { signal: controller.signal }),
        fetch(`/api/home?languages=${encodeURIComponent(langs)}&explicitFilter=${explicit}`, {
          signal: controller.signal,
        }),
        reqUid
          ? getYtmHomeFeedOnDevice({ signal: controller.signal }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (
        controller.signal.aborted ||
        reqGen !== accountSessionGenRef.current ||
        reqProfileGen !== ytmProfileGenRef.current ||
        reqUid !== activeUidRef.current
      ) {
        return;
      }
      if (statusRes.ok) {
        const sData = await statusRes.json();
        setProviderStatuses(sData.providers || []);
      }
      if (!homeRes.ok) {
        throw new Error('Could not reach music catalog providers.');
      }
      const feedData = (await homeRes.json()) as HomeFeedPayload;
      if (
        controller.signal.aborted ||
        reqGen !== accountSessionGenRef.current ||
        reqProfileGen !== ytmProfileGenRef.current ||
        reqUid !== activeUidRef.current
      ) {
        return;
      }
      if (onDeviceYtmHome && onDeviceYtmHome.songs.length > 0) {
        const seen = new Set(feedData.recommended.map((t) => t.id));
        const ytmRecs = onDeviceYtmHome.songs.filter((t) => !seen.has(t.id)).slice(0, 12);
        feedData.recommended = [...ytmRecs, ...feedData.recommended].slice(0, 24);
      }
      setHomeFeed(feedData);
      if (
        reqUid &&
        hydratedUidRef.current === reqUid &&
        queueRef.current.length === 0
      ) {
        const initialQueue = [
          ...(feedData.trending || []),
          ...(feedData.recommended || []),
          ...(feedData.discoverNew || []),
        ].filter((t) => Boolean(t?.id));
        if (initialQueue.length > 0) {
          setQueue(initialQueue.slice(0, 24));
          setCurrentIndex(0);
        }
      }
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      setHomeError(err instanceof Error ? err.message : 'Unable to load discovery feed.');
    } finally {
      if (reqGen === accountSessionGenRef.current && homeFeedAbortRef.current === controller) {
        setHomeLoading(false);
      }
    }
  }, []);

  const refreshExploreCategories = useCallback(async (force = false) => {
    if (!force) {
      const cached = loadCachedExploreCategories();
      if (cached && cached.isFresh && cached.categories.length > 0) {
        setExploreCategories((prev) => (prev.length > 0 ? prev : cached.categories));
        return;
      }
    }

    setExploreCategoriesLoading(true);
    try {
      const res = await fetch('/api/explore/categories');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.categories) && data.categories.length > 0) {
          setExploreCategories(data.categories);
          saveCachedExploreCategories(data.categories);
        }
      }
    } catch {
      // Non-fatal; view keeps any cached state
    } finally {
      setExploreCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHomeFeed();
    refreshExploreCategories();
  }, [refreshHomeFeed, refreshExploreCategories]);

  // Fetch canonical production origin for Listen Together invitations (never localhost/BitChord)
  useEffect(() => {
    let active = true;
    fetch('/api/listen-together/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { appUrl?: string | null } | null) => {
        if (!active) return;
        const resolved = resolveInviteBaseUrl(data?.appUrl || null);
        if (resolved) {
          setPublicAppOrigin(resolved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Listen for browser popstate changes containing Listen Together invitation parameters
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseListenTogetherInviteFromLocation();
      if (!parsed.openListenTogether) return;
      const code = parsed.code || '';
      savePendingInviteToSession(code);
      setListenTogetherError(null);
      setPendingInviteCode(code);
      setActiveSection('settings');
      setSettingsSubView('listenTogether');
      setJoinPartySheetOpen(true);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Support Android hardware back / browser popstate / Escape key to close the WaveChord AI overlay cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleAiPopState = () => {
      if (aiOverlayOpenRef.current) {
        const state = window.history.state as Record<string, unknown> | null;
        if (!state || state.wcOverlay !== 'ai') {
          pushedAiHistoryRef.current = false;
          aiOverlayOpenRef.current = false;
          setAiOverlayOpen(false);
        }
      }
    };

    const handleAndroidBackButton = (e?: Event) => {
      if (!aiOverlayOpenRef.current) return;
      if (e && typeof (e as Event).preventDefault === 'function') {
        (e as Event).preventDefault();
      }
      closeAiOverlay();
    };

    window.addEventListener('popstate', handleAiPopState);
    document.addEventListener('backbutton', handleAndroidBackButton);

    let capAppHandle: { remove: () => void | Promise<void> } | null = null;
    const capApp = (
      window as Window & {
        Capacitor?: {
          Plugins?: {
            App?: {
              addListener?: (
                eventName: 'backButton',
                cb: () => void
              ) => { remove: () => void | Promise<void> } | Promise<{ remove: () => void | Promise<void> }>;
            };
          };
        };
      }
    ).Capacitor?.Plugins?.App;

    if (capApp?.addListener) {
      try {
        const maybeHandle = capApp.addListener('backButton', () => {
          if (aiOverlayOpenRef.current) {
            closeAiOverlay();
          }
        });
        if (maybeHandle && typeof (maybeHandle as Promise<{ remove: () => void | Promise<void> }>).then === 'function') {
          (maybeHandle as Promise<{ remove: () => void | Promise<void> }>)
            .then((h) => {
              capAppHandle = h;
            })
            .catch(() => {});
        } else if (maybeHandle) {
          capAppHandle = maybeHandle as { remove: () => void | Promise<void> };
        }
      } catch {}
    }

    return () => {
      window.removeEventListener('popstate', handleAiPopState);
      document.removeEventListener('backbutton', handleAndroidBackButton);
      try {
        capAppHandle?.remove?.();
      } catch {}
    };
  }, [closeAiOverlay]);

  // Persist queue/player state strictly under the active verified UID after hydration
  useEffect(() => {
    const uid = normalizeVerifiedUid(user?.uid);
    if (!uid || hydratedUidRef.current !== uid) return;
    if (queue.length === 0) return;
    const gen = accountSessionGenRef.current;
    const timer = window.setTimeout(() => {
      if (!isActiveAccountSession(uid, gen) || hydratedUidRef.current !== uid) return;
      saveQueueState(
        {
          id: 'current',
          queue: queue.slice(0, 120),
          currentIndex,
          currentTime: currentTimeRef.current,
          volume,
          shuffle,
          repeatMode,
          autoplay,
          playbackSpeed,
        },
        uid
      ).catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [user?.uid, queue, currentIndex, volume, shuffle, repeatMode, autoplay, playbackSpeed, isActiveAccountSession]);

  // Genuine active listening telemetry (strictly UID-isolated, counts active playback seconds)
  const flushTelemetry = useCallback(
    async (forceIncrementPlay = false, explicitUid?: string | null) => {
      const uid = normalizeVerifiedUid(explicitUid ?? activeUidRef.current ?? userRef.current?.uid);
      const gen = accountSessionGenRef.current;
      const tr = sessionTrackRef.current;
      const pending = pendingStatsSecRef.current;
      if (!uid || !tr || (pending <= 0 && !forceIncrementPlay)) return;
      pendingStatsSecRef.current = 0;
      try {
        const updated = await recordActivePlaybackDelta(tr, pending, forceIncrementPlay, uid);
        if (isActiveAccountSession(uid, gen)) {
          setListeningStats(updated);
        }
      } catch {
        // Ignore transient IndexedDB write issue
      }
    },
    [isActiveAccountSession]
  );

  const stopAudioEngineAndNative = useCallback(() => {
    audioEngine.stop();
    if (nativeMedia3ActiveRef.current) {
      nativeMedia3ActiveRef.current = false;
      androidAudioBridge.stopNative().catch(() => {});
    }
  }, []);

  const playResolvedAudioUrl = useCallback(
    async (
      track: Track,
      src: string,
      options: { isBlob?: boolean; crossfadeSeconds?: number; startTime?: number; autoplay?: boolean }
    ) => {
      const transitionOverride = activeTransitionOverrideRef.current;
      activeTransitionOverrideRef.current = null;
      const isResumeOrFailover = typeof options.startTime === 'number' && options.startTime > 0;
      const effectiveCrossfadeSeconds = isResumeOrFailover
        ? options.crossfadeSeconds || 0
        : transitionOverride?.crossfadeSeconds ?? options.crossfadeSeconds ?? 0;
      const effectiveStartTime = isResumeOrFailover
        ? options.startTime || 0
        : transitionOverride?.startTime ?? options.startTime ?? 0;

      const resolvedUrl =
        !options.isBlob && src.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${src}`
          : src;
      const canUseNative =
        androidAudioBridge.isNativeAndroidMedia3Available() &&
        !options.isBlob &&
        Boolean(resolvedUrl) &&
        !resolvedUrl.startsWith('blob:');

      if (canUseNative) {
        audioEngine.stop();
        nativeMedia3ActiveRef.current = true;
        await androidAudioBridge.setCrossfadeNative(effectiveCrossfadeSeconds);
        const started = await androidAudioBridge.loadAndPlayNative({
          trackId: track.id,
          streamUrl: resolvedUrl,
          title: track.title,
          artist: track.artist,
          album: track.album || '',
          artworkUrl: getBestArtworkUrl(track),
          durationSeconds: track.duration || 0,
          startTimeSeconds: effectiveStartTime,
          crossfadeSeconds: effectiveCrossfadeSeconds,
          autoplay: options.autoplay !== false,
        });
        if (started) return;
        nativeMedia3ActiveRef.current = false;
      }

      if (nativeMedia3ActiveRef.current) {
        nativeMedia3ActiveRef.current = false;
        androidAudioBridge.stopNative().catch(() => {});
      }
      await audioEngine.loadAndPlay(src, {
        ...options,
        crossfadeSeconds: effectiveCrossfadeSeconds,
        startTime: effectiveStartTime,
      });
      if (!options.isBlob && resolvedUrl) {
        mediaCache.cacheAudioStreamInBackground(track, resolvedUrl);
      }
    },
    []
  );

  useEffect(() => {
    if (!isPlaying || isBuffering || isResolvingPlayback || !currentTrack) return;
    sessionTrackRef.current = currentTrack;
    let lastMs = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.min(2.5, Math.max(0, (now - lastMs) / 1000));
      lastMs = now;
      if (dt <= 0) return;

      activeSessionSecRef.current += dt;
      pendingStatsSecRef.current += dt;

      const tr = sessionTrackRef.current;
      const playThreshold = tr && tr.duration > 40 ? 20 : 10;
      const shouldCountPlay = !sessionPlayCountedRef.current && activeSessionSecRef.current >= playThreshold;
      if (shouldCountPlay) {
        sessionPlayCountedRef.current = true;
        flushTelemetry(true);
      } else if (pendingStatsSecRef.current >= 5) {
        flushTelemetry(false);
      }

      // Standard Scrobbling threshold (duration >= 30s and listened >= min(50%, 240s)), deduplicated per playSessionId
      if (tr && !sessionScrobbledRef.current) {
        const trackDuration = Math.max(0, Number(tr.duration) || 0);
        const scrobbleTargetSec = trackDuration >= 30 ? Math.min(trackDuration * 0.5, 240) : 0;
        if (scrobbleTargetSec > 0 && activeSessionSecRef.current >= scrobbleTargetSec) {
          sessionScrobbledRef.current = true;
          const sid = playSessionIdRef.current;
          const scrobbleUid = activeUidRef.current;
          const scrobbleGen = accountSessionGenRef.current;
          const scrobbleSignal = accountAbortControllerRef.current?.signal;
          if (prefsRef.current.listenBrainzEnabled && listenBrainzStatusRef.current?.connected) {
            void buildIntegrationHeaders(true)
              .then((headers) => {
                if (!isActiveAccountSession(scrobbleUid, scrobbleGen)) return null;
                return fetch('/api/integrations/listenbrainz/scrobble', {
                  method: 'POST',
                  headers,
                  credentials: 'include',
                  signal: scrobbleSignal,
                  body: JSON.stringify({
                    title: tr.title,
                    artist: tr.artist,
                    album: tr.album,
                    duration: tr.duration,
                    listenType: 'single',
                    playSessionId: sid,
                  }),
                });
              })
              .then(async (r) => {
                if (!r || !isActiveAccountSession(scrobbleUid, scrobbleGen)) return;
                if (r.status === 401) {
                  setListenBrainzStatus({ connected: false });
                  updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
                }
              })
              .catch(() => {});
          }
          if (prefsRef.current.lastFmEnabled && lastFmStatusRef.current?.connected) {
            void buildIntegrationHeaders(true)
              .then((headers) => {
                if (!isActiveAccountSession(scrobbleUid, scrobbleGen)) return null;
                return fetch('/api/integrations/lastfm/scrobble', {
                  method: 'POST',
                  headers,
                  credentials: 'include',
                  signal: scrobbleSignal,
                  body: JSON.stringify({
                    title: tr.title,
                    artist: tr.artist,
                    album: tr.album,
                    duration: tr.duration,
                    listenType: 'single',
                    playSessionId: sid,
                  }),
                });
              })
              .then(async (r) => {
                if (!r || !isActiveAccountSession(scrobbleUid, scrobbleGen)) return;
                if (r.status === 401) {
                  setLastFmStatus((prev) => (prev ? { ...prev, connected: false, username: undefined } : prev));
                  updatePreferences({ lastFmEnabled: false, lastFmUsername: '' }).catch(() => {});
                }
              })
              .catch(() => {});
          }
        }
      }
    }, 1000);
    return () => {
      window.clearInterval(timer);
      flushTelemetry(false);
    };
  }, [isPlaying, isBuffering, isResolvingPlayback, currentTrack?.id, flushTelemetry, buildIntegrationHeaders]);

  // Immediately extract/reuse palette without blocking playback and cancel stale extractions
  const applyTrackPaletteImmediately = useCallback((targetTrack: { id: string; artwork?: string }) => {
    paletteAbortRef.current?.abort();
    const token = ++paletteTokenRef.current;

    if (!targetTrack.artwork) {
      setDynamicPalette(hashFallbackPalette(targetTrack.id));
      return;
    }

    const cached = getCachedArtworkPalette(targetTrack.artwork);
    if (cached) {
      setDynamicPalette(cached);
      return;
    }

    const controller = new AbortController();
    paletteAbortRef.current = controller;
    extractArtworkPalette(targetTrack.artwork, targetTrack.id, { signal: controller.signal }).then(
      (pal) => {
        if (controller.signal.aborted || token !== paletteTokenRef.current) return;
        setDynamicPalette(pal);
      }
    );
  }, []);

  // Preload upcoming & previous queue artwork & palettes when idle
  useEffect(() => {
    if (queue.length === 0 || currentIndex < 0) return;
    const targets: Track[] = [];
    if (queue[currentIndex + 1]) targets.push(queue[currentIndex + 1]);
    if (queue[currentIndex + 2]) targets.push(queue[currentIndex + 2]);
    if (queue[currentIndex - 1]) targets.push(queue[currentIndex - 1]);
    if (targets.length === 0) return;

    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => preloadTrackArtworks(targets), { timeout: 600 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => preloadTrackArtworks(targets), 120);
    return () => window.clearTimeout(timer);
  }, [queue, currentIndex]);

  // Cancel any in-flight background YouTube stream prefetches whenever the queue changes
  const queueSignature = useMemo(() => queue.map((t) => t.id).join('|'), [queue]);
  const prevQueueSignatureRef = useRef<string>(queueSignature);

  useEffect(() => {
    if (prevQueueSignatureRef.current !== queueSignature) {
      prevQueueSignatureRef.current = queueSignature;
      const cancelled = cancelYtmPrefetches();
      if (cancelled > 0) {
        console.log('[PlaybackPrefetch] Queue changed — cancelled pending stream prefetches:', {
          cancelled,
        });
      }
    }
  }, [queueSignature]);

  // While a song is playing, quietly prefetch YouTube stream URLs for the next 2 songs in the queue
  useEffect(() => {
    if (!isPlaying || isResolvingPlayback || isBuffering || currentIndex < 0) return;
    const activeQueue = queueRef.current;
    if (activeQueue.length === 0) return;

    const playingTrack = activeQueue[currentIndex];
    const playingVid = playingTrack ? extractValidTrackYoutubeVideoId(playingTrack) : null;

    const upcomingTargets: Array<{ videoId: string; trackId: string; title: string }> = [];
    const upcomingVideoIds = new Set<string>();
    for (let offset = 1; offset <= 2; offset++) {
      let nextIdx = currentIndex + offset;
      if (nextIdx >= activeQueue.length) {
        if (repeatMode === 'queue' && activeQueue.length > 1) {
          nextIdx = nextIdx % activeQueue.length;
        } else {
          break;
        }
      }
      if (nextIdx === currentIndex) continue;
      const candidate = activeQueue[nextIdx];
      if (!candidate) continue;
      const vid = extractValidTrackYoutubeVideoId(candidate);
      if (!vid || vid === playingVid || upcomingVideoIds.has(vid)) continue;
      upcomingVideoIds.add(vid);
      upcomingTargets.push({ videoId: vid, trackId: candidate.id, title: candidate.title });
    }

    // Cancel stale prefetches that are no longer in the next 2 slots
    cancelYtmPrefetches(upcomingVideoIds);
    if (upcomingTargets.length === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void (async () => {
        for (const target of upcomingTargets) {
          if (cancelled) break;
          if (getCachedYtmStreamUrl(target.videoId)) continue;
          const pending = prefetchYtmAudioStreamUrl(target.videoId, {
            trackId: target.trackId,
            title: target.title,
          });
          if (pending) {
            await pending;
          }
        }
      })();
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isPlaying, isResolvingPlayback, isBuffering, currentIndex, queueSignature, repeatMode]);

  // Core playback runner with full-length playback source resolution
  const clearYoutubePlaybackWatchdog = useCallback(() => {
    if (ytStartupTimerRef.current !== null) {
      window.clearTimeout(ytStartupTimerRef.current);
      ytStartupTimerRef.current = null;
    }
    if (ytResolveAbortRef.current) {
      ytResolveAbortRef.current.abort();
      ytResolveAbortRef.current = null;
    }
    if (ytFallbackAbortRef.current) {
      ytFallbackAbortRef.current.abort();
      ytFallbackAbortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearYoutubePlaybackWatchdog();
      cancelYtmPrefetches();
    };
  }, [clearYoutubePlaybackWatchdog]);

  const confirmYoutubePlaybackStarted = useCallback((attemptId: number) => {
    if (attemptId !== playbackAttemptRef.current) return;
    if (ytPlaybackConfirmedAttemptRef.current === attemptId) return;
    const activeResolved = resolvedSourceRef.current;
    if (!activeResolved || activeResolved.provider !== 'youtube') return;

    ytPlaybackConfirmedAttemptRef.current = attemptId;
    if (ytStartupTimerRef.current !== null) {
      window.clearTimeout(ytStartupTimerRef.current);
      ytStartupTimerRef.current = null;
    }
    if (ytFallbackAbortRef.current) {
      ytFallbackAbortRef.current.abort();
      ytFallbackAbortRef.current = null;
    }
    setIsResolvingPlayback(false);
    console.log('[PlaybackSource] Selected source:', {
      trackId: activeResolved.trackId,
      sourceId: activeResolved.sourceId,
      sourceName: activeResolved.sourceName,
      provider: activeResolved.provider,
      audioInfo: activeResolved.audioInfo,
      reason: activeResolved.reason || 'YouTube stream started playing (primary)',
    });
  }, []);

  const runStrictYoutubeFallback = useCallback(
    async (params: {
      originalTrack: Track;
      videoId: string;
      attemptId: number;
      reqUid: string | null;
      reqGen: number;
      triggerReason: string;
      resumePos?: number;
      allowAfterError?: boolean;
    }): Promise<boolean> => {
      const {
        originalTrack,
        videoId,
        attemptId,
        reqUid,
        reqGen,
        triggerReason,
        resumePos = 0,
        allowAfterError = false,
      } = params;

      if (attemptId !== playbackAttemptRef.current) return false;
      if (reqUid && !isActiveAccountSession(reqUid, reqGen)) return false;
      if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
        console.log('[PlaybackSource] Skipping fallback because YouTube stream is already playing:', {
          trackId: originalTrack.id,
          videoId,
        });
        return false;
      }
      if (ytFallbackInFlightAttemptRef.current === attemptId) return false;

      if (ytStartupTimerRef.current !== null) {
        window.clearTimeout(ytStartupTimerRef.current);
        ytStartupTimerRef.current = null;
      }

      ytFallbackInFlightAttemptRef.current = attemptId;
      setIsResolvingPlayback(true);
      console.log('[PlaybackSource] Starting parallel strict fallback search:', {
        trackId: originalTrack.id,
        videoId,
        title: originalTrack.title,
        artist: originalTrack.artist,
        duration: originalTrack.duration,
        triggerReason,
      });

      const fallbackCtrl = new AbortController();
      ytFallbackAbortRef.current = fallbackCtrl;
      const accountSignal = accountAbortControllerRef.current?.signal;
      const onAccountAbort = () => fallbackCtrl.abort();
      if (accountSignal) {
        if (accountSignal.aborted) {
          fallbackCtrl.abort();
        } else {
          accountSignal.addEventListener('abort', onAccountAbort, { once: true });
        }
      }

      let attemptsSummary: SourceResolutionAttempt[] = [];
      try {
        const prefs = prefsRef.current;
        const headers = await buildIntegrationHeaders(true);
        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
          return false;
        }
        if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
          console.log('[PlaybackSource] Discarding fallback because YouTube stream started playing:', {
            trackId: originalTrack.id,
            videoId,
          });
          return false;
        }

        const res = await fetch('/api/playback/resolve', {
          method: 'POST',
          headers,
          credentials: 'include',
          signal: fallbackCtrl.signal,
          body: JSON.stringify({
            title: originalTrack.title,
            artist: originalTrack.artist,
            album: originalTrack.album || undefined,
            duration: originalTrack.duration > 0 ? originalTrack.duration : undefined,
            releaseYear: originalTrack.releaseYear,
            isrc: originalTrack.isrc,
            language: originalTrack.language,
            videoId,
            mode: 'youtube-fallback',
            preferredQuality: prefs.audioQuality,
            trackLengthToleranceSec: 3,
            sourceOrder: prefs.audioSourceOrder,
            disabledSources: prefs.disabledAudioSources,
            excludeSourceIds: ['youtube_music', ...Array.from(failedSourceIdsRef.current)],
            customAddons: prefs.customAudioAddons || [],
            webdavSources: prefs.webdavSources || [],
            smbSources: prefs.smbSources || [],
            sourceConfigs: prefs.sourceConfigs || {},
          }),
        });

        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
          return false;
        }
        if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
          console.log('[PlaybackSource] Discarding fallback results because YouTube stream started playing:', {
            trackId: originalTrack.id,
            videoId,
          });
          return false;
        }

        let passingCandidates: ResolvedStreamCandidate[] = [];
        if (res.ok) {
          const payload = (await res.json()) as ResolvedPlaybackPayload;
          if (Array.isArray(payload.attempts)) {
            attemptsSummary = payload.attempts;
            setSourceResolutionAttempts(payload.attempts);
          }
          if (Array.isArray(payload.candidates)) {
            passingCandidates = payload.candidates.filter(
              (c) =>
                c.provider !== 'youtube' &&
                c.track?.capabilities?.audioOnly !== false &&
                Boolean(c.track?.playbackRef)
            );
            resolvedCandidatesRef.current = passingCandidates;
            setAvailableStreamCandidates(passingCandidates);
          }
          console.log('[DEBUG LOG] Step 3 - Resolver Response:', {
            mode: 'youtube-fallback',
            resolved: payload.resolved,
            passingCount: passingCandidates.length,
            topCandidate: passingCandidates[0]
              ? {
                  provider: passingCandidates[0].provider,
                  sourceId: passingCandidates[0].sourceId,
                  trackId: passingCandidates[0].track.id,
                  title: passingCandidates[0].track.title,
                  artist: passingCandidates[0].track.artist,
                  duration: passingCandidates[0].track.duration,
                  codec: passingCandidates[0].audioInfo.codec,
                  bitrateKbps: passingCandidates[0].audioInfo.bitrateKbps,
                  isLossless: passingCandidates[0].audioInfo.isLossless,
                  latencyMs: passingCandidates[0].latencyMs,
                }
              : null,
            attempts: attemptsSummary,
          });
        }

        for (const cand of passingCandidates) {
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
            return false;
          }
          if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
            console.log('[PlaybackSource] Skipping fallback playback because YouTube stream started playing:', {
              trackId: originalTrack.id,
              videoId,
            });
            return false;
          }

          try {
            // Stop any still-pending YouTube resolve before taking over audio element
            if (ytResolveAbortRef.current) {
              ytResolveAbortRef.current.abort();
              ytResolveAbortRef.current = null;
            }
            const nextResolved: ResolvedPlaybackSource = {
              trackId: originalTrack.id,
              provider: cand.track.provider,
              sourceId: cand.sourceId,
              sourceName: cand.sourceName,
              playbackRef: cand.track.playbackRef,
              audioInfo: cand.audioInfo,
              qualityScore: cand.qualityScore,
              latencyMs: cand.latencyMs,
              reason: `Fallback (${triggerReason}): passed strict match (exact core title, primary artist, exact version tags, duration <= 3s); best audio quality (${cand.audioInfo.codec}${cand.audioInfo.bitrateKbps ? ` ${cand.audioInfo.bitrateKbps} kbps` : ''}, ${cand.latencyMs ?? 0}ms)`,
            };
            resolvedSourceRef.current = nextResolved;
            setResolvedSource(nextResolved);
            setActiveAudioInfo(cand.audioInfo);
            setActivePlaybackEngine('audio');
            activePlaybackEngineRef.current = 'audio';

            console.log('[DEBUG LOG] Step 5 - Final URL given to audio element:', {
              originalTrackId: originalTrack.id,
              originalVideoId: videoId,
              resolvedProvider: cand.track.provider,
              resolvedSourceId: cand.sourceId,
              playbackRef: cand.track.playbackRef,
            });

            if (playbackTimingRef.current?.attemptId === attemptId) {
              const resolvedMs = performance.now();
              playbackTimingRef.current.resolvedMs = resolvedMs;
              playbackTimingRef.current.firstByteMs = null;
              playbackTimingRef.current.firstByteLogged = false;
              playbackTimingRef.current.firstPlayingLogged = false;
              playbackTimingRef.current.cacheStatus = 'none';
              console.log('[PlaybackTiming] Tap -> Resolved URL:', {
                trackId: originalTrack.id,
                videoId,
                title: originalTrack.title,
                tapToResolvedMs: Math.round(resolvedMs - playbackTimingRef.current.tapMs),
                source: cand.sourceId,
                cacheUsed: false,
                cacheOrigin: 'none',
              });
            }

            spotifyPlayer.pause().catch(() => {});
            await playResolvedAudioUrl(originalTrack, cand.track.playbackRef, {
              isBlob: false,
              startTime: resumePos,
              crossfadeSeconds: resumePos > 0 ? 0 : prefsRef.current.crossfadeSeconds,
              autoplay: true,
            });

            if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
              return false;
            }
            setPlayerError(null);
            setIsResolvingPlayback(false);
            console.log('[PlaybackSource] Selected source:', {
              trackId: originalTrack.id,
              sourceId: nextResolved.sourceId,
              sourceName: nextResolved.sourceName,
              provider: nextResolved.provider,
              audioInfo: nextResolved.audioInfo,
              latencyMs: nextResolved.latencyMs,
              reason: nextResolved.reason,
            });
            return true;
          } catch (candErr) {
            failedSourceIdsRef.current.add(cand.sourceId);
            console.log('[PlaybackSource] Passing fallback candidate failed to play:', {
              trackId: originalTrack.id,
              sourceId: cand.sourceId,
              error: candErr instanceof Error ? candErr.message : String(candErr),
            });
          }
        }

        const tryFallbackToYoutubeIframe = (fallbackReason: string): boolean => {
          if (
            !videoId ||
            !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId) ||
            failedSourceIdsRef.current.has('youtube_iframe')
          ) {
            return false;
          }
          if (ytResolveAbortRef.current) {
            ytResolveAbortRef.current.abort();
            ytResolveAbortRef.current = null;
          }
          audioEngine.stop();
          spotifyPlayer.pause().catch(() => {});

          const ytIframeAudioInfo: AudioStreamInfo = {
            codec: 'AAC',
            container: 'YouTube IFrame',
            isLossless: false,
            sourceId: 'youtube_iframe',
            sourceName: 'YouTube Player',
          };
          const ytIframeResolved: ResolvedPlaybackSource = {
            trackId: originalTrack.id,
            provider: 'youtube',
            sourceId: 'youtube_iframe',
            sourceName: 'YouTube Player',
            playbackRef: videoId,
            audioInfo: ytIframeAudioInfo,
            reason: `Fallback (${fallbackReason}): exact YouTube videoId via browser YouTube IFrame Player`,
          };
          resolvedSourceRef.current = ytIframeResolved;
          setResolvedSource(ytIframeResolved);
          setActiveAudioInfo(ytIframeAudioInfo);
          setActivePlaybackEngine('youtube');
          activePlaybackEngineRef.current = 'youtube';
          setPlayerError(null);
          setIsResolvingPlayback(false);
          setIsBuffering(true);
          setIsPlaying(true);

          console.log('[DEBUG LOG] Step 5 - Final URL given to audio element:', {
            originalTrackId: originalTrack.id,
            originalVideoId: videoId,
            resolvedProvider: 'youtube',
            resolvedSourceId: 'youtube_iframe',
            playbackRef: videoId,
          });

          if (playbackTimingRef.current?.attemptId === attemptId) {
            const resolvedMs = performance.now();
            playbackTimingRef.current.resolvedMs = resolvedMs;
            playbackTimingRef.current.firstByteMs = null;
            playbackTimingRef.current.firstByteLogged = false;
            playbackTimingRef.current.cacheStatus = 'none';
            playbackTimingRef.current.firstPlayingLogged = false;
            console.log('[PlaybackTiming] Tap -> Resolved URL:', {
              trackId: originalTrack.id,
              videoId,
              title: originalTrack.title,
              tapToResolvedMs: Math.round(resolvedMs - playbackTimingRef.current.tapMs),
              source: 'youtube_iframe',
              cacheUsed: false,
              cacheOrigin: 'none',
            });
          }

          console.log('[PlaybackSource] Selected source:', {
            trackId: originalTrack.id,
            sourceId: ytIframeResolved.sourceId,
            sourceName: ytIframeResolved.sourceName,
            provider: ytIframeResolved.provider,
            audioInfo: ytIframeResolved.audioInfo,
            reason: ytIframeResolved.reason,
          });

          try {
            ytControllerRef.current?.play();
          } catch {
            // IFrame player will auto-play on ready
          }
          return true;
        };

        // No audio-only fallback candidate passed (or all passing candidates failed):
        // fall back to the permitted browser-side YouTube IFrame Player for the exact requested videoId.
        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
          return false;
        }
        if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
          return false;
        }

        if (tryFallbackToYoutubeIframe(triggerReason)) {
          return true;
        }

        if (ytResolveAbortRef.current) {
          ytResolveAbortRef.current.abort();
          ytResolveAbortRef.current = null;
        }
        audioEngine.stop();
        spotifyPlayer.pause().catch(() => {});
        setActivePlaybackEngine('audio');
        activePlaybackEngineRef.current = 'audio';
        resolvedSourceRef.current = null;
        setResolvedSource(null);
        setActiveAudioInfo(null);
        setIsPlaying(false);
        setIsBuffering(false);
        setIsResolvingPlayback(false);
        setPlayerError('Could not play this track');
        pushToast('Could not play this track', 'error');
        console.log('[PlaybackSource] No source available — playing nothing:', {
          trackId: originalTrack.id,
          videoId,
          title: originalTrack.title,
          artist: originalTrack.artist,
          triggerReason,
          reason: 'Could not play this track (no fallback candidate passed strict matching)',
          attempts: attemptsSummary,
        });
        return false;
      } catch (err) {
        if (isAbortError(err) || attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
          return false;
        }
        if (!allowAfterError && ytPlaybackConfirmedAttemptRef.current === attemptId) {
          return false;
        }
        if (
          videoId &&
          /^[a-zA-Z0-9_-]{6,20}$/.test(videoId) &&
          !failedSourceIdsRef.current.has('youtube_iframe')
        ) {
          if (ytResolveAbortRef.current) {
            ytResolveAbortRef.current.abort();
            ytResolveAbortRef.current = null;
          }
          audioEngine.stop();
          spotifyPlayer.pause().catch(() => {});
          const ytIframeAudioInfo: AudioStreamInfo = {
            codec: 'AAC',
            container: 'YouTube IFrame',
            isLossless: false,
            sourceId: 'youtube_iframe',
            sourceName: 'YouTube Player',
          };
          const ytIframeResolved: ResolvedPlaybackSource = {
            trackId: originalTrack.id,
            provider: 'youtube',
            sourceId: 'youtube_iframe',
            sourceName: 'YouTube Player',
            playbackRef: videoId,
            audioInfo: ytIframeAudioInfo,
            reason: `Fallback (${triggerReason}): exact YouTube videoId via browser YouTube IFrame Player`,
          };
          resolvedSourceRef.current = ytIframeResolved;
          setResolvedSource(ytIframeResolved);
          setActiveAudioInfo(ytIframeAudioInfo);
          setActivePlaybackEngine('youtube');
          activePlaybackEngineRef.current = 'youtube';
          setPlayerError(null);
          setIsResolvingPlayback(false);
          setIsBuffering(true);
          setIsPlaying(true);
          try {
            ytControllerRef.current?.play();
          } catch {
            // IFrame player will auto-play on ready
          }
          return true;
        }
        audioEngine.stop();
        spotifyPlayer.pause().catch(() => {});
        setActivePlaybackEngine('audio');
        activePlaybackEngineRef.current = 'audio';
        resolvedSourceRef.current = null;
        setResolvedSource(null);
        setActiveAudioInfo(null);
        setIsPlaying(false);
        setIsBuffering(false);
        setIsResolvingPlayback(false);
        setPlayerError('Could not play this track');
        pushToast('Could not play this track', 'error');
        console.log('[PlaybackSource] Fallback search error — playing nothing:', {
          trackId: originalTrack.id,
          videoId,
          triggerReason,
          error: err instanceof Error ? err.message : String(err),
        });
        return false;
      } finally {
        if (accountSignal) {
          accountSignal.removeEventListener('abort', onAccountAbort);
        }
        if (ytFallbackAbortRef.current === fallbackCtrl) {
          ytFallbackAbortRef.current = null;
        }
        if (ytFallbackInFlightAttemptRef.current === attemptId) {
          ytFallbackInFlightAttemptRef.current = 0;
        }
      }
    },
    [buildIntegrationHeaders, isActiveAccountSession, pushToast]
  );

  const startTrackAtIndex = useCallback(
    async (targetIndex: number, list: Track[]) => {
      activeTransitionOverrideRef.current = pendingAutomixTransitionRef.current;
      pendingAutomixTransitionRef.current = null;
      const tapMs = performance.now();
      const initialTrack = list[targetIndex];
      if (!initialTrack) return;
      console.log('[DEBUG LOG] Step 1 - Requested Track:', {
        id: initialTrack.id,
        videoId: initialTrack.videoId,
        title: initialTrack.title,
        artist: initialTrack.artist,
      });

      const reqUid = activeUidRef.current;
      const reqGen = accountSessionGenRef.current;
      const accountSignal = accountAbortControllerRef.current?.signal;

      clearYoutubePlaybackWatchdog();
      // Flush previous track's listening stats asynchronously so it never blocks audio startup
      void flushTelemetry(false, reqUid);
      if (reqUid && !isActiveAccountSession(reqUid, reqGen)) return;
      const attemptId = ++playbackAttemptRef.current;
      ytPlaybackConfirmedAttemptRef.current = 0;
      ytFallbackInFlightAttemptRef.current = 0;
      ytUsedCachedUrlAttemptRef.current = 0;
      ytCacheRetriedAttemptRef.current = 0;
      activeSessionSecRef.current = 0;
      pendingStatsSecRef.current = 0;
      sessionPlayCountedRef.current = false;
      sessionScrobbledRef.current = false;
      playSessionIdRef.current = `${Date.now()}_${attemptId}_${Math.random().toString(36).slice(2, 7)}`;
      failedSourceIdsRef.current = new Set();
      resolvedCandidatesRef.current = [];
      resolvedSourceRef.current = null;
      isFailingOverRef.current = false;

      const initialYtVideoId = extractValidTrackYoutubeVideoId(initialTrack);
      const isInitialExplicitMusicVideo =
        initialTrack.provider === 'youtube' &&
        initialTrack.capabilities.requiresVisibleVideo &&
        (initialTrack.album === 'Music Video' || initialTrack.album === 'YouTube Music Video');

      playbackTimingRef.current = {
        attemptId,
        trackId: initialTrack.id,
        videoId: initialYtVideoId || initialTrack.videoId,
        title: initialTrack.title,
        tapMs,
        resolvedMs: null,
        firstByteMs: null,
        firstByteLogged: false,
        firstPlayingLogged: false,
        cacheStatus: 'none',
      };

      // Immediately start YouTube stream resolution on tap (or read in-memory cache / claim prefetch)
      // in parallel with IndexedDB check, artwork palette extraction, and lyrics loading.
      type EagerYtmResolution = Awaited<ReturnType<typeof resolveYtmAudioStreamUrl>> & {
        aborted?: boolean;
      };
      let eagerCachedYtmEntry =
        initialYtVideoId && !isInitialExplicitMusicVideo
          ? getCachedYtmStreamUrl(initialYtVideoId)
          : null;
      let eagerYtmOrigin: 'none' | 'cache' | 'prefetch' | 'prefetch-inflight' = eagerCachedYtmEntry
        ? eagerCachedYtmEntry.origin === 'prefetch'
          ? 'prefetch'
          : 'cache'
        : 'none';
      let eagerYtmCtrl: AbortController | null = null;
      let eagerYtmOnAccountAbort: (() => void) | null = null;
      let eagerYtmPromise: Promise<EagerYtmResolution> | null = null;

      if (initialYtVideoId && !isInitialExplicitMusicVideo && !eagerCachedYtmEntry) {
        const claimedPrefetch = claimInFlightYtmPrefetch(initialYtVideoId);
        if (claimedPrefetch) {
          eagerYtmOrigin = 'prefetch-inflight';
          eagerYtmCtrl = claimedPrefetch.controller;
          ytResolveAbortRef.current = eagerYtmCtrl;
          eagerYtmOnAccountAbort = () => claimedPrefetch.controller.abort();
          if (accountSignal) {
            if (accountSignal.aborted) {
              claimedPrefetch.controller.abort();
            } else {
              accountSignal.addEventListener('abort', eagerYtmOnAccountAbort, { once: true });
            }
          }
          eagerYtmPromise = claimedPrefetch.promise
            .then((res) => res as EagerYtmResolution)
            .catch((err) => ({
              ok: false,
              aborted: isAbortError(err),
              error: err instanceof Error ? err.message : 'Unable to resolve YouTube Music audio stream.',
            }));
        } else {
          const ytCtrl = new AbortController();
          eagerYtmCtrl = ytCtrl;
          ytResolveAbortRef.current = ytCtrl;
          eagerYtmOnAccountAbort = () => ytCtrl.abort();
          if (accountSignal) {
            if (accountSignal.aborted) {
              ytCtrl.abort();
            } else {
              accountSignal.addEventListener('abort', eagerYtmOnAccountAbort, { once: true });
            }
          }
          eagerYtmPromise = resolveYtmAudioStreamUrl(initialYtVideoId, { signal: ytCtrl.signal })
            .then((res) => res as EagerYtmResolution)
            .catch((err) => ({
              ok: false,
              aborted: isAbortError(err),
              error: err instanceof Error ? err.message : 'Unable to resolve YouTube Music audio stream.',
            }));
        }
      }

      const cleanupEagerYtmListeners = () => {
        if (accountSignal && eagerYtmOnAccountAbort) {
          accountSignal.removeEventListener('abort', eagerYtmOnAccountAbort);
        }
        eagerYtmOnAccountAbort = null;
        if (eagerYtmCtrl && ytResolveAbortRef.current === eagerYtmCtrl) {
          ytResolveAbortRef.current = null;
        }
      };

      setResolvedSource(null);
      setPlayerError(null);
      setIsBuffering(false);
      setActiveAudioInfo(null);
      setSourceResolutionAttempts([]);
      setAvailableStreamCandidates([]);
      setActiveOfficialVideoCandidate(
        initialTrack.videoId
          ? {
              videoId: initialTrack.videoId,
              title: initialTrack.title,
              artist: initialTrack.artist,
              duration: initialTrack.duration,
              artwork: initialTrack.artwork,
            }
          : null
      );
      setCurrentIndex(targetIndex);
      setCurrentTime(0);
      setDuration(initialTrack.duration || 0);
      applyTrackPaletteImmediately(initialTrack);

      let track = initialTrack;
      const prefs = prefsRef.current;
      const disabledSources = new Set(prefs.disabledAudioSources || []);
      const sourceOrder = prefs.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER;
      const localEnabled = !disabledSources.has('local');

      // 1. Check exact stored offline/local file or Local Device Library match for this UID only
      let matchedLocalBlob: Blob | null = null;
      let matchedLocalInfo: AudioStreamInfo | null = null;

      const directStored = await getAudioFile(track.id, reqUid);
      console.log('[DEBUG LOG] Step 2 - IndexedDB Audio Check:', {
        hit: Boolean(directStored?.blob),
        storedId: directStored?.id,
        storedTitle: directStored?.track?.title,
      });
      if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
      let validDirectStored = directStored;
      if (validDirectStored?.blob) {
        const associationCheck = validateStoredAudioAssociation(validDirectStored, track);
        if (!associationCheck.valid) {
          validDirectStored = undefined;
          await deleteAudioFile(track.id, reqUid).catch(() => {});
          void refreshStorageState(reqUid, reqGen);
        }
      }
      if (validDirectStored?.blob) {
        matchedLocalBlob = validDirectStored.blob;
        matchedLocalInfo = await inspectLocalAudioBlob(validDirectStored.blob, track.title, track.duration);
        if (validDirectStored.actualCodec) {
          matchedLocalInfo = {
            ...matchedLocalInfo,
            codec: validDirectStored.actualCodec,
            bitrateKbps: validDirectStored.actualBitrateKbps || matchedLocalInfo.bitrateKbps,
            isLossless: Boolean(validDirectStored.isLossless),
          };
        }
        // Use locally cached offline artwork data URL so cover art and dynamic palette work 100% offline
        if (validDirectStored.artworkDataUrl) {
          const cachedArtUrl = validDirectStored.artworkDataUrl;
          track = {
            ...track,
            artwork: cachedArtUrl,
            isOfflineCached: true,
          };
          setQueue((prevQueue) => {
            if (targetIndex < 0 || targetIndex >= prevQueue.length) return prevQueue;
            if (prevQueue[targetIndex]?.id !== track.id) return prevQueue;
            if (prevQueue[targetIndex]?.artwork === cachedArtUrl) return prevQueue;
            const copy = [...prevQueue];
            copy[targetIndex] = { ...copy[targetIndex], artwork: cachedArtUrl, isOfflineCached: true };
            return copy;
          });
          applyTrackPaletteImmediately(track);
        }
      } else if (localEnabled && sourceOrder[0] === 'local') {
        const localMatch = await matchLocalLibraryTrack(
          track,
          localFilesRef.current.map((f) => f.track),
          reqUid
        );
        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
        if (localMatch) {
          matchedLocalBlob = localMatch.blob;
          matchedLocalInfo = localMatch.audioInfo;
          track = localMatch.track;
        }
      }

      // If a local offline blob matched, abort any eager YouTube stream lookup started in parallel
      if (matchedLocalBlob && eagerYtmCtrl) {
        eagerYtmCtrl.abort();
        cleanupEagerYtmListeners();
      }

      // 2. Multi-Source Audio Resolution:
      // For tracks that have a YouTube videoId: play the YouTube stream (resolveYtmAudioStreamUrl)
      // first, and only search other providers in parallel with strict matching if YouTube errors
      // or fails to start playing within 5 seconds.
      const knownYtVideoId = extractValidTrackYoutubeVideoId(track);
      const isExplicitMusicVideo =
        track.provider === 'youtube' &&
        track.capabilities.requiresVisibleVideo &&
        (track.album === 'Music Video' || track.album === 'YouTube Music Video');

      const useYoutubeFirstWithStrictFallback =
        !matchedLocalBlob && !isExplicitMusicVideo && Boolean(knownYtVideoId);

      const currentTrackSourceId = track.sourceId || track.provider;
      const currentPriorityIdx = sourceOrder.indexOf(currentTrackSourceId);
      const hasHigherPriorityAudioSource = sourceOrder.some((id, idx) => {
        if (id === 'local' || id === 'youtube_music' || disabledSources.has(id)) return false;
        if (currentPriorityIdx === -1) {
          return !(track.provider === 'spotify' && spotifyStatusRef.current?.isPremium);
        }
        return idx < currentPriorityIdx;
      });

      const spotifyNeedsAudioFallback =
        track.provider === 'spotify' && !spotifyStatusRef.current?.isPremium;

      const shouldResolveAcrossSources =
        !matchedLocalBlob &&
        !isExplicitMusicVideo &&
        !useYoutubeFirstWithStrictFallback &&
        (!track.audioInfo ||
          track.provider === 'itunes' ||
          track.provider === 'deezer' ||
          track.capabilities.isPreviewOnly ||
          track.provider === 'youtube' ||
          spotifyNeedsAudioFallback ||
          hasHigherPriorityAudioSource ||
          disabledSources.has(currentTrackSourceId));

      console.log('[DEBUG LOG] Step 2b - startTrackAtIndex Decision:', {
        shouldResolveAcrossSources,
        useYoutubeFirstWithStrictFallback,
        provider: track.provider,
        id: track.id,
        videoId: knownYtVideoId || track.videoId,
      });

      let resolvedCandidates: ResolvedStreamCandidate[] = [];

      if (shouldResolveAcrossSources) {
        setIsResolvingPlayback(true);
        audioEngine.stop();
        spotifyPlayer.pause().catch(() => {});
        try {
          ytControllerRef.current?.pause();
        } catch {
          // Ignore
        }
        try {
          const resolveHeaders = await buildIntegrationHeaders(true);
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
          const res = await fetch('/api/playback/resolve', {
            method: 'POST',
            headers: resolveHeaders,
            credentials: 'include',
            signal: accountSignal,
            body: JSON.stringify({
              title: track.title,
              artist: track.artist,
              album: track.album || undefined,
              duration: track.duration > 40 ? track.duration : undefined,
              releaseYear: track.releaseYear,
              isrc: track.isrc,
              language: track.language,
              videoId: track.videoId,
              preferredQuality: prefs.audioQuality,
              trackLengthToleranceSec: prefs.trackLengthToleranceSec ?? 5,
              sourceOrder: prefs.audioSourceOrder,
              disabledSources: prefs.disabledAudioSources,
              customAddons: prefs.customAudioAddons || [],
              webdavSources: prefs.webdavSources || [],
              smbSources: prefs.smbSources || [],
              sourceConfigs: prefs.sourceConfigs || {},
            }),
          });
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;

          if (res.ok) {
            const payload = (await res.json()) as ResolvedPlaybackPayload;
            if (Array.isArray(payload.attempts)) {
              setSourceResolutionAttempts(payload.attempts);
            }
            if (payload.officialVideoCandidate) {
              setActiveOfficialVideoCandidate(payload.officialVideoCandidate);
            }
            if (Array.isArray(payload.candidates)) {
              resolvedCandidates = payload.candidates;
              resolvedCandidatesRef.current = payload.candidates;
              setAvailableStreamCandidates(payload.candidates);
            }

            if (payload.resolved && payload.track) {
              console.log('[DEBUG LOG] Step 3 - Resolver Response:', {
                provider: payload.track.provider,
                trackId: payload.track.id,
                videoId: payload.track.videoId,
                title: payload.track.title,
                playbackRef: payload.track.playbackRef,
              });
              const activeAudioInfo = payload.audioInfo || payload.track.audioInfo || null;
              const isOfficialVideo =
                payload.sourceType === 'official-video' ||
                payload.track.provider === 'youtube' ||
                Boolean(payload.track.capabilities?.requiresVisibleVideo);

              // Preserve the catalog presentation metadata (title, artist, artwork) selected by the user,
              // while ensuring missing or mismatched YouTube thumbnails match the resolved playback videoId
              const resolvedVideoId =
                initialTrack.videoId ||
                payload.officialVideoCandidate?.videoId ||
                payload.track.videoId;
              const mergedTrack: Track = {
                ...initialTrack,
                provider: payload.track.provider || initialTrack.provider,
                playbackRef: payload.track.playbackRef,
                downloadUrl: payload.track.downloadUrl,
                sourceId: payload.track.sourceId,
                sourceName: payload.track.sourceName,
                audioInfo: activeAudioInfo || undefined,
                playbackStatus: isOfficialVideo ? 'official-video' : 'full-audio',
                capabilities: {
                  ...initialTrack.capabilities,
                  ...payload.track.capabilities,
                  isPreviewOnly: false,
                  requiresVisibleVideo: isOfficialVideo,
                  qualityLabel:
                    (activeAudioInfo
                      ? `${activeAudioInfo.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps · ` : ''}${activeAudioInfo.codec}`
                      : payload.track.capabilities?.qualityLabel) ||
                    (isOfficialVideo ? 'Official Video' : initialTrack.capabilities.qualityLabel || 'Standard'),
                },
                duration:
                  payload.track.duration > 40 ? payload.track.duration : initialTrack.duration,
                videoId: resolvedVideoId,
                artwork:
                  resolveTrackArtwork({ ...initialTrack, videoId: resolvedVideoId }) ||
                  payload.track.artwork ||
                  initialTrack.artwork,
              };
              track = mergedTrack;
              setActiveAudioInfo(activeAudioInfo);
              setQueue((prev) =>
                prev.map((qItem, idx) => (idx === targetIndex ? mergedTrack : qItem))
              );
              setDuration(mergedTrack.duration || 0);
            } else {
              // If no backend source matched, check Local Device Library as final fallback if enabled
              if (localEnabled) {
                const localFallback = await matchLocalLibraryTrack(
                  track,
                  localFilesRef.current.map((f) => f.track),
                  reqUid
                );
                if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
                if (localFallback) {
                  matchedLocalBlob = localFallback.blob;
                  matchedLocalInfo = localFallback.audioInfo;
                  track = localFallback.track;
                }
              }

              if (!matchedLocalBlob) {
                if (payload.officialVideoCandidate?.videoId) {
                  const videoCand = payload.officialVideoCandidate;
                  const videoTrack: Track = {
                    ...initialTrack,
                    videoId: videoCand.videoId,
                    artwork:
                      resolveTrackArtwork({ ...initialTrack, videoId: videoCand.videoId }) ||
                      videoCand.artwork ||
                      initialTrack.artwork,
                    playbackRef: videoCand.videoId,
                    provider: 'youtube',
                    playbackStatus: 'official-video',
                    capabilities: {
                      ...initialTrack.capabilities,
                      isPreviewOnly: false,
                      requiresVisibleVideo: true,
                      qualityLabel: 'Official Video',
                    },
                  };
                  track = videoTrack;
                  setQueue((prev) =>
                    prev.map((qItem, idx) => (idx === targetIndex ? videoTrack : qItem))
                  );
                  sessionTrackRef.current = track;
                  if (track.artwork && track.artwork !== initialTrack.artwork) {
                    applyTrackPaletteImmediately(track);
                  }
                  audioEngine.stop();
                  spotifyPlayer.pause().catch(() => {});
                  setActivePlaybackEngine('youtube');
                  activePlaybackEngineRef.current = 'youtube';
                  setIsPlaying(true);
                  setIsBuffering(true);
                  try {
                    ytControllerRef.current?.play();
                  } catch {
                    // Controller will start when ready
                  }
                  return;
                }

                setIsPlaying(false);
                setPlayerError('Audio unavailable for this track across enabled sources.');
                pushToast('Audio unavailable for this track across enabled sources.', 'info');
                return;
              }
            }
          }
        } catch (err) {
          if (isAbortError(err) || attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
            return;
          }
          setIsPlaying(false);
          setPlayerError('Audio unavailable for this track across enabled sources.');
          pushToast('Audio unavailable for this track across enabled sources.', 'info');
          return;
        } finally {
          if (attemptId === playbackAttemptRef.current && (!reqUid || isActiveAccountSession(reqUid, reqGen))) {
            setIsResolvingPlayback(false);
          }
        }
      }

      if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
      sessionTrackRef.current = track;

      // Update palette only if stream resolution supplied a newer artwork URL
      if (track.artwork && track.artwork !== initialTrack.artwork) {
        applyTrackPaletteImmediately(track);
      }

      // Record listening history strictly under the active verified UID
      if (reqUid) {
        recordHistoryLocal(track, reqUid)
          .then(() => loadHistory(reqUid))
          .then((items) => {
            if (isActiveAccountSession(reqUid, reqGen)) {
              setHistory(items);
            }
          })
          .catch(() => {});
      }

      // Optional ListenBrainz & Last.fm Now Playing submission (non-blocking in parallel so it never delays audio)
      if (prefsRef.current.listenBrainzEnabled && listenBrainzStatusRef.current?.connected) {
        const scrobbleTrack = track;
        const scrobbleSid = playSessionIdRef.current;
        void buildIntegrationHeaders(true)
          .then((scrobbleHeaders) => {
            if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
              return null;
            }
            return fetch('/api/integrations/listenbrainz/scrobble', {
              method: 'POST',
              headers: scrobbleHeaders,
              credentials: 'include',
              signal: accountSignal,
              body: JSON.stringify({
                title: scrobbleTrack.title,
                artist: scrobbleTrack.artist,
                album: scrobbleTrack.album,
                duration: scrobbleTrack.duration,
                listenType: 'playing_now',
                playSessionId: scrobbleSid,
              }),
            });
          })
          .then((r) => {
            if (!r || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
            if (r.status === 401) {
              setListenBrainzStatus({ connected: false });
              updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (prefsRef.current.lastFmEnabled && lastFmStatusRef.current?.connected) {
        const scrobbleTrack = track;
        const scrobbleSid = playSessionIdRef.current;
        void buildIntegrationHeaders(true)
          .then((scrobbleHeaders) => {
            if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
              return null;
            }
            return fetch('/api/integrations/lastfm/scrobble', {
              method: 'POST',
              headers: scrobbleHeaders,
              credentials: 'include',
              signal: accountSignal,
              body: JSON.stringify({
                title: scrobbleTrack.title,
                artist: scrobbleTrack.artist,
                album: scrobbleTrack.album,
                duration: scrobbleTrack.duration,
                listenType: 'playing_now',
                playSessionId: scrobbleSid,
              }),
            });
          })
          .then((r) => {
            if (!r || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
            if (r.status === 401) {
              setLastFmStatus((prev) => (prev ? { ...prev, connected: false, username: undefined } : prev));
              updatePreferences({ lastFmEnabled: false, lastFmUsername: '' }).catch(() => {});
            }
          })
          .catch(() => {});
      }

      // Dedicated YouTube-first playback flow with 5-second startup watchdog and strict parallel fallback.
      // Preserves currentTrack & queue completely unmodified and stores resolved stream in resolvedSource.
      if (useYoutubeFirstWithStrictFallback && knownYtVideoId) {
        stopAudioEngineAndNative();
        spotifyPlayer.pause().catch(() => {});
        try {
          ytControllerRef.current?.pause();
        } catch {
          // Ignore
        }
        setActivePlaybackEngine('audio');
        activePlaybackEngineRef.current = 'audio';
        setIsResolvingPlayback(true);
        setIsBuffering(true);

        // Start 5-second watchdog: if YouTube does not start playing within 5 seconds, start fallback search
        ytStartupTimerRef.current = window.setTimeout(() => {
          ytStartupTimerRef.current = null;
          if (attemptId !== playbackAttemptRef.current) return;
          if (ytPlaybackConfirmedAttemptRef.current === attemptId) return;
          console.log('[PlaybackSource] YouTube stream did not start playing within 5 seconds — starting fallback:', {
            trackId: initialTrack.id,
            videoId: knownYtVideoId,
          });
          void runStrictYoutubeFallback({
            originalTrack: initialTrack,
            videoId: knownYtVideoId,
            attemptId,
            reqUid,
            reqGen,
            triggerReason: 'YouTube stream did not start playing within 5 seconds',
            allowAfterError: false,
          });
        }, 5000);

        let ytmStream: EagerYtmResolution;
        let usedCachedYtmUrl = false;
        let cacheOrigin: 'none' | 'cache' | 'prefetch' | 'prefetch-inflight' = 'none';

        if (eagerCachedYtmEntry && eagerCachedYtmEntry.videoId === knownYtVideoId) {
          ytmStream = eagerCachedYtmEntry.result;
          usedCachedYtmUrl = true;
          cacheOrigin = eagerCachedYtmEntry.origin === 'prefetch' ? 'prefetch' : 'cache';
          if (eagerCachedYtmEntry.origin === 'prefetch') {
            markCachedYtmStreamUsed(knownYtVideoId);
          }
          cleanupEagerYtmListeners();
        } else if (eagerYtmPromise && initialYtVideoId === knownYtVideoId) {
          try {
            ytmStream = await eagerYtmPromise;
            cacheOrigin = eagerYtmOrigin;
          } finally {
            cleanupEagerYtmListeners();
          }
          if (ytmStream.aborted) {
            return;
          }
        } else {
          cleanupEagerYtmListeners();
          const ytCtrl = new AbortController();
          ytResolveAbortRef.current = ytCtrl;
          const onAccountAbortYt = () => ytCtrl.abort();
          if (accountSignal) {
            if (accountSignal.aborted) {
              ytCtrl.abort();
            } else {
              accountSignal.addEventListener('abort', onAccountAbortYt, { once: true });
            }
          }
          try {
            ytmStream = await resolveYtmAudioStreamUrl(knownYtVideoId, { signal: ytCtrl.signal });
          } catch (err) {
            if (accountSignal) accountSignal.removeEventListener('abort', onAccountAbortYt);
            if (ytResolveAbortRef.current === ytCtrl) ytResolveAbortRef.current = null;
            if (isAbortError(err)) {
              return;
            }
            ytmStream = {
              ok: false,
              error: err instanceof Error ? err.message : 'Unable to resolve YouTube Music audio stream.',
            };
          } finally {
            if (accountSignal) accountSignal.removeEventListener('abort', onAccountAbortYt);
            if (ytResolveAbortRef.current === ytCtrl) ytResolveAbortRef.current = null;
          }
        }

        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
          return;
        }

        // If a fallback already took over while YouTube was resolving, do not clobber it
        const currentResolved = resolvedSourceRef.current as ResolvedPlaybackSource | null;
        if (
          currentResolved?.trackId === initialTrack.id &&
          currentResolved.provider !== 'youtube'
        ) {
          return;
        }

        if (!ytmStream.ok || !ytmStream.url) {
          failedSourceIdsRef.current.add('youtube_music');
          failedSourceIdsRef.current.add('youtube');
          console.log('[PlaybackSource] YouTube stream resolution errored:', {
            trackId: initialTrack.id,
            videoId: knownYtVideoId,
            error: ytmStream.error || 'No playable YouTube stream returned',
          });
          await runStrictYoutubeFallback({
            originalTrack: initialTrack,
            videoId: knownYtVideoId,
            attemptId,
            reqUid,
            reqGen,
            triggerReason: ytmStream.error || 'YouTube stream resolution failed',
            allowAfterError: true,
          });
          return;
        }

        if (!usedCachedYtmUrl) {
          setCachedYtmStreamUrl(knownYtVideoId, ytmStream, 'playback');
        } else {
          ytUsedCachedUrlAttemptRef.current = attemptId;
        }

        const applyResolvedYtmAndPlay = async (
          stream: Awaited<ReturnType<typeof resolveYtmAudioStreamUrl>>,
          originTag: 'none' | 'cache' | 'prefetch' | 'prefetch-inflight',
          isRetryAfterCacheFailure: boolean
        ) => {
          const resolvedMs = performance.now();
          if (playbackTimingRef.current?.attemptId === attemptId) {
            playbackTimingRef.current.resolvedMs = resolvedMs;
            playbackTimingRef.current.firstByteMs = null;
            playbackTimingRef.current.firstByteLogged = false;
            playbackTimingRef.current.cacheStatus = originTag;
            playbackTimingRef.current.firstPlayingLogged = false;
          }
          console.log('[PlaybackTiming] Stream URL resolve:', {
            trackId: initialTrack.id,
            videoId: knownYtVideoId,
            title: initialTrack.title,
            tapToResolvedMs: Math.round(resolvedMs - tapMs),
            sessionLookupMs: stream.timing?.sessionLookupMs ?? null,
            sessionCacheStatus: stream.timing?.sessionCacheStatus ?? null,
            serverResolveMs: stream.timing?.streamResolveMs ?? null,
            clientResolveMs: stream.timing?.clientResolveMs ?? null,
            codec: stream.codec || 'OPUS',
            bitrateKbps: stream.bitrateKbps || 128,
            clientUsed: stream.clientUsed,
            source: 'youtube_music',
            cacheUsed: originTag !== 'none',
            cacheOrigin: originTag,
            ...(isRetryAfterCacheFailure ? { retriedFreshAfterCacheFailure: true } : {}),
          });

          const ytmAudioInfo: AudioStreamInfo = {
            codec: stream.codec || 'AAC',
            container: stream.container || 'M4A/MP4',
            bitrateKbps: stream.bitrateKbps || 128,
            sampleRateHz: stream.sampleRateHz || 44100,
            channels: stream.channels || 2,
            isLossless: false,
            sourceId: 'youtube_music',
            sourceName: 'YouTube Music',
          };

          const ytResolved: ResolvedPlaybackSource = {
            trackId: initialTrack.id,
            provider: 'youtube',
            sourceId: 'youtube_music',
            sourceName: 'YouTube Music',
            playbackRef: stream.url!,
            audioInfo: ytmAudioInfo,
            reason:
              originTag === 'prefetch' || originTag === 'prefetch-inflight'
                ? 'YouTube stream (primary, prefetched)'
                : originTag === 'cache'
                ? 'YouTube stream (primary, cached)'
                : 'YouTube stream (primary)',
          };
          resolvedSourceRef.current = ytResolved;
          setResolvedSource(ytResolved);
          setActiveAudioInfo(ytmAudioInfo);

          console.log('[DEBUG LOG] Step 5 - Final URL given to audio element:', {
            provider: 'youtube',
            id: initialTrack.id,
            videoId: knownYtVideoId,
            playbackRef: stream.url,
          });

          await playResolvedAudioUrl(initialTrack, stream.url!, {
            isBlob: false,
            crossfadeSeconds: prefsRef.current.crossfadeSeconds,
            autoplay: true,
          });
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
            return;
          }
          // If the audio element is already playing immediately on play() resolve, confirm right away
          if (nativeMedia3ActiveRef.current || audioEngine.isPlayingNative()) {
            confirmYoutubePlaybackStarted(attemptId);
          }
        };

        try {
          await applyResolvedYtmAndPlay(ytmStream, cacheOrigin, false);
        } catch (playErr) {
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
            return;
          }

          // If a cached URL failed to play, discard it and resolve fresh once before failing over
          if (usedCachedYtmUrl && ytCacheRetriedAttemptRef.current !== attemptId) {
            ytCacheRetriedAttemptRef.current = attemptId;
            ytUsedCachedUrlAttemptRef.current = 0;
            invalidateCachedYtmStreamUrl(knownYtVideoId);
            console.log('[PlaybackTiming] Cached YouTube stream URL failed to play — discarding cache and re-resolving:', {
              trackId: initialTrack.id,
              videoId: knownYtVideoId,
              error: playErr instanceof Error ? playErr.message : String(playErr),
            });

            const retryCtrl = new AbortController();
            ytResolveAbortRef.current = retryCtrl;
            const onAccountAbortRetry = () => retryCtrl.abort();
            if (accountSignal) {
              if (accountSignal.aborted) {
                retryCtrl.abort();
              } else {
                accountSignal.addEventListener('abort', onAccountAbortRetry, { once: true });
              }
            }
            let freshStream: Awaited<ReturnType<typeof resolveYtmAudioStreamUrl>>;
            try {
              freshStream = await resolveYtmAudioStreamUrl(knownYtVideoId, { signal: retryCtrl.signal });
            } catch (retryErr) {
              if (accountSignal) accountSignal.removeEventListener('abort', onAccountAbortRetry);
              if (ytResolveAbortRef.current === retryCtrl) ytResolveAbortRef.current = null;
              if (isAbortError(retryErr)) return;
              freshStream = {
                ok: false,
                error: retryErr instanceof Error ? retryErr.message : 'Unable to re-resolve YouTube stream.',
              };
            } finally {
              if (accountSignal) accountSignal.removeEventListener('abort', onAccountAbortRetry);
              if (ytResolveAbortRef.current === retryCtrl) ytResolveAbortRef.current = null;
            }

            if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
              return;
            }
            const afterRetryResolved = resolvedSourceRef.current as ResolvedPlaybackSource | null;
            if (
              afterRetryResolved?.trackId === initialTrack.id &&
              afterRetryResolved.provider !== 'youtube'
            ) {
              return;
            }

            if (freshStream.ok && freshStream.url) {
              setCachedYtmStreamUrl(knownYtVideoId, freshStream, 'playback');
              try {
                await applyResolvedYtmAndPlay(freshStream, 'none', true);
                return;
              } catch (freshPlayErr) {
                if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
                  return;
                }
                playErr = freshPlayErr;
              }
            } else {
              playErr = new Error(freshStream.error || 'Fresh YouTube stream resolution failed after cache discard');
            }
          }

          failedSourceIdsRef.current.add('youtube_music');
          failedSourceIdsRef.current.add('youtube');
          console.log('[PlaybackSource] YouTube stream playback errored:', {
            trackId: initialTrack.id,
            videoId: knownYtVideoId,
            error: playErr instanceof Error ? playErr.message : String(playErr),
          });
          await runStrictYoutubeFallback({
            originalTrack: initialTrack,
            videoId: knownYtVideoId,
            attemptId,
            reqUid,
            reqGen,
            triggerReason:
              playErr instanceof Error && playErr.message
                ? `YouTube playback error: ${playErr.message}`
                : 'YouTube playback error',
            allowAfterError: true,
          });
        }
        return;
      }

      let isDirectStreamUrl =
        Boolean(track.playbackRef) &&
        (track.playbackRef.startsWith('/api/sources/stream-proxy') ||
          track.playbackRef.startsWith('http://') ||
          track.playbackRef.startsWith('https://'));

      // Backend YouTube audio URL resolution & deciphering (ticket-backed stream)
      const targetYtVideoId =
        track.provider === 'youtube' || track.playbackStatus === 'official-video'
          ? (track.videoId || (!isDirectStreamUrl ? track.playbackRef : undefined) || '').replace(/^ytm_/, '')
          : '';
      if (!isDirectStreamUrl && !isExplicitMusicVideo && /^[a-zA-Z0-9_-]{6,20}$/.test(targetYtVideoId)) {
        let ytmStream: Awaited<ReturnType<typeof resolveYtmAudioStreamUrl>>;
        try {
          ytmStream = await resolveYtmAudioStreamUrl(targetYtVideoId, { signal: accountSignal });
        } catch (err) {
          if (isAbortError(err)) return;
          ytmStream = { ok: false, error: 'Unable to resolve YouTube Music audio stream.' };
        }
        if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) return;
        if (ytmStream.ok && ytmStream.url) {
          const ytmAudioInfo: AudioStreamInfo = {
            codec: ytmStream.codec || 'AAC',
            container: ytmStream.container || 'M4A/MP4',
            bitrateKbps: ytmStream.bitrateKbps || 160,
            sampleRateHz: ytmStream.sampleRateHz || 44100,
            channels: ytmStream.channels || 2,
            isLossless: false,
            sourceId: 'youtube_music',
            sourceName: 'YouTube Music',
          };
          const updatedTrack: Track = {
            ...track,
            provider: 'youtube',
            videoId: targetYtVideoId,
            artwork: resolveTrackArtwork({ ...track, videoId: targetYtVideoId }),
            playbackRef: ytmStream.url,
            sourceId: 'youtube_music',
            sourceName: 'YouTube Music',
            audioInfo: ytmAudioInfo,
            playbackStatus: 'full-audio',
            capabilities: {
              ...track.capabilities,
              audioOnly: true,
              requiresVisibleVideo: false,
              supportsEqualizer: true,
              supportsVisualizer: true,
              supportsCrossfade: true,
              supportsPlaybackSpeed: true,
              isPreviewOnly: false,
              qualityLabel: `${ytmAudioInfo.bitrateKbps} kbps · ${ytmAudioInfo.codec} · On-Device`,
            },
          };
          track = updatedTrack;
          isDirectStreamUrl = true;
          sessionTrackRef.current = updatedTrack;
          setActiveAudioInfo(ytmAudioInfo);
          setQueue((prev) => prev.map((qItem, idx) => (idx === targetIndex ? updatedTrack : qItem)));
        }
      }

      console.log('[DEBUG LOG] Step 5 - Final URL given to audio element:', {
        provider: track.provider,
        id: track.id,
        videoId: track.videoId,
        playbackRef: track.playbackRef,
      });

      // Unified YouTube Playback Mode (when no direct audio stream URL was extracted)
      if (
        !isDirectStreamUrl &&
        ((track.provider === 'youtube' &&
          (track.capabilities.requiresVisibleVideo || track.videoId || track.playbackRef)) ||
          track.playbackStatus === 'official-video')
      ) {
        stopAudioEngineAndNative();
        spotifyPlayer.pause().catch(() => {});
        setActivePlaybackEngine('youtube');
        activePlaybackEngineRef.current = 'youtube';
        setIsPlaying(true);
        setIsBuffering(true);
        try {
          ytControllerRef.current?.play();
        } catch {
          // Ignore
        }
        return;
      }

      // Direct Audio Playback Mode
      const directEngine =
        track.provider === 'spotify' && track.playbackRef.startsWith('spotify:track:')
          ? 'spotify'
          : 'audio';
      setActivePlaybackEngine(directEngine);
      activePlaybackEngineRef.current = directEngine;
      try {
        ytControllerRef.current?.pause();
      } catch {
        // Ignore
      }

      try {
        if (matchedLocalBlob) {
          spotifyPlayer.pause().catch(() => {});
          const blobUrl = URL.createObjectURL(matchedLocalBlob);
          if (matchedLocalInfo) {
            setActiveAudioInfo(matchedLocalInfo);
          }
          if (playbackTimingRef.current?.attemptId === attemptId) {
            const resolvedMs = performance.now();
            playbackTimingRef.current.resolvedMs = resolvedMs;
            console.log('[PlaybackTiming] Tap -> Resolved URL:', {
              trackId: initialTrack.id,
              videoId: initialTrack.videoId,
              title: initialTrack.title,
              tapToResolvedMs: Math.round(resolvedMs - tapMs),
              source: 'local',
              cacheUsed: false,
              cacheOrigin: 'none',
            });
          }
          await playResolvedAudioUrl(initialTrack, blobUrl, {
            isBlob: true,
            crossfadeSeconds: prefsRef.current.crossfadeSeconds,
            autoplay: true,
          });
          return;
        }

        if (track.provider === 'local') {
          const isNativeLocalUri =
            Boolean(track.playbackRef) &&
            (track.playbackRef.startsWith('content://') || track.playbackRef.startsWith('file://'));
          if (isNativeLocalUri && androidAudioBridge.isNativeAndroidMedia3Available()) {
            spotifyPlayer.pause().catch(() => {});
            setActiveAudioInfo(
              track.audioInfo || {
                codec: 'UNKNOWN',
                isLossless: false,
                sourceId: 'local',
                sourceName: 'Local Device Library',
              }
            );
            await playResolvedAudioUrl(track, track.playbackRef, {
              isBlob: false,
              crossfadeSeconds: prefsRef.current.crossfadeSeconds,
              autoplay: true,
            });
            return;
          }
          setPlayerError(
            isNativeLocalUri
              ? 'Native Android audio playback is required for device content URIs.'
              : 'Local audio file is no longer in browser storage. Please re-import it.'
          );
          setIsPlaying(false);
          return;
        }

        // Build genuine AudioStreamInfo if track was already direct full-audio (e.g. Saavn/Audius from search)
        if (!track.audioInfo) {
          const fallbackInfo: AudioStreamInfo =
            track.provider === 'saavn'
              ? {
                  codec: 'AAC',
                  container: 'M4A/MP4',
                  bitrateKbps: track.playbackRef.includes('_160.') ? 160 : 320,
                  sampleRateHz: 44100,
                  channels: 2,
                  isLossless: false,
                  sourceId: 'saavn',
                  sourceName: 'Saavn Audio',
                }
              : track.provider === 'audius'
              ? {
                  codec: 'MP3',
                  container: 'MPEG',
                  bitrateKbps: 320,
                  sampleRateHz: 44100,
                  channels: 2,
                  isLossless: false,
                  sourceId: 'audius',
                  sourceName: 'Audius Open Audio',
                }
              : {
                  codec: 'UNKNOWN',
                  isLossless: false,
                  sourceId: track.sourceId || track.provider,
                  sourceName: track.sourceName || track.provider.toUpperCase(),
                };
          setActiveAudioInfo(fallbackInfo);
        } else {
          setActiveAudioInfo(track.audioInfo);
        }

        // Automatic fallback loop across verified candidates if primary stream fails to load
        const attemptList: Track[] = [
          track,
          ...resolvedCandidates
            .filter(
              (c) =>
                c.track.playbackRef !== track.playbackRef &&
                c.track.capabilities?.audioOnly !== false &&
                c.track.provider !== 'youtube'
            )
            .map((c) => ({
              ...initialTrack,
              provider: c.track.provider,
              playbackRef: c.track.playbackRef,
              downloadUrl: c.track.downloadUrl,
              sourceId: c.sourceId,
              sourceName: c.sourceName,
              capabilities: {
                ...initialTrack.capabilities,
                ...c.track.capabilities,
                isPreviewOnly: false,
                requiresVisibleVideo: false,
              },
              audioInfo: c.audioInfo,
            })),
        ];

        let played = false;
        let lastErr: unknown = null;
        for (const candTrack of attemptList) {
          if (attemptId !== playbackAttemptRef.current) return;
          try {
            if (candTrack.provider === 'spotify' && candTrack.playbackRef.startsWith('spotify:track:')) {
              stopAudioEngineAndNative();
              setActivePlaybackEngine('spotify');
              activePlaybackEngineRef.current = 'spotify';
              await spotifyPlayer.playUri(candTrack.playbackRef, 0);
            } else {
              spotifyPlayer.pause().catch(() => {});
              setActivePlaybackEngine('audio');
              activePlaybackEngineRef.current = 'audio';
              if (playbackTimingRef.current?.attemptId === attemptId) {
                const resolvedMs = performance.now();
                playbackTimingRef.current.resolvedMs = resolvedMs;
                console.log('[PlaybackTiming] Tap -> Resolved URL:', {
                  trackId: initialTrack.id,
                  videoId: initialTrack.videoId,
                  title: initialTrack.title,
                  tapToResolvedMs: Math.round(resolvedMs - tapMs),
                  source: candTrack.sourceId || candTrack.provider,
                  cacheUsed: false,
                  cacheOrigin: 'none',
                });
              }
              await playResolvedAudioUrl(candTrack, candTrack.playbackRef, {
                isBlob: false,
                crossfadeSeconds: prefsRef.current.crossfadeSeconds,
                autoplay: true,
              });
            }
            if (candTrack.audioInfo) {
              setActiveAudioInfo(candTrack.audioInfo);
            }
            if (candTrack.playbackRef !== track.playbackRef) {
              setQueue((prev) =>
                prev.map((qItem, idx) => (idx === targetIndex ? candTrack : qItem))
              );
              pushToast(
                `Switched to ${candTrack.sourceName || candTrack.provider} after fallback.`,
                'info'
              );
            }
            played = true;
            break;
          } catch (innerErr) {
            failedSourceIdsRef.current.add(candTrack.sourceId || candTrack.provider);
            lastErr = innerErr;
          }
        }

        if (!played) {
          const ytCand =
            activeOfficialVideoCandidate ||
            resolvedCandidates.find((c) => c.track.provider === 'youtube' || c.track.videoId)?.track;
          const fallbackVideoId =
            track.videoId ||
            initialTrack.videoId ||
            ytCand?.videoId ||
            (ytCand && 'playbackRef' in ytCand ? ytCand.playbackRef : undefined);
          if (fallbackVideoId && /^[a-zA-Z0-9_-]{6,20}$/.test(fallbackVideoId)) {
            const embedTrack: Track = {
              ...initialTrack,
              videoId: fallbackVideoId,
              artwork: resolveTrackArtwork({ ...initialTrack, videoId: fallbackVideoId }),
              playbackRef: fallbackVideoId,
              provider: 'youtube',
              playbackStatus: 'official-video',
              capabilities: {
                ...initialTrack.capabilities,
                audioOnly: false,
                requiresVisibleVideo: true,
                isPreviewOnly: false,
                qualityLabel: 'YouTube Official · Embedded',
              },
            };
            sessionTrackRef.current = embedTrack;
            setQueue((prev) =>
              prev.map((qItem, idx) => (idx === targetIndex ? embedTrack : qItem))
            );
            stopAudioEngineAndNative();
            spotifyPlayer.pause().catch(() => {});
            setActivePlaybackEngine('youtube');
            activePlaybackEngineRef.current = 'youtube';
            setIsPlaying(true);
            setIsBuffering(true);
            try {
              ytControllerRef.current?.play();
            } catch {
              // Controller will start when ready
            }
            return;
          }
          throw lastErr || new Error('Unable to start audio stream from available sources.');
        }
      } catch {
        setPlayerError('Audio unavailable for this track across enabled sources.');
        setIsPlaying(false);
      }
    },
    [
      clearYoutubePlaybackWatchdog,
      confirmYoutubePlaybackStarted,
      flushTelemetry,
      isActiveAccountSession,
      pushToast,
      runStrictYoutubeFallback,
    ]
  );

  const playTrack = useCallback(
    async (track: Track, newQueue?: Track[]) => {
      if (track.importStatus === 'not_found' && !extractValidTrackYoutubeVideoId(track)) {
        pushToast(
          `"${track.title}" was not found on YouTube Music. Use Retry unmatched to search again.`,
          'info'
        );
        return;
      }
      let targetQueue = queueRef.current;
      let targetIdx = targetQueue.findIndex((t) => t.id === track.id);

      if (newQueue && newQueue.length > 0) {
        targetQueue = newQueue;
        targetIdx = targetQueue.findIndex((t) => t.id === track.id);
        if (targetIdx === -1) {
          targetQueue = [track, ...newQueue];
          targetIdx = 0;
        }
        const selectedVid = extractValidTrackYoutubeVideoId(track);
        const cancelled = cancelYtmPrefetches(selectedVid ? new Set([selectedVid]) : undefined);
        if (cancelled > 0) {
          console.log('[PlaybackPrefetch] Queue replaced — cancelled pending stream prefetches:', {
            cancelled,
          });
        }
        setQueue(targetQueue);
      } else if (targetIdx === -1) {
        targetQueue = [...targetQueue, track];
        targetIdx = targetQueue.length - 1;
        setQueue(targetQueue);
      }

      await startTrackAtIndex(targetIdx, targetQueue);
    },
    [startTrackAtIndex]
  );

  const playQueueIndex = useCallback(
    async (targetIdx: number) => {
      const q = queueRef.current;
      if (targetIdx < 0 || targetIdx >= q.length) return;
      await startTrackAtIndex(targetIdx, q);
    },
    [startTrackAtIndex]
  );

  const nextTrack = useCallback(async () => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const cur = indexRef.current;

    if (repeatRef.current === 'track' && cur >= 0) {
      await startTrackAtIndex(cur, q);
      return;
    }

    if (shuffleRef.current && q.length > 1) {
      let nextIdx = cur;
      while (nextIdx === cur) {
        nextIdx = Math.floor(Math.random() * q.length);
      }
      await startTrackAtIndex(nextIdx, q);
      return;
    }

    if (cur + 1 < q.length) {
      await startTrackAtIndex(cur + 1, q);
    } else if (repeatRef.current === 'queue') {
      await startTrackAtIndex(0, q);
    } else if (autoplayRef.current) {
      const curTrack = q[cur] || currentTrackRef.current;
      const existingIds = new Set(q.map((t) => t.id));
      let addedTracks: Track[] = [];

      if (curTrack?.videoId) {
        try {
          const upNextTracks = await getYtmUpNextOnDevice(curTrack.videoId, 12);
          addedTracks = upNextTracks.filter((t) => !existingIds.has(t.id)).slice(0, 8);
        } catch {
          // Fall back to catalog search / discovery pool
        }
      }

      if (addedTracks.length === 0 && curTrack?.artist) {
        try {
          const res = await fetch(
            `/api/search?q=${encodeURIComponent(curTrack.artist)}&filter=songs`
          );
          if (res.ok) {
            const payload = (await res.json()) as { tracks?: Track[] };
            if (Array.isArray(payload.tracks)) {
              addedTracks = payload.tracks.filter((t) => !existingIds.has(t.id)).slice(0, 8);
            }
          }
        } catch {
          // Fall back to already-fetched discovery catalog
        }
      }

      if (addedTracks.length === 0 && homeFeedRef.current) {
        const pool = [
          ...(homeFeedRef.current.recommended || []),
          ...(homeFeedRef.current.trending || []),
          ...(homeFeedRef.current.discoverNew || []),
        ];
        addedTracks = pool.filter((t) => !existingIds.has(t.id)).slice(0, 8);
      }

      if (addedTracks.length > 0) {
        const nextQueue = [...q, ...addedTracks];
        setQueue(nextQueue);
        await startTrackAtIndex(q.length, nextQueue);
      } else {
        setIsPlaying(false);
      }
    } else {
      setIsPlaying(false);
    }
  }, [startTrackAtIndex]);

  const prevTrack = useCallback(async () => {
    const q = queueRef.current;
    if (q.length === 0) return;
    if (currentTime > 3) {
      seekTo(0);
      return;
    }
    const cur = indexRef.current;
    const prevIdx = cur > 0 ? cur - 1 : repeatRef.current === 'queue' ? q.length - 1 : 0;
    await startTrackAtIndex(prevIdx, q);
  }, [currentTime, startTrackAtIndex]);

  const togglePlayPause = useCallback(async () => {
    const track = currentTrackRef.current;
    if (!track) {
      if (queueRef.current.length > 0) {
        await startTrackAtIndex(0, queueRef.current);
      }
      return;
    }

    if (activePlaybackEngineRef.current === 'youtube') {
      if (isPlaying) {
        ytControllerRef.current?.pause();
      } else if (ytControllerRef.current) {
        ytControllerRef.current.play();
      } else {
        await startTrackAtIndex(indexRef.current, queueRef.current);
      }
      return;
    }

    if (
      activePlaybackEngineRef.current === 'spotify' ||
      (track.provider === 'spotify' && track.playbackRef.startsWith('spotify:track:'))
    ) {
      try {
        if (isPlaying) {
          await spotifyPlayer.pause();
        } else {
          await spotifyPlayer.resume();
        }
      } catch {
        await startTrackAtIndex(indexRef.current, queueRef.current);
      }
      return;
    }

    if (nativeMedia3ActiveRef.current) {
      if (isPlaying) {
        await androidAudioBridge.pauseNative();
      } else {
        const ok = await androidAudioBridge.playNative();
        if (!ok) {
          await startTrackAtIndex(indexRef.current, queueRef.current);
        }
      }
      return;
    }

    if (isPlaying) {
      audioEngine.pause();
    } else {
      try {
        await audioEngine.play();
      } catch {
        // Reload track if restored from IndexedDB without an active audio src yet
        await startTrackAtIndex(indexRef.current, queueRef.current);
      }
    }
  }, [isPlaying, startTrackAtIndex]);

  const seekTo = useCallback((seconds: number) => {
    setCurrentTime(seconds);
    if (activePlaybackEngineRef.current === 'youtube') {
      ytControllerRef.current?.seekTo(seconds);
    } else if (
      activePlaybackEngineRef.current === 'spotify' ||
      (currentTrackRef.current?.provider === 'spotify' &&
        currentTrackRef.current.playbackRef.startsWith('spotify:track:'))
    ) {
      spotifyPlayer.seek(seconds).catch(() => {});
    } else if (nativeMedia3ActiveRef.current) {
      androidAudioBridge.seekNative(seconds).catch(() => {});
    } else {
      audioEngine.seek(seconds);
    }
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    audioEngine.setVolume(clamped);
    androidAudioBridge.setVolumeNative(clamped).catch(() => {});
    spotifyPlayer.setVolume(clamped).catch(() => {});
    try {
      ytControllerRef.current?.setVolume(clamped);
    } catch {
      // Ignore if video player is unmounted
    }
  }, []);

  const toggleMute = useCallback(() => {
    const nextMuted = !muted;
    const effVol = nextMuted ? 0 : volume || 0.7;
    setMuted(nextMuted);
    audioEngine.setVolume(effVol);
    androidAudioBridge.setVolumeNative(effVol).catch(() => {});
    spotifyPlayer.setVolume(effVol).catch(() => {});
    try {
      ytControllerRef.current?.setVolume(effVol);
    } catch {
      // Ignore if video player is unmounted
    }
  }, [muted, volume]);

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'queue' : prev === 'queue' ? 'track' : 'off'));
  }, []);

  const toggleAutoplay = useCallback(() => {
    setAutoplay((prev) => {
      const next = !prev;
      pushToast(next ? 'Autoplay similar songs enabled.' : 'Autoplay disabled.', 'info');
      return next;
    });
  }, [pushToast]);

  const setPlaybackSpeed = useCallback((rate: number) => {
    const clamped = Math.max(0.5, Math.min(2, rate));
    setPlaybackSpeedState(clamped);
    audioEngine.setPlaybackSpeed(clamped);
    androidAudioBridge.setPlaybackSpeedNative(clamped).catch(() => {});
    try {
      ytControllerRef.current?.setPlaybackRate(clamped);
    } catch {
      // Ignore if video player is unmounted
    }
  }, []);

  const pauseAllEnginesForSleep = useCallback(() => {
    audioEngine.pause();
    audioEngine.cancelSleepFadeOut(true);
    androidAudioBridge.pauseNative().catch(() => {});
    androidAudioBridge.setSleepFadeOutNative(999_999, false).catch(() => {});
    ytControllerRef.current?.pause();
    spotifyPlayer.pause().catch(() => {});
    setIsPlaying(false);
  }, []);

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      setSleepTimerEndOfTrackState(false);
      sleepTimerEndOfTrackRef.current = false;
      if (minutes === null || minutes <= 0) {
        audioEngine.cancelSleepFadeOut(true);
        androidAudioBridge.setSleepFadeOutNative(999_999, false).catch(() => {});
        setSleepTimerMinutes(null);
        setSleepTimerEndsAt(null);
        pushToast('Sleep timer cancelled.');
      } else {
        const rounded = Math.round(minutes);
        setSleepTimerMinutes(rounded);
        setSleepTimerEndsAt(Date.now() + rounded * 60 * 1000);
        pushToast(`Sleep timer set for ${rounded} min.`);
      }
    },
    [pushToast]
  );

  const setSleepTimerEndOfTrack = useCallback(
    (enabled: boolean) => {
      if (enabled) {
        audioEngine.cancelSleepFadeOut(true);
        androidAudioBridge.setSleepFadeOutNative(999_999, false).catch(() => {});
        setSleepTimerMinutes(null);
        setSleepTimerEndsAt(null);
        setSleepTimerEndOfTrackState(true);
        sleepTimerEndOfTrackRef.current = true;
        pushToast('Sleep timer set for end of current track.');
      } else {
        setSleepTimerEndOfTrackState(false);
        sleepTimerEndOfTrackRef.current = false;
        pushToast('Sleep timer cancelled.');
      }
    },
    [pushToast]
  );

  const extendSleepTimer = useCallback(
    (extraMinutes: number) => {
      const safeExtra = Math.max(1, Math.round(extraMinutes));
      setSleepTimerEndOfTrackState(false);
      sleepTimerEndOfTrackRef.current = false;
      setSleepTimerEndsAt((prevEndsAt) => {
        const base = prevEndsAt && prevEndsAt > Date.now() ? prevEndsAt : Date.now();
        const nextEndsAt = base + safeExtra * 60 * 1000;
        const totalRemainingMin = Math.max(1, Math.ceil((nextEndsAt - Date.now()) / 60_000));
        setSleepTimerMinutes(totalRemainingMin);
        return nextEndsAt;
      });
      pushToast(`Added ${safeExtra} min to sleep timer.`);
    },
    [pushToast]
  );

  // Sleep timer tick (with smooth 30s perceptual fade-out when enabled)
  useEffect(() => {
    if (!sleepTimerEndsAt) {
      audioEngine.cancelSleepFadeOut(true);
      androidAudioBridge.setSleepFadeOutNative(999_999, false).catch(() => {});
      return;
    }
    const id = window.setInterval(() => {
      const remainingMs = sleepTimerEndsAt - Date.now();
      const fadeEnabled = prefsRef.current.fadeOutBeforePausing !== false;
      if (remainingMs <= 0) {
        pauseAllEnginesForSleep();
        setSleepTimerMinutes(null);
        setSleepTimerEndsAt(null);
        setSleepTimerEndOfTrackState(false);
        sleepTimerEndOfTrackRef.current = false;
        pushToast('Sleep timer finished — playback paused.', 'info');
      } else {
        audioEngine.updateSleepTimerFade(remainingMs, fadeEnabled);
        if (nativeMedia3ActiveRef.current) {
          androidAudioBridge.setSleepFadeOutNative(remainingMs, fadeEnabled).catch(() => {});
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt, pauseAllEnginesForSleep, pushToast]);

  // Runtime automatic fallback preserving selected song, artwork, and playback position
  const triggerRuntimeFallback = useCallback(
    async (reasonMsg: string) => {
      if (isFailingOverRef.current) return;
      const curIdx = indexRef.current;
      const cur = currentTrackRef.current;
      if (!cur || curIdx < 0) {
        setPlayerError(reasonMsg);
        setIsPlaying(false);
        return;
      }

      isFailingOverRef.current = true;
      const attemptId = playbackAttemptRef.current;
      const resumePos = Math.max(
        audioEngine.getAccurateCurrentTime(),
        spotifyPlayer.getAccurateCurrentTime(),
        currentTimeRef.current || 0
      );
      const curYtVideoId = extractValidTrackYoutubeVideoId(cur);
      const activeSourceId = resolvedSourceRef.current?.sourceId || cur.sourceId || cur.provider;

      // If a cached YouTube stream URL failed during playback, discard it and re-resolve fresh once
      if (
        curYtVideoId &&
        resolvedSourceRef.current?.sourceId !== 'youtube_iframe' &&
        ytUsedCachedUrlAttemptRef.current === attemptId &&
        ytCacheRetriedAttemptRef.current !== attemptId
      ) {
        ytCacheRetriedAttemptRef.current = attemptId;
        ytUsedCachedUrlAttemptRef.current = 0;
        invalidateCachedYtmStreamUrl(curYtVideoId);
        console.log('[PlaybackTiming] Cached YouTube stream URL failed during playback — discarding cache and re-resolving:', {
          trackId: cur.id,
          videoId: curYtVideoId,
          reason: reasonMsg,
        });

        const reqUid = activeUidRef.current;
        const reqGen = accountSessionGenRef.current;
        const accountSignal = accountAbortControllerRef.current?.signal;
        const retryCtrl = new AbortController();
        ytResolveAbortRef.current = retryCtrl;
        const onAccountAbortRetry = () => retryCtrl.abort();
        if (accountSignal) {
          if (accountSignal.aborted) {
            retryCtrl.abort();
          } else {
            accountSignal.addEventListener('abort', onAccountAbortRetry, { once: true });
          }
        }

        try {
          const freshStream = await resolveYtmAudioStreamUrl(curYtVideoId, { signal: retryCtrl.signal });
          if (attemptId !== playbackAttemptRef.current || (reqUid && !isActiveAccountSession(reqUid, reqGen))) {
            isFailingOverRef.current = false;
            return;
          }
          if (freshStream.ok && freshStream.url) {
            setCachedYtmStreamUrl(curYtVideoId, freshStream, 'playback');
            const freshAudioInfo: AudioStreamInfo = {
              codec: freshStream.codec || 'AAC',
              container: freshStream.container || 'M4A/MP4',
              bitrateKbps: freshStream.bitrateKbps || 160,
              sampleRateHz: freshStream.sampleRateHz || 44100,
              channels: freshStream.channels || 2,
              isLossless: false,
              sourceId: 'youtube_music',
              sourceName: 'YouTube Music',
            };
            const freshResolved: ResolvedPlaybackSource = {
              trackId: cur.id,
              provider: 'youtube',
              sourceId: 'youtube_music',
              sourceName: 'YouTube Music',
              playbackRef: freshStream.url,
              audioInfo: freshAudioInfo,
              reason: 'YouTube stream (fresh resolve after cached URL failed)',
            };
            resolvedSourceRef.current = freshResolved;
            setResolvedSource(freshResolved);
            setActiveAudioInfo(freshAudioInfo);
            if (playbackTimingRef.current?.attemptId === attemptId) {
              const resolvedMs = performance.now();
              playbackTimingRef.current.resolvedMs = resolvedMs;
              playbackTimingRef.current.firstByteMs = null;
              playbackTimingRef.current.firstByteLogged = false;
              playbackTimingRef.current.cacheStatus = 'none';
              playbackTimingRef.current.firstPlayingLogged = false;
              console.log('[PlaybackTiming] Stream URL resolve:', {
                trackId: cur.id,
                videoId: curYtVideoId,
                title: cur.title,
                tapToResolvedMs: Math.round(resolvedMs - playbackTimingRef.current.tapMs),
                sessionLookupMs: freshStream.timing?.sessionLookupMs ?? null,
                sessionCacheStatus: freshStream.timing?.sessionCacheStatus ?? null,
                serverResolveMs: freshStream.timing?.streamResolveMs ?? null,
                codec: freshStream.codec || 'OPUS',
                bitrateKbps: freshStream.bitrateKbps || 128,
                source: 'youtube_music',
                cacheUsed: false,
                cacheOrigin: 'none',
                retriedFreshAfterCacheFailure: true,
              });
            }

            await playResolvedAudioUrl(cur, freshStream.url, {
              isBlob: false,
              startTime: resumePos,
              crossfadeSeconds: 0,
              autoplay: true,
            });
            if (attemptId === playbackAttemptRef.current && (nativeMedia3ActiveRef.current || audioEngine.isPlayingNative())) {
              confirmYoutubePlaybackStarted(attemptId);
            }
            isFailingOverRef.current = false;
            return;
          }
        } catch (retryErr) {
          if (isAbortError(retryErr)) {
            isFailingOverRef.current = false;
            return;
          }
        } finally {
          if (accountSignal) accountSignal.removeEventListener('abort', onAccountAbortRetry);
          if (ytResolveAbortRef.current === retryCtrl) ytResolveAbortRef.current = null;
        }
      }

      if (activeSourceId) {
        failedSourceIdsRef.current.add(activeSourceId);
        if (activeSourceId === 'youtube' || activeSourceId === 'youtube_music') {
          failedSourceIdsRef.current.add('youtube');
          failedSourceIdsRef.current.add('youtube_music');
        }
      }

      // For tracks that have a YouTube videoId, always use the strict parallel fallback path
      // without mutating currentTrack or the queue.
      if (curYtVideoId) {
        try {
          if (ytStartupTimerRef.current !== null) {
            window.clearTimeout(ytStartupTimerRef.current);
            ytStartupTimerRef.current = null;
          }
          await runStrictYoutubeFallback({
            originalTrack: cur,
            videoId: curYtVideoId,
            attemptId,
            reqUid: activeUidRef.current,
            reqGen: accountSessionGenRef.current,
            triggerReason: reasonMsg || 'Audio playback error',
            resumePos,
            allowAfterError: true,
          });
        } finally {
          isFailingOverRef.current = false;
        }
        return;
      }

      try {
        const failedSet = failedSourceIdsRef.current;
        let nextCandidates = resolvedCandidatesRef.current.filter(
          (c) =>
            !failedSet.has(c.sourceId) &&
            !failedSet.has(c.track.provider) &&
            c.track.playbackRef !== cur.playbackRef &&
            c.track.capabilities?.audioOnly !== false &&
            c.track.provider !== 'youtube'
        );

        if (nextCandidates.length === 0) {
          const prefs = prefsRef.current;
          const headers = await buildIntegrationHeaders(true);
          const res = await fetch('/api/playback/resolve', {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify({
              title: cur.title,
              artist: cur.artist,
              album: cur.album || undefined,
              duration: cur.duration > 40 ? cur.duration : undefined,
              releaseYear: cur.releaseYear,
              isrc: cur.isrc,
              language: cur.language,
              videoId: cur.videoId,
              preferredQuality: prefs.audioQuality,
              trackLengthToleranceSec: prefs.trackLengthToleranceSec ?? 5,
              sourceOrder: prefs.audioSourceOrder,
              disabledSources: prefs.disabledAudioSources,
              excludeSourceIds: Array.from(failedSet),
              customAddons: prefs.customAudioAddons || [],
              webdavSources: prefs.webdavSources || [],
              smbSources: prefs.smbSources || [],
              sourceConfigs: prefs.sourceConfigs || {},
            }),
          });
          if (attemptId !== playbackAttemptRef.current) return;
          if (res.ok) {
            const payload = (await res.json()) as ResolvedPlaybackPayload;
            if (Array.isArray(payload.attempts)) {
              setSourceResolutionAttempts(payload.attempts);
            }
            if (Array.isArray(payload.candidates)) {
              resolvedCandidatesRef.current = payload.candidates;
              setAvailableStreamCandidates(payload.candidates);
              nextCandidates = payload.candidates.filter(
                (c) =>
                  !failedSet.has(c.sourceId) &&
                  !failedSet.has(c.track.provider) &&
                  c.track.playbackRef !== cur.playbackRef &&
                  c.track.capabilities?.audioOnly !== false &&
                  c.track.provider !== 'youtube'
              );
            }
          }
        }

        for (const cand of nextCandidates) {
          if (attemptId !== playbackAttemptRef.current) return;
          try {
            if (cand.track.provider === 'spotify' && cand.track.playbackRef.startsWith('spotify:track:')) {
              stopAudioEngineAndNative();
              await spotifyPlayer.playUri(cand.track.playbackRef, resumePos);
            } else {
              spotifyPlayer.pause().catch(() => {});
              await playResolvedAudioUrl(cur, cand.track.playbackRef, {
                isBlob: false,
                startTime: resumePos,
                crossfadeSeconds: 0,
                autoplay: true,
              });
            }

            // Strictly preserve selected song title, artist, album, and artwork
            const mergedTrack: Track = {
              ...cur,
              provider: cand.track.provider,
              playbackRef: cand.track.playbackRef,
              downloadUrl: cand.track.downloadUrl,
              sourceId: cand.sourceId,
              sourceName: cand.sourceName,
              audioInfo: cand.audioInfo,
              playbackStatus: 'full-audio',
              capabilities: {
                ...cur.capabilities,
                ...cand.track.capabilities,
                isPreviewOnly: false,
                requiresVisibleVideo: false,
              },
            };
            sessionTrackRef.current = mergedTrack;
            setActiveAudioInfo(cand.audioInfo);
            setPlayerError(null);
            setQueue((prev) => prev.map((qItem, idx) => (idx === curIdx ? mergedTrack : qItem)));
            pushToast(`Switched to ${cand.sourceName} seamlessly.`, 'info');
            return;
          } catch {
            failedSourceIdsRef.current.add(cand.sourceId);
          }
        }

        const fallbackVideoId = cur.videoId || (cur.id?.startsWith('ytm_') ? cur.id.slice(4) : undefined);
        if (fallbackVideoId && /^[a-zA-Z0-9_-]{6,20}$/.test(fallbackVideoId)) {
          // Try on-device YouTube direct stream URL first if not already failed
          if (!failedSet.has('youtube_music')) {
            const ytmFallbackStream = await resolveYtmAudioStreamUrl(fallbackVideoId);
            if (attemptId !== playbackAttemptRef.current) return;
            if (ytmFallbackStream.ok && ytmFallbackStream.url) {
              try {
                spotifyPlayer.pause().catch(() => {});
                await playResolvedAudioUrl(cur, ytmFallbackStream.url, {
                  isBlob: false,
                  startTime: resumePos,
                  crossfadeSeconds: 0,
                  autoplay: true,
                });
                const ytmAudioInfo: AudioStreamInfo = {
                  codec: ytmFallbackStream.codec || 'AAC',
                  container: ytmFallbackStream.container || 'M4A/MP4',
                  bitrateKbps: ytmFallbackStream.bitrateKbps || 160,
                  sampleRateHz: ytmFallbackStream.sampleRateHz || 44100,
                  channels: ytmFallbackStream.channels || 2,
                  isLossless: false,
                  sourceId: 'youtube_music',
                  sourceName: 'YouTube Music',
                };
                const mergedYtmTrack: Track = {
                  ...cur,
                  provider: 'youtube',
                  videoId: fallbackVideoId,
                  artwork: resolveTrackArtwork({ ...cur, videoId: fallbackVideoId }),
                  playbackRef: ytmFallbackStream.url,
                  sourceId: 'youtube_music',
                  sourceName: 'YouTube Music',
                  audioInfo: ytmAudioInfo,
                  playbackStatus: 'full-audio',
                  capabilities: {
                    ...cur.capabilities,
                    audioOnly: true,
                    requiresVisibleVideo: false,
                    supportsEqualizer: true,
                    supportsVisualizer: true,
                    supportsCrossfade: true,
                    isPreviewOnly: false,
                    qualityLabel: `${ytmAudioInfo.bitrateKbps} kbps · ${ytmAudioInfo.codec} · On-Device`,
                  },
                };
                sessionTrackRef.current = mergedYtmTrack;
                setActiveAudioInfo(ytmAudioInfo);
                setPlayerError(null);
                setQueue((prev) =>
                  prev.map((qItem, idx) => (idx === curIdx ? mergedYtmTrack : qItem))
                );
                pushToast('Switched to on-device YouTube Music stream.', 'info');
                return;
              } catch {
                failedSourceIdsRef.current.add('youtube_music');
              }
            }
          }

          const embedTrack: Track = {
            ...cur,
            videoId: fallbackVideoId,
            artwork: resolveTrackArtwork({ ...cur, videoId: fallbackVideoId }),
            playbackRef: fallbackVideoId,
            provider: 'youtube',
            playbackStatus: 'official-video',
            capabilities: {
              ...cur.capabilities,
              audioOnly: false,
              requiresVisibleVideo: true,
              isPreviewOnly: false,
              qualityLabel: 'YouTube Official · Embedded',
            },
          };
          sessionTrackRef.current = embedTrack;
          setQueue((prev) => prev.map((qItem, idx) => (idx === curIdx ? embedTrack : qItem)));
          stopAudioEngineAndNative();
          spotifyPlayer.pause().catch(() => {});
          setActivePlaybackEngine('youtube');
          activePlaybackEngineRef.current = 'youtube';
          setPlayerError(null);
          setIsPlaying(true);
          setIsBuffering(true);
          try {
            ytControllerRef.current?.play();
          } catch {
            // Controller will start when ready
          }
          return;
        }

        setPlayerError(reasonMsg || 'Audio stream unavailable across enabled sources.');
        setIsPlaying(false);
      } catch {
        setPlayerError(reasonMsg || 'Audio stream unavailable across enabled sources.');
        setIsPlaying(false);
      } finally {
        isFailingOverRef.current = false;
      }
    },
    [confirmYoutubePlaybackStarted, isActiveAccountSession, pushToast, runStrictYoutubeFallback]
  );

  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);

  // Wire audio engine & official Spotify SDK callbacks once
  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (cur, dur) => {
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
        if (cur > 0 && resolvedSourceRef.current?.provider === 'youtube') {
          confirmYoutubePlaybackStarted(playbackAttemptRef.current);
        }
        const activeTrack = currentTrackRef.current;
        if (
          activeTrack &&
          dur > 18 &&
          prefsRef.current.automixEnabled &&
          (prefsRef.current.bitPerfectMode || 'off') === 'off' &&
          !sleepTimerEndOfTrackRef.current &&
          repeatRef.current !== 'track' &&
          automixTriggeredTrackIdRef.current !== activeTrack.id &&
          activeTrackAnalysisRef.current
        ) {
          const plan = planAutomixTransition(
            activeTrackAnalysisRef.current,
            nextTrackAnalysisRef.current,
            prefsRef.current.crossfadeSeconds || 4
          );
          if (dur - cur <= plan.triggerAtRemainingSec) {
            automixTriggeredTrackIdRef.current = activeTrack.id;
            pendingAutomixTransitionRef.current = {
              crossfadeSeconds: plan.crossfadeDurationSec,
              startTime: plan.incomingStartSec,
            };
            nextTrackRef.current().catch(() => {});
          }
        }
      },
      onEnded: () => {
        if (sleepTimerEndOfTrackRef.current) {
          pauseAllEnginesForSleep();
          setSleepTimerEndOfTrackState(false);
          sleepTimerEndOfTrackRef.current = false;
          pushToast('Sleep timer finished — playback paused.', 'info');
          return;
        }
        nextTrack();
      },
      onPlayStateChange: (playing) => {
        setIsPlaying(playing);
      },
      onFirstAudioData: ({ loadedDataAtMs, networkTtfbMs }) => {
        const timing = playbackTimingRef.current;
        if (timing && timing.attemptId === playbackAttemptRef.current && !timing.firstByteLogged) {
          timing.firstByteLogged = true;
          timing.firstByteMs = loadedDataAtMs;
          console.log('[PlaybackTiming] Time to first byte:', {
            trackId: timing.trackId,
            videoId: timing.videoId,
            title: timing.title,
            networkTtfbMs,
            resolvedToFirstAudioDataMs:
              timing.resolvedMs !== null ? Math.round(loadedDataAtMs - timing.resolvedMs) : null,
            tapToFirstAudioDataMs: Math.round(loadedDataAtMs - timing.tapMs),
            cacheUsed: timing.cacheStatus !== 'none',
            cacheOrigin: timing.cacheStatus,
          });
        }
      },
      onPlaying: () => {
        const timing = playbackTimingRef.current;
        if (timing && timing.attemptId === playbackAttemptRef.current && !timing.firstPlayingLogged) {
          timing.firstPlayingLogged = true;
          const playingMs = performance.now();
          console.log('[PlaybackTiming] First "playing" event:', {
            trackId: timing.trackId,
            videoId: timing.videoId,
            title: timing.title,
            resolvedToPlayingMs:
              timing.resolvedMs !== null ? Math.round(playingMs - timing.resolvedMs) : null,
            firstAudioDataToPlayingMs:
              timing.firstByteMs !== null ? Math.round(playingMs - timing.firstByteMs) : null,
            tapToPlayingMs: Math.round(playingMs - timing.tapMs),
            cacheUsed: timing.cacheStatus !== 'none',
            cacheOrigin: timing.cacheStatus,
          });
        }
        if (resolvedSourceRef.current?.provider === 'youtube') {
          confirmYoutubePlaybackStarted(playbackAttemptRef.current);
        }
      },
      onBufferingChange: (buffering) => {
        setIsBuffering(buffering);
      },
      onError: (msg) => {
        triggerRuntimeFallback(msg);
      },
    });

    spotifyPlayer.setCallbacks({
      onTimeUpdate: (cur, dur) => {
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
      },
      onPlayStateChange: (playing) => {
        setIsPlaying(playing);
      },
      onEnded: () => {
        if (sleepTimerEndOfTrackRef.current) {
          pauseAllEnginesForSleep();
          setSleepTimerEndOfTrackState(false);
          sleepTimerEndOfTrackRef.current = false;
          pushToast('Sleep timer finished — playback paused.', 'info');
          return;
        }
        nextTrack();
      },
      onError: (msg) => {
        triggerRuntimeFallback(msg);
      },
    });
  }, [nextTrack, triggerRuntimeFallback, pauseAllEnginesForSleep, pushToast, confirmYoutubePlaybackStarted]);

  // Log active track id, title, and resolved thumbnail on every track change via getBestArtworkUrl
  useEffect(() => {
    if (!currentTrack) return;
    const thumbnail = getBestArtworkUrl(currentTrack);
    console.log('[TrackChange]', {
      id: currentTrack.id,
      title: currentTrack.title,
      thumbnail,
      videoId: extractValidTrackYoutubeVideoId(currentTrack) || currentTrack.videoId || null,
    });
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artwork, currentTrack?.videoId]);

  // Media Session API (lock-screen & OS hardware controls) using unified getBestArtworkUrl
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) return;
    try {
      const resolvedArtwork = getBestArtworkUrl(currentTrack);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'WaveChord',
        artwork: resolvedArtwork
          ? [{ src: resolvedArtwork, sizes: '512x512', type: 'image/jpeg' }]
          : [{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prevTrack());
      navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') seekTo(details.seekTime);
      });
    } catch {
      // Ignore unsupported Media Session action handlers
    }
  }, [currentTrack, isPlaying, togglePlayPause, prevTrack, nextTrack, seekTo]);

  // Global keyboard shortcuts (Space, Left/Right seek, Up/Down volume, N/P track, M mute, L lyrics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.code === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        nextTrack();
      } else if (e.code === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        prevTrack();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(Math.min(duration, currentTime + 10));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 10));
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        if (currentTrackRef.current) setNowPlayingOpen((o) => !o);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause, nextTrack, prevTrack, seekTo, toggleMute, currentTime, duration]);

  const fetchLyricsForTrack = useCallback(
    async (
      track: Track,
      overrideSource?: 'auto' | LyricsProviderId,
      prefsOverride?: UserPreferences,
      signal?: AbortSignal
    ): Promise<LyricsPayload> => {
      const effectivePrefs = prefsOverride || prefsRef.current;
      const uid = getAccountOwnerKey();
      const savedSource = overrideSource ?? (await getTrackLyricsSource(track.id, uid));
      const params = new URLSearchParams({
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        duration: String(track.duration || 0),
        source: savedSource,
        auto: String(effectivePrefs.lyricsAutoSelect !== false),
      });
      if (track.provider === 'youtube' && track.playbackRef) {
        params.set('videoId', track.playbackRef);
      }
      if (effectivePrefs.lyricsSourceOrder && effectivePrefs.lyricsSourceOrder.length > 0) {
        params.set('order', effectivePrefs.lyricsSourceOrder.join(','));
      }
      if (effectivePrefs.disabledLyricsProviders && effectivePrefs.disabledLyricsProviders.length > 0) {
        params.set('disabled', effectivePrefs.disabledLyricsProviders.join(','));
      }
      if (effectivePrefs.prioritizeSyllableLyrics !== undefined) {
        params.set('prioritizeSyllable', String(effectivePrefs.prioritizeSyllableLyrics));
      }
      const res = await fetch(`/api/lyrics?${params.toString()}`, { signal });
      if (!res.ok) throw new Error('Lyrics lookup failed');
      return (await res.json()) as LyricsPayload;
    },
    [getAccountOwnerKey]
  );

  // Fetch synced lyrics whenever currentTrack, active account, or global lyrics preferences change
  useEffect(() => {
    const reqUid = normalizeVerifiedUid(user?.uid);
    if (!currentTrack || !reqUid) {
      setLyrics(null);
      setTrackLyricsSource('auto');
      return;
    }
    console.log('[DEBUG LOG] Step 6 - Lyrics Request Identity:', {
      currentTrackId: currentTrack.id,
      videoId: currentTrack.videoId,
      title: currentTrack.title,
      artist: currentTrack.artist,
    });
    let cancelled = false;
    const reqGen = accountSessionGenRef.current;
    const controller = new AbortController();
    setLyricsLoading(true);

    (async () => {
      try {
        const savedSource = await getTrackLyricsSource(currentTrack.id, reqUid);
        if (cancelled || !isActiveAccountSession(reqUid, reqGen)) return;
        setTrackLyricsSource(savedSource);

        // 1. Check user-imported .lrc or offline-cached lyrics in UID-scoped IndexedDB first
        const custom = await getCustomLyrics(currentTrack.id, reqUid);
        if (cancelled || !isActiveAccountSession(reqUid, reqGen)) return;
        if (custom && savedSource === 'auto') {
          if (custom.lyricsPayload && (custom.lyricsPayload.status === 'synced' || custom.lyricsPayload.status === 'plain')) {
            setLyrics(custom.lyricsPayload);
            setLyricsLoading(false);
            return;
          }
          if (custom.lrcText) {
            const parsed = parseClientLrc(custom.lrcText);
            if (parsed.lines.length > 0) {
              setLyrics({
                status: 'synced',
                source: custom.isOfflineCached ? (custom.lyricsPayload?.source || 'lrclib') : 'local-lrc',
                sourceLabel: custom.isOfflineCached
                  ? `${custom.lyricsPayload?.sourceLabel || 'Cached Lyrics'} (Offline)`
                  : 'Imported .LRC',
                selectedMode: 'auto',
                syncType: parsed.hasWordTimestamps ? 'word' : 'line',
                lines: parsed.lines,
                hasWordTimestamps: parsed.hasWordTimestamps,
              });
              setLyricsLoading(false);
              return;
            }
            if (custom.lrcText.trim().length > 0) {
              setLyrics({
                status: 'plain',
                source: custom.isOfflineCached ? (custom.lyricsPayload?.source || 'lrclib') : 'local-lrc',
                sourceLabel: custom.isOfflineCached
                  ? `${custom.lyricsPayload?.sourceLabel || 'Cached Lyrics'} (Offline)`
                  : 'Imported Lyrics',
                selectedMode: 'auto',
                syncType: 'plain',
                lines: [],
                plainLyrics: custom.lrcText.trim(),
              });
              setLyricsLoading(false);
              return;
            }
          }
        }

        // Also check if lyricsPayload is attached directly to the stored offline audio record
        const storedAudio = await getAudioFile(currentTrack.id, reqUid);
        if (cancelled || !isActiveAccountSession(reqUid, reqGen)) return;
        if (
          storedAudio?.lyricsPayload &&
          savedSource === 'auto' &&
          (storedAudio.lyricsPayload.status === 'synced' || storedAudio.lyricsPayload.status === 'plain')
        ) {
          setLyrics(storedAudio.lyricsPayload);
          setLyricsLoading(false);
          return;
        }

        // 2. Query backend multi-provider lyrics engine
        const data = await fetchLyricsForTrack(currentTrack, savedSource, preferences, controller.signal);
        if (!cancelled && isActiveAccountSession(reqUid, reqGen)) {
          setLyrics(data);
        }
      } catch (err) {
        if (cancelled || isAbortError(err) || !isActiveAccountSession(reqUid, reqGen)) return;
        setLyrics({
          status: 'unavailable',
          source: 'none',
          lines: [],
          message:
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'You are offline and no cached lyrics were stored for this track.'
              : 'Lyrics providers are temporarily unreachable. You can attach a local .lrc file.',
        });
      } finally {
        if (!cancelled && isActiveAccountSession(reqUid, reqGen)) {
          setLyricsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    user?.uid,
    currentTrack?.id,
    preferences.lyricsAutoSelect,
    preferences.lyricsSourceOrder,
    preferences.disabledLyricsProviders,
    fetchLyricsForTrack,
    isActiveAccountSession,
  ]);

  const selectTrackLyricsSource = useCallback(
    async (source: 'auto' | LyricsProviderId) => {
      const track = currentTrackRef.current;
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!track || !uid) return;
      await saveTrackLyricsSource(track.id, source, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      setTrackLyricsSource(source);

      // Instant optimistic switch if providers array is already available for manual provider
      if (source !== 'auto' && lyrics?.providers) {
        const picked = lyrics.providers.find((p) => p.providerId === source && p.status === 'found');
        if (picked) {
          const isSynced =
            picked.syncType === 'syllable' || picked.syncType === 'word' || picked.syncType === 'line';
          setLyrics((prev) =>
            prev
              ? {
                  ...prev,
                  status: isSynced ? 'synced' : 'plain',
                  source: picked.providerId,
                  sourceLabel: picked.providerName,
                  selectedMode: source,
                  syncType: picked.syncType,
                  attribution: picked.attribution,
                  lines: picked.lines,
                  plainLyrics: picked.plainLyrics,
                  hasWordTimestamps: picked.syncType === 'syllable' || picked.syncType === 'word',
                  message: isSynced
                    ? undefined
                    : `Plain lyrics from ${picked.providerName} (timestamps unavailable).`,
                }
              : prev
          );
          pushToast(`Using ${picked.providerName} for this song.`, 'success');
          return;
        }
      }

      setLyricsLoading(true);
      try {
        const data = await fetchLyricsForTrack(
          track,
          source,
          prefsRef.current,
          accountAbortControllerRef.current?.signal
        );
        if (!isActiveAccountSession(uid, gen)) return;
        setLyrics(data);
        const label = source === 'auto' ? 'Automatic' : LYRICS_PROVIDER_CATALOG[source]?.name || source;
        pushToast(`Lyrics source set to ${label} for this song.`, 'success');
      } catch (err) {
        if (!isAbortError(err) && isActiveAccountSession(uid, gen)) {
          pushToast('Unable to switch lyrics source right now.', 'error');
        }
      } finally {
        if (isActiveAccountSession(uid, gen)) {
          setLyricsLoading(false);
        }
      }
    },
    [fetchLyricsForTrack, getAccountOwnerKey, isActiveAccountSession, lyrics?.providers, pushToast]
  );

  const refreshTrackLyrics = useCallback(async () => {
    const track = currentTrackRef.current;
    const uid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    if (!track || !uid) return;
    setLyricsLoading(true);
    try {
      const savedSource = await getTrackLyricsSource(track.id, uid);
      const data = await fetchLyricsForTrack(
        track,
        savedSource,
        prefsRef.current,
        accountAbortControllerRef.current?.signal
      );
      if (isActiveAccountSession(uid, gen)) {
        setLyrics(data);
      }
    } catch (err) {
      if (!isAbortError(err) && isActiveAccountSession(uid, gen)) {
        pushToast('Unable to refresh lyrics providers right now.', 'error');
      }
    } finally {
      if (isActiveAccountSession(uid, gen)) {
        setLyricsLoading(false);
      }
    }
  }, [fetchLyricsForTrack, getAccountOwnerKey, isActiveAccountSession, pushToast]);

  const importTrackLrc = useCallback(
    async (trackId: string, lrcFile: File) => {
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!uid) return;
      const text = await lrcFile.text();
      const parsed = parseClientLrc(text);
      if (parsed.lines.length === 0) {
        pushToast('No valid [mm:ss.xx] timestamps found in that .lrc file.', 'error');
        return;
      }
      await saveCustomLyrics(trackId, text, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      if (currentTrackRef.current?.id === trackId) {
        setLyrics({
          status: 'synced',
          source: 'local-lrc',
          lines: parsed.lines,
          hasWordTimestamps: parsed.hasWordTimestamps,
        });
      }
      pushToast('Synchronized .lrc lyrics attached.', 'success');
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  // Queue operations
  const addToQueue = useCallback(
    (track: Track, playNext = false) => {
      setQueue((prev) => {
        const filtered = prev.filter((t) => t.id !== track.id);
        if (playNext && indexRef.current >= 0) {
          const copy = [...filtered];
          copy.splice(indexRef.current + 1, 0, track);
          return copy;
        }
        return [...filtered, track];
      });
      pushToast(playNext ? `Playing "${track.title}" next.` : `Added "${track.title}" to queue.`);
    },
    [pushToast]
  );

  const addTracksToQueue = useCallback(
    (tracksToAdd: Track[], playNext = false, label?: string) => {
      if (!tracksToAdd || tracksToAdd.length === 0) return;
      const incomingIds = new Set(tracksToAdd.map((t) => t.id));
      setQueue((prev) => {
        const currentTrackId =
          indexRef.current >= 0 && indexRef.current < prev.length
            ? prev[indexRef.current]?.id
            : null;
        // Keep currently playing track in place if it overlaps with incoming tracks
        const dedupIncoming = tracksToAdd.filter((t) => t.id !== currentTrackId);
        const filtered = prev.filter((t) => t.id === currentTrackId || !incomingIds.has(t.id));
        if (playNext && indexRef.current >= 0) {
          const curPos = currentTrackId
            ? filtered.findIndex((t) => t.id === currentTrackId)
            : Math.min(indexRef.current, filtered.length - 1);
          const copy = [...filtered];
          copy.splice(Math.max(0, curPos) + 1, 0, ...dedupIncoming);
          return copy;
        }
        return [...filtered, ...dedupIncoming];
      });
      const countLabel = label
        ? `"${label}"`
        : `${tracksToAdd.length} ${tracksToAdd.length === 1 ? 'track' : 'tracks'}`;
      pushToast(playNext ? `Playing ${countLabel} next.` : `Added ${countLabel} to queue.`, 'success');
    },
    [pushToast]
  );

  const removeFromQueue = useCallback((idx: number) => {
    setQueue((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (idx < indexRef.current) {
        setCurrentIndex((ci) => Math.max(0, ci - 1));
      } else if (idx === indexRef.current && next.length === 0) {
        setCurrentIndex(-1);
        stopAudioEngineAndNative();
        setIsPlaying(false);
      }
      return next;
    });
  }, [stopAudioEngineAndNative]);

  const removeQueueIndices = useCallback((indices: number[]) => {
    const removeSet = new Set(indices);
    if (removeSet.size === 0) return;
    setQueue((prev) => {
      const curIdx = indexRef.current;
      const next = prev.filter((_, i) => !removeSet.has(i));
      if (next.length === 0) {
        setCurrentIndex(-1);
        stopAudioEngineAndNative();
        setIsPlaying(false);
        return next;
      }
      let removedBeforeCur = 0;
      for (const idx of removeSet) {
        if (idx < curIdx) removedBeforeCur++;
      }
      const adjustedCur = Math.min(next.length - 1, Math.max(0, curIdx - removedBeforeCur));
      setCurrentIndex(adjustedCur);
      return next;
    });
  }, [stopAudioEngineAndNative]);

  const reorderQueue = useCallback((fromIdx: number, toIdx: number) => {
    setQueue((prev) => {
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      if (fromIdx === indexRef.current) {
        setCurrentIndex(toIdx);
      } else if (fromIdx < indexRef.current && toIdx >= indexRef.current) {
        setCurrentIndex((ci) => ci - 1);
      } else if (fromIdx > indexRef.current && toIdx <= indexRef.current) {
        setCurrentIndex((ci) => ci + 1);
      }
      return copy;
    });
  }, []);

  const clearQueue = useCallback(() => {
    stopAudioEngineAndNative();
    spotifyPlayer.pause().catch(() => {});
    ytControllerRef.current?.pause();
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [stopAudioEngineAndNative]);

  // Combine device-local likes/albums/artists with read-only synced YouTube Music library
  // scoped strictly to (verifiedUid, activeProfileId) and sanitized to music-only history/recs
  // so general YouTube watch history (even from legacy v3 caches) never pollutes WaveChord.
  const activeYtmLibraryForProfile = useMemo<YouTubeMusicLibrarySync | null>(() => {
    const verifiedUid = normalizeVerifiedUid(user?.uid);
    if (!verifiedUid || ytMusicStatus?.connected === false || !ytMusicLibrary) {
      return null;
    }
    const statusProfileId = ytMusicStatus?.activeProfile?.id || '';
    const libProfileId = ytMusicLibrary.activeProfile?.id || '';
    if (statusProfileId && libProfileId && statusProfileId !== libProfileId) {
      return null;
    }
    const knownMusicIds = buildKnownMusicTrackIds({
      likedTracks,
      playlists,
      ytLikedTracks: ytMusicLibrary.likedTracks,
    });
    return sanitizeYtMusicLibrarySync(ytMusicLibrary, knownMusicIds);
  }, [
    user?.uid,
    ytMusicStatus?.connected,
    ytMusicStatus?.activeProfile?.id,
    ytMusicLibrary,
    likedTracks,
    playlists,
  ]);

  const combinedLikedTracks = useMemo<Track[]>(() => {
    if (!preferences.showYtmLikedSongs) {
      return likedTracks;
    }
    const remote = activeYtmLibraryForProfile?.likedTracks || [];
    if (remote.length === 0) return likedTracks;
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of likedTracks) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
    for (const t of remote) {
      if (t?.id && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
    return out;
  }, [likedTracks, activeYtmLibraryForProfile, preferences.showYtmLikedSongs]);

  const combinedSavedAlbums = useMemo<AlbumSummary[]>(() => {
    const remote = activeYtmLibraryForProfile?.savedAlbums || [];
    if (remote.length === 0) return savedAlbums;
    const seen = new Set<string>();
    const out: AlbumSummary[] = [];
    for (const a of savedAlbums) {
      if (a?.id && !seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
    }
    for (const a of remote) {
      if (a?.id && !seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
    }
    return out;
  }, [savedAlbums, activeYtmLibraryForProfile]);

  const combinedFavoriteArtists = useMemo<ArtistSummary[]>(() => {
    const remote = activeYtmLibraryForProfile?.followedArtists || [];
    if (remote.length === 0) return favoriteArtists;
    const seen = new Set<string>();
    const out: ArtistSummary[] = [];
    for (const a of favoriteArtists) {
      if (a?.id && !seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
    }
    for (const a of remote) {
      if (a?.id && !seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
    }
    return out;
  }, [favoriteArtists, activeYtmLibraryForProfile]);

  const combinedHistory = useMemo<HistoryEntry[]>(() => {
    if (!preferences.showYtmHistoryInRecent) {
      return history;
    }
    const remoteTracks = activeYtmLibraryForProfile?.historyTracks || [];
    const profileScope =
      ytMusicStatus?.activeProfile?.id || activeYtmLibraryForProfile?.activeProfile?.id || 'default';
    return mergeListeningHistory(history, remoteTracks, profileScope);
  }, [history, activeYtmLibraryForProfile, ytMusicStatus?.activeProfile?.id, preferences.showYtmHistoryInRecent]);

  // Library operations (strictly isolated per verified Firebase UID on this device)
  const isTrackLiked = useCallback(
    (trackId: string) => combinedLikedTracks.some((t) => t.id === trackId),
    [combinedLikedTracks]
  );

  const toggleLikeTrack = useCallback(
    async (track: Track) => {
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!uid) return;
      const inLocal = likedTracks.some((t) => t.id === track.id);
      const inCombined = combinedLikedTracks.some((t) => t.id === track.id);
      if (inCombined && !inLocal) {
        pushToast('This song is liked in your connected YouTube Music account.', 'info');
        return;
      }
      const nextLiked = !inLocal;
      await setLikedTrackLocal(track, nextLiked, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      setLikedTracks((prev) =>
        nextLiked ? [track, ...prev.filter((t) => t.id !== track.id)] : prev.filter((t) => t.id !== track.id)
      );
      pushToast(nextLiked ? `Saved "${track.title}" to Liked Songs.` : `Removed "${track.title}" from Liked Songs.`);
    },
    [combinedLikedTracks, getAccountOwnerKey, isActiveAccountSession, likedTracks, pushToast]
  );

  const isAlbumSaved = useCallback(
    (albumId: string) => combinedSavedAlbums.some((a) => a.id === albumId),
    [combinedSavedAlbums]
  );

  const toggleSaveAlbum = useCallback(
    async (album: AlbumSummary) => {
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!uid) return;
      const inLocal = savedAlbums.some((a) => a.id === album.id);
      const inCombined = combinedSavedAlbums.some((a) => a.id === album.id);
      if (inCombined && !inLocal) {
        pushToast('This album is saved in your connected YouTube Music account.', 'info');
        return;
      }
      const nextSaved = !inLocal;
      await setSavedAlbumLocal(album, nextSaved, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      setSavedAlbums((prev) =>
        nextSaved ? [album, ...prev.filter((a) => a.id !== album.id)] : prev.filter((a) => a.id !== album.id)
      );
      pushToast(nextSaved ? `Saved album "${album.title}".` : `Removed album "${album.title}".`);
    },
    [combinedSavedAlbums, getAccountOwnerKey, isActiveAccountSession, savedAlbums, pushToast]
  );

  const isArtistFavorited = useCallback(
    (artistId: string) => combinedFavoriteArtists.some((a) => a.id === artistId),
    [combinedFavoriteArtists]
  );

  const toggleFavoriteArtist = useCallback(
    async (artist: ArtistSummary) => {
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!uid) return;
      const inLocal = favoriteArtists.some((a) => a.id === artist.id);
      const inCombined = combinedFavoriteArtists.some((a) => a.id === artist.id);
      if (inCombined && !inLocal) {
        pushToast('This artist is followed in your connected YouTube Music account.', 'info');
        return;
      }
      const nextSaved = !inLocal;
      await setFavoriteArtistLocal(artist, nextSaved, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      setFavoriteArtists((prev) =>
        nextSaved ? [artist, ...prev.filter((a) => a.id !== artist.id)] : prev.filter((a) => a.id !== artist.id)
      );
      pushToast(nextSaved ? `Following ${artist.name}.` : `Unfollowed ${artist.name}.`);
    },
    [combinedFavoriteArtists, favoriteArtists, getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const createPlaylist = useCallback(
    async (name: string, description = '', initialTracks: Track[] = []): Promise<Playlist> => {
      const now = Date.now();
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      // Preserve extracted videoId on newly created playlist tracks
      const normalizedTracks = initialTracks.slice(0, 100).map(ensureTrackPreservesVideoId);
      const playlist: Playlist = {
        id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim().slice(0, 120) || 'Untitled Playlist',
        description: description.trim().slice(0, 500),
        artwork: normalizedTracks[0]?.artwork,
        tracks: normalizedTracks,
        trackCount: normalizedTracks.length,
        createdAt: now,
        updatedAt: now,
        source: 'local',
        ownerUid: ownerUid || undefined,
      };
      if (ownerUid) {
        await savePlaylist(playlist, ownerUid);
        if (isActiveAccountSession(ownerUid, gen)) {
          setPlaylists((prev) => [playlist, ...prev]);
        }
      }
      pushToast(`Created playlist "${playlist.name}".`, 'success');
      return playlist;
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const saveImportedPlaylist = useCallback(
    async (playlist: Playlist, explicitOwnerUid?: string): Promise<Playlist | null> => {
      const ownerUid = normalizeVerifiedUid(explicitOwnerUid ?? getAccountOwnerKey());
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return null;
      const normalizedTracks = playlist.tracks.slice(0, 500).map(ensureTrackPreservesVideoId);
      const persisted: Playlist = {
        ...playlist,
        tracks: normalizedTracks,
        trackCount: normalizedTracks.length,
        source: 'imported',
        ownerUid,
        updatedAt: Date.now(),
      };
      await savePlaylist(persisted, ownerUid);
      if (isActiveAccountSession(ownerUid, gen)) {
        const exists = playlistsRef.current.some((p) => p.id === persisted.id);
        const nextList = exists
          ? playlistsRef.current.map((p) => (p.id === persisted.id ? persisted : p))
          : [persisted, ...playlistsRef.current];
        playlistsRef.current = nextList;
        setPlaylists(nextList);
      }
      return persisted;
    },
    [getAccountOwnerKey, isActiveAccountSession]
  );

  useEffect(() => {
    registerImportRuntimeHooks({
      getAuthHeaders: () => buildIntegrationHeaders(true),
      onSaveImportedPlaylist: async (pl, ownerUid) => {
        await saveImportedPlaylist(pl, ownerUid);
      },
      onToast: pushToast,
    });
    return () => {
      registerImportRuntimeHooks(null);
    };
  }, [buildIntegrationHeaders, saveImportedPlaylist, pushToast]);

  useEffect(() => {
    handleImportAccountSwitch(user?.uid ?? null);
  }, [user?.uid]);

  const renamePlaylist = useCallback(
    async (id: string, name: string, description: string) => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return;
      const existing = playlists.find((p) => p.id === id);
      if (!existing) {
        if (id.startsWith('ytm_lib_pl_')) {
          pushToast('Imported YouTube Music playlists are read-only.', 'info');
        }
        return;
      }
      const updated: Playlist = {
        ...existing,
        name: name.trim().slice(0, 120) || existing.name,
        description: description.trim().slice(0, 500),
        updatedAt: Date.now(),
        ownerUid,
      };
      await savePlaylist(updated, ownerUid);
      if (!isActiveAccountSession(ownerUid, gen)) return;
      setPlaylists((prev) => prev.map((p) => (p.id === id ? updated : p)));
      pushToast('Playlist updated.', 'success');
    },
    [getAccountOwnerKey, isActiveAccountSession, playlists, pushToast]
  );

  const deletePlaylist = useCallback(
    async (id: string) => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return;
      if (id.startsWith('ytm_lib_pl_') && !playlists.some((p) => p.id === id)) {
        pushToast('Imported YouTube Music playlists are read-only.', 'info');
        return;
      }
      await deletePlaylistLocal(id, ownerUid);
      if (!isActiveAccountSession(ownerUid, gen)) return;
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      if (selectedPlaylistId === id) setSelectedPlaylistId(null);
      pushToast('Playlist deleted.');
    },
    [getAccountOwnerKey, isActiveAccountSession, playlists, selectedPlaylistId, pushToast]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return;
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) {
        if (playlistId.startsWith('ytm_lib_pl_')) {
          pushToast('YouTube Music playlists are read-only in WaveChord.', 'info');
        }
        return;
      }
      const editability = getPlaylistEditability(target);
      if (!editability.editable) {
        pushToast(editability.reason || 'This playlist is read-only.', 'info');
        return;
      }
      if (target.tracks.some((t) => t.id === track.id)) {
        pushToast(`"${track.title}" is already in ${target.name}.`);
        return;
      }
      // Keep extracted videoId on added playlist track so best artwork can be rebuilt on play
      const normalizedTrack = ensureTrackPreservesVideoId(track);
      const nextTracks = [...target.tracks, normalizedTrack].slice(0, 100);
      const updated: Playlist = {
        ...target,
        tracks: nextTracks,
        trackCount: nextTracks.length,
        artwork: target.artwork || normalizedTrack.artwork,
        updatedAt: Date.now(),
        ownerUid,
      };
      await savePlaylist(updated, ownerUid);
      if (!isActiveAccountSession(ownerUid, gen)) return;
      playlistsRef.current = playlistsRef.current.map((p) => (p.id === playlistId ? updated : p));
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      pushToast(`Added "${track.title}" to ${target.name}.`, 'success');
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (
      playlistId: string,
      trackId: string
    ): Promise<{ ok: boolean; error?: string; removedTrackTitle?: string }> => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;

      if (playlistId.startsWith('ytm_lib_pl_')) {
        const msg = 'YouTube Music playlists are read-only in WaveChord.';
        pushToast(msg, 'info');
        return { ok: false, error: msg };
      }

      if (!ownerUid) {
        const msg = 'Sign in to edit playlists.';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) {
        const msg = 'This playlist cannot be edited.';
        pushToast(msg, 'info');
        return { ok: false, error: msg };
      }

      const editability = getPlaylistEditability(target);
      if (!editability.editable) {
        const msg = editability.reason || 'This playlist is read-only.';
        pushToast(msg, 'info');
        return { ok: false, error: msg };
      }

      const { changed, removedTrack, updatedPlaylist } = removeTrackByIdFromPlaylist(
        target,
        trackId
      );
      if (!changed || !removedTrack) {
        return { ok: false, error: 'Song was not found in this playlist.' };
      }

      const persistedTarget: Playlist = {
        ...updatedPlaylist,
        ownerUid,
      };

      // Update immediately so track list and track count reflect removal without lag
      const previousSnapshot = target;
      playlistsRef.current = playlistsRef.current.map((p) =>
        p.id === playlistId ? persistedTarget : p
      );
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? persistedTarget : p)));

      try {
        await savePlaylist(persistedTarget, ownerUid);
        if (isActiveAccountSession(ownerUid, gen)) {
          pushToast(`Removed "${removedTrack.title}" from "${target.name}".`, 'info');
        }
        return { ok: true, removedTrackTitle: removedTrack.title };
      } catch (err) {
        // Restore song if persistence failed so UI never lies about a failed removal
        if (isActiveAccountSession(ownerUid, gen)) {
          playlistsRef.current = playlistsRef.current.map((p) =>
            p.id === playlistId ? previousSnapshot : p
          );
          setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? previousSnapshot : p)));
          pushToast(
            `Could not remove "${removedTrack.title}" from "${target.name}". Restored to playlist.`,
            'error'
          );
        }
        return {
          ok: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : 'Failed to persist playlist changes.',
        };
      }
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const reorderPlaylistTracks = useCallback(
    async (playlistId: string, fromIdx: number, toIdx: number) => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return;
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target || !getPlaylistEditability(target).editable) return;
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= target.tracks.length || toIdx >= target.tracks.length) return;
      const tracks = [...target.tracks];
      const [moved] = tracks.splice(fromIdx, 1);
      tracks.splice(toIdx, 0, moved);
      const updated: Playlist = {
        ...target,
        tracks,
        trackCount: tracks.length,
        updatedAt: Date.now(),
        ownerUid,
      };
      await savePlaylist(updated, ownerUid);
      if (!isActiveAccountSession(ownerUid, gen)) return;
      playlistsRef.current = playlistsRef.current.map((p) => (p.id === playlistId ? updated : p));
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
    },
    [getAccountOwnerKey, isActiveAccountSession]
  );

  const replacePlaylistTracks = useCallback(
    async (playlistId: string, orderedTracks: Track[]) => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) return;
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target || !getPlaylistEditability(target).editable) {
        if (playlistId.startsWith('ytm_lib_pl_') || target?.readOnly) {
          pushToast('Imported playlists are read-only.', 'info');
        }
        return;
      }
      // Keep extracted videoId on reordered playlist tracks
      const normalized = orderedTracks.map(ensureTrackPreservesVideoId);
      const updated: Playlist = {
        ...target,
        tracks: normalized,
        trackCount: normalized.length,
        updatedAt: Date.now(),
        ownerUid,
      };
      await savePlaylist(updated, ownerUid);
      if (!isActiveAccountSession(ownerUid, gen)) return;
      playlistsRef.current = playlistsRef.current.map((p) => (p.id === playlistId ? updated : p));
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      pushToast('Playlist order saved.', 'success');
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const clearHistory = useCallback(async () => {
    const uid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    if (!uid) return;
    await clearHistoryLocal(uid);
    if (!isActiveAccountSession(uid, gen)) return;
    setHistory([]);
    pushToast('Listening history cleared.');
  }, [getAccountOwnerKey, isActiveAccountSession, pushToast]);

  const resetListeningStats = useCallback(async () => {
    const uid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    if (!uid) return;
    await resetListeningStatsLocal(uid);
    if (!isActiveAccountSession(uid, gen)) return;
    activeSessionSecRef.current = 0;
    pendingStatsSecRef.current = 0;
    setListeningStats(EMPTY_LISTENING_STATS);
    pushToast('Listening statistics reset.');
  }, [getAccountOwnerKey, isActiveAccountSession, pushToast]);

  const addRecentSearch = useCallback(
    (q: string) => {
      const uid = getAccountOwnerKey();
      const clean = q.trim();
      if (!clean || !uid) return;
      setRecentSearches((prev) => {
        const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 10);
        saveRecentSearches(next, uid).catch(() => {});
        return next;
      });
    },
    [getAccountOwnerKey]
  );

  const removeRecentSearch = useCallback(
    (q: string) => {
      const uid = getAccountOwnerKey();
      if (!uid) return;
      setRecentSearches((prev) => {
        const next = prev.filter((item) => item.toLowerCase() !== q.toLowerCase());
        saveRecentSearches(next, uid).catch(() => {});
        return next;
      });
    },
    [getAccountOwnerKey]
  );

  const clearRecentSearches = useCallback(() => {
    const uid = getAccountOwnerKey();
    if (!uid) return;
    setRecentSearches([]);
    saveRecentSearches([], uid).catch(() => {});
  }, [getAccountOwnerKey]);

  // Local audio file import (MP3, FLAC, WAV, OGG, M4A, AAC) -> UID-namespaced IndexedDB
  const importLocalAudioFiles = useCallback(
    async (files: FileList | File[]) => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      if (!reqUid) return;
      const arr = Array.from(files);
      let imported = 0;

      for (const file of arr) {
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        if (!file.type.startsWith('audio/') && !/\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/i.test(file.name)) {
          continue;
        }
        const [durationSec, parsedTags, headerInfo] = await Promise.all([
          readAudioDuration(file),
          parseLocalAudioMetadata(file),
          inspectLocalAudioBlob(file, file.name, 0),
        ]);
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        const meta = parseFilenameMetadata(file.name);
        const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderInfo = extractLocalFolderInfo(relPath);
        const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
        const track: Track = {
          id,
          provider: 'local',
          title: parsedTags.title || meta.title,
          artist: parsedTags.artist || meta.artist,
          album: parsedTags.album || 'Local Files',
          artwork: parsedTags.artworkDataUrl || '',
          duration: durationSec,
          playbackRef: id,
          folderPath: folderInfo.folderPath,
          folderName: folderInfo.folderName,
          audioInfo: {
            ...headerInfo,
            bitrateKbps:
              durationSec > 1 && file.size > 0
                ? Math.round((file.size * 8) / (durationSec * 1000))
                : headerInfo.bitrateKbps,
          },
          isDownloadable: false,
          isOfflineCached: true,
          capabilities: {
            audioOnly: true,
            requiresVisibleVideo: false,
            supportsEqualizer: true,
            supportsVisualizer: true,
            supportsCrossfade: true,
            supportsPlaybackSpeed: true,
            supportsOfflineDownload: false,
            isPreviewOnly: false,
            qualityLabel: `${ext} · ${headerInfo.isLossless ? 'Lossless Local' : 'Local Audio'}`,
          },
        };
        await saveAudioFile(
          {
            id,
            track,
            blob: file,
            artworkDataUrl: parsedTags.artworkDataUrl,
            actualCodec: headerInfo.codec,
            isLossless: headerInfo.isLossless,
            sizeBytes: file.size,
            addedAt: Date.now(),
            kind: 'local',
          },
          reqUid
        );
        imported++;
      }

      if (!isActiveAccountSession(reqUid, reqGen)) return;
      if (imported > 0) {
        await refreshStorageState(reqUid, reqGen);
        pushToast(`Imported ${imported} local audio ${imported === 1 ? 'file' : 'files'}.`, 'success');
      } else {
        pushToast('No supported audio files selected (.mp3, .flac, .wav, .ogg, .m4a).', 'error');
      }
    },
    [getAccountOwnerKey, isActiveAccountSession, refreshStorageState, pushToast]
  );

  const mapNativeLocalRecordToTrack = useCallback((rec: NativeLocalTrackRecord): Track => {
    const codecRaw = (rec.codec || '').toUpperCase();
    const validCodec: AudioCodec =
      codecRaw === 'FLAC' ||
      codecRaw === 'ALAC' ||
      codecRaw === 'WAV' ||
      codecRaw === 'AAC' ||
      codecRaw === 'MP3' ||
      codecRaw === 'OPUS' ||
      codecRaw === 'OGG'
        ? codecRaw
        : 'UNKNOWN';
    const isLossless = validCodec === 'FLAC' || validCodec === 'ALAC' || validCodec === 'WAV';
    return {
      id: rec.id,
      provider: 'local',
      title: rec.title || 'Audio Track',
      artist: rec.artist || 'Unknown Artist',
      album: rec.album || 'Device Music',
      artwork: rec.artwork || '',
      duration: Math.max(0, Math.round(rec.durationSec || 0)),
      playbackRef: rec.playbackRef,
      folderPath: rec.folderPath || 'Device Music',
      folderName: rec.folderName || 'Device Music',
      audioInfo: {
        codec: validCodec,
        bitrateKbps: rec.bitrateKbps || undefined,
        isLossless,
        sourceId: 'local',
        sourceName: 'Local Device Library',
      },
      isDownloadable: false,
      isOfflineCached: true,
      capabilities: {
        audioOnly: true,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: rec.qualityLabel || (isLossless ? 'Local Lossless' : 'Local Audio'),
      },
    };
  }, []);

  const mergeNativeLocalTracksForUid = useCallback(
    async (incoming: Track[], replaceMediaStoreEntries: boolean, reqUid: string, reqGen: number) => {
      let nextTracks: Track[] = [];
      setNativeLocalTracks((prev) => {
        const preserved = replaceMediaStoreEntries
          ? prev.filter((t) => !t.id.startsWith('local:'))
          : prev;
        const byKey = new Map<string, Track>();
        for (const item of preserved) {
          byKey.set(item.playbackRef || item.id, item);
        }
        for (const item of incoming) {
          byKey.set(item.playbackRef || item.id, item);
        }
        nextTracks = Array.from(byKey.values());
        return nextTracks;
      });
      if (isActiveAccountSession(reqUid, reqGen)) {
        await saveNativeLocalTracks(nextTracks, reqUid).catch(() => {});
      }
    },
    [isActiveAccountSession]
  );

  const scanNativeLocalAudio = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    if (!reqUid) return;
    if (!androidAudioBridge.isNativeAndroidMedia3Available()) {
      pushToast('Device storage scan is available in the Android app. Select files or a folder here.', 'info');
      return;
    }
    setNativeAudioScanning(true);
    try {
      let perm = await androidAudioBridge.checkNativeAudioPermission();
      if (!perm.granted) {
        perm = await androidAudioBridge.requestNativeAudioPermission();
      }
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      setNativeAudioPermissionGranted(perm.granted);
      if (!perm.granted) {
        pushToast('Audio library permission is needed to scan music stored on your device.', 'info');
        return;
      }
      const res = await androidAudioBridge.scanNativeDeviceAudio();
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      if (!res.permissionGranted) {
        setNativeAudioPermissionGranted(false);
        pushToast(res.reason || 'Audio library permission was denied.', 'info');
        return;
      }
      const mapped = res.tracks.map(mapNativeLocalRecordToTrack);
      await mergeNativeLocalTracksForUid(mapped, true, reqUid, reqGen);
      pushToast(
        mapped.length > 0
          ? `Found ${mapped.length} audio ${mapped.length === 1 ? 'track' : 'tracks'} on device.`
          : 'No music files found in Android MediaStore.',
        mapped.length > 0 ? 'success' : 'info'
      );
    } finally {
      if (isActiveAccountSession(reqUid, reqGen)) {
        setNativeAudioScanning(false);
      }
    }
  }, [getAccountOwnerKey, isActiveAccountSession, mapNativeLocalRecordToTrack, mergeNativeLocalTracksForUid, pushToast]);

  const pickNativeLocalAudioFolder = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    if (!reqUid) return;
    if (!androidAudioBridge.isNativeAndroidMedia3Available()) {
      return;
    }
    setNativeAudioScanning(true);
    try {
      const res = await androidAudioBridge.pickNativeAudioFolder();
      if (!isActiveAccountSession(reqUid, reqGen) || res.cancelled) return;
      const mapped = res.tracks.map(mapNativeLocalRecordToTrack);
      await mergeNativeLocalTracksForUid(mapped, false, reqUid, reqGen);
      pushToast(
        mapped.length > 0
          ? `Imported ${mapped.length} tracks from ${res.folderPath || 'folder'}.`
          : 'No supported audio files found in the selected folder.',
        mapped.length > 0 ? 'success' : 'info'
      );
    } finally {
      if (isActiveAccountSession(reqUid, reqGen)) {
        setNativeAudioScanning(false);
      }
    }
  }, [getAccountOwnerKey, isActiveAccountSession, mapNativeLocalRecordToTrack, mergeNativeLocalTracksForUid, pushToast]);

  const removeNativeLocalTrack = useCallback(
    async (trackId: string) => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      if (!reqUid) return;
      let nextTracks: Track[] = [];
      setNativeLocalTracks((prev) => {
        nextTracks = prev.filter((t) => t.id !== trackId);
        return nextTracks;
      });
      await saveNativeLocalTracks(nextTracks, reqUid).catch(() => {});
      if (isActiveAccountSession(reqUid, reqGen)) {
        pushToast('Removed track from Local Music.', 'info');
      }
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  // ============================================================================
  // Phase 5A — Advanced Device-Local Download Queue Manager (BitChord-Inspired)
  // ============================================================================

  const MAX_CONCURRENT_DOWNLOADS = 2;

  const persistQueueForUid = useCallback((items: DownloadTaskItem[], uid: string) => {
    if (!uid) return;
    saveDownloadQueueState(items, uid).catch(() => {});
  }, []);

  const updateDownloadQueueForActiveUid = useCallback(
    (updater: (prev: DownloadTaskItem[]) => DownloadTaskItem[], explicitUid?: string) => {
      const uid = explicitUid || getAccountOwnerKey();
      setDownloadQueue((prev) => {
        const next = updater(prev);
        downloadQueueRef.current = next;
        if (uid) {
          persistQueueForUid(next, uid);
        }
        return next;
      });
    },
    [getAccountOwnerKey, persistQueueForUid]
  );

  const cacheArtworkForOfflineDownload = useCallback(
    async (
      artworkUrl: string | undefined,
      signal: AbortSignal
    ): Promise<{ blob?: Blob; dataUrl?: string; sizeBytes: number }> => {
      if (!artworkUrl) return { sizeBytes: 0 };
      if (artworkUrl.startsWith('data:image/')) {
        return { dataUrl: artworkUrl, sizeBytes: artworkUrl.length };
      }
      if (!artworkUrl.startsWith('https://')) {
        return { sizeBytes: 0 };
      }
      try {
        const res = await fetch(`/api/offline/artwork?url=${encodeURIComponent(artworkUrl)}`, {
          signal,
        });
        if (!res.ok) return { sizeBytes: 0 };
        const blob = await res.blob();
        if (!blob || blob.size === 0 || !blob.type.startsWith('image/')) {
          return { sizeBytes: 0 };
        }
        const dataUrl = await new Promise<string | undefined>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            resolve(typeof reader.result === 'string' ? reader.result : undefined);
          };
          reader.onerror = () => resolve(undefined);
          reader.readAsDataURL(blob);
        });
        return {
          blob,
          dataUrl,
          sizeBytes: blob.size,
        };
      } catch {
        return { sizeBytes: 0 };
      }
    },
    []
  );

  const resolveTrackForOfflineDownload = useCallback(
    async (
      targetTrack: Track,
      signal?: AbortSignal
    ): Promise<{
      eligible: boolean;
      resolvedTrack?: Track;
      matchedSourceName?: string;
      reason?: string;
      candidateMeta?: {
        resolvedTrackTitle: string;
        resolvedTrackArtist: string;
        resolvedTrackAlbum?: string;
        resolvedTrackDuration?: number;
        resolvedSourceId?: string;
        resolvedProvider?: string;
      };
    }> => {
      const eligible = canDownloadTrack(targetTrack);
      if (!eligible || !targetTrack.downloadUrl) {
        return {
          eligible: false,
          reason: 'Offline download isn\'t available for this source.',
        };
      }
      return {
        eligible: true,
        resolvedTrack: targetTrack,
        candidateMeta: {
          resolvedTrackTitle: targetTrack.title,
          resolvedTrackArtist: targetTrack.artist,
          resolvedTrackAlbum: targetTrack.album,
          resolvedTrackDuration: targetTrack.duration,
          resolvedSourceId: targetTrack.sourceId || targetTrack.provider,
          resolvedProvider: targetTrack.provider,
        },
      };
    },
    []
  );

  const executeSingleDownloadTask = useCallback(
    async (task: DownloadTaskItem, reqUid: string, reqGen: number): Promise<void> => {
      const { trackId } = task;
      const catalogTrack = task.track;
      let activeTrack = task.track;
      let resolvedCandidateMeta: {
        resolvedTrackTitle: string;
        resolvedTrackArtist: string;
        resolvedTrackAlbum?: string;
        resolvedTrackDuration?: number;
        resolvedSourceId?: string;
        resolvedProvider?: string;
      } = {
        resolvedTrackTitle: catalogTrack.title,
        resolvedTrackArtist: catalogTrack.artist,
        resolvedTrackAlbum: catalogTrack.album,
        resolvedTrackDuration: catalogTrack.duration,
        resolvedSourceId: catalogTrack.sourceId || catalogTrack.provider,
        resolvedProvider: catalogTrack.provider,
      };
      if (!isActiveAccountSession(reqUid, reqGen)) return;

      const wifiCheck = evaluateWifiDownloadConstraint(prefsRef.current.downloadOverWifiOnly);
      if (!wifiCheck.allowed) {
        updateDownloadQueueForActiveUid(
          (prev) =>
            prev.map((item) =>
              item.trackId === trackId
                ? {
                    ...item,
                    status: 'paused',
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    errorMessage: wifiCheck.reason || 'Waiting for Wi-Fi connection.',
                    updatedAt: Date.now(),
                  }
                : item
            ),
          reqUid
        );
        return;
      }

      const dlController = new AbortController();
      downloadAbortControllersRef.current.set(trackId, dlController);
      downloadActionIntentRef.current.delete(trackId);

      const initialEligibility = checkTrackDownloadEligibility(activeTrack);
      if (!initialEligibility.eligible || !activeTrack.downloadUrl) {
        if (!initialEligibility.needsResolution) {
          const failReason =
            initialEligibility.reason || 'Source does not permit offline downloads.';
          updateDownloadQueueForActiveUid(
            (prev) =>
              prev.map((item) =>
                item.trackId === trackId
                  ? {
                      ...item,
                      status: 'failed',
                      speedBytesPerSec: 0,
                      etaSeconds: null,
                      errorMessage: failReason,
                      updatedAt: Date.now(),
                    }
                  : item
              ),
            reqUid
          );
          if (!task.batchId) {
            pushToast(failReason, 'error');
          }
          return;
        }

        // Update queue status while resolving catalog track against authorized downloadable providers
        updateDownloadQueueForActiveUid(
          (prev) =>
            prev.map((item) =>
              item.trackId === trackId
                ? {
                    ...item,
                    status: 'downloading',
                    actualQualityLabel: 'Verifying downloadable source…',
                    errorMessage: undefined,
                    updatedAt: Date.now(),
                  }
                : item
            ),
          reqUid
        );

        const resolution = await resolveTrackForOfflineDownload(
          activeTrack,
          dlController.signal
        );

        const actionAfterResolve = downloadActionIntentRef.current.get(trackId);
        if (
          dlController.signal.aborted ||
          actionAfterResolve ||
          !isActiveAccountSession(reqUid, reqGen)
        ) {
          if (actionAfterResolve === 'pause') {
            updateDownloadQueueForActiveUid(
              (prev) =>
                prev.map((item) =>
                  item.trackId === trackId
                    ? { ...item, status: 'paused', updatedAt: Date.now() }
                    : item
                ),
              reqUid
            );
          } else if (actionAfterResolve === 'cancel') {
            updateDownloadQueueForActiveUid(
              (prev) => prev.filter((item) => item.trackId !== trackId),
              reqUid
            );
          }
          return;
        }

        if (!resolution.eligible || !resolution.resolvedTrack?.downloadUrl) {
          const exactReason =
            resolution.reason ||
            initialEligibility.reason ||
            'No verified downloadable audio source found for this track.';
          updateDownloadQueueForActiveUid(
            (prev) =>
              prev.map((item) =>
                item.trackId === trackId
                  ? {
                      ...item,
                      status: 'failed',
                      speedBytesPerSec: 0,
                      etaSeconds: null,
                      errorMessage: exactReason,
                      updatedAt: Date.now(),
                    }
                  : item
              ),
            reqUid
          );
          if (!task.batchId) {
            pushToast(exactReason, 'error');
          }
          return;
        }

        activeTrack = resolution.resolvedTrack;
        if (resolution.candidateMeta) {
          resolvedCandidateMeta = resolution.candidateMeta;
        }
      }

      const requestedTier: DownloadQualityTier =
        prefsRef.current.downloadQuality || task.requestedQuality || 'high';
      const qualityInfo = resolveSourceDownloadUrlAndQuality(
        activeTrack.downloadUrl!,
        activeTrack.provider,
        requestedTier
      );

      const existingPartial = partialDownloadBuffersRef.current.get(trackId);
      const canAttemptRangeResume = Boolean(
        existingPartial &&
          existingPartial.receivedBytes > 0 &&
          existingPartial.supportsRangeResume
      );
      const startByte = canAttemptRangeResume && existingPartial ? existingPartial.receivedBytes : 0;

      updateDownloadQueueForActiveUid(
        (prev) =>
          prev.map((item) =>
            item.trackId === trackId
              ? {
                  ...item,
                  track: catalogTrack,
                  status: 'downloading',
                  requestedQuality: requestedTier,
                  actualQualityLabel: qualityInfo.actualQualityLabel,
                  actualCodec: qualityInfo.actualCodec,
                  actualBitrateKbps: qualityInfo.actualBitrateKbps,
                  isLossless: qualityInfo.isLossless,
                  errorMessage: undefined,
                  updatedAt: Date.now(),
                }
              : item
          ),
        reqUid
      );
      setDownloadProgress((prev) => ({
        ...prev,
        [trackId]: Math.max(1, task.progressPct || 1),
      }));

      let chunks: Uint8Array[] =
        canAttemptRangeResume && existingPartial ? [...existingPartial.chunks] : [];
      let received = startByte;
      let expectedTotalBytes: number | null =
        canAttemptRangeResume && existingPartial ? existingPartial.totalBytes : null;
      let supportsRangeResume = Boolean(existingPartial?.supportsRangeResume);
      let contentType = existingPartial?.contentType || 'audio/mpeg';
      let actualQualityLabel = qualityInfo.actualQualityLabel;
      let actualCodec: AudioCodec = qualityInfo.actualCodec;
      let actualBitrateKbps = qualityInfo.actualBitrateKbps;
      let isLossless = qualityInfo.isLossless;

      try {
        const headers: Record<string, string> = {};
        if (startByte > 0) {
          headers.Range = `bytes=${startByte}-`;
        }

        const downloadEndpoint = `/api/offline/download?url=${encodeURIComponent(
          activeTrack.downloadUrl!
        )}&quality=${encodeURIComponent(requestedTier)}`;

        const res = await fetch(downloadEndpoint, {
          headers,
          signal: dlController.signal,
        });

        if ((!res.ok && res.status !== 206) || !res.body) {
          throw new Error(`Offline download stream unavailable (HTTP ${res.status}).`);
        }

        // If we requested a byte range but upstream returned 200 OK instead of 206 Partial Content,
        // safely discard partial buffer and restart cleanly from byte 0 so we never save a corrupt file.
        if (startByte > 0 && res.status !== 206) {
          chunks = [];
          received = 0;
        }

        contentType = res.headers.get('content-type') || contentType;
        const acceptRangesHeader = (res.headers.get('accept-ranges') || '').toLowerCase();
        supportsRangeResume = acceptRangesHeader.includes('bytes') || res.status === 206;

        const contentRangeHeader = res.headers.get('content-range');
        const contentLengthHeader = Number(res.headers.get('content-length')) || 0;
        if (contentRangeHeader && /\/(\d+)$/.test(contentRangeHeader)) {
          const match = contentRangeHeader.match(/\/(\d+)$/);
          expectedTotalBytes = match ? Number(match[1]) : null;
        } else if (contentLengthHeader > 0) {
          expectedTotalBytes =
            res.status === 206 ? startByte + contentLengthHeader : contentLengthHeader;
        }

        const headerQualityLabel = res.headers.get('x-wavechord-quality-label');
        const headerCodec = res.headers.get('x-wavechord-codec') as AudioCodec | null;
        const headerBitrate = Number(res.headers.get('x-wavechord-bitrate')) || 0;
        const headerLossless = res.headers.get('x-wavechord-lossless');

        if (headerQualityLabel) actualQualityLabel = headerQualityLabel;
        if (headerCodec) actualCodec = headerCodec;
        if (headerBitrate > 0) actualBitrateKbps = headerBitrate;
        if (headerLossless !== null) isLossless = headerLossless === 'true';

        const reader = res.body.getReader();
        let lastUiUpdateMs = Date.now();
        let speedWindowStartMs = Date.now();
        let speedWindowBytes = 0;
        let currentSpeedBps = 0;

        while (true) {
          if (dlController.signal.aborted || !isActiveAccountSession(reqUid, reqGen)) {
            await reader.cancel().catch(() => {});
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const copyChunk = new Uint8Array(value);
            chunks.push(copyChunk);
            received += copyChunk.byteLength;
            speedWindowBytes += copyChunk.byteLength;

            const now = Date.now();
            const elapsedSec = (now - speedWindowStartMs) / 1000;
            if (elapsedSec >= 0.35) {
              currentSpeedBps = Math.round(speedWindowBytes / elapsedSec);
              speedWindowStartMs = now;
              speedWindowBytes = 0;
            }

            if (now - lastUiUpdateMs >= 160) {
              lastUiUpdateMs = now;
              const pct =
                expectedTotalBytes && expectedTotalBytes > 0
                  ? Math.min(99, Math.max(1, Math.round((received / expectedTotalBytes) * 100)))
                  : Math.min(95, Math.max(5, Math.round(received / 45000)));
              const eta =
                expectedTotalBytes &&
                expectedTotalBytes > received &&
                currentSpeedBps > 0
                  ? Math.max(1, Math.ceil((expectedTotalBytes - received) / currentSpeedBps))
                  : null;

              if (isActiveAccountSession(reqUid, reqGen)) {
                setDownloadProgress((prev) => ({ ...prev, [trackId]: pct }));
                setDownloadQueue((prev) => {
                  const next = prev.map((item) =>
                    item.trackId === trackId
                      ? {
                          ...item,
                          status: 'downloading' as const,
                          receivedBytes: received,
                          totalBytes: expectedTotalBytes,
                          progressPct: pct,
                          speedBytesPerSec: currentSpeedBps,
                          etaSeconds: eta,
                          supportsRangeResume,
                          actualQualityLabel,
                          actualCodec,
                          actualBitrateKbps,
                          isLossless,
                          updatedAt: now,
                        }
                      : item
                  );
                  downloadQueueRef.current = next;
                  return next;
                });
              }
            }
          }
        }

        // Check if download was intentionally paused, cancelled, or interrupted by account switch
        const actionIntent = downloadActionIntentRef.current.get(trackId);
        if (dlController.signal.aborted || actionIntent || !isActiveAccountSession(reqUid, reqGen)) {
          if (actionIntent === 'pause') {
            partialDownloadBuffersRef.current.set(trackId, {
              chunks,
              receivedBytes: received,
              totalBytes: expectedTotalBytes,
              contentType,
              supportsRangeResume,
              actualQualityLabel,
              actualCodec,
              actualBitrateKbps,
              isLossless,
            });
            const pct =
              expectedTotalBytes && expectedTotalBytes > 0
                ? Math.min(99, Math.round((received / expectedTotalBytes) * 100))
                : Math.min(95, Math.round(received / 45000));
            updateDownloadQueueForActiveUid(
              (prev) =>
                prev.map((item) =>
                  item.trackId === trackId
                    ? {
                        ...item,
                        status: 'paused',
                        receivedBytes: received,
                        totalBytes: expectedTotalBytes,
                        progressPct: pct,
                        speedBytesPerSec: 0,
                        etaSeconds: null,
                        supportsRangeResume,
                        updatedAt: Date.now(),
                      }
                    : item
                ),
              reqUid
            );
          } else if (actionIntent === 'cancel') {
            partialDownloadBuffersRef.current.delete(trackId);
            updateDownloadQueueForActiveUid(
              (prev) => prev.filter((item) => item.trackId !== trackId),
              reqUid
            );
            setDownloadProgress((prev) => {
              const copy = { ...prev };
              delete copy[trackId];
              return copy;
            });
          }
          return;
        }

        // Integrity verification: never save empty or truncated audio files as completed downloads
        if (received <= 0) {
          throw new Error('Download stream returned 0 bytes.');
        }
        if (expectedTotalBytes && expectedTotalBytes > 0 && received < expectedTotalBytes) {
          partialDownloadBuffersRef.current.set(trackId, {
            chunks,
            receivedBytes: received,
            totalBytes: expectedTotalBytes,
            contentType,
            supportsRangeResume,
            actualQualityLabel,
            actualCodec,
            actualBitrateKbps,
            isLossless,
          });
          throw new Error(
            `Download stream interrupted at ${Math.round(
              (received / expectedTotalBytes) * 100
            )}%. Tap Retry to resume.`
          );
        }

        const audioBlob = new Blob(chunks as BlobPart[], { type: contentType });

        // Fetch and store permitted offline artwork and lyrics alongside the audio file
        const [cachedArtwork, cachedLyricsPayload] = await Promise.all([
          cacheArtworkForOfflineDownload(activeTrack.artwork, dlController.signal),
          fetchLyricsForTrack(activeTrack, 'auto', prefsRef.current, dlController.signal).catch(
            () => null
          ),
        ]);

        if (dlController.signal.aborted || !isActiveAccountSession(reqUid, reqGen)) {
          return;
        }

        let validLyricsPayload: LyricsPayload | undefined;
        let lyricsByteCount = 0;
        if (
          cachedLyricsPayload &&
          (cachedLyricsPayload.status === 'synced' || cachedLyricsPayload.status === 'plain')
        ) {
          validLyricsPayload = cachedLyricsPayload;
          const serializedLrc = serializeLyricsPayloadToLrc(cachedLyricsPayload);
          if (serializedLrc) {
            lyricsByteCount = new Blob([serializedLrc]).size;
            await saveCustomLyrics(trackId, serializedLrc, reqUid, {
              lyricsPayload: cachedLyricsPayload,
              isOfflineCached: true,
            }).catch(() => {});
          }
        }

        // Preserve original catalog track identity (id, title, artist, album, videoId, provider, playbackRef)
        // when storing offline download records so download resolution never mutates catalog playback identity.
        const storedTrack: Track = {
          ...catalogTrack,
          artwork: cachedArtwork.dataUrl || catalogTrack.artwork,
          isOfflineCached: true,
          audioInfo: activeTrack.audioInfo || catalogTrack.audioInfo,
          capabilities: {
            ...catalogTrack.capabilities,
            qualityLabel: actualQualityLabel,
          },
        };

        await saveAudioFile(
          {
            id: trackId,
            track: storedTrack,
            blob: audioBlob,
            sizeBytes: audioBlob.size,
            addedAt: Date.now(),
            kind: 'offline',
            mimeType: contentType,
            artworkBlob: cachedArtwork.blob,
            artworkDataUrl: cachedArtwork.dataUrl,
            artworkBytes: cachedArtwork.sizeBytes,
            lyricsPayload: validLyricsPayload,
            lyricsBytes: lyricsByteCount,
            downloadQuality: requestedTier,
            actualQualityLabel,
            actualCodec,
            actualBitrateKbps,
            isLossless,
            resolvedTrackTitle: resolvedCandidateMeta.resolvedTrackTitle,
            resolvedTrackArtist: resolvedCandidateMeta.resolvedTrackArtist,
            resolvedTrackAlbum: resolvedCandidateMeta.resolvedTrackAlbum,
            resolvedTrackDuration: resolvedCandidateMeta.resolvedTrackDuration,
            resolvedSourceId: resolvedCandidateMeta.resolvedSourceId,
            resolvedProvider: resolvedCandidateMeta.resolvedProvider,
          },
          reqUid
        );

        partialDownloadBuffersRef.current.delete(trackId);
        if (!isActiveAccountSession(reqUid, reqGen)) return;

        // Export compatible download if explicitly enabled by user preference
        if (prefsRef.current.exportCompatibleDownloads) {
          try {
            const exported = await prepareAudioBlobForExport({
              audioBlob,
              track: storedTrack,
              artworkBlob: cachedArtwork.blob,
              contentTypeHint: contentType,
            });
            const url = URL.createObjectURL(exported.exportBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = exported.filename;
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 5000);
          } catch {
            // Do not fail internal offline save if browser file export dialog was blocked
          }
        }

        updateDownloadQueueForActiveUid(
          (prev) =>
            prev.map((item) =>
              item.trackId === trackId
                ? {
                    ...item,
                    track: storedTrack,
                    status: 'completed',
                    receivedBytes: audioBlob.size,
                    totalBytes: audioBlob.size,
                    progressPct: 100,
                    speedBytesPerSec: 0,
                    etaSeconds: 0,
                    actualQualityLabel,
                    actualCodec,
                    actualBitrateKbps,
                    isLossless,
                    errorMessage: undefined,
                    updatedAt: Date.now(),
                  }
                : item
            ),
          reqUid
        );

        setDownloadProgress((prev) => {
          const copy = { ...prev };
          delete copy[trackId];
          return copy;
        });

        await refreshStorageState(reqUid, reqGen);
      } catch (err) {
        const actionIntent = downloadActionIntentRef.current.get(trackId);
        if (actionIntent === 'pause' || actionIntent === 'cancel' || actionIntent === 'account_switch') {
          return;
        }
        if (isAbortError(err) || !isActiveAccountSession(reqUid, reqGen)) {
          return;
        }

        if (isQuotaExceededError(err)) {
          // QuotaExceededError: never auto-delete existing user downloads. Pause remaining queued items and inform user.
          updateDownloadQueueForActiveUid(
            (prev) =>
              prev.map((item) => {
                if (item.trackId === trackId) {
                  return {
                    ...item,
                    status: 'failed',
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    errorMessage:
                      'Browser storage quota exceeded. Free up space in Settings > Storage.',
                    updatedAt: Date.now(),
                  };
                }
                if (item.status === 'queued') {
                  return {
                    ...item,
                    status: 'paused',
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    errorMessage: 'Paused due to storage limit.',
                    updatedAt: Date.now(),
                  };
                }
                return item;
              }),
            reqUid
          );
          setDownloadProgress((prev) => {
            const copy = { ...prev };
            delete copy[trackId];
            return copy;
          });
          pushToast(
            'Browser storage quota reached. Existing downloads were preserved — free space in Settings > Storage.',
            'error'
          );
          return;
        }

        const errMsg = err instanceof Error ? err.message : 'Download failed.';
        updateDownloadQueueForActiveUid(
          (prev) =>
            prev.map((item) =>
              item.trackId === trackId
                ? {
                    ...item,
                    status: 'failed',
                    speedBytesPerSec: 0,
                    etaSeconds: null,
                    errorMessage: errMsg,
                    updatedAt: Date.now(),
                  }
                : item
            ),
          reqUid
        );
        setDownloadProgress((prev) => {
          const copy = { ...prev };
          delete copy[trackId];
          return copy;
        });
        pushToast(`Download failed for "${activeTrack.title}": ${errMsg}`, 'error');
      } finally {
        if (downloadAbortControllersRef.current.get(trackId) === dlController) {
          downloadAbortControllersRef.current.delete(trackId);
        }
        downloadActionIntentRef.current.delete(trackId);
      }
    },
    [
      cacheArtworkForOfflineDownload,
      fetchLyricsForTrack,
      isActiveAccountSession,
      pushToast,
      refreshStorageState,
      updateDownloadQueueForActiveUid,
    ]
  );

  const processDownloadQueue = useCallback(() => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    if (!reqUid || !isActiveAccountSession(reqUid, reqGen)) return;
    if (isProcessingDownloadQueueRef.current) return;

    isProcessingDownloadQueueRef.current = true;
    try {
      while (activeDownloadIdsRef.current.size < MAX_CONCURRENT_DOWNLOADS) {
        const nextTask = downloadQueueRef.current.find(
          (item) =>
            item.status === 'queued' && !activeDownloadIdsRef.current.has(item.trackId)
        );
        if (!nextTask) break;

        activeDownloadIdsRef.current.add(nextTask.trackId);
        void executeSingleDownloadTask(nextTask, reqUid, reqGen).finally(() => {
          activeDownloadIdsRef.current.delete(nextTask.trackId);
          if (isActiveAccountSession(reqUid, reqGen)) {
            processDownloadQueue();
          }
        });
      }
    } finally {
      isProcessingDownloadQueueRef.current = false;
    }
  }, [executeSingleDownloadTask, getAccountOwnerKey, isActiveAccountSession]);

  const enqueueTracksForOfflineDownload = useCallback(
    async (
      tracksToQueue: Track[],
      options?: {
        silent?: boolean;
        batchLabel?: string;
        batchId?: string;
      }
    ): Promise<{ queuedCount: number; alreadyDownloadedCount: number; restrictedCount: number }> => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      if (!reqUid || !isActiveAccountSession(reqUid, reqGen)) {
        return { queuedCount: 0, alreadyDownloadedCount: 0, restrictedCount: 0 };
      }

      // Request persistent browser storage automatically when user initiates offline downloads
      checkPersistentStorage()
        .then((status) => {
          if (status.supported && !status.persisted) {
            return requestPersistentStorage();
          }
          return null;
        })
        .catch(() => {});

      const existingOfflineIds = new Set(offlineFilesRef.current.map((f) => f.id));
      const requestedQuality: DownloadQualityTier =
        prefsRef.current.downloadQuality || 'high';
      const wifiCheck = evaluateWifiDownloadConstraint(prefsRef.current.downloadOverWifiOnly);

      if (!wifiCheck.allowed && !options?.silent) {
        pushToast(
          wifiCheck.reason || 'Download paused: Wi-Fi-only restriction is enabled.',
          'error'
        );
        return { queuedCount: 0, alreadyDownloadedCount: 0, restrictedCount: 0 };
      }

      let queuedCount = 0;
      let alreadyDownloadedCount = 0;
      let restrictedCount = 0;
      let lastRestrictionReason = '';

      const newItemsToAppend: DownloadTaskItem[] = [];
      const trackIdsToResume = new Set<string>();
      const seenInBatch = new Set<string>();

      for (const track of tracksToQueue) {
        if (!track?.id || seenInBatch.has(track.id)) continue;
        seenInBatch.add(track.id);

        if (existingOfflineIds.has(track.id)) {
          alreadyDownloadedCount++;
          continue;
        }

        const eligible = canDownloadTrack(track);
        if (!eligible) {
          restrictedCount++;
          lastRestrictionReason = 'Offline download isn\'t available for this source.';
          continue;
        }

        const existingQueueItem = downloadQueueRef.current.find(
          (item) => item.trackId === track.id
        );
        if (existingQueueItem) {
          if (
            existingQueueItem.status === 'queued' ||
            existingQueueItem.status === 'downloading'
          ) {
            continue;
          }
          trackIdsToResume.add(track.id);
          queuedCount++;
          continue;
        }

        const qualityInfo =
          track.downloadUrl
            ? resolveSourceDownloadUrlAndQuality(
                track.downloadUrl,
                track.provider,
                requestedQuality
              )
            : {
                actualQualityLabel: 'Verifying downloadable source…',
                actualCodec: 'AAC' as AudioCodec,
                actualBitrateKbps: requestedQuality === 'standard' ? 160 : 320,
                isLossless: false,
              };
        const now = Date.now();
        newItemsToAppend.push({
          trackId: track.id,
          track,
          status: wifiCheck.allowed ? 'queued' : 'paused',
          requestedQuality,
          actualQualityLabel: qualityInfo.actualQualityLabel,
          actualCodec: qualityInfo.actualCodec,
          actualBitrateKbps: qualityInfo.actualBitrateKbps,
          isLossless: qualityInfo.isLossless,
          receivedBytes: 0,
          totalBytes: null,
          progressPct: 0,
          speedBytesPerSec: 0,
          etaSeconds: null,
          supportsRangeResume: false,
          errorMessage: wifiCheck.allowed ? undefined : wifiCheck.reason,
          batchLabel: options?.batchLabel,
          batchId: options?.batchId,
          createdAt: now,
          updatedAt: now,
        });
        queuedCount++;
      }

      if (newItemsToAppend.length > 0 || trackIdsToResume.size > 0) {
        updateDownloadQueueForActiveUid((prev) => {
          const updated = prev.map((item) =>
            trackIdsToResume.has(item.trackId)
              ? {
                  ...item,
                  status: (wifiCheck.allowed ? 'queued' : 'paused') as DownloadTaskItem['status'],
                  requestedQuality,
                  errorMessage: wifiCheck.allowed ? undefined : wifiCheck.reason,
                  batchLabel: options?.batchLabel || item.batchLabel,
                  batchId: options?.batchId || item.batchId,
                  updatedAt: Date.now(),
                }
              : item
          );
          return [...updated, ...newItemsToAppend];
        }, reqUid);

        if (wifiCheck.allowed) {
          processDownloadQueue();
        }
      } else if (!options?.silent && tracksToQueue.length === 1) {
        if (alreadyDownloadedCount > 0) {
          pushToast(`"${tracksToQueue[0].title}" is already downloaded for offline listening.`, 'info');
        } else if (restrictedCount > 0) {
          pushToast(
            lastRestrictionReason ||
              'Offline download is only permitted for local files and explicitly licensed tracks.',
            'error'
          );
        }
      }

      return { queuedCount, alreadyDownloadedCount, restrictedCount };
    },
    [
      getAccountOwnerKey,
      isActiveAccountSession,
      processDownloadQueue,
      pushToast,
      updateDownloadQueueForActiveUid,
    ]
  );

  const downloadTrackForOffline = useCallback(
    async (
      track: Track,
      options?: { silent?: boolean; batchLabel?: string; batchId?: string }
    ) => {
      const res = await enqueueTracksForOfflineDownload([track], options);
      if (res.queuedCount > 0 && !options?.silent) {
        pushToast(`Queued "${track.title}" for offline download.`, 'info');
      }
    },
    [enqueueTracksForOfflineDownload, pushToast]
  );

  const downloadPlaylistForOffline = useCallback(
    async (playlist: Playlist, options?: { subscribeForUpdates?: boolean }) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid) return;
      if (!playlist || playlist.tracks.length === 0) {
        pushToast('This playlist has no tracks to download.', 'info');
        return;
      }

      const shouldSubscribe =
        options?.subscribeForUpdates ?? Boolean(prefsRef.current.keepPlaylistsUpdated);
      if (shouldSubscribe && !offlineSubscribedPlaylistIdsRef.current.includes(playlist.id)) {
        const nextIds = [...offlineSubscribedPlaylistIdsRef.current, playlist.id];
        setOfflineSubscribedPlaylistIds(nextIds);
        offlineSubscribedPlaylistIdsRef.current = nextIds;
        await saveOfflineSubscribedPlaylistIds(nextIds, reqUid).catch(() => {});
      }

      const result = await enqueueTracksForOfflineDownload(playlist.tracks, {
        batchId: playlist.id,
        batchLabel: playlist.name,
      });

      if (result.queuedCount > 0 || result.restrictedCount > 0) {
        const summaryMsg = result.restrictedCount > 0
          ? `${result.queuedCount} downloaded, ${result.restrictedCount} skipped (source doesn't allow downloads)`
          : `${result.queuedCount} downloaded`;
        pushToast(summaryMsg, result.queuedCount > 0 ? 'success' : 'info');
      } else if (result.alreadyDownloadedCount > 0) {
        pushToast('All tracks are already downloaded for offline listening.', 'info');
      } else {
        pushToast('Offline download isn\'t available for this source.', 'error');
      }
    },
    [enqueueTracksForOfflineDownload, getAccountOwnerKey, pushToast]
  );

  const downloadAlbumForOffline = useCallback(
    async (albumTitle: string, artist: string, tracks: Track[]) => {
      if (!tracks || tracks.length === 0) {
        pushToast('No tracks available to download for this album.', 'info');
        return;
      }
      const label = artist ? `${albumTitle} — ${artist}` : albumTitle;
      const result = await enqueueTracksForOfflineDownload(tracks, {
        batchId: `album_${albumTitle}`,
        batchLabel: label,
      });
      if (result.queuedCount > 0 || result.restrictedCount > 0) {
        const summaryMsg = result.restrictedCount > 0
          ? `${result.queuedCount} downloaded, ${result.restrictedCount} skipped (source doesn't allow downloads)`
          : `${result.queuedCount} downloaded`;
        pushToast(summaryMsg, result.queuedCount > 0 ? 'success' : 'info');
      } else if (result.alreadyDownloadedCount > 0) {
        pushToast('All tracks are already downloaded for offline listening.', 'info');
      } else {
        pushToast('Offline download isn\'t available for this source.', 'error');
      }
    },
    [enqueueTracksForOfflineDownload, pushToast]
  );

  const pauseDownload = useCallback(
    (trackId: string) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid) return;
      const activeCtrl = downloadAbortControllersRef.current.get(trackId);
      if (activeCtrl) {
        downloadActionIntentRef.current.set(trackId, 'pause');
        activeCtrl.abort();
        return;
      }
      updateDownloadQueueForActiveUid(
        (prev) =>
          prev.map((item) =>
            item.trackId === trackId && (item.status === 'queued' || item.status === 'downloading')
              ? {
                  ...item,
                  status: 'paused',
                  speedBytesPerSec: 0,
                  etaSeconds: null,
                  updatedAt: Date.now(),
                }
              : item
          ),
        reqUid
      );
    },
    [getAccountOwnerKey, updateDownloadQueueForActiveUid]
  );

  const resumeDownload = useCallback(
    (trackId: string) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid) return;
      const wifiCheck = evaluateWifiDownloadConstraint(prefsRef.current.downloadOverWifiOnly);
      if (!wifiCheck.allowed) {
        pushToast(
          wifiCheck.reason || 'Cannot resume download while Wi-Fi-only restriction is active.',
          'error'
        );
        return;
      }
      updateDownloadQueueForActiveUid(
        (prev) =>
          prev.map((item) =>
            item.trackId === trackId && (item.status === 'paused' || item.status === 'failed')
              ? {
                  ...item,
                  status: 'queued',
                  errorMessage: undefined,
                  updatedAt: Date.now(),
                }
              : item
          ),
        reqUid
      );
      processDownloadQueue();
    },
    [getAccountOwnerKey, processDownloadQueue, pushToast, updateDownloadQueueForActiveUid]
  );

  const cancelDownload = useCallback(
    (trackId: string) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid) return;
      const activeCtrl = downloadAbortControllersRef.current.get(trackId);
      if (activeCtrl) {
        downloadActionIntentRef.current.set(trackId, 'cancel');
        activeCtrl.abort();
      }
      partialDownloadBuffersRef.current.delete(trackId);
      updateDownloadQueueForActiveUid(
        (prev) => prev.filter((item) => item.trackId !== trackId),
        reqUid
      );
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        delete copy[trackId];
        return copy;
      });
    },
    [getAccountOwnerKey, updateDownloadQueueForActiveUid]
  );

  const retryDownload = useCallback(
    (trackId: string) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid) return;
      const wifiCheck = evaluateWifiDownloadConstraint(prefsRef.current.downloadOverWifiOnly);
      if (!wifiCheck.allowed) {
        pushToast(
          wifiCheck.reason || 'Cannot retry download while Wi-Fi-only restriction is active.',
          'error'
        );
        return;
      }
      partialDownloadBuffersRef.current.delete(trackId);
      updateDownloadQueueForActiveUid(
        (prev) =>
          prev.map((item) =>
            item.trackId === trackId
              ? {
                  ...item,
                  status: 'queued',
                  receivedBytes: 0,
                  progressPct: 0,
                  speedBytesPerSec: 0,
                  etaSeconds: null,
                  errorMessage: undefined,
                  updatedAt: Date.now(),
                }
              : item
          ),
        reqUid
      );
      processDownloadQueue();
    },
    [getAccountOwnerKey, processDownloadQueue, pushToast, updateDownloadQueueForActiveUid]
  );

  const clearCompletedAndFailedDownloads = useCallback(() => {
    const reqUid = getAccountOwnerKey();
    if (!reqUid) return;
    updateDownloadQueueForActiveUid(
      (prev) =>
        prev.filter((item) => {
          if (
            item.status === 'completed' ||
            item.status === 'failed' ||
            item.status === 'cancelled'
          ) {
            partialDownloadBuffersRef.current.delete(item.trackId);
            return false;
          }
          return true;
        }),
      reqUid
    );
  }, [getAccountOwnerKey, updateDownloadQueueForActiveUid]);

  const isPlaylistSubscribedForOffline = useCallback(
    (playlistId: string) => offlineSubscribedPlaylistIds.includes(playlistId),
    [offlineSubscribedPlaylistIds]
  );

  const togglePlaylistOfflineSubscription = useCallback(
    async (playlistId: string) => {
      const reqUid = getAccountOwnerKey();
      if (!reqUid || !playlistId) return;
      const currentlySubscribed = offlineSubscribedPlaylistIdsRef.current.includes(playlistId);
      const nextIds = currentlySubscribed
        ? offlineSubscribedPlaylistIdsRef.current.filter((id) => id !== playlistId)
        : [...offlineSubscribedPlaylistIdsRef.current, playlistId];
      setOfflineSubscribedPlaylistIds(nextIds);
      offlineSubscribedPlaylistIdsRef.current = nextIds;
      await saveOfflineSubscribedPlaylistIds(nextIds, reqUid).catch(() => {});

      const targetPl = playlistsRef.current.find((p) => p.id === playlistId);
      if (!currentlySubscribed && targetPl) {
        await downloadPlaylistForOffline(targetPl, { subscribeForUpdates: true });
      } else {
        pushToast(
          currentlySubscribed
            ? 'Disabled automatic offline updates for this playlist.'
            : 'Enabled automatic offline updates for this playlist.',
          'info'
        );
      }
    },
    [downloadPlaylistForOffline, getAccountOwnerKey, pushToast]
  );

  const removeStoredAudio = useCallback(
    async (id: string) => {
      const uid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!uid) return;
      await deleteAudioFile(id, uid);
      if (!isActiveAccountSession(uid, gen)) return;
      updateDownloadQueueForActiveUid((prev) => prev.filter((item) => item.trackId !== id), uid);
      await refreshStorageState(uid, gen);
      pushToast('Removed track from device storage.');
    },
    [getAccountOwnerKey, isActiveAccountSession, refreshStorageState, pushToast, updateDownloadQueueForActiveUid]
  );

  const clearOfflineDownloads = useCallback(async () => {
    const uid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    if (!uid) return;
    for (const [trackId, ctrl] of downloadAbortControllersRef.current.entries()) {
      downloadActionIntentRef.current.set(trackId, 'cancel');
      ctrl.abort();
    }
    downloadAbortControllersRef.current.clear();
    partialDownloadBuffersRef.current.clear();
    updateDownloadQueueForActiveUid(() => [], uid);
    setDownloadProgress({});

    const offlines = await listAudioFiles('offline', uid);
    for (const item of offlines) {
      await deleteAudioFile(item.id, uid);
    }
    if (!isActiveAccountSession(uid, gen)) return;
    await refreshStorageState(uid, gen);
    pushToast(
      offlines.length > 0
        ? `Cleared ${offlines.length} offline ${offlines.length === 1 ? 'download' : 'downloads'}.`
        : 'Cleared offline download queue.',
      'info'
    );
  }, [getAccountOwnerKey, isActiveAccountSession, refreshStorageState, pushToast, updateDownloadQueueForActiveUid]);

  // Automatic "Download liked songs" setting sync
  useEffect(() => {
    const uid = normalizeVerifiedUid(user?.uid);
    if (!uid || !preferences.downloadLikedSongs) return;
    if (likedTracks.length === 0) return;

    const existingOfflineIds = new Set(offlineFilesRef.current.map((f) => f.id));
    const queuedOrFailedIds = new Set(downloadQueueRef.current.map((item) => item.trackId));
    const eligibleToAutoDownload = likedTracks.filter(
      (t) =>
        t?.id &&
        !existingOfflineIds.has(t.id) &&
        !queuedOrFailedIds.has(t.id) &&
        checkTrackDownloadEligibility(t).eligible
    );
    if (eligibleToAutoDownload.length > 0) {
      void enqueueTracksForOfflineDownload(eligibleToAutoDownload, {
        silent: true,
        batchId: 'auto_liked_songs',
        batchLabel: 'Liked Songs',
      });
    }
  }, [user?.uid, preferences.downloadLikedSongs, likedTracks, enqueueTracksForOfflineDownload]);

  // Automatic "Keep playlists updated" setting sync (startup + foreground interval while app is open; never auto-deletes)
  useEffect(() => {
    const uid = normalizeVerifiedUid(user?.uid);
    if (!uid || !preferences.keepPlaylistsUpdated) return;
    if (offlineSubscribedPlaylistIds.length === 0) return;

    const syncSubscribedPlaylists = () => {
      const activeUid = normalizeVerifiedUid(userRef.current?.uid);
      if (!activeUid || !prefsRef.current.keepPlaylistsUpdated) return;
      const subscribedSet = new Set(offlineSubscribedPlaylistIdsRef.current);
      if (subscribedSet.size === 0) return;

      const existingOfflineIds = new Set(offlineFilesRef.current.map((f) => f.id));
      const queuedOrFailedIds = new Set(downloadQueueRef.current.map((item) => item.trackId));

      for (const pl of playlistsRef.current) {
        if (!subscribedSet.has(pl.id) || !Array.isArray(pl.tracks)) continue;
        const missingEligible = pl.tracks.filter(
          (t) =>
            t?.id &&
            !existingOfflineIds.has(t.id) &&
            !queuedOrFailedIds.has(t.id) &&
            checkTrackDownloadEligibility(t).eligible
        );
        if (missingEligible.length > 0) {
          void enqueueTracksForOfflineDownload(missingEligible, {
            silent: true,
            batchId: pl.id,
            batchLabel: pl.name,
          });
        }
      }
    };

    syncSubscribedPlaylists();
    const intervalId = window.setInterval(syncSubscribedPlaylists, 10 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [
    user?.uid,
    preferences.keepPlaylistsUpdated,
    offlineSubscribedPlaylistIds,
    playlists,
    enqueueTracksForOfflineDownload,
  ]);

  const exportPlaylistsJson = useCallback(() => {
    const payload = {
      app: 'WaveChord',
      type: 'playlists-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      playlists: playlistsRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wavechord-playlists-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      `Exported ${playlistsRef.current.length} ${
        playlistsRef.current.length === 1 ? 'playlist' : 'playlists'
      } to JSON.`,
      'success'
    );
  }, [pushToast]);

  const importPlaylistsJson = useCallback(
    async (file: File): Promise<number> => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) {
        throw new Error('Sign in before importing playlists.');
      }
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).playlists)
        ? (parsed as any).playlists
        : null;

      if (!rawList) {
        throw new Error('Invalid playlists JSON file. Expected a playlists array.');
      }

      const now = Date.now();
      const importedPlaylists: Playlist[] = [];
      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const name = String((item as any).name || '').trim();
        if (!name) continue;
        const rawId = String((item as any).id || '').trim();
        const id = rawId || `pl_${now}_${Math.random().toString(36).slice(2, 7)}`;
        // Preserve videoId on imported JSON playlist tracks
        const tracks = Array.isArray((item as any).tracks)
          ? ((item as any).tracks as Track[])
              .filter((t) => Boolean(t && t.id && t.title))
              .slice(0, 100)
              .map(ensureTrackPreservesVideoId)
          : [];
        importedPlaylists.push({
          id,
          name: name.slice(0, 120),
          description: String((item as any).description || '').slice(0, 500),
          artwork: (item as any).artwork || tracks[0]?.artwork,
          tracks,
          trackCount: tracks.length,
          createdAt: Number((item as any).createdAt) || now,
          updatedAt: Number((item as any).updatedAt) || now,
          source: 'local',
          ownerUid,
        });
      }

      if (importedPlaylists.length === 0) {
        throw new Error('No valid playlists found in the selected JSON file.');
      }

      const existing = await loadPlaylists(ownerUid);
      const mergedMap = new Map<string, Playlist>();
      for (const p of existing) mergedMap.set(p.id, p);
      for (const p of importedPlaylists) mergedMap.set(p.id, p);

      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
      );
      await saveAllPlaylists(merged, ownerUid);
      if (isActiveAccountSession(ownerUid, gen)) {
        setPlaylists(merged);
        pushToast(
          `Imported ${importedPlaylists.length} ${
            importedPlaylists.length === 1 ? 'playlist' : 'playlists'
          } into on-device storage.`,
          'success'
        );
      }
      return importedPlaylists.length;
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const restoreBackupData = useCallback(
    async (payload: {
      playlists?: Playlist[];
      likedTracks?: Track[];
      savedAlbums?: AlbumSummary[];
      favoriteArtists?: ArtistSummary[];
      recentSearches?: string[];
      preferences?: Partial<UserPreferences>;
    }): Promise<{ restoredItems: number }> => {
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      if (!ownerUid) {
        return { restoredItems: 0 };
      }
      let restoredItems = 0;

      if (Array.isArray(payload.playlists)) {
        const validPlaylists = payload.playlists
          .filter((p): p is Playlist => Boolean(p && typeof p.id === 'string' && typeof p.name === 'string'))
          .slice(0, 100);
        for (const pl of validPlaylists) {
          const cleanPl: Playlist = {
            ...pl,
            tracks: Array.isArray(pl.tracks) ? pl.tracks.slice(0, 100) : [],
            updatedAt: Date.now(),
            source: 'local',
            ownerUid,
          };
          await savePlaylist(cleanPl, ownerUid);
          restoredItems++;
        }
        if (validPlaylists.length > 0 && isActiveAccountSession(ownerUid, gen)) {
          const merged = await loadPlaylists(ownerUid);
          if (isActiveAccountSession(ownerUid, gen)) setPlaylists(merged);
        }
      }

      if (Array.isArray(payload.likedTracks)) {
        const validTracks = payload.likedTracks
          .filter((t): t is Track => Boolean(t && typeof t.id === 'string' && typeof t.title === 'string'))
          .slice(0, 250);
        for (const tr of validTracks) {
          await setLikedTrackLocal(tr, true, ownerUid);
          restoredItems++;
        }
        if (validTracks.length > 0 && isActiveAccountSession(ownerUid, gen)) {
          const nextLiked = await loadLikedTracks(ownerUid);
          if (isActiveAccountSession(ownerUid, gen)) setLikedTracks(nextLiked);
        }
      }

      if (Array.isArray(payload.savedAlbums)) {
        const validAlbums = payload.savedAlbums
          .filter((a): a is AlbumSummary => Boolean(a && typeof a.id === 'string' && typeof a.title === 'string'))
          .slice(0, 120);
        for (const alb of validAlbums) {
          await setSavedAlbumLocal(alb, true, ownerUid);
          restoredItems++;
        }
        if (validAlbums.length > 0 && isActiveAccountSession(ownerUid, gen)) {
          const nextAlbums = await loadSavedAlbums(ownerUid);
          if (isActiveAccountSession(ownerUid, gen)) setSavedAlbums(nextAlbums);
        }
      }

      if (Array.isArray(payload.favoriteArtists)) {
        const validArtists = payload.favoriteArtists
          .filter((a): a is ArtistSummary => Boolean(a && typeof a.id === 'string' && typeof a.name === 'string'))
          .slice(0, 120);
        for (const art of validArtists) {
          await setFavoriteArtistLocal(art, true, ownerUid);
          restoredItems++;
        }
        if (validArtists.length > 0 && isActiveAccountSession(ownerUid, gen)) {
          const nextArtists = await loadFavoriteArtists(ownerUid);
          if (isActiveAccountSession(ownerUid, gen)) setFavoriteArtists(nextArtists);
        }
      }

      if (Array.isArray(payload.recentSearches)) {
        const validSearches = payload.recentSearches
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .slice(0, 12);
        if (validSearches.length > 0) {
          await saveRecentSearches(validSearches, ownerUid);
          if (isActiveAccountSession(ownerUid, gen)) setRecentSearches(validSearches);
          restoredItems += validSearches.length;
        }
      }

      if (payload.preferences && typeof payload.preferences === 'object') {
        const nextPrefs: UserPreferences = preserveDeviceAppIcon({
          ...prefsRef.current,
          ...payload.preferences,
          accentColor: normalizeAccentKey(
            payload.preferences.accentColor,
            normalizeAccentKey(prefsRef.current.accentColor, DEFAULT_ACCENT_KEY)
          ),
        });
        if (isActiveAccountSession(ownerUid, gen)) setPreferences(nextPrefs);
        await savePreferences(nextPrefs, ownerUid);
        restoredItems++;
      }

      return { restoredItems };
    },
    [getAccountOwnerKey, isActiveAccountSession]
  );

  const recoverLegacyDeviceData = useCallback(async (): Promise<{ importedItems: number }> => {
    const ownerUid = getAccountOwnerKey();
    const gen = accountSessionGenRef.current;
    if (!ownerUid) {
      throw new Error('Sign in with your Google account to recover legacy data.');
    }
    const result = await importLegacyRecoveryToAccount(ownerUid);
    if (!isActiveAccountSession(ownerUid, gen)) return result;

    const [pls, liked, albums, artists, hist, stats, searches, summary] = await Promise.all([
      loadPlaylists(ownerUid),
      loadLikedTracks(ownerUid),
      loadSavedAlbums(ownerUid),
      loadFavoriteArtists(ownerUid),
      loadHistory(ownerUid),
      loadListeningStats(ownerUid),
      loadRecentSearches(ownerUid),
      inspectLegacyRecoveryArchive(ownerUid),
    ]);
    if (!isActiveAccountSession(ownerUid, gen)) return result;

    setPlaylists(pls);
    setLikedTracks(liked);
    setSavedAlbums(albums);
    setFavoriteArtists(artists);
    setHistory(hist);
    setListeningStats(stats);
    setRecentSearches(searches);
    setLegacyRecovery(summary);
    await refreshStorageState(ownerUid, gen);

    pushToast(
      result.importedItems > 0
        ? `Recovered ${result.importedItems} legacy items into this account.`
        : 'Legacy device items are already present in this account.',
      'success'
    );
    return result;
  }, [getAccountOwnerKey, isActiveAccountSession, pushToast, refreshStorageState]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const ownerUid = getAccountOwnerKey();
      const sanitizedPatch: Partial<UserPreferences> =
        patch.accentColor !== undefined
          ? {
              ...patch,
              accentColor: isValidAccentKey(patch.accentColor)
                ? patch.accentColor
                : normalizeAccentKey(prefsRef.current.accentColor, DEFAULT_ACCENT_KEY),
            }
          : patch;
      const next = { ...prefsRef.current, ...sanitizedPatch };
      setPreferences(next);
      writePlaybackSettingsToLocalStorage(next);
      try {
        if (sanitizedPatch.theme !== undefined) localStorage.setItem('wc_theme', next.theme);
        if (sanitizedPatch.accentColor !== undefined) {
          localStorage.setItem(LOCAL_STORAGE_ACCENT_KEY, next.accentColor);
        }
        if (isSelectableAppIconId(sanitizedPatch.appIcon)) writePersistedAppIconId(sanitizedPatch.appIcon);
      } catch {}
      await savePreferences(next, ownerUid);
      if (patch.songCacheLimitBytes !== undefined) {
        void mediaCache.setSongCacheLimit(normalizeSongCacheLimitBytes(next.songCacheLimitBytes));
      }
      if (patch.showCachedSongsFolder !== undefined) {
        void mediaCache.syncShowCachedSongsFolderPreference(Boolean(next.showCachedSongsFolder));
      }
    },
    [getAccountOwnerKey]
  );

  useEffect(() => {
    const limit = normalizeSongCacheLimitBytes(preferences.songCacheLimitBytes);
    void mediaCache.setSongCacheLimit(limit);
  }, [preferences.songCacheLimitBytes]);

  const applyEqPreset = useCallback(
    async (presetName: string) => {
      const bands = EQ_PRESETS[presetName];
      if (!bands) return;
      await updatePreferences({
        eqEnabled: true,
        eqMode: 'manual',
        eqPreset: presetName,
        eqBands: migrateLegacyEqBands(bands),
      });
    },
    [updatePreferences]
  );

  const triggerQuickSearch = useCallback((q: string) => {
    setQuickSearchQuery(q);
    setActiveSection('search');
  }, []);

  const registerYouTubeController = useCallback((ctrl: YouTubeController | null) => {
    ytControllerRef.current = ctrl;
  }, []);

  const handleYouTubeState = useCallback(
    (playing: boolean) => {
      setIsPlaying(playing);
      if (playing) {
        setIsResolvingPlayback(false);
        setPlayerError(null);
        const attemptId = playbackAttemptRef.current;
        const timing = playbackTimingRef.current;
        if (
          timing &&
          timing.attemptId === attemptId &&
          !timing.firstPlayingLogged &&
          timing.resolvedMs !== null
        ) {
          timing.firstPlayingLogged = true;
          const now = performance.now();
          console.log('[PlaybackTiming] First "playing" event:', {
            trackId: timing.trackId,
            videoId: timing.videoId,
            title: timing.title,
            resolvedToPlayingMs: Math.round(now - timing.resolvedMs),
            firstAudioDataToPlayingMs:
              timing.firstByteMs !== null ? Math.round(now - timing.firstByteMs) : null,
            tapToPlayingMs: Math.round(now - timing.tapMs),
            cacheUsed: timing.cacheStatus !== 'none',
            cacheOrigin: timing.cacheStatus,
          });
        }
        confirmYoutubePlaybackStarted(attemptId);
      }
    },
    [confirmYoutubePlaybackStarted]
  );

  const handleYouTubeBuffering = useCallback((buffering: boolean) => {
    setIsBuffering(buffering);
  }, []);

  const handleYouTubeTime = useCallback((cur: number, dur: number) => {
    setCurrentTime(cur);
    if (dur > 0) setDuration(dur);
  }, []);

  const handleYouTubeEnded = useCallback(() => {
    if (sleepTimerEndOfTrackRef.current) {
      pauseAllEnginesForSleep();
      setSleepTimerEndOfTrackState(false);
      sleepTimerEndOfTrackRef.current = false;
      pushToast('Sleep timer finished — playback paused.', 'info');
      return;
    }
    nextTrack();
  }, [nextTrack, pauseAllEnginesForSleep, pushToast]);

  const handleYouTubeError = useCallback(
    (msg: string) => {
      failedSourceIdsRef.current.add('youtube_iframe');
      if (resolvedSourceRef.current?.sourceId === 'youtube_iframe') {
        stopAudioEngineAndNative();
        spotifyPlayer.pause().catch(() => {});
        try {
          ytControllerRef.current?.pause();
        } catch {
          // Ignore
        }
        setActivePlaybackEngine('audio');
        activePlaybackEngineRef.current = 'audio';
        resolvedSourceRef.current = null;
        setResolvedSource(null);
        setActiveAudioInfo(null);
        setIsPlaying(false);
        setIsBuffering(false);
        setIsResolvingPlayback(false);
        setPlayerError('Could not play this track');
        pushToast('Could not play this track', 'error');
        console.log('[PlaybackSource] YouTube IFrame playback failed — playing nothing:', {
          trackId: currentTrackRef.current?.id || null,
          videoId: currentTrackRef.current?.videoId || null,
          error: msg,
        });
        return;
      }
      void triggerRuntimeFallback(msg);
    },
    [pushToast, stopAudioEngineAndNative, triggerRuntimeFallback]
  );

  // Synchronous account-switch cleanup: stops playback, cancels pending requests, clears previous account memory
  const resetAccountSessionState = useCallback((prevUid: string | null) => {
    // 1. Flush any remaining active listening stats strictly to the previous UID before clearing refs
    const prevCleanUid = normalizeVerifiedUid(prevUid);
    if (prevCleanUid && sessionTrackRef.current && pendingStatsSecRef.current > 0) {
      const trackToFlush = sessionTrackRef.current;
      const deltaToFlush = pendingStatsSecRef.current;
      pendingStatsSecRef.current = 0;
      recordActivePlaybackDelta(trackToFlush, deltaToFlush, false, prevCleanUid).catch(() => {});
    } else {
      pendingStatsSecRef.current = 0;
    }

    // 2. Bump session generation & playback attempt token to invalidate all stale async continuations
    clearYoutubePlaybackWatchdog();
    clearYtmStreamUrlCache();
    accountSessionGenRef.current += 1;
    playbackAttemptRef.current += 1;
    ytPlaybackConfirmedAttemptRef.current = 0;
    ytFallbackInFlightAttemptRef.current = 0;
    ytUsedCachedUrlAttemptRef.current = 0;
    ytCacheRetriedAttemptRef.current = 0;
    playbackTimingRef.current = null;
    resolvedSourceRef.current = null;
    setResolvedSource(null);

    // 3. Suspend and abort all in-flight download tasks for the previous account before switching
    if (prevCleanUid && downloadQueueRef.current.length > 0) {
      const suspendedQueue = downloadQueueRef.current.map((item) =>
        item.status === 'downloading'
          ? {
              ...item,
              status: 'paused' as const,
              receivedBytes: 0,
              progressPct: 0,
              speedBytesPerSec: 0,
              etaSeconds: null,
              updatedAt: Date.now(),
            }
          : item
      );
      saveDownloadQueueState(suspendedQueue, prevCleanUid).catch(() => {});
    }
    accountAbortControllerRef.current?.abort();
    accountAbortControllerRef.current = null;
    homeFeedAbortRef.current?.abort();
    homeFeedAbortRef.current = null;
    paletteAbortRef.current?.abort();
    paletteAbortRef.current = null;
    for (const [trackId, ctrl] of downloadAbortControllersRef.current.entries()) {
      downloadActionIntentRef.current.set(trackId, 'account_switch');
      ctrl.abort();
    }
    downloadAbortControllersRef.current.clear();
    downloadActionIntentRef.current.clear();
    partialDownloadBuffersRef.current.clear();
    activeDownloadIdsRef.current.clear();

    // 4. Stop all playback engines immediately
    stopAudioEngineAndNative();
    spotifyPlayer.pause().catch(() => {});
    spotifyPlayer.disconnect();
    try {
      ytControllerRef.current?.pause();
    } catch {
      // Ignore
    }

    // 5. Clear all previous-account refs
    hydratedUidRef.current = null;
    activeSessionSecRef.current = 0;
    sessionPlayCountedRef.current = false;
    sessionScrobbledRef.current = false;
    playSessionIdRef.current = '';
    sessionTrackRef.current = null;
    resolvedCandidatesRef.current = [];
    failedSourceIdsRef.current = new Set();
    isFailingOverRef.current = false;
    spotifySessionTokenRef.current = null;
    spotifyStatusRef.current = null;
    listenBrainzStatusRef.current = null;
    lastFmStatusRef.current = null;
    ytmPlaylistInFlightRef.current.clear();
    ytmAutoSyncAttemptKeyRef.current = '';
    ytmProfileGenRef.current += 1;
    ytmLibraryPageInFlightRef.current = { liked: false, history: false };
    sleepTimerEndOfTrackRef.current = false;

    // 6. Clear all previous-account personal state from memory (keeping shared device preferences intact)
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setIsBuffering(false);
    setIsResolvingPlayback(false);
    setCurrentTime(0);
    setDuration(0);
    setPlayerError(null);
    setActiveAudioInfo(null);
    setSourceResolutionAttempts([]);
    setAvailableStreamCandidates([]);
    setActiveOfficialVideoCandidate(null);
    setOfficialVideoModal(null);
    setLyrics(null);
    setLyricsLoading(false);
    setTrackLyricsSource('auto');
    setNowPlayingOpen(false);
    setAiOverlayOpen(false);
    pushedAiHistoryRef.current = false;
    setAiMessages([]);
    setAiDraftPrompt('');
    setSelectedPlaylistId(null);
    setSleepTimerMinutes(null);
    setSleepTimerEndsAt(null);
    setSleepTimerEndOfTrackState(false);

    setPlaylists([]);
    setLikedTracks([]);
    setSavedAlbums([]);
    setFavoriteArtists([]);
    setHistory([]);
    setListeningStats(EMPTY_LISTENING_STATS);
    setRecentSearches([]);
    setLocalFiles([]);
    setNativeLocalTracks([]);
    setNativeAudioScanning(false);
    setNativeAudioPermissionGranted(null);
    setOfflineFiles([]);
    setDownloadProgress({});
    setDownloadQueue([]);
    downloadQueueRef.current = [];
    setOfflineSubscribedPlaylistIds([]);
    offlineSubscribedPlaylistIdsRef.current = [];
    setStorageStats({
      localCount: 0,
      offlineCount: 0,
      totalBytes: 0,
      audioBytes: 0,
      offlineAudioBytes: 0,
      localAudioBytes: 0,
      artworkBytes: 0,
      lyricsBytes: 0,
    });
    setLegacyRecovery(null);

    setYtMusicStatus(null);
    setYtMusicConnecting(false);
    setYtMusicSyncing(false);
    setYtMusicLibrary(null);
    setYtmPlaylistDetailsByKey({});
    setLoadingRemotePlaylistId(null);
    setLoadingMorePlaylistId(null);
    setLoadingMoreLiked(false);
    setLoadingMoreHistory(false);
    setRemotePlaylistErrors({});
    setSessionExpiredNotice(null);

    setSpotifySessionToken(null);
    setSpotifyStatus(null);
    setSpotifyConnecting(false);
    setSpotifySyncing(false);
    setSpotifyLibrary(null);
    setSpotifyPlaylists([]);

    setListenBrainzStatus(null);
    setLastFmStatus(null);
    setLastFmConnecting(false);
    setDiscordStatus(null);
    setDiscordConnecting(false);

    // Strip account-scoped preference fields while preserving shared device settings (theme, accent, EQ, appIcon)
    setPreferences((prev) => preserveDeviceAppIcon(stripAccountScopedPreferences(prev)));
  }, []);

  // Sync Spotify Library (Playlists + Saved Songs + Saved Albums)
  const syncSpotifyLibrary = useCallback(
    async (silent = false) => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      const signal = accountAbortControllerRef.current?.signal;
      if (!reqUid) return;
      setSpotifySyncing(true);
      try {
        const res = await fetch('/api/spotify/sync', {
          method: 'POST',
          headers: await buildIntegrationHeaders(),
          credentials: 'include',
          signal,
        });
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        if (res.status === 401) {
          const errBody = (await res.json().catch(() => ({}))) as { expired?: boolean; error?: string };
          if (!isActiveAccountSession(reqUid, reqGen)) return;
          if (errBody.expired) {
            spotifySessionTokenRef.current = null;
            setSpotifySessionToken(null);
            setSpotifyPlaylists([]);
            setSpotifyLibrary(null);
            await saveAccountIntegrationCache(reqUid, {
              spotifySessionId: null,
              spotifyLibrary: null,
            }).catch(() => {});
            setSpotifyStatus((prev) =>
              prev
                ? {
                    ...prev,
                    connected: false,
                    expired: true,
                    profile: null,
                    reason: 'Spotify session expired. Reconnect to sync.',
                  }
                : null
            );
            if (!silent) {
              pushToast(errBody.error || 'Spotify session expired. Please reconnect.', 'info');
            }
          }
          return;
        }
        if (!res.ok) {
          if (!silent) {
            pushToast('Unable to synchronize Spotify library right now.', 'error');
          }
          return;
        }

        const lib = (await res.json()) as SpotifyLibrarySync;
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        setSpotifyLibrary(lib);
        if (Array.isArray(lib.playlists)) {
          setSpotifyPlaylists(lib.playlists);
        }
        await saveAccountIntegrationCache(reqUid, {
          spotifySessionId: spotifySessionTokenRef.current,
          spotifyLibrary: lib,
        }).catch(() => {});

        if (!silent) {
          pushToast(
            `Synced ${lib.playlists.length} playlists and ${lib.savedTracks.length} saved songs from Spotify.`,
            'success'
          );
        }
      } catch (err) {
        if (!isAbortError(err) && !silent && isActiveAccountSession(reqUid, reqGen)) {
          pushToast('Unable to synchronize Spotify library right now.', 'error');
        }
      } finally {
        if (isActiveAccountSession(reqUid, reqGen)) {
          setSpotifySyncing(false);
        }
      }
    },
    [buildIntegrationHeaders, getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  // Optional Official Spotify OAuth Management
  const refreshSpotifyStatus = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    if (!reqUid) return;
    try {
      const headers = await buildIntegrationHeaders();
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      const res = await fetch('/api/spotify/status', { headers, credentials: 'include', signal });
      if (!res.ok || !isActiveAccountSession(reqUid, reqGen)) return;
      const status = (await res.json()) as SpotifyConnectionStatus;
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      setSpotifyStatus(status);
      spotifyStatusRef.current = status;

      if (status.connected) {
        await syncSpotifyLibrary(true);
      } else {
        setSpotifyPlaylists([]);
        if (status.expired) {
          spotifySessionTokenRef.current = null;
          setSpotifySessionToken(null);
          setSpotifyLibrary(null);
          await saveAccountIntegrationCache(reqUid, {
            spotifySessionId: null,
            spotifyLibrary: null,
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore transient/aborted status check errors
    }
  }, [buildIntegrationHeaders, getAccountOwnerKey, isActiveAccountSession, syncSpotifyLibrary]);

  // ListenBrainz, Last.fm & Discord status refresh
  const refreshIntegrationsStatus = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    if (!reqUid) return;
    try {
      const headers = await buildIntegrationHeaders();
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      const [lbRes, lfmRes, dcRes] = await Promise.all([
        fetch('/api/integrations/listenbrainz/status', { headers, credentials: 'include', signal }),
        fetch('/api/integrations/lastfm/status', { headers, credentials: 'include', signal }),
        fetch('/api/integrations/discord/status', { headers, credentials: 'include', signal }),
      ]);
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      if (lbRes.ok) {
        const lb = (await lbRes.json()) as ListenBrainzConnectionStatus;
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        setListenBrainzStatus(lb);
        if (!lb.connected && prefsRef.current.listenBrainzEnabled) {
          updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
        }
      }
      if (lfmRes.ok) {
        const lfm = (await lfmRes.json()) as LastFmConnectionStatus;
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        setLastFmStatus(lfm);
        if (!lfm.connected && prefsRef.current.lastFmEnabled) {
          updatePreferences({ lastFmEnabled: false, lastFmUsername: '' }).catch(() => {});
        }
      }
      if (dcRes.ok) {
        const dc = (await dcRes.json()) as DiscordConnectionStatus;
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        setDiscordStatus(dc);
      }
    } catch {
      // Non-fatal or aborted integration status refresh
    }
  }, [buildIntegrationHeaders, getAccountOwnerKey, isActiveAccountSession, updatePreferences]);

  // Backend-isolated YouTube Music Account & Profile-Scoped Library Status
  const refreshYtMusicStatus = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    if (!reqUid) {
      setYtMusicStatus(null);
      return;
    }
    try {
      const status = await getYtmStatus({ signal });
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      setYtMusicStatus(status);
      if (status.connected) {
        setSessionExpiredNotice(null);
        const profileId = status.activeProfile?.id || 'default';
        const cachedProfileLib = await loadYtmLibraryCache(reqUid, profileId);
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        if (cachedProfileLib) {
          setYtMusicLibrary((prev) => {
            if (prev && prev.syncedAt >= cachedProfileLib.syncedAt && prev.activeProfile?.id === cachedProfileLib.activeProfile?.id) {
              return prev;
            }
            return cachedProfileLib;
          });
        }
      } else {
        setYtMusicLibrary(null);
        setYtmPlaylistDetailsByKey({});
        setRemotePlaylistErrors({});
        if (status.expired && status.error) {
          setSessionExpiredNotice(status.error);
        }
      }
    } catch (err) {
      if (isAbortError(err)) return;
    }
  }, [getAccountOwnerKey, isActiveAccountSession]);

  const applyYouTubeMusicLibrary = useCallback((lib: YouTubeMusicLibrarySync) => {
    setYtMusicLibrary(lib);

    // Prune stale errors for playlists that disappeared remotely without touching local playlists
    const validRemoteIds = new Set(
      (lib.playlists || []).map((p) => p.id).filter(Boolean)
    );
    setRemotePlaylistErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [key, val] of Object.entries(prev)) {
        if (validRemoteIds.has(key)) next[key] = val;
      }
      return next;
    });

    if (lib.recommendations?.length || lib.mixes?.length) {
      setHomeFeed((prev) => {
        if (!prev) return prev;
        const existingRecIds = new Set(prev.recommended.map((t) => t.id));
        const mergedRecs = [
          ...lib.recommendations.filter((t) => !existingRecIds.has(t.id)),
          ...prev.recommended,
        ].slice(0, 24);
        const existingMixIds = new Set(prev.dailyMixes.map((m) => m.id));
        const mergedMixes = [
          ...lib.mixes.filter((m) => !existingMixIds.has(m.id)),
          ...prev.dailyMixes,
        ].slice(0, 10);
        return {
          ...prev,
          recommended: mergedRecs,
          dailyMixes: mergedMixes,
        };
      });
    }
  }, []);

  const syncYtMusicLibrary = useCallback(
    async (silent = false) => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      const reqProfileGen = ytmProfileGenRef.current;
      const signal = accountAbortControllerRef.current?.signal;
      if (!reqUid) return;
      setYtMusicSyncing(true);
      try {
        if (!silent) {
          setYtmPlaylistDetailsByKey({});
          setRemotePlaylistErrors({});
          await clearYtmPlaylistDetailCachesForAccount(reqUid).catch(() => {});
        }
        const lib = await syncYtmLibraryOnDevice({ signal });
        if (!isActiveAccountSession(reqUid, reqGen) || reqProfileGen !== ytmProfileGenRef.current) {
          return;
        }
        await refreshYtMusicStatus();
        if (!isActiveAccountSession(reqUid, reqGen) || reqProfileGen !== ytmProfileGenRef.current) {
          return;
        }
        applyYouTubeMusicLibrary(lib);
        const profileId = lib.activeProfile?.id || 'default';
        await saveYtmLibraryCache(reqUid, profileId, lib).catch(() => {});

        if (!silent && isActiveAccountSession(reqUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
          const plCount = lib.playlists?.length || 0;
          pushToast(
            plCount > 0
              ? `Synchronized YouTube Music library (${plCount} ${plCount === 1 ? 'playlist' : 'playlists'}).`
              : 'Synchronized YouTube Music library.',
            'success'
          );
        }
      } catch (err: any) {
        if (
          !isAbortError(err) &&
          !silent &&
          isActiveAccountSession(reqUid, reqGen) &&
          reqProfileGen === ytmProfileGenRef.current
        ) {
          pushToast(
            err?.message || 'Connect YouTube Music first to synchronize.',
            'info'
          );
        }
      } finally {
        if (isActiveAccountSession(reqUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
          setYtMusicSyncing(false);
        }
      }
    },
    [applyYouTubeMusicLibrary, getAccountOwnerKey, isActiveAccountSession, pushToast, refreshYtMusicStatus]
  );

  // Combine local playlists + isolated read-only YouTube Music playlists (deduplicated by stable ID)
  const combinedPlaylists = useMemo<Playlist[]>(() => {
    const verifiedUid = normalizeVerifiedUid(user?.uid) || '';
    const merged: Playlist[] = [];
    const seenIds = new Set<string>();
    const seenRemoteIds = new Set<string>();

    for (const localPl of playlists) {
      if (!localPl?.id || seenIds.has(localPl.id)) continue;
      seenIds.add(localPl.id);
      merged.push({
        ...localPl,
        source: localPl.source || 'local',
      });
    }

    if (
      verifiedUid &&
      activeYtmLibraryForProfile &&
      Array.isArray(activeYtmLibraryForProfile.playlists) &&
      activeYtmLibraryForProfile.playlists.length > 0
    ) {
      const activeProfileScope =
        ytMusicStatus?.activeProfile?.id ||
        activeYtmLibraryForProfile.activeProfile?.id ||
        'default';

      for (const remotePl of activeYtmLibraryForProfile.playlists) {
        const remoteId = String(remotePl?.playlistId || '').trim();
        const stableId = String(remotePl?.id || (remoteId ? `ytm_lib_pl_${remoteId}` : '')).trim();
        if (!remoteId || !stableId) continue;
        if (seenIds.has(stableId) || seenRemoteIds.has(remoteId)) continue;
        seenIds.add(stableId);
        seenRemoteIds.add(remoteId);

        const detailCacheKey = `${verifiedUid}:${activeProfileScope}:${remoteId}`;
        const hydrated = ytmPlaylistDetailsByKey[detailCacheKey];
        const tracks = (hydrated?.tracks || (Array.isArray(remotePl.tracks) ? remotePl.tracks : [])).map(
          ensureTrackPreservesVideoId
        );
        const trackCount =
          hydrated
            ? Math.max(hydrated.trackCount, tracks.length, typeof remotePl.trackCount === 'number' ? remotePl.trackCount : 0)
            : typeof remotePl.trackCount === 'number'
            ? remotePl.trackCount
            : tracks.length;

        merged.push({
          id: stableId,
          name: hydrated?.title || remotePl.title,
          description:
            hydrated?.description ||
            remotePl.description ||
            remotePl.subtitle ||
            'YouTube Music Playlist',
          ownerName:
            hydrated?.ownerName ||
            remotePl.ownerName ||
            activeYtmLibraryForProfile.activeProfile?.name ||
            'YouTube Music',
          trackCount,
          artwork: hydrated?.artwork || remotePl.artwork || tracks[0]?.artwork || '',
          tracks,
          createdAt: activeYtmLibraryForProfile.syncedAt || Date.now(),
          updatedAt: activeYtmLibraryForProfile.syncedAt || Date.now(),
          source: 'youtube_music',
          remotePlaylistId: remoteId,
          readOnly: true,
          ownerUid: verifiedUid,
          ytProfileId: remotePl.ytProfileId || activeProfileScope,
          privacy: remotePl.privacy || 'unknown',
          tracksLoaded: Boolean(hydrated),
          hasMore: Boolean(hydrated?.hasMore && hydrated?.nextContinuation),
          nextContinuation: hydrated?.nextContinuation ?? null,
          truncated: Boolean(hydrated?.truncated),
          incompleteReason: hydrated?.incompleteReason,
        });
      }
    }

    return merged;
  }, [playlists, user?.uid, ytMusicStatus?.activeProfile?.id, activeYtmLibraryForProfile, ytmPlaylistDetailsByKey]);

  const loadRemotePlaylistTracks = useCallback(
    async (playlistId: string, forceRefresh = false) => {
      const verifiedUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      const reqProfileGen = ytmProfileGenRef.current;
      const signal = accountAbortControllerRef.current?.signal;
      if (!verifiedUid || !playlistId) return;

      const target = combinedPlaylists.find(
        (p) =>
          p.source === 'youtube_music' &&
          (p.id === playlistId || p.remotePlaylistId === playlistId)
      );
      const remoteId = target?.remotePlaylistId || playlistId.replace(/^ytm_lib_pl_/, '');
      if (!remoteId) return;

      const activeProfileScope =
        target?.ytProfileId ||
        ytMusicStatus?.activeProfile?.id ||
        ytMusicLibrary?.activeProfile?.id ||
        'default';
      const detailCacheKey = `${verifiedUid}:${activeProfileScope}:${remoteId}`;
      const stableId = target?.id || playlistId;

      if (!forceRefresh && ytmPlaylistDetailsRef.current[detailCacheKey]) {
        return;
      }
      if (ytmPlaylistInFlightRef.current.has(detailCacheKey)) {
        return;
      }

      ytmPlaylistInFlightRef.current.add(detailCacheKey);
      setLoadingRemotePlaylistId(stableId);
      setRemotePlaylistErrors((prev) => {
        if (!prev[stableId]) return prev;
        const next = { ...prev };
        delete next[stableId];
        return next;
      });

      try {
        // Hydrate from device-local IndexedDB cache scoped to (verifiedUid, activeProfileScope, remoteId)
        if (!forceRefresh) {
          const cachedDetail = await loadYtmPlaylistDetailCache(
            verifiedUid,
            activeProfileScope,
            remoteId
          ).catch(() => null);
          if (
            cachedDetail &&
            isActiveAccountSession(verifiedUid, reqGen) &&
            reqProfileGen === ytmProfileGenRef.current
          ) {
            setYtmPlaylistDetailsByKey((prev) => ({
              ...prev,
              [detailCacheKey]: {
                ...cachedDetail,
                tracks: (cachedDetail.tracks || []).map(ensureTrackPreservesVideoId),
              },
            }));
            return;
          }
        }

        const rawDetail = await getYtmPlaylistDetails(remoteId, {
          limit: 150,
          forceRefresh,
          signal,
        });
        // Preserve videoId across all loaded remote playlist tracks
        const detail: YouTubeMusicPlaylistDetail = {
          ...rawDetail,
          tracks: (rawDetail.tracks || []).map(ensureTrackPreservesVideoId),
        };
        // Guard against stale async completion after account/profile switch
        if (
          !isActiveAccountSession(verifiedUid, reqGen) ||
          reqProfileGen !== ytmProfileGenRef.current
        ) {
          return;
        }
        setYtmPlaylistDetailsByKey((prev) => ({
          ...prev,
          [detailCacheKey]: detail,
        }));
        await saveYtmPlaylistDetailCache(
          verifiedUid,
          activeProfileScope,
          remoteId,
          detail
        ).catch(() => {});
      } catch (err: any) {
        if (
          isAbortError(err) ||
          !isActiveAccountSession(verifiedUid, reqGen) ||
          reqProfileGen !== ytmProfileGenRef.current
        ) {
          return;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load tracks for this YouTube Music playlist.';
        setRemotePlaylistErrors((prev) => ({
          ...prev,
          [stableId]: msg,
        }));
      } finally {
        ytmPlaylistInFlightRef.current.delete(detailCacheKey);
        if (isActiveAccountSession(verifiedUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
          setLoadingRemotePlaylistId((curr) => (curr === stableId ? null : curr));
        }
      }
    },
    [combinedPlaylists, getAccountOwnerKey, isActiveAccountSession, ytMusicLibrary?.activeProfile?.id, ytMusicStatus?.activeProfile?.id]
  );

  const loadMoreRemotePlaylistTracks = useCallback(
    async (playlistId: string) => {
      const verifiedUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      const reqProfileGen = ytmProfileGenRef.current;
      const signal = accountAbortControllerRef.current?.signal;
      if (!verifiedUid || !playlistId) return;

      const target = combinedPlaylists.find(
        (p) =>
          p.source === 'youtube_music' &&
          (p.id === playlistId || p.remotePlaylistId === playlistId)
      );
      const remoteId = target?.remotePlaylistId || playlistId.replace(/^ytm_lib_pl_/, '');
      if (!remoteId) return;

      const activeProfileScope =
        target?.ytProfileId ||
        ytMusicStatus?.activeProfile?.id ||
        ytMusicLibrary?.activeProfile?.id ||
        'default';
      const detailCacheKey = `${verifiedUid}:${activeProfileScope}:${remoteId}`;
      const stableId = target?.id || playlistId;
      const existing = ytmPlaylistDetailsRef.current[detailCacheKey];
      const nextContinuation = existing?.nextContinuation;
      if (!existing || !nextContinuation) return;

      const flightKey = `${detailCacheKey}:more`;
      if (ytmPlaylistInFlightRef.current.has(flightKey)) return;

      ytmPlaylistInFlightRef.current.add(flightKey);
      setLoadingMorePlaylistId(stableId);
      try {
        const nextPage = await getYtmPlaylistDetails(remoteId, {
          limit: 150,
          continuation: nextContinuation,
          signal,
        });
        if (
          !isActiveAccountSession(verifiedUid, reqGen) ||
          reqProfileGen !== ytmProfileGenRef.current
        ) {
          return;
        }
        const mergedTracks = mergeUniqueTracks(existing.tracks, nextPage.tracks).map(
          ensureTrackPreservesVideoId
        );
        const addedCount = mergedTracks.length - existing.tracks.length;
        const nextHasMore =
          addedCount > 0 &&
          Boolean(nextPage.hasMore && nextPage.nextContinuation) &&
          nextPage.nextContinuation !== nextContinuation;
        const mergedDetail: YouTubeMusicPlaylistDetail = {
          ...existing,
          tracks: mergedTracks,
          trackCount: Math.max(existing.trackCount, mergedTracks.length),
          hasMore: nextHasMore,
          nextContinuation: nextHasMore ? nextPage.nextContinuation : null,
          truncated: nextHasMore || Boolean(nextPage.incompleteReason),
          incompleteReason:
            addedCount === 0 && nextPage.hasMore
              ? 'No additional unique tracks were returned by YouTube Music.'
              : nextPage.incompleteReason,
        };
        setYtmPlaylistDetailsByKey((prev) => ({
          ...prev,
          [detailCacheKey]: mergedDetail,
        }));
        await saveYtmPlaylistDetailCache(
          verifiedUid,
          activeProfileScope,
          remoteId,
          mergedDetail
        ).catch(() => {});
      } catch (err: any) {
        if (
          !isAbortError(err) &&
          isActiveAccountSession(verifiedUid, reqGen) &&
          reqProfileGen === ytmProfileGenRef.current
        ) {
          pushToast(
            err instanceof Error ? err.message : 'Unable to load more playlist tracks right now.',
            'info'
          );
        }
      } finally {
        ytmPlaylistInFlightRef.current.delete(flightKey);
        if (isActiveAccountSession(verifiedUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
          setLoadingMorePlaylistId((curr) => (curr === stableId ? null : curr));
        }
      }
    },
    [
      combinedPlaylists,
      getAccountOwnerKey,
      isActiveAccountSession,
      pushToast,
      ytMusicLibrary?.activeProfile?.id,
      ytMusicStatus?.activeProfile?.id,
    ]
  );

  const loadMoreYtmLikedTracks = useCallback(async () => {
    const verifiedUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const reqProfileGen = ytmProfileGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    const currentLib = activeYtmLibraryForProfile;
    const continuation = currentLib?.likedPagination?.nextContinuation;
    if (!verifiedUid || !currentLib || !continuation) return;
    if (ytmLibraryPageInFlightRef.current.liked) return;

    ytmLibraryPageInFlightRef.current.liked = true;
    setLoadingMoreLiked(true);
    try {
      const page = await getYtmLibraryPage('liked', continuation, { limit: 150, signal });
      if (
        !isActiveAccountSession(verifiedUid, reqGen) ||
        reqProfileGen !== ytmProfileGenRef.current
      ) {
        return;
      }
      const mergedLiked = mergeUniqueTracks(currentLib.likedTracks || [], page.tracks);
      const addedCount = mergedLiked.length - (currentLib.likedTracks?.length || 0);
      const nextHasMore =
        addedCount > 0 &&
        Boolean(page.hasMore && page.nextContinuation) &&
        page.nextContinuation !== continuation;
      const updatedLib: YouTubeMusicLibrarySync = {
        ...currentLib,
        likedTracks: mergedLiked,
        likedPagination: {
          hasMore: nextHasMore,
          nextContinuation: nextHasMore ? page.nextContinuation : null,
          incompleteReason:
            addedCount === 0 && page.hasMore
              ? 'No additional unique liked songs were returned by YouTube Music.'
              : page.incompleteReason,
        },
      };
      setYtMusicLibrary(updatedLib);
      const profileId = updatedLib.activeProfile?.id || ytMusicStatus?.activeProfile?.id || 'default';
      await saveYtmLibraryCache(verifiedUid, profileId, updatedLib).catch(() => {});
    } catch (err: any) {
      if (
        !isAbortError(err) &&
        isActiveAccountSession(verifiedUid, reqGen) &&
        reqProfileGen === ytmProfileGenRef.current
      ) {
        pushToast(
          err instanceof Error ? err.message : 'Unable to load more liked songs right now.',
          'info'
        );
      }
    } finally {
      ytmLibraryPageInFlightRef.current.liked = false;
      if (isActiveAccountSession(verifiedUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
        setLoadingMoreLiked(false);
      }
    }
  }, [
    activeYtmLibraryForProfile,
    getAccountOwnerKey,
    isActiveAccountSession,
    pushToast,
    ytMusicStatus?.activeProfile?.id,
  ]);

  const loadMoreYtmHistoryTracks = useCallback(async () => {
    const verifiedUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const reqProfileGen = ytmProfileGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    const currentLib = activeYtmLibraryForProfile;
    const continuation = currentLib?.historyPagination?.nextContinuation;
    if (!verifiedUid || !currentLib || !continuation) return;
    if (ytmLibraryPageInFlightRef.current.history) return;

    ytmLibraryPageInFlightRef.current.history = true;
    setLoadingMoreHistory(true);
    try {
      const page = await getYtmLibraryPage('history', continuation, { limit: 60, signal });
      if (
        !isActiveAccountSession(verifiedUid, reqGen) ||
        reqProfileGen !== ytmProfileGenRef.current
      ) {
        return;
      }
      const knownMusicIds = buildKnownMusicTrackIds({
        likedTracks,
        playlists,
        ytLikedTracks: currentLib.likedTracks,
      });
      const musicOnlyPageTracks = filterMusicOnlyTracks(page.tracks, 'history', {
        knownMusicIds,
      });
      const mergedHist = mergeUniqueTracks(currentLib.historyTracks || [], musicOnlyPageTracks);
      const addedCount = mergedHist.length - (currentLib.historyTracks?.length || 0);
      const nextHasMore =
        Boolean(page.hasMore && page.nextContinuation) &&
        page.nextContinuation !== continuation;
      const updatedLib: YouTubeMusicLibrarySync = {
        ...currentLib,
        historyTracks: mergedHist,
        historyPagination: {
          hasMore: nextHasMore,
          nextContinuation: nextHasMore ? page.nextContinuation : null,
          incompleteReason:
            addedCount === 0 && nextHasMore
              ? 'Filtered out non-music videos on this page. Load more to check older music history.'
              : page.incompleteReason,
        },
      };
      setYtMusicLibrary(updatedLib);
      const profileId = updatedLib.activeProfile?.id || ytMusicStatus?.activeProfile?.id || 'default';
      await saveYtmLibraryCache(verifiedUid, profileId, updatedLib).catch(() => {});
    } catch (err: any) {
      if (
        !isAbortError(err) &&
        isActiveAccountSession(verifiedUid, reqGen) &&
        reqProfileGen === ytmProfileGenRef.current
      ) {
        pushToast(
          err instanceof Error ? err.message : 'Unable to load more listening history right now.',
          'info'
        );
      }
    } finally {
      ytmLibraryPageInFlightRef.current.history = false;
      if (isActiveAccountSession(verifiedUid, reqGen) && reqProfileGen === ytmProfileGenRef.current) {
        setLoadingMoreHistory(false);
      }
    }
  }, [
    activeYtmLibraryForProfile,
    getAccountOwnerKey,
    isActiveAccountSession,
    likedTracks,
    playlists,
    pushToast,
    ytMusicStatus?.activeProfile?.id,
  ]);

  // Per-account device-local isolation whenever the verified Firebase Auth UID changes (or signs out)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const prevUid = activeUidRef.current;
    const verifiedUid = normalizeVerifiedUid(user?.uid);

    // Always clear previous account state, stop playback, and cancel pending requests on any account change
    if (prevUid !== verifiedUid || !verifiedUid) {
      resetAccountSessionState(prevUid);
    }

    activeUidRef.current = verifiedUid;

    if (!verifiedUid) {
      return;
    }

    const sessionController = new AbortController();
    accountAbortControllerRef.current = sessionController;
    const sessionGen = accountSessionGenRef.current;

    (async () => {
      try {
        await preserveLegacyDataInRecoveryVault().catch(() => null);
        const [
          mergedPrefs,
          userPlaylists,
          userLiked,
          userAlbums,
          userArtists,
          userHistory,
          userStats,
          userSearches,
          userQueue,
          userLocalFiles,
          userOfflineFiles,
          userStorageStats,
          cachedIntegrations,
          legacySummary,
          persistedDownloadQueue,
          persistedOfflinePlIds,
          persistedNativeLocalTracks,
        ] = await Promise.all([
          loadPreferences(verifiedUid),
          loadPlaylists(verifiedUid),
          loadLikedTracks(verifiedUid),
          loadSavedAlbums(verifiedUid),
          loadFavoriteArtists(verifiedUid),
          loadHistory(verifiedUid),
          loadListeningStats(verifiedUid),
          loadRecentSearches(verifiedUid),
          loadQueueState(verifiedUid),
          listAudioFiles('local', verifiedUid),
          listAudioFiles('offline', verifiedUid),
          getStorageStats(verifiedUid),
          loadAccountIntegrationCache(verifiedUid),
          inspectLegacyRecoveryArchive(verifiedUid),
          loadDownloadQueueState(verifiedUid),
          loadOfflineSubscribedPlaylistIds(verifiedUid),
          loadNativeLocalTracks(verifiedUid),
        ]);

        if (cancelled || !isActiveAccountSession(verifiedUid, sessionGen)) return;

        // Hydrate strictly this account's device-local library & state (never overwrite device-level appIcon)
        const hydratedPrefs = preserveDeviceAppIcon(mergedPrefs);
        setPreferences(hydratedPrefs);
        try {
          localStorage.setItem('wc_theme', hydratedPrefs.theme);
          localStorage.setItem('wc_accent', hydratedPrefs.accentColor);
        } catch {}
        setPlaylists(userPlaylists);
        setLikedTracks(userLiked);
        setSavedAlbums(userAlbums);
        setFavoriteArtists(userArtists);
        setHistory(userHistory);
        setListeningStats(userStats);
        setRecentSearches(userSearches);
        setNativeLocalTracks(persistedNativeLocalTracks);
        const hydratedLocals = userLocalFiles
          .map((record) =>
            record.artworkDataUrl
              ? {
                  ...record,
                  track: {
                    ...record.track,
                    artwork: record.artworkDataUrl,
                  },
                }
              : record
          )
          .sort((a, b) => b.addedAt - a.addedAt);
        setLocalFiles(hydratedLocals);

        const validOfflines: StoredAudioFile[] = [];
        for (const record of userOfflineFiles) {
          const check = validateStoredAudioAssociation(record);
          if (!check.valid) {
            await deleteAudioFile(record.id, verifiedUid).catch(() => {});
            continue;
          }
          validOfflines.push(record);
        }
        if (cancelled || !isActiveAccountSession(verifiedUid, sessionGen)) return;

        const hydratedOfflines = validOfflines
          .map((record) =>
            record.artworkDataUrl
              ? {
                  ...record,
                  track: {
                    ...record.track,
                    artwork: record.artworkDataUrl,
                  },
                }
              : record
          )
          .sort((a, b) => b.addedAt - a.addedAt);
        setOfflineFiles(hydratedOfflines);
        setStorageStats(
          validOfflines.length !== userOfflineFiles.length
            ? await getStorageStats(verifiedUid)
            : userStorageStats
        );
        setLegacyRecovery(legacySummary);
        setDownloadQueue(persistedDownloadQueue);
        downloadQueueRef.current = persistedDownloadQueue;
        setOfflineSubscribedPlaylistIds(persistedOfflinePlIds);
        offlineSubscribedPlaylistIdsRef.current = persistedOfflinePlIds;
        if (persistedDownloadQueue.some((item) => item.status === 'queued')) {
          window.setTimeout(() => {
            if (isActiveAccountSession(verifiedUid, sessionGen)) {
              processDownloadQueue();
            }
          }, 150);
        }

        if (userQueue && Array.isArray(userQueue.queue) && userQueue.queue.length > 0) {
          setQueue(userQueue.queue);
          const safeIdx = Math.min(Math.max(0, userQueue.currentIndex), userQueue.queue.length - 1);
          setCurrentIndex(safeIdx);
          setVolumeState(userQueue.volume ?? 0.85);
          audioEngine.setVolume(userQueue.volume ?? 0.85);
          setShuffle(Boolean(userQueue.shuffle));
          setRepeatMode(userQueue.repeatMode || 'off');
          if (typeof userQueue.autoplay === 'boolean') {
            setAutoplay(userQueue.autoplay);
          }
          setPlaybackSpeedState(userQueue.playbackSpeed || 1);
          audioEngine.setPlaybackSpeed(userQueue.playbackSpeed || 1);
        }

        // Mark UID hydrated so debounced queue persistence only writes for this verified account
        hydratedUidRef.current = verifiedUid;

        const nextSpToken =
          typeof cachedIntegrations.spotifySessionId === 'string'
            ? cachedIntegrations.spotifySessionId
            : null;
        spotifySessionTokenRef.current = nextSpToken;
        setSpotifySessionToken(nextSpToken);

        const cachedSpLib = (cachedIntegrations.spotifyLibrary as SpotifyLibrarySync | undefined) || null;
        setSpotifyLibrary(cachedSpLib);
        setSpotifyPlaylists(cachedSpLib?.playlists || []);

        const preferredYtmProfileId =
          cachedIntegrations.lastYtProfileId || mergedPrefs.ytMusicSelectedPageId || 'default';
        const cachedYtmLib = await loadYtmLibraryCache(verifiedUid, preferredYtmProfileId);
        if (cancelled || !isActiveAccountSession(verifiedUid, sessionGen)) return;
        if (cachedYtmLib) {
          applyYouTubeMusicLibrary(cachedYtmLib);
        }

        // Check URL callback flags if user returned in the same browser tab
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          const spFlag = url.searchParams.get('spotify_auth');
          const lfmFlag = url.searchParams.get('lastfm_auth');
          const dcFlag = url.searchParams.get('discord_auth');
          const msgFlag = url.searchParams.get('message');
          let touched = false;
          if (spFlag) {
            url.searchParams.delete('spotify_auth');
            url.searchParams.delete('message');
            touched = true;
            if (spFlag === 'ok') {
              pushToast('Connected to Spotify.', 'success');
            } else {
              pushToast(msgFlag || 'Spotify sign-in did not complete.', 'info');
            }
          }
          if (lfmFlag) {
            url.searchParams.delete('lastfm_auth');
            url.searchParams.delete('message');
            touched = true;
            if (lfmFlag === 'ok') {
              pushToast('Connected to Last.fm.', 'success');
            } else {
              pushToast(msgFlag || 'Last.fm sign-in did not complete.', 'info');
            }
          }
          if (dcFlag) {
            url.searchParams.delete('discord_auth');
            url.searchParams.delete('message');
            touched = true;
            if (dcFlag === 'ok') {
              pushToast('Connected to Discord.', 'success');
            } else {
              pushToast(msgFlag || 'Discord connection did not complete.', 'info');
            }
          }
          if (touched) {
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          }
        }

        await Promise.all([
          refreshSpotifyStatus(),
          refreshYtMusicStatus(),
          refreshIntegrationsStatus(),
          refreshHomeFeed(),
        ]);
      } catch {
        // Ignore transient hydration issues
      }
    })();

    return () => {
      cancelled = true;
      sessionController.abort();
    };
  }, [
    authReady,
    user?.uid,
    resetAccountSessionState,
    isActiveAccountSession,
    applyYouTubeMusicLibrary,
    refreshSpotifyStatus,
    refreshYtMusicStatus,
    refreshIntegrationsStatus,
    refreshHomeFeed,
    pushToast,
  ]);

  // Auto-sync connected accounts cleanly when YouTube Music connects, reloads with outdated schema, or switches profile
  useEffect(() => {
    const uid = user?.uid || '';
    const connected = Boolean(ytMusicStatus?.connected);
    if (!uid || !connected) {
      ytmAutoSyncAttemptKeyRef.current = '';
      return;
    }
    if (prefsRef.current.ytMusicLibrarySyncEnabled === false) return;

    const activeProfId = ytMusicStatus?.activeProfile?.id || 'default';
    const profileMismatch = Boolean(
      ytMusicStatus?.activeProfile?.id &&
        ytMusicLibrary?.activeProfile?.id &&
        ytMusicStatus.activeProfile.id !== ytMusicLibrary.activeProfile.id
    );
    const needsSchemaRefresh = Boolean(ytMusicLibrary && ytMusicLibrary.schemaVersion !== 4);
    const stale =
      !ytMusicLibrary ||
      needsSchemaRefresh ||
      profileMismatch ||
      Date.now() - ytMusicLibrary.syncedAt > 15 * 60 * 1000;

    const attemptKey = `${uid}:${activeProfId}:${ytMusicLibrary?.syncedAt || 0}`;
    if (stale && !ytMusicSyncing && ytmAutoSyncAttemptKeyRef.current !== attemptKey) {
      ytmAutoSyncAttemptKeyRef.current = attemptKey;
      syncYtMusicLibrary(true).catch(() => {});
    }
  }, [
    user?.uid,
    ytMusicStatus?.connected,
    ytMusicStatus?.activeProfile?.id,
    ytMusicLibrary,
    ytMusicSyncing,
    syncYtMusicLibrary,
  ]);

  // Listen for OAuth popup postMessage completions (Spotify, Last.fm, Discord)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }
      const ownerUid = getAccountOwnerKey();
      if (!ownerUid) {
        return;
      }

      if (event.data?.type === 'SPOTIFY_AUTH_SUCCESS') {
        const token = typeof event.data.sessionToken === 'string' ? event.data.sessionToken : null;
        if (token) {
          spotifySessionTokenRef.current = token;
          setSpotifySessionToken(token);
          spotifyPlayer.setSessionToken(token);
          saveAccountIntegrationCache(ownerUid, { spotifySessionId: token }).catch(() => {});
        }
        setSpotifyConnecting(false);
        refreshSpotifyStatus().catch(() => {});
        pushToast(
          event.data.profile?.isPremium
            ? `Connected to Spotify Premium as ${event.data.profile.displayName}.`
            : `Connected to Spotify as ${event.data.profile?.displayName || 'Listener'}.`,
          'success'
        );
      } else if (event.data?.type === 'SPOTIFY_AUTH_ERROR') {
        setSpotifyConnecting(false);
        pushToast(event.data.error || 'Could not connect to Spotify.', 'error');
      } else if (event.data?.type === 'LASTFM_AUTH_SUCCESS') {
        setLastFmConnecting(false);
        const username = typeof event.data.username === 'string' ? event.data.username : 'Last.fm';
        setLastFmStatus({ configured: true, connected: true, username });
        updatePreferences({ lastFmEnabled: true, lastFmUsername: username }).catch(() => {});
        refreshIntegrationsStatus().catch(() => {});
        pushToast(`Connected Last.fm as ${username}.`, 'success');
      } else if (event.data?.type === 'LASTFM_AUTH_ERROR') {
        setLastFmConnecting(false);
        pushToast(event.data.error || 'Could not sign in to Last.fm.', 'error');
      } else if (event.data?.type === 'DISCORD_AUTH_SUCCESS') {
        setDiscordConnecting(false);
        refreshIntegrationsStatus().catch(() => {});
        const label =
          event.data.profile?.globalName || event.data.profile?.username || 'Discord account';
        pushToast(`Connected Discord as ${label}.`, 'success');
      } else if (event.data?.type === 'DISCORD_AUTH_ERROR') {
        setDiscordConnecting(false);
        pushToast(event.data.error || 'Could not connect Discord.', 'error');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [
    getAccountOwnerKey,
    refreshSpotifyStatus,
    refreshIntegrationsStatus,
    updatePreferences,
    pushToast,
  ]);

  // Audio Source Registry & Management Actions
  const refreshAudioSources = useCallback(async (forceRefresh = false) => {
    const reqGen = accountSessionGenRef.current;
    const reqUid = activeUidRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    setAudioSourcesLoading(true);
    try {
      const p = prefsRef.current;
      const headers = await buildIntegrationHeaders(true);
      if (accountSessionGenRef.current !== reqGen || activeUidRef.current !== reqUid) return;
      const res = await fetch('/api/sources/registry', {
        method: 'POST',
        headers,
        credentials: 'include',
        signal,
        body: JSON.stringify({
          sourceOrder: p.audioSourceOrder,
          disabledSources: p.disabledAudioSources,
          customAddons: p.customAudioAddons || [],
          webdavSources: p.webdavSources || [],
          smbSources: p.smbSources || [],
          refresh: forceRefresh,
          localTrackCount: localFilesRef.current.length,
        }),
      });
      if (accountSessionGenRef.current !== reqGen || activeUidRef.current !== reqUid) return;
      if (res.ok) {
        const json = (await res.json()) as { sources?: AudioSourceDescriptor[] };
        if (
          accountSessionGenRef.current === reqGen &&
          activeUidRef.current === reqUid &&
          Array.isArray(json.sources)
        ) {
          setAudioSources(json.sources);
        }
      }
    } catch {
      // Ignore transient refresh failure or abort
    } finally {
      if (accountSessionGenRef.current === reqGen && activeUidRef.current === reqUid) {
        setAudioSourcesLoading(false);
      }
    }
  }, [buildIntegrationHeaders]);

  const connectSpotify = useCallback(async () => {
    if (!userRef.current) {
      setAuthModalOpen(true);
      return;
    }
    setSpotifyConnecting(true);
    try {
      const res = await fetch('/api/spotify/auth/url', {
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        url?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.url) {
        setSpotifyConnecting(false);
        pushToast(
          data?.error || 'Spotify developer client ID is not configured for this environment.',
          'info'
        );
        return;
      }
      const popup = window.open(data.url, 'wavechord_spotify_oauth', 'width=520,height=720');
      if (!popup) {
        setSpotifyConnecting(false);
        pushToast('Please allow popups to connect your Spotify account.', 'error');
      }
    } catch {
      setSpotifyConnecting(false);
      pushToast('Unable to initiate Spotify login right now.', 'error');
    }
  }, [buildIntegrationHeaders, pushToast]);

  const disconnectSpotify = useCallback(async () => {
    try {
      await fetch('/api/spotify/disconnect', {
        method: 'POST',
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
    } catch {
      // Ignore network issue on disconnect
    }
    spotifyPlayer.disconnect();
    spotifySessionTokenRef.current = null;
    setSpotifySessionToken(null);
    spotifyStatusRef.current = null;
    setSpotifyPlaylists([]);
    setSpotifyLibrary(null);
    const ownerKey = getAccountOwnerKey();
    if (ownerKey) {
      await saveAccountIntegrationCache(ownerKey, {
        spotifySessionId: null,
        spotifyLibrary: null,
      }).catch(() => {});
    }
    await refreshSpotifyStatus();
    await refreshAudioSources(true);
    pushToast('Disconnected Spotify account.', 'info');
  }, [buildIntegrationHeaders, getAccountOwnerKey, refreshSpotifyStatus, refreshAudioSources, pushToast]);

  const loadSpotifyPlaylistTracks = useCallback(
    async (playlistId: string): Promise<Track[]> => {
      const cached = spotifyLibrary?.playlists.find((p) => p.id === playlistId);
      if (cached && cached.tracks.length > 0) {
        return cached.tracks;
      }
      const res = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlistId)}`, {
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { tracks?: Track[] };
      const tracks = Array.isArray(data.tracks) ? data.tracks : [];
      if (tracks.length > 0) {
        setSpotifyLibrary((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            playlists: prev.playlists.map((p) =>
              p.id === playlistId ? { ...p, tracks, tracksLoaded: true } : p
            ),
          };
        });
      }
      return tracks;
    },
    [buildIntegrationHeaders, spotifyLibrary]
  );

  const loadSpotifySavedTracks = useCallback(async (): Promise<Track[]> => {
    if (spotifyLibrary?.savedTracks && spotifyLibrary.savedTracks.length > 0) {
      return spotifyLibrary.savedTracks;
    }
    const res = await fetch('/api/spotify/saved-tracks', {
      headers: await buildIntegrationHeaders(),
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: Track[] };
    const tracks = Array.isArray(data.tracks) ? data.tracks : [];
    if (tracks.length > 0) {
      setSpotifyLibrary((prev) => (prev ? { ...prev, savedTracks: tracks } : prev));
    }
    return tracks;
  }, [buildIntegrationHeaders, spotifyLibrary]);

  const importPlaylistToLibrary = useCallback(
    async (name: string, description: string, tracks: Track[], artwork?: string): Promise<Playlist> => {
      const now = Date.now();
      const ownerUid = getAccountOwnerKey();
      const gen = accountSessionGenRef.current;
      // Preserve extracted videoId on playlists imported into Library
      const normalizedTracks = tracks.slice(0, 100).map(ensureTrackPreservesVideoId);
      const playlist: Playlist = {
        id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim().slice(0, 120) || 'Imported Playlist',
        description: description.trim().slice(0, 500),
        artwork: artwork || normalizedTracks[0]?.artwork,
        tracks: normalizedTracks,
        trackCount: normalizedTracks.length,
        createdAt: now,
        updatedAt: now,
        source: 'local',
        ownerUid: ownerUid || undefined,
      };
      if (ownerUid) {
        await savePlaylist(playlist, ownerUid);
        if (isActiveAccountSession(ownerUid, gen)) {
          setPlaylists((prev) => [playlist, ...prev]);
        }
      }
      pushToast(`Imported "${playlist.name}" (${playlist.tracks.length} tracks) to Library.`, 'success');
      return playlist;
    },
    [getAccountOwnerKey, isActiveAccountSession, pushToast]
  );

  const connectListenBrainz = useCallback(
    async (token: string): Promise<{ ok: boolean; message: string }> => {
      if (!userRef.current) {
        return { ok: false, message: 'Sign in with your Google account first.' };
      }
      const clean = token.trim();
      if (!clean) {
        return { ok: false, message: 'Enter your ListenBrainz user token.' };
      }
      try {
        const res = await fetch('/api/integrations/listenbrainz/validate', {
          method: 'POST',
          headers: await buildIntegrationHeaders(true),
          credentials: 'include',
          body: JSON.stringify({ token: clean }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          valid?: boolean;
          username?: string;
          message?: string;
        };
        if (res.ok && data.valid) {
          const username = data.username || 'ListenBrainz';
          setListenBrainzStatus({ connected: true, username });
          await updatePreferences({ listenBrainzEnabled: true, listenBrainzUsername: username });
          pushToast(data.message || `Connected to ListenBrainz as ${username}.`, 'success');
          return { ok: true, message: data.message || `Connected as ${username}` };
        }
        return { ok: false, message: data.message || 'Invalid ListenBrainz user token.' };
      } catch {
        return { ok: false, message: 'Unable to validate ListenBrainz token right now.' };
      }
    },
    [buildIntegrationHeaders, pushToast, updatePreferences]
  );

  const disconnectListenBrainz = useCallback(async () => {
    try {
      await fetch('/api/integrations/listenbrainz/disconnect', {
        method: 'POST',
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
    } catch {}
    setListenBrainzStatus({ connected: false });
    await updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' });
    pushToast('ListenBrainz disconnected.', 'info');
  }, [buildIntegrationHeaders, pushToast, updatePreferences]);

  const connectLastFm = useCallback(async () => {
    if (!userRef.current) {
      setAuthModalOpen(true);
      return;
    }
    setLastFmConnecting(true);
    try {
      const res = await fetch('/api/integrations/lastfm/auth/url', {
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        url?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.url) {
        setLastFmConnecting(false);
        pushToast(
          data?.error || 'Last.fm API credentials are not configured on this server.',
          'info'
        );
        return;
      }
      const popup = window.open(data.url, 'wavechord_lastfm_oauth', 'width=520,height=680');
      if (!popup) {
        setLastFmConnecting(false);
        pushToast('Please allow popups to sign in with Last.fm.', 'error');
      }
    } catch {
      setLastFmConnecting(false);
      pushToast('Unable to initiate Last.fm sign-in right now.', 'error');
    }
  }, [buildIntegrationHeaders, pushToast]);

  const disconnectLastFm = useCallback(async () => {
    try {
      await fetch('/api/integrations/lastfm/disconnect', {
        method: 'POST',
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
    } catch {}
    setLastFmStatus((prev) => ({
      configured: prev?.configured ?? false,
      connected: false,
      reason: prev?.reason,
    }));
    await updatePreferences({ lastFmEnabled: false, lastFmUsername: '' });
    pushToast('Disconnected Last.fm account.', 'info');
  }, [buildIntegrationHeaders, pushToast, updatePreferences]);

  const connectDiscord = useCallback(async () => {
    if (!userRef.current) {
      setAuthModalOpen(true);
      return;
    }
    setDiscordConnecting(true);
    try {
      const res = await fetch('/api/integrations/discord/auth/url', {
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        url?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.url) {
        setDiscordConnecting(false);
        pushToast(
          data?.error || 'Discord OAuth credentials are not configured on this server.',
          'info'
        );
        return;
      }
      const popup = window.open(data.url, 'wavechord_discord_oauth', 'width=520,height=720');
      if (!popup) {
        setDiscordConnecting(false);
        pushToast('Please allow popups to connect your Discord account.', 'error');
      }
    } catch {
      setDiscordConnecting(false);
      pushToast('Unable to start Discord OAuth sign-in right now.', 'error');
    }
  }, [buildIntegrationHeaders, pushToast]);

  const disconnectDiscord = useCallback(async () => {
    try {
      await fetch('/api/integrations/discord/disconnect', {
        method: 'POST',
        headers: await buildIntegrationHeaders(),
        credentials: 'include',
      });
    } catch {}
    setDiscordStatus((prev) => ({
      configured: prev?.configured ?? false,
      connected: false,
      profile: null,
      rpcSupportedInBrowser: false,
      rpcNotice: prev?.rpcNotice,
      reason: prev?.reason,
    }));
    await updatePreferences({ discordRichPresenceEnabled: false });
    pushToast('Disconnected Discord account.', 'info');
  }, [buildIntegrationHeaders, pushToast, updatePreferences]);

  const startYtMusicSignIn = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    if (!reqUid) {
      setAuthModalOpen(true);
      return;
    }
    const reqGen = accountSessionGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    setYtMusicConnecting(true);
    try {
      const loginPayload = await startYtmDeviceLogin({ signal });
      if (!isActiveAccountSession(reqUid, reqGen)) return;
      if (loginPayload.connected) {
        await refreshYtMusicStatus();
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        await syncYtMusicLibrary(false);
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        await refreshAudioSources(true);
        if (isActiveAccountSession(reqUid, reqGen)) {
          pushToast('Connected to YouTube Music.', 'success');
        }
      } else if (!loginPayload.ok) {
        pushToast(loginPayload.error || 'Unable to start YouTube Music login.', 'error');
      } else {
        await refreshYtMusicStatus();
      }
    } catch (err: any) {
      if (!isAbortError(err) && isActiveAccountSession(reqUid, reqGen)) {
        pushToast(err?.message || 'Unable to sign in to YouTube Music right now.', 'error');
      }
    } finally {
      if (isActiveAccountSession(reqUid, reqGen)) {
        setYtMusicConnecting(false);
      }
    }
  }, [
    getAccountOwnerKey,
    isActiveAccountSession,
    pushToast,
    refreshAudioSources,
    refreshYtMusicStatus,
    syncYtMusicLibrary,
  ]);

  const selectYtMusicProfile = useCallback(
    async (profileId?: string) => {
      const reqUid = getAccountOwnerKey();
      const reqGen = accountSessionGenRef.current;
      const signal = accountAbortControllerRef.current?.signal;
      if (!reqUid || !profileId) return;
      // Bump profile generation & abort any in-flight home feed so stale responses cannot bleed
      ytmProfileGenRef.current += 1;
      const nextProfileGen = ytmProfileGenRef.current;
      homeFeedAbortRef.current?.abort();
      ytmPlaylistInFlightRef.current.clear();
      ytmLibraryPageInFlightRef.current = { liked: false, history: false };
      try {
        const status = await selectYtmProfile(profileId, { signal });
        if (!isActiveAccountSession(reqUid, reqGen) || nextProfileGen !== ytmProfileGenRef.current) {
          return;
        }
        setYtMusicStatus(status);
        setYtMusicLibrary(null);
        setYtmPlaylistDetailsByKey({});
        setLoadingRemotePlaylistId(null);
        setLoadingMorePlaylistId(null);
        setLoadingMoreLiked(false);
        setLoadingMoreHistory(false);
        setRemotePlaylistErrors({});
        setSelectedPlaylistId((curr) => (curr && curr.startsWith('ytm_lib_pl_') ? null : curr));

        // Restore cached YTM data strictly scoped to (verifiedUid, selectedProfileId)
        const cachedProfileLib = await loadYtmLibraryCache(reqUid, profileId);
        if (!isActiveAccountSession(reqUid, reqGen) || nextProfileGen !== ytmProfileGenRef.current) {
          return;
        }
        if (cachedProfileLib) {
          applyYouTubeMusicLibrary(cachedProfileLib);
        }

        await updatePreferences({ ytMusicSelectedPageId: profileId });
        if (!isActiveAccountSession(reqUid, reqGen) || nextProfileGen !== ytmProfileGenRef.current) {
          return;
        }
        pushToast(
          `Listening as ${status.activeProfile?.name || 'selected profile'}.`,
          'success'
        );
        // Refresh profile-scoped recommendations & library cleanly
        refreshHomeFeed().catch(() => {});
        if (prefsRef.current.ytMusicLibrarySyncEnabled !== false) {
          syncYtMusicLibrary(true).catch(() => {});
        }
      } catch (err) {
        if (!isAbortError(err) && isActiveAccountSession(reqUid, reqGen) && nextProfileGen === ytmProfileGenRef.current) {
          pushToast('Unable to switch YouTube Music profile.', 'error');
        }
      }
    },
    [
      applyYouTubeMusicLibrary,
      getAccountOwnerKey,
      isActiveAccountSession,
      updatePreferences,
      pushToast,
      refreshHomeFeed,
      syncYtMusicLibrary,
    ]
  );

  const disconnectYtMusic = useCallback(async () => {
    const reqUid = getAccountOwnerKey();
    const reqGen = accountSessionGenRef.current;
    const signal = accountAbortControllerRef.current?.signal;
    ytmProfileGenRef.current += 1;
    homeFeedAbortRef.current?.abort();
    ytmPlaylistInFlightRef.current.clear();
    ytmLibraryPageInFlightRef.current = { liked: false, history: false };
    try {
      if (reqUid) {
        const nextStatus = await disconnectYtm({ signal });
        if (!isActiveAccountSession(reqUid, reqGen)) return;
        setYtMusicStatus(nextStatus);
      } else {
        setYtMusicStatus(null);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setYtMusicStatus({
        connected: false,
        authPending: false,
        deviceCode: null,
        activeProfile: null,
        availableProfiles: [],
        supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
      });
    }
    setSessionExpiredNotice(null);
    setYtMusicLibrary(null);
    setYtmPlaylistDetailsByKey({});
    setRemotePlaylistErrors({});
    setLoadingRemotePlaylistId(null);
    setLoadingMorePlaylistId(null);
    setLoadingMoreLiked(false);
    setLoadingMoreHistory(false);
    setSelectedPlaylistId((curr) => (curr && curr.startsWith('ytm_lib_pl_') ? null : curr));
    if (reqUid) {
      await clearYtmLibraryCachesForAccount(reqUid).catch(() => {});
    }
    refreshHomeFeed().catch(() => {});
    await refreshAudioSources(true);
    pushToast('Disconnected YouTube Music.', 'info');
  }, [getAccountOwnerKey, isActiveAccountSession, refreshAudioSources, refreshHomeFeed, pushToast]);

  const signInWithGoogle = useCallback(async () => {
    setAuthSigningIn(true);
    try {
      const signedInUser = await signInWithGoogleAccount();
      setSessionExpiredNotice(null);
      pushToast(
        `Signed in as ${signedInUser.displayName || signedInUser.email || 'Google Account'}.`,
        'success'
      );
    } catch (err: any) {
      const message = err?.message || 'Unable to sign in with Google right now.';
      pushToast(message, 'error');
      throw err;
    } finally {
      setAuthSigningIn(false);
    }
  }, [pushToast]);

  const logout = useCallback(async () => {
    const prevUid = activeUidRef.current || userRef.current?.uid || null;
    resetAccountSessionState(prevUid);
    activeUidRef.current = null;
    try {
      await signOutAppAccount();
    } catch {
      // Ensure local session clears even if signOut rejects transiently
    }
    pushToast('Signed out of WaveChord.', 'info');
  }, [pushToast, resetAccountSessionState]);

  // Synchronize Android Media3 / ExoPlayer & Web MediaSession bridge
  useEffect(() => {
    androidAudioBridge.init({
      onPlay: () => {
        if (!isPlaying) togglePlayPause();
      },
      onPause: () => {
        if (isPlaying) togglePlayPause();
      },
      onPreviousTrack: () => {
        prevTrack();
      },
      onNextTrack: () => {
        nextTrack();
      },
      onSeekTo: (sec) => {
        seekTo(sec);
      },
      onNativeTimeUpdate: (cur, dur) => {
        if (!nativeMedia3ActiveRef.current) return;
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
        if (cur > 0 && resolvedSourceRef.current?.provider === 'youtube') {
          confirmYoutubePlaybackStarted(playbackAttemptRef.current);
        }
        const activeTrack = currentTrackRef.current;
        if (
          activeTrack &&
          dur > 18 &&
          prefsRef.current.automixEnabled &&
          (prefsRef.current.bitPerfectMode || 'off') === 'off' &&
          !sleepTimerEndOfTrackRef.current &&
          repeatRef.current !== 'track' &&
          automixTriggeredTrackIdRef.current !== activeTrack.id &&
          activeTrackAnalysisRef.current
        ) {
          const plan = planAutomixTransition(
            activeTrackAnalysisRef.current,
            nextTrackAnalysisRef.current,
            prefsRef.current.crossfadeSeconds || 4
          );
          if (dur - cur <= plan.triggerAtRemainingSec) {
            automixTriggeredTrackIdRef.current = activeTrack.id;
            pendingAutomixTransitionRef.current = {
              crossfadeSeconds: plan.crossfadeDurationSec,
              startTime: plan.incomingStartSec,
            };
            nextTrackRef.current().catch(() => {});
          }
        }
      },
      onNativePlayStateChange: (playing) => {
        if (!nativeMedia3ActiveRef.current) return;
        setIsPlaying(playing);
        if (playing) {
          setIsBuffering(false);
          if (resolvedSourceRef.current?.provider === 'youtube') {
            confirmYoutubePlaybackStarted(playbackAttemptRef.current);
          }
        }
      },
      onNativeEnded: () => {
        if (!nativeMedia3ActiveRef.current) return;
        if (sleepTimerEndOfTrackRef.current) {
          pauseAllEnginesForSleep();
          setSleepTimerEndOfTrackState(false);
          sleepTimerEndOfTrackRef.current = false;
          pushToast('Sleep timer finished — playback paused.', 'info');
          return;
        }
        nextTrack();
      },
      onNativeError: (msg) => {
        if (!nativeMedia3ActiveRef.current) return;
        triggerRuntimeFallback(msg);
      },
    });
  }, [
    isPlaying,
    togglePlayPause,
    prevTrack,
    nextTrack,
    seekTo,
    pauseAllEnginesForSleep,
    pushToast,
    triggerRuntimeFallback,
    confirmYoutubePlaybackStarted,
  ]);

  useEffect(() => {
    androidAudioBridge.updateTrackMetadata(currentTrack, activeAudioInfo);
  }, [currentTrack, activeAudioInfo]);

  useEffect(() => {
    androidAudioBridge.updatePlaybackState(isPlaying);
  }, [isPlaying]);

  useEffect(() => {
    androidAudioBridge.updatePositionState(currentTime, duration, playbackSpeed);
  }, [currentTime, duration, playbackSpeed]);

  useEffect(() => {
    if (queue.length > 0 && currentIndex >= 0) {
      androidAudioBridge.syncQueueWithNative(queue, currentIndex);
    }
  }, [queue, currentIndex]);

  useEffect(() => {
    refreshAudioSources(false);
  }, [
    preferences.audioSourceOrder,
    preferences.disabledAudioSources,
    preferences.customAudioAddons,
    preferences.webdavSources,
    preferences.smbSources,
    localFiles.length,
    refreshAudioSources,
  ]);

  const addCustomAddon = useCallback(
    async (addon: CustomAddonConfig) => {
      const existing = prefsRef.current.customAudioAddons || [];
      const filtered = existing.filter((a) => a.id !== addon.id);
      const nextAddons = [...filtered, addon];
      const currentOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== 'youtube_music'
      );
      const nextOrder = currentOrder.includes(addon.id)
        ? [...currentOrder, 'youtube_music']
        : ['local', addon.id, ...currentOrder.filter((id) => id !== 'local'), 'youtube_music'];
      await updatePreferences({
        customAudioAddons: nextAddons,
        audioSourceOrder: nextOrder,
      });
      pushToast(`Saved addon "${addon.name}".`, 'success');
    },
    [updatePreferences, pushToast]
  );

  const removeCustomAddon = useCallback(
    async (addonId: string) => {
      const nextAddons = (prefsRef.current.customAudioAddons || []).filter((a) => a.id !== addonId);
      const nextOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== addonId
      );
      const nextDisabled = (prefsRef.current.disabledAudioSources || []).filter((id) => id !== addonId);
      await updatePreferences({
        customAudioAddons: nextAddons,
        audioSourceOrder: nextOrder,
        disabledAudioSources: nextDisabled,
      });
      pushToast('Removed audio addon.', 'info');
    },
    [updatePreferences, pushToast]
  );

  const addWebDavSource = useCallback(
    async (source: WebDavSourceConfig) => {
      const existing = prefsRef.current.webdavSources || [];
      const nextList = [...existing.filter((w) => w.id !== source.id), source];
      const currentOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== 'youtube_music'
      );
      const nextOrder = currentOrder.includes(source.id)
        ? [...currentOrder, 'youtube_music']
        : ['local', source.id, ...currentOrder.filter((id) => id !== 'local'), 'youtube_music'];
      await updatePreferences({
        webdavSources: nextList,
        audioSourceOrder: nextOrder,
      });
      pushToast(`Saved WebDAV server "${source.name}".`, 'success');
    },
    [updatePreferences, pushToast]
  );

  const removeWebDavSource = useCallback(
    async (sourceId: string) => {
      const nextList = (prefsRef.current.webdavSources || []).filter((w) => w.id !== sourceId);
      const nextOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== sourceId
      );
      const nextDisabled = (prefsRef.current.disabledAudioSources || []).filter((id) => id !== sourceId);
      await updatePreferences({
        webdavSources: nextList,
        audioSourceOrder: nextOrder,
        disabledAudioSources: nextDisabled,
      });
      pushToast('Removed WebDAV server.', 'info');
    },
    [updatePreferences, pushToast]
  );

  const addSmbSource = useCallback(
    async (source: SmbSourceConfig) => {
      const existing = prefsRef.current.smbSources || [];
      const nextList = [...existing.filter((s) => s.id !== source.id), source];
      const currentOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== 'youtube_music'
      );
      const nextOrder = currentOrder.includes(source.id)
        ? [...currentOrder, 'youtube_music']
        : ['local', source.id, ...currentOrder.filter((id) => id !== 'local'), 'youtube_music'];
      await updatePreferences({
        smbSources: nextList,
        audioSourceOrder: nextOrder,
      });
      pushToast(`Saved SMB share "${source.name}".`, 'success');
    },
    [updatePreferences, pushToast]
  );

  const removeSmbSource = useCallback(
    async (sourceId: string) => {
      const nextList = (prefsRef.current.smbSources || []).filter((s) => s.id !== sourceId);
      const nextOrder = (prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER).filter(
        (id) => id !== sourceId
      );
      const nextDisabled = (prefsRef.current.disabledAudioSources || []).filter((id) => id !== sourceId);
      await updatePreferences({
        smbSources: nextList,
        audioSourceOrder: nextOrder,
        disabledAudioSources: nextDisabled,
      });
      pushToast('Removed SMB share.', 'info');
    },
    [updatePreferences, pushToast]
  );

  const restoreDefaultAudioSourceOrder = useCallback(async () => {
    const customIds = (prefsRef.current.customAudioAddons || []).map((a) => a.id);
    const webdavIds = (prefsRef.current.webdavSources || []).map((w) => w.id);
    const smbIds = (prefsRef.current.smbSources || []).map((s) => s.id);
    const nextOrder = [
      'local',
      ...customIds,
      ...webdavIds,
      ...smbIds,
      'audius',
      'jamendo',
      'saavn',
      'youtube_music',
    ];
    await updatePreferences({
      audioSourceOrder: nextOrder,
      disabledAudioSources: [],
    });
    pushToast('Restored default audio source priority.', 'success');
  }, [updatePreferences, pushToast]);

  // Seamless quality / source switch while preserving exact playback position & track artwork
  const switchActiveStreamSource = useCallback(
    async (candidate: ResolvedStreamCandidate) => {
      const curIdx = indexRef.current;
      const cur = currentTrackRef.current;
      if (!cur || curIdx < 0) return;

      const resumePosition = Math.max(
        audioEngine.getAccurateCurrentTime(),
        spotifyPlayer.getAccurateCurrentTime(),
        currentTimeRef.current || 0
      );
      const wasPlaying = isPlaying;

      try {
        if (candidate.track.provider === 'spotify' && candidate.track.playbackRef.startsWith('spotify:track:')) {
          stopAudioEngineAndNative();
          await spotifyPlayer.playUri(candidate.track.playbackRef, resumePosition);
        } else {
          spotifyPlayer.pause().catch(() => {});
          await playResolvedAudioUrl(cur, candidate.track.playbackRef, {
            isBlob: false,
            startTime: resumePosition,
            crossfadeSeconds: 0,
            autoplay: wasPlaying,
          });
        }
        const merged: Track = {
          ...cur,
          provider: candidate.track.provider,
          playbackRef: candidate.track.playbackRef,
          downloadUrl: candidate.track.downloadUrl,
          sourceId: candidate.sourceId,
          sourceName: candidate.sourceName,
          videoId: cur.videoId || candidate.track.videoId,
          isrc: cur.isrc || candidate.track.isrc,
          audioInfo: candidate.audioInfo,
        };
        sessionTrackRef.current = merged;
        setActiveAudioInfo(candidate.audioInfo);
        setPlayerError(null);
        setQueue((prev) => prev.map((item, idx) => (idx === curIdx ? merged : item)));
        pushToast(`Switched stream to ${candidate.sourceName} (${candidate.audioInfo.codec}).`, 'success');
      } catch {
        pushToast(`Could not switch to ${candidate.sourceName}. Keeping current stream.`, 'error');
      }
    },
    [isPlaying, pushToast]
  );

  // Explicit user-initiated separate Official Video screen (never replaces Now Playing album artwork)
  const openOfficialVideoScreen = useCallback(
    (candidate?: OfficialVideoCandidate) => {
      const vid = candidate || activeOfficialVideoCandidate;
      const cur = currentTrackRef.current;
      if (!vid || !vid.videoId) {
        pushToast('No official music video is linked for this track.', 'info');
        return;
      }

      audioEngine.pause();
      if (nativeMedia3ActiveRef.current) {
        androidAudioBridge.pauseNative().catch(() => {});
      }
      spotifyPlayer.pause().catch(() => {});
      setIsPlaying(false);
      setOfficialVideoModal({
        videoId: vid.videoId,
        title: cur?.title || vid.title,
        artist: cur?.artist || vid.artist,
        duration: cur?.duration || vid.duration,
        artwork: cur?.artwork || vid.artwork,
      });
    },
    [activeOfficialVideoCandidate, pushToast]
  );

  const closeOfficialVideoScreen = useCallback(() => {
    try {
      ytControllerRef.current?.pause();
    } catch {
      // Ignore
    }
    ytControllerRef.current = null;
    setOfficialVideoModal(null);
  }, []);

  const playOfficialVideoMode = useCallback(async () => {
    openOfficialVideoScreen();
  }, [openOfficialVideoScreen]);

  const retryCurrentTrack = useCallback(async () => {
    const curIdx = indexRef.current;
    const q = queueRef.current;
    if (curIdx >= 0 && curIdx < q.length) {
      await startTrackAtIndex(curIdx, q);
    }
  }, [startTrackAtIndex]);

  const openAudioSourcesSettings = useCallback(() => {
    setNowPlayingOpen(false);
    setSettingsSubView('audioSources');
    setActiveSection('settings');
  }, []);

  const listenTogetherRole: 'host' | 'guest' | null = useMemo(() => {
    if (!listenTogetherSession || !user) return null;
    return listenTogetherSession.hostId === user.uid ? 'host' : 'guest';
  }, [listenTogetherSession, user]);

  // Subscribe to real Firestore Listen Together room updates
  useEffect(() => {
    if (!activeSessionCode || !user) {
      setListenTogetherSession(null);
      setListenTogetherParticipants([]);
      setListenTogetherSyncNote(null);
      return;
    }

    lastGuestSyncedKeyRef.current = '';
    lastHostBroadcastKeyRef.current = '';

    const unsub = subscribeListenTogetherSession(activeSessionCode, {
      onSession: (nextSession) => {
        if (!nextSession) {
          setListenTogetherError('Session no longer exists.');
          setActiveSessionCode(null);
          setListenTogetherSession(null);
          return;
        }
        if (nextSession.status === 'ended') {
          setListenTogetherSession(nextSession);
          setActiveSessionCode(null);
          setListenTogetherSyncNote('Session ended by host.');
          pushToast('Listen Together session ended.', 'info');
          return;
        }
        setListenTogetherSession(nextSession);
        setListenTogetherError(null);

        // Apply host playback updates ONLY when current user is a guest
        if (nextSession.hostId !== user.uid && nextSession.playback) {
          const remote = nextSession.playback;
          if (!isRemotePlaybackCompatible(remote)) {
            setListenTogetherSyncNote(
              'Host is playing a local audio file that is unavailable on remote devices.'
            );
            return;
          }
          setListenTogetherSyncNote(null);

          const syncKey = `${remote.trackId}:${remote.isPlaying}:${Math.round(remote.positionSeconds)}`;
          if (syncKey === lastGuestSyncedKeyRef.current) return;
          lastGuestSyncedKeyRef.current = syncKey;

          const currentCur = currentTrackRef.current;
          const elapsedSinceUpdate = remote.isPlaying
            ? Math.max(0, Math.min(10, (Date.now() - remote.updatedAtMs) / 1000))
            : 0;
          const targetPos = Math.max(0, remote.positionSeconds + elapsedSinceUpdate);

          isGuestSyncingRef.current = true;
          if (!currentCur || currentCur.id !== remote.trackId) {
            const syncTrack = playbackStateToTrack(remote);
            playTrack(syncTrack)
              .then(() => {
                if (targetPos > 2) {
                  seekTo(targetPos);
                }
                if (!remote.isPlaying) {
                  audioEngine.pause();
                  if (nativeMedia3ActiveRef.current) androidAudioBridge.pauseNative().catch(() => {});
                  ytControllerRef.current?.pause();
                  setIsPlaying(false);
                }
              })
              .catch(() => {
                setListenTogetherSyncNote('Unable to resolve host track on this device.');
              })
              .finally(() => {
                window.setTimeout(() => {
                  isGuestSyncingRef.current = false;
                }, 400);
              });
          } else {
            const drift = Math.abs((currentTimeRef.current || 0) - targetPos);
            if (drift > 2.5) {
              seekTo(targetPos);
            }
            if (remote.isPlaying && !audioEngine.isPlayingNative() && activePlaybackEngineRef.current === 'audio') {
              if (nativeMedia3ActiveRef.current) {
                androidAudioBridge.playNative().catch(() => {});
              } else {
                audioEngine.play().catch(() => {});
              }
            } else if (!remote.isPlaying) {
              audioEngine.pause();
              if (nativeMedia3ActiveRef.current) androidAudioBridge.pauseNative().catch(() => {});
              ytControllerRef.current?.pause();
            }
            window.setTimeout(() => {
              isGuestSyncingRef.current = false;
            }, 300);
          }
        }
      },
      onParticipants: (list) => {
        setListenTogetherParticipants(list);
      },
      onError: (msg) => {
        setListenTogetherError(msg);
      },
    });

    return () => {
      unsub();
    };
  }, [activeSessionCode, user, playTrack, seekTo, pushToast]);

  // Host: broadcast playback state on track / play-state / significant seek changes (debounced, never inside onSnapshot)
  useEffect(() => {
    const session = listenTogetherSessionRef.current;
    if (!activeSessionCode || !user || !session || session.status !== 'active') return;
    if (session.hostId !== user.uid || isGuestSyncingRef.current) return;

    const payload = buildSyncPlaybackPayload(currentTrack, isPlaying, currentTimeRef.current || 0);
    const key = payload
      ? `${payload.trackId}:${payload.isPlaying}:${Math.floor((currentTimeRef.current || 0) / 4)}`
      : 'empty';
    if (key === lastHostBroadcastKeyRef.current) return;

    const timer = window.setTimeout(() => {
      lastHostBroadcastKeyRef.current = key;
      updateSessionPlayback(user, activeSessionCode, payload).catch(() => {});
    }, 350);

    return () => window.clearTimeout(timer);
  }, [activeSessionCode, user, currentTrack?.id, isPlaying, Math.floor(currentTime / 5)]);

  const createListenTogetherRoom = useCallback(async () => {
    setListenTogetherBusy(true);
    setListenTogetherError(null);
    setListenTogetherSyncNote(null);
    try {
      const initialPlayback = buildSyncPlaybackPayload(
        currentTrackRef.current,
        isPlaying,
        currentTimeRef.current || 0
      );
      const created = await createListenTogetherSession(userRef.current, initialPlayback);
      setListenTogetherSession(created);
      setActiveSessionCode(created.sessionCode);
      pushToast(`Listen Together started (${created.sessionCode}).`, 'success');
      return created;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start session.';
      setListenTogetherError(msg);
      pushToast(msg, 'error');
      return null;
    } finally {
      setListenTogetherBusy(false);
    }
  }, [isPlaying, pushToast]);

  const openJoinPartySheet = useCallback((code?: string) => {
    setListenTogetherError(null);
    if (typeof code === 'string') {
      const extracted = extractInviteCodeFromInput(code);
      setPendingInviteCode(extracted);
      savePendingInviteToSession(extracted);
    }
    setActiveSection('settings');
    setSettingsSubView('listenTogether');
    setJoinPartySheetOpen(true);
  }, []);

  const dismissJoinPartySheet = useCallback(() => {
    setJoinPartySheetOpen(false);
    setPendingInviteCode(null);
    setListenTogetherError(null);
    clearPendingInviteStorage();
    clearInviteParamsFromBrowserUrl();
  }, []);

  const requestJoinAfterAuth = useCallback((rawCode: string) => {
    const clean = extractInviteCodeFromInput(rawCode);
    setPendingInviteCode(clean);
    savePendingInviteToSession(clean);
    try {
      window.sessionStorage.setItem(PENDING_LT_RESUME_KEY, '1');
    } catch {
      // Ignore storage restriction
    }
    setActiveSection('settings');
    setSettingsSubView('listenTogether');
    setAuthModalOpen(true);
  }, []);

  const inspectListenTogetherRoom = useCallback(async (rawCode: string) => {
    return inspectListenTogetherSession(userRef.current, rawCode);
  }, []);

  const joinListenTogetherRoom = useCallback(
    async (rawCode: string): Promise<boolean> => {
      setListenTogetherBusy(true);
      setListenTogetherError(null);
      setListenTogetherSyncNote(null);
      try {
        const previousCode = activeSessionCode || listenTogetherSessionRef.current?.sessionCode || null;
        const joined = await joinListenTogetherSession(userRef.current, rawCode);
        if (previousCode && previousCode !== joined.sessionCode && userRef.current) {
          leaveListenTogetherSession(userRef.current, previousCode).catch(() => {});
        }
        setListenTogetherSession(joined);
        setActiveSessionCode(joined.sessionCode);
        setJoinPartySheetOpen(false);
        setPendingInviteCode(null);
        clearPendingInviteStorage();
        clearInviteParamsFromBrowserUrl();
        pushToast(`Joined session ${joined.sessionCode}.`, 'success');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to join session.';
        setListenTogetherError(msg);
        pushToast(msg, 'error');
        return false;
      } finally {
        setListenTogetherBusy(false);
      }
    },
    [activeSessionCode, pushToast]
  );

  // Resume pending Listen Together invitation automatically after sign-in/verification completes
  useEffect(() => {
    if (!authReady) return;
    if (!authModalOpen && !user) {
      try {
        window.sessionStorage.removeItem(PENDING_LT_RESUME_KEY);
      } catch {}
      return;
    }
    if (!user || !user.emailVerified) return;

    let shouldAutoResume = false;
    try {
      shouldAutoResume = window.sessionStorage.getItem(PENDING_LT_RESUME_KEY) === '1';
    } catch {
      shouldAutoResume = false;
    }

    const stored = readPendingInviteFromSession();
    const targetCode = (pendingInviteCode || stored?.code || '').trim();

    if (shouldAutoResume && targetCode && !resumingPendingInviteRef.current) {
      resumingPendingInviteRef.current = true;
      try {
        window.sessionStorage.removeItem(PENDING_LT_RESUME_KEY);
      } catch {}
      setActiveSection('settings');
      setSettingsSubView('listenTogether');
      setPendingInviteCode(targetCode);
      joinListenTogetherRoom(targetCode)
        .then((ok) => {
          if (!ok) {
            setJoinPartySheetOpen(true);
          }
        })
        .finally(() => {
          resumingPendingInviteRef.current = false;
        });
    } else if (stored && stored.code && !activeSessionCode) {
      setActiveSection('settings');
      setSettingsSubView('listenTogether');
      setPendingInviteCode((prev) => prev ?? stored.code);
      setJoinPartySheetOpen(true);
    }
  }, [authReady, authModalOpen, user, pendingInviteCode, activeSessionCode, joinListenTogetherRoom]);

  const leaveListenTogetherRoom = useCallback(async () => {
    const code = activeSessionCode || listenTogetherSessionRef.current?.sessionCode;
    if (code && userRef.current) {
      await leaveListenTogetherSession(userRef.current, code);
    }
    setActiveSessionCode(null);
    setListenTogetherSession(null);
    setListenTogetherParticipants([]);
    setListenTogetherSyncNote(null);
    pushToast('Left Listen Together session.', 'info');
  }, [activeSessionCode, pushToast]);

  const endListenTogetherRoom = useCallback(async () => {
    const code = activeSessionCode || listenTogetherSessionRef.current?.sessionCode;
    if (!code) return;
    setListenTogetherBusy(true);
    try {
      await endListenTogetherSession(userRef.current, code);
      setActiveSessionCode(null);
      setListenTogetherSession(null);
      setListenTogetherParticipants([]);
      setListenTogetherSyncNote(null);
      pushToast('Ended Listen Together session.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to end session.';
      setListenTogetherError(msg);
      pushToast(msg, 'error');
    } finally {
      setListenTogetherBusy(false);
    }
  }, [activeSessionCode, pushToast]);

  const value = useMemo<WaveChordContextValue>(
    () => ({
      activeSection,
      setActiveSection,
      selectedPlaylistId,
      setSelectedPlaylistId,
      selectedAlbum,
      setSelectedAlbum,
      navigateToAlbum,
      selectedArtist,
      setSelectedArtist,
      navigateToArtist,
      selectedCategory,
      navigateToCategory,
      navigateBackFromCategory,
      exploreScrollTopRef,
      exploreCategories,
      exploreCategoriesLoading,
      refreshExploreCategories,
      nowPlayingOpen,
      setNowPlayingOpen,
      nowPlayingTab,
      setNowPlayingTab,
      authModalOpen,
      setAuthModalOpen,
      accountMenuOpen,
      setAccountMenuOpen,
      playlistModalTrack,
      setPlaylistModalTrack,
      quickSearchQuery,
      triggerQuickSearch,
      aiOverlayOpen,
      openAiOverlay,
      closeAiOverlay,
      aiMessages,
      setAiMessages,
      aiDraftPrompt,
      setAiDraftPrompt,
      clearAiConversation,
      user,
      authReady,
      authSigningIn,
      isGuestMode: !user,
      firebaseAvailable: isFirebaseConfigured,
      sessionExpiredNotice,
      clearSessionExpiredNotice,
      signInWithGoogle,
      logout,
      homeFeed,
      homeLoading,
      homeError,
      refreshHomeFeed,
      providerStatuses,
      audioSources,
      audioSourcesLoading,
      refreshAudioSources,
      addCustomAddon,
      removeCustomAddon,
      addWebDavSource,
      removeWebDavSource,
      addSmbSource,
      removeSmbSource,
      restoreDefaultAudioSourceOrder,
      activeAudioInfo,
      sourceResolutionAttempts,
      availableStreamCandidates,
      activeOfficialVideoCandidate,
      switchActiveStreamSource,
      officialVideoModal,
      openOfficialVideoScreen,
      closeOfficialVideoScreen,
      playOfficialVideoMode,
      retryCurrentTrack,
      settingsSubView,
      setSettingsSubView,
      openAudioSourcesSettings,
      publicAppOrigin,
      pendingInviteCode,
      setPendingInviteCode,
      joinPartySheetOpen,
      setJoinPartySheetOpen,
      openJoinPartySheet,
      dismissJoinPartySheet,
      requestJoinAfterAuth,
      inspectListenTogetherRoom,
      listenTogetherSession,
      listenTogetherParticipants,
      listenTogetherRole,
      listenTogetherBusy,
      listenTogetherError,
      listenTogetherSyncNote,
      createListenTogetherRoom,
      joinListenTogetherRoom,
      leaveListenTogetherRoom,
      endListenTogetherRoom,
      spotifyStatus,
      spotifyConnecting,
      spotifySyncing,
      spotifyPlaylists,
      spotifyLibrary,
      connectSpotify,
      disconnectSpotify,
      refreshSpotifyStatus,
      syncSpotifyLibrary,
      loadSpotifyPlaylistTracks,
      loadSpotifySavedTracks,
      importPlaylistToLibrary,
      listenBrainzStatus,
      lastFmStatus,
      discordStatus,
      discordConnecting,
      lastFmConnecting,
      refreshIntegrationsStatus,
      connectListenBrainz,
      disconnectListenBrainz,
      connectLastFm,
      disconnectLastFm,
      connectDiscord,
      disconnectDiscord,
      ytMusicStatus,
      ytMusicConnecting,
      ytMusicSyncing,
      ytMusicLibrary: activeYtmLibraryForProfile,
      startYtMusicSignIn,
      refreshYtMusicStatus,
      selectYtMusicProfile,
      disconnectYtMusic,
      syncYtMusicLibrary,
      activePlaybackEngine,
      setActivePlaybackEngine,
      queue,
      currentIndex,
      currentTrack,
      resolvedSource,
      isPlaying,
      isBuffering,
      isResolvingPlayback,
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
      playerError,
      playTrack,
      playQueueIndex,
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
      extendSleepTimer,
      addToQueue,
      addTracksToQueue,
      removeFromQueue,
      removeQueueIndices,
      reorderQueue,
      clearQueue,
      registerYouTubeController,
      youtubeAnchorRect,
      setYouTubeAnchorRect,
      handleYouTubeState,
      handleYouTubeBuffering,
      handleYouTubeTime,
      handleYouTubeEnded,
      handleYouTubeError,
      lyrics,
      lyricsLoading,
      trackLyricsSource,
      selectTrackLyricsSource,
      refreshTrackLyrics,
      importTrackLrc,
      likedTracks: combinedLikedTracks,
      isTrackLiked,
      toggleLikeTrack,
      savedAlbums: combinedSavedAlbums,
      isAlbumSaved,
      toggleSaveAlbum,
      favoriteArtists: combinedFavoriteArtists,
      isArtistFavorited,
      toggleFavoriteArtist,
      playlists: combinedPlaylists,
      loadingRemotePlaylistId,
      loadingMorePlaylistId,
      loadingMoreLiked,
      loadingMoreHistory,
      remotePlaylistErrors,
      loadRemotePlaylistTracks,
      loadMoreRemotePlaylistTracks,
      loadMoreYtmLikedTracks,
      loadMoreYtmHistoryTracks,
      createPlaylist,
      saveImportedPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      replacePlaylistTracks,
      history,
      combinedHistory,
      listeningStats,
      clearHistory,
      resetListeningStats,
      recentSearches,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      localFiles,
      nativeLocalTracks,
      nativeAudioScanning,
      nativeAudioPermissionGranted,
      offlineFiles,
      downloadProgress,
      downloadQueue,
      offlineSubscribedPlaylistIds,
      storageStats,
      requestStoragePersistence,
      importLocalAudioFiles,
      scanNativeLocalAudio,
      pickNativeLocalAudioFolder,
      removeNativeLocalTrack,
      downloadTrackForOffline,
      downloadPlaylistForOffline,
      downloadAlbumForOffline,
      pauseDownload,
      resumeDownload,
      cancelDownload,
      retryDownload,
      clearCompletedAndFailedDownloads,
      togglePlaylistOfflineSubscription,
      isPlaylistSubscribedForOffline,
      removeStoredAudio,
      clearOfflineDownloads,
      exportPlaylistsJson,
      importPlaylistsJson,
      restoreBackupData,
      legacyRecovery,
      recoverLegacyDeviceData,
      preferences,
      updatePreferences,
      applyEqPreset,
      toasts,
      pushToast,
    }),
    [
      activeSection,
      selectedPlaylistId,
      nowPlayingOpen,
      nowPlayingTab,
      authModalOpen,
      accountMenuOpen,
      playlistModalTrack,
      quickSearchQuery,
      triggerQuickSearch,
      aiOverlayOpen,
      openAiOverlay,
      closeAiOverlay,
      aiMessages,
      aiDraftPrompt,
      clearAiConversation,
      user,
      authReady,
      authSigningIn,
      sessionExpiredNotice,
      clearSessionExpiredNotice,
      signInWithGoogle,
      logout,
      homeFeed,
      homeLoading,
      homeError,
      refreshHomeFeed,
      providerStatuses,
      audioSources,
      audioSourcesLoading,
      refreshAudioSources,
      addCustomAddon,
      removeCustomAddon,
      addWebDavSource,
      removeWebDavSource,
      addSmbSource,
      removeSmbSource,
      restoreDefaultAudioSourceOrder,
      activeAudioInfo,
      sourceResolutionAttempts,
      availableStreamCandidates,
      activeOfficialVideoCandidate,
      switchActiveStreamSource,
      officialVideoModal,
      openOfficialVideoScreen,
      closeOfficialVideoScreen,
      playOfficialVideoMode,
      retryCurrentTrack,
      settingsSubView,
      openAudioSourcesSettings,
      publicAppOrigin,
      pendingInviteCode,
      joinPartySheetOpen,
      openJoinPartySheet,
      dismissJoinPartySheet,
      requestJoinAfterAuth,
      inspectListenTogetherRoom,
      listenTogetherSession,
      listenTogetherParticipants,
      listenTogetherRole,
      listenTogetherBusy,
      listenTogetherError,
      listenTogetherSyncNote,
      createListenTogetherRoom,
      joinListenTogetherRoom,
      leaveListenTogetherRoom,
      endListenTogetherRoom,
      spotifyStatus,
      spotifyConnecting,
      spotifySyncing,
      spotifyPlaylists,
      spotifyLibrary,
      connectSpotify,
      disconnectSpotify,
      refreshSpotifyStatus,
      syncSpotifyLibrary,
      loadSpotifyPlaylistTracks,
      loadSpotifySavedTracks,
      importPlaylistToLibrary,
      listenBrainzStatus,
      lastFmStatus,
      discordStatus,
      discordConnecting,
      lastFmConnecting,
      refreshIntegrationsStatus,
      connectListenBrainz,
      disconnectListenBrainz,
      connectLastFm,
      disconnectLastFm,
      connectDiscord,
      disconnectDiscord,
      ytMusicStatus,
      ytMusicConnecting,
      ytMusicSyncing,
      activeYtmLibraryForProfile,
      startYtMusicSignIn,
      refreshYtMusicStatus,
      selectYtMusicProfile,
      disconnectYtMusic,
      syncYtMusicLibrary,
      activePlaybackEngine,
      queue,
      currentIndex,
      currentTrack,
      resolvedSource,
      isPlaying,
      isBuffering,
      isResolvingPlayback,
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
      playerError,
      playTrack,
      playQueueIndex,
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
      extendSleepTimer,
      addToQueue,
      addTracksToQueue,
      removeFromQueue,
      removeQueueIndices,
      reorderQueue,
      clearQueue,
      registerYouTubeController,
      youtubeAnchorRect,
      handleYouTubeState,
      handleYouTubeBuffering,
      handleYouTubeTime,
      handleYouTubeEnded,
      handleYouTubeError,
      lyrics,
      lyricsLoading,
      trackLyricsSource,
      selectTrackLyricsSource,
      refreshTrackLyrics,
      importTrackLrc,
      combinedLikedTracks,
      isTrackLiked,
      toggleLikeTrack,
      combinedSavedAlbums,
      isAlbumSaved,
      toggleSaveAlbum,
      combinedFavoriteArtists,
      isArtistFavorited,
      toggleFavoriteArtist,
      combinedPlaylists,
      loadingRemotePlaylistId,
      loadingMorePlaylistId,
      loadingMoreLiked,
      loadingMoreHistory,
      remotePlaylistErrors,
      loadRemotePlaylistTracks,
      loadMoreRemotePlaylistTracks,
      loadMoreYtmLikedTracks,
      loadMoreYtmHistoryTracks,
      createPlaylist,
      saveImportedPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      replacePlaylistTracks,
      history,
      combinedHistory,
      listeningStats,
      clearHistory,
      resetListeningStats,
      recentSearches,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      localFiles,
      nativeLocalTracks,
      nativeAudioScanning,
      nativeAudioPermissionGranted,
      offlineFiles,
      downloadProgress,
      downloadQueue,
      offlineSubscribedPlaylistIds,
      storageStats,
      requestStoragePersistence,
      importLocalAudioFiles,
      scanNativeLocalAudio,
      pickNativeLocalAudioFolder,
      removeNativeLocalTrack,
      downloadTrackForOffline,
      downloadPlaylistForOffline,
      downloadAlbumForOffline,
      pauseDownload,
      resumeDownload,
      cancelDownload,
      retryDownload,
      clearCompletedAndFailedDownloads,
      togglePlaylistOfflineSubscription,
      isPlaylistSubscribedForOffline,
      removeStoredAudio,
      clearOfflineDownloads,
      exportPlaylistsJson,
      importPlaylistsJson,
      restoreBackupData,
      legacyRecovery,
      recoverLegacyDeviceData,
      preferences,
      updatePreferences,
      applyEqPreset,
      selectedAlbum,
      selectedArtist,
      navigateToAlbum,
      navigateToArtist,
      selectedCategory,
      navigateToCategory,
      navigateBackFromCategory,
      exploreCategories,
      exploreCategoriesLoading,
      refreshExploreCategories,
      toasts,
      pushToast,
    ]
  );

  return <WaveChordContext.Provider value={value}>{children}</WaveChordContext.Provider>;
};
