import crypto from 'crypto';
import type { Request, Response } from 'express';
import { safeFetch } from './netSecurity.ts';
import { getOwnerKeyFromRequest, getRequestOrigin, parseCookieValue } from './spotify.ts';
import type {
  DiscordAccountProfile,
  DiscordConnectionStatus,
  LastFmConnectionStatus,
  ListenBrainzConnectionStatus,
} from '../src/types/music.ts';

export const LB_SESSION_COOKIE = 'wc_lb_session';
export const LFM_SESSION_COOKIE = 'wc_lfm_session';
export const DISCORD_SESSION_COOKIE = 'wc_discord_session';
const LFM_OAUTH_STATE_COOKIE = 'wc_lfm_oauth_state';
const DISCORD_OAUTH_STATE_COOKIE = 'wc_discord_oauth_state';

interface ListenBrainzSessionRecord {
  sessionId: string;
  ownerKey: string;
  token: string;
  username: string;
  connectedAt: number;
}

interface PendingLastFmAuth {
  state: string;
  nonceHash: string;
  origin: string;
  ownerKey: string;
  expiresAt: number;
}

interface LastFmSessionRecord {
  sessionId: string;
  ownerKey: string;
  sessionKey: string;
  username: string;
  connectedAt: number;
}

interface PendingDiscordAuth {
  state: string;
  nonceHash: string;
  redirectUri: string;
  origin: string;
  ownerKey: string;
  expiresAt: number;
}

interface DiscordSessionRecord {
  sessionId: string;
  ownerKey: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  profile: DiscordAccountProfile;
}

const lbSessions = new Map<string, ListenBrainzSessionRecord>();
const pendingLastFmStates = new Map<string, PendingLastFmAuth>();
const lastFmSessions = new Map<string, LastFmSessionRecord>();
const pendingDiscordStates = new Map<string, PendingDiscordAuth>();
const discordSessions = new Map<string, DiscordSessionRecord>();

// Deduplication guard: keeps recent scrobble submissions keyed by session+listenKey for 15 minutes
const recentScrobbles = new Map<string, number>();

function pruneIntegrationMaps(): void {
  const now = Date.now();
  for (const [k, v] of pendingLastFmStates.entries()) {
    if (v.expiresAt <= now) pendingLastFmStates.delete(k);
  }
  for (const [k, v] of pendingDiscordStates.entries()) {
    if (v.expiresAt <= now) pendingDiscordStates.delete(k);
  }
  for (const [k, ts] of recentScrobbles.entries()) {
    if (now - ts > 15 * 60 * 1000) recentScrobbles.delete(k);
  }
  for (const map of [lbSessions, lastFmSessions, discordSessions] as Map<string, unknown>[]) {
    while (map.size > 500) {
      const oldest = map.keys().next().value;
      if (!oldest) break;
      map.delete(oldest);
    }
  }
}

