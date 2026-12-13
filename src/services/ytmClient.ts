import { Capacitor } from '@capacitor/core';
import type {
  Track,
  YouTubeMusicAccountStatus,
  YouTubeMusicLibrarySync,
  YouTubeMusicPlaylistDetail,
  YouTubeMusicProfile,
} from '../types/music';
import { getVerifiedFirebaseIdToken } from './appAuthService';

/**
 * Backend-Only YouTube Music (InnerTube) Frontend Client
 * ----------------------------------------------------------------------------
 * All InnerTube authentication (TV device-code flow) and YouTube Music API
 * requests run on the Express server (/api/ytm/*).
 *
 * - Account-specific endpoints authenticate exclusively with a verified
 *   Firebase ID token (`Authorization: Bearer <idToken>`).
 * - Supports AbortSignal cancellation so pending requests from a previous
 *   Google account are aborted immediately on sign-out or account switch.
 * - Never sends `x-wc-account`, query-param account IDs, or hardcoded
 *   `'default'` account keys.
 * - Never sends or stores raw Google OAuth tokens or InnerTube credentials in
 *   the frontend.
 * - Public catalog endpoints (`/api/ytm/search`, `/api/ytm/upnext`) remain
 *   independent of personal user sessions.
 */

export interface StoredYtmCredentials {
  /** Non-sensitive connection metadata cached locally; tokens remain on the server only. */
  connected?: boolean;
  profiles?: YouTubeMusicProfile[];
  selectedPageId?: string;
  savedAt: number;
}

export interface YtmRequestOptions {
  signal?: AbortSignal;
}

type SessionExpiredListener = (reason: string) => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

export function onYtmSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export async function handleYtmSessionExpiry(
  reason = 'Your YouTube Music session has expired. Please sign in again.'
): Promise<void> {
  for (const listener of sessionExpiredListeners) {
    try {
      listener(reason);
    } catch {
      // ignore listener errors
    }
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  return false;
}

export function isYtmSessionExpiredError(err: unknown): boolean {
  if (isAbortError(err)) return false;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('401') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid_grant') ||
    msg.includes('token expired') ||
    msg.includes('login required') ||
    msg.includes('not signed in') ||
    msg.includes('session expired')
  );
}

/**
 * Resolves the API endpoint URL.
 * In web / AI Studio preview, uses relative `/api/ytm/...` requests against the Express backend.
 * In native Capacitor builds, optionally prefixes `VITE_API_BASE_URL` if configured.
 */
function buildYtmApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
      : '';

  if (envBase && Capacitor.isNativePlatform()) {
    return `${envBase}${normalizedPath}`;
  }
  return normalizedPath;
}

type YtmAuthMode = 'required' | 'optional' | 'none';

function createAbortError(): Error {
  const err = new Error('Request cancelled due to account switch.');
  err.name = 'AbortError';
  return err;
}

async function ytmBackendFetch(
  path: string,
  init: RequestInit = {},
  authMode: YtmAuthMode = 'required'
): Promise<Response> {
  if (init.signal?.aborted) {
    throw createAbortError();
  }

  const url = buildYtmApiUrl(path);
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };

  if (authMode !== 'none') {
    const idToken = await getVerifiedFirebaseIdToken();
    if (init.signal?.aborted) {
      throw createAbortError();
    }
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    } else if (authMode === 'required') {
      throw new Error('Sign in with your WaveChord Google account first.');
    }
  }

  if (init.body && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  return fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
}

function defaultDisconnectedStatus(error?: string): YouTubeMusicAccountStatus {
  return {
    connected: false,
    expired: false,
    authMode: 'innertube-device',
    googleOAuthConfigured: false,
    authPending: false,
    deviceCode: null,
    activeProfile: null,
    availableProfiles: [],
    supportedQualityLabel: 'OPUS / AAC High · Express InnerTube Backend',
    error,
    apiNotice:
      'Connect your YouTube Music account via TV device-code sign-in. Credentials are encrypted per account on the Express backend.',
  };
}

// ============================================================================
// Status, TV Device-Code Sign-In, Profile Selection & Disconnect
// ============================================================================

