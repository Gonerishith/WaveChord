import crypto from 'crypto';
import type { Request } from 'express';
import type {
  AlbumSummary,
  Playlist,
  SpotifyAccountProfile,
  SpotifyConnectionStatus,
  SpotifyLibrarySync,
  Track,
} from '../src/types/music.ts';
import { apiCache } from './cache.ts';
import { getVerifiedUidFromRequest } from './firebaseAuth.ts';

const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');

interface PkceAuthPending {
  codeVerifier: string;
  redirectUri: string;
  origin: string;
  ownerKey: string;
  platform: 'web' | 'android';
  expiresAt: number;
}

export interface SpotifySessionRecord {
  sessionId: string;
  ownerKey: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  profile: SpotifyAccountProfile;
}

const pendingAuthStates = new Map<string, PkceAuthPending>();
const spotifySessions = new Map<string, SpotifySessionRecord>();

function pruneMaps(): void {
  const now = Date.now();
  for (const [k, v] of pendingAuthStates.entries()) {
    if (v.expiresAt <= now) pendingAuthStates.delete(k);
  }
  while (spotifySessions.size > 500) {
    const oldest = spotifySessions.keys().next().value;
    if (!oldest) break;
    spotifySessions.delete(oldest);
  }
}

export function getOwnerKeyFromRequest(req?: Request): string | null {
  return getVerifiedUidFromRequest(req);
}

export function isSpotifyConfigured(): boolean {
  const cid = process.env.SPOTIFY_CLIENT_ID?.trim();
  return Boolean(cid && cid.length >= 12 && !cid.startsWith('YOUR_'));
}

export function getSpotifyRedirectUri(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    return `${configuredAppUrl.replace(/\/+$/, '')}/auth/spotify/callback`;
  }
  const protoHeader = req.get('x-forwarded-proto');
  const proto = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  return `${proto}://${host}/auth/spotify/callback`;
}

export function getRequestOrigin(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      return new URL(configuredAppUrl).origin;
    } catch {
      // Fallback below
    }
  }
  const protoHeader = req.get('x-forwarded-proto');
  const proto = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function parseCookieValue(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractSpotifySessionId(req: Request): string | null {
  const headerToken = req.get('x-spotify-session')?.trim();
  if (headerToken && headerToken.length <= 128) {
    return headerToken;
  }
  const cookieToken = parseCookieValue(req, 'wc_spotify_session');
  if (cookieToken && cookieToken.length <= 128) {
    return cookieToken;
  }
  return null;
}

export function createSpotifyAuthUrl(req: Request): {
  ok: boolean;
  url?: string;
  state?: string;
  redirectUri?: string;
  error?: string;
} {
  const platform = req.query.platform === 'android' ? 'android' : 'web';
  const redirectUri =
    platform === 'android' ? 'wavechord://oauth/spotify' : getSpotifyRedirectUri(req);

  if (!isSpotifyConfigured()) {
    return {
      ok: false,
      redirectUri,
      error:
        'Spotify developer credentials (SPOTIFY_CLIENT_ID) are not configured on this server. Normal WaveChord playback continues without Spotify.',
    };
  }

  pruneMaps();
  const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
  const state = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');

  const origin = getRequestOrigin(req);
  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return {
      ok: false,
      redirectUri,
      error: 'Authentication required before connecting Spotify.',
    };
  }

  pendingAuthStates.set(state, {
    codeVerifier,
    redirectUri,
    origin,
    ownerKey,
    platform,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    state,
    scope: SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    show_dialog: 'true',
  });

  return {
    ok: true,
    url: `https://accounts.spotify.com/authorize?${params.toString()}`,
    state,
    redirectUri,
  };
}

