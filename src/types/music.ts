export type MusicProviderId =
  | 'saavn'
  | 'audius'
  | 'itunes'
  | 'jamendo'
  | 'youtube'
  | 'deezer'
  | 'spotify'
  | 'local'
  | 'addon'
  | 'webdav'
  | 'smb';

export type PlaybackSourceStatus = 'full-audio' | 'official-video' | 'preview-only' | 'unavailable';

export type AudioCodec =
  | 'FLAC'
  | 'ALAC'
  | 'WAV'
  | 'AAC'
  | 'MP3'
  | 'OPUS'
  | 'OGG'
  | 'UNKNOWN';

export interface AudioStreamInfo {
  codec: AudioCodec;
  container?: string;
  bitrateKbps?: number;
  sampleRateHz?: number;
  bitDepth?: number;
  channels?: number;
  isLossless: boolean;
  sourceId: string;
  sourceName: string;
  matchConfidence?: number; // 0 - 1
  matchReason?: string;
  verifiedByHeader?: boolean;
  manifestType?: 'none' | 'hls' | 'dash';
  audioMode?: 'stereo' | 'atmos';
}

export type SourceHealthState =
  | 'connected'
  | 'checking'
  | 'no_matching_track'
  | 'unavailable'
  | 'invalid_manifest'
  | 'auth_required'
  | 'unsupported_format';

export type AudioSourceType = 'builtin' | 'local' | 'addon' | 'webdav' | 'smb';

export interface AudioSourceCapabilities {
  supportsSearch: boolean;
  supportsFullPlayback: boolean;
  supportsLossless: boolean;
  supportsDownloads: boolean;
  supportsRangeRequests: boolean;
  supportedFormats: AudioCodec[];
  maxQualityLabel: string;
  requiresAuth: boolean;
}

export interface AddonSettingSchema {
  key: string;
  label: string;
  type: 'select' | 'boolean' | 'text';
  options?: { value: string; label: string }[];
  defaultValue?: string | boolean;
  description?: string;
}

export interface AddonManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  icon?: string;
  resources: string[];
  formats?: string[];
  quality?: string;
  allowDownloads?: boolean;
  requiresAuth?: boolean;
  bitchordAuth?: boolean;
  checkValidLossless?: boolean;
  authHeaderName?: string;
  searchPath?: string;
  streamPathTemplate?: string;
  settings?: AddonSettingSchema[];
}

export interface CustomAddonConfig {
  id: string;
  baseUrl: string;
  manifestUrl: string;
  name: string;
  version: string;
  description?: string;
  icon?: string;
  authToken?: string;
  authHeaderName?: string;
  allowDownloads: boolean;
  supportedFormats: AudioCodec[];
  maxQualityLabel: string;
  requiresAuth: boolean;
  bitchordAuth?: boolean;
  checkValidLossless?: boolean;
  searchPath: string;
  streamPathTemplate?: string;
  settingsSchema?: AddonSettingSchema[];
  addedAt: number;
}

export interface WebDavSourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  username?: string;
  password?: string;
  musicPath?: string;
  allowDownloads: boolean;
  addedAt: number;
}

export interface SmbSourceConfig {
  id: string;
  name: string;
  host: string;
  port?: number;
  shareName: string;
  folderPath?: string;
  username?: string;
  password?: string;
  gatewayUrl?: string;
  allowDownloads: boolean;
  addedAt: number;
}

export interface SpotifyAccountProfile {
  id: string;
  displayName: string;
  email?: string;
  product: string; // 'premium' | 'free' | 'open'
  isPremium: boolean;
  country?: string;
  avatarUrl?: string;
}

export interface SpotifyConnectionStatus {
  configured: boolean;
  connected: boolean;
  expired?: boolean;
  profile: SpotifyAccountProfile | null;
  isPremium: boolean;
  requiresPremiumForPlayback: boolean;
  reason?: string;
  apiNotice?: string;
}

export interface SpotifyLibrarySync {
  syncedAt: number;
  profile: SpotifyAccountProfile | null;
  savedTracks: Track[];
  playlists: Playlist[];
  savedAlbums: AlbumSummary[];
  apiNotice?: string;
}