export async function getYtmStatus(
  options: YtmRequestOptions = {}
): Promise<YouTubeMusicAccountStatus> {
  try {
    const res = await ytmBackendFetch(
      '/api/ytm/status',
      {
        method: 'GET',
        cache: 'no-store',
        signal: options.signal,
      },
      'required'
    );
    if (!res.ok) {
      return defaultDisconnectedStatus(
        res.status === 401
          ? 'Sign in to check your YouTube Music connection.'
          : `Unable to check YouTube Music status (HTTP ${res.status}).`
      );
    }
    const data = (await res.json()) as YouTubeMusicAccountStatus;
    return {
      connected: Boolean(data.connected),
      expired: Boolean(data.expired),
      authMode: data.authMode || 'innertube-device',
      googleOAuthConfigured: Boolean(data.googleOAuthConfigured),
      authPending: Boolean(data.authPending),
      deviceCode: data.deviceCode || null,
      activeProfile: data.activeProfile || null,
      availableProfiles: Array.isArray(data.availableProfiles)
        ? data.availableProfiles
        : data.activeProfile
        ? [data.activeProfile]
        : [],
      lastSyncedAt: data.lastSyncedAt,
      supportedQualityLabel:
        data.supportedQualityLabel || 'OPUS / AAC High · Express InnerTube Backend',
      premiumVerified: data.premiumVerified,
      premiumNotice: data.premiumNotice,
      error: data.error,
      apiNotice: data.apiNotice,
    };
  } catch (err: any) {
    if (isAbortError(err)) {
      throw err;
    }
    return defaultDisconnectedStatus(
      err?.message || 'Unable to reach WaveChord backend for YouTube Music status.'
    );
  }
}

export async function startYtmDeviceLogin(
  options: YtmRequestOptions = {}
): Promise<{
  ok: boolean;
  connected?: boolean;
  authPending?: boolean;
  verification_url?: string;
  user_code?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  status: YouTubeMusicAccountStatus;
}> {
  try {
    const res = await ytmBackendFetch(
      '/api/ytm/login/start',
      {
        method: 'POST',
        body: JSON.stringify({}),
        signal: options.signal,
      },
      'required'
    );
    const data = await res.json().catch(() => null);
    if (!data) {
      const fallbackStatus = await getYtmStatus(options);
      return {
        ok: false,
        connected: false,
        authPending: false,
        verification_url: 'https://www.google.com/device',
        expires_in: 1800,
        interval: 5,
        error: `Backend returned invalid response (HTTP ${res.status}).`,
        status: fallbackStatus,
      };
    }
    return {
      ok: Boolean(data.ok),
      connected: Boolean(data.connected),
      authPending: Boolean(data.authPending),
      verification_url: data.verification_url || 'https://www.google.com/device',
      user_code: data.user_code || undefined,
      expires_in: Number(data.expires_in) || 1800,
      interval: Number(data.interval) || 5,
      error: data.error,
      status: data.status || (await getYtmStatus(options)),
    };
  } catch (err: any) {
    if (isAbortError(err)) {
      throw err;
    }
    const message = err?.message || 'Unable to contact backend to start YouTube Music sign-in.';
    return {
      ok: false,
      connected: false,
      authPending: false,
      verification_url: 'https://www.google.com/device',
      expires_in: 1800,
      interval: 5,
      error: message,
      status: defaultDisconnectedStatus(message),
    };
  }
}

