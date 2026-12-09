import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { audioEngine, EQ_PRESETS } from '../lib/audioEngine';
import {
  extractArtworkPalette,
  getCachedArtworkPalette,
  hashFallbackPalette,
  preloadTrackArtworks,
  type DynamicPalette,
} from '../lib/colorExtract';
import {
  clearHistoryLocal,
  DEFAULT_PREFERENCES,
  deleteAudioFile,
  deletePlaylistLocal,
  EMPTY_LISTENING_STATS,
  getAudioFile,
  getCustomLyrics,
  getStorageStats,
  getTrackLyricsSource,
  listAudioFiles,
  loadAccountIntegrationCache,
  loadFavoriteArtists,
  loadHistory,
  loadLikedTracks,
  loadListeningStats,
  loadPlaylists,
  loadPreferences,
  loadProfileLibrarySnapshot,
  loadQueueState,
  loadRecentSearches,
  loadSavedAlbums,
  recordActivePlaybackDelta,
  recordHistoryLocal,
  resetListeningStatsLocal,
  saveAccountIntegrationCache,
  saveAudioFile,
  saveCustomLyrics,
  savePlaylist,
  savePreferences,
  saveProfileLibrarySnapshot,
  saveQueueState,
  saveRecentSearches,
  saveTrackLyricsSource,
  setFavoriteArtistLocal,
  setLikedTrackLocal,
  setSavedAlbumLocal,
  type ListeningStats,
  type StoredAudioFile,
} from '../lib/db';
import {
  auth,
  clearCloudHistory,
  deletePlaylistFromCloud,
  ensureUserProfileDoc,
  isFirebaseConfigured,
  logoutUser,
  pullCloudLibrary,
  signInWithEmail,
  signInWithGooglePopup,
  signInYouTubeMusicWithGooglePopup,
  signOutYouTubeMusicGoogle,
  signUpWithEmail,
  syncFavoriteArtistToCloud,
  syncHistoryToCloud,
  syncLikedTrackToCloud,
  syncPlaylistToCloud,
  syncPreferencesToCloud,
  syncSavedAlbumToCloud,
} from '../lib/firebase';
import { parseClientLrc } from '../lib/lrcParser';
import type {
  AlbumSummary,
  ArtistSummary,
  AudioSourceDescriptor,
  AudioStreamInfo,
  CustomAddonConfig,
  DiscordConnectionStatus,
  ExploreCategory,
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
  ResolvedStreamCandidate,
  SettingsSubView,
  SourceHealthState,
  SourceResolutionAttempt,
  SpotifyConnectionStatus,
  SpotifyLibrarySync,
  Track,
  UserPreferences,
  WebDavSourceConfig,
  YouTubeMusicAccountStatus,
  YouTubeMusicLibrarySync,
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
  isRemotePlaybackCompatible,
  joinListenTogetherSession,
  leaveListenTogetherSession,
  playbackStateToTrack,
  subscribeListenTogetherSession,
  updateSessionPlayback,
} from '../lib/listenTogether';
import { spotifyPlayer } from '../lib/spotifyPlayer';
import { LYRICS_PROVIDER_CATALOG } from '../lib/lyricsProviders';
import { loadCachedExploreCategories, saveCachedExploreCategories } from '../lib/exploreCache';
import { androidAudioBridge } from '../lib/androidAudioBridge';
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

  // Auth
  user: User | null;
  authReady: boolean;
  isGuestMode: boolean;
  firebaseAvailable: boolean;
  loginGoogle: () => Promise<void>;
  loginEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;

  // Home & Providers
  homeFeed: HomeFeedPayload | null;
  homeLoading: boolean;
  homeError: string | null;
  refreshHomeFeed: () => Promise<void>;
  providerStatuses: ProviderStatus[];

  // Multi-Source Audio Architecture (BitChord)
  audioSources: AudioSourceDescriptor[];
  audioSourcesLoading: boolean;
  refreshAudioSources: (forceRefresh?: boolean) => Promise<void>;
  addCustomAddon: (addon: CustomAddonConfig) => Promise<void>;
  removeCustomAddon: (addonId: string) => Promise<void>;
  addWebDavSource: (source: WebDavSourceConfig) => Promise<void>;
  removeWebDavSource: (sourceId: string) => Promise<void>;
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
  createPlaylist: (name: string, description?: string, initialTracks?: Track[]) => Promise<Playlist>;
  renamePlaylist: (id: string, name: string, description: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  reorderPlaylistTracks: (playlistId: string, fromIdx: number, toIdx: number) => Promise<void>;
  history: { track: Track; playedAt: number }[];
  listeningStats: ListeningStats;
  clearHistory: () => Promise<void>;
  resetListeningStats: () => Promise<void>;
  recentSearches: string[];
  addRecentSearch: (q: string) => void;
  removeRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;

  // Local & Offline files
  localFiles: StoredAudioFile[];
  offlineFiles: StoredAudioFile[];
  downloadProgress: Record<string, number>;
  storageStats: { localCount: number; offlineCount: number; totalBytes: number; quotaBytes?: number; usageBytes?: number };
  importLocalAudioFiles: (files: FileList | File[]) => Promise<void>;
  downloadTrackForOffline: (track: Track) => Promise<void>;
  removeStoredAudio: (id: string) => Promise<void>;
  clearOfflineDownloads: () => Promise<void>;
  restoreBackupData: (payload: {
    playlists?: Playlist[];
    likedTracks?: Track[];
    savedAlbums?: AlbumSummary[];
    favoriteArtists?: ArtistSummary[];
    recentSearches?: string[];
    preferences?: Partial<UserPreferences>;
  }) => Promise<{ restoredItems: number }>;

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

export const WaveChordProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Navigation
  const [activeSection, setActiveSection] = useState<NavSection>('home');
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

  // Auth
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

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

  // Lyrics
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [trackLyricsSource, setTrackLyricsSource] = useState<'auto' | LyricsProviderId>('auto');

  // Library & Storage
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [savedAlbums, setSavedAlbums] = useState<AlbumSummary[]>([]);
  const [favoriteArtists, setFavoriteArtists] = useState<ArtistSummary[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<{ track: Track; playedAt: number }[]>([]);
  const [listeningStats, setListeningStats] = useState<ListeningStats>(EMPTY_LISTENING_STATS);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [localFiles, setLocalFiles] = useState<StoredAudioFile[]>([]);
  const [offlineFiles, setOfflineFiles] = useState<StoredAudioFile[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [storageStats, setStorageStats] = useState<{
    localCount: number;
    offlineCount: number;
    totalBytes: number;
    quotaBytes?: number;
    usageBytes?: number;
  }>({ localCount: 0, offlineCount: 0, totalBytes: 0 });
  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    try {
      const savedTheme = localStorage.getItem('wc_theme');
      const savedAccent = localStorage.getItem('wc_accent');
      return {
        ...DEFAULT_PREFERENCES,
        ...(savedTheme === 'light' ||
        savedTheme === 'dark' ||
        savedTheme === 'system' ||
        savedTheme === 'amoled'
          ? { theme: savedTheme }
          : {}),
        ...(savedAccent &&
        (savedAccent === 'amber' ||
          savedAccent === 'crimson' ||
          savedAccent === 'cobalt' ||
          savedAccent === 'emerald' ||
          savedAccent === 'violet')
          ? { accentColor: savedAccent }
          : {}),
      };
    } catch {
      return DEFAULT_PREFERENCES;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Multi-Source Audio Architecture state
  const [audioSources, setAudioSources] = useState<AudioSourceDescriptor[]>([]);
  const [audioSourcesLoading, setAudioSourcesLoading] = useState(false);
  const [activeAudioInfo, setActiveAudioInfo] = useState<AudioStreamInfo | null>(null);
  const [sourceResolutionAttempts, setSourceResolutionAttempts] = useState<SourceResolutionAttempt[]>([]);
  const [availableStreamCandidates, setAvailableStreamCandidates] = useState<ResolvedStreamCandidate[]>([]);
  const [activeOfficialVideoCandidate, setActiveOfficialVideoCandidate] = useState<OfficialVideoCandidate | null>(null);
  const [officialVideoModal, setOfficialVideoModal] = useState<OfficialVideoCandidate | null>(null);
  const [settingsSubView, setSettingsSubView] = useState<SettingsSubView>('main');

  // Real Firestore Listen Together session state
  const [activeSessionCode, setActiveSessionCode] = useState<string | null>(null);
  const [listenTogetherSession, setListenTogetherSession] = useState<ListenTogetherSessionData | null>(null);
  const [listenTogetherParticipants, setListenTogetherParticipants] = useState<ListenTogetherParticipantData[]>([]);
  const [listenTogetherBusy, setListenTogetherBusy] = useState(false);
  const [listenTogetherError, setListenTogetherError] = useState<string | null>(null);
  const [listenTogetherSyncNote, setListenTogetherSyncNote] = useState<string | null>(null);
  const isGuestSyncingRef = useRef(false);
  const lastGuestSyncedKeyRef = useRef('');
  const lastHostBroadcastKeyRef = useRef('');
  const listenTogetherSessionRef = useRef<ListenTogetherSessionData | null>(null);
  useEffect(() => {
    listenTogetherSessionRef.current = listenTogetherSession;
  }, [listenTogetherSession]);

  // YouTube Music Account & Library Sync state
  const [ytMusicStatus, setYtMusicStatus] = useState<YouTubeMusicAccountStatus | null>(null);
  const [ytMusicConnecting, setYtMusicConnecting] = useState(false);
  const [ytMusicSyncing, setYtMusicSyncing] = useState(false);
  const [ytMusicLibrary, setYtMusicLibrary] = useState<YouTubeMusicLibrarySync | null>(null);
  const [ytMusicSessionToken, setYtMusicSessionToken] = useState<string | null>(null);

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
  const failedSourceIdsRef = useRef<Set<string>>(new Set());
  const isFailingOverRef = useRef(false);
  const currentTimeRef = useRef(0);
  const spotifyStatusRef = useRef<SpotifyConnectionStatus | null>(spotifyStatus);
  const spotifySessionTokenRef = useRef<string | null>(spotifySessionToken);
  const ytMusicSessionTokenRef = useRef<string | null>(ytMusicSessionToken);
  const listenBrainzStatusRef = useRef<ListenBrainzConnectionStatus | null>(listenBrainzStatus);
  const lastFmStatusRef = useRef<LastFmConnectionStatus | null>(lastFmStatus);
  const activeLibraryScopeRef = useRef<string>('default');
  const switchingScopeRef = useRef(false);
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
  const userRef = useRef(user);
  const localFilesRef = useRef(localFiles);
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
  useEffect(() => {
    ytMusicSessionTokenRef.current = ytMusicSessionToken;
  }, [ytMusicSessionToken]);

  // Keep per-profile library snapshot synced whenever active scope is a dedicated Personal/Brand profile
  useEffect(() => {
    if (switchingScopeRef.current) return;
    const scope = activeLibraryScopeRef.current;
    if (!scope || scope === 'default') return;
    const timer = window.setTimeout(() => {
      if (activeLibraryScopeRef.current !== scope || switchingScopeRef.current) return;
      saveProfileLibrarySnapshot(scope, {
        playlists,
        likedTracks,
        savedAlbums,
        favoriteArtists,
        history,
      }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [playlists, likedTracks, savedAlbums, favoriteArtists, history]);

  const getAccountOwnerKey = useCallback(() => userRef.current?.uid || 'guest', []);

  const buildIntegrationHeaders = useCallback(
    (includeJsonContentType = false): Record<string, string> => {
      const headers: Record<string, string> = {
        'x-wc-account': getAccountOwnerKey(),
      };
      if (includeJsonContentType) {
        headers['Content-Type'] = 'application/json';
      }
      if (spotifySessionTokenRef.current) {
        headers['x-spotify-session'] = spotifySessionTokenRef.current;
      }
      if (ytMusicSessionTokenRef.current) {
        headers['x-ytmusic-session'] = ytMusicSessionTokenRef.current;
      }
      return headers;
    },
    [getAccountOwnerKey]
  );

  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshStorageState = useCallback(async () => {
    const [locals, offlines, stats] = await Promise.all([
      listAudioFiles('local'),
      listAudioFiles('offline'),
      getStorageStats(),
    ]);
    setLocalFiles(locals.sort((a, b) => b.addedAt - a.addedAt));
    setOfflineFiles(offlines.sort((a, b) => b.addedAt - a.addedAt));
    setStorageStats(stats);
  }, []);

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

    try {
      localStorage.setItem('wc_theme', preferences.theme);
      localStorage.setItem('wc_accent', preferences.accentColor);
    } catch {}

    root.setAttribute('data-accent', preferences.accentColor);
    root.setAttribute('data-glass', preferences.glassIntensity || 'balanced');
    root.style.setProperty('--wc-glass-blur', `${Math.max(0, Math.min(28, preferences.blurIntensity ?? 22))}px`);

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

    if (preferences.reduceMotion) {
      root.classList.add('reduce-motion');
    } else {
      root.classList.remove('reduce-motion');
    }
    audioEngine.setEqualizer(preferences.eqEnabled, preferences.eqBands, preferences.bassBoost);

    if (preferences.theme === 'system' && mq) {
      const onChange = () => applyResolvedTheme();
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
  }, [preferences, dynamicPalette]);

  // Boot: hydrate IndexedDB state (works offline & in Guest Mode)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [prefs, liked, albums, artists, pls, hist, stats, searches, savedQueue] = await Promise.all([
          loadPreferences(),
          loadLikedTracks(),
          loadSavedAlbums(),
          loadFavoriteArtists(),
          loadPlaylists(),
          loadHistory(),
          loadListeningStats(),
          loadRecentSearches(),
          loadQueueState(),
        ]);
        if (!active) return;
        setPreferences(prefs);
        try {
          localStorage.setItem('wc_theme', prefs.theme);
          localStorage.setItem('wc_accent', prefs.accentColor);
        } catch {}
        setLikedTracks(liked);
        setSavedAlbums(albums);
        setFavoriteArtists(artists);
        setPlaylists(pls);
        setHistory(hist);
        setListeningStats(stats);
        setRecentSearches(searches);
        await refreshStorageState();

        if (savedQueue && Array.isArray(savedQueue.queue) && savedQueue.queue.length > 0) {
          setQueue(savedQueue.queue);
          const safeIdx = Math.min(savedQueue.currentIndex, savedQueue.queue.length - 1);
          setCurrentIndex(safeIdx);
          setVolumeState(savedQueue.volume ?? 0.85);
          audioEngine.setVolume(savedQueue.volume ?? 0.85);
          setShuffle(Boolean(savedQueue.shuffle));
          setRepeatMode(savedQueue.repeatMode || 'off');
          if (typeof savedQueue.autoplay === 'boolean') {
            setAutoplay(savedQueue.autoplay);
          }
          setPlaybackSpeedState(savedQueue.playbackSpeed || 1);
          audioEngine.setPlaybackSpeed(savedQueue.playbackSpeed || 1);
        }
      } catch (err) {
        console.warn('IndexedDB hydration warning:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshStorageState]);

  // Firebase Auth listener + optional cloud sync pull
  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && prefsRef.current.cloudSyncEnabled) {
        try {
          if (nextUser.emailVerified) {
            await ensureUserProfileDoc(nextUser, prefsRef.current);
          }
          const cloud = await pullCloudLibrary(nextUser);
          if (cloud) {
            if (cloud.playlists.length > 0) {
              setPlaylists((prev) => {
                const map = new Map<string, Playlist>();
                for (const p of prev) map.set(p.id, p);
                for (const p of cloud.playlists) map.set(p.id, p);
                return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
              });
            }
            if (cloud.likedTracks.length > 0) {
              setLikedTracks((prev) => {
                const map = new Map<string, Track>();
                for (const t of prev) map.set(t.id, t);
                for (const t of cloud.likedTracks) map.set(t.id, t);
                return Array.from(map.values());
              });
            }
            if (cloud.savedAlbums.length > 0) {
              setSavedAlbums((prev) => {
                const map = new Map<string, AlbumSummary>();
                for (const a of prev) map.set(a.id, a);
                for (const a of cloud.savedAlbums) map.set(a.id, a);
                return Array.from(map.values());
              });
            }
            if (cloud.favoriteArtists.length > 0) {
              setFavoriteArtists((prev) => {
                const map = new Map<string, ArtistSummary>();
                for (const a of prev) map.set(a.id, a);
                for (const a of cloud.favoriteArtists) map.set(a.id, a);
                return Array.from(map.values());
              });
            }
          }
        } catch (err) {
          console.warn('Cloud sync deferred:', err);
        }
      }
    });
    return unsub;
  }, []);

  // Fetch provider statuses & home feed
  const refreshHomeFeed = useCallback(async () => {
    setHomeLoading(true);
    setHomeError(null);
    try {
      const langs = prefsRef.current.preferredLanguages.join(',');
      const explicit = prefsRef.current.explicitFilter ? 'true' : 'false';
      const [statusRes, homeRes] = await Promise.all([
        fetch('/api/providers/status'),
        fetch(`/api/home?languages=${encodeURIComponent(langs)}&explicitFilter=${explicit}`),
      ]);
      if (statusRes.ok) {
        const sData = await statusRes.json();
        setProviderStatuses(sData.providers || []);
      }
      if (!homeRes.ok) {
        throw new Error('Could not reach music catalog providers.');
      }
      const feedData = (await homeRes.json()) as HomeFeedPayload;
      setHomeFeed(feedData);
      if (queueRef.current.length === 0) {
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
      setHomeError(err instanceof Error ? err.message : 'Unable to load discovery feed.');
    } finally {
      setHomeLoading(false);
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

  // Persist queue/player preferences (debounced)
  useEffect(() => {
    if (queue.length === 0) return;
    const timer = window.setTimeout(() => {
      saveQueueState({
        id: 'current',
        queue: queue.slice(0, 120),
        currentIndex,
        currentTime,
        volume,
        shuffle,
        repeatMode,
        autoplay,
        playbackSpeed,
      }).catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [queue, currentIndex, volume, shuffle, repeatMode, autoplay, playbackSpeed]);

  // Genuine active listening telemetry (counts strictly active playback seconds, never track durations on click)
  const flushTelemetry = useCallback(async (forceIncrementPlay = false) => {
    const tr = sessionTrackRef.current;
    const pending = pendingStatsSecRef.current;
    if (!tr || (pending <= 0 && !forceIncrementPlay)) return;
    pendingStatsSecRef.current = 0;
    try {
      const updated = await recordActivePlaybackDelta(tr, pending, forceIncrementPlay);
      setListeningStats(updated);
    } catch {
      // Ignore transient IndexedDB write issue
    }
  }, []);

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
          if (prefsRef.current.listenBrainzEnabled && listenBrainzStatusRef.current?.connected) {
            fetch('/api/integrations/listenbrainz/scrobble', {
              method: 'POST',
              headers: buildIntegrationHeaders(true),
              credentials: 'include',
              body: JSON.stringify({
                title: tr.title,
                artist: tr.artist,
                album: tr.album,
                duration: tr.duration,
                listenType: 'single',
                playSessionId: sid,
              }),
            })
              .then(async (r) => {
                if (r.status === 401) {
                  setListenBrainzStatus({ connected: false });
                  updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
                }
              })
              .catch(() => {});
          }
          if (prefsRef.current.lastFmEnabled && lastFmStatusRef.current?.connected) {
            fetch('/api/integrations/lastfm/scrobble', {
              method: 'POST',
              headers: buildIntegrationHeaders(true),
              credentials: 'include',
              body: JSON.stringify({
                title: tr.title,
                artist: tr.artist,
                album: tr.album,
                duration: tr.duration,
                listenType: 'single',
                playSessionId: sid,
              }),
            })
              .then(async (r) => {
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

  // Core playback runner with full-length playback source resolution
  const startTrackAtIndex = useCallback(
    async (targetIndex: number, list: Track[]) => {
      const initialTrack = list[targetIndex];
      if (!initialTrack) return;

      await flushTelemetry(false);
      const attemptId = ++playbackAttemptRef.current;
      activeSessionSecRef.current = 0;
      pendingStatsSecRef.current = 0;
      sessionPlayCountedRef.current = false;
      sessionScrobbledRef.current = false;
      playSessionIdRef.current = `${Date.now()}_${attemptId}_${Math.random().toString(36).slice(2, 7)}`;
      failedSourceIdsRef.current = new Set();
      resolvedCandidatesRef.current = [];
      isFailingOverRef.current = false;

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

      // 1. Check exact stored offline/local file or Local Device Library match if 'local' source is enabled
      let matchedLocalBlob: Blob | null = null;
      let matchedLocalInfo: AudioStreamInfo | null = null;

      const directStored = await getAudioFile(track.id);
      if (attemptId !== playbackAttemptRef.current) return;
      if (directStored?.blob) {
        matchedLocalBlob = directStored.blob;
        matchedLocalInfo = await inspectLocalAudioBlob(directStored.blob, track.title, track.duration);
      } else if (localEnabled && sourceOrder[0] === 'local') {
        const localMatch = await matchLocalLibraryTrack(
          track,
          localFilesRef.current.map((f) => f.track)
        );
        if (attemptId !== playbackAttemptRef.current) return;
        if (localMatch) {
          matchedLocalBlob = localMatch.blob;
          matchedLocalInfo = localMatch.audioInfo;
          track = localMatch.track;
        }
      }

      // 2. Multi-Source Audio Resolution:
      // Resolve catalog-only / preview-only tracks, YouTube song entries,
      // Spotify tracks when user isn't Premium, OR whenever an enabled higher-priority source
      // (including custom addons, WebDAV, Spotify, Audius, Jamendo) sits ahead of the track's origin source.
      const isExplicitMusicVideo =
        track.provider === 'youtube' &&
        track.capabilities.requiresVisibleVideo &&
        (track.album === 'Music Video' || track.album === 'YouTube Music Video');

      const currentTrackSourceId = track.sourceId || track.provider;
      const currentPriorityIdx = sourceOrder.indexOf(currentTrackSourceId);
      const hasHigherPriorityAudioSource = sourceOrder.some((id, idx) => {
        if (id === 'local' || id === 'youtube_music' || disabledSources.has(id)) return false;
        if (id === 'spotify' && !spotifyStatusRef.current?.isPremium) return false;
        if (currentPriorityIdx === -1) return true;
        return idx < currentPriorityIdx;
      });

      const spotifyNeedsAudioFallback =
        track.provider === 'spotify' && !spotifyStatusRef.current?.isPremium;

      const shouldResolveAcrossSources =
        !matchedLocalBlob &&
        !isExplicitMusicVideo &&
        (!track.audioInfo ||
          track.provider === 'itunes' ||
          track.provider === 'deezer' ||
          track.capabilities.isPreviewOnly ||
          track.provider === 'youtube' ||
          spotifyNeedsAudioFallback ||
          hasHigherPriorityAudioSource ||
          disabledSources.has(currentTrackSourceId));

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
          const resolveHeaders = buildIntegrationHeaders(true);
          const res = await fetch('/api/playback/resolve', {
            method: 'POST',
            headers: resolveHeaders,
            credentials: 'include',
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
              sourceOrder: prefs.audioSourceOrder,
              disabledSources: prefs.disabledAudioSources,
              customAddons: prefs.customAudioAddons || [],
              webdavSources: prefs.webdavSources || [],
              sourceConfigs: prefs.sourceConfigs || {},
            }),
          });
          if (attemptId !== playbackAttemptRef.current) return;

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
              const activeAudioInfo = payload.audioInfo || payload.track.audioInfo || null;
              const isOfficialVideo =
                payload.sourceType === 'official-video' ||
                payload.track.provider === 'youtube' ||
                Boolean(payload.track.capabilities?.requiresVisibleVideo);

              // Preserve the catalog presentation metadata (title, artist, artwork) selected by the user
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
                videoId:
                  initialTrack.videoId ||
                  payload.officialVideoCandidate?.videoId ||
                  payload.track.videoId,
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
                  localFilesRef.current.map((f) => f.track)
                );
                if (attemptId !== playbackAttemptRef.current) return;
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
        } catch {
          setIsPlaying(false);
          setPlayerError('Audio unavailable for this track across enabled sources.');
          pushToast('Audio unavailable for this track across enabled sources.', 'info');
          return;
        } finally {
          if (attemptId === playbackAttemptRef.current) {
            setIsResolvingPlayback(false);
          }
        }
      }

      if (attemptId !== playbackAttemptRef.current) return;
      sessionTrackRef.current = track;

      // Update palette only if stream resolution supplied a newer artwork URL
      if (track.artwork && track.artwork !== initialTrack.artwork) {
        applyTrackPaletteImmediately(track);
      }

      // Record listening history locally & optionally in cloud
      if (activeLibraryScopeRef.current === 'default') {
        recordHistoryLocal(track)
          .then(() => loadHistory().then(setHistory))
          .catch(() => {});
      } else {
        setHistory((prev) => [
          { track, playedAt: Date.now() },
          ...prev.filter((item) => item.track.id !== track.id),
        ].slice(0, 200));
      }
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncHistoryToCloud(userRef.current, track, prefsRef.current).catch(() => {});
      }

      // Optional ListenBrainz & Last.fm Now Playing submission (server cookie session — zero frontend tokens)
      if (prefsRef.current.listenBrainzEnabled && listenBrainzStatusRef.current?.connected) {
        fetch('/api/integrations/listenbrainz/scrobble', {
          method: 'POST',
          headers: buildIntegrationHeaders(true),
          credentials: 'include',
          body: JSON.stringify({
            title: track.title,
            artist: track.artist,
            album: track.album,
            duration: track.duration,
            listenType: 'playing_now',
            playSessionId: playSessionIdRef.current,
          }),
        })
          .then((r) => {
            if (r.status === 401) {
              setListenBrainzStatus({ connected: false });
              updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
            }
          })
          .catch(() => {});
      }
      if (prefsRef.current.lastFmEnabled && lastFmStatusRef.current?.connected) {
        fetch('/api/integrations/lastfm/scrobble', {
          method: 'POST',
          headers: buildIntegrationHeaders(true),
          credentials: 'include',
          body: JSON.stringify({
            title: track.title,
            artist: track.artist,
            album: track.album,
            duration: track.duration,
            listenType: 'playing_now',
            playSessionId: playSessionIdRef.current,
          }),
        })
          .then((r) => {
            if (r.status === 401) {
              setLastFmStatus((prev) => (prev ? { ...prev, connected: false, username: undefined } : prev));
              updatePreferences({ lastFmEnabled: false, lastFmUsername: '' }).catch(() => {});
            }
          })
          .catch(() => {});
      }

      const isDirectStreamUrl =
        Boolean(track.playbackRef) &&
        (track.playbackRef.startsWith('/api/sources/stream-proxy') ||
          track.playbackRef.startsWith('http://') ||
          track.playbackRef.startsWith('https://'));

      // Unified YouTube Playback Mode (when no direct audio stream URL was extracted)
      if (
        !isDirectStreamUrl &&
        ((track.provider === 'youtube' &&
          (track.capabilities.requiresVisibleVideo || track.videoId || track.playbackRef)) ||
          track.playbackStatus === 'official-video')
      ) {
        audioEngine.stop();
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
          await audioEngine.loadAndPlay(blobUrl, {
            isBlob: true,
            crossfadeSeconds: prefsRef.current.crossfadeSeconds,
            autoplay: true,
          });
          return;
        }

        if (track.provider === 'local') {
          setPlayerError('Local audio file is no longer in browser storage. Please re-import it.');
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
              audioEngine.stop();
              setActivePlaybackEngine('spotify');
              activePlaybackEngineRef.current = 'spotify';
              await spotifyPlayer.playUri(candTrack.playbackRef, 0);
            } else {
              spotifyPlayer.pause().catch(() => {});
              setActivePlaybackEngine('audio');
              activePlaybackEngineRef.current = 'audio';
              await audioEngine.loadAndPlay(candTrack.playbackRef, {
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
            ytCand?.videoId || (ytCand && 'playbackRef' in ytCand ? ytCand.playbackRef : undefined);
          if (fallbackVideoId) {
            setOfficialVideoModal({
              videoId: fallbackVideoId,
              title: track.title,
              artist: track.artist,
              duration: track.duration,
              artwork: track.artwork,
            });
            pushToast('Direct stream unavailable; switched to Official Video mode.', 'info');
            return;
          }
          throw lastErr || new Error('Unable to start audio stream from available sources.');
        }
      } catch {
        setPlayerError('Audio unavailable for this track across enabled sources.');
        setIsPlaying(false);
      }
    },
    [pushToast, flushTelemetry]
  );

  const playTrack = useCallback(
    async (track: Track, newQueue?: Track[]) => {
      let targetQueue = queueRef.current;
      let targetIdx = targetQueue.findIndex((t) => t.id === track.id);

      if (newQueue && newQueue.length > 0) {
        targetQueue = newQueue;
        targetIdx = targetQueue.findIndex((t) => t.id === track.id);
        if (targetIdx === -1) {
          targetQueue = [track, ...newQueue];
          targetIdx = 0;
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

      if (curTrack?.artist) {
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

    if (track.provider === 'youtube') {
      if (isPlaying) {
        ytControllerRef.current?.pause();
      } else if (ytControllerRef.current) {
        ytControllerRef.current.play();
      } else {
        await startTrackAtIndex(indexRef.current, queueRef.current);
      }
      return;
    }

    if (track.provider === 'spotify' && track.playbackRef.startsWith('spotify:track:')) {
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
    if (currentTrackRef.current?.provider === 'youtube') {
      ytControllerRef.current?.seekTo(seconds);
    } else if (
      currentTrackRef.current?.provider === 'spotify' &&
      currentTrackRef.current.playbackRef.startsWith('spotify:track:')
    ) {
      spotifyPlayer.seek(seconds).catch(() => {});
    } else {
      audioEngine.seek(seconds);
    }
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    setMuted(clamped === 0);
    audioEngine.setVolume(clamped);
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
    try {
      ytControllerRef.current?.setPlaybackRate(clamped);
    } catch {
      // Ignore if video player is unmounted
    }
  }, []);

  const pauseAllEnginesForSleep = useCallback(() => {
    audioEngine.pause();
    ytControllerRef.current?.pause();
    spotifyPlayer.pause().catch(() => {});
    setIsPlaying(false);
  }, []);

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      setSleepTimerEndOfTrackState(false);
      sleepTimerEndOfTrackRef.current = false;
      if (minutes === null || minutes <= 0) {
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

  // Sleep timer tick
  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    const id = window.setInterval(() => {
      if (Date.now() >= sleepTimerEndsAt) {
        pauseAllEnginesForSleep();
        setSleepTimerMinutes(null);
        setSleepTimerEndsAt(null);
        setSleepTimerEndOfTrackState(false);
        sleepTimerEndOfTrackRef.current = false;
        pushToast('Sleep timer finished — playback paused.', 'info');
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
      const activeSourceId = cur.sourceId || cur.provider;
      if (activeSourceId) {
        failedSourceIdsRef.current.add(activeSourceId);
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
          const headers = buildIntegrationHeaders(true);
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
              sourceOrder: prefs.audioSourceOrder,
              disabledSources: prefs.disabledAudioSources,
              excludeSourceIds: Array.from(failedSet),
              customAddons: prefs.customAudioAddons || [],
              webdavSources: prefs.webdavSources || [],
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
              audioEngine.stop();
              await spotifyPlayer.playUri(cand.track.playbackRef, resumePos);
            } else {
              spotifyPlayer.pause().catch(() => {});
              await audioEngine.loadAndPlay(cand.track.playbackRef, {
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

        setPlayerError(reasonMsg || 'Audio stream unavailable across enabled sources.');
        setIsPlaying(false);
      } catch {
        setPlayerError(reasonMsg || 'Audio stream unavailable across enabled sources.');
        setIsPlaying(false);
      } finally {
        isFailingOverRef.current = false;
      }
    },
    [pushToast]
  );

  // Wire audio engine & official Spotify SDK callbacks once
  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (cur, dur) => {
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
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
  }, [nextTrack, triggerRuntimeFallback, pauseAllEnginesForSleep, pushToast]);

  // Media Session API (lock-screen & OS hardware controls)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'WaveChord',
        artwork: currentTrack.artwork
          ? [{ src: currentTrack.artwork, sizes: '512x512', type: 'image/jpeg' }]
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
      prefsOverride?: UserPreferences
    ): Promise<LyricsPayload> => {
      const effectivePrefs = prefsOverride || prefsRef.current;
      const savedSource = overrideSource ?? (await getTrackLyricsSource(track.id));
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
      const res = await fetch(`/api/lyrics?${params.toString()}`);
      if (!res.ok) throw new Error('Lyrics lookup failed');
      return (await res.json()) as LyricsPayload;
    },
    []
  );

  // Fetch synced lyrics whenever currentTrack or global lyrics preferences change
  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setTrackLyricsSource('auto');
      return;
    }
    let cancelled = false;
    setLyricsLoading(true);

    (async () => {
      try {
        const savedSource = await getTrackLyricsSource(currentTrack.id);
        if (!cancelled) setTrackLyricsSource(savedSource);

        // 1. Check user-imported .lrc in IndexedDB first (unless explicitly testing a remote provider)
        const custom = await getCustomLyrics(currentTrack.id);
        if (custom?.lrcText && savedSource === 'auto' && !cancelled) {
          const parsed = parseClientLrc(custom.lrcText);
          if (parsed.lines.length > 0) {
            setLyrics({
              status: 'synced',
              source: 'local-lrc',
              sourceLabel: 'Imported .LRC',
              selectedMode: 'auto',
              syncType: parsed.hasWordTimestamps ? 'word' : 'line',
              lines: parsed.lines,
              hasWordTimestamps: parsed.hasWordTimestamps,
            });
            setLyricsLoading(false);
            return;
          }
        }

        // 2. Query backend multi-provider BitChord lyrics engine
        const data = await fetchLyricsForTrack(currentTrack, savedSource, preferences);
        if (!cancelled) setLyrics(data);
      } catch {
        if (!cancelled) {
          setLyrics({
            status: 'unavailable',
            source: 'none',
            lines: [],
            message: 'Lyrics providers are temporarily unreachable. You can attach a local .lrc file.',
          });
        }
      } finally {
        if (!cancelled) setLyricsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    currentTrack?.id,
    preferences.lyricsAutoSelect,
    preferences.lyricsSourceOrder,
    preferences.disabledLyricsProviders,
    fetchLyricsForTrack,
  ]);

  const selectTrackLyricsSource = useCallback(
    async (source: 'auto' | LyricsProviderId) => {
      const track = currentTrackRef.current;
      if (!track) return;
      await saveTrackLyricsSource(track.id, source);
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
        const data = await fetchLyricsForTrack(track, source, prefsRef.current);
        setLyrics(data);
        const label = source === 'auto' ? 'Automatic' : LYRICS_PROVIDER_CATALOG[source]?.name || source;
        pushToast(`Lyrics source set to ${label} for this song.`, 'success');
      } catch {
        pushToast('Unable to switch lyrics source right now.', 'error');
      } finally {
        setLyricsLoading(false);
      }
    },
    [fetchLyricsForTrack, lyrics?.providers, pushToast]
  );

  const refreshTrackLyrics = useCallback(async () => {
    const track = currentTrackRef.current;
    if (!track) return;
    setLyricsLoading(true);
    try {
      const savedSource = await getTrackLyricsSource(track.id);
      const data = await fetchLyricsForTrack(track, savedSource, prefsRef.current);
      setLyrics(data);
    } catch {
      pushToast('Unable to refresh lyrics providers right now.', 'error');
    } finally {
      setLyricsLoading(false);
    }
  }, [fetchLyricsForTrack, pushToast]);

  const importTrackLrc = useCallback(
    async (trackId: string, lrcFile: File) => {
      const text = await lrcFile.text();
      const parsed = parseClientLrc(text);
      if (parsed.lines.length === 0) {
        pushToast('No valid [mm:ss.xx] timestamps found in that .lrc file.', 'error');
        return;
      }
      await saveCustomLyrics(trackId, text);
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
    [pushToast]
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

  const removeFromQueue = useCallback((idx: number) => {
    setQueue((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (idx < indexRef.current) {
        setCurrentIndex((ci) => Math.max(0, ci - 1));
      } else if (idx === indexRef.current && next.length === 0) {
        setCurrentIndex(-1);
        audioEngine.stop();
        setIsPlaying(false);
      }
      return next;
    });
  }, []);

  const removeQueueIndices = useCallback((indices: number[]) => {
    const removeSet = new Set(indices);
    if (removeSet.size === 0) return;
    setQueue((prev) => {
      const curIdx = indexRef.current;
      const next = prev.filter((_, i) => !removeSet.has(i));
      if (next.length === 0) {
        setCurrentIndex(-1);
        audioEngine.stop();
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
  }, []);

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
    audioEngine.stop();
    spotifyPlayer.pause().catch(() => {});
    ytControllerRef.current?.pause();
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, []);

  // Library operations (isolated per active Personal/Brand profile when switched)
  const isTrackLiked = useCallback(
    (trackId: string) => likedTracks.some((t) => t.id === trackId),
    [likedTracks]
  );

  const toggleLikeTrack = useCallback(
    async (track: Track) => {
      const exists = likedTracks.some((t) => t.id === track.id);
      const nextLiked = !exists;
      if (activeLibraryScopeRef.current === 'default') {
        await setLikedTrackLocal(track, nextLiked);
      }
      setLikedTracks((prev) =>
        nextLiked ? [track, ...prev.filter((t) => t.id !== track.id)] : prev.filter((t) => t.id !== track.id)
      );
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncLikedTrackToCloud(userRef.current, track, nextLiked, prefsRef.current).catch(() => {});
      }
      pushToast(nextLiked ? `Saved "${track.title}" to Liked Songs.` : `Removed "${track.title}" from Liked Songs.`);
    },
    [likedTracks, pushToast]
  );

  const isAlbumSaved = useCallback(
    (albumId: string) => savedAlbums.some((a) => a.id === albumId),
    [savedAlbums]
  );

  const toggleSaveAlbum = useCallback(
    async (album: AlbumSummary) => {
      const exists = savedAlbums.some((a) => a.id === album.id);
      const nextSaved = !exists;
      if (activeLibraryScopeRef.current === 'default') {
        await setSavedAlbumLocal(album, nextSaved);
      }
      setSavedAlbums((prev) =>
        nextSaved ? [album, ...prev.filter((a) => a.id !== album.id)] : prev.filter((a) => a.id !== album.id)
      );
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncSavedAlbumToCloud(userRef.current, album, nextSaved, prefsRef.current).catch(() => {});
      }
      pushToast(nextSaved ? `Saved album "${album.title}".` : `Removed album "${album.title}".`);
    },
    [savedAlbums, pushToast]
  );

  const isArtistFavorited = useCallback(
    (artistId: string) => favoriteArtists.some((a) => a.id === artistId),
    [favoriteArtists]
  );

  const toggleFavoriteArtist = useCallback(
    async (artist: ArtistSummary) => {
      const exists = favoriteArtists.some((a) => a.id === artist.id);
      const nextSaved = !exists;
      if (activeLibraryScopeRef.current === 'default') {
        await setFavoriteArtistLocal(artist, nextSaved);
      }
      setFavoriteArtists((prev) =>
        nextSaved ? [artist, ...prev.filter((a) => a.id !== artist.id)] : prev.filter((a) => a.id !== artist.id)
      );
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncFavoriteArtistToCloud(userRef.current, artist, nextSaved, prefsRef.current).catch(() => {});
      }
      pushToast(nextSaved ? `Following ${artist.name}.` : `Unfollowed ${artist.name}.`);
    },
    [favoriteArtists, pushToast]
  );

  const createPlaylist = useCallback(
    async (name: string, description = '', initialTracks: Track[] = []): Promise<Playlist> => {
      const now = Date.now();
      const playlist: Playlist = {
        id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim().slice(0, 120) || 'Untitled Playlist',
        description: description.trim().slice(0, 500),
        artwork: initialTracks[0]?.artwork,
        tracks: initialTracks.slice(0, 100),
        createdAt: now,
        updatedAt: now,
      };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(playlist);
      }
      setPlaylists((prev) => [playlist, ...prev]);
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, playlist, prefsRef.current).catch(() => {});
      }
      pushToast(`Created playlist "${playlist.name}".`, 'success');
      return playlist;
    },
    [pushToast]
  );

  const renamePlaylist = useCallback(
    async (id: string, name: string, description: string) => {
      const existing = playlists.find((p) => p.id === id);
      if (!existing) return;
      const updated: Playlist = {
        ...existing,
        name: name.trim().slice(0, 120) || existing.name,
        description: description.trim().slice(0, 500),
        updatedAt: Date.now(),
      };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(updated);
      }
      setPlaylists((prev) => prev.map((p) => (p.id === id ? updated : p)));
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, updated, prefsRef.current).catch(() => {});
      }
      pushToast('Playlist updated.', 'success');
    },
    [playlists, pushToast]
  );

  const deletePlaylist = useCallback(
    async (id: string) => {
      if (activeLibraryScopeRef.current === 'default') {
        await deletePlaylistLocal(id);
      }
      setPlaylists((prev) => prev.filter((p) => p.id !== id));
      if (selectedPlaylistId === id) setSelectedPlaylistId(null);
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        deletePlaylistFromCloud(userRef.current, id).catch(() => {});
      }
      pushToast('Playlist deleted.');
    },
    [selectedPlaylistId, pushToast]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.tracks.some((t) => t.id === track.id)) {
        pushToast(`"${track.title}" is already in ${target.name}.`);
        return;
      }
      const updated: Playlist = {
        ...target,
        tracks: [...target.tracks, track].slice(0, 100),
        artwork: target.artwork || track.artwork,
        updatedAt: Date.now(),
      };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(updated);
      }
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, updated, prefsRef.current).catch(() => {});
      }
      pushToast(`Added "${track.title}" to ${target.name}.`, 'success');
    },
    [playlists, pushToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      const updated: Playlist = {
        ...target,
        tracks: target.tracks.filter((t) => t.id !== trackId),
        updatedAt: Date.now(),
      };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(updated);
      }
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, updated, prefsRef.current).catch(() => {});
      }
    },
    [playlists]
  );

  const reorderPlaylistTracks = useCallback(
    async (playlistId: string, fromIdx: number, toIdx: number) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= target.tracks.length || toIdx >= target.tracks.length) return;
      const tracks = [...target.tracks];
      const [moved] = tracks.splice(fromIdx, 1);
      tracks.splice(toIdx, 0, moved);
      const updated: Playlist = { ...target, tracks, updatedAt: Date.now() };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(updated);
      }
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, updated, prefsRef.current).catch(() => {});
      }
    },
    [playlists]
  );

  const clearHistory = useCallback(async () => {
    if (activeLibraryScopeRef.current === 'default') {
      await clearHistoryLocal();
    }
    setHistory([]);
    if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
      clearCloudHistory(userRef.current).catch(() => {});
    }
    pushToast('Listening history cleared.');
  }, [pushToast]);

  const resetListeningStats = useCallback(async () => {
    await resetListeningStatsLocal();
    activeSessionSecRef.current = 0;
    pendingStatsSecRef.current = 0;
    setListeningStats(EMPTY_LISTENING_STATS);
    pushToast('Listening statistics reset.');
  }, [pushToast]);

  const addRecentSearch = useCallback((q: string) => {
    const clean = q.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 10);
      saveRecentSearches(next).catch(() => {});
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback((q: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item.toLowerCase() !== q.toLowerCase());
      saveRecentSearches(next).catch(() => {});
      return next;
    });
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    saveRecentSearches([]).catch(() => {});
  }, []);

  // Local audio file import (MP3, FLAC, WAV, OGG, M4A, AAC) -> IndexedDB
  const importLocalAudioFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      let imported = 0;

      for (const file of arr) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/i.test(file.name)) {
          continue;
        }
        const durationSec = await readAudioDuration(file);
        const meta = parseFilenameMetadata(file.name);
        const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
        const track: Track = {
          id,
          provider: 'local',
          title: meta.title,
          artist: meta.artist,
          album: 'Local Files',
          artwork: '',
          duration: durationSec,
          playbackRef: id,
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
            qualityLabel: `${ext} · Local Lossless/Direct`,
          },
        };
        await saveAudioFile({
          id,
          track,
          blob: file,
          sizeBytes: file.size,
          addedAt: Date.now(),
          kind: 'local',
        });
        imported++;
      }

      if (imported > 0) {
        await refreshStorageState();
        pushToast(`Imported ${imported} local audio ${imported === 1 ? 'file' : 'files'}.`, 'success');
      } else {
        pushToast('No supported audio files selected (.mp3, .flac, .wav, .ogg, .m4a).', 'error');
      }
    },
    [refreshStorageState, pushToast]
  );

  // Offline download ONLY for explicitly licensed downloadable tracks (Audius/Jamendo)
  const downloadTrackForOffline = useCallback(
    async (track: Track) => {
      if (!track.capabilities.supportsOfflineDownload || !track.downloadUrl) {
        pushToast('Offline download is only permitted for local files and explicitly licensed tracks.', 'error');
        return;
      }

      setDownloadProgress((prev) => ({ ...prev, [track.id]: 1 }));
      try {
        const res = await fetch(`/api/offline/download?url=${encodeURIComponent(track.downloadUrl)}`);
        if (!res.ok || !res.body) {
          throw new Error('Offline download stream unavailable.');
        }

        const total = Number(res.headers.get('content-length')) || 0;
        const reader = res.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.length;
            const pct = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : Math.min(95, Math.round(received / 40000));
            setDownloadProgress((prev) => ({ ...prev, [track.id]: Math.max(5, pct) }));
          }
        }

        const blob = new Blob(chunks, { type: res.headers.get('content-type') || 'audio/mpeg' });
        await saveAudioFile({
          id: track.id,
          track: { ...track, isOfflineCached: true },
          blob,
          sizeBytes: blob.size,
          addedAt: Date.now(),
          kind: 'offline',
        });
        await refreshStorageState();
        pushToast(`Downloaded "${track.title}" for offline listening.`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Download failed.', 'error');
      } finally {
        setDownloadProgress((prev) => {
          const copy = { ...prev };
          delete copy[track.id];
          return copy;
        });
      }
    },
    [refreshStorageState, pushToast]
  );

  const removeStoredAudio = useCallback(
    async (id: string) => {
      await deleteAudioFile(id);
      await refreshStorageState();
      pushToast('Removed track from device storage.');
    },
    [refreshStorageState, pushToast]
  );

  const clearOfflineDownloads = useCallback(async () => {
    const offlines = await listAudioFiles('offline');
    for (const item of offlines) {
      await deleteAudioFile(item.id);
    }
    await refreshStorageState();
    pushToast(
      offlines.length > 0
        ? `Cleared ${offlines.length} offline ${offlines.length === 1 ? 'download' : 'downloads'}.`
        : 'No offline downloads to clear.',
      'info'
    );
  }, [refreshStorageState, pushToast]);

  const restoreBackupData = useCallback(
    async (payload: {
      playlists?: Playlist[];
      likedTracks?: Track[];
      savedAlbums?: AlbumSummary[];
      favoriteArtists?: ArtistSummary[];
      recentSearches?: string[];
      preferences?: Partial<UserPreferences>;
    }): Promise<{ restoredItems: number }> => {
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
          };
          await savePlaylist(cleanPl);
          restoredItems++;
        }
        if (validPlaylists.length > 0) {
          const merged = await loadPlaylists();
          setPlaylists(merged);
        }
      }

      if (Array.isArray(payload.likedTracks)) {
        const validTracks = payload.likedTracks
          .filter((t): t is Track => Boolean(t && typeof t.id === 'string' && typeof t.title === 'string'))
          .slice(0, 250);
        for (const tr of validTracks) {
          await setLikedTrackLocal(tr, true);
          restoredItems++;
        }
        if (validTracks.length > 0) {
          setLikedTracks(await loadLikedTracks());
        }
      }

      if (Array.isArray(payload.savedAlbums)) {
        const validAlbums = payload.savedAlbums
          .filter((a): a is AlbumSummary => Boolean(a && typeof a.id === 'string' && typeof a.title === 'string'))
          .slice(0, 120);
        for (const alb of validAlbums) {
          await setSavedAlbumLocal(alb, true);
          restoredItems++;
        }
        if (validAlbums.length > 0) {
          setSavedAlbums(await loadSavedAlbums());
        }
      }

      if (Array.isArray(payload.favoriteArtists)) {
        const validArtists = payload.favoriteArtists
          .filter((a): a is ArtistSummary => Boolean(a && typeof a.id === 'string' && typeof a.name === 'string'))
          .slice(0, 120);
        for (const art of validArtists) {
          await setFavoriteArtistLocal(art, true);
          restoredItems++;
        }
        if (validArtists.length > 0) {
          setFavoriteArtists(await loadFavoriteArtists());
        }
      }

      if (Array.isArray(payload.recentSearches)) {
        const validSearches = payload.recentSearches
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .slice(0, 12);
        if (validSearches.length > 0) {
          await saveRecentSearches(validSearches);
          setRecentSearches(validSearches);
          restoredItems += validSearches.length;
        }
      }

      if (payload.preferences && typeof payload.preferences === 'object') {
        const nextPrefs: UserPreferences = {
          ...prefsRef.current,
          ...payload.preferences,
        };
        setPreferences(nextPrefs);
        await savePreferences(nextPrefs);
        restoredItems++;
      }

      return { restoredItems };
    },
    []
  );

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const next = { ...prefsRef.current, ...patch };
      setPreferences(next);
      try {
        if (patch.theme !== undefined) localStorage.setItem('wc_theme', next.theme);
        if (patch.accentColor !== undefined) localStorage.setItem('wc_accent', next.accentColor);
      } catch {}
      await savePreferences(next);
      if (userRef.current && next.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPreferencesToCloud(userRef.current, next).catch(() => {});
      }
    },
    []
  );

  const applyEqPreset = useCallback(
    async (presetName: string) => {
      const bands = EQ_PRESETS[presetName];
      if (!bands) return;
      await updatePreferences({
        eqEnabled: presetName !== 'Flat',
        eqPreset: presetName,
        eqBands: [...bands],
      });
    },
    [updatePreferences]
  );

  // Auth wrappers
  const loginGoogle = useCallback(async () => {
    const signedInUser = await signInWithGooglePopup();
    setAuthModalOpen(false);
    pushToast(`Signed in as ${signedInUser.displayName || signedInUser.email}`, 'success');
  }, [pushToast]);

  const loginEmail = useCallback(
    async (email: string, password: string) => {
      const signedInUser = await signInWithEmail(email, password);
      setAuthModalOpen(false);
      pushToast(`Signed in as ${signedInUser.displayName || signedInUser.email}`, 'success');
    },
    [pushToast]
  );

  const registerEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const created = await signUpWithEmail(email, password, displayName);
      setAuthModalOpen(false);
      pushToast(
        created.emailVerified
          ? `Welcome, ${displayName || created.email}!`
          : 'Account created. Verify your email to enable cloud sync — local listening works right away.',
        'success'
      );
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    await logoutUser();
    pushToast('Signed out. Continuing in Guest Mode with your local library.');
  }, [pushToast]);

  const triggerQuickSearch = useCallback((q: string) => {
    setQuickSearchQuery(q);
    setActiveSection('search');
  }, []);

  const registerYouTubeController = useCallback((ctrl: YouTubeController | null) => {
    ytControllerRef.current = ctrl;
  }, []);

  const handleYouTubeState = useCallback((playing: boolean) => {
    setIsPlaying(playing);
  }, []);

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
      setPlayerError(msg);
      setIsPlaying(false);
      pushToast(msg, 'error');
    },
    [pushToast]
  );

  // Sync Spotify Library (Playlists + Saved Songs + Saved Albums)
  const syncSpotifyLibrary = useCallback(
    async (silent = false) => {
      setSpotifySyncing(true);
      try {
        const res = await fetch('/api/spotify/sync', {
          method: 'POST',
          headers: buildIntegrationHeaders(),
          credentials: 'include',
        });
        if (res.status === 401) {
          const errBody = (await res.json().catch(() => ({}))) as { expired?: boolean; error?: string };
          if (errBody.expired) {
            spotifySessionTokenRef.current = null;
            setSpotifySessionToken(null);
            setSpotifyPlaylists([]);
            setSpotifyLibrary(null);
            await saveAccountIntegrationCache(getAccountOwnerKey(), {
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
        setSpotifyLibrary(lib);
        if (Array.isArray(lib.playlists)) {
          setSpotifyPlaylists(lib.playlists);
        }
        await saveAccountIntegrationCache(getAccountOwnerKey(), {
          spotifySessionId: spotifySessionTokenRef.current,
          spotifyLibrary: lib,
        }).catch(() => {});

        if (!silent) {
          pushToast(
            `Synced ${lib.playlists.length} playlists and ${lib.savedTracks.length} saved songs from Spotify.`,
            'success'
          );
        }
      } catch {
        if (!silent) {
          pushToast('Unable to synchronize Spotify library right now.', 'error');
        }
      } finally {
        setSpotifySyncing(false);
      }
    },
    [buildIntegrationHeaders, getAccountOwnerKey, pushToast]
  );

  // Optional Official Spotify OAuth Management
  const refreshSpotifyStatus = useCallback(async () => {
    try {
      const headers = buildIntegrationHeaders();
      const res = await fetch('/api/spotify/status', { headers, credentials: 'include' });
      if (!res.ok) return;
      const status = (await res.json()) as SpotifyConnectionStatus;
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
          await saveAccountIntegrationCache(getAccountOwnerKey(), {
            spotifySessionId: null,
            spotifyLibrary: null,
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore transient status check errors
    }
  }, [buildIntegrationHeaders, getAccountOwnerKey, syncSpotifyLibrary]);

  // Swap isolated local library/likes/history cleanly between Personal & Brand YouTube Music profiles
  const switchLibraryScope = useCallback(
    async (nextScope: string, opts?: { preserveCurrentIfMissing?: boolean }) => {
      const prevScope = activeLibraryScopeRef.current;
      if (prevScope === nextScope) return;
      switchingScopeRef.current = true;
      try {
        if (prevScope !== 'default') {
          await saveProfileLibrarySnapshot(prevScope, {
            playlists: playlistsRef.current,
            likedTracks: likedTracksRef.current,
            savedAlbums: savedAlbumsRef.current,
            favoriteArtists: favoriteArtistsRef.current,
            history: historyRef.current,
          }).catch(() => {});
        }

        if (nextScope === 'default') {
          const [pls, liked, albums, artists, hist] = await Promise.all([
            loadPlaylists(),
            loadLikedTracks(),
            loadSavedAlbums(),
            loadFavoriteArtists(),
            loadHistory(),
          ]);
          activeLibraryScopeRef.current = 'default';
          setPlaylists(pls);
          setLikedTracks(liked);
          setSavedAlbums(albums);
          setFavoriteArtists(artists);
          setHistory(hist);
          return;
        }

        const existing = await loadProfileLibrarySnapshot(nextScope);
        activeLibraryScopeRef.current = nextScope;
        if (existing) {
          setPlaylists(existing.playlists);
          setLikedTracks(existing.likedTracks);
          setSavedAlbums(existing.savedAlbums);
          setFavoriteArtists(existing.favoriteArtists);
          setHistory(existing.history);
        } else if (opts?.preserveCurrentIfMissing) {
          await saveProfileLibrarySnapshot(nextScope, {
            playlists: playlistsRef.current,
            likedTracks: likedTracksRef.current,
            savedAlbums: savedAlbumsRef.current,
            favoriteArtists: favoriteArtistsRef.current,
            history: historyRef.current,
          }).catch(() => {});
        } else {
          setPlaylists([]);
          setLikedTracks([]);
          setSavedAlbums([]);
          setFavoriteArtists([]);
          setHistory([]);
        }
      } finally {
        switchingScopeRef.current = false;
      }
    },
    []
  );

  // ListenBrainz, Last.fm & Discord status refresh
  const refreshIntegrationsStatus = useCallback(async () => {
    try {
      const headers = buildIntegrationHeaders();
      const [lbRes, lfmRes, dcRes] = await Promise.all([
        fetch('/api/integrations/listenbrainz/status', { headers, credentials: 'include' }),
        fetch('/api/integrations/lastfm/status', { headers, credentials: 'include' }),
        fetch('/api/integrations/discord/status', { headers, credentials: 'include' }),
      ]);
      if (lbRes.ok) {
        const lb = (await lbRes.json()) as ListenBrainzConnectionStatus;
        setListenBrainzStatus(lb);
        if (!lb.connected && prefsRef.current.listenBrainzEnabled) {
          updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' }).catch(() => {});
        }
      }
      if (lfmRes.ok) {
        const lfm = (await lfmRes.json()) as LastFmConnectionStatus;
        setLastFmStatus(lfm);
        if (!lfm.connected && prefsRef.current.lastFmEnabled) {
          updatePreferences({ lastFmEnabled: false, lastFmUsername: '' }).catch(() => {});
        }
      }
      if (dcRes.ok) {
        const dc = (await dcRes.json()) as DiscordConnectionStatus;
        setDiscordStatus(dc);
      }
    } catch {
      // Non-fatal integration status refresh
    }
  }, [buildIntegrationHeaders]);

  // YouTube Music Account & Library Synchronization
  const refreshYtMusicStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ytmusic/status', {
        headers: buildIntegrationHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const status = (await res.json()) as YouTubeMusicAccountStatus;
        setYtMusicStatus(status);
        if (status.connected && status.activeProfile?.id) {
          const scopeKey = `${getAccountOwnerKey()}:yt_${status.activeProfile.id}`;
          await switchLibraryScope(scopeKey, {
            preserveCurrentIfMissing: !status.activeProfile.isBrandAccount,
          });
        } else {
          await switchLibraryScope('default');
        }
        if (status.expired) {
          ytMusicSessionTokenRef.current = null;
          setYtMusicSessionToken(null);
          await saveAccountIntegrationCache(getAccountOwnerKey(), {
            ytMusicSessionId: null,
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore transient status error
    }
  }, [buildIntegrationHeaders, getAccountOwnerKey, switchLibraryScope]);

  const applyYouTubeMusicLibrary = useCallback((lib: YouTubeMusicLibrarySync) => {
    setYtMusicLibrary(lib);

    if (lib.likedTracks?.length) {
      setLikedTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const added = lib.likedTracks.filter((t) => !existingIds.has(t.id));
        return added.length > 0 ? [...added, ...prev] : prev;
      });
    }
    if (lib.savedAlbums?.length) {
      setSavedAlbums((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const added = lib.savedAlbums.filter((a) => !existingIds.has(a.id));
        return added.length > 0 ? [...added, ...prev] : prev;
      });
    }
    if (lib.followedArtists?.length) {
      setFavoriteArtists((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const added = lib.followedArtists.filter((a) => !existingIds.has(a.id));
        return added.length > 0 ? [...added, ...prev] : prev;
      });
    }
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
      setYtMusicSyncing(true);
      try {
        const res = await fetch('/api/ytmusic/library', {
          method: 'POST',
          headers: buildIntegrationHeaders(),
          credentials: 'include',
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => null)) as {
            expired?: boolean;
            error?: string;
          } | null;
          if (errData?.expired) {
            ytMusicSessionTokenRef.current = null;
            setYtMusicSessionToken(null);
            await saveAccountIntegrationCache(getAccountOwnerKey(), {
              ytMusicSessionId: null,
            }).catch(() => {});
            await signOutYouTubeMusicGoogle().catch(() => {});
            setYtMusicStatus((prev) =>
              prev ? { ...prev, connected: false, expired: true, error: errData.error } : null
            );
          }
          if (!silent) {
            pushToast(errData?.error || 'Sign in to YouTube Music to synchronize your library.', 'info');
          }
          return;
        }
        const lib = (await res.json()) as YouTubeMusicLibrarySync;
        applyYouTubeMusicLibrary(lib);
        await saveAccountIntegrationCache(getAccountOwnerKey(), {
          ytMusicSessionId: ytMusicSessionTokenRef.current,
          ytMusicLibrary: lib,
        }).catch(() => {});
        await refreshYtMusicStatus();

        if (!silent) {
          if (lib.apiNotice && lib.playlists.length === 0 && lib.likedTracks.length === 0) {
            pushToast(lib.apiNotice, 'info');
          } else {
            pushToast('Synchronized YouTube Music library.', 'success');
          }
        }
      } catch {
        if (!silent) {
          pushToast('Unable to synchronize YouTube Music library right now.', 'error');
        }
      } finally {
        setYtMusicSyncing(false);
      }
    },
    [applyYouTubeMusicLibrary, buildIntegrationHeaders, getAccountOwnerKey, pushToast, refreshYtMusicStatus]
  );

  // Per-account isolation when Firebase Auth user changes (or boots)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const ownerKey = user?.uid || 'guest';

    (async () => {
      try {
        const cached = await loadAccountIntegrationCache(ownerKey);
        if (cancelled) return;

        const nextSpToken = typeof cached.spotifySessionId === 'string' ? cached.spotifySessionId : null;
        const nextYtmToken = typeof cached.ytMusicSessionId === 'string' ? cached.ytMusicSessionId : null;
        spotifySessionTokenRef.current = nextSpToken;
        setSpotifySessionToken(nextSpToken);
        ytMusicSessionTokenRef.current = nextYtmToken;
        setYtMusicSessionToken(nextYtmToken);

        const cachedSpLib = (cached.spotifyLibrary as SpotifyLibrarySync | undefined) || null;
        const cachedYtmLib = (cached.ytMusicLibrary as YouTubeMusicLibrarySync | undefined) || null;
        setSpotifyLibrary(cachedSpLib);
        setSpotifyPlaylists(cachedSpLib?.playlists || []);
        setYtMusicLibrary(cachedYtmLib);
        if (cachedYtmLib) {
          applyYouTubeMusicLibrary(cachedYtmLib);
        }

        // Check URL callback flags if user returned in the same browser tab
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          const spFlag = url.searchParams.get('spotify_auth');
          const ytmFlag = url.searchParams.get('ytmusic_auth');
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
          if (ytmFlag) {
            url.searchParams.delete('ytmusic_auth');
            url.searchParams.delete('message');
            touched = true;
            if (ytmFlag === 'ok') {
              pushToast('Connected to YouTube Music.', 'success');
            } else {
              pushToast(msgFlag || 'YouTube Music sign-in did not complete.', 'info');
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
        ]);
      } catch {
        // Ignore transient hydration issues
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    user?.uid,
    applyYouTubeMusicLibrary,
    refreshSpotifyStatus,
    refreshYtMusicStatus,
    refreshIntegrationsStatus,
    pushToast,
  ]);

  // Auto-sync connected accounts cleanly when YouTube Music connects
  useEffect(() => {
    if (ytMusicStatus?.connected && prefsRef.current.ytMusicLibrarySyncEnabled !== false) {
      const stale = !ytMusicLibrary || Date.now() - ytMusicLibrary.syncedAt > 15 * 60 * 1000;
      if (stale) {
        syncYtMusicLibrary(true).catch(() => {});
      }
    }
  }, [ytMusicStatus?.connected, ytMusicLibrary, syncYtMusicLibrary]);

  // Listen for OAuth popup postMessage completions (Spotify, Google/YouTube, Last.fm, Discord)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      if (event.data?.type === 'SPOTIFY_AUTH_SUCCESS') {
        const token = typeof event.data.sessionToken === 'string' ? event.data.sessionToken : null;
        if (token) {
          spotifySessionTokenRef.current = token;
          setSpotifySessionToken(token);
          spotifyPlayer.setSessionToken(token);
          saveAccountIntegrationCache(getAccountOwnerKey(), { spotifySessionId: token }).catch(() => {});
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
      } else if (event.data?.type === 'YTMUSIC_AUTH_SUCCESS') {
        const token = typeof event.data.sessionToken === 'string' ? event.data.sessionToken : null;
        if (token) {
          ytMusicSessionTokenRef.current = token;
          setYtMusicSessionToken(token);
          saveAccountIntegrationCache(getAccountOwnerKey(), { ytMusicSessionId: token }).catch(() => {});
        }
        setYtMusicConnecting(false);
        refreshYtMusicStatus()
          .then(() => {
            if (prefsRef.current.ytMusicLibrarySyncEnabled !== false) {
              return syncYtMusicLibrary(false);
            }
          })
          .catch(() => {});
        pushToast(
          `Connected to YouTube Music as ${event.data.activeProfile?.name || 'Google Account'}.`,
          'success'
        );
      } else if (event.data?.type === 'YTMUSIC_AUTH_ERROR') {
        setYtMusicConnecting(false);
        pushToast(event.data.error || 'Could not sign in to YouTube Music.', 'error');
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
    refreshYtMusicStatus,
    refreshIntegrationsStatus,
    syncYtMusicLibrary,
    pushToast,
  ]);

  // Audio Source Registry & Management Actions
  const refreshAudioSources = useCallback(async (forceRefresh = false) => {
    setAudioSourcesLoading(true);
    try {
      const p = prefsRef.current;
      const headers = buildIntegrationHeaders(true);
      const res = await fetch('/api/sources/registry', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          sourceOrder: p.audioSourceOrder,
          disabledSources: p.disabledAudioSources,
          customAddons: p.customAudioAddons || [],
          webdavSources: p.webdavSources || [],
          refresh: forceRefresh,
          localTrackCount: localFilesRef.current.length,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { sources?: AudioSourceDescriptor[] };
        if (Array.isArray(json.sources)) {
          setAudioSources(json.sources);
        }
      }
    } catch {
      // Ignore transient refresh failure
    } finally {
      setAudioSourcesLoading(false);
    }
  }, [buildIntegrationHeaders]);

  const connectSpotify = useCallback(async () => {
    setSpotifyConnecting(true);
    try {
      const res = await fetch('/api/spotify/auth/url', {
        headers: buildIntegrationHeaders(),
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
        headers: buildIntegrationHeaders(),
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
    await saveAccountIntegrationCache(getAccountOwnerKey(), {
      spotifySessionId: null,
      spotifyLibrary: null,
    }).catch(() => {});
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
        headers: buildIntegrationHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { tracks?: Track[] };
      return Array.isArray(data.tracks) ? data.tracks : [];
    },
    [buildIntegrationHeaders, spotifyLibrary]
  );

  const loadSpotifySavedTracks = useCallback(async (): Promise<Track[]> => {
    if (spotifyLibrary?.savedTracks && spotifyLibrary.savedTracks.length > 0) {
      return spotifyLibrary.savedTracks;
    }
    const res = await fetch('/api/spotify/saved-tracks', {
      headers: buildIntegrationHeaders(),
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: Track[] };
    return Array.isArray(data.tracks) ? data.tracks : [];
  }, [buildIntegrationHeaders, spotifyLibrary]);

  const importPlaylistToLibrary = useCallback(
    async (name: string, description: string, tracks: Track[], artwork?: string): Promise<Playlist> => {
      const now = Date.now();
      const playlist: Playlist = {
        id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim().slice(0, 120) || 'Imported Playlist',
        description: description.trim().slice(0, 500),
        artwork: artwork || tracks[0]?.artwork,
        tracks: tracks.slice(0, 100),
        createdAt: now,
        updatedAt: now,
      };
      if (activeLibraryScopeRef.current === 'default') {
        await savePlaylist(playlist);
      }
      setPlaylists((prev) => [playlist, ...prev]);
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, playlist, prefsRef.current).catch(() => {});
      }
      pushToast(`Imported "${playlist.name}" (${playlist.tracks.length} tracks) to Library.`, 'success');
      return playlist;
    },
    [pushToast]
  );

  const connectListenBrainz = useCallback(
    async (token: string): Promise<{ ok: boolean; message: string }> => {
      const clean = token.trim();
      if (!clean) {
        return { ok: false, message: 'Enter your ListenBrainz user token.' };
      }
      try {
        const res = await fetch('/api/integrations/listenbrainz/validate', {
          method: 'POST',
          headers: buildIntegrationHeaders(true),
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
        headers: buildIntegrationHeaders(),
        credentials: 'include',
      });
    } catch {}
    setListenBrainzStatus({ connected: false });
    await updatePreferences({ listenBrainzEnabled: false, listenBrainzUsername: '' });
    pushToast('ListenBrainz disconnected.', 'info');
  }, [buildIntegrationHeaders, pushToast, updatePreferences]);

  const connectLastFm = useCallback(async () => {
    setLastFmConnecting(true);
    try {
      const res = await fetch('/api/integrations/lastfm/auth/url', {
        headers: buildIntegrationHeaders(),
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
        headers: buildIntegrationHeaders(),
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
    setDiscordConnecting(true);
    try {
      const res = await fetch('/api/integrations/discord/auth/url', {
        headers: buildIntegrationHeaders(),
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
        headers: buildIntegrationHeaders(),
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
    setYtMusicConnecting(true);
    try {
      const urlRes = await fetch('/api/ytmusic/auth/url', {
        headers: buildIntegrationHeaders(),
        credentials: 'include',
      });
      const authData = (await urlRes.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'google-oauth-pkce' | 'firebase-google-popup';
        url?: string;
      } | null;

      // Path A: Server Google OAuth 2.0 Authorization Code + PKCE popup (auto-closes on return)
      if (authData?.ok && authData.url) {
        const popup = window.open(authData.url, 'wavechord_ytmusic_oauth', 'width=520,height=720');
        if (!popup) {
          setYtMusicConnecting(false);
          pushToast('Please allow popups to sign in to YouTube Music.', 'error');
        }
        return;
      }

      // Path B: Zero-config one-click Firebase Google authorization popup (requesting youtube.readonly)
      const googleCred = await signInYouTubeMusicWithGooglePopup();
      const sessionRes = await fetch('/api/ytmusic/auth/google-token', {
        method: 'POST',
        headers: buildIntegrationHeaders(true),
        credentials: 'include',
        body: JSON.stringify(googleCred),
      });

      const sessionJson = (await sessionRes.json().catch(() => null)) as {
        sessionToken?: string;
        status?: YouTubeMusicAccountStatus;
      } | null;

      if (!sessionRes.ok || !sessionJson?.status?.connected) {
        setYtMusicConnecting(false);
        pushToast(sessionJson?.status?.error || 'Could not authorize YouTube Music.', 'error');
        return;
      }

      if (sessionJson.sessionToken) {
        ytMusicSessionTokenRef.current = sessionJson.sessionToken;
        setYtMusicSessionToken(sessionJson.sessionToken);
        await saveAccountIntegrationCache(getAccountOwnerKey(), {
          ytMusicSessionId: sessionJson.sessionToken,
        }).catch(() => {});
      }

      setYtMusicStatus(sessionJson.status);
      if (sessionJson.status.activeProfile?.id) {
        const scopeKey = `${getAccountOwnerKey()}:yt_${sessionJson.status.activeProfile.id}`;
        await switchLibraryScope(scopeKey, {
          preserveCurrentIfMissing: !sessionJson.status.activeProfile.isBrandAccount,
        });
      }
      setYtMusicConnecting(false);
      pushToast(
        `Signed in to YouTube Music as ${sessionJson.status.activeProfile?.name || 'Google Account'}.`,
        'success'
      );
      if (prefsRef.current.ytMusicLibrarySyncEnabled !== false) {
        await syncYtMusicLibrary(false);
      }
      await refreshAudioSources(true);
    } catch (err: any) {
      setYtMusicConnecting(false);
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        pushToast('YouTube Music sign-in cancelled.', 'info');
      } else {
        pushToast(err?.message || 'Unable to sign in to YouTube Music right now.', 'error');
      }
    }
  }, [
    buildIntegrationHeaders,
    getAccountOwnerKey,
    pushToast,
    refreshAudioSources,
    switchLibraryScope,
    syncYtMusicLibrary,
  ]);

  const selectYtMusicProfile = useCallback(
    async (profileId?: string) => {
      try {
        const res = await fetch('/api/ytmusic/auth/profile', {
          method: 'POST',
          headers: buildIntegrationHeaders(true),
          credentials: 'include',
          body: JSON.stringify({ profileId }),
        });
        if (res.ok) {
          const status = (await res.json()) as YouTubeMusicAccountStatus;
          setYtMusicStatus(status);
          if (status.activeProfile?.id) {
            const scopeKey = `${getAccountOwnerKey()}:yt_${status.activeProfile.id}`;
            await switchLibraryScope(scopeKey, {
              preserveCurrentIfMissing: !status.activeProfile.isBrandAccount,
            });
          }
          await updatePreferences({ ytMusicSelectedPageId: profileId });
          pushToast(
            `Listening as ${status.activeProfile?.name || 'selected profile'}.`,
            'success'
          );
          if (prefsRef.current.ytMusicLibrarySyncEnabled !== false) {
            syncYtMusicLibrary(true).catch(() => {});
          }
        }
      } catch {
        pushToast('Unable to switch YouTube Music profile.', 'error');
      }
    },
    [buildIntegrationHeaders, getAccountOwnerKey, switchLibraryScope, updatePreferences, pushToast, syncYtMusicLibrary]
  );

  const disconnectYtMusic = useCallback(async () => {
    try {
      const res = await fetch('/api/ytmusic/auth/disconnect', {
        method: 'POST',
        headers: buildIntegrationHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const status = (await res.json()) as YouTubeMusicAccountStatus;
        setYtMusicStatus(status);
      }
    } catch {
      // Ignore disconnect network error
    }
    await signOutYouTubeMusicGoogle().catch(() => {});
    ytMusicSessionTokenRef.current = null;
    setYtMusicSessionToken(null);
    setYtMusicLibrary(null);
    await switchLibraryScope('default');
    await saveAccountIntegrationCache(getAccountOwnerKey(), {
      ytMusicSessionId: null,
      ytMusicLibrary: null,
    }).catch(() => {});
    await refreshAudioSources(true);
    pushToast('Signed out of YouTube Music.', 'info');
  }, [buildIntegrationHeaders, getAccountOwnerKey, switchLibraryScope, refreshAudioSources, pushToast]);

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
    });
  }, [isPlaying, togglePlayPause, prevTrack, nextTrack, seekTo]);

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
    localFiles.length,
    spotifyStatus?.connected,
    spotifyStatus?.isPremium,
    ytMusicStatus?.connected,
    refreshAudioSources,
  ]);

  const addCustomAddon = useCallback(
    async (addon: CustomAddonConfig) => {
      const existing = prefsRef.current.customAudioAddons || [];
      const filtered = existing.filter((a) => a.id !== addon.id);
      const nextAddons = [...filtered, addon];
      const currentOrder = prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER;
      const nextOrder = currentOrder.includes(addon.id)
        ? currentOrder
        : ['local', addon.id, ...currentOrder.filter((id) => id !== 'local')];
      await updatePreferences({
        customAudioAddons: nextAddons,
        audioSourceOrder: nextOrder,
      });
      pushToast(`Added audio addon "${addon.name}".`, 'success');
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
      pushToast('Removed custom audio addon.', 'info');
    },
    [updatePreferences, pushToast]
  );

  const addWebDavSource = useCallback(
    async (source: WebDavSourceConfig) => {
      const existing = prefsRef.current.webdavSources || [];
      const nextList = [...existing.filter((w) => w.id !== source.id), source];
      const currentOrder = prefsRef.current.audioSourceOrder || DEFAULT_AUDIO_SOURCE_ORDER;
      const nextOrder = currentOrder.includes(source.id)
        ? currentOrder
        : ['local', source.id, ...currentOrder.filter((id) => id !== 'local')];
      await updatePreferences({
        webdavSources: nextList,
        audioSourceOrder: nextOrder,
      });
      pushToast(`Connected WebDAV collection "${source.name}".`, 'success');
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
      pushToast('Removed WebDAV collection.', 'info');
    },
    [updatePreferences, pushToast]
  );

  const restoreDefaultAudioSourceOrder = useCallback(async () => {
    const customIds = (prefsRef.current.customAudioAddons || []).map((a) => a.id);
    const webdavIds = (prefsRef.current.webdavSources || []).map((w) => w.id);
    const nextOrder = [
      'local',
      ...customIds,
      ...webdavIds,
      'spotify',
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
          audioEngine.stop();
          await spotifyPlayer.playUri(candidate.track.playbackRef, resumePosition);
        } else {
          spotifyPlayer.pause().catch(() => {});
          await audioEngine.loadAndPlay(candidate.track.playbackRef, {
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
              audioEngine.play().catch(() => {});
            } else if (!remote.isPlaying) {
              audioEngine.pause();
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

  const joinListenTogetherRoom = useCallback(
    async (rawCode: string): Promise<boolean> => {
      setListenTogetherBusy(true);
      setListenTogetherError(null);
      setListenTogetherSyncNote(null);
      try {
        const joined = await joinListenTogetherSession(userRef.current, rawCode);
        setListenTogetherSession(joined);
        setActiveSessionCode(joined.sessionCode);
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
    [pushToast]
  );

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
      user,
      authReady,
      isGuestMode: !user,
      firebaseAvailable: isFirebaseConfigured,
      loginGoogle,
      loginEmail,
      registerEmail,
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
      ytMusicLibrary,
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
      likedTracks,
      isTrackLiked,
      toggleLikeTrack,
      savedAlbums,
      isAlbumSaved,
      toggleSaveAlbum,
      favoriteArtists,
      isArtistFavorited,
      toggleFavoriteArtist,
      playlists,
      createPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      history,
      listeningStats,
      clearHistory,
      resetListeningStats,
      recentSearches,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      localFiles,
      offlineFiles,
      downloadProgress,
      storageStats,
      importLocalAudioFiles,
      downloadTrackForOffline,
      removeStoredAudio,
      clearOfflineDownloads,
      restoreBackupData,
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
      user,
      authReady,
      loginGoogle,
      loginEmail,
      registerEmail,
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
      ytMusicLibrary,
      startYtMusicSignIn,
      refreshYtMusicStatus,
      selectYtMusicProfile,
      disconnectYtMusic,
      syncYtMusicLibrary,
      activePlaybackEngine,
      queue,
      currentIndex,
      currentTrack,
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
      likedTracks,
      isTrackLiked,
      toggleLikeTrack,
      savedAlbums,
      isAlbumSaved,
      toggleSaveAlbum,
      favoriteArtists,
      isArtistFavorited,
      toggleFavoriteArtist,
      playlists,
      createPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      history,
      listeningStats,
      clearHistory,
      resetListeningStats,
      recentSearches,
      addRecentSearch,
      removeRecentSearch,
      clearRecentSearches,
      localFiles,
      offlineFiles,
      downloadProgress,
      storageStats,
      importLocalAudioFiles,
      downloadTrackForOffline,
      removeStoredAudio,
      clearOfflineDownloads,
      restoreBackupData,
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