async function fetchSpotifyProfile(accessToken: string): Promise<SpotifyAccountProfile> {
  const res = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Spotify profile lookup failed (HTTP ${res.status})`);
  }
  const me = (await res.json()) as any;
  const product = String(me?.product || 'free').toLowerCase();
  return {
    id: String(me?.id || ''),
    displayName: String(me?.display_name || me?.id || 'Spotify Listener'),
    email: typeof me?.email === 'string' ? me.email : undefined,
    product,
    isPremium: product === 'premium',
    country: typeof me?.country === 'string' ? me.country : undefined,
    avatarUrl: Array.isArray(me?.images) && me.images[0]?.url ? String(me.images[0].url) : undefined,
  };
}

export async function exchangeSpotifyAuthorizationCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  ownerKey: string;
  origin?: string;
}): Promise<{
  ok: boolean;
  sessionId?: string;
  profile?: SpotifyAccountProfile;
  origin?: string;
  error?: string;
}> {
  if (!isSpotifyConfigured()) {
    return { ok: false, error: 'SPOTIFY_CLIENT_ID is not configured on the server.' };
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: clientId,
    code_verifier: params.codeVerifier,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (clientSecret) {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    headers.Authorization = `Basic ${basic}`;
  }

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers,
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    return {
      ok: false,
      origin: params.origin,
      error: `Spotify token exchange failed (HTTP ${tokenRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
    };
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };

  if (!tokenJson.access_token) {
    return { ok: false, origin: params.origin, error: 'Spotify did not return an access token.' };
  }

  const profile = await fetchSpotifyProfile(tokenJson.access_token);
  const sessionId = crypto.randomBytes(24).toString('base64url');
  const expiresInMs = Math.max(60, Number(tokenJson.expires_in) || 3600) * 1000;

  spotifySessions.set(sessionId, {
    sessionId,
    ownerKey: params.ownerKey,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + expiresInMs,
    profile,
  });

  return {
    ok: true,
    sessionId,
    profile,
    origin: params.origin,
  };
}

export async function handleSpotifyCallback(params: {
  code?: string;
  state?: string;
  error?: string;
}): Promise<{
  ok: boolean;
  sessionId?: string;
  profile?: SpotifyAccountProfile;
  origin?: string;
  error?: string;
}> {
  if (params.error) {
    return {
      ok: false,
      error:
        params.error === 'access_denied'
          ? 'Spotify authorization was cancelled.'
          : `Spotify authorization error: ${params.error}`,
    };
  }

  const state = params.state?.trim() || '';
  const code = params.code?.trim() || '';
  if (!state || !code) {
    return { ok: false, error: 'Missing Spotify OAuth code or state parameter.' };
  }

  const pending = pendingAuthStates.get(state);
  pendingAuthStates.delete(state);
  if (!pending || pending.expiresAt <= Date.now()) {
    return { ok: false, error: 'Spotify OAuth state expired or invalid. Please try connecting again.' };
  }

  return exchangeSpotifyAuthorizationCode({
    code,
    codeVerifier: pending.codeVerifier,
    redirectUri: pending.redirectUri,
    ownerKey: pending.ownerKey,
    origin: pending.origin,
  });
}

export async function exchangeAndroidSpotifyCallback(
  req: Request,
  body: { code?: string; state?: string; codeVerifier?: string; redirectUri?: string }
): Promise<{
  ok: boolean;
  sessionId?: string;
  profile?: SpotifyAccountProfile;
  error?: string;
}> {
  const code = body.code?.trim() || '';
  const state = body.state?.trim() || '';
  if (!code) {
    return { ok: false, error: 'Missing authorization code.' };
  }

  const verifiedUid = getOwnerKeyFromRequest(req);
  if (!verifiedUid) {
    return { ok: false, error: 'Authentication required.' };
  }

  if (state && pendingAuthStates.has(state)) {
    const pending = pendingAuthStates.get(state)!;
    pendingAuthStates.delete(state);
    if (pending.expiresAt <= Date.now()) {
      return { ok: false, error: 'Spotify OAuth state expired.' };
    }
    if (pending.ownerKey !== verifiedUid) {
      return { ok: false, error: 'Spotify OAuth state does not match authenticated user.' };
    }
    return exchangeSpotifyAuthorizationCode({
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.redirectUri,
      ownerKey: verifiedUid,
      origin: pending.origin,
    });
  }

  const codeVerifier = body.codeVerifier?.trim() || '';
  const redirectUri = body.redirectUri?.trim() || 'wavechord://oauth/spotify';
  if (!codeVerifier || redirectUri !== 'wavechord://oauth/spotify') {
    return { ok: false, error: 'Invalid Android Spotify PKCE exchange request.' };
  }

  return exchangeSpotifyAuthorizationCode({
    code,
    codeVerifier,
    redirectUri,
    ownerKey: verifiedUid,
  });
}