export async function disconnectYtm(
  options: YtmRequestOptions = {}
): Promise<YouTubeMusicAccountStatus> {
  try {
    const res = await ytmBackendFetch(
      '/api/ytm/logout',
      {
        method: 'POST',
        body: JSON.stringify({}),
        signal: options.signal,
      },
      'required'
    );
    if (res.ok) {
      const data = (await res.json()) as YouTubeMusicAccountStatus;
      return data;
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
  }
  return defaultDisconnectedStatus();
}

export async function selectYtmProfile(
  profileId: string,
  options: YtmRequestOptions = {}
): Promise<YouTubeMusicAccountStatus> {
  try {
    const res = await ytmBackendFetch(
      '/api/ytm/profile/select',
      {
        method: 'POST',
        body: JSON.stringify({ profileId }),
        signal: options.signal,
      },
      'required'
    );
    if (res.ok) {
      return (await res.json()) as YouTubeMusicAccountStatus;
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
  }
  return getYtmStatus(options);
}

// ============================================================================
// Search, Home Feed, Up-Next, Audio Stream Resolution & Library Sync
// ============================================================================

export async function searchYtmSongsOnDevice(
  query: string,
  limit = 12,
  options: YtmRequestOptions = {}
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const params = new URLSearchParams({
      q: trimmed,
      limit: String(limit),
    });
    const res = await ytmBackendFetch(
      `/api/ytm/search?${params.toString()}`,
      { method: 'GET', signal: options.signal },
      'none'
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tracks) ? (data.tracks as Track[]) : [];
  } catch {
    return [];
  }
}

export async function getYtmHomeFeedOnDevice(
  options: YtmRequestOptions = {}
): Promise<{
  sections: Array<{ id: string; title: string; subtitle?: string; tracks: Track[] }>;
  songs: Track[];
}> {
  try {
    const res = await ytmBackendFetch(
      '/api/ytm/home',
      { method: 'GET', signal: options.signal },
      'optional'
    );
    if (!res.ok) {
      return { sections: [], songs: [] };
    }
    const data = await res.json();
    return {
      sections: Array.isArray(data?.sections) ? data.sections : [],
      songs: Array.isArray(data?.songs) ? data.songs : [],
    };
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    return { sections: [], songs: [] };
  }
}

export async function getYtmUpNextOnDevice(
  videoId: string,
  limit = 12,
  options: YtmRequestOptions = {}
): Promise<Track[]> {
  const cleanId = videoId.replace(/^ytm:/i, '').trim();
  if (!cleanId) return [];
  try {
    const res = await ytmBackendFetch(
      `/api/ytm/upnext/${encodeURIComponent(cleanId)}?limit=${encodeURIComponent(String(limit))}`,
      { method: 'GET', signal: options.signal },
      'none'
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tracks) ? (data.tracks as Track[]) : [];
  } catch {
    return [];
  }
}

export interface ResolvedYtmStreamResult {
  ok: boolean;
  url?: string;
  codec?: 'OPUS' | 'AAC';
  container?: 'WEBM' | 'MP4';
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  mimeType?: string;
  clientUsed?: string;
  deciphered?: boolean;
  timing?: {
    sessionLookupMs: number;
    sessionCacheStatus: string;
    streamResolveMs: number;
    cacheHit: boolean;
    clientResolveMs?: number;
  };
  error?: string;
}

export async function resolveYtmAudioStreamUrl(
  videoId: string,
  options: YtmRequestOptions = {}
): Promise<ResolvedYtmStreamResult> {
  const cleanVideoId = videoId.replace(/^ytm:/i, '').trim();
  if (!cleanVideoId) {
    return { ok: false, error: 'Missing YouTube video ID.' };
  }
  const clientStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await ytmBackendFetch(
      `/api/ytm/resolve/${encodeURIComponent(cleanVideoId)}`,
      { method: 'GET', signal: options.signal },
      'optional'
    );
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data?.url) {
      return {
        ok: false,
        error: data?.error || `Unable to resolve YouTube Music audio stream (HTTP ${res.status}).`,
      };
    }
    const clientResolveMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - clientStartMs).toFixed(2)
    );
    const serverTiming = data.timing && typeof data.timing === 'object' ? data.timing : null;
    if (serverTiming) {
      console.log('[PlaybackTiming] Session lookup:', {
        videoId: cleanVideoId,
        cacheStatus: serverTiming.sessionCacheStatus,
        sessionLookupMs: serverTiming.sessionLookupMs,
      });
    }
    const result: ResolvedYtmStreamResult = {
      ok: true,
      url: buildYtmApiUrl(String(data.url)),
      codec: data.codec === 'AAC' ? 'AAC' : 'OPUS',
      container: data.container === 'MP4' ? 'MP4' : 'WEBM',
      bitrateKbps: Number(data.bitrateKbps) || 128,
      sampleRateHz: Number(data.sampleRateHz) || 48000,
      channels: Number(data.channels) || 2,
      mimeType: data.mimeType || 'audio/webm',
      clientUsed: data.clientUsed,
      deciphered: Boolean(data.deciphered),
      timing: serverTiming
        ? {
            sessionLookupMs: Number(serverTiming.sessionLookupMs) || 0,
            sessionCacheStatus: String(serverTiming.sessionCacheStatus || 'unknown'),
            streamResolveMs: Number(serverTiming.streamResolveMs) || 0,
            cacheHit: Boolean(serverTiming.cacheHit),
            clientResolveMs,
          }
        : {
            sessionLookupMs: 0,
            sessionCacheStatus: 'unknown',
            streamResolveMs: clientResolveMs,
            cacheHit: false,
            clientResolveMs,
          },
    };
    return result;
  } catch (err: any) {
    if (isAbortError(err)) {
      throw err;
    }
    return {
      ok: false,
      error: err?.message || 'Unable to resolve YouTube Music audio stream.',
    };
  }
}

