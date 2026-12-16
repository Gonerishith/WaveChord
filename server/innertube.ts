import { Innertube, Log, Platform, UniversalCache } from 'youtubei.js';
import type {
  AlbumSummary,
  ArtistSummary,
  AudioCodec,
  Track,
  YouTubeMusicAccountStatus,
  YouTubeMusicDeviceCode,
  YouTubeMusicLibraryPlaylistSummary,
  YouTubeMusicLibrarySync,
  YouTubeMusicPlaylistDetail,
  YouTubeMusicProfile,
} from '../src/types/music.ts';
import type { Request } from 'express';
import { apiCache } from './cache.ts';
import { decryptSecretPayload, encryptSecretPayload, deriveAes256Key } from './netSecurity.ts';
import { parseCookieValue } from './spotify.ts';
import {
  assertValidAccountUid,
  createCredentialVault,
  isValidAccountUid,
} from './credentialVault.ts';
import {
  classifyYtmNextResponse,
  filterGenuineMusicArtists,
  normalizeMusicVideoType,
  parseRawTvTileMusicSignals,
  type YtmNextClassificationResult,
} from '../src/lib/musicFilter.ts';

const DEFAULT_QUALITY_LABEL = 'High (256 kbps AAC / 160 kbps Opus)';
const SERVER_SCOPE_NOTICE =
  'Authenticated on WaveChord server via YouTube TV device-code flow. Encrypted credentials stay on the server only.';

export interface StoredYtmCredentials {
  access_token: string;
  expiry_date: string;
  expires_in?: number;
  refresh_token: string;
  scope?: string;
  token_type?: string;
}

interface PersistedServerYtmRecord {
  credentials: StoredYtmCredentials;
  selectedProfileId?: string;
  selectedPageId?: string;
  profile?: YouTubeMusicProfile | null;
  savedAt: number;
}

interface ServerYtmSessionState {
  ownerKey: string;
  ytPromise: Promise<Innertube> | null;
  yt: Innertube | null;
  credentials: StoredYtmCredentials | null;
  selectedProfileId?: string;
  selectedPageId?: string;
  profileGeneration: number;
  profiles: YouTubeMusicProfile[];
  authPending: boolean;
  deviceCode: YouTubeMusicDeviceCode | null;
  expired?: boolean;
  sessionNeedsRecreate?: boolean;
  authError?: string;
  lastSyncedAt?: number;
  listenersAttached: boolean;
}

export type InnertubeSessionCacheStatus =
  | 'reused'
  | 'waited-inflight'
  | 'created'
  | 'recreated'
  | 'url-cache-hit';

const sessionsByKey = new Map<string, ServerYtmSessionState>();
let logConfigured = false;
let innertubePromise: Promise<Innertube> | null = null;
let cachedAnonInnertube: Innertube | null = null;

function ensureInnertubeLogConfigured(): void {
  if (!logConfigured) {
    Log.setLevel(Log.Level.NONE);
    Platform.shim.eval = async (data: any, env: Record<string, any>) => {
      const code = String(data?.output || '').trim();
      if (!code) return {};
      if (/\breturn\s+process\s*\(/.test(code)) {
        const executor = new Function(code);
        return executor();
      }
      const properties: string[] = [];
      if (typeof env?.n === 'string' && code.includes('nFunction')) {
        properties.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
      }
      if (typeof env?.sig === 'string' && code.includes('sigFunction')) {
        properties.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
      }
      const executor = new Function(`${code}\nreturn { ${properties.join(', ')} };`);
      return executor();
    };
    logConfigured = true;
  }
}

const ytmCredentialVault = createCredentialVault<PersistedServerYtmRecord>();

export function sanitizeYtmOwnerKey(raw?: string | null): string {
  return assertValidAccountUid(raw);
}

/**
 * Validates that a value is a real YouTube Brand/Gaia page ID suitable for
 * InnerTube `onBehalfOfUser`. Strictly rejects synthetic local profile IDs
 * (`ytm_prof_*`, `ytm_personal_default`), channel handles (`@*`), and placeholders.
 */
export function isValidYoutubePageId(raw?: string | null): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('ytm_prof_') ||
    trimmed === 'ytm_personal_default' ||
    trimmed.startsWith('@') ||
    trimmed === 'default' ||
    trimmed === 'none'
  ) {
    return false;
  }
  // Real Google/YouTube Brand Account pageId / Gaia IDs are numeric strings (typically 21 digits)
  return /^\d{8,32}$/.test(trimmed);
}

export function resolveActiveProfileScope(
  profiles: YouTubeMusicProfile[],
  selectedProfileId?: string,
  selectedPageId?: string
): string {
  const active =
    profiles.find((p) => p.isSelected) ||
    (selectedProfileId ? profiles.find((p) => p.id === selectedProfileId) : undefined) ||
    (selectedPageId ? profiles.find((p) => p.pageId === selectedPageId) : undefined) ||
    profiles[0] ||
    null;
  const raw = active?.id || selectedProfileId || selectedPageId || 'default';
  const safe = String(raw).trim().replace(/[^a-zA-Z0-9_@.-]/g, '_').slice(0, 96);
  return safe || 'default';
}

export function buildHomeFeedCacheKey(
  verifiedUid: string | null,
  activeProfileId: string | null | undefined,
  isSignedIn: boolean
): string {
  if (!isSignedIn || !verifiedUid) {
    return 'ytjs:home_feed:v4:public:anon';
  }
  const safeProfile = String(activeProfileId || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9_@.-]/g, '_')
    .slice(0, 96) || 'default';
  return `ytjs:home_feed:v4:${verifiedUid}:${safeProfile}:auth`;
}

export function buildPlaylistDetailCacheKey(
  verifiedUid: string | null,
  activeProfileId: string | null | undefined,
  playlistId: string,
  limit: number,
  continuation?: string | null
): string {
  const scopeUid = verifiedUid || 'public';
  const safeProfile = String(activeProfileId || 'none')
    .trim()
    .replace(/[^a-zA-Z0-9_@.-]/g, '_')
    .slice(0, 96) || 'none';
  const contSuffix = continuation ? `:c_${continuation.slice(0, 24)}_${continuation.length}` : ':p1';
  return `ytjs:pl_detail:v3:${scopeUid}:${safeProfile}:${playlistId}:${limit}${contSuffix}`;
}

export function invalidateUserInnertubeCaches(uid: string): number {
  if (!isValidAccountUid(uid)) return 0;
  const cleanUid = uid.trim();
  return (
    apiCache.deleteByPrefix(`ytjs:home_feed:v4:${cleanUid}:`) +
    apiCache.deleteByPrefix(`ytjs:pl_detail:v3:${cleanUid}:`) +
    apiCache.deleteByPrefix(`ytjs:lib_page:v1:${cleanUid}:`)
  );
}

export function validateContinuationToken(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  // Continuation tokens are printable non-whitespace ASCII (base64/url-safe)
  if (!/^[\x21-\x7E]+$/.test(trimmed)) return null;
  return trimmed;
}

export function readSessionRecordFromCookie(req: Request, ownerKey: string): PersistedServerYtmRecord | null {
  if (!isValidAccountUid(ownerKey)) return null;
  const cookieName = `wc_innertube_session_${ownerKey}`;
  const rawCookie = parseCookieValue(req, cookieName) || parseCookieValue(req, 'wc_innertube_session');
  if (!rawCookie) return null;
  try {
    const secret =
      process.env.WAVECHORD_CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      process.env.YTM_CREDENTIALS_SECRET?.trim();
    if (!secret || secret.length < 16) return null;
    const key = deriveAes256Key(secret, 'wavechord-vault-v1');
    const envelope = JSON.parse(rawCookie);
    const decryptedJson = decryptSecretPayload(envelope, key, `wavechord:ytm-vault:v2:${ownerKey}`);
    const record = JSON.parse(decryptedJson) as PersistedServerYtmRecord;
    if (record?.credentials?.access_token || record?.credentials?.refresh_token) {
      return record;
    }
  } catch {
    // Decryption failed or invalid signature
  }
  return null;
}

export function encryptSessionRecordToCookieValue(ownerKey: string, record: PersistedServerYtmRecord): string | null {
  try {
    const secret =
      process.env.WAVECHORD_CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      process.env.YTM_CREDENTIALS_SECRET?.trim();
    if (!secret || secret.length < 16) return null;
    const key = deriveAes256Key(secret, 'wavechord-vault-v1');
    const serialized = JSON.stringify(record);
    const envelope = encryptSecretPayload(serialized, key, `wavechord:ytm-vault:v2:${ownerKey}`);
    return JSON.stringify(envelope);
  } catch {
    return null;
  }
}

function readSavedRecordForOwner(ownerKey: string, req?: Request): PersistedServerYtmRecord | null {
  if (!isValidAccountUid(ownerKey)) return null;
  const record = ytmCredentialVault.readRecord(ownerKey);
  if (record?.credentials?.access_token || record?.credentials?.refresh_token) {
    return record;
  }
  if (req) {
    const cookieRecord = readSessionRecordFromCookie(req, ownerKey);
    if (cookieRecord) return cookieRecord;
  }
  return null;
}

function saveRecordForOwner(ownerKey: string, record: PersistedServerYtmRecord): void {
  const uid = assertValidAccountUid(ownerKey);
  try {
    ytmCredentialVault.writeRecord(uid, record);
  } catch (err) {
    console.warn(
      '[InnerTube] Could not persist encrypted credentials:',
      err instanceof Error ? err.message : 'Storage error'
    );
  }
}

function deleteRecordForOwner(ownerKey: string): void {
  if (!isValidAccountUid(ownerKey)) return;
  try {
    ytmCredentialVault.deleteRecord(ownerKey);
  } catch (err) {
    console.warn(
      '[InnerTube] Could not delete encrypted credentials:',
      err instanceof Error ? err.message : 'Storage error'
    );
  }
}

function getOrCreateServerSession(ownerKey: string): ServerYtmSessionState {
  const key = assertValidAccountUid(ownerKey);
  let state = sessionsByKey.get(key);
  if (!state) {
    state = {
      ownerKey: key,
      ytPromise: null,
      yt: null,
      credentials: null,
      profileGeneration: 0,
      profiles: [],
      authPending: false,
      deviceCode: null,
      expired: false,
      sessionNeedsRecreate: false,
      listenersAttached: false,
    };
    sessionsByKey.set(key, state);
  }
  return state;
}

export function resetServerInnertubeSessionInstance(
  ownerKey: string,
  options?: { markExpired?: boolean; errorMessage?: string }
): void {
  if (!isValidAccountUid(ownerKey)) return;
  const state = sessionsByKey.get(ownerKey.trim());
  if (!state) return;
  state.yt = null;
  state.ytPromise = null;
  state.listenersAttached = false;
  state.sessionNeedsRecreate = true;
  if (options?.markExpired) {
    state.expired = true;
    state.credentials = null;
    state.profiles = [];
    state.selectedProfileId = undefined;
    state.selectedPageId = undefined;
    state.profileGeneration += 1;
    if (options.errorMessage) {
      state.authError = options.errorMessage;
    }
    invalidateUserInnertubeCaches(state.ownerKey);
    deleteRecordForOwner(state.ownerKey);
  }
}

export async function getInnertubeClientWithMeta(options?: {
  forceRecreate?: boolean;
}): Promise<{
  yt: Innertube;
  cacheStatus: InnertubeSessionCacheStatus;
  lookupMs: number;
}> {
  const lookupStart = performance.now();
  ensureInnertubeLogConfigured();

  let forced = false;
  if (options?.forceRecreate) {
    cachedAnonInnertube = null;
    innertubePromise = null;
    forced = true;
  }

  if (cachedAnonInnertube) {
    return {
      yt: cachedAnonInnertube,
      cacheStatus: 'reused',
      lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
    };
  }

  if (innertubePromise) {
    const yt = await innertubePromise;
    return {
      yt,
      cacheStatus: forced ? 'recreated' : 'waited-inflight',
      lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
    };
  }

  innertubePromise = Innertube.create({
    cache: new UniversalCache(false),
    retrieve_player: true,
    generate_session_locally: false,
  })
    .then((yt) => {
      cachedAnonInnertube = yt;
      return yt;
    })
    .catch((err) => {
      cachedAnonInnertube = null;
      innertubePromise = null;
      throw err;
    });

  const yt = await innertubePromise;
  return {
    yt,
    cacheStatus: forced ? 'recreated' : 'created',
    lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
  };
}

export async function getInnertubeClient(_ownerKey?: string | null): Promise<Innertube> {
  const { yt } = await getInnertubeClientWithMeta();
  return yt;
}

function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function upgradeGoogleThumb(thumbs: any[]): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  // Prefer highest resolution thumbnail
  const sorted = [...thumbs].sort((a, b) => (Number(b?.width || 0) - Number(a?.width || 0)));
  const url = String(sorted[0]?.url || thumbs[0]?.url || '').trim();
  if (!url) return '';
  if (url.includes('googleusercontent.com')) {
    return url.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
  }
  return url;
}

function parseDurationSeconds(duration: any): number {
  if (!duration) return 0;
  if (typeof duration.seconds === 'number' && Number.isFinite(duration.seconds)) {
    return Math.max(0, Math.round(duration.seconds));
  }
  const text = String(duration.text || '').trim();
  if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) return 0;
  const parts = text.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function mapInnertubeMusicItem(
  item: any,
  options?: {
    fallbackAlbum?: string;
    fallbackArtist?: string;
    fallbackArtwork?: string;
    fallbackYear?: string;
    languageHint?: string;
    isVideo?: boolean;
  }
): Track | null {
  const videoId = String(item?.id || item?.video_id || '').trim();
  const title = String(item?.title?.text || item?.title || '').trim();
  if (!videoId || !title) return null;

  const rawArtists = Array.isArray(item?.artists)
    ? item.artists
    : Array.isArray(item?.authors)
    ? item.authors
    : item?.author
    ? [item.author]
    : [];

  const artistNames = rawArtists
    .map((a: any) => String(a?.name || a?.text || '').trim())
    .filter((n: string) => n && n !== '•' && n !== '&');

  const artist =
    artistNames.length > 0
      ? artistNames.join(', ')
      : options?.fallbackArtist || 'YouTube Music';

  const album =
    String(item?.album?.name || item?.album?.text || '').trim() ||
    options?.fallbackAlbum ||
    (options?.isVideo ? 'Music Video' : 'Single');

  const thumbs =
    item?.thumbnails ||
    item?.thumbnail?.contents ||
    item?.thumbnail ||
    [];
  const artwork = upgradeGoogleThumb(thumbs) || options?.fallbackArtwork || '';
  const duration = parseDurationSeconds(item?.duration);

  const badges = Array.isArray(item?.badges) ? item.badges : [];
  const isExplicit = badges.some(
    (b: any) =>
      b?.icon_type === 'MUSIC_EXPLICIT_BADGE' ||
      b?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'
  );

  const rawMvType =
    item?.item_type === 'podcast_episode'
      ? 'PODCAST_EPISODE'
      : item?.endpoint?.payload?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
          ?.musicVideoType ||
        item?.overlay?.content?.endpoint?.payload?.watchEndpointMusicSupportedConfigs
          ?.watchEndpointMusicConfig?.musicVideoType ||
        '';
  const normalizedMvType = normalizeMusicVideoType(rawMvType);
  if (normalizedMvType === 'PODCAST_EPISODE') return null;

  return {
    id: sanitizeId(`ytm_${videoId}`),
    provider: 'youtube',
    title,
    artist,
    album,
    artwork,
    duration,
    playbackRef: videoId,
    videoId,
    externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    language: options?.languageHint,
    releaseYear: options?.fallbackYear,
    isExplicit,
    isDownloadable: false,
    playbackStatus: 'official-video',
    musicVideoType: normalizedMvType || (options?.isVideo ? 'OMV' : 'ATV'),
    musicVerified: true,
    musicFilterReason: 'ytm_catalog_item',
    capabilities: {
      audioOnly: false,
      requiresVisibleVideo: true,
      supportsEqualizer: false,
      supportsVisualizer: false,
      supportsCrossfade: false,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: false,
      isPreviewOnly: false,
      qualityLabel: options?.isVideo ? 'Official Music Video' : 'YouTube Music Catalog',
    },
  };
}

export async function searchInnertubeSongs(
  query: string,
  limit = 12,
  options?: { languageHint?: string }
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:songs:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'song' });
    const items = Array.isArray((res as any)?.songs?.contents)
      ? (res as any).songs.contents
      : [];

    const tracks: Track[] = [];
    for (const item of items) {
      const mapped = mapInnertubeMusicItem(item, { languageHint: options?.languageHint });
      if (mapped) tracks.push(mapped);
      if (tracks.length >= limit) break;
    }

    apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  }
}

export async function searchInnertubeVideos(
  query: string,
  limit = 10,
  options?: { languageHint?: string }
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:videos:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'video' });
    const items = Array.isArray((res as any)?.videos?.contents)
      ? (res as any).videos.contents
      : [];

    const tracks: Track[] = [];
    for (const item of items) {
      const mapped = mapInnertubeMusicItem(item, {
        languageHint: options?.languageHint,
        isVideo: true,
      });
      if (mapped) tracks.push(mapped);
      if (tracks.length >= limit) break;
    }

    apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  }
}