export interface YouTubeMusicProfile {
  id: string;
  pageId?: string; // SubAccountId / onBehalfOfUser for Brand accounts or Channel ID
  name: string;
  handle?: string;
  byline?: string; // e.g. "Personal account" or "Brand account • 1.2K subscribers"
  avatarUrl?: string;
  isBrandAccount: boolean;
  isSelected: boolean;
}

export interface YouTubeMusicDeviceCode {
  userCode: string;
  verificationUrl: string;
  expiresIn: number;
  interval: number;
  issuedAt: number;
}

export interface YouTubeMusicAccountStatus {
  connected: boolean;
  expired?: boolean;
  authMode?: 'google-oauth' | 'firebase-google' | 'innertube-device';
  googleOAuthConfigured?: boolean;
  authPending: boolean;
  deviceCode: YouTubeMusicDeviceCode | null;
  activeProfile: YouTubeMusicProfile | null;
  availableProfiles: YouTubeMusicProfile[];
  lastSyncedAt?: number;
  supportedQualityLabel: string;
  premiumVerified?: boolean;
  premiumNotice?: string;
  error?: string;
  apiNotice?: string;
}

export interface DiscordAccountProfile {
  id: string;
  username: string;
  globalName?: string;
  avatarUrl?: string;
}

export interface DiscordConnectionStatus {
  configured: boolean;
  connected: boolean;
  profile: DiscordAccountProfile | null;
  rpcSupportedInBrowser: boolean;
  rpcNotice?: string;
  reason?: string;
}

export interface ListenBrainzConnectionStatus {
  connected: boolean;
  username?: string;
}

export interface LastFmConnectionStatus {
  configured: boolean;
  connected: boolean;
  username?: string;
  reason?: string;
}

export interface YouTubeMusicLibraryPlaylistSummary {
  id: string;
  playlistId: string;
  title: string;
  subtitle: string;
  artwork: string;
  ownerName?: string;
  description?: string;
  trackCount?: number;
  privacy?: 'public' | 'unlisted' | 'private' | 'unknown';
  ytProfileId?: string;
  tracks?: Track[];
}

export interface YouTubeMusicPaginationState {
  hasMore: boolean;
  nextContinuation?: string | null;
  incompleteReason?: string;
}

export interface YouTubeMusicPlaylistDetail {
  playlistId: string;
  title: string;
  description: string;
  ownerName?: string;
  artwork: string;
  trackCount: number;
  tracks: Track[];
  accessClient: 'TV' | 'YTMUSIC';
  truncated?: boolean;
  hasMore?: boolean;
  nextContinuation?: string | null;
  incompleteReason?: string;
  notice?: string;
}

export interface YouTubeMusicCollectionSupport {
  savedAlbums: 'supported' | 'empty_or_unsupported';
  followedArtists: 'supported' | 'empty_or_unsupported';
  note?: string;
}

export interface YouTubeMusicLibrarySync {
  schemaVersion?: number;
  syncedAt: number;
  activeProfile: YouTubeMusicProfile | null;
  likedTracks: Track[];
  likedPagination?: YouTubeMusicPaginationState;
  playlists: YouTubeMusicLibraryPlaylistSummary[];
  savedAlbums: AlbumSummary[];
  followedArtists: ArtistSummary[];
  historyTracks: Track[];
  historyPagination?: YouTubeMusicPaginationState;
  recommendations: Track[];
  mixes: {
    id: string;
    title: string;
    subtitle: string;
    artwork: string;
    tracks: Track[];
  }[];
  collectionSupport?: YouTubeMusicCollectionSupport;
  apiNotice?: string;
}

export interface HistoryEntry {
  eventId: string;
  track: Track;
  playedAt: number | null;
  source: 'local' | 'youtube_music';
  ytProfileId?: string;
  remoteOrderIndex?: number;
}


export interface AudioSourceDescriptor {
  id: string;
  name: string;
  type: AudioSourceType;
  description: string;
  iconKey: string;
  iconUrl?: string;
  enabled: boolean;
  priority: number;
  health: SourceHealthState;
  healthMessage: string;
  lastCheckedAt?: number;
  capabilities: AudioSourceCapabilities;
  removable?: boolean;
  configurable?: boolean;
  baseUrl?: string;
  version?: string;
  settingsSchema?: AddonSettingSchema[];
}