async function refreshSpotifyToken(session: SpotifySessionRecord): Promise<SpotifySessionRecord | null> {
  if (!session.refreshToken || !isSpotifyConfigured()) {
    return null;
  }
  const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: clientId,
  });
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  }

  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers,
      body: body.toString(),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!json.access_token) return null;
    session.accessToken = json.access_token;
    if (json.refresh_token) session.refreshToken = json.refresh_token;
    session.expiresAt = Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000;
    return session;
  } catch {
    return null;
  }
}

export async function getSpotifySessionState(
  req: Request
): Promise<{ session: SpotifySessionRecord | null; expired: boolean }> {
  const sid = extractSpotifySessionId(req);
  if (!sid) return { session: null, expired: false };
  const session = spotifySessions.get(sid);
  if (!session) return { session: null, expired: false };

  const reqOwner = getOwnerKeyFromRequest(req);
  if (!reqOwner || session.ownerKey !== reqOwner) {
    return { session: null, expired: false };
  }

  if (session.expiresAt <= Date.now() + 60_000) {
    const refreshed = await refreshSpotifyToken(session);
    if (!refreshed) {
      spotifySessions.delete(sid);
      return { session: null, expired: true };
    }
    return { session: refreshed, expired: false };
  }
  return { session, expired: false };
}

export async function getSpotifySessionFromRequest(req: Request): Promise<SpotifySessionRecord | null> {
  const state = await getSpotifySessionState(req);
  return state.session;
}

export async function getSpotifyConnectionStatus(req: Request): Promise<SpotifyConnectionStatus> {
  const configured = isSpotifyConfigured();
  const { session, expired } = await getSpotifySessionState(req);
  if (!configured) {
    return {
      configured: false,
      connected: false,
      expired: false,
      profile: null,
      isPremium: false,
      requiresPremiumForPlayback: true,
      reason: 'Spotify app client ID (SPOTIFY_CLIENT_ID) is not configured on this server.',
    };
  }
  if (!session) {
    return {
      configured: true,
      connected: false,
      expired,
      profile: null,
      isPremium: false,
      requiresPremiumForPlayback: true,
      reason: expired
        ? 'Your Spotify session expired. Reconnect to sync your playlists and saved songs.'
        : 'Not connected.',
    };
  }
  return {
    configured: true,
    connected: true,
    expired: false,
    profile: session.profile,
    isPremium: session.profile.isPremium,
    requiresPremiumForPlayback: !session.profile.isPremium,
    reason: session.profile.isPremium
      ? `Connected as ${session.profile.displayName} (Spotify Premium)`
      : `Connected as ${session.profile.displayName} (Spotify Free · Playlists & track metadata synced)`,
  };
}

export function disconnectSpotifySession(req: Request): void {
  const reqOwner = getOwnerKeyFromRequest(req);
  if (!reqOwner) return;
  const sid = extractSpotifySessionId(req);
  if (!sid) return;
  const session = spotifySessions.get(sid);
  if (session && session.ownerKey === reqOwner) {
    spotifySessions.delete(sid);
  }
}

export function invalidateSpotifySessionById(sessionId: string): void {
  spotifySessions.delete(sessionId);
}

