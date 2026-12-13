import { apiCache } from './cache.ts';
import { safeFetch, validateSafeExternalUrl, registerStreamTicket } from './netSecurity.ts';
import { evaluateTrackMatch, evaluateStrictFallbackMatch, MatchTarget } from './trackMatcher.ts';
import { searchSaavn } from './providers.ts';
import { searchAudius } from './providers.ts';
import { resolveInnertubeAudioStream } from './innertube.ts';
import type { Track, AudioStreamInfo, AudioQualityPreference, ResolvedPlaybackPayload, SourceResolutionAttempt } from '../src/types/music.ts';

export interface ProviderHealthRecord {
  sourceId: string;
  sourceName: string;
  successCount: number;
  failureCount: number;
  lastHttpCode?: number;
  lastLatencyMs?: number;
  latencyEmaMs: number;
  cooldownUntil: number; // timestamp
  lastError?: string;
}

const providerHealthMap = new Map<string, ProviderHealthRecord>();

function getProviderHealth(sourceId: string, sourceName: string): ProviderHealthRecord {
  let rec = providerHealthMap.get(sourceId);
  if (!rec) {
    rec = {
      sourceId,
      sourceName,
      successCount: 0,
      failureCount: 0,
      latencyEmaMs: 250,
      cooldownUntil: 0,
    };
    providerHealthMap.set(sourceId, rec);
  }
  return rec;
}

export function recordProviderSuccess(sourceId: string, latencyMs: number): void {
  const rec = getProviderHealth(sourceId, sourceId);
  rec.successCount++;
  rec.lastLatencyMs = latencyMs;
  rec.latencyEmaMs = Math.round(rec.latencyEmaMs * 0.7 + latencyMs * 0.3);
  rec.cooldownUntil = 0;
}

export function recordProviderFailure(sourceId: string, httpCode?: number, errMessage?: string): void {
  const rec = getProviderHealth(sourceId, sourceId);
  rec.failureCount++;
  if (httpCode) rec.lastHttpCode = httpCode;
  if (errMessage) rec.lastError = errMessage;
  if (httpCode === 429 || (httpCode && httpCode >= 500) || !httpCode) {
    rec.cooldownUntil = Date.now() + 45 * 1000; // 45s cooldown on rate limit or server error
  }
}

export function getProviderHealthSnapshot(): ProviderHealthRecord[] {
  return Array.from(providerHealthMap.values());
}

/**
 * Validates that an audio stream URL is reachable, returns HTTP 200/206,
 * and has an audio content-type before returning playback success.
 * Prevents dead links, 403/404/410/500 errors, and HTML error pages.
 */
export async function validateAudioStreamUrl(
  url: string,
  timeoutMs = 4500
): Promise<{ ok: boolean; status?: number; contentType?: string; error?: string }> {
  if (!url || typeof url !== 'string') {
    return { ok: false, error: 'Empty stream URL' };
  }
  if (url.startsWith('/')) {
    // Internal proxy URLs (/api/*) are trusted
    return { ok: true, status: 200, contentType: 'audio/mp4' };
  }

  const validated = await validateSafeExternalUrl(url);
  if (!validated.ok) {
    return { ok: false, error: validated.reason || 'Unsafe external URL' };
  }

  const cacheKey = `stream_val_v1:${url}`;
  const cached = apiCache.get<{ ok: boolean; status?: number; contentType?: string }>(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'audio/*,*/*;q=0.8',
      },
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(timer);

    // If HEAD is disallowed (403/405/501), retry with GET Range: bytes=0-1
    if ((res.status === 403 || res.status === 405 || res.status === 501 || !res.ok) && res.status !== 404 && res.status !== 410) {
      const getCtrl = new AbortController();
      const getTimer = setTimeout(() => getCtrl.abort(), timeoutMs);
      res = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Range: 'bytes=0-2047',
          Accept: 'audio/*,*/*;q=0.8',
        },
        signal: getCtrl.signal,
        redirect: 'follow',
      });
      clearTimeout(getTimer);
    }

    if (!res.ok && res.status !== 206) {
      const failRes = { ok: false, status: res.status, error: `Upstream HTTP ${res.status}` };
      apiCache.set(cacheKey, failRes, 45 * 1000); // cache negative result briefly
      return failRes;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/json') ||
      contentType.includes('text/plain')
    ) {
      const failRes = { ok: false, status: res.status, contentType, error: `Invalid audio content-type "${contentType}"` };
      apiCache.set(cacheKey, failRes, 60 * 1000);
      return failRes;
    }

    const result = { ok: true, status: res.status, contentType };
    apiCache.set(cacheKey, result, 90 * 1000); // cache positive validation for 90s
    return result;
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Stream validation network error' };
  }
}