export interface SourceResolutionAttempt {
  sourceId: string;
  sourceName: string;
  status: SourceHealthState;
  message: string;
  confidence?: number;
  latencyMs?: number;
  codec?: AudioCodec;
  bitrateKbps?: number;
  isLossless?: boolean;
}

export interface ResolvedStreamCandidate {
  sourceId: string;
  sourceName: string;
  provider: MusicProviderId;
  track: Track;
  audioInfo: AudioStreamInfo;
  confidence: number;
  qualityScore: number;
  latencyMs?: number;
}

export interface ResolvedPlaybackSource {
  trackId: string;
  provider: MusicProviderId;
  sourceId: string;
  sourceName: string;
  playbackRef: string;
  audioInfo?: AudioStreamInfo | null;
  qualityScore?: number;
  latencyMs?: number;
  reason: string;
}

export interface TrackCapabilities {
  audioOnly: boolean;
  requiresVisibleVideo: boolean;
  supportsEqualizer: boolean;
  supportsVisualizer: boolean;
  supportsCrossfade: boolean;
  supportsPlaybackSpeed: boolean;
  supportsOfflineDownload: boolean;
  isPreviewOnly: boolean;
  qualityLabel: string;
}

export interface Track {
  id: string;
  provider: MusicProviderId;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  duration: number; // seconds
  playbackRef: string; // direct audio URL, stream proxy ticket URL, YouTube videoId, or IndexedDB local key
  downloadUrl?: string;
  externalUrl?: string;
  genre?: string;
  language?: string;
  releaseYear?: string;
  isrc?: string;
  videoId?: string;
  sourceId?: string;
  sourceName?: string;
  audioInfo?: AudioStreamInfo;
  isExplicit?: boolean;
  isDownloadable?: boolean;
  isOfflineCached?: boolean;
  playbackStatus?: PlaybackSourceStatus;
  musicVideoType?: 'ATV' | 'OMV' | 'UGC' | 'PRIVATELY_OWNED' | 'PODCAST_EPISODE' | 'UNKNOWN';
  musicVerified?: boolean;
  musicFilterReason?: string;
  youtubeCategory?: string;
  isShort?: boolean;
  capabilities: TrackCapabilities;
}

export interface OfficialVideoCandidate {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  artwork: string;
}

export interface ResolvedPlaybackPayload {
  resolved: boolean;
  sourceType: PlaybackSourceStatus;
  track: Track | null;
  audioInfo?: AudioStreamInfo | null;
  sourceId?: string;
  sourceName?: string;
  candidates?: ResolvedStreamCandidate[];
  attempts?: SourceResolutionAttempt[];
  officialVideoCandidate?: OfficialVideoCandidate | null;
  qualityUpgradeAvailable?: boolean;
  reason?: string;
}

export interface ArtistSummary {
  id: string;
  provider: MusicProviderId;
  name: string;
  artwork: string;
  genre?: string;
  followerCount?: number;
  signatureUrl?: string;
}

export interface AlbumSummary {
  id: string;
  provider: MusicProviderId;
  title: string;
  artist: string;
  artwork: string;
  releaseYear?: string;
  trackCount?: number;
  language?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  ownerName?: string;
  trackCount?: number;
  artwork?: string;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
  isSystemMix?: boolean;
  source?: 'local' | 'youtube_music' | 'spotify';
  remotePlaylistId?: string;
  readOnly?: boolean;
  ownerUid?: string;
  ytProfileId?: string;
  privacy?: 'public' | 'unlisted' | 'private' | 'unknown';
  tracksLoaded?: boolean;
  hasMore?: boolean;
  nextContinuation?: string | null;
  truncated?: boolean;
  incompleteReason?: string;
}

export interface LyricWord {
  time: number;
  endTime?: number;
  text: string;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  text: string;
  words?: LyricWord[];
}

export type LyricsProviderId =
  | 'lrc_red'
  | 'lyricsplus'
  | 'unison'
  | 'lrclib'
  | 'netease'
  | 'kugou'
  | 'youtube_music'
  | 'youtube_captions'
  | 'better_lyrics'
  | 'paxsenix'
  | 'simpmusic'
  | 'binilyrics';