function mapSpotifyTrackItem(item: any, isPremium: boolean): Track | null {
  if (!item?.id || !item?.name || item.is_local) return null;
  const uri = String(item.uri || `spotify:track:${item.id}`);
  const artists = Array.isArray(item.artists)
    ? item.artists.map((a: any) => String(a?.name || '').trim()).filter(Boolean)
    : [];
  const albumImages = Array.isArray(item.album?.images) ? item.album.images : [];
  const artwork = String(albumImages[0]?.url || albumImages[1]?.url || '');
  const durationSec = typeof item.duration_ms === 'number' ? Math.round(item.duration_ms / 1000) : 0;

  return {
    id: `spotify_${String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    provider: 'spotify',
    title: String(item.name),
    artist: artists.join(', ') || 'Spotify Artist',
    album: String(item.album?.name || 'Single'),
    artwork,
    duration: durationSec,
    playbackRef: uri,
    externalUrl: item.external_urls?.spotify ? String(item.external_urls.spotify) : undefined,
    isrc: typeof item.external_ids?.isrc === 'string' ? item.external_ids.isrc : undefined,
    releaseYear: item.album?.release_date ? String(item.album.release_date).slice(0, 4) : undefined,
    isExplicit: Boolean(item.explicit),
    isDownloadable: false,
    sourceId: 'spotify',
    sourceName: 'Spotify',
    playbackStatus: isPremium ? 'full-audio' : 'preview-only',
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: false,
      supportsVisualizer: false,
      supportsCrossfade: false,
      supportsPlaybackSpeed: false,
      supportsOfflineDownload: false,
      isPreviewOnly: !isPremium,
      qualityLabel: isPremium
        ? 'Spotify Connect SDK · 256 kbps AAC'
        : 'Spotify Catalog · Auto-Resolve Audio',
    },
  };
}

export async function searchSpotifyTracks(
  query: string,
  accessToken: string,
  isPremium: boolean,
  limit = 12
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean || !accessToken) return [];
  const cacheKey = `spotify:search:${clean.toLowerCase()}:${limit}:${isPremium}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(clean)}&type=track&limit=${Math.min(20, limit)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { tracks?: { items?: any[] } };
  const items = Array.isArray(json?.tracks?.items) ? json.tracks.items : [];
  const tracks = items
    .map((item) => mapSpotifyTrackItem(item, isPremium))
    .filter((t): t is Track => Boolean(t));

  apiCache.set(cacheKey, tracks, 5 * 60 * 1000);
  return tracks;
}

export async function getSpotifyPlaylists(
  accessToken: string,
  isPremium: boolean,
  limit = 30
): Promise<Playlist[]> {
  const res = await fetch(
    `https://api.spotify.com/v1/me/playlists?limit=${Math.min(50, limit)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const err = new Error(`Spotify playlists returned HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const json = (await res.json()) as { items?: any[] };
  const items = Array.isArray(json?.items) ? json.items : [];
  const seen = new Set<string>();
  const out: Playlist[] = [];
  for (const p of items) {
    if (!p?.id || !p?.name) continue;
    const id = `spotify_pl_${String(p.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(p.name),
      description: String(
        p.description ||
          `Spotify · ${p.tracks?.total || 0} tracks${isPremium ? '' : ' · Plays via audio fallback'}`
      ),
      ownerName: p.owner?.display_name ? String(p.owner.display_name) : 'Spotify',
      trackCount: typeof p.tracks?.total === 'number' ? p.tracks.total : undefined,
      artwork: Array.isArray(p.images) && p.images[0]?.url ? String(p.images[0].url) : undefined,
      tracks: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  return out;
}

export async function getSpotifyPlaylistTracks(
  rawPlaylistId: string,
  accessToken: string,
  isPremium: boolean
): Promise<Track[]> {
  const spotifyId = rawPlaylistId.replace(/^spotify_pl_/, '');
  const res = await fetch(
    `https://api.spotify.com/v1/playlists/${encodeURIComponent(spotifyId)}/tracks?limit=50`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const err = new Error(`Spotify playlist tracks returned HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const json = (await res.json()) as { items?: any[] };
  const items = Array.isArray(json?.items) ? json.items : [];
  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const row of items) {
    const mapped = mapSpotifyTrackItem(row?.track, isPremium);
    if (!mapped || seen.has(mapped.id)) continue;
    seen.add(mapped.id);
    tracks.push(mapped);
  }
  return tracks;
}

export async function getSpotifySavedTracks(
  accessToken: string,
  isPremium: boolean,
  limit = 50
): Promise<Track[]> {
  const res = await fetch(
    `https://api.spotify.com/v1/me/tracks?limit=${Math.min(50, limit)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const err = new Error(`Spotify saved songs returned HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const json = (await res.json()) as { items?: any[] };
  const items = Array.isArray(json?.items) ? json.items : [];
  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const row of items) {
    const mapped = mapSpotifyTrackItem(row?.track, isPremium);
    if (!mapped || seen.has(mapped.id)) continue;
    seen.add(mapped.id);
    tracks.push(mapped);
  }
  return tracks;
}

export async function getSpotifySavedAlbums(
  accessToken: string,
  limit = 30
): Promise<AlbumSummary[]> {
  const res = await fetch(
    `https://api.spotify.com/v1/me/albums?limit=${Math.min(50, limit)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const err = new Error(`Spotify saved albums returned HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const json = (await res.json()) as { items?: any[] };
  const items = Array.isArray(json?.items) ? json.items : [];
  const seen = new Set<string>();
  const albums: AlbumSummary[] = [];
  for (const row of items) {
    const alb = row?.album;
    if (!alb?.id || !alb?.name) continue;
    const id = `spotify_alb_${String(alb.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const artist = Array.isArray(alb.artists)
      ? alb.artists.map((a: any) => String(a?.name || '').trim()).filter(Boolean).join(', ')
      : 'Spotify Artist';
    const images = Array.isArray(alb.images) ? alb.images : [];
    albums.push({
      id,
      provider: 'spotify',
      title: String(alb.name),
      artist: artist || 'Spotify Artist',
      artwork: String(images[0]?.url || images[1]?.url || ''),
      releaseYear: alb.release_date ? String(alb.release_date).slice(0, 4) : undefined,
      trackCount: typeof alb.total_tracks === 'number' ? alb.total_tracks : undefined,
    });
  }
  return albums;
}

export async function syncSpotifyLibrary(session: SpotifySessionRecord): Promise<{
  ok: boolean;
  expired?: boolean;
  library?: SpotifyLibrarySync;
  error?: string;
}> {
  const notices: string[] = [];
  let playlists: Playlist[] = [];
  let savedTracks: Track[] = [];
  let savedAlbums: AlbumSummary[] = [];

  try {
    playlists = await getSpotifyPlaylists(session.accessToken, session.profile.isPremium, 30);
  } catch (err: any) {
    if (err?.status === 401) {
      return { ok: false, expired: true, error: 'Spotify session expired. Please reconnect.' };
    }
    notices.push('Playlists unavailable');
  }

  // Hydrate tracks for top 10 playlists concurrently in small batches so Library plays instantaneously
  const playlistsToHydrate = playlists.slice(0, 10);
  if (playlistsToHydrate.length > 0) {
    const settled = await Promise.allSettled(
      playlistsToHydrate.map((pl) =>
        getSpotifyPlaylistTracks(pl.id, session.accessToken, session.profile.isPremium)
      )
    );
    playlists = playlists.map((pl, idx) => {
      const r = settled[idx];
      if (r && r.status === 'fulfilled') {
        return { ...pl, tracks: r.value };
      }
      return pl;
    });
  }

  try {
    savedTracks = await getSpotifySavedTracks(session.accessToken, session.profile.isPremium, 50);
  } catch (err: any) {
    if (err?.status === 401) {
      return { ok: false, expired: true, error: 'Spotify session expired. Please reconnect.' };
    }
    notices.push('Saved songs restricted');
  }

  try {
    savedAlbums = await getSpotifySavedAlbums(session.accessToken, 30);
  } catch (err: any) {
    if (err?.status === 401) {
      return { ok: false, expired: true, error: 'Spotify session expired. Please reconnect.' };
    }
    // Albums optional if Spotify limits quota
  }

  return {
    ok: true,
    library: {
      syncedAt: Date.now(),
      profile: session.profile,
      savedTracks,
      playlists,
      savedAlbums,
      apiNotice: notices.length > 0 ? notices.join(' · ') : undefined,
    },
  };
}

export function renderSpotifyCallbackHtml(payload: {
  ok: boolean;
  sessionId?: string;
  profile?: SpotifyAccountProfile;
  origin?: string;
  error?: string;
}): string {
  const safeJson = JSON.stringify({
    type: payload.ok ? 'SPOTIFY_AUTH_SUCCESS' : 'SPOTIFY_AUTH_ERROR',
    sessionToken: payload.sessionId || null,
    profile: payload.profile || null,
    error: payload.error || null,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  const safeOriginJson = JSON.stringify(payload.origin || '')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  const safeRedirectQuery = payload.ok
    ? '/?spotify_auth=ok'
    : `/?spotify_auth=error&message=${encodeURIComponent(payload.error || 'Spotify login cancelled')}`;

  const safeTitle = payload.ok ? 'Spotify Connected' : 'Spotify Connection';
  const safeMsg = (payload.ok
    ? 'Returning to WaveChord...'
    : payload.error || 'Could not complete Spotify login.'
  )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 380px; background: #141417; border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 28px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
  </div>
  <script>
    (function () {
      var data = ${safeJson};
      var expectedOrigin = ${safeOriginJson};
      try {
        if (window.opener && !window.opener.closed) {
          var targetOrigin = expectedOrigin || window.location.origin;
          window.opener.postMessage(data, targetOrigin);
          setTimeout(function () { window.close(); }, 250);
          return;
        }
      } catch (e) {}
      window.location.replace(${JSON.stringify(safeRedirectQuery)});
    })();
  </script>
</body>
</html>`;
}
