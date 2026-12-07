import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { audioEngine, EQ_PRESETS } from '../lib/audioEngine';
import { extractArtworkPalette, type DynamicPalette } from '../lib/colorExtract';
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
  loadFavoriteArtists,
  loadHistory,
  loadLikedTracks,
  loadListeningStats,
  loadPlaylists,
  loadPreferences,
  loadQueueState,
  loadRecentSearches,
  loadSavedAlbums,
  recordActivePlaybackDelta,
  recordHistoryLocal,
  resetListeningStatsLocal,
  saveAudioFile,
  saveCustomLyrics,
  savePlaylist,
  savePreferences,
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
  ExploreCategory,
  HomeFeedPayload,
  LyricsPayload,
  LyricsProviderId,
  OfficialVideoCandidate,
  Playlist,
  ProviderStatus,
  RepeatMode,
  ResolvedPlaybackPayload,
  ResolvedStreamCandidate,
  SourceHealthState,
  SourceResolutionAttempt,
  SpotifyConnectionStatus,
  Track,
  UserPreferences,
  WebDavSourceConfig,
} from '../types/music';
import {
  DEFAULT_AUDIO_SOURCE_ORDER,
  inspectLocalAudioBlob,
  matchLocalLibraryTrack,
} from '../lib/audioSources';
import { spotifyPlayer } from '../lib/spotifyPlayer';
import { LYRICS_PROVIDER_CATALOG } from '../lib/lyricsProviders';
import { loadCachedExploreCategories, saveCachedExploreCategories } from '../lib/exploreCache';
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
  settingsSubView: 'main' | 'audioSources';
  setSettingsSubView: (view: 'main' | 'audioSources') => void;
  openAudioSourcesSettings: () => void;

  // Optional Spotify Integration
  spotifyStatus: SpotifyConnectionStatus | null;
  spotifyConnecting: boolean;
  spotifyPlaylists: Playlist[];
  connectSpotify: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  refreshSpotifyStatus: () => Promise<void>;
  loadSpotifyPlaylistTracks: (playlistId: string) => Promise<Track[]>;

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
  playbackSpeed: number;
  sleepTimerMinutes: number | null;
  sleepTimerEndsAt: number | null;
  dynamicPalette: DynamicPalette;
  playerError: string | null;

  // Player actions
  playTrack: (track: Track, newQueue?: Track[]) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setPlaybackSpeed: (rate: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  addToQueue: (track: Track, playNext?: boolean) => void;
  removeFromQueue: (index: number) => void;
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
  const [playbackSpeed, setPlaybackSpeedState] = useState(1);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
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
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Multi-Source Audio Architecture state
  const [audioSources, setAudioSources] = useState<AudioSourceDescriptor[]>([]);
  const [audioSourcesLoading, setAudioSourcesLoading] = useState(false);
  const [activeAudioInfo, setActiveAudioInfo] = useState<AudioStreamInfo | null>(null);
  const [sourceResolutionAttempts, setSourceResolutionAttempts] = useState<SourceResolutionAttempt[]>([]);
  const [availableStreamCandidates, setAvailableStreamCandidates] = useState<ResolvedStreamCandidate[]>([]);
  const [activeOfficialVideoCandidate, setActiveOfficialVideoCandidate] = useState<OfficialVideoCandidate | null>(null);
  const [officialVideoModal, setOfficialVideoModal] = useState<OfficialVideoCandidate | null>(null);
  const [settingsSubView, setSettingsSubView] = useState<'main' | 'audioSources'>('main');

  // Optional Spotify OAuth state
  const [spotifyStatus, setSpotifyStatus] = useState<SpotifyConnectionStatus | null>(null);
  const [spotifyConnecting, setSpotifyConnecting] = useState(false);
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<Playlist[]>([]);
  const [spotifySessionToken, setSpotifySessionToken] = useState<string | null>(() => {
    try {
      return typeof window !== 'undefined' ? window.sessionStorage.getItem('wc_spotify_session') : null;
    } catch {
      return null;
    }
  });

  const ytControllerRef = useRef<YouTubeController | null>(null);
  const playbackAttemptRef = useRef(0);
  const activeSessionSecRef = useRef(0);
  const pendingStatsSecRef = useRef(0);
  const sessionPlayCountedRef = useRef(false);
  const sessionTrackRef = useRef<Track | null>(null);
  const resolvedCandidatesRef = useRef<ResolvedStreamCandidate[]>([]);
  const failedSourceIdsRef = useRef<Set<string>>(new Set());
  const isFailingOverRef = useRef(false);
  const currentTimeRef = useRef(0);
  const spotifyStatusRef = useRef<SpotifyConnectionStatus | null>(spotifyStatus);
  const spotifySessionTokenRef = useRef<string | null>(spotifySessionToken);
  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);
  const prefsRef = useRef(preferences);
  const userRef = useRef(user);
  const localFilesRef = useRef(localFiles);
  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentTrackRef = useRef(currentTrack);

  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { indexRef.current = currentIndex; }, [currentIndex]);
  useEffect(() => { shuffleRef.current = shuffle; }, [shuffle]);
  useEffect(() => { repeatRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { prefsRef.current = preferences; }, [preferences]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { localFilesRef.current = localFiles; }, [localFiles]);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);
  useEffect(() => { currentTimeRef.current = currentTime; }, [currentTime]);
  useEffect(() => { spotifyStatusRef.current = spotifyStatus; }, [spotifyStatus]);
  useEffect(() => {
    spotifySessionTokenRef.current = spotifySessionToken;
    spotifyPlayer.setSessionToken(spotifySessionToken);
  }, [spotifySessionToken]);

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

  // Apply theme, AMOLED, accent, Liquid Glass, and reduced motion classes cleanly to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark' || preferences.theme === 'amoled') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (preferences.theme === 'amoled') {
      root.classList.add('amoled');
    } else {
      root.classList.remove('amoled');
    }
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
        playbackSpeed,
      }).catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [queue, currentIndex, volume, shuffle, repeatMode, playbackSpeed]);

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
    }, 1000);
    return () => {
      window.clearInterval(timer);
      flushTelemetry(false);
    };
  }, [isPlaying, isBuffering, isResolvingPlayback, currentTrack?.id, flushTelemetry]);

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
          const resolveHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          if (spotifySessionTokenRef.current) {
            resolveHeaders['x-spotify-session'] = spotifySessionTokenRef.current;
          }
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
                  extractArtworkPalette(track.artwork, track.id).then((pal) => {
                    setDynamicPalette(pal);
                  });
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

      // Extract dynamic album artwork colors
      extractArtworkPalette(track.artwork, track.id).then((pal) => {
        setDynamicPalette(pal);
      });

      // Record listening history locally & optionally in cloud
      recordHistoryLocal(track)
        .then(() => loadHistory().then(setHistory))
        .catch(() => {});
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncHistoryToCloud(userRef.current, track, prefsRef.current).catch(() => {});
      }

      // Unified YouTube Video Playback Mode
      if (
        (track.provider === 'youtube' &&
          (track.capabilities.requiresVisibleVideo || track.videoId || track.playbackRef)) ||
        track.playbackStatus === 'official-video'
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
              await spotifyPlayer.playUri(candTrack.playbackRef, 0);
            } else {
              spotifyPlayer.pause().catch(() => {});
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
      if (isPlaying) ytControllerRef.current?.pause();
      else ytControllerRef.current?.play();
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

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      setSleepTimerMinutes(minutes);
      if (minutes === null) {
        setSleepTimerEndsAt(null);
        pushToast('Sleep timer cancelled.');
      } else {
        setSleepTimerEndsAt(Date.now() + minutes * 60 * 1000);
        pushToast(`Sleep timer set for ${minutes} min.`);
      }
    },
    [pushToast]
  );

  // Sleep timer tick
  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    const id = window.setInterval(() => {
      if (Date.now() >= sleepTimerEndsAt) {
        audioEngine.pause();
        ytControllerRef.current?.pause();
        setIsPlaying(false);
        setSleepTimerMinutes(null);
        setSleepTimerEndsAt(null);
        pushToast('Sleep timer finished — playback paused.', 'info');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt, pushToast]);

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
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (spotifySessionTokenRef.current) {
            headers['x-spotify-session'] = spotifySessionTokenRef.current;
          }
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
        nextTrack();
      },
      onError: (msg) => {
        triggerRuntimeFallback(msg);
      },
    });
  }, [nextTrack, triggerRuntimeFallback]);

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

  // Library operations
  const isTrackLiked = useCallback(
    (trackId: string) => likedTracks.some((t) => t.id === trackId),
    [likedTracks]
  );

  const toggleLikeTrack = useCallback(
    async (track: Track) => {
      const exists = likedTracks.some((t) => t.id === track.id);
      const nextLiked = !exists;
      await setLikedTrackLocal(track, nextLiked);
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
      await setSavedAlbumLocal(album, nextSaved);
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
      await setFavoriteArtistLocal(artist, nextSaved);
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
      await savePlaylist(playlist);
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
      await savePlaylist(updated);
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
      await deletePlaylistLocal(id);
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
      await savePlaylist(updated);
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
      await savePlaylist(updated);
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
      await savePlaylist(updated);
      setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)));
      if (userRef.current && prefsRef.current.cloudSyncEnabled && userRef.current.emailVerified) {
        syncPlaylistToCloud(userRef.current, updated, prefsRef.current).catch(() => {});
      }
    },
    [playlists]
  );

  const clearHistory = useCallback(async () => {
    await clearHistoryLocal();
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

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const next = { ...prefsRef.current, ...patch };
      setPreferences(next);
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
    nextTrack();
  }, [nextTrack]);

  const handleYouTubeError = useCallback(
    (msg: string) => {
      setPlayerError(msg);
      setIsPlaying(false);
      pushToast(msg, 'error');
    },
    [pushToast]
  );

  // Optional Official Spotify OAuth Management
  const refreshSpotifyStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (spotifySessionTokenRef.current) {
        headers['x-spotify-session'] = spotifySessionTokenRef.current;
      }
      const res = await fetch('/api/spotify/status', { headers, credentials: 'include' });
      if (!res.ok) return;
      const status = (await res.json()) as SpotifyConnectionStatus;
      setSpotifyStatus(status);
      spotifyStatusRef.current = status;

      if (status.connected) {
        const plRes = await fetch('/api/spotify/playlists', { headers, credentials: 'include' });
        if (plRes.ok) {
          const plJson = (await plRes.json()) as { playlists?: Playlist[] };
          if (Array.isArray(plJson.playlists)) {
            setSpotifyPlaylists(plJson.playlists);
          }
        }
      } else {
        setSpotifyPlaylists([]);
      }
    } catch {
      // Ignore transient status check errors
    }
  }, []);

  useEffect(() => {
    refreshSpotifyStatus();
  }, [refreshSpotifyStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      if (event.data?.type === 'SPOTIFY_AUTH_SUCCESS') {
        const token = typeof event.data.sessionToken === 'string' ? event.data.sessionToken : null;
        if (token) {
          spotifySessionTokenRef.current = token;
          setSpotifySessionToken(token);
          spotifyPlayer.setSessionToken(token);
          try {
            window.sessionStorage.setItem('wc_spotify_session', token);
          } catch {
            // Ignore storage restriction
          }
        }
        setSpotifyConnecting(false);
        refreshSpotifyStatus();
        pushToast(
          event.data.profile?.isPremium
            ? `Connected to Spotify Premium as ${event.data.profile.displayName}.`
            : `Connected to Spotify (${event.data.profile?.displayName || 'Free'}). Playlists and track ID active.`,
          'success'
        );
      } else if (event.data?.type === 'SPOTIFY_AUTH_ERROR') {
        setSpotifyConnecting(false);
        pushToast(event.data.error || 'Could not connect to Spotify.', 'error');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshSpotifyStatus, pushToast]);

  // Audio Source Registry & Management Actions
  const refreshAudioSources = useCallback(async (forceRefresh = false) => {
    setAudioSourcesLoading(true);
    try {
      const p = prefsRef.current;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (spotifySessionTokenRef.current) {
        headers['x-spotify-session'] = spotifySessionTokenRef.current;
      }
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
  }, []);

  const connectSpotify = useCallback(async () => {
    setSpotifyConnecting(true);
    try {
      const res = await fetch('/api/spotify/auth/url');
      const data = (await res.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null;
      if (!res.ok || !data?.ok || !data.url) {
        setSpotifyConnecting(false);
        pushToast(
          data?.error || 'Spotify OAuth is not configured on this server (SPOTIFY_CLIENT_ID missing).',
          'info'
        );
        return;
      }
      const popup = window.open(data.url, 'wavechord_spotify_oauth', 'width=520,height=720');
      if (!popup) {
        setSpotifyConnecting(false);
        pushToast('Please allow popups for this site to connect your Spotify account.', 'error');
      }
    } catch {
      setSpotifyConnecting(false);
      pushToast('Unable to initiate Spotify login right now.', 'error');
    }
  }, [pushToast]);

  const disconnectSpotify = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (spotifySessionTokenRef.current) {
        headers['x-spotify-session'] = spotifySessionTokenRef.current;
      }
      await fetch('/api/spotify/disconnect', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // Ignore network issue on disconnect
    }
    spotifyPlayer.disconnect();
    spotifySessionTokenRef.current = null;
    setSpotifySessionToken(null);
    spotifyStatusRef.current = null;
    try {
      window.sessionStorage.removeItem('wc_spotify_session');
    } catch {
      // Ignore
    }
    setSpotifyPlaylists([]);
    await refreshSpotifyStatus();
    await refreshAudioSources(true);
    pushToast('Disconnected Spotify account.', 'info');
  }, [refreshSpotifyStatus, refreshAudioSources, pushToast]);

  const loadSpotifyPlaylistTracks = useCallback(async (playlistId: string): Promise<Track[]> => {
    const headers: Record<string, string> = {};
    if (spotifySessionTokenRef.current) {
      headers['x-spotify-session'] = spotifySessionTokenRef.current;
    }
    const res = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlistId)}`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: Track[] };
    return Array.isArray(data.tracks) ? data.tracks : [];
  }, []);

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
      spotifyStatus,
      spotifyConnecting,
      spotifyPlaylists,
      connectSpotify,
      disconnectSpotify,
      refreshSpotifyStatus,
      loadSpotifyPlaylistTracks,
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
      playbackSpeed,
      sleepTimerMinutes,
      sleepTimerEndsAt,
      dynamicPalette,
      playerError,
      playTrack,
      togglePlayPause,
      nextTrack,
      prevTrack,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      setPlaybackSpeed,
      setSleepTimer,
      addToQueue,
      removeFromQueue,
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
      spotifyStatus,
      spotifyConnecting,
      spotifyPlaylists,
      connectSpotify,
      disconnectSpotify,
      refreshSpotifyStatus,
      loadSpotifyPlaylistTracks,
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
      playbackSpeed,
      sleepTimerMinutes,
      sleepTimerEndsAt,
      dynamicPalette,
      playerError,
      playTrack,
      togglePlayPause,
      nextTrack,
      prevTrack,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      setPlaybackSpeed,
      setSleepTimer,
      addToQueue,
      removeFromQueue,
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