export type LyricsSyncType = 'syllable' | 'word' | 'line' | 'plain' | 'none';

export interface LyricsProviderResult {
  providerId: LyricsProviderId;
  providerName: string;
  status: 'found' | 'not_found' | 'error' | 'auth_required';
  syncType: LyricsSyncType;
  lineCount: number;
  lines: LyricLine[];
  plainLyrics?: string;
  attribution?: string;
  errorMessage?: string;
  requiresAuth?: boolean;
}

export interface LyricsPayload {
  status: 'synced' | 'plain' | 'unavailable';
  source: string;
  sourceLabel?: string;
  selectedMode?: 'auto' | LyricsProviderId;
  syncType?: LyricsSyncType;
  attribution?: string;
  lines: LyricLine[];
  plainLyrics?: string;
  hasWordTimestamps?: boolean;
  message?: string;
  providers?: LyricsProviderResult[];
}

export interface ProviderStatus {
  id: MusicProviderId | 'youtube_music' | 'gemini' | 'lrclib' | 'firebase';
  name: string;
  configured: boolean;
  mode: 'active' | 'optional-unconfigured';
  description: string;
}

export interface HomeFeedPayload {
  trending: Track[];
  recommended: Track[];
  featuredAlbums: AlbumSummary[];
  popularArtists: ArtistSummary[];
  discoverNew: Track[];
  dailyMixes: {
    id: string;
    title: string;
    subtitle: string;
    artwork: string;
    tracks: Track[];
  }[];
  languageCollections: {
    language: string;
    label: string;
    tracks: Track[];
  }[];
  providerErrors?: { provider: string; message: string }[];
}

export interface SearchPlaylistSummary {
  id: string;
  playlistId: string;
  title: string;
  subtitle: string;
  artwork: string;
  provider?: MusicProviderId;
}

export interface SearchResponsePayload {
  query: string;
  filter: string;
  tracks: Track[];
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  playlists?: SearchPlaylistSummary[];
  videos: Track[];
  suggestions: string[];
  hasMore?: boolean;
  providerErrors?: { provider: string; message: string }[];
}

export interface AiDiscoveryResponse {
  playlistTitle: string;
  mood: string;
  summary: string;
  intents: string[];
  tracks: Track[];
  providerNotes?: string[];
}

export type ThemeMode = 'light' | 'dark' | 'system' | 'amoled';
export type AccentKey = 'amber' | 'crimson' | 'cobalt' | 'emerald' | 'violet';
export type GlassIntensity = 'subtle' | 'balanced' | 'rich';
export type RepeatMode = 'off' | 'queue' | 'track';
export type AudioQualityPreference = 'standard' | 'high' | 'lossless';

export interface EqualizerBand {
  frequency: number;
  label: string;
  gain: number; // -12 to +12 dB
}

export interface UserPreferences {
  theme: ThemeMode;
  accentColor: AccentKey;
  glassIntensity: GlassIntensity;
  glassIntensityLevel?: number; // 0 - 100 continuous iOS 26 Liquid Glass intensity
  blurIntensity: number; // 0 - 28 px
  dynamicArtworkColors: boolean;
  audioQuality: AudioQualityPreference;
  crossfadeSeconds: number; // 0 - 12
  gaplessPlayback: boolean;
  preferredLanguages: string[];
  explicitFilter: boolean;
  eqEnabled: boolean;
  eqPreset: string;
  eqBands: number[]; // 5 bands: 60, 230, 910, 3600, 14000 Hz
  bassBoost: number; // 0 - 12 dB
  cloudSyncEnabled: boolean;
  reduceMotion: boolean;
  lyricsOffsetMs?: number;
  hideLyricsPreview?: boolean;
  romanizedLyrics?: boolean;
  musicRegion?: string;
  lyricsAutoSelect?: boolean;
  lyricsSourceOrder?: LyricsProviderId[];
  disabledLyricsProviders?: LyricsProviderId[];
  audioSourceOrder?: string[];
  disabledAudioSources?: string[];
  customAudioAddons?: CustomAddonConfig[];
  webdavSources?: WebDavSourceConfig[];
  smbSources?: SmbSourceConfig[];
  sourceConfigs?: Record<string, Record<string, string | boolean>>;
  trackLengthToleranceSec?: number;
  ytMusicLibrarySyncEnabled?: boolean;
  ytMusicSelectedPageId?: string;
  listenBrainzEnabled?: boolean;
  listenBrainzUsername?: string;
  lastFmEnabled?: boolean;
  lastFmUsername?: string;
  discordRichPresenceEnabled?: boolean;
  discordLeadWithSong?: boolean;
  discordShowAudioQuality?: boolean;
  discordCustomizeCard?: boolean;
  discordCustomStatusText?: string;
  discordCustomActivityPrefix?: string;
  discordShowListenButton?: boolean;
  discordShowVisitButton?: boolean;
  discordNoticeDismissed?: boolean;
  directSourceStream?: boolean;
  wifiAudioQuality?: 'Lossless' | 'High' | 'Standard';
  mobileAudioQuality?: 'Lossless' | 'High' | 'Standard';
  dolbyAtmosEnabled?: boolean;
  ytMusicPremiumAudio?: boolean;
  activeAccountHandle?: string;
  activeAccountName?: string;
  autoplay?: boolean;
  downloadQuality?: 'lossless' | 'high' | 'standard';
  downloadOverWifiOnly?: boolean;
  exportCompatibleDownloads?: boolean;
  keepPlaylistsUpdated?: boolean;
  downloadLikedSongs?: boolean;
  showYtmHistoryInRecent?: boolean;
  showYtmLikedSongs?: boolean;
}