export async function searchInnertubeYouTubeCatalog(
  query: string,
  limit = 14,
  options?: { languageHint?: string }
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:ytcat:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.search(clean, { type: 'video' });
    const rawItems = Array.isArray((res as any)?.videos)
      ? (res as any).videos
      : Array.isArray((res as any)?.results)
      ? (res as any).results
      : [];

    const allowLongDuration = /\b(extended|1\s*hour|loop|mix|jukebox|playlist|full\s+album)\b/i.test(clean);
    const tracks: Track[] = [];
    const seenIds = new Set<string>();

    for (const item of rawItems) {
      const videoId = String(item?.id || item?.video_id || '').trim();
      const title = String(item?.title?.text || item?.title || '').trim();
      if (!videoId || !title || seenIds.has(videoId)) continue;
      if (item?.is_live || item?.is_upcoming) continue;

      const duration = parseDurationSeconds(item?.duration);
      if (duration > 0 && duration < 25) continue;
      if (!allowLongDuration && duration > 1500) continue;

      const rawAuthor = String(
        item?.author?.name ||
          item?.author?.text ||
          item?.channel?.name ||
          ''
      )
        .replace(/\s*-\s*Topic$/i, '')
        .replace(/\s+Official$/i, '')
        .trim();

      const thumbs = Array.isArray(item?.thumbnails)
        ? item.thumbnails
        : item?.best_thumbnail
        ? [item.best_thumbnail]
        : [];
      const artwork = upgradeGoogleThumb(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      seenIds.add(videoId);
      tracks.push({
        id: sanitizeId(`ytm_${videoId}`),
        provider: 'youtube',
        title,
        artist: rawAuthor || 'YouTube Music',
        album: 'YouTube Catalog',
        artwork,
        duration,
        playbackRef: videoId,
        videoId,
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        language: options?.languageHint,
        isExplicit: false,
        isDownloadable: false,
        playbackStatus: 'official-video',
        capabilities: {
          audioOnly: false,
          requiresVisibleVideo: true,
          supportsEqualizer: false,
          supportsVisualizer: false,
          supportsCrossfade: false,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: false,
          isPreviewOnly: false,
          qualityLabel: 'YouTube Music Catalog',
        },
      });

      if (tracks.length >= limit) break;
    }

    apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  }
}

export async function searchInnertubeAlbums(
  query: string,
  limit = 8
): Promise<AlbumSummary[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:albums:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<AlbumSummary[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'album' });
    const items = Array.isArray((res as any)?.albums?.contents)
      ? (res as any).albums.contents
      : [];

    const albums: AlbumSummary[] = [];
    for (const item of items) {
      const id = String(item?.id || '').trim();
      const title = String(item?.title || '').trim();
      if (!id || !title) continue;

      const artist =
        String(item?.author?.name || '').trim() ||
        (Array.isArray(item?.artists)
          ? item.artists.map((a: any) => a?.name).filter(Boolean).join(', ')
          : '') ||
        'Various Artists';

      const subtitleText = String(item?.subtitle?.text || item?.subtitle || '').trim();
      const recordType: AlbumSummary['recordType'] =
        /\bep\b/i.test(subtitleText) || /\s[-–—]\s*ep\b|\(ep\)|\[ep\]/i.test(title)
          ? 'ep'
          : /\bsingle\b/i.test(subtitleText) || /\s[-–—]\s*single\b|\(single\)|\[single\]/i.test(title)
          ? 'single'
          : /\balbum\b/i.test(subtitleText)
          ? 'album'
          : undefined;

      albums.push({
        id: sanitizeId(`ytm_alb_${id}`),
        provider: 'youtube',
        title,
        artist,
        artwork: upgradeGoogleThumb(item?.thumbnails || []),
        releaseYear: item?.year ? String(item.year).slice(0, 4) : undefined,
        recordType,
      });
      if (albums.length >= limit) break;
    }

    apiCache.set(cacheKey, albums, 15 * 60 * 1000);
    return albums;
  } catch {
    return [];
  }
}

export async function searchInnertubeArtists(
  query: string,
  limit = 8
): Promise<ArtistSummary[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:artists:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<ArtistSummary[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'artist' });
    const items = Array.isArray((res as any)?.artists?.contents)
      ? (res as any).artists.contents
      : [];

    const artists: ArtistSummary[] = [];
    for (const item of items) {
      const id = String(item?.id || '').trim();
      const name = String(item?.name || item?.title || '').trim();
      if (!id || !name) continue;
      artists.push({
        id: sanitizeId(`ytm_art_${id}`),
        provider: 'youtube',
        name,
        artwork: upgradeGoogleThumb(item?.thumbnails || []),
      });
      if (artists.length >= limit) break;
    }

    apiCache.set(cacheKey, artists, 15 * 60 * 1000);
    return artists;
  } catch {
    return [];
  }
}

export async function searchInnertubeSoundtrackTracks(
  movieTitle: string,
  limit = 16
): Promise<{ tracks: Track[]; albums: AlbumSummary[] }> {
  const cleanMovie = movieTitle.trim();
  if (!cleanMovie) return { tracks: [], albums: [] };
  const cacheKey = `ytjs:ost:v1:${cleanMovie.toLowerCase()}:${limit}`;
  const cached = apiCache.get<{ tracks: Track[]; albums: AlbumSummary[] }>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const [ostRes, plainRes] = await Promise.allSettled([
      yt.music.search(`${cleanMovie} original motion picture soundtrack`, { type: 'album' }),
      yt.music.search(cleanMovie, { type: 'album' }),
    ]);

    const candidates: any[] = [
      ...(ostRes.status === 'fulfilled' && Array.isArray((ostRes.value as any)?.albums?.contents)
        ? (ostRes.value as any).albums.contents
        : []),
      ...(plainRes.status === 'fulfilled' && Array.isArray((plainRes.value as any)?.albums?.contents)
        ? (plainRes.value as any).albums.contents
        : []),
    ];

    const movieNorm = cleanMovie.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const seenAlb = new Set<string>();
    const matching = candidates.filter((a) => {
      const id = String(a?.id || '');
      const title = String(a?.title || '').toLowerCase();
      if (!id || seenAlb.has(id)) return false;
      seenAlb.add(id);
      const titleWords = title.replace(/[^a-z0-9\s]/g, ' ');
      return movieNorm.split(' ').every((w) => w.length < 2 || titleWords.includes(w));
    });

    const albumsToFetch = (matching.length > 0 ? matching : candidates).slice(0, 2);
    const tracks: Track[] = [];
    const albums: AlbumSummary[] = [];
    const seenVideoIds = new Set<string>();

    for (const albMeta of albumsToFetch) {
      if (!albMeta?.id) continue;
      const albTitle = String(albMeta.title || cleanMovie);
      const albArtist = String(albMeta.author?.name || 'Original Soundtrack');
      const albArt = upgradeGoogleThumb(albMeta.thumbnails || []);
      const albYear = albMeta.year ? String(albMeta.year).slice(0, 4) : undefined;

      albums.push({
        id: sanitizeId(`ytm_alb_${albMeta.id}`),
        provider: 'youtube',
        title: albTitle,
        artist: albArtist,
        artwork: albArt,
        releaseYear: albYear,
      });

      try {
        const albumData = await yt.music.getAlbum(String(albMeta.id));
        const headerThumbs = (albumData as any)?.header?.thumbnail?.contents || [];
        const headerArt = upgradeGoogleThumb(headerThumbs) || albArt;
        const rows = Array.isArray((albumData as any)?.contents) ? (albumData as any).contents : [];
        for (const row of rows) {
          const mapped = mapInnertubeMusicItem(row, {
            fallbackAlbum: albTitle,
            fallbackArtist: albArtist,
            fallbackArtwork: headerArt,
            fallbackYear: albYear,
          });
          if (mapped && !seenVideoIds.has(mapped.playbackRef)) {
            seenVideoIds.add(mapped.playbackRef);
            tracks.push(mapped);
          }
          if (tracks.length >= limit) break;
        }
      } catch {
        // Ignore single album load error
      }
      if (tracks.length >= limit) break;
    }

    const payload = { tracks, albums };
    apiCache.set(cacheKey, payload, 15 * 60 * 1000);
    return payload;
  } catch {
    return { tracks: [], albums: [] };
  }
}

export async function getInnertubeAlbumDetails(
  albumTitle: string,
  artistName?: string
): Promise<{ album: AlbumSummary; tracks: Track[] } | null> {
  const cleanTitle = albumTitle.trim();
  if (!cleanTitle) return null;
  const cacheKey = `ytjs:albdet:v1:${cleanTitle.toLowerCase()}:${(artistName || '').toLowerCase()}`;
  const cached = apiCache.get<{ album: AlbumSummary; tracks: Track[] } | null>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const yt = await getInnertubeClient();
    const q = `${cleanTitle} ${artistName || ''}`.trim();
    const searchRes = await yt.music.search(q, { type: 'album' });
    const list = Array.isArray((searchRes as any)?.albums?.contents)
      ? (searchRes as any).albums.contents
      : [];
    const match =
      list.find((a: any) =>
        String(a?.title || '').toLowerCase().includes(cleanTitle.toLowerCase())
      ) || list[0];
    if (!match?.id) {
      apiCache.set(cacheKey, null, 10 * 60 * 1000);
      return null;
    }

    const detail = await yt.music.getAlbum(String(match.id));
    const header = (detail as any)?.header;
    const title = String(header?.title?.text || match.title || cleanTitle).trim();
    const artwork =
      upgradeGoogleThumb(header?.thumbnail?.contents || []) ||
      upgradeGoogleThumb(match.thumbnails || []);
    const artist = String(match.author?.name || artistName || 'Artist').trim();
    const releaseYear = match.year ? String(match.year).slice(0, 4) : undefined;
    const rows = Array.isArray((detail as any)?.contents) ? (detail as any).contents : [];

    const tracks = rows
      .map((row: any) =>
        mapInnertubeMusicItem(row, {
          fallbackAlbum: title,
          fallbackArtist: artist,
          fallbackArtwork: artwork,
          fallbackYear: releaseYear,
        })
      )
      .filter((t: Track | null): t is Track => Boolean(t));

    const headerSubtitle = String(header?.subtitle?.text || header?.strapline?.text || '').trim();
    const derivedRecordType: AlbumSummary['recordType'] =
      /\bep\b/i.test(headerSubtitle) || /\s[-–—]\s*ep\b|\(ep\)|\[ep\]/i.test(title)
        ? 'ep'
        : /\bsingle\b/i.test(headerSubtitle) || tracks.length === 1
        ? 'single'
        : tracks.length >= 7 || /\balbum\b/i.test(headerSubtitle)
        ? 'album'
        : undefined;

    const payload = {
      album: {
        id: sanitizeId(`ytm_alb_${match.id}`),
        provider: 'youtube' as const,
        title,
        artist,
        artwork,
        releaseYear,
        trackCount: tracks.length,
        recordType: derivedRecordType,
      },
      tracks,
    };
    apiCache.set(cacheKey, payload, 15 * 60 * 1000);
    return payload;
  } catch {
    return null;
  }
}

export async function getInnertubeArtistCatalog(
  artistName: string
): Promise<{
  artist: ArtistSummary | null;
  tracks: Track[];
  albums: AlbumSummary[];
  videos: Track[];
  relatedArtists: ArtistSummary[];
} | null> {
  const cleanName = artistName.trim();
  if (!cleanName) return null;
  const cacheKey = `ytjs:artcat:v1:${cleanName.toLowerCase()}`;
  const cached = apiCache.get<any>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const yt = await getInnertubeClient();
    const searchRes = await yt.music.search(cleanName, { type: 'artist' });
    const list = Array.isArray((searchRes as any)?.artists?.contents)
      ? (searchRes as any).artists.contents
      : [];
    const exact =
      list.find((a: any) => String(a?.name || '').toLowerCase() === cleanName.toLowerCase()) ||
      list[0];
    if (!exact?.id) {
      apiCache.set(cacheKey, null, 10 * 60 * 1000);
      return null;
    }

    const artistPage = await yt.music.getArtist(String(exact.id));
    const header = (artistPage as any)?.header;
    const heroArt =
      upgradeGoogleThumb(header?.thumbnail?.contents || []) ||
      upgradeGoogleThumb(exact.thumbnails || []);
    const resolvedName = String(header?.title?.text || exact.name || cleanName).trim();

    const tracks: Track[] = [];
    const albums: AlbumSummary[] = [];
    const videos: Track[] = [];
    const relatedArtists: ArtistSummary[] = [];

    const sections = Array.isArray((artistPage as any)?.sections)
      ? (artistPage as any).sections
      : [];

    for (const sec of sections) {
      const secTitle = String(sec?.header?.title?.text || '').toLowerCase();
      const contents = Array.isArray(sec?.contents) ? sec.contents : [];
      if (secTitle.includes('album') || secTitle.includes('single') || secTitle.includes('ep')) {
        const isPureAlbumSection =
          secTitle.includes('album') && !secTitle.includes('single') && !secTitle.includes('ep');
        const isPureSingleSection =
          secTitle.includes('single') && !secTitle.includes('album') && !secTitle.includes('ep');
        const isPureEpSection =
          secTitle.includes('ep') && !secTitle.includes('single') && !secTitle.includes('album');

        for (const item of contents) {
          const albId = String(item?.id || '').trim();
          const albTitle = String(item?.title?.text || item?.title || '').trim();
          if (!albId || !albTitle) continue;
          const itemSubtitle = String(item?.subtitle?.text || item?.subtitle || '').trim();
          const recordType: AlbumSummary['recordType'] =
            /\bep\b(?:\s*•|\s*\)|\s*\]|$)/i.test(itemSubtitle) || /\s[-–—]\s*ep\b|\(ep\)|\[ep\]/i.test(albTitle)
              ? 'ep'
              : /\bsingle\b(?:\s*•|\s*\)|\s*\]|$)/i.test(itemSubtitle) || /\s[-–—]\s*single\b|\(single\)|\[single\]/i.test(albTitle)
              ? 'single'
              : /\balbum\b(?:\s*•|$)/i.test(itemSubtitle)
              ? 'album'
              : isPureAlbumSection
              ? 'album'
              : isPureSingleSection
              ? 'single'
              : isPureEpSection
              ? 'ep'
              : undefined;

          albums.push({
            id: sanitizeId(`ytm_alb_${albId}`),
            provider: 'youtube',
            title: albTitle,
            artist: resolvedName,
            artwork: upgradeGoogleThumb(item?.thumbnails || item?.thumbnail?.contents || []),
            releaseYear: item?.year ? String(item.year).slice(0, 4) : undefined,
            recordType,
          });
        }
      } else if (secTitle.includes('video')) {
        for (const item of contents) {
          const v = mapInnertubeMusicItem(item, {
            fallbackArtist: resolvedName,
            isVideo: true,
          });
          if (v) videos.push(v);
        }
      } else if (secTitle.includes('fans might also like') || secTitle.includes('similar')) {
        for (const item of contents) {
          const relId = String(item?.id || '').trim();
          const relName = String(item?.name || item?.title?.text || item?.title || '').trim();
          if (!relName) continue;
          relatedArtists.push({
            id: sanitizeId(`ytm_art_${relId || relName}`),
            provider: 'youtube',
            name: relName,
            artwork: upgradeGoogleThumb(item?.thumbnails || item?.thumbnail?.contents || []),
          });
        }
      } else if (!secTitle || secTitle.includes('song') || secTitle.includes('top')) {
        for (const item of contents) {
          const t = mapInnertubeMusicItem(item, { fallbackArtist: resolvedName });
          if (t) tracks.push(t);
        }
      }
    }

    const payload = {
      artist: {
        id: sanitizeId(`ytm_art_${exact.id}`),
        provider: 'youtube' as const,
        name: resolvedName,
        artwork: heroArt,
      },
      tracks: tracks.slice(0, 12),
      albums: albums.slice(0, 14),
      videos: videos.slice(0, 8),
      relatedArtists: relatedArtists.slice(0, 10),
    };
    apiCache.set(cacheKey, payload, 15 * 60 * 1000);
    return payload;
  } catch {
    return null;
  }
}

export async function getInnertubeUpNextTracks(
  videoId: string,
  limit = 20
): Promise<Track[]> {
  const cleanId = videoId.trim();
  if (!cleanId) return [];
  const cacheKey = `ytjs:upnext:v1:${cleanId}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.getUpNext(cleanId, true);
    const items = Array.isArray((res as any)?.contents) ? (res as any).contents : [];

    const tracks: Track[] = [];
    for (const item of items) {
      const vid = String(item?.video_id || item?.id || '').trim();
      const title = String(item?.title?.text || item?.title || '').trim();
      if (!vid || !title) continue;

      const artist =
        String(item?.artists?.map((a: any) => a?.name).filter(Boolean).join(', ') || '').trim() ||
        String(item?.author || '').trim() ||
        'YouTube Music';

      tracks.push({
        id: sanitizeId(`ytm_${vid}`),
        provider: 'youtube',
        title,
        artist,
        album: 'YouTube Music Radio',
        artwork: upgradeGoogleThumb(item?.thumbnail || []),
        duration: parseDurationSeconds(item?.duration),
        playbackRef: vid,
        videoId: vid,
        externalUrl: `https://music.youtube.com/watch?v=${vid}`,
        isExplicit: false,
        isDownloadable: false,
        playbackStatus: 'preview-only',
        musicVerified: true,
        musicFilterReason: 'ytm_up_next_radio',
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: false,
          isPreviewOnly: true,
          qualityLabel: 'Global Radio · Auto-Resolve Audio',
        },
      });
      if (tracks.length >= limit) break;
    }

    apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  }
}

export async function checkInnertubeHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search('Safari Serena', { type: 'song' });
    const latencyMs = Date.now() - start;
    const count = Array.isArray((res as any)?.songs?.contents) ? (res as any).songs.contents.length : 0;
    if (count > 0) {
      return {
        ok: true,
        latencyMs,
        message: `Connected via YouTube.js Innertube (${latencyMs} ms)`,
      };
    }
    return {
      ok: true,
      latencyMs,
      message: `Connected · Global Catalog (${latencyMs} ms)`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: 'YouTube Music catalog temporarily unreachable',
    };
  }
}

export interface InnertubeExploreButton {
  title: string;
  browseId: string;
  params: string;
}

export interface InnertubePlaylistSummary {
  id: string;
  playlistId: string;
  title: string;
  subtitle: string;
  artwork: string;
}

export async function getInnertubeExploreButtons(): Promise<InnertubeExploreButton[]> {
  const cacheKey = 'ytjs:explore_buttons:v1';
  const cached = apiCache.get<InnertubeExploreButton[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const exp = await yt.music.getExplore();
    const sections = Array.isArray((exp as any)?.sections) ? (exp as any).sections : [];
    const moodSection = sections.find((s: any) =>
      String(s?.header?.title?.text || '').toLowerCase().includes('mood')
    );
    const items = Array.isArray(moodSection?.contents) ? moodSection.contents : [];
    const out: InnertubeExploreButton[] = [];
    for (const btn of items) {
      const title = String(btn?.button_text || '').trim();
      const browseId = String(btn?.endpoint?.payload?.browseId || '').trim();
      const params = String(btn?.endpoint?.payload?.params || '').trim();
      if (title && browseId && params) {
        out.push({ title, browseId, params });
      }
    }
    if (out.length > 0) {
      apiCache.set(cacheKey, out, 6 * 60 * 60 * 1000);
    }
    return out;
  } catch {
    return [];
  }
}