// SoundCloud OAuth 2.1 Client Credentials Token Cache
let scTokenCache: { accessToken: string; expiresAt: number } | null = null;

async function getSoundCloudToken(): Promise<string | null> {
  const clientId = process.env.SOUNDCLOUD_CLIENT_ID?.trim();
  const clientSecret = process.env.SOUNDCLOUD_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (scTokenCache && scTokenCache.expiresAt > Date.now() + 60_000) {
    return scTokenCache.accessToken;
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://secure.soundcloud.com/oauth/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json?.access_token) return null;

    const expiresIn = Number(json.expires_in) || 86400;
    scTokenCache = {
      accessToken: json.access_token,
      expiresAt: Date.now() + expiresIn * 1000,
    };
    return scTokenCache.accessToken;
  } catch {
    return null;
  }
}

export async function searchSoundCloudTracks(query: string, limit = 8): Promise<Track[]> {
  const token = await getSoundCloudToken();
  if (!token) return [];

  const cacheKey = `sc:search:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://api.soundcloud.com/tracks?q=${encodeURIComponent(query)}&access=playable&limit=${limit}`,
      {
        headers: {
          Authorization: `OAuth ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return [];

    const json = (await res.json()) as any[];
    if (!Array.isArray(json)) return [];

    const tracks: Track[] = [];
    for (const item of json) {
      if (!item?.id || !item?.title) continue;
      if (item.access !== 'playable' || item.snipped || item.duration < 35000) continue; // reject preview-only
      const streamUrl = item.uri ? `${item.uri}/streams` : item.stream_url;
      if (!streamUrl) continue;

      const artwork =
        item.artwork_url ||
        item.user?.avatar_url ||
        '';

      tracks.push({
        id: `sc_${item.id}`,
        provider: 'soundcloud',
        title: String(item.title),
        artist: String(item.user?.username || item.publisher_metadata?.artist || 'SoundCloud Artist'),
        album: String(item.genre || 'SoundCloud Release'),
        artwork: artwork.replace('-large.', '-t500x500.'),
        duration: Math.round((Number(item.duration) || 0) / 1000),
        playbackRef: streamUrl,
        downloadUrl: item.downloadable ? streamUrl : undefined,
        externalUrl: item.permalink_url,
        genre: item.genre ? String(item.genre) : undefined,
        language: 'English',
        releaseYear: item.created_at ? String(item.created_at).slice(0, 4) : undefined,
        isExplicit: Boolean(item.publisher_metadata?.explicit),
        playbackStatus: 'full-audio',
        originalTrackId: String(item.id),
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: Boolean(item.downloadable),
          isPreviewOnly: false,
          qualityLabel: 'SoundCloud · Full Audio',
        },
      });
    }

    apiCache.set(cacheKey, tracks, 5 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  }
}

export async function resolveSoundCloudStreamUrl(streamEndpointUrl: string): Promise<string | null> {
  const token = await getSoundCloudToken();
  if (!token) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(streamEndpointUrl, {
      headers: {
        Authorization: `OAuth ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { http_mp3_128_url?: string; hls_mp3_128_url?: string; http_ogg_url?: string };
    return json?.http_mp3_128_url || json?.hls_mp3_128_url || json?.http_ogg_url || null;
  } catch {
    return null;
  }
}