export interface ExploreCategory {
  id: string;
  title: string;
  color: string;
  artwork: string;
  query: string;
  kind: 'mood' | 'genre' | 'regional' | 'language';
  innertubeParams?: string;
  innertubeBrowseId?: string;
  languageHint?: string;
}

export interface ExploreCategoryPlaylist {
  id: string;
  title: string;
  subtitle?: string;
  artwork: string;
  provider: 'youtube' | 'saavn';
  playlistId: string;
  trackCount?: number;
}

export interface ExploreCategorySection {
  title: string;
  playlists: ExploreCategoryPlaylist[];
}

export interface ExploreCategoryDetailPayload {
  category: ExploreCategory;
  tracks: Track[];
  albums: AlbumSummary[];
  playlists: ExploreCategoryPlaylist[];
  sections: ExploreCategorySection[];
}

export type SettingsSubView =
  | 'main'
  | 'accountIntegrations'
  | 'listenTogether'
  | 'audioSources'
  | 'audioQuality'
  | 'wifiQuality'
  | 'mobileQuality'
  | 'downloads'
  | 'downloadQuality'
  | 'playback'
  | 'contentPreferences'
  | 'appearance'
  | 'performance'
  | 'localMusic'
  | 'storage'
  | 'backupRestore'
  | 'misc'
  | 'language'
  | 'wearOs';

export interface ListenTogetherPlaybackState {
  trackId: string;
  provider: MusicProviderId | 'custom' | 'webdav' | 'smb';
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  duration: number;
  playbackRef: string;
  videoId?: string;
  isPlaying: boolean;
  positionSeconds: number;
  updatedAtMs: number;
}

export interface ListenTogetherSessionData {
  sessionCode: string;
  hostId: string;
  hostName: string;
  status: 'active' | 'ended';
  playback: ListenTogetherPlaybackState | null;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface ListenTogetherParticipantData {
  participantId: string;
  sessionCode: string;
  displayName: string;
  photoURL?: string;
  isHost: boolean;
  joinedAtMs?: number;
  lastActiveAtMs?: number;
}

export type DownloadQualityTier = 'standard' | 'high' | 'lossless';

export type DownloadTaskStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadTaskItem {
  trackId: string;
  track: Track;
  status: DownloadTaskStatus;
  requestedQuality: DownloadQualityTier;
  actualQualityLabel?: string;
  actualCodec?: AudioCodec;
  actualBitrateKbps?: number;
  isLossless?: boolean;
  receivedBytes: number;
  totalBytes: number | null;
  progressPct: number; // 0 to 100
  speedBytesPerSec: number;
  etaSeconds: number | null;
  supportsRangeResume: boolean;
  errorMessage?: string;
  batchLabel?: string; // e.g., playlist or album title
  batchId?: string;
  createdAt: number;
  updatedAt: number;
}