export const YTM_STREAM_CACHE_TTL_MS = 20 * 60 * 1000;

export interface CachedYtmStreamEntry {
  videoId: string;
  result: ResolvedYtmStreamResult;
  cachedAt: number;
  expiresAt: number;
  origin: 'playback' | 'prefetch';
}

interface InFlightYtmPrefetchEntry {
  videoId: string;
  promise: Promise<ResolvedYtmStreamResult>;
  controller: AbortController;
  claimed: boolean;
}

const ytmStreamUrlCache = new Map<string, CachedYtmStreamEntry>();
const ytmInFlightPrefetches = new Map<string, InFlightYtmPrefetchEntry>();

function normalizeYtmCacheVideoId(videoId: string): string {
  return videoId.replace(/^ytm:/i, '').trim();
}

export function getCachedYtmStreamUrl(videoId: string): CachedYtmStreamEntry | null {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId) return null;
  const entry = ytmStreamUrlCache.get(cleanVideoId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    ytmStreamUrlCache.delete(cleanVideoId);
    return null;
  }
  return entry;
}

export function setCachedYtmStreamUrl(
  videoId: string,
  result: ResolvedYtmStreamResult,
  origin: 'playback' | 'prefetch'
): void {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId || !result.ok || !result.url) return;
  const now = Date.now();
  ytmStreamUrlCache.set(cleanVideoId, {
    videoId: cleanVideoId,
    result,
    cachedAt: now,
    expiresAt: now + YTM_STREAM_CACHE_TTL_MS,
    origin,
  });
}

export function markCachedYtmStreamUsed(videoId: string): void {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId) return;
  const entry = ytmStreamUrlCache.get(cleanVideoId);
  if (entry && entry.origin === 'prefetch') {
    entry.origin = 'playback';
  }
}

export function invalidateCachedYtmStreamUrl(videoId: string): void {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId) return;
  ytmStreamUrlCache.delete(cleanVideoId);
}

export function cancelYtmPrefetches(keepVideoIds?: Set<string>): number {
  let cancelledCount = 0;
  for (const [vid, entry] of ytmInFlightPrefetches.entries()) {
    if (keepVideoIds && keepVideoIds.has(vid)) continue;
    ytmInFlightPrefetches.delete(vid);
    try {
      entry.controller.abort();
    } catch {
      // Ignore abort errors
    }
    cancelledCount += 1;
  }
  return cancelledCount;
}

export function clearYtmStreamUrlCache(): void {
  cancelYtmPrefetches();
  ytmStreamUrlCache.clear();
}

export function claimInFlightYtmPrefetch(
  videoId: string
): { promise: Promise<ResolvedYtmStreamResult>; controller: AbortController } | null {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId) return null;
  const entry = ytmInFlightPrefetches.get(cleanVideoId);
  if (!entry || entry.controller.signal.aborted) {
    ytmInFlightPrefetches.delete(cleanVideoId);
    return null;
  }
  entry.claimed = true;
  ytmInFlightPrefetches.delete(cleanVideoId);
  return { promise: entry.promise, controller: entry.controller };
}

export function prefetchYtmAudioStreamUrl(
  videoId: string,
  meta?: { trackId?: string; title?: string }
): Promise<ResolvedYtmStreamResult> | null {
  const cleanVideoId = normalizeYtmCacheVideoId(videoId);
  if (!cleanVideoId) return null;
  if (getCachedYtmStreamUrl(cleanVideoId)) return null;
  if (ytmInFlightPrefetches.has(cleanVideoId)) return null;

  const controller = new AbortController();
  const entry: InFlightYtmPrefetchEntry = {
    videoId: cleanVideoId,
    promise: Promise.resolve({ ok: false }),
    controller,
    claimed: false,
  };

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const promise = resolveYtmAudioStreamUrl(cleanVideoId, { signal: controller.signal })
    .then((result) => {
      if (!controller.signal.aborted && result.ok && result.url) {
        if (!entry.claimed) {
          setCachedYtmStreamUrl(cleanVideoId, result, 'prefetch');
          const elapsedMs = Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
          );
          console.log('[PlaybackPrefetch] Prefetched stream URL cached:', {
            videoId: cleanVideoId,
            trackId: meta?.trackId,
            title: meta?.title,
            resolveMs: elapsedMs,
          });
        }
      }
      return result;
    })
    .catch((err) => {
      if (isAbortError(err)) {
        return { ok: false, error: 'Prefetch aborted.' };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Prefetch failed.',
      };
    })
    .finally(() => {
      if (ytmInFlightPrefetches.get(cleanVideoId) === entry) {
        ytmInFlightPrefetches.delete(cleanVideoId);
      }
    });

  entry.promise = promise;
  ytmInFlightPrefetches.set(cleanVideoId, entry);
  return promise;
}