export async function getInnertubeCategoryShelves(
  browseId: string,
  params: string
): Promise<{ title: string; playlists: InnertubePlaylistSummary[] }[]> {
  const cleanBrowse = browseId.trim();
  const cleanParams = params.trim();
  if (!cleanBrowse || !cleanParams) return [];
  const cacheKey = `ytjs:cat_shelves:v1:${cleanBrowse}:${cleanParams}`;
  const cached = apiCache.get<{ title: string; playlists: InnertubePlaylistSummary[] }[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.actions.execute('/browse', {
      browseId: cleanBrowse,
      params: cleanParams,
      client: 'YTMUSIC',
      parse: true,
    });
    const shelves = (res as any)?.contents_memo?.get?.('MusicCarouselShelf') || [];
    const out: { title: string; playlists: InnertubePlaylistSummary[] }[] = [];

    for (const shelf of shelves) {
      const shelfTitle = String(shelf?.header?.title?.text || 'Featured Playlists').trim();
      const items = Array.isArray(shelf?.contents) ? shelf.contents : [];
      const playlists: InnertubePlaylistSummary[] = [];

      for (const item of items) {
        const rawId = String(item?.id || '').trim();
        const title = String(item?.title?.text || item?.title || '').trim();
        if (!rawId || !title) continue;
        const thumbs = item?.thumbnail?.contents || item?.thumbnail || item?.thumbnails || [];
        const artwork = upgradeGoogleThumb(thumbs);
        if (!artwork) continue;
        const playlistId = rawId.startsWith('VL') ? rawId.slice(2) : rawId;
        playlists.push({
          id: sanitizeId(`ytm_pl_${playlistId}`),
          playlistId,
          title,
          subtitle: String(item?.subtitle?.text || '').trim(),
          artwork,
        });
      }

      if (playlists.length > 0) {
        out.push({ title: shelfTitle, playlists: playlists.slice(0, 16) });
      }
    }

    if (out.length > 0) {
      apiCache.set(cacheKey, out, 3 * 60 * 60 * 1000);
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchInnertubePlaylists(
  query: string,
  limit = 10
): Promise<InnertubePlaylistSummary[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:pl_search:v2:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<InnertubePlaylistSummary[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'playlist' });
    const items = Array.isArray((res as any)?.playlists?.contents)
      ? (res as any).playlists.contents
      : Array.isArray((res as any)?.contents?.[0]?.contents)
      ? (res as any).contents[0].contents
      : (res as any)?.contents_memo?.get?.('MusicResponsiveListItem') || [];

    const out: InnertubePlaylistSummary[] = [];
    const seenIds = new Set<string>();
    for (const item of items) {
      const rawId = String(
        item?.id ||
          item?.endpoint?.payload?.browseId ||
          item?.navigationEndpoint?.browseEndpoint?.browseId ||
          ''
      ).trim();
      const title = String(item?.title?.text || item?.title || '').trim();
      if (!rawId || !title) continue;
      const artwork = upgradeGoogleThumb(item?.thumbnails || item?.thumbnail?.contents || item?.thumbnail || []);
      if (!artwork) continue;
      const playlistId = rawId.startsWith('VL') ? rawId.slice(2) : rawId;
      if (seenIds.has(playlistId)) continue;
      seenIds.add(playlistId);

      const subtitle =
        String(item?.author?.name || item?.subtitle?.text || '').trim() ||
        (item?.item_count ? `${item.item_count} songs` : 'YouTube Music Playlist');

      out.push({
        id: sanitizeId(`ytm_pl_${playlistId}`),
        playlistId,
        title,
        subtitle,
        artwork,
      });
      if (out.length >= limit) break;
    }
    apiCache.set(cacheKey, out, 60 * 60 * 1000);
    return out;
  } catch {
    return [];
  }
}

export async function getInnertubePlaylistTracks(
  playlistId: string,
  limit = 40
): Promise<{
  title: string;
  artwork: string;
  tracks: Track[];
  truncated?: boolean;
  incompleteReason?: string;
} | null> {
  const cleanId = playlistId.trim().replace(/^VL/, '');
  if (!cleanId) return null;
  const cacheKey = `ytjs:pl_tracks:v3:${cleanId}:${limit}`;
  const cached = apiCache.get<{
    title: string;
    artwork: string;
    tracks: Track[];
    truncated?: boolean;
    incompleteReason?: string;
  }>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();

    // 1. Handle Album IDs (MPREb_... / OLAK5uy_...)
    if (cleanId.startsWith('MPREb_') || cleanId.startsWith('OLAK5uy_')) {
      const alb = await yt.music.getAlbum(cleanId);
      const header = (alb as any)?.header;
      const title = String(header?.title?.text || 'Album').trim();
      const artwork = upgradeGoogleThumb(header?.thumbnail?.contents || []);
      const artist = String(header?.subtitle?.text || '').split('•')[0]?.trim() || 'Artist';
      const rows = Array.isArray((alb as any)?.contents) ? (alb as any).contents : [];
      const tracks: Track[] = [];
      for (const row of rows) {
        const mapped = mapInnertubeMusicItem(row, {
          fallbackAlbum: title,
          fallbackArtist: artist,
          fallbackArtwork: artwork,
        });
        if (mapped) {
          tracks.push({
            ...mapped,
            videoId: mapped.playbackRef,
            playbackStatus: 'preview-only',
            capabilities: {
              ...mapped.capabilities,
              audioOnly: true,
              requiresVisibleVideo: false,
              isPreviewOnly: true,
              qualityLabel: 'Global Catalog · Auto-Resolve Audio',
            },
          });
        }
        if (tracks.length >= limit) break;
      }
      const payload = { title, artwork, tracks };
      if (tracks.length > 0) apiCache.set(cacheKey, payload, 20 * 60 * 1000);
      return payload;
    }

    // 2. Handle 11-character single Song/Video IDs inside mood shelves
    if (/^[a-zA-Z0-9_-]{11}$/.test(cleanId)) {
      const [infoRes, upNext] = await Promise.all([
        yt.music.getInfo(cleanId).catch(() => null),
        getInnertubeUpNextTracks(cleanId, Math.min(25, limit)),
      ]);
      const basic = (infoRes as any)?.basic_info;
      const title = String(basic?.title || upNext[0]?.title || 'Radio Mix').trim();
      const artist = String(basic?.author || upNext[0]?.artist || 'YouTube Music').trim();
      const artwork = upgradeGoogleThumb(basic?.thumbnail || []) || upNext[0]?.artwork || '';
      const seedTrack: Track | null = basic?.title
        ? {
            id: sanitizeId(`ytm_${cleanId}`),
            provider: 'youtube',
            title,
            artist,
            album: 'Single',
            artwork,
            duration: Number(basic?.duration) || 0,
            playbackRef: cleanId,
            videoId: cleanId,
            externalUrl: `https://music.youtube.com/watch?v=${cleanId}`,
            isExplicit: false,
            isDownloadable: false,
            playbackStatus: 'preview-only',
            capabilities: {
              audioOnly: true,
              requiresVisibleVideo: false,
              supportsEqualizer: true,
              supportsVisualizer: true,
              supportsCrossfade: true,
              supportsPlaybackSpeed: true,
              supportsOfflineDownload: false,
              isPreviewOnly: true,
              qualityLabel: 'Global Catalog · Auto-Resolve Audio',
            },
          }
        : null;
      const tracks = seedTrack
        ? [seedTrack, ...upNext.filter((t) => t.playbackRef !== cleanId)]
        : upNext;
      const payload = { title, artwork, tracks };
      if (tracks.length > 0) apiCache.set(cacheKey, payload, 20 * 60 * 1000);
      return payload;
    }

    // 3. Standard YouTube Music Playlist ID (PL..., RDCLAK...) with bounded continuation pagination
    let pl: any = await yt.music.getPlaylist(cleanId);
    const title = String(pl?.header?.title?.text || 'Playlist').trim();
    const artwork = upgradeGoogleThumb(pl?.header?.thumbnail?.contents || []);
    const tracks: Track[] = [];
    const seenIds = new Set<string>();

    const collectItems = (rawItems: any[]): number => {
      let added = 0;
      for (const item of rawItems) {
        const mapped = mapInnertubeMusicItem(item, {
          fallbackAlbum: title,
          fallbackArtwork: artwork,
        });
        if (mapped && !seenIds.has(mapped.id)) {
          seenIds.add(mapped.id);
          tracks.push({
            ...mapped,
            videoId: mapped.playbackRef,
            playbackStatus: 'preview-only',
            capabilities: {
              ...mapped.capabilities,
              audioOnly: true,
              requiresVisibleVideo: false,
              isPreviewOnly: true,
              qualityLabel: 'Global Catalog · Auto-Resolve Audio',
            },
          });
          added++;
        }
        if (tracks.length >= limit) break;
      }
      return added;
    };

    collectItems(Array.isArray(pl?.items) ? pl.items : []);

    let pages = 1;
    let truncated = false;
    while (
      tracks.length < limit &&
      pages < 5 &&
      pl?.has_continuation &&
      typeof pl?.getContinuation === 'function'
    ) {
      pages++;
      const nextPl: any = await pl.getContinuation().catch(() => null);
      if (!nextPl) break;
      const added = collectItems(Array.isArray(nextPl?.items) ? nextPl.items : []);
      pl = nextPl;
      if (added === 0) break;
    }

    if (pl?.has_continuation) {
      truncated = true;
    }

    const payload = {
      title,
      artwork,
      tracks,
      truncated,
      incompleteReason: truncated
        ? 'Additional tracks exist on YouTube Music beyond the public fallback page limit.'
        : undefined,
    };
    if (tracks.length > 0) apiCache.set(cacheKey, payload, 20 * 60 * 1000);
    return payload;
  } catch {
    return null;
  }
}