export function appendCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeSeconds: number
): void {
  const isHttps =
    req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function verifyNonceCookie(req: Request, cookieName: string, expectedHash: string): boolean {
  const rawNonce = parseCookieValue(req, cookieName);
  if (!rawNonce || !expectedHash) return false;
  const candidate = sha256Hex(rawNonce);
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expectedHash, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPopupCallbackHtml(params: {
  ok: boolean;
  type: string;
  title: string;
  message: string;
  origin?: string;
  payload?: Record<string, unknown>;
  fallbackRedirect: string;
}): string {
  const safeJson = JSON.stringify({
    type: params.type,
    ...(params.payload || {}),
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  const safeOriginJson = JSON.stringify(params.origin || '')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 380px; background: #141417; border: 1px solid rgba(255,255,255,0.1); border-radius: 20px; padding: 28px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(params.title)}</h1>
    <p>${escapeHtml(params.message)}</p>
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
      window.location.replace(${JSON.stringify(params.fallbackRedirect)});
    })();
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// ListenBrainz (server-side token verification & cookie-backed session)
// ---------------------------------------------------------------------------

function getListenBrainzSession(req: Request): ListenBrainzSessionRecord | null {
  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) return null;
  const sid = parseCookieValue(req, LB_SESSION_COOKIE);
  if (!sid) return null;
  const session = lbSessions.get(sid);
  if (!session) return null;
  if (session.ownerKey !== ownerKey) return null;
  return session;
}

export function getListenBrainzStatus(req: Request): ListenBrainzConnectionStatus {
  const session = getListenBrainzSession(req);
  if (!session) {
    return { connected: false };
  }
  return {
    connected: true,
    username: session.username,
  };
}

export async function connectListenBrainzSession(
  req: Request,
  res: Response,
  rawToken: string
): Promise<{
  ok: boolean;
  valid: boolean;
  username?: string;
  message: string;
}> {
  pruneIntegrationMaps();
  const token = rawToken.trim().slice(0, 128);
  if (!token) {
    return {
      ok: false,
      valid: false,
      message: 'Enter your ListenBrainz user token.',
    };
  }

  const upstream = await safeFetch('https://api.listenbrainz.org/1/validate-token', {
    headers: { Authorization: `Token ${token}`, Accept: 'application/json' },
    timeoutMs: 6500,
  });
  const data = (await upstream.json().catch(() => ({}))) as {
    valid?: boolean;
    user_name?: string;
    message?: string;
  };

  if (!upstream.ok || !data.valid) {
    return {
      ok: false,
      valid: false,
      message: data.message || 'Invalid ListenBrainz user token.',
    };
  }

  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return {
      ok: false,
      valid: false,
      message: 'Authentication required before connecting ListenBrainz.',
    };
  }

  const existingSid = parseCookieValue(req, LB_SESSION_COOKIE);
  if (existingSid) {
    const existing = lbSessions.get(existingSid);
    if (existing && existing.ownerKey === ownerKey) {
      lbSessions.delete(existingSid);
    }
  }

  const sessionId = crypto.randomBytes(24).toString('base64url');
  const username = String(data.user_name || 'ListenBrainz User').slice(0, 120);
  lbSessions.set(sessionId, {
    sessionId,
    ownerKey,
    token,
    username,
    connectedAt: Date.now(),
  });

  appendCookie(req, res, LB_SESSION_COOKIE, sessionId, 60 * 60 * 24 * 30);

  return {
    ok: true,
    valid: true,
    username,
    message: `Connected as ${username}`,
  };
}

export function disconnectListenBrainzSession(req: Request, res: Response): void {
  const ownerKey = getOwnerKeyFromRequest(req);
  const sid = parseCookieValue(req, LB_SESSION_COOKIE);
  if (sid && ownerKey) {
    const session = lbSessions.get(sid);
    if (session && session.ownerKey === ownerKey) {
      lbSessions.delete(sid);
    }
  }
  appendCookie(req, res, LB_SESSION_COOKIE, '', 0);
}

export async function submitListenBrainzScrobble(
  req: Request,
  res: Response,
  params: {
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    listenType: 'playing_now' | 'single';
    playSessionId?: string;
  }
): Promise<{ ok: boolean; expired?: boolean; deduplicated?: boolean; error?: string }> {
  const session = getListenBrainzSession(req);
  if (!session) {
    return { ok: false, expired: true, error: 'ListenBrainz is not connected.' };
  }

  const title = params.title.trim().slice(0, 200);
  const artist = params.artist.trim().slice(0, 200);
  const album = params.album?.trim().slice(0, 200);
  if (!title || !artist) {
    return { ok: false, error: 'Track title and artist are required.' };
  }

  if (params.listenType === 'single') {
    const dedupKey = `lb:${session.sessionId}:${params.playSessionId || `${title.toLowerCase()}::${artist.toLowerCase()}`}`;
    if (recentScrobbles.has(dedupKey)) {
      return { ok: true, deduplicated: true };
    }
    recentScrobbles.set(dedupKey, Date.now());
  }

  const durationSec =
    typeof params.duration === 'number' && Number.isFinite(params.duration) && params.duration > 0
      ? Math.round(params.duration)
      : undefined;

  const payload: Record<string, unknown> = {
    listen_type: params.listenType,
    payload: [
      {
        ...(params.listenType === 'single' ? { listened_at: Math.floor(Date.now() / 1000) } : {}),
        track_metadata: {
          artist_name: artist,
          track_name: title,
          ...(album ? { release_name: album } : {}),
          ...(durationSec
            ? {
                additional_info: {
                  duration_ms: durationSec * 1000,
                  submission_client: 'WaveChord',
                },
              }
            : {
                additional_info: {
                  submission_client: 'WaveChord',
                },
              }),
        },
      },
    ],
  };

  const upstream = await safeFetch('https://api.listenbrainz.org/1/submit-listens', {
    method: 'POST',
    headers: {
      Authorization: `Token ${session.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    timeoutMs: 6500,
  });

  if (upstream.status === 401) {
    lbSessions.delete(session.sessionId);
    appendCookie(req, res, LB_SESSION_COOKIE, '', 0);
    return {
      ok: false,
      expired: true,
      error: 'ListenBrainz token is no longer valid. Please reconnect.',
    };
  }

  if (!upstream.ok && params.listenType === 'single') {
    const dedupKey = `lb:${session.sessionId}:${params.playSessionId || `${title.toLowerCase()}::${artist.toLowerCase()}`}`;
    recentScrobbles.delete(dedupKey);
  }

  return { ok: upstream.ok };
}

// ---------------------------------------------------------------------------
// Last.fm Official Web Authentication & Scrobbling (MD5 api_sig server-side)
// ---------------------------------------------------------------------------

export function isLastFmConfigured(): boolean {
  const key = process.env.LASTFM_API_KEY?.trim();
  const secret = process.env.LASTFM_API_SECRET?.trim();
  return Boolean(key && secret && key.length >= 8 && secret.length >= 8);
}

function buildLastFmApiSig(params: Record<string, string>, secret: string): string {
  const sortedKeys = Object.keys(params)
    .filter((k) => k !== 'format' && k !== 'callback' && k !== 'api_sig')
    .sort();
  let sigBase = '';
  for (const key of sortedKeys) {
    sigBase += key + params[key];
  }
  sigBase += secret;
  return crypto.createHash('md5').update(sigBase, 'utf8').digest('hex');
}

function getLastFmSession(req: Request): LastFmSessionRecord | null {
  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) return null;
  const sid = parseCookieValue(req, LFM_SESSION_COOKIE);
  if (!sid) return null;
  const session = lastFmSessions.get(sid);
  if (!session) return null;
  if (session.ownerKey !== ownerKey) return null;
  return session;
}

export function getLastFmStatus(req: Request): LastFmConnectionStatus {
  const configured = isLastFmConfigured();
  const session = getLastFmSession(req);
  return {
    configured,
    connected: Boolean(session),
    username: session?.username,
    reason: configured
      ? undefined
      : 'LASTFM_API_KEY and LASTFM_API_SECRET are not configured on this server.',
  };
}

export function createLastFmAuthUrl(
  req: Request,
  res: Response
): { ok: boolean; url?: string; error?: string } {
  pruneIntegrationMaps();
  if (!isLastFmConfigured()) {
    return {
      ok: false,
      error: 'Last.fm API credentials are not configured on this server.',
    };
  }

  const apiKey = process.env.LASTFM_API_KEY!.trim();
  const origin = getRequestOrigin(req);
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const nonceHash = sha256Hex(nonce);

  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return {
      ok: false,
      error: 'Authentication required before connecting Last.fm.',
    };
  }

  pendingLastFmStates.set(state, {
    state,
    nonceHash,
    origin,
    ownerKey,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  appendCookie(req, res, LFM_OAUTH_STATE_COOKIE, nonce, 600);

  const callbackUrl = `${origin}/auth/lastfm/callback?state=${encodeURIComponent(state)}`;
  const authUrl = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(
    apiKey
  )}&cb=${encodeURIComponent(callbackUrl)}`;

  return { ok: true, url: authUrl };
}

export async function handleLastFmCallback(
  req: Request,
  res: Response
): Promise<{ html: string; statusCode: number }> {
  pruneIntegrationMaps();
  const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';

  const pending = state ? pendingLastFmStates.get(state) : undefined;
  if (state) pendingLastFmStates.delete(state);
  const cookieValid = pending ? verifyNonceCookie(req, LFM_OAUTH_STATE_COOKIE, pending.nonceHash) : false;
  appendCookie(req, res, LFM_OAUTH_STATE_COOKIE, '', 0);

  if (!pending || !cookieValid || pending.expiresAt <= Date.now()) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'LASTFM_AUTH_ERROR',
        title: 'Last.fm Authorization',
        message: 'Last.fm authorization session expired or failed security verification.',
        origin: pending?.origin,
        payload: { error: 'Last.fm authorization session expired. Please try again.' },
        fallbackRedirect: '/?lastfm_auth=error&message=Authorization+expired',
      }),
    };
  }

  if (!token || !isLastFmConfigured()) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'LASTFM_AUTH_ERROR',
        title: 'Last.fm Authorization',
        message: 'Last.fm authorization was cancelled or missing a verification token.',
        origin: pending.origin,
        payload: { error: 'Last.fm sign-in was cancelled.' },
        fallbackRedirect: '/?lastfm_auth=error&message=Sign-in+cancelled',
      }),
    };
  }

  const apiKey = process.env.LASTFM_API_KEY!.trim();
  const apiSecret = process.env.LASTFM_API_SECRET!.trim();
  const signedParams: Record<string, string> = {
    api_key: apiKey,
    method: 'auth.getSession',
    token,
  };
  const apiSig = buildLastFmApiSig(signedParams, apiSecret);

  const query = new URLSearchParams({
    ...signedParams,
    api_sig: apiSig,
    format: 'json',
  });

  const upstream = await safeFetch(`https://ws.audioscrobbler.com/2.0/?${query.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    timeoutMs: 8000,
  });

  const data = (await upstream.json().catch(() => ({}))) as {
    session?: { name?: string; key?: string };
    error?: number;
    message?: string;
  };

  if (!upstream.ok || !data?.session?.key || !data?.session?.name) {
    const errMsg = data?.message || 'Last.fm rejected the authorization token.';
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'LASTFM_AUTH_ERROR',
        title: 'Last.fm Authorization',
        message: errMsg,
        origin: pending.origin,
        payload: { error: errMsg },
        fallbackRedirect: `/?lastfm_auth=error&message=${encodeURIComponent(errMsg)}`,
      }),
    };
  }

  const existingSid = parseCookieValue(req, LFM_SESSION_COOKIE);
  if (existingSid) lastFmSessions.delete(existingSid);

  const sessionId = crypto.randomBytes(24).toString('base64url');
  const username = String(data.session.name).slice(0, 120);
  lastFmSessions.set(sessionId, {
    sessionId,
    ownerKey: pending.ownerKey,
    sessionKey: String(data.session.key),
    username,
    connectedAt: Date.now(),
  });

  appendCookie(req, res, LFM_SESSION_COOKIE, sessionId, 60 * 60 * 24 * 30);

  return {
    statusCode: 200,
    html: renderPopupCallbackHtml({
      ok: true,
      type: 'LASTFM_AUTH_SUCCESS',
      title: 'Last.fm Connected',
      message: `Connected as ${username}. Returning to WaveChord...`,
      origin: pending.origin,
      payload: { username },
      fallbackRedirect: '/?lastfm_auth=ok',
    }),
  };
}

export function disconnectLastFmSession(req: Request, res: Response): void {
  const ownerKey = getOwnerKeyFromRequest(req);
  const sid = parseCookieValue(req, LFM_SESSION_COOKIE);
  if (sid && ownerKey) {
    const session = lastFmSessions.get(sid);
    if (session && session.ownerKey === ownerKey) {
      lastFmSessions.delete(sid);
    }
  }
  appendCookie(req, res, LFM_SESSION_COOKIE, '', 0);
}

export async function submitLastFmScrobble(
  req: Request,
  res: Response,
  params: {
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    listenType: 'playing_now' | 'single';
    playSessionId?: string;
  }
): Promise<{ ok: boolean; expired?: boolean; deduplicated?: boolean; error?: string }> {
  if (!isLastFmConfigured()) {
    return { ok: false, error: 'Last.fm API is not configured.' };
  }
  const session = getLastFmSession(req);
  if (!session) {
    return { ok: false, expired: true, error: 'Last.fm is not connected.' };
  }

  const title = params.title.trim().slice(0, 200);
  const artist = params.artist.trim().slice(0, 200);
  const album = params.album?.trim().slice(0, 200);
  if (!title || !artist) {
    return { ok: false, error: 'Track title and artist are required.' };
  }

  if (params.listenType === 'single') {
    const dedupKey = `lfm:${session.sessionId}:${params.playSessionId || `${title.toLowerCase()}::${artist.toLowerCase()}`}`;
    if (recentScrobbles.has(dedupKey)) {
      return { ok: true, deduplicated: true };
    }
    recentScrobbles.set(dedupKey, Date.now());
  }

  const apiKey = process.env.LASTFM_API_KEY!.trim();
  const apiSecret = process.env.LASTFM_API_SECRET!.trim();
  const signedParams: Record<string, string> = {
    api_key: apiKey,
    artist,
    method: params.listenType === 'single' ? 'track.scrobble' : 'track.updateNowPlaying',
    sk: session.sessionKey,
    track: title,
  };
  if (album) signedParams.album = album;
  if (typeof params.duration === 'number' && Number.isFinite(params.duration) && params.duration > 0) {
    signedParams.duration = String(Math.round(params.duration));
  }
  if (params.listenType === 'single') {
    signedParams.timestamp = String(Math.floor(Date.now() / 1000));
  }

  const apiSig = buildLastFmApiSig(signedParams, apiSecret);
  const body = new URLSearchParams({
    ...signedParams,
    api_sig: apiSig,
    format: 'json',
  });

  const upstream = await safeFetch('https://ws.audioscrobbler.com/2.0/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    timeoutMs: 6500,
  });

  const data = (await upstream.json().catch(() => ({}))) as { error?: number; message?: string };
  // Last.fm error 9 = Invalid session key
  if (data?.error === 9 || data?.error === 4) {
    lastFmSessions.delete(session.sessionId);
    appendCookie(req, res, LFM_SESSION_COOKIE, '', 0);
    return {
      ok: false,
      expired: true,
      error: 'Last.fm session expired. Please sign in again.',
    };
  }

  if ((!upstream.ok || data?.error) && params.listenType === 'single') {
    const dedupKey = `lfm:${session.sessionId}:${params.playSessionId || `${title.toLowerCase()}::${artist.toLowerCase()}`}`;
    recentScrobbles.delete(dedupKey);
  }

  return { ok: upstream.ok && !data?.error, error: data?.message };
}

// ---------------------------------------------------------------------------
// Discord Official OAuth2 (NO raw user tokens, NO self-bot automation)
// ---------------------------------------------------------------------------

export function isDiscordOAuthConfigured(): boolean {
  const id = process.env.DISCORD_CLIENT_ID?.trim();
  const secret = process.env.DISCORD_CLIENT_SECRET?.trim();
  return Boolean(id && secret && id.length >= 8 && secret.length >= 8);
}

export function getDiscordRedirectUri(req: Request): string {
  return `${getRequestOrigin(req)}/auth/discord/callback`;
}

function getDiscordSession(req: Request): DiscordSessionRecord | null {
  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) return null;
  const sid = parseCookieValue(req, DISCORD_SESSION_COOKIE);
  if (!sid) return null;
  const session = discordSessions.get(sid);
  if (!session) return null;
  if (session.ownerKey !== ownerKey) return null;
  if (session.expiresAt <= Date.now()) {
    discordSessions.delete(sid);
    return null;
  }
  return session;
}

export function getDiscordStatus(req: Request): DiscordConnectionStatus {
  const configured = isDiscordOAuthConfigured();
  const session = getDiscordSession(req);
  return {
    configured,
    connected: Boolean(session),
    profile: session?.profile || null,
    rpcSupportedInBrowser: false,
    rpcNotice:
      'Web browsers cannot access the Discord desktop client local RPC socket directly. You can connect your Discord account via OAuth and preview your Rich Presence card here.',
    reason: configured
      ? undefined
      : 'DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET are not configured on this server.',
  };
}

export function createDiscordAuthUrl(
  req: Request,
  res: Response
): { ok: boolean; url?: string; error?: string } {
  pruneIntegrationMaps();
  if (!isDiscordOAuthConfigured()) {
    return {
      ok: false,
      error: 'Discord OAuth credentials are not configured on this server.',
    };
  }

  const clientId = process.env.DISCORD_CLIENT_ID!.trim();
  const origin = getRequestOrigin(req);
  const redirectUri = getDiscordRedirectUri(req);
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const nonceHash = sha256Hex(nonce);

  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return {
      ok: false,
      error: 'Authentication required before connecting Discord.',
    };
  }

  pendingDiscordStates.set(state, {
    state,
    nonceHash,
    redirectUri,
    origin,
    ownerKey,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  appendCookie(req, res, DISCORD_OAUTH_STATE_COOKIE, nonce, 600);

  const authUrl = new URL('https://discord.com/oauth2/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('scope', 'identify');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('prompt', 'consent');

  return { ok: true, url: authUrl.toString() };
}

export async function handleDiscordCallback(
  req: Request,
  res: Response
): Promise<{ html: string; statusCode: number }> {
  pruneIntegrationMaps();
  const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  const oauthError = typeof req.query.error === 'string' ? req.query.error.trim() : '';

  const pending = state ? pendingDiscordStates.get(state) : undefined;
  if (state) pendingDiscordStates.delete(state);
  const cookieValid = pending ? verifyNonceCookie(req, DISCORD_OAUTH_STATE_COOKIE, pending.nonceHash) : false;
  appendCookie(req, res, DISCORD_OAUTH_STATE_COOKIE, '', 0);

  if (!pending || !cookieValid || pending.expiresAt <= Date.now()) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'DISCORD_AUTH_ERROR',
        title: 'Discord Connection',
        message: 'Discord authorization session expired or failed security verification.',
        origin: pending?.origin,
        payload: { error: 'Discord authorization session expired. Please try again.' },
        fallbackRedirect: '/?discord_auth=error&message=Authorization+expired',
      }),
    };
  }

  if (oauthError || !code || !isDiscordOAuthConfigured()) {
    const errMsg = oauthError === 'access_denied' ? 'Discord sign-in was cancelled.' : 'Discord authorization failed.';
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'DISCORD_AUTH_ERROR',
        title: 'Discord Connection',
        message: errMsg,
        origin: pending.origin,
        payload: { error: errMsg },
        fallbackRedirect: `/?discord_auth=error&message=${encodeURIComponent(errMsg)}`,
      }),
    };
  }

  const clientId = process.env.DISCORD_CLIENT_ID!.trim();
  const clientSecret = process.env.DISCORD_CLIENT_SECRET!.trim();

  const tokenRes = await safeFetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
    }).toString(),
    timeoutMs: 8000,
  });

  if (!tokenRes.ok) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'DISCORD_AUTH_ERROR',
        title: 'Discord Connection',
        message: 'Unable to complete Discord authorization.',
        origin: pending.origin,
        payload: { error: 'Discord token exchange failed.' },
        fallbackRedirect: '/?discord_auth=error&message=Token+exchange+failed',
      }),
    };
  }

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenJson.access_token) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'DISCORD_AUTH_ERROR',
        title: 'Discord Connection',
        message: 'Discord did not grant an access token.',
        origin: pending.origin,
        payload: { error: 'Discord access token missing.' },
        fallbackRedirect: '/?discord_auth=error&message=Missing+token',
      }),
    };
  }

  const userRes = await safeFetch('https://discord.com/api/users/@me', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    timeoutMs: 8000,
  });

  if (!userRes.ok) {
    return {
      statusCode: 400,
      html: renderPopupCallbackHtml({
        ok: false,
        type: 'DISCORD_AUTH_ERROR',
        title: 'Discord Connection',
        message: 'Could not read your Discord profile.',
        origin: pending.origin,
        payload: { error: 'Discord profile fetch failed.' },
        fallbackRedirect: '/?discord_auth=error&message=Profile+failed',
      }),
    };
  }

  const userJson = (await userRes.json()) as {
    id: string;
    username: string;
    global_name?: string | null;
    avatar?: string | null;
  };

  const avatarUrl = userJson.avatar
    ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(userJson.id)}/${encodeURIComponent(
        userJson.avatar
      )}.png?size=128`
    : undefined;

  const profile: DiscordAccountProfile = {
    id: String(userJson.id),
    username: String(userJson.username),
    globalName: userJson.global_name ? String(userJson.global_name) : undefined,
    avatarUrl,
  };

  const existingSid = parseCookieValue(req, DISCORD_SESSION_COOKIE);
  if (existingSid) discordSessions.delete(existingSid);

  const sessionId = crypto.randomBytes(24).toString('base64url');
  const expiresInMs = Math.max(300, Number(tokenJson.expires_in) || 604800) * 1000;
  discordSessions.set(sessionId, {
    sessionId,
    ownerKey: pending.ownerKey,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + expiresInMs,
    profile,
  });

  appendCookie(req, res, DISCORD_SESSION_COOKIE, sessionId, 60 * 60 * 24 * 30);

  return {
    statusCode: 200,
    html: renderPopupCallbackHtml({
      ok: true,
      type: 'DISCORD_AUTH_SUCCESS',
      title: 'Discord Connected',
      message: `Connected as ${profile.globalName || profile.username}. Returning to WaveChord...`,
      origin: pending.origin,
      payload: { profile },
      fallbackRedirect: '/?discord_auth=ok',
    }),
  };
}

export function disconnectDiscordSession(req: Request, res: Response): void {
  const ownerKey = getOwnerKeyFromRequest(req);
  const sid = parseCookieValue(req, DISCORD_SESSION_COOKIE);
  if (sid && ownerKey) {
    const session = discordSessions.get(sid);
    if (session && session.ownerKey === ownerKey) {
      discordSessions.delete(sid);
    }
  }
  appendCookie(req, res, DISCORD_SESSION_COOKIE, '', 0);
}