export async function syncYtmLibraryOnDevice(
  options: YtmRequestOptions = {}
): Promise<YouTubeMusicLibrarySync> {
  const res = await ytmBackendFetch(
    '/api/ytm/sync',
    {
      method: 'POST',
      body: JSON.stringify({}),
      signal: options.signal,
    },
    'required'
  );
  const data = await res.json().catch(() => null);
  if (options.signal?.aborted) {
    throw createAbortError();
  }
  if (res.status === 401 || data?.expired) {
    await handleYtmSessionExpiry('Your YouTube Music session has expired. Please sign in again.');
    throw new Error(data?.error || 'YouTube Music session expired. Please sign in again.');
  }
  if (!res.ok || !data) {
    throw new Error(data?.error || 'Unable to synchronize YouTube Music library right now.');
  }
  return data as YouTubeMusicLibrarySync;
}

export interface YtmLibraryPageResponse {
  section: 'liked' | 'history';
  tracks: Track[];
  hasMore: boolean;
  nextContinuation: string | null;
  incompleteReason?: string;
}

export async function getYtmLibraryPage(
  section: 'liked' | 'history',
  continuation: string,
  options: { limit?: number; signal?: AbortSignal } = {}
): Promise<YtmLibraryPageResponse> {
  const cleanCont = continuation.trim();
  if (!cleanCont) {
    throw new Error('Missing continuation token.');
  }
  const params = new URLSearchParams({
    section,
    continuation: cleanCont,
  });
  if (options.limit) params.set('limit', String(options.limit));
  const res = await ytmBackendFetch(
    `/api/ytm/library/page?${params.toString()}`,
    {
      method: 'GET',
      cache: 'no-store',
      signal: options.signal,
    },
    'required'
  );
  const data = await res.json().catch(() => null);
  if (options.signal?.aborted) {
    throw createAbortError();
  }
  if (res.status === 401 || data?.expired) {
    await handleYtmSessionExpiry('Your YouTube Music session has expired. Please sign in again.');
    throw new Error(data?.error || 'YouTube Music session expired. Please sign in again.');
  }
  if (!res.ok || !data || !Array.isArray(data.tracks)) {
    throw new Error(
      data?.error || `Unable to load additional YouTube Music items (HTTP ${res.status}).`
    );
  }
  return {
    section,
    tracks: data.tracks as Track[],
    hasMore: Boolean(data.hasMore && data.nextContinuation),
    nextContinuation: typeof data.nextContinuation === 'string' ? data.nextContinuation : null,
    incompleteReason: typeof data.incompleteReason === 'string' ? data.incompleteReason : undefined,
  };
}

export async function getYtmPlaylistDetails(
  playlistId: string,
  options: { limit?: number; continuation?: string | null; forceRefresh?: boolean; signal?: AbortSignal } = {}
): Promise<YouTubeMusicPlaylistDetail> {
  const cleanId = playlistId.trim().replace(/^VL/, '');
  if (!cleanId) {
    throw new Error('Missing YouTube Music playlist ID.');
  }
  const params = new URLSearchParams();
  if (options.limit) params.set('limit', String(options.limit));
  if (options.continuation) params.set('continuation', options.continuation);
  if (options.forceRefresh) params.set('refresh', '1');
  const qs = params.toString();
  const res = await ytmBackendFetch(
    `/api/ytm/playlist/${encodeURIComponent(cleanId)}${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      cache: 'no-store',
      signal: options.signal,
    },
    'required'
  );
  const data = await res.json().catch(() => null);
  if (options.signal?.aborted) {
    throw createAbortError();
  }
  if (res.status === 401 || data?.expired) {
    await handleYtmSessionExpiry('Your YouTube Music session has expired. Please sign in again.');
    throw new Error(data?.error || 'YouTube Music session expired. Please sign in again.');
  }
  if (!res.ok || !data || !Array.isArray(data.tracks)) {
    throw new Error(
      data?.error || `Unable to load YouTube Music playlist tracks (HTTP ${res.status}).`
    );
  }
  return data as YouTubeMusicPlaylistDetail;
}