async function refreshServerProfilesForState(
  yt: Innertube,
  state: ServerYtmSessionState
): Promise<YouTubeMusicProfile[]> {
  if (!yt.session.logged_in) {
    state.profiles = [];
    return [];
  }

  const profiles: YouTubeMusicProfile[] = [];
  try {
    const tvAcctRes: any = await yt.actions
      .execute('/account/accounts_list', { client: 'TV', parse: true })
      .catch(() => null);
    const tvItems: any[] = tvAcctRes?.contents_memo?.get?.('AccountItem') || [];

    const primaryInfo: any =
      tvItems.length === 0 ? await yt.account.getInfo().catch(() => null) : null;
    const allItems: any =
      tvItems.length === 0 ? await yt.account.getInfo(true).catch(() => null) : null;

    const rawCandidates: any[] = [...tvItems];
    if (Array.isArray(allItems)) {
      rawCandidates.push(...allItems);
    } else if (Array.isArray(allItems?.contents)) {
      rawCandidates.push(...allItems.contents);
    }
    if (Array.isArray(primaryInfo)) {
      rawCandidates.push(...primaryInfo);
    } else if (Array.isArray(primaryInfo?.contents)) {
      rawCandidates.push(...primaryInfo.contents);
    } else if (primaryInfo && typeof primaryInfo === 'object') {
      rawCandidates.push(primaryInfo);
    }

    const seenIds = new Set<string>();
    for (let i = 0; i < rawCandidates.length; i++) {
      const item: any = rawCandidates[i];
      const name = String(
        item?.account_name?.text ||
          item?.account_name ||
          item?.name?.text ||
          item?.name ||
          ''
      ).trim();
      if (!name) continue;
      const handle =
        String(item?.channel_handle?.text || item?.channel_handle || '').trim() || undefined;
      const byline =
        String(item?.account_byline?.text || item?.account_byline || '').trim() || undefined;
      const photoArr = Array.isArray(item?.account_photo)
        ? item.account_photo
        : Array.isArray(item?.photo)
        ? item.photo
        : item?.account_photo?.thumbnails || [];
      const avatarUrl = upgradeGoogleThumb(photoArr) || undefined;
      const rawSubId =
        String(
          item?.endpoint?.payload?.SubAccountId ||
            item?.endpoint?.payload?.supportedTokens?.find?.((t: any) => t?.pageIdToken)
              ?.pageIdToken?.pageId ||
            ''
        ).trim() || undefined;
      const validPageId = isValidYoutubePageId(rawSubId) ? rawSubId : undefined;
      const isBrandAccount = Boolean(
        validPageId || (byline && /brand|channel|subscriber/i.test(byline) && i > 0)
      );
      const id = validPageId || handle || `ytm_prof_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const isSelected = state.selectedProfileId
        ? id === state.selectedProfileId || (Boolean(validPageId) && validPageId === state.selectedProfileId)
        : state.selectedPageId
        ? validPageId === state.selectedPageId
        : Boolean(item?.is_selected) || profiles.length === 0;

      profiles.push({
        id,
        pageId: validPageId,
        name,
        handle,
        byline: byline || (isBrandAccount ? 'Brand account' : 'YouTube Music Account'),
        avatarUrl,
        isBrandAccount,
        isSelected,
      });
    }
  } catch {
    // Fallback to persisted profile if account info call fails
  }

  if (profiles.length === 0 && state.profiles.length > 0) {
    return state.profiles;
  }

  if (profiles.length === 0 && yt.session.logged_in) {
    profiles.push({
      id: 'ytm_personal_default',
      name: 'YouTube Music Listener',
      byline: 'Connected to YouTube Music',
      isBrandAccount: false,
      isSelected: true,
    });
  }

  if (profiles.length > 0 && !profiles.some((p) => p.isSelected)) {
    profiles[0].isSelected = true;
  }

  state.profiles = profiles;
  return profiles;
}

function attachServerSessionListeners(yt: Innertube, state: ServerYtmSessionState): void {
  if (state.listenersAttached) return;
  state.listenersAttached = true;

  yt.session.on('auth-pending', (data: any) => {
    state.authPending = true;
    state.expired = false;
    state.authError = undefined;
    state.deviceCode = {
      userCode: String(data?.user_code || '').trim(),
      verificationUrl: String(data?.verification_url || 'https://www.google.com/device').trim(),
      expiresIn: Number(data?.expires_in) || 1800,
      interval: Number(data?.interval) || 5,
      issuedAt: Date.now(),
    };
  });

  yt.session.on('auth', async ({ credentials }: any) => {
    state.authPending = false;
    state.deviceCode = null;
    state.expired = false;
    state.authError = undefined;
    state.profileGeneration += 1;
    invalidateUserInnertubeCaches(state.ownerKey);
    if (credentials) {
      state.credentials = credentials as StoredYtmCredentials;
      const profiles = await refreshServerProfilesForState(yt, state).catch(() => state.profiles);
      const activeProfile = profiles.find((p) => p.isSelected) || profiles[0] || null;
      state.selectedProfileId = activeProfile?.id;
      state.selectedPageId = isValidYoutubePageId(activeProfile?.pageId)
        ? activeProfile.pageId
        : undefined;
      saveRecordForOwner(state.ownerKey, {
        credentials: state.credentials,
        selectedProfileId: state.selectedProfileId,
        selectedPageId: state.selectedPageId,
        profile: activeProfile,
        savedAt: Date.now(),
      });
    }
  });

  yt.session.on('update-credentials', ({ credentials }: any) => {
    if (credentials) {
      state.credentials = credentials as StoredYtmCredentials;
      state.expired = false;
      const activeProfile = state.profiles.find((p) => p.isSelected) || state.profiles[0] || null;
      saveRecordForOwner(state.ownerKey, {
        credentials: state.credentials,
        selectedProfileId: state.selectedProfileId || activeProfile?.id,
        selectedPageId: isValidYoutubePageId(state.selectedPageId) ? state.selectedPageId : undefined,
        profile: activeProfile,
        savedAt: Date.now(),
      });
    }
  });

  yt.session.on('auth-error', (err: any) => {
    const wasLoggedIn = Boolean(state.credentials);
    state.authPending = false;
    state.deviceCode = null;
    const message = String(
      err?.message ||
        (wasLoggedIn
          ? 'Your YouTube Music session has expired. Please sign in again.'
          : 'YouTube authorization expired or was cancelled.')
    );
    state.authError = message;
    if (wasLoggedIn) {
      resetServerInnertubeSessionInstance(state.ownerKey, {
        markExpired: true,
        errorMessage: message,
      });
    }
  });
}

async function getOrInitServerInnertubeSessionWithMeta(
  ownerKey: string,
  options?: { retrievePlayer?: boolean; forceRecreate?: boolean }
): Promise<{
  yt: Innertube;
  state: ServerYtmSessionState;
  cacheStatus: InnertubeSessionCacheStatus;
  lookupMs: number;
}> {
  const lookupStart = performance.now();
  ensureInnertubeLogConfigured();
  const state = getOrCreateServerSession(ownerKey);

  let recreating = false;
  if (options?.forceRecreate || state.sessionNeedsRecreate) {
    if (state.yt || state.ytPromise || state.sessionNeedsRecreate) {
      recreating = true;
    }
    state.yt = null;
    state.ytPromise = null;
    state.listenersAttached = false;
    state.sessionNeedsRecreate = false;
  }

  if (state.yt) {
    return {
      yt: state.yt,
      state,
      cacheStatus: 'reused',
      lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
    };
  }

  if (state.ytPromise) {
    const yt = await state.ytPromise;
    return {
      yt,
      state,
      cacheStatus: recreating ? 'recreated' : 'waited-inflight',
      lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
    };
  }

  state.ytPromise = (async () => {
    if (!state.credentials && !state.expired) {
      const saved = readSavedRecordForOwner(state.ownerKey);
      if (saved?.credentials) {
        state.credentials = saved.credentials;
        state.selectedProfileId = saved.selectedProfileId || saved.profile?.id;
        state.selectedPageId = isValidYoutubePageId(saved.selectedPageId)
          ? saved.selectedPageId
          : isValidYoutubePageId(saved.profile?.pageId)
          ? saved.profile?.pageId
          : undefined;
        if (saved.profile) {
          state.profiles = [saved.profile];
        }
      }
    }

    const validPageId = isValidYoutubePageId(state.selectedPageId)
      ? state.selectedPageId
      : undefined;
    state.selectedPageId = validPageId;

    const yt = await Innertube.create({
      cache: new UniversalCache(false),
      retrieve_player: options?.retrievePlayer !== false,
      generate_session_locally: false,
      ...(validPageId ? { on_behalf_of_user: validPageId } : {}),
    });

    attachServerSessionListeners(yt, state);

    if (state.credentials) {
      try {
        await yt.session.signIn(state.credentials as any);
        if (yt.session.logged_in) {
          state.expired = false;
          state.sessionNeedsRecreate = false;
          const profiles = await refreshServerProfilesForState(yt, state).catch(
            () => state.profiles
          );
          const activeProfile = profiles.find((p) => p.isSelected) || profiles[0] || null;
          state.selectedProfileId = activeProfile?.id || state.selectedProfileId;
          state.selectedPageId = isValidYoutubePageId(activeProfile?.pageId)
            ? activeProfile.pageId
            : undefined;
          if (yt.session?.context?.user) {
            if (state.selectedPageId) {
              yt.session.context.user.onBehalfOfUser = state.selectedPageId;
            } else {
              delete yt.session.context.user.onBehalfOfUser;
            }
          }
          saveRecordForOwner(state.ownerKey, {
            credentials: state.credentials,
            selectedProfileId: state.selectedProfileId,
            selectedPageId: state.selectedPageId,
            profile: activeProfile,
            savedAt: Date.now(),
          });
        }
      } catch {
        // Credentials expired: wipe credentials and drop this instance on next call if needed,
        // or return fresh unauthenticated instance cleanly without keeping expired OAuth state.
        state.expired = true;
        state.authError = 'Your YouTube Music session has expired. Please sign in again.';
        state.credentials = null;
        state.profiles = [];
        state.selectedProfileId = undefined;
        state.selectedPageId = undefined;
        state.profileGeneration += 1;
        state.sessionNeedsRecreate = true;
        invalidateUserInnertubeCaches(state.ownerKey);
        deleteRecordForOwner(state.ownerKey);
        state.yt = null;
        state.ytPromise = null;
        state.listenersAttached = false;
        const freshUnauthYt = await Innertube.create({
          cache: new UniversalCache(false),
          retrieve_player: options?.retrievePlayer !== false,
          generate_session_locally: false,
        });
        attachServerSessionListeners(freshUnauthYt, state);
        state.sessionNeedsRecreate = false;
        state.yt = freshUnauthYt;
        return freshUnauthYt;
      }
    }

    state.sessionNeedsRecreate = false;
    state.yt = yt;
    return yt;
  })().catch((err) => {
    state.ytPromise = null;
    state.yt = null;
    state.listenersAttached = false;
    throw err;
  });

  const yt = await state.ytPromise;
  return {
    yt,
    state,
    cacheStatus: recreating ? 'recreated' : 'created',
    lookupMs: Number((performance.now() - lookupStart).toFixed(2)),
  };
}

async function getOrInitServerInnertubeSession(
  ownerKey: string,
  options?: { retrievePlayer?: boolean; forceRecreate?: boolean }
): Promise<Innertube> {
  const { yt } = await getOrInitServerInnertubeSessionWithMeta(ownerKey, options);
  return yt;
}

function buildServerStatus(state: ServerYtmSessionState): YouTubeMusicAccountStatus {
  const activeProfile = state.profiles.find((p) => p.isSelected) || state.profiles[0] || null;
  const connected = Boolean(state.yt?.session?.logged_in && state.credentials);

  return {
    connected,
    expired: Boolean(!connected && state.expired),
    authMode: 'innertube-device',
    authPending: state.authPending,
    deviceCode: state.authPending ? state.deviceCode : null,
    activeProfile: connected ? activeProfile : null,
    availableProfiles: connected ? state.profiles : [],
    lastSyncedAt: state.lastSyncedAt,
    supportedQualityLabel: DEFAULT_QUALITY_LABEL,
    premiumVerified: false,
    premiumNotice: connected ? SERVER_SCOPE_NOTICE : undefined,
    error: state.authError,
  };
}

export async function initInnertubeAuthOnBoot(): Promise<void> {
  try {
    const uids = ytmCredentialVault.listUids();
    if (uids.length === 0) return;
    for (const uid of uids) {
      await getOrInitServerInnertubeSession(uid).catch(() => {
        console.warn('[InnerTube] Could not restore an encrypted user session on boot.');
      });
    }
  } catch (err) {
    console.warn('[InnerTube] Boot session restore warning:', err instanceof Error ? err.message : 'Unknown error');
  }
}

export async function getInnertubeAuthStatus(
  ownerKey: string
): Promise<YouTubeMusicAccountStatus> {
  const uid = assertValidAccountUid(ownerKey);
  const state = getOrCreateServerSession(uid);
  try {
    if (!state.yt) {
      const saved = readSavedRecordForOwner(state.ownerKey);
      if (saved?.credentials) {
        await getOrInitServerInnertubeSession(state.ownerKey);
      }
    }
    return buildServerStatus(state);
  } catch (err: any) {
    return {
      connected: false,
      authMode: 'innertube-device',
      authPending: state.authPending,
      deviceCode: state.authPending ? state.deviceCode : null,
      activeProfile: null,
      availableProfiles: [],
      supportedQualityLabel: DEFAULT_QUALITY_LABEL,
      error: String(err?.message || 'Unable to verify YouTube Music session on server.'),
    };
  }
}

export async function startInnertubeDeviceLogin(ownerKey: string): Promise<{
  ok: boolean;
  connected: boolean;
  authPending: boolean;
  verification_url?: string;
  user_code?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  status: YouTubeMusicAccountStatus;
}> {
  const uid = assertValidAccountUid(ownerKey);
  const state = getOrCreateServerSession(uid);
  try {
    const yt = await getOrInitServerInnertubeSession(state.ownerKey);

    if (yt.session.logged_in && state.credentials) {
      return {
        ok: true,
        connected: true,
        authPending: false,
        status: buildServerStatus(state),
      };
    }

    if (state.authPending && state.deviceCode?.userCode) {
      return {
        ok: true,
        connected: false,
        authPending: true,
        verification_url: state.deviceCode.verificationUrl,
        user_code: state.deviceCode.userCode,
        expires_in: state.deviceCode.expiresIn,
        interval: state.deviceCode.interval,
        status: buildServerStatus(state),
      };
    }

    state.authError = undefined;
    state.authPending = false;
    state.deviceCode = null;

    const codePayload = await new Promise<YouTubeMusicDeviceCode>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          yt.session.off?.('auth-pending', onPending);
          yt.session.off?.('auth-error', onAuthErr);
          reject(new Error('Timed out waiting for Google TV device code from YouTube.'));
        }
      }, 15000);

      const onPending = (data: any) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        yt.session.off?.('auth-pending', onPending);
        yt.session.off?.('auth-error', onAuthErr);
        resolve({
          userCode: String(data?.user_code || '').trim(),
          verificationUrl: String(data?.verification_url || 'https://www.google.com/device').trim(),
          expiresIn: Number(data?.expires_in) || 1800,
          interval: Number(data?.interval) || 5,
          issuedAt: Date.now(),
        });
      };

      const onAuthErr = (err: any) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        yt.session.off?.('auth-pending', onPending);
        yt.session.off?.('auth-error', onAuthErr);
        reject(new Error(String(err?.message || 'Unable to generate YouTube TV device code.')));
      };

      yt.session.on('auth-pending', onPending);
      yt.session.on('auth-error', onAuthErr);

      void yt.session.signIn().catch((err: any) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          yt.session.off?.('auth-pending', onPending);
          yt.session.off?.('auth-error', onAuthErr);
          reject(
            new Error(String(err?.message || 'Unable to start YouTube TV device sign-in.'))
          );
        }
      });
    });

    if (!codePayload.userCode) {
      throw new Error('Google did not return a device verification code.');
    }

    return {
      ok: true,
      connected: false,
      authPending: true,
      verification_url: codePayload.verificationUrl,
      user_code: codePayload.userCode,
      expires_in: codePayload.expiresIn,
      interval: codePayload.interval,
      status: buildServerStatus(state),
    };
  } catch (err: any) {
    const message = String(err?.message || 'Unable to start YouTube Music device login.');
    state.authError = message;
    return {
      ok: false,
      connected: false,
      authPending: false,
      error: message,
      status: buildServerStatus(state),
    };
  }
}

export async function selectInnertubeProfile(
  ownerKey: string,
  profileId?: string
): Promise<YouTubeMusicAccountStatus> {
  const uid = assertValidAccountUid(ownerKey);
  const state = getOrCreateServerSession(uid);
  if (!state.credentials) {
    return buildServerStatus(state);
  }

  const matched = state.profiles.find(
    (p) => p.id === profileId || (Boolean(p.pageId) && p.pageId === profileId)
  );
  // Strictly assign ONLY real YouTube numeric/Gaia pageId values to onBehalfOfUser;
  // never pass synthetic profile IDs (ytm_prof_*, @handle, ytm_personal_default).
  const nextValidPageId = isValidYoutubePageId(matched?.pageId)
    ? matched.pageId
    : isValidYoutubePageId(profileId)
    ? profileId
    : undefined;

  state.selectedProfileId = matched?.id || state.profiles[0]?.id || undefined;
  state.selectedPageId = nextValidPageId;
  state.profileGeneration += 1;

  state.profiles = state.profiles.map((p) => ({
    ...p,
    isSelected: Boolean(profileId) && (p.id === profileId || (Boolean(p.pageId) && p.pageId === profileId)),
  }));
  if (state.profiles.length > 0 && !state.profiles.some((p) => p.isSelected)) {
    state.profiles[0].isSelected = true;
    state.selectedProfileId = state.profiles[0].id;
    state.selectedPageId = isValidYoutubePageId(state.profiles[0].pageId)
      ? state.profiles[0].pageId
      : undefined;
  }

  if (state.yt?.session?.context?.user) {
    if (state.selectedPageId) {
      state.yt.session.context.user.onBehalfOfUser = state.selectedPageId;
    } else {
      delete state.yt.session.context.user.onBehalfOfUser;
    }
  }

  // Evict all server-side personal caches for this UID so the previous profile's
  // home feed, playlist details, or library pages cannot bleed across profiles.
  invalidateUserInnertubeCaches(uid);

  const activeProfile = state.profiles.find((p) => p.isSelected) || state.profiles[0] || null;
  saveRecordForOwner(state.ownerKey, {
    credentials: state.credentials,
    selectedProfileId: state.selectedProfileId,
    selectedPageId: state.selectedPageId,
    profile: activeProfile,
    savedAt: Date.now(),
  });

  return buildServerStatus(state);
}

export async function logoutInnertube(
  ownerKey: string
): Promise<YouTubeMusicAccountStatus> {
  const uid = assertValidAccountUid(ownerKey);
  const state = sessionsByKey.get(uid);
  if (state) {
    state.profileGeneration += 1;
    try {
      await state.yt?.session?.signOut?.().catch(() => {});
    } catch {
      // Ignore sign-out errors
    }

    state.yt = null;
    state.ytPromise = null;
    state.credentials = null;
    state.profiles = [];
    state.selectedProfileId = undefined;
    state.selectedPageId = undefined;
    state.authPending = false;
    state.deviceCode = null;
    state.expired = false;
    state.authError = undefined;
    state.listenersAttached = false;
    sessionsByKey.delete(uid);
  }

  invalidateUserInnertubeCaches(uid);
  deleteRecordForOwner(uid);
  return {
    connected: false,
    expired: false,
    authMode: 'innertube-device',
    authPending: false,
    deviceCode: null,
    activeProfile: null,
    availableProfiles: [],
    supportedQualityLabel: DEFAULT_QUALITY_LABEL,
    premiumVerified: false,
  };
}

function mapTvTileToTrack(tile: any, fallbackAlbum = 'YouTube Music'): Track | null {
  const contentType = String(tile?.content_type || '').toUpperCase();
  if (contentType && contentType !== 'TILE_CONTENT_TYPE_VIDEO') return null;

  const tileSignals = parseRawTvTileMusicSignals(tile);
  if (tileSignals.isShort || tileSignals.isPodcast) return null;

  const videoId = String(
    tile?.content_id ||
      tile?.endpoint?.payload?.videoId ||
      tile?.endpoint?.payload?.contentId ||
      tile?.metadata?.title?.runs?.[0]?.endpoint?.payload?.videoId ||
      ''
  ).trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,16}$/.test(videoId)) return null;

  const title = String(
    tile?.metadata?.title?.text ||
      tile?.metadata?.title?.simpleText ||
      tile?.endpoint?.payload?.title?.simpleText ||
      ''
  ).trim();
  if (!title) return null;

  const lineStrings: string[] = [];
  if (Array.isArray(tile?.metadata?.lines)) {
    for (const line of tile.metadata.lines) {
      if (Array.isArray(line?.items)) {
        const joined = line.items
          .map((i: any) => String(i?.text?.text || '').trim())
          .filter(Boolean)
          .join(' ');
        if (joined) lineStrings.push(joined);
      }
    }
  }
  const rawSubtitle =
    lineStrings[0] ||
    String(tile?.endpoint?.payload?.subtitle?.simpleText || '').trim() ||
    'YouTube Music';
  const artist =
    rawSubtitle
      .split(/•|\u00a0\s*\u00a0|\s{2,}/)[0]
      ?.trim() || 'YouTube Music';

  const thumbs =
    tile?.header?.thumbnails ||
    tile?.endpoint?.payload?.thumbnail?.thumbnails ||
    [];
  const artwork =
    upgradeGoogleThumb(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const timeOverlay = Array.isArray(tile?.header?.thumbnail_overlays)
    ? tile.header.thumbnail_overlays.find(
        (o: any) => o?.type === 'ThumbnailOverlayTimeStatus' || o?.text
      )
    : null;
  const duration = parseDurationSeconds({ text: String(timeOverlay?.text || '') });

  return {
    id: sanitizeId(`ytm_${videoId}`),
    provider: 'youtube',
    title,
    artist,
    album: fallbackAlbum,
    artwork,
    duration,
    playbackRef: videoId,
    videoId,
    externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    isExplicit: false,
    isDownloadable: true,
    playbackStatus: 'full-audio',
    musicVideoType: tileSignals.musicVideoType,
    musicVerified: true,
    musicFilterReason: 'ytm_topics_music_shelf',
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: DEFAULT_QUALITY_LABEL,
    },
  };
}

export async function getInnertubeHomeFeed(ownerKey?: string | null): Promise<{
  sections: Array<{ id: string; title: string; subtitle?: string; tracks: Track[] }>;
  songs: Track[];
  profileId?: string;
}> {
  const verifiedUid = isValidAccountUid(ownerKey) ? ownerKey.trim() : null;
  let state: ServerYtmSessionState | null = null;
  if (verifiedUid) {
    state = sessionsByKey.get(verifiedUid) || null;
    if (!state && readSavedRecordForOwner(verifiedUid)) {
      await getOrInitServerInnertubeSession(verifiedUid).catch(() => null);
      state = sessionsByKey.get(verifiedUid) || null;
    }
  }
  const isSignedIn = Boolean(verifiedUid && state?.yt?.session?.logged_in && state.credentials);
  const activeProfileId = isSignedIn && state
    ? resolveActiveProfileScope(state.profiles, state.selectedProfileId, state.selectedPageId)
    : null;
  const reqProfileGen = state?.profileGeneration ?? 0;
  const cacheKey = buildHomeFeedCacheKey(verifiedUid, activeProfileId, isSignedIn);
  const cached = apiCache.get<{
    sections: Array<{ id: string; title: string; subtitle?: string; tracks: Track[] }>;
    songs: Track[];
    profileId?: string;
  }>(cacheKey);
  if (cached) return cached;

  const sections: Array<{ id: string; title: string; subtitle?: string; tracks: Track[] }> = [];
  const seenIds = new Set<string>();
  const allSongs: Track[] = [];

  // 1. If signed in via TV device-code OAuth for this verified UID, fetch personalized music shelves using client: 'TV'
  let profileStale = false;
  if (isSignedIn && state?.yt) {
    try {
      const tvMusic: any = await state.yt.actions.execute('/browse', {
        browseId: 'FEtopics_music',
        client: 'TV',
        parse: true,
      });
      // Guard against stale/delayed response after a profile switch or logout
      if (!state.credentials || state.profileGeneration !== reqProfileGen) {
        profileStale = true;
      } else {
        const tvShelves: any[] = tvMusic?.contents_memo?.get?.('Shelf') || [];
        for (let idx = 0; idx < tvShelves.length; idx++) {
          const shelf = tvShelves[idx];
          const rawTitle = String(
            shelf?.title?.text || shelf?.header?.title?.text || ''
          ).trim();
          const title =
            rawTitle && rawTitle.toLowerCase() !== 'music'
              ? rawTitle
              : idx === 0
              ? 'Recommended for You'
              : `Your Music Mix ${idx + 1}`;
          const items = Array.isArray(shelf?.content?.items) ? shelf.content.items : [];
          const tracks: Track[] = [];
          for (const tile of items) {
            const mapped = mapTvTileToTrack(tile, title);
            if (mapped) {
              tracks.push(mapped);
              if (!seenIds.has(mapped.id)) {
                seenIds.add(mapped.id);
                allSongs.push(mapped);
              }
            }
            if (tracks.length >= 16) break;
          }
          if (tracks.length > 0) {
            sections.push({
              id: sanitizeId(`ytm_tv_sec_${idx}_${title}`),
              title,
              subtitle: 'Personalized from your YouTube Music account',
              tracks,
            });
          }
          if (sections.length >= 4) break;
        }
      }
    } catch {
      // Fall through to unauthenticated YTMUSIC home feed below
    }
  }

  // 2. Fetch standard YouTube Music home shelves via unauthenticated YTMUSIC client
  try {
    const anonYt = await getInnertubeClient();
    const homeFeed: any = await anonYt.music.getHomeFeed();
    const rawSections = Array.isArray(homeFeed?.sections) ? homeFeed.sections : [];

    for (let sIdx = 0; sIdx < rawSections.length; sIdx++) {
      const sec = rawSections[sIdx];
      const title = String(sec?.header?.title?.text || sec?.title?.text || sec?.title || '').trim();
      const contents = Array.isArray(sec?.contents) ? sec.contents : [];
      const tracks: Track[] = [];

      for (const item of contents) {
        const mapped = mapInnertubeMusicItem(item, { fallbackAlbum: title || 'YouTube Music' });
        if (mapped) {
          tracks.push(mapped);
          if (!seenIds.has(mapped.id)) {
            seenIds.add(mapped.id);
            allSongs.push(mapped);
          }
        }
        if (tracks.length >= 16) break;
      }

      if (title && tracks.length > 0) {
        sections.push({
          id: sanitizeId(`ytm_sec_${sIdx}_${title}`),
          title,
          tracks,
        });
      }
      if (sections.length >= 8) break;
    }
  } catch (err) {
    console.warn('[InnerTube] Public YTMUSIC home feed warning:', err);
  }

  const result = {
    sections,
    songs: allSongs.slice(0, 32),
    ...(activeProfileId ? { profileId: activeProfileId } : {}),
  };
  const stillSameGeneration = !state || state.profileGeneration === reqProfileGen;
  if (!profileStale && stillSameGeneration && (sections.length > 0 || allSongs.length > 0)) {
    apiCache.set(cacheKey, result, 5 * 60 * 1000);
  }
  return result;
}

const EXCLUDED_SYSTEM_PLAYLIST_IDS = new Set(['LM', 'LL', 'WL', 'YS', 'SE']);

function extractRawText(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.simpleText === 'string') return val.simpleText.trim();
  if (typeof val.text === 'string') return val.text.trim();
  if (Array.isArray(val.runs)) {
    return val.runs.map((r: any) => String(r?.text || '')).join('').trim();
  }
  return '';
}

function extractRawLines(tile: any): string[] {
  const lines = tile?.metadata?.tileMetadataRenderer?.lines;
  if (!Array.isArray(lines)) return [];
  const out: string[] = [];
  for (const line of lines) {
    const items = line?.lineRenderer?.items;
    if (!Array.isArray(items)) continue;
    const parts = items
      .map((i: any) => extractRawText(i?.lineItemRenderer?.text))
      .map((s: string) => s.replace(/\u00a0/g, ' ').trim())
      .filter((s: string) => Boolean(s) && s !== '•' && s !== '·');
    if (parts.length > 0) {
      out.push(parts.join(' · '));
    }
  }
  return out;
}

function parseTrackCountFromText(text: string): number | undefined {
  const match = text.match(/(\d[\d,]*)\s*(tracks?|songs?|videos?|episodes?)\b/i);
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parsePrivacyFromText(text: string): 'public' | 'unlisted' | 'private' | 'unknown' {
  if (/\bprivate\b/i.test(text)) return 'private';
  if (/\bunlisted\b/i.test(text)) return 'unlisted';
  if (/\bpublic\b/i.test(text)) return 'public';
  return 'unknown';
}

function normalizeExtractedPlaylistId(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const stripped = trimmed.startsWith('VL') ? trimmed.slice(2).trim() : trimmed;
  if (!/^[a-zA-Z0-9_-]{2,128}$/.test(stripped)) return '';
  return stripped;
}

function looksLikePlaylistId(id: string): boolean {
  if (!id) return false;
  if (
    id.startsWith('PL') ||
    id.startsWith('OLAK') ||
    id.startsWith('RDCLAK') ||
    id.startsWith('RDAMPL') ||
    id.startsWith('UU') ||
    id.startsWith('FL') ||
    id === 'SS'
  ) {
    return true;
  }
  return false;
}

function extractNextContinuations(rawData: any): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const nextTok =
      typeof node.nextContinuationData?.continuation === 'string'
        ? node.nextContinuationData.continuation.trim()
        : typeof node.continuationCommand?.token === 'string'
        ? node.continuationCommand.token.trim()
        : '';
    if (nextTok && !seen.has(nextTok)) {
      seen.add(nextTok);
      tokens.push(nextTok);
    }
    for (const v of Object.values(node)) {
      walk(v, depth + 1);
    }
  };
  walk(rawData);
  return tokens;
}

function mapRawTvTileToTrack(
  tile: any,
  fallbackAlbum = 'YouTube Music',
  options?: { markVerified?: boolean; verifyReason?: string }
): Track | null {
  const contentType = String(tile?.contentType || '').toUpperCase();
  if (contentType && contentType !== 'TILE_CONTENT_TYPE_VIDEO') return null;

  const tileSignals = parseRawTvTileMusicSignals(tile);
  if (tileSignals.isShort || tileSignals.isPodcast) return null;
  if (
    tileSignals.isNonMusicLive &&
    !options?.markVerified &&
    !tileSignals.hasMusicBadge &&
    !tileSignals.hasMusicBrowseTarget
  ) {
    return null;
  }

  const nav = tile?.onSelectCommand || tile?.navigationEndpoint || {};
  const videoId = String(
    nav?.watchEndpoint?.videoId ||
      tile?.contentId ||
      tile?.metadata?.tileMetadataRenderer?.title?.runs?.[0]?.navigationEndpoint?.watchEndpoint
        ?.videoId ||
      ''
  ).trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,16}$/.test(videoId)) return null;

  const title = extractRawText(tile?.metadata?.tileMetadataRenderer?.title);
  if (!title) return null;

  const lines = extractRawLines(tile);
  const rawSubtitle = lines[0] || 'YouTube Music';
  const artist =
    rawSubtitle
      .split(/·|•|\u00a0\s*\u00a0|\s{2,}/)[0]
      ?.trim() || 'YouTube Music';

  const thumbs = tile?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || [];
  const artwork =
    upgradeGoogleThumb(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const overlays = Array.isArray(tile?.header?.tileHeaderRenderer?.thumbnailOverlays)
    ? tile.header.tileHeaderRenderer.thumbnailOverlays
    : [];
  let durationText = '';
  for (const overlay of overlays) {
    const t = extractRawText(overlay?.thumbnailOverlayTimeStatusRenderer?.text);
    if (t) {
      durationText = t;
      break;
    }
  }
  const duration = parseDurationSeconds({ text: durationText });

  const hasIntrinsicMusicVerification =
    Boolean(options?.markVerified) ||
    tileSignals.musicVideoType === 'ATV' ||
    tileSignals.musicVideoType === 'OMV' ||
    tileSignals.musicVideoType === 'PRIVATELY_OWNED' ||
    tileSignals.hasMusicBadge ||
    tileSignals.hasMusicBrowseTarget;

  return {
    id: sanitizeId(`ytm_${videoId}`),
    provider: 'youtube',
    title,
    artist,
    album: fallbackAlbum,
    artwork,
    duration,
    playbackRef: videoId,
    videoId,
    externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    isExplicit: false,
    isDownloadable: true,
    playbackStatus: 'full-audio',
    ...(tileSignals.musicVideoType ? { musicVideoType: tileSignals.musicVideoType } : {}),
    ...(hasIntrinsicMusicVerification
      ? {
          musicVerified: true,
          musicFilterReason:
            options?.verifyReason ||
            (tileSignals.musicVideoType
              ? `tv_tile_${tileSignals.musicVideoType.toLowerCase()}`
              : 'tv_tile_music_metadata'),
        }
      : {}),
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: DEFAULT_QUALITY_LABEL,
    },
  };
}

function mapRawMusicListItemToTrack(
  renderer: any,
  fallbackAlbum = 'YouTube Music',
  verifyReason = 'ytm_music_list_item'
): Track | null {
  const watchEndpoint =
    renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint ||
    renderer?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]
      ?.navigationEndpoint?.watchEndpoint ||
    renderer?.playlistItemData;

  const videoId = String(
    watchEndpoint?.videoId || renderer?.playlistItemData?.videoId || ''
  ).trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,16}$/.test(videoId)) return null;

  const rawMvType =
    watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
      ?.musicVideoType || '';
  const musicVideoType = normalizeMusicVideoType(rawMvType);
  if (musicVideoType === 'PODCAST_EPISODE') return null;

  const flexColumns = Array.isArray(renderer?.flexColumns) ? renderer.flexColumns : [];
  const title = extractRawText(
    flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text
  );
  if (!title) return null;

  const secondaryRuns =
    flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const artists: string[] = [];
  let albumName = '';
  for (const run of secondaryRuns) {
    const t = String(run?.text || '').trim();
    if (!t || t === '•' || t === '·' || t === '&' || t === ',') continue;
    const pageType = String(
      run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType || ''
    ).toUpperCase();
    if (pageType.includes('PODCAST')) return null;
    if (pageType === 'MUSIC_PAGE_TYPE_ALBUM') {
      albumName = t;
    } else if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
      artists.push(t);
    }
  }
  const fallbackSubtitle = extractRawText(
    flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text
  );
  const artist =
    artists.length > 0
      ? artists.join(', ')
      : fallbackSubtitle.split(/·|•/)[0]?.trim() || 'YouTube Music';

  const fixedColumns = Array.isArray(renderer?.fixedColumns) ? renderer.fixedColumns : [];
  const durationText = extractRawText(
    fixedColumns[0]?.musicResponsiveListItemFixedColumnRenderer?.text
  );
  const duration = parseDurationSeconds({ text: durationText });

  const thumbs =
    renderer?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
  const artwork =
    upgradeGoogleThumb(thumbs) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    id: sanitizeId(`ytm_${videoId}`),
    provider: 'youtube',
    title,
    artist,
    album: albumName || fallbackAlbum,
    artwork,
    duration,
    playbackRef: videoId,
    videoId,
    externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    isExplicit: false,
    isDownloadable: true,
    playbackStatus: 'full-audio',
    musicVideoType: musicVideoType || 'ATV',
    musicVerified: true,
    musicFilterReason: verifyReason,
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: DEFAULT_QUALITY_LABEL,
    },
  };
}

function extractRawTvTracks(
  rawData: any,
  fallbackAlbum: string,
  options?: { markVerified?: boolean; verifyReason?: string }
): Track[] {
  const tracks: Track[] = [];
  const seen = new Set<string>();
  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node.musicResponsiveListItemRenderer) {
      const mapped = mapRawMusicListItemToTrack(
        node.musicResponsiveListItemRenderer,
        fallbackAlbum,
        options?.verifyReason || 'ytm_music_list_item'
      );
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        tracks.push(mapped);
      }
      return;
    }
    if (node.tileRenderer) {
      const mapped = mapRawTvTileToTrack(node.tileRenderer, fallbackAlbum, options);
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        tracks.push(mapped);
      }
      return;
    }
    for (const v of Object.values(node)) {
      walk(v, depth + 1);
    }
  };
  walk(rawData);
  return tracks;
}

const MUSIC_VERIFY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MUSIC_VERIFY_CONCURRENCY = 6;
const MUSIC_VERIFY_ITEM_TIMEOUT_MS = 4000;

async function classifyVideoViaYtmNext(
  yt: Innertube,
  videoId: string
): Promise<YtmNextClassificationResult> {
  const cacheKey = `ytjs:music_verify:v1:${videoId}`;
  const cached = apiCache.get<YtmNextClassificationResult>(cacheKey);
  if (cached) return cached;

  try {
    const res: any = await Promise.race([
      yt.actions.execute('/next', {
        videoId,
        client: 'YTMUSIC',
        parse: false,
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('ytm_next_timeout')), MUSIC_VERIFY_ITEM_TIMEOUT_MS)
      ),
    ]);

    const result = classifyYtmNextResponse(res?.data ?? res, videoId);
    // Cache definitive classifications (do not cache missing-panel transient failures)
    if (result.reason !== 'ytm_next_missing_panel') {
      apiCache.set(cacheKey, result, MUSIC_VERIFY_CACHE_TTL_MS);
    }
    return result;
  } catch {
    return {
      isMusic: false,
      musicVideoType: 'UNKNOWN',
      reason: 'ytm_next_lookup_failed',
    };
  }
}

/**
 * Verifies general YouTube `FEhistory` / `FElibrary` tracks against YouTube Music's
 * authoritative `/next` catalog metadata (`musicVideoType`, artist/album browse entities,
 * and music-entity `Related`/`Lyrics` tab indexing).
 *
 * Fail-closed policy: videos that YouTube Music does not index as music (motorcycles,
 * promos, vlogs, tutorials, gaming, news, podcasts, general Shorts) are excluded.
 */
async function verifyYoutubeHistoryTracksAreMusic(
  tracks: Track[],
  knownMusicVideoIds?: Set<string>,
  maxResultCount = 60
): Promise<Track[]> {
  if (!tracks.length) return [];

  let anonYt: Innertube | null = null;
  try {
    anonYt = await getInnertubeClient();
  } catch {
    anonYt = null;
  }

  const results = new Array<Track | null>(tracks.length).fill(null);
  let cursor = 0;

  const worker = async () => {
    while (cursor < tracks.length) {
      const idx = cursor++;
      const track = tracks[idx];
      if (!track || !track.videoId) continue;

      if (track.isShort || track.musicVideoType === 'PODCAST_EPISODE') {
        continue;
      }

      // Fast-pass tracks already verified from music-native endpoints or user's Liked Music (VLLM)
      if (
        track.musicVerified === true ||
        track.musicVideoType === 'ATV' ||
        track.musicVideoType === 'OMV' ||
        track.musicVideoType === 'PRIVATELY_OWNED' ||
        knownMusicVideoIds?.has(track.videoId) ||
        knownMusicVideoIds?.has(track.id)
      ) {
        results[idx] = {
          ...track,
          musicVerified: true,
          musicFilterReason:
            track.musicFilterReason ||
            (knownMusicVideoIds?.has(track.videoId) || knownMusicVideoIds?.has(track.id)
              ? 'known_vllm_liked_music'
              : 'verified_music_metadata'),
        };
        continue;
      }

      if (!anonYt) {
        // Without metadata lookup capability, fail closed on unverified FEhistory items
        continue;
      }

      const verdict = await classifyVideoViaYtmNext(anonYt, track.videoId);
      if (!verdict.isMusic) {
        continue;
      }

      const isGenericAlbum =
        !track.album ||
        track.album === 'Recently Played' ||
        track.album === 'YouTube Library' ||
        track.album === 'YouTube Music';

      results[idx] = {
        ...track,
        artist: verdict.verifiedArtist || track.artist,
        album: (isGenericAlbum && verdict.verifiedAlbum) ? verdict.verifiedAlbum : track.album,
        musicVideoType: verdict.musicVideoType,
        musicVerified: true,
        musicFilterReason: verdict.reason,
      };
    }
  };

  const workerCount = Math.min(MUSIC_VERIFY_CONCURRENCY, tracks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const verified: Track[] = [];
  for (const item of results) {
    if (item) {
      verified.push(item);
      if (verified.length >= maxResultCount) break;
    }
  }
  return verified;
}

export function extractPlaylistsFromAnyResponse(
  rawData: any,
  opts: {
    allowSystemSounds?: boolean;
    ytProfileId?: string;
    defaultOwnerName?: string;
  } = {}
): YouTubeMusicLibraryPlaylistSummary[] {
  const results: YouTubeMusicLibraryPlaylistSummary[] = [];
  const seenIds = new Set<string>();

  const pushCandidate = (candidate: {
    rawId: string;
    title: string;
    artwork: string;
    ownerName?: string;
    description?: string;
    subtitle?: string;
    trackCount?: number;
    privacy?: 'public' | 'unlisted' | 'private' | 'unknown';
  }) => {
    const playlistId = normalizeExtractedPlaylistId(candidate.rawId);
    const title = candidate.title.trim();
    if (!playlistId || !title) return;
    if (EXCLUDED_SYSTEM_PLAYLIST_IDS.has(playlistId.toUpperCase())) return;
    if (playlistId.toUpperCase() === 'SS' && !opts.allowSystemSounds) return;
    if (seenIds.has(playlistId)) return;
    seenIds.add(playlistId);

    const subtitle =
      candidate.subtitle?.trim() ||
      (typeof candidate.trackCount === 'number'
        ? `YouTube Music · ${candidate.trackCount} ${candidate.trackCount === 1 ? 'track' : 'tracks'}`
        : 'YouTube Music Playlist');

    results.push({
      id: sanitizeId(`ytm_lib_pl_${playlistId}`),
      playlistId,
      title,
      subtitle,
      artwork: candidate.artwork || '',
      ownerName: candidate.ownerName?.trim() || opts.defaultOwnerName || undefined,
      description: candidate.description?.trim() || undefined,
      trackCount: candidate.trackCount,
      privacy: candidate.privacy || 'unknown',
      ytProfileId: opts.ytProfileId,
    });
  };

  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    // 1. YouTube TV tileRenderer (FEmusic_liked_playlists, FElibrary, FEplaylist_aggregation)
    if (node.tileRenderer) {
      const tile = node.tileRenderer;
      const cType = String(tile?.contentType || '').toUpperCase();
      const nav = tile?.onSelectCommand || tile?.navigationEndpoint || {};
      const titleNav =
        tile?.metadata?.tileMetadataRenderer?.title?.runs?.[0]?.navigationEndpoint || {};
      const navBrowseId = String(
        nav?.browseEndpoint?.browseId || titleNav?.browseEndpoint?.browseId || ''
      ).trim();
      const navPlaylistId = String(
        nav?.watchPlaylistEndpoint?.playlistId ||
          nav?.watchEndpoint?.playlistId ||
          titleNav?.watchPlaylistEndpoint?.playlistId ||
          titleNav?.watchEndpoint?.playlistId ||
          ''
      ).trim();
      const rawContentId = String(tile?.contentId || '').trim();

      const isPlaylistTile =
        cType === 'TILE_CONTENT_TYPE_PLAYLIST' ||
        navBrowseId.startsWith('VL') ||
        Boolean(navPlaylistId);

      if (isPlaylistTile) {
        // Priority: VL browseId -> watchPlaylistEndpoint.playlistId -> contentId ONLY if it looks like a playlist ID
        // (on FEmusic_liked_playlists, tile.contentId is often the first video's ID, NOT the playlist ID!)
        const chosenId =
          (navBrowseId.startsWith('VL') ? navBrowseId : '') ||
          navPlaylistId ||
          (looksLikePlaylistId(rawContentId) ? rawContentId : '');
        const title = extractRawText(tile?.metadata?.tileMetadataRenderer?.title);
        const lines = extractRawLines(tile);
        const joinedLines = lines.join(' · ');
        const trackCount = parseTrackCountFromText(joinedLines);
        const privacy = parsePrivacyFromText(joinedLines);

        // On FEmusic_liked_playlists: lines[0] is typically ownerName ("BeyondFrame Studios." / "antonio romero perez"),
        // lines[1] is "Playlist · 25 tracks" or "Auto playlist · Owner · 1 song".
        // On FElibrary / FEplaylist_aggregation: lines[0] is "Public · Updated 4 days ago" or "Private".
        let ownerName = '';
        let description = '';
        if (lines.length >= 2) {
          if (!/^(public|private|unlisted|playlist|auto playlist)\b/i.test(lines[0])) {
            ownerName = lines[0];
          }
          description = lines.slice(1).join(' · ');
        } else if (lines.length === 1) {
          const autoMatch = lines[0].match(/auto playlist\s*·\s*([^·]+)/i);
          if (autoMatch?.[1]) {
            ownerName = autoMatch[1].trim();
          }
          description = lines[0];
        }

        const thumbs = tile?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || [];
        pushCandidate({
          rawId: chosenId,
          title,
          artwork: upgradeGoogleThumb(thumbs),
          ownerName,
          description,
          subtitle: joinedLines || 'YouTube Music Playlist',
          trackCount,
          privacy,
        });
      }
      return;
    }

    // 2. gridPlaylistRenderer / compactPlaylistRenderer
    const plRenderer = node.gridPlaylistRenderer || node.compactPlaylistRenderer;
    if (plRenderer && typeof plRenderer === 'object') {
      const rawId =
        plRenderer.playlistId ||
        plRenderer.navigationEndpoint?.browseEndpoint?.browseId ||
        plRenderer.navigationEndpoint?.watchEndpoint?.playlistId ||
        '';
      const title = extractRawText(plRenderer.title);
      const countText = extractRawText(plRenderer.videoCountText || plRenderer.videoCountShortText);
      const ownerName = extractRawText(plRenderer.shortBylineText || plRenderer.longBylineText);
      const thumbs =
        plRenderer.thumbnail?.thumbnails ||
        plRenderer.thumbnails?.[0]?.thumbnails ||
        [];
      pushCandidate({
        rawId,
        title,
        artwork: upgradeGoogleThumb(thumbs),
        ownerName,
        subtitle: [ownerName, countText].filter(Boolean).join(' · '),
        trackCount: parseTrackCountFromText(`${countText} tracks`) ?? (Number(countText) || undefined),
      });
      return;
    }

    // 3. musicTwoRowItemRenderer (YouTube Music shelves)
    if (node.musicTwoRowItemRenderer) {
      const m = node.musicTwoRowItemRenderer;
      const browseId = String(m?.navigationEndpoint?.browseEndpoint?.browseId || '').trim();
      const playlistId =
        (browseId.startsWith('VL') ? browseId : '') ||
        String(m?.navigationEndpoint?.watchPlaylistEndpoint?.playlistId || '').trim();
      if (playlistId) {
        const title = extractRawText(m.title);
        const subtitle = extractRawText(m.subtitle);
        const thumbs = m?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        pushCandidate({
          rawId: playlistId,
          title,
          artwork: upgradeGoogleThumb(thumbs),
          subtitle,
          trackCount: parseTrackCountFromText(subtitle),
        });
      }
      return;
    }

    // 4. lockupViewModel (newer YouTube playlist lockups)
    if (node.lockupViewModel && node.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST') {
      const lv = node.lockupViewModel;
      const rawId =
        lv.contentId ||
        lv.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint?.browseId ||
        '';
      const title = extractRawText(lv.metadata?.lockupMetadataViewModel?.title?.content);
      const thumbs =
        lv.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image
          ?.sources || [];
      pushCandidate({
        rawId,
        title,
        artwork: upgradeGoogleThumb(thumbs),
        subtitle: 'YouTube Music Playlist',
      });
      return;
    }

    for (const v of Object.values(node)) {
      walk(v, depth + 1);
    }
  };

  walk(rawData);
  return results;
}

function parseSubscriberCount(text: string): number | undefined {
  if (!text) return undefined;
  const m = text.match(/([\d.,]+)\s*([KMB])?\s*(?:subscribers?|monthly listeners?)/i);
  if (!m) return undefined;
  const base = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(base) || base <= 0) return undefined;
  const suffix = (m[2] || '').toUpperCase();
  if (suffix === 'B') return Math.round(base * 1_000_000_000);
  if (suffix === 'M') return Math.round(base * 1_000_000);
  if (suffix === 'K') return Math.round(base * 1_000);
  return Math.round(base);
}

/**
 * Extracts real saved albums from raw YouTube TV `/browse` responses (`parse: false`).
 * Strictly requires an explicit album browseId (`MPREb_*`, `OLAK5uy_*`) or explicit
 * album tile/page type so user playlists are never misclassified as albums.
 */
export function extractAlbumsFromTvResponse(rawData: any): AlbumSummary[] {
  const results: AlbumSummary[] = [];
  const seenIds = new Set<string>();

  const pushAlbum = (candidate: {
    rawId: string;
    title: string;
    artist: string;
    artwork: string;
    releaseYear?: string;
    trackCount?: number;
  }) => {
    const cleanId = String(candidate.rawId || '').trim().replace(/^VL/, '');
    const title = String(candidate.title || '').trim();
    if (!cleanId || !title) return;
    const key = cleanId.toLowerCase();
    if (seenIds.has(key)) return;
    seenIds.add(key);
    results.push({
      id: sanitizeId(`ytm_alb_${cleanId}`),
      provider: 'youtube',
      title,
      artist: candidate.artist.trim() || 'Unknown Artist',
      artwork: candidate.artwork || '',
      releaseYear: candidate.releaseYear,
      trackCount: candidate.trackCount,
    });
  };

  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    if (node.tileRenderer) {
      const tile = node.tileRenderer;
      const cType = String(tile?.contentType || '').toUpperCase();
      const nav = tile?.onSelectCommand || tile?.navigationEndpoint || {};
      const browseId = String(nav?.browseEndpoint?.browseId || '').trim();
      const watchPlaylistId = String(
        nav?.watchPlaylistEndpoint?.playlistId || nav?.watchEndpoint?.playlistId || ''
      ).trim();
      const candidateId = browseId || watchPlaylistId;
      const strippedId = candidateId.replace(/^VL/, '');
      const isAlbumId = strippedId.startsWith('MPREb_') || strippedId.startsWith('OLAK5uy_');
      const isAlbumTile = cType === 'TILE_CONTENT_TYPE_ALBUM' || isAlbumId;

      if (isAlbumTile && strippedId) {
        const title = extractRawText(tile?.metadata?.tileMetadataRenderer?.title);
        const lines = extractRawLines(tile);
        const joined = lines.join(' · ');
        const yearMatch = joined.match(/\b(19|20)\d{2}\b/);
        const artistLine =
          lines.find((l) => l && !/^(album|ep|single|\d+\s+songs?)$/i.test(l.trim())) || '';
        const artist = artistLine.split(/·|•/)[0]?.replace(/^(Album|EP|Single)\s*/i, '').trim() || '';
        const thumbs = tile?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || [];
        pushAlbum({
          rawId: strippedId,
          title,
          artist,
          artwork: upgradeGoogleThumb(thumbs),
          releaseYear: yearMatch?.[0],
          trackCount: parseTrackCountFromText(joined),
        });
      }
      return;
    }

    if (node.musicTwoRowItemRenderer) {
      const m = node.musicTwoRowItemRenderer;
      const browseId = String(m?.navigationEndpoint?.browseEndpoint?.browseId || '').trim();
      const pageType = String(
        m?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
          ?.browseEndpointContextMusicConfig?.pageType || ''
      );
      if (browseId.startsWith('MPREb_') || pageType === 'MUSIC_PAGE_TYPE_ALBUM') {
        const title = extractRawText(m.title);
        const subtitle = extractRawText(m.subtitle);
        const parts = subtitle.split(/·|•/).map((s) => s.trim()).filter(Boolean);
        const artist =
          parts.find((p) => !/^(album|ep|single|(19|20)\d{2})$/i.test(p)) || parts[0] || '';
        const yearMatch = subtitle.match(/\b(19|20)\d{2}\b/);
        const thumbs = m?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        pushAlbum({
          rawId: browseId,
          title,
          artist,
          artwork: upgradeGoogleThumb(thumbs),
          releaseYear: yearMatch?.[0],
        });
      }
      return;
    }

    for (const v of Object.values(node)) {
      walk(v, depth + 1);
    }
  };

  walk(rawData);
  return results;
}

/**
 * Extracts real subscribed channels / followed artists from raw YouTube TV `/browse`
 * responses (`parse: false`). Never fabricates follower counts or synthetic entries.
 */
export function extractArtistsFromTvResponse(rawData: any): ArtistSummary[] {
  const results: ArtistSummary[] = [];
  const seenIds = new Set<string>();

  const pushArtist = (candidate: {
    rawId: string;
    name: string;
    artwork: string;
    followerCount?: number;
  }) => {
    const cleanId = String(candidate.rawId || '').trim();
    const name = String(candidate.name || '').trim();
    if (!cleanId || !name) return;
    const key = cleanId.toLowerCase();
    if (seenIds.has(key)) return;
    seenIds.add(key);
    results.push({
      id: sanitizeId(`ytm_art_${cleanId}`),
      provider: 'youtube',
      name,
      artwork: candidate.artwork || '',
      ...(typeof candidate.followerCount === 'number' && candidate.followerCount > 0
        ? { followerCount: candidate.followerCount }
        : {}),
    });
  };

  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 25) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }

    if (node.tileRenderer) {
      const tile = node.tileRenderer;
      const cType = String(tile?.contentType || '').toUpperCase();
      const nav = tile?.onSelectCommand || tile?.navigationEndpoint || {};
      const browseId = String(nav?.browseEndpoint?.browseId || '').trim();
      const isArtistChannel =
        cType === 'TILE_CONTENT_TYPE_CHANNEL' ||
        browseId.startsWith('UC') ||
        browseId.startsWith('FEmusic_library_privately_owned_artist_detaila_');

      if (isArtistChannel && browseId) {
        const name = extractRawText(tile?.metadata?.tileMetadataRenderer?.title);
        const lines = extractRawLines(tile);
        const joined = lines.join(' · ');
        const thumbs = tile?.header?.tileHeaderRenderer?.thumbnail?.thumbnails || [];
        pushArtist({
          rawId: browseId,
          name,
          artwork: upgradeGoogleThumb(thumbs),
          followerCount: parseSubscriberCount(joined),
        });
      }
      return;
    }

    const chRenderer =
      node.gridChannelRenderer || node.compactChannelRenderer || node.channelRenderer;
    if (chRenderer && typeof chRenderer === 'object') {
      const channelId = String(
        chRenderer.channelId || chRenderer.navigationEndpoint?.browseEndpoint?.browseId || ''
      ).trim();
      const name = extractRawText(chRenderer.title);
      const subText = extractRawText(chRenderer.subscriberCountText);
      const thumbs = chRenderer.thumbnail?.thumbnails || [];
      if (channelId && name) {
        pushArtist({
          rawId: channelId,
          name,
          artwork: upgradeGoogleThumb(thumbs),
          followerCount: parseSubscriberCount(subText),
        });
      }
      return;
    }

    if (node.musicTwoRowItemRenderer) {
      const m = node.musicTwoRowItemRenderer;
      const browseId = String(m?.navigationEndpoint?.browseEndpoint?.browseId || '').trim();
      const pageType = String(
        m?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
          ?.browseEndpointContextMusicConfig?.pageType || ''
      );
      if (browseId.startsWith('UC') || pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
        const name = extractRawText(m.title);
        const subtitle = extractRawText(m.subtitle);
        const thumbs = m?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        pushArtist({
          rawId: browseId,
          name,
          artwork: upgradeGoogleThumb(thumbs),
          followerCount: parseSubscriberCount(subtitle),
        });
      }
      return;
    }

    for (const v of Object.values(node)) {
      walk(v, depth + 1);
    }
  };

  walk(rawData);
  return results;
}

export interface PaginatedTvCollectionResult<T> {
  items: T[];
  nextContinuation: string | null;
  hasMore: boolean;
  pagesFetched: number;
  stoppedByLoopDetection: boolean;
  incompleteReason?: string;
}

/**
 * Controlled, loop-safe continuation paginator for TV InnerTube `/browse` collections.
 * Enforces bounded page/item caps per call, tracks seen continuation tokens, stops on
 * repeating zero-yield pages, and returns the exact `nextContinuation` cursor when
 * additional pages remain upstream.
 */
export async function paginateTvBrowseCollection<T>(params: {
  fetchPage: (req: { browseId?: string; continuation?: string }) => Promise<any>;
  extractItems: (rawPage: any) => T[];
  getItemKey: (item: T) => string;
  initialBrowseId?: string;
  initialContinuation?: string | null;
  maxPages: number;
  maxItems: number;
  initialSeenIds?: Iterable<string>;
  extractContinuations?: (rawPage: any) => string[];
}): Promise<PaginatedTvCollectionResult<T>> {
  const {
    fetchPage,
    extractItems,
    getItemKey,
    initialBrowseId,
    initialContinuation,
    maxPages,
    maxItems,
    initialSeenIds,
    extractContinuations = extractNextContinuations,
  } = params;

  const safeMaxPages = Math.max(1, Math.min(20, Math.floor(maxPages)));
  const safeMaxItems = Math.max(1, Math.min(500, Math.floor(maxItems)));

  const items: T[] = [];
  const seenIds = new Set<string>(initialSeenIds || []);
  const seenTokens = new Set<string>();
  const queue: string[] = [];
  let pagesFetched = 0;
  let stoppedByLoopDetection = false;

  const processPage = (rawPage: any): { added: number; hitItemCap: boolean } => {
    const extracted = extractItems(rawPage);
    let added = 0;
    let hitItemCap = false;
    for (const item of extracted) {
      const key = getItemKey(item);
      if (!key || seenIds.has(key)) continue;
      if (items.length >= safeMaxItems) {
        hitItemCap = true;
        break;
      }
      seenIds.add(key);
      items.push(item);
      added++;
    }
    const nextTokens = extractContinuations(rawPage);
    for (const tok of nextTokens) {
      if (tok && !seenTokens.has(tok) && !queue.includes(tok)) {
        queue.push(tok);
      }
    }
    return { added, hitItemCap };
  };

  if (initialContinuation) {
    seenTokens.add(initialContinuation);
  }

  const firstRes = await fetchPage(
    initialContinuation
      ? { continuation: initialContinuation }
      : { browseId: initialBrowseId }
  ).catch(() => null);
  const firstData = firstRes?.data || firstRes;
  if (!firstData) {
    return {
      items: [],
      nextContinuation: null,
      hasMore: false,
      pagesFetched: 0,
      stoppedByLoopDetection: false,
    };
  }

  pagesFetched = 1;
  const firstOutcome = processPage(firstData);

  // If the first page already hit maxItems, leave the first continuation token queued for next request
  let hitItemCap = firstOutcome.hitItemCap;
  let consecutiveZeroPages = 0;

  while (queue.length > 0 && pagesFetched < safeMaxPages && items.length < safeMaxItems && !hitItemCap) {
    const token = queue.shift()!;
    if (!token || seenTokens.has(token)) {
      stoppedByLoopDetection = true;
      continue;
    }
    seenTokens.add(token);

    const nextRes = await fetchPage({ continuation: token }).catch(() => null);
    const nextData = nextRes?.data || nextRes;
    if (!nextData) break;
    pagesFetched++;

    const outcome = processPage(nextData);
    if (outcome.hitItemCap) {
      hitItemCap = true;
      break;
    }
    if (outcome.added === 0) {
      consecutiveZeroPages++;
      if (consecutiveZeroPages >= 1) {
        // Upstream returned a repeating page with zero new unique items — stop continuation loop
        stoppedByLoopDetection = true;
        queue.length = 0;
        break;
      }
    } else {
      consecutiveZeroPages = 0;
    }
  }

  const nextContinuation = !stoppedByLoopDetection && queue.length > 0 ? queue[0] : null;
  const hasMore = Boolean(nextContinuation);
  return {
    items,
    nextContinuation,
    hasMore,
    pagesFetched,
    stoppedByLoopDetection,
    ...(stoppedByLoopDetection && items.length > 0
      ? { incompleteReason: 'Upstream pagination stopped after returning duplicate pages.' }
      : {}),
  };
}

export async function syncInnertubeLibrary(
  ownerKey: string
): Promise<YouTubeMusicLibrarySync> {
  const uid = assertValidAccountUid(ownerKey);
  const state = getOrCreateServerSession(uid);
  const yt = await getOrInitServerInnertubeSession(state.ownerKey);
  if (!yt.session.logged_in || !state.credentials) {
    throw new Error('Connect YouTube Music first to synchronize your library.');
  }

  if (state.profiles.length === 0 || state.profiles[0]?.id === 'ytm_personal_default') {
    await refreshServerProfilesForState(yt, state).catch(() => {});
  }

  const reqProfileGen = state.profileGeneration;
  const activeProfile = state.profiles.find((p) => p.isSelected) || state.profiles[0] || null;
  const activeProfileId = resolveActiveProfileScope(
    state.profiles,
    state.selectedProfileId,
    state.selectedPageId
  );

  const likedTracks: Track[] = [];
  let likedPagination: YouTubeMusicLibrarySync['likedPagination'] = { hasMore: false, nextContinuation: null };
  const historyTracks: Track[] = [];
  let historyPagination: YouTubeMusicLibrarySync['historyPagination'] = { hasMore: false, nextContinuation: null };
  const recommendations: Track[] = [];
  const mixes: YouTubeMusicLibrarySync['mixes'] = [];
  const playlists: YouTubeMusicLibraryPlaylistSummary[] = [];
  const playlistMap = new Map<string, YouTubeMusicLibraryPlaylistSummary>();
  const savedAlbums: AlbumSummary[] = [];
  const seenAlbumIds = new Set<string>();
  const followedArtists: ArtistSummary[] = [];
  const seenArtistIds = new Set<string>();
  const seenLikedIds = new Set<string>();

  const tvFetchPage = (req: { browseId?: string; continuation?: string }) =>
    yt.actions.execute('/browse', {
      ...(req.continuation ? { continuation: req.continuation } : { browseId: req.browseId }),
      client: 'TV',
      parse: false,
    });

  const mergePlaylistCandidate = (pl: YouTubeMusicLibraryPlaylistSummary) => {
    const existing = playlistMap.get(pl.playlistId);
    if (!existing) {
      playlistMap.set(pl.playlistId, pl);
      playlists.push(pl);
      return;
    }
    if (!existing.artwork && pl.artwork) existing.artwork = pl.artwork;
    if (!existing.ownerName && pl.ownerName) existing.ownerName = pl.ownerName;
    if (typeof existing.trackCount !== 'number' && typeof pl.trackCount === 'number') {
      existing.trackCount = pl.trackCount;
    }
    if ((!existing.privacy || existing.privacy === 'unknown') && pl.privacy && pl.privacy !== 'unknown') {
      existing.privacy = pl.privacy;
    }
    if (!existing.description && pl.description) {
      existing.description = pl.description;
    }
  };

  const mergeAlbumCandidates = (albums: AlbumSummary[]) => {
    for (const alb of albums) {
      if (!alb?.id || seenAlbumIds.has(alb.id)) continue;
      seenAlbumIds.add(alb.id);
      savedAlbums.push(alb);
    }
  };

  const mergeArtistCandidates = (artists: ArtistSummary[]) => {
    for (const art of artists) {
      if (!art?.id || seenArtistIds.has(art.id)) continue;
      seenArtistIds.add(art.id);
      followedArtists.push(art);
    }
  };

  // 1. Fetch Liked Music (VLLM) via controlled TV continuation pagination
  // Initial sync fetches up to 4 pages / 150 items and returns `nextContinuation` for progressive "Load more".
  const knownMusicVideoIds = new Set<string>();
  try {
    const likedPage = await paginateTvBrowseCollection<Track>({
      fetchPage: tvFetchPage,
      extractItems: (page) =>
        extractRawTvTracks(page, 'Liked Music', {
          markVerified: true,
          verifyReason: 'ytm_vllm_liked_music',
        }),
      getItemKey: (t) => t.id,
      initialBrowseId: 'VLLM',
      maxPages: 4,
      maxItems: 150,
    });
    for (const t of likedPage.items) {
      if (!seenLikedIds.has(t.id)) {
        seenLikedIds.add(t.id);
        likedTracks.push(t);
        if (t.videoId) knownMusicVideoIds.add(t.videoId);
      }
    }
    likedPagination = {
      hasMore: likedPage.hasMore,
      nextContinuation: likedPage.nextContinuation,
      incompleteReason: likedPage.incompleteReason,
    };
  } catch {
    // Non-fatal VLLM error
  }

  // 2A. Fetch YouTube Music Playlists (FEmusic_liked_playlists) via TV client (parse: false + pagination)
  try {
    const plPage = await paginateTvBrowseCollection<YouTubeMusicLibraryPlaylistSummary>({
      fetchPage: tvFetchPage,
      extractItems: (page) =>
        extractPlaylistsFromAnyResponse(page, {
          allowSystemSounds: true,
          ytProfileId: activeProfileId,
        }),
      getItemKey: (pl) => pl.playlistId,
      initialBrowseId: 'FEmusic_liked_playlists',
      maxPages: 12,
      maxItems: 300,
    });
    for (const pl of plPage.items) mergePlaylistCandidate(pl);
  } catch {
    // Non-fatal FEmusic_liked_playlists error
  }

  // 2B. Supplement with FEplaylist_aggregation & FElibrary (TV client, parse: false) to capture any
  // additional user-created PL playlists, albums in FElibrary, and enrich metadata without duplicates.
  for (const browseId of ['FEplaylist_aggregation', 'FElibrary'] as const) {
    try {
      let feLibraryFirstData: any = null;
      const suppPage = await paginateTvBrowseCollection<YouTubeMusicLibraryPlaylistSummary>({
        fetchPage: async (req) => {
          const res = await tvFetchPage(req);
          if (browseId === 'FElibrary' && !req.continuation) {
            feLibraryFirstData = res?.data || res;
          }
          return res;
        },
        extractItems: (page) => {
          if (browseId === 'FElibrary') {
            mergeAlbumCandidates(extractAlbumsFromTvResponse(page));
            mergeArtistCandidates(extractArtistsFromTvResponse(page));
          }
          return extractPlaylistsFromAnyResponse(page, {
            allowSystemSounds: false,
            ytProfileId: activeProfileId,
          });
        },
        getItemKey: (pl) => pl.playlistId,
        initialBrowseId: browseId,
        maxPages: 6,
        maxItems: 200,
      });
      for (const pl of suppPage.items) mergePlaylistCandidate(pl);

      if (browseId === 'FElibrary' && feLibraryFirstData && likedTracks.length < 40) {
        const rawLibTracks = extractRawTvTracks(feLibraryFirstData, 'YouTube Library').slice(0, 40);
        const verifiedLibTracks = await verifyYoutubeHistoryTracksAreMusic(
          rawLibTracks,
          knownMusicVideoIds,
          40
        );
        for (const track of verifiedLibTracks) {
          if (!seenLikedIds.has(track.id)) {
            seenLikedIds.add(track.id);
            likedTracks.push(track);
            if (track.videoId) knownMusicVideoIds.add(track.videoId);
          }
          if (likedTracks.length >= 40) break;
        }
      }
    } catch {
      // Non-fatal supplementary browse error
    }
  }

  // 2C. Probe TV-supported Saved Albums (`FEmusic_liked_albums`) and Subscribed/Followed Artists
  // (`FEmusic_library_corpus_artists`, `FEmusic_library_corpus_track_artists`, `FEchannels`).
  // Strictly populates only when real account items are returned; never fabricates entries.
  try {
    const albPage = await paginateTvBrowseCollection<AlbumSummary>({
      fetchPage: tvFetchPage,
      extractItems: extractAlbumsFromTvResponse,
      getItemKey: (a) => a.id,
      initialBrowseId: 'FEmusic_liked_albums',
      maxPages: 3,
      maxItems: 100,
      initialSeenIds: seenAlbumIds,
    });
    mergeAlbumCandidates(albPage.items);
  } catch {
    // TV client may not expose FEmusic_liked_albums
  }

  for (const artistBrowseId of [
    'FEmusic_library_corpus_artists',
    'FEmusic_library_corpus_track_artists',
    'FEchannels',
  ] as const) {
    try {
      const artPage = await paginateTvBrowseCollection<ArtistSummary>({
        fetchPage: tvFetchPage,
        extractItems: extractArtistsFromTvResponse,
        getItemKey: (a) => a.id,
        initialBrowseId: artistBrowseId,
        maxPages: 3,
        maxItems: 100,
        initialSeenIds: seenArtistIds,
      });
      mergeArtistCandidates(artPage.items);
    } catch {
      // Non-fatal if TV client does not expose this browseId
    }
  }

  // 3. Fetch Music-Only Listening History:
  // First attempt YouTube Music's dedicated `FEmusic_history` endpoint.
  // If the TV surface returns empty/unsupported for `FEmusic_history`, fall back to `FEhistory`
  // and strictly verify every candidate via YouTube Music `/next` catalog metadata so non-music
  // YouTube watch history (motorcycles, promos, Shorts, vlogs, tutorials, gaming, news, podcasts)
  // is excluded.
  let usedDedicatedMusicHistory = false;
  try {
    const musicHistPage = await paginateTvBrowseCollection<Track>({
      fetchPage: tvFetchPage,
      extractItems: (page) =>
        extractRawTvTracks(page, 'Recently Played', {
          markVerified: true,
          verifyReason: 'ytm_femusic_history',
        }),
      getItemKey: (t) => t.id,
      initialBrowseId: 'FEmusic_history',
      maxPages: 3,
      maxItems: 60,
    });
    if (musicHistPage.items.length > 0) {
      usedDedicatedMusicHistory = true;
      historyTracks.push(...musicHistPage.items);
      historyPagination = {
        hasMore: musicHistPage.hasMore,
        nextContinuation: musicHistPage.nextContinuation,
        incompleteReason: musicHistPage.incompleteReason,
      };
    }
  } catch {
    // TV surface may not expose FEmusic_history; fall back to verified FEhistory below
  }

  if (!usedDedicatedMusicHistory) {
    try {
      const histPage = await paginateTvBrowseCollection<Track>({
        fetchPage: tvFetchPage,
        extractItems: (page) => extractRawTvTracks(page, 'Recently Played'),
        getItemKey: (t) => t.id,
        initialBrowseId: 'FEhistory',
        maxPages: 4,
        maxItems: 96,
      });
      const verifiedHistory = await verifyYoutubeHistoryTracksAreMusic(
        histPage.items,
        knownMusicVideoIds,
        60
      );
      historyTracks.push(...verifiedHistory);
      historyPagination = {
        hasMore: histPage.hasMore,
        nextContinuation: histPage.nextContinuation,
        incompleteReason: histPage.incompleteReason,
      };
    } catch {
      // Non-fatal history error
    }
  }

  // 4. Fetch Personalized Home Feed & Mixes (profile-scoped)
  try {
    const home = await getInnertubeHomeFeed(state.ownerKey);
    recommendations.push(...home.songs.slice(0, 20));
    for (const sec of home.sections.slice(0, 4)) {
      mixes.push({
        id: sec.id,
        title: sec.title,
        subtitle: sec.subtitle || 'YouTube Music Mix',
        artwork: sec.tracks[0]?.artwork || '',
        tracks: sec.tracks.slice(0, 12),
      });
    }
  } catch {
    // Non-fatal home feed error
  }

  const albumsSupported = savedAlbums.length > 0 ? 'supported' : 'empty_or_unsupported';
  const artistsSupported = followedArtists.length > 0 ? 'supported' : 'empty_or_unsupported';
  const unsupportedNames: string[] = [];
  if (albumsSupported !== 'supported') unsupportedNames.push('saved albums');
  if (artistsSupported !== 'supported') unsupportedNames.push('followed artists');

  if (state.profileGeneration === reqProfileGen) {
    state.lastSyncedAt = Date.now();
  }

  return {
    schemaVersion: 4,
    syncedAt: Date.now(),
    activeProfile,
    likedTracks,
    likedPagination,
    playlists,
    savedAlbums,
    followedArtists: filterGenuineMusicArtists(followedArtists, likedTracks),
    historyTracks,
    historyPagination,
    recommendations,
    mixes,
    collectionSupport: {
      savedAlbums: albumsSupported,
      followedArtists: artistsSupported,
      ...(unsupportedNames.length > 0
        ? {
            note: `YouTube TV OAuth returned no ${unsupportedNames.join(' or ')} items (the TV surface may not expose these YouTube Music-specific library tabs for this account).`,
          }
        : {}),
    },
  };
}

export interface InnertubeLibraryPageResult {
  ok: boolean;
  section: 'liked' | 'history';
  tracks: Track[];
  hasMore: boolean;
  nextContinuation: string | null;
  incompleteReason?: string;
  expired?: boolean;
  status?: number;
  error?: string;
}

/**
 * Progressive continuation loader for Liked Songs (`VLLM`) and Listening History (`FEhistory`).
 */
export async function getInnertubeLibraryPage(
  ownerKey: string,
  section: 'liked' | 'history',
  continuation: string,
  options: { limit?: number } = {}
): Promise<InnertubeLibraryPageResult> {
  const uid = assertValidAccountUid(ownerKey);
  const validContinuation = validateContinuationToken(continuation);
  if (!validContinuation) {
    return {
      ok: false,
      section,
      tracks: [],
      hasMore: false,
      nextContinuation: null,
      status: 400,
      error: 'Invalid continuation token.',
    };
  }

  const state = getOrCreateServerSession(uid);
  const yt = await getOrInitServerInnertubeSession(state.ownerKey);
  if (!yt.session.logged_in || !state.credentials) {
    return {
      ok: false,
      section,
      tracks: [],
      hasMore: false,
      nextContinuation: null,
      status: 401,
      expired: true,
      error: 'Connect YouTube Music first to load additional items.',
    };
  }

  const activeProfileId = resolveActiveProfileScope(
    state.profiles,
    state.selectedProfileId,
    state.selectedPageId
  );
  const limit = Math.max(10, Math.min(200, Math.floor(options.limit ?? (section === 'liked' ? 150 : 60))));
  const maxPages = section === 'liked' ? 4 : 3;
  const fallbackAlbum = section === 'liked' ? 'Liked Music' : 'Recently Played';
  const cacheKey = `ytjs:lib_page:v2:${uid}:${activeProfileId}:${section}:${limit}:${validContinuation.slice(0, 24)}_${validContinuation.length}`;
  const cached = apiCache.get<InnertubeLibraryPageResult>(cacheKey);
  if (cached) return cached;

  const reqProfileGen = state.profileGeneration;
  try {
    const page = await paginateTvBrowseCollection<Track>({
      fetchPage: (req) =>
        yt.actions.execute('/browse', {
          continuation: req.continuation,
          client: 'TV',
          parse: false,
        }),
      extractItems: (raw) =>
        extractRawTvTracks(
          raw,
          fallbackAlbum,
          section === 'liked'
            ? { markVerified: true, verifyReason: 'ytm_vllm_liked_music' }
            : undefined
        ),
      getItemKey: (t) => t.id,
      initialContinuation: validContinuation,
      maxPages,
      maxItems: section === 'history' ? Math.min(120, limit * 2) : limit,
    });

    const filteredTracks =
      section === 'history'
        ? await verifyYoutubeHistoryTracksAreMusic(page.items, undefined, limit)
        : page.items;

    const result: InnertubeLibraryPageResult = {
      ok: true,
      section,
      tracks: filteredTracks,
      hasMore: page.hasMore,
      nextContinuation: page.nextContinuation,
      incompleteReason: page.incompleteReason,
    };
    if (state.profileGeneration === reqProfileGen && filteredTracks.length > 0) {
      apiCache.set(cacheKey, result, 3 * 60 * 1000);
    }
    return result;
  } catch (err: any) {
    const status = Number(err?.info?.status || err?.status_code || err?.response?.status || 0);
    const rawMsg = String(err?.message || 'Unable to load additional library items.');
    if (status === 401 || /unauthenticated|invalid_grant|token expired/i.test(rawMsg)) {
      return {
        ok: false,
        section,
        tracks: [],
        hasMore: false,
        nextContinuation: null,
        status: 401,
        expired: true,
        error: 'Your YouTube Music session has expired. Please reconnect your account.',
      };
    }
    return {
      ok: false,
      section,
      tracks: [],
      hasMore: false,
      nextContinuation: null,
      status: status || 502,
      error: rawMsg.slice(0, 220),
    };
  }
}

export interface InnertubePlaylistDetailResult {
  ok: boolean;
  detail?: YouTubeMusicPlaylistDetail;
  status?: number;
  expired?: boolean;
  clientType?: 'TV' | 'YTMUSIC';
  error?: string;
}

function extractEntityMetadata(rawData: any): {
  title: string;
  description: string;
  ownerName?: string;
  artwork: string;
} {
  let title = '';
  let description = '';
  let ownerName = '';
  let artwork = '';

  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 20 || (title && artwork)) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    if (node.entityMetadataRenderer) {
      const em = node.entityMetadataRenderer;
      title = title || extractRawText(em.title);
      description = description || extractRawText(em.description);
      const thumbs = em.thumbnail?.thumbnails || [];
      artwork = artwork || upgradeGoogleThumb(thumbs);
      if (Array.isArray(em.bylines)) {
        for (const byline of em.bylines) {
          const text = extractRawText(byline?.text || byline?.simpleText || byline);
          if (text && !ownerName) {
            ownerName = text.split(/·|•/)[0]?.trim() || '';
          }
        }
      }
      return;
    }
    for (const v of Object.values(node)) walk(v, depth + 1);
  };

  walk(rawData);
  return { title, description, ownerName: ownerName || undefined, artwork };
}

export async function getInnertubePlaylistDetails(
  playlistId: string,
  ownerKey?: string | null,
  options: { limit?: number; continuation?: string | null; forceRefresh?: boolean } = {}
): Promise<InnertubePlaylistDetailResult> {
  const cleanId = normalizeExtractedPlaylistId(playlistId);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'Invalid YouTube Music playlist ID.' };
  }

  const validContinuation =
    options.continuation !== undefined && options.continuation !== null && options.continuation !== ''
      ? validateContinuationToken(options.continuation)
      : null;
  if (options.continuation && !validContinuation) {
    return { ok: false, status: 400, error: 'Invalid continuation token.' };
  }

  // Controlled chunk size per request (progressive continuation loads remaining pages without hard 200/300 wall)
  const limit = Math.max(1, Math.min(250, Math.floor(options.limit ?? 150)));
  const verifiedUid = ownerKey ? assertValidAccountUid(ownerKey) : null;

  let state: ServerYtmSessionState | null = null;
  if (verifiedUid) {
    state = sessionsByKey.get(verifiedUid) || null;
    if (!state && readSavedRecordForOwner(verifiedUid)) {
      await getOrInitServerInnertubeSession(verifiedUid).catch(() => null);
      state = sessionsByKey.get(verifiedUid) || null;
    }
  }

  const activeProfileId = state
    ? resolveActiveProfileScope(state.profiles, state.selectedProfileId, state.selectedPageId)
    : 'none';
  const reqProfileGen = state?.profileGeneration ?? 0;
  const cacheKey = buildPlaylistDetailCacheKey(
    verifiedUid,
    activeProfileId,
    cleanId,
    limit,
    validContinuation
  );
  if (!options.forceRefresh) {
    const cached = apiCache.get<YouTubeMusicPlaylistDetail>(cacheKey);
    if (cached) {
      return { ok: true, detail: cached, clientType: cached.accessClient };
    }
  }

  let tvFailureStatus: number | undefined;
  let tvFailureMessage = '';

  // 1. Authenticated TV client (supports private, unlisted, and public user playlists + continuation pages).
  // Strictly uses client: 'TV' so TV OAuth tokens are never sent to incompatible client types.
  if (verifiedUid && state?.yt && state.yt.session.logged_in && state.credentials) {
    try {
      let meta: { title: string; description: string; ownerName?: string; artwork: string } = {
        title: '',
        description: '',
        artwork: '',
      };
      const pageResult = await paginateTvBrowseCollection<Track>({
        fetchPage: async (req) => {
          const res: any = await state!.yt!.actions.execute('/browse', {
            ...(req.continuation
              ? { continuation: req.continuation }
              : { browseId: req.browseId }),
            client: 'TV',
            parse: false,
          });
          const data = res?.data || res;
          if (!req.continuation && data && !meta.title) {
            meta = extractEntityMetadata(data);
          }
          return res;
        },
        extractItems: (raw) => extractRawTvTracks(raw, meta.title || 'YouTube Music Playlist'),
        getItemKey: (t) => t.id,
        initialBrowseId: validContinuation ? undefined : `VL${cleanId}`,
        initialContinuation: validContinuation,
        maxPages: 8,
        maxItems: limit,
      });

      if (pageResult.items.length > 0 || meta.title || validContinuation) {
        const detail: YouTubeMusicPlaylistDetail = {
          playlistId: cleanId,
          title: meta.title || 'YouTube Music Playlist',
          description: meta.description || '',
          ownerName: meta.ownerName,
          artwork: meta.artwork || pageResult.items[0]?.artwork || '',
          trackCount: pageResult.items.length,
          tracks: pageResult.items,
          accessClient: 'TV',
          truncated: pageResult.hasMore || Boolean(pageResult.incompleteReason),
          hasMore: pageResult.hasMore,
          nextContinuation: pageResult.nextContinuation,
          incompleteReason: pageResult.incompleteReason,
        };
        if (state.profileGeneration === reqProfileGen) {
          apiCache.set(cacheKey, detail, 3 * 60 * 1000);
        }
        return { ok: true, detail, clientType: 'TV' };
      }
    } catch (err: any) {
      const status = Number(err?.info?.status || err?.status_code || err?.response?.status || 0);
      const rawMsg = String(err?.message || 'Unable to load playlist from YouTube TV client.');
      if (status === 401 || /unauthenticated|invalid_grant|token expired/i.test(rawMsg)) {
        return {
          ok: false,
          status: 401,
          expired: true,
          clientType: 'TV',
          error: 'Your YouTube Music session has expired. Please reconnect your account.',
        };
      }
      tvFailureStatus = status || 502;
      tvFailureMessage = rawMsg.slice(0, 220);
    }
  }

  // Continuation tokens from TV client cannot be replayed against unauthenticated YTMUSIC fallback
  if (validContinuation) {
    return {
      ok: false,
      status: tvFailureStatus || 400,
      clientType: 'TV',
      error: tvFailureMessage || 'Unable to load the next playlist page right now.',
    };
  }

  // 2. Public fallback via unauthenticated YTMUSIC client (never sends TV OAuth credentials).
  const publicFallback = await getInnertubePlaylistTracks(cleanId, limit).catch(() => null);
  if (publicFallback && publicFallback.tracks.length > 0) {
    const playableTracks: Track[] = publicFallback.tracks.map((t) => ({
      ...t,
      playbackStatus: 'full-audio',
      isDownloadable: true,
      capabilities: {
        ...t.capabilities,
        isPreviewOnly: false,
        supportsOfflineDownload: true,
        qualityLabel: DEFAULT_QUALITY_LABEL,
      },
    }));
    const detail: YouTubeMusicPlaylistDetail = {
      playlistId: cleanId,
      title: publicFallback.title || 'YouTube Music Playlist',
      description: '',
      artwork: publicFallback.artwork || playableTracks[0]?.artwork || '',
      trackCount: playableTracks.length,
      tracks: playableTracks,
      accessClient: 'YTMUSIC',
      truncated: Boolean(publicFallback.truncated),
      hasMore: false,
      nextContinuation: null,
      incompleteReason: publicFallback.incompleteReason,
    };
    if (!state || state.profileGeneration === reqProfileGen) {
      apiCache.set(cacheKey, detail, 3 * 60 * 1000);
    }
    return { ok: true, detail, clientType: 'YTMUSIC' };
  }

  if (tvFailureStatus) {
    return {
      ok: false,
      status: tvFailureStatus,
      clientType: 'TV',
      error:
        tvFailureStatus === 403 || tvFailureStatus === 404
          ? `This playlist could not be accessed with the current TV session (HTTP ${tvFailureStatus}).`
          : `Unable to load playlist tracks via TV client (HTTP ${tvFailureStatus}): ${tvFailureMessage}`,
    };
  }

  return {
    ok: false,
    status: 404,
    clientType: verifiedUid && state?.credentials ? 'TV' : 'YTMUSIC',
    error: 'Playlist tracks are unavailable or this playlist is empty or private.',
  };
}

export interface ResolvedServerYtmStream {
  ok: boolean;
  url?: string;
  codec?: AudioCodec;
  container?: string;
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  mimeType?: string;
  contentLength?: number;
  clientUsed?: string;
  deciphered?: boolean;
  error?: string;
  timing?: {
    sessionLookupMs: number;
    sessionCacheStatus: InnertubeSessionCacheStatus;
    streamResolveMs: number;
    cacheHit: boolean;
  };
}

/**
 * Selects audio-only formats preferring a medium bitrate (~128 kbps in opus or m4a)
 * for fast startup, falling back to higher or lower formats only when unavailable.
 */
export function sortAudioFormatsPreferMediumBitrate(formats: any[]): any[] {
  const TARGET_KBPS = 128;
  const MIN_MEDIUM_KBPS = 96;
  const MAX_MEDIUM_KBPS = 168;

  const classify = (f: any) => {
    const mime = String(f?.mime_type || '').toLowerCase();
    const itag = Number(f?.itag || 0);
    const isOpus =
      mime.includes('opus') ||
      mime.includes('webm') ||
      itag === 249 ||
      itag === 250 ||
      itag === 251 ||
      itag === 774;
    const isM4a =
      mime.includes('audio/mp4') ||
      mime.includes('mp4a') ||
      mime.includes('m4a') ||
      itag === 139 ||
      itag === 140 ||
      itag === 141 ||
      itag === 256 ||
      itag === 258;
    const isPreferredCodec = isOpus || isM4a;
    const rawBps = Number(f?.bitrate || f?.average_bitrate || 0);
    const kbps = rawBps > 0 ? rawBps / 1000 : 0;

    let tier = 4;
    if (kbps >= MIN_MEDIUM_KBPS && kbps <= MAX_MEDIUM_KBPS) {
      tier = isPreferredCodec ? 0 : 1;
    } else if (kbps > MAX_MEDIUM_KBPS) {
      tier = isPreferredCodec ? 2 : 3;
    } else if (kbps > 0) {
      tier = 4;
    } else {
      tier = 5;
    }

    return {
      tier,
      distanceFrom128: Math.abs(kbps - TARGET_KBPS),
      kbps,
      isOpus,
      isM4a,
      isPreferredCodec,
    };
  };

  return formats
    .filter((f: any) => Boolean(f?.has_audio && !f?.has_video))
    .slice()
    .sort((a: any, b: any) => {
      const ca = classify(a);
      const cb = classify(b);
      if (ca.tier !== cb.tier) return ca.tier - cb.tier;

      // Medium tiers (0, 1): closest to 128 kbps first, break ties opus before m4a
      if (ca.tier <= 1) {
        if (Math.abs(ca.distanceFrom128 - cb.distanceFrom128) > 0.5) {
          return ca.distanceFrom128 - cb.distanceFrom128;
        }
        if (ca.isOpus !== cb.isOpus) return ca.isOpus ? -1 : 1;
        return cb.kbps - ca.kbps;
      }

      // Higher bitrate fallback (2, 3): lowest above medium first (closer to 128 kbps starts faster)
      if (ca.tier <= 3) {
        return ca.kbps - cb.kbps;
      }

      // Lower bitrate fallback (4): highest available below 96 kbps first
      if (ca.tier === 4) {
        if (ca.kbps !== cb.kbps) return cb.kbps - ca.kbps;
        return ca.isPreferredCodec === cb.isPreferredCodec ? 0 : ca.isPreferredCodec ? -1 : 1;
      }

      // Unknown bitrate fallback (5)
      if (ca.isOpus !== cb.isOpus) return ca.isOpus ? -1 : 1;
      return ca.isM4a === cb.isM4a ? 0 : ca.isM4a ? -1 : 1;
    });
}

function isInnertubeSessionFailure(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('unauthorized') ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('token') ||
    msg.includes('expired') ||
    msg.includes('player') ||
    msg.includes('decipher') ||
    msg.includes('session') ||
    msg.includes('innertube') ||
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('econnreset') ||
    msg.includes('bot') ||
    msg.includes('sign in')
  );
}

const ytStreamInflight = new Map<string, Promise<ResolvedServerYtmStream>>();

export function invalidateInnertubeStreamUrlCache(videoId: string, ownerKey?: string | null): void {
  const cleanId = String(videoId || '').trim().replace(/^ytm_/, '');
  if (!cleanId) return;
  const verifiedUid = isValidAccountUid(ownerKey) ? ownerKey.trim() : null;
  const cacheScope = verifiedUid || 'public';
  const cacheKey = `ytjs:stream_url:v3:${cacheScope}:${cleanId}`;
  apiCache.delete(cacheKey);
}

export async function resolveInnertubeAudioStream(
  videoId: string,
  ownerKey?: string | null
): Promise<ResolvedServerYtmStream> {
  const totalStart = performance.now();
  const cleanId = String(videoId || '')
    .trim()
    .replace(/^ytm_/, '');
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(cleanId)) {
    return { ok: false, error: 'Invalid YouTube video ID.' };
  }

  const verifiedUid = isValidAccountUid(ownerKey) ? ownerKey.trim() : null;
  const cacheScope = verifiedUid || 'public';
  const cacheKey = `ytjs:stream_url:v3:${cacheScope}:${cleanId}`;
  const cached = apiCache.get<ResolvedServerYtmStream>(cacheKey);
  if (cached && cached.ok && cached.url) {
    const resolveMs = Number((performance.now() - totalStart).toFixed(2));
    console.log('[PlaybackTiming] Session lookup:', {
      videoId: cleanId,
      ownerScope: cacheScope,
      cacheStatus: 'url-cache-hit',
      lookupMs: 0,
    });
    console.log('[PlaybackTiming] Stream URL resolve:', {
      videoId: cleanId,
      ownerScope: cacheScope,
      cacheHit: true,
      resolveMs,
      clientUsed: cached.clientUsed,
      codec: cached.codec,
      bitrateKbps: cached.bitrateKbps,
    });
    return {
      ...cached,
      timing: {
        sessionLookupMs: 0,
        sessionCacheStatus: 'url-cache-hit',
        streamResolveMs: resolveMs,
        cacheHit: true,
      },
    };
  }

  const inflightKey = cacheKey;
  const existing = ytStreamInflight.get(inflightKey);
  if (existing) {
    console.log('[PlaybackTiming] YT stream dedupe hit', { videoId: cleanId, ownerScope: cacheScope });
    return existing;
  }

  const runResolve = async (): Promise<ResolvedServerYtmStream> => {
  try {
    let lastClientError = '';
    let sessionLookupMs = 0;
    let sessionCacheStatus: InnertubeSessionCacheStatus = 'reused';

    const runResolveAttempt = async (forceRecreate: boolean): Promise<ResolvedServerYtmStream | null> => {
      let userSessionYt: Innertube | null = null;
      let userState: ServerYtmSessionState | null = null;
      let anonYt: Innertube | null = null;

      if (verifiedUid) {
        const meta = await getOrInitServerInnertubeSessionWithMeta(verifiedUid, {
          forceRecreate,
        });
        userSessionYt = meta.yt;
        userState = meta.state;
        sessionLookupMs = meta.lookupMs;
        sessionCacheStatus = meta.cacheStatus;
      } else {
        const meta = await getInnertubeClientWithMeta({ forceRecreate });
        anonYt = meta.yt;
        sessionLookupMs = meta.lookupMs;
        sessionCacheStatus = meta.cacheStatus;
      }

      console.log('[PlaybackTiming] Session lookup:', {
        videoId: cleanId,
        ownerScope: cacheScope,
        cacheStatus: sessionCacheStatus,
        lookupMs: sessionLookupMs,
        loggedIn: Boolean(userSessionYt?.session?.logged_in),
      });

      const hasTvSession = Boolean(verifiedUid && userSessionYt?.session?.logged_in);
      const clientsToTry: Array<'TV' | 'ANDROID' | 'IOS' | 'YTMUSIC'> = hasTvSession
        ? ['TV', 'ANDROID', 'IOS', 'YTMUSIC']
        : ['ANDROID', 'IOS', 'YTMUSIC', 'TV'];

      let sawFatalSessionOrPlayerError = false;
      const resolveStart = performance.now();

      for (const clientType of clientsToTry) {
        try {
          let clientYt: Innertube;
          if (!hasTvSession && userSessionYt) {
            // Reuses the signed-in user's dedicated in-memory Innertube instance
            clientYt = userSessionYt;
          } else if (clientType === 'TV' && hasTvSession && userSessionYt) {
            // Only send the TV OAuth bearer token when clientType === 'TV'
            clientYt = userSessionYt;
          } else {
            if (!anonYt) {
              const anonMeta = await getInnertubeClientWithMeta({ forceRecreate });
              anonYt = anonMeta.yt;
            }
            clientYt = anonYt;
          }

          const info: any = await clientYt.getBasicInfo(cleanId, { client: clientType as any });
          const playabilityStatus = String(info?.playability_status?.status || '');
          if (playabilityStatus && playabilityStatus !== 'OK') {
            const reason = String(info?.playability_status?.reason || playabilityStatus);
            lastClientError = `${clientType}: ${reason}`;
            if (
              clientType === 'TV' &&
              hasTvSession &&
              /login|auth|expired|token|401|403/i.test(reason)
            ) {
              sawFatalSessionOrPlayerError = true;
            }
            continue;
          }

          const adaptive = Array.isArray(info?.streaming_data?.adaptive_formats)
            ? info.streaming_data.adaptive_formats
            : [];
          const standard = Array.isArray(info?.streaming_data?.formats)
            ? info.streaming_data.formats
            : [];

          const audioFormats = sortAudioFormatsPreferMediumBitrate([...adaptive, ...standard]);

          for (const fmt of audioFormats) {
            let resolvedUrl = '';
            let wasDeciphered = false;

            if (typeof fmt?.decipher === 'function') {
              try {
                const player =
                  clientYt.session.player ||
                  userSessionYt?.session?.player ||
                  anonYt?.session?.player;
                resolvedUrl = String(await fmt.decipher(player));
                wasDeciphered = Boolean(fmt?.signature_cipher || fmt?.cipher);
              } catch (decipherErr: any) {
                lastClientError = `Decipher failed (${clientType}): ${String(
                  decipherErr?.message || decipherErr
                )}`;
                sawFatalSessionOrPlayerError = true;
                resolvedUrl = typeof fmt?.url === 'string' ? fmt.url : '';
              }
            } else if (typeof fmt?.url === 'string') {
              resolvedUrl = fmt.url;
            }

            if (!resolvedUrl || !resolvedUrl.startsWith('https://')) {
              continue;
            }

            const mime = String(fmt?.mime_type || 'audio/mp4');
            const isOpus =
              mime.toLowerCase().includes('opus') || mime.toLowerCase().includes('webm');
            const bitrateKbps = Math.round(
              (Number(fmt?.bitrate || fmt?.average_bitrate) || (isOpus ? 128000 : 128000)) / 1000
            );
            const sampleRateHz = Number(fmt?.audio_sample_rate) || (isOpus ? 48000 : 44100);
            const channels = Number(fmt?.audio_channels) || 2;
            const contentLength = Number(fmt?.content_length) || undefined;
            const streamResolveMs = Number((performance.now() - resolveStart).toFixed(2));

            console.log('[PlaybackTiming] Stream URL resolve:', {
              videoId: cleanId,
              ownerScope: cacheScope,
              cacheHit: false,
              resolveMs: streamResolveMs,
              sessionLookupMs,
              sessionCacheStatus,
              clientUsed: clientType,
              codec: isOpus ? 'OPUS' : 'AAC',
              bitrateKbps,
              deciphered: wasDeciphered,
            });

            const payload: ResolvedServerYtmStream = {
              ok: true,
              url: resolvedUrl,
              codec: isOpus ? 'OPUS' : 'AAC',
              container: isOpus ? 'WebM' : 'M4A/MP4',
              bitrateKbps,
              sampleRateHz,
              channels,
              mimeType: mime.split(';')[0] || 'audio/mp4',
              contentLength,
              clientUsed: clientType,
              deciphered: wasDeciphered,
            };
            apiCache.set(cacheKey, payload, 3 * 60 * 1000);
            return {
              ...payload,
              timing: {
                sessionLookupMs,
                sessionCacheStatus,
                streamResolveMs,
                cacheHit: false,
              },
            };
          }
        } catch (clientErr: any) {
          lastClientError = `${clientType}: ${String(clientErr?.message || clientErr)}`;
          if (isInnertubeSessionFailure(clientErr)) {
            sawFatalSessionOrPlayerError = true;
          }
        }
      }

      if (!forceRecreate && sawFatalSessionOrPlayerError) {
        if (verifiedUid) {
          resetServerInnertubeSessionInstance(verifiedUid, {
            markExpired: Boolean(userState?.expired),
          });
        } else {
          cachedAnonInnertube = null;
          innertubePromise = null;
        }
        return null;
      }

      return {
        ok: false,
        error:
          lastClientError ||
          'YouTube did not return a playable direct audio stream for this track.',
        timing: {
          sessionLookupMs,
          sessionCacheStatus,
          streamResolveMs: Number((performance.now() - resolveStart).toFixed(2)),
          cacheHit: false,
        },
      };
    };

    const firstAttempt = await runResolveAttempt(false);
    if (firstAttempt) {
      return firstAttempt;
    }
    const recreatedAttempt = await runResolveAttempt(true);
    if (recreatedAttempt) {
      return recreatedAttempt;
    }

    return {
      ok: false,
      error:
        lastClientError ||
        'YouTube did not return a playable direct audio stream for this track.',
    };
  } catch (err: any) {
    if (verifiedUid) {
      resetServerInnertubeSessionInstance(verifiedUid);
    } else {
      cachedAnonInnertube = null;
      innertubePromise = null;
    }
    return {
      ok: false,
      error: String(err?.message || 'Unable to extract YouTube audio stream on server.'),
    };
  }
  }; // end runResolve

  ytStreamInflight.set(inflightKey, runResolve());
  try {
    return await ytStreamInflight.get(inflightKey)!;
  } finally {
    ytStreamInflight.delete(inflightKey);
  }
}



