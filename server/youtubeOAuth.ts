import crypto from 'crypto';
import type { Request } from 'express';
import type {
  ArtistSummary,
  Track,
  YouTubeMusicAccountStatus,
  YouTubeMusicLibrarySync,
  YouTubeMusicProfile,
} from '../src/types/music.ts';
import { getInnertubePlaylistTracks, getInnertubeUpNextTracks } from './innertube.ts';
import { getOwnerKeyFromRequest, getRequestOrigin, parseCookieValue } from './spotify.ts';
import { filterGenuineMusicArtists } from '../src/lib/musicFilter.ts';

const GOOGLE_YOUTUBE_SCOPES = [
  'openid',
  'profile',
  'email',
  'https://www.googleapis.com/auth/youtube.readonly',
].join(' ');

interface PendingYtmAuth {
  codeVerifier: string;
  redirectUri: string;
  origin: string;
  ownerKey: string;
  platform: 'web' | 'android';
  expiresAt: number;
}

export interface YtmSessionRecord {
  sessionId: string;
  ownerKey: string;
  authMode: 'google-oauth' | 'firebase-google';
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  expired: boolean;
  availableProfiles: YouTubeMusicProfile[];
  selectedProfileId?: string;
  lastSyncedAt?: number;
  apiNotice?: string;
}

const pendingYtmStates = new Map<string, PendingYtmAuth>();
const ytmSessions = new Map<string, YtmSessionRecord>();

function pruneYtmMaps(): void {
  const now = Date.now();
  for (const [k, v] of pendingYtmStates.entries()) {
    if (v.expiresAt <= now) pendingYtmStates.delete(k);
  }
  while (ytmSessions.size > 500) {
    const oldest = ytmSessions.keys().next().value;
    if (!oldest) break;
    ytmSessions.delete(oldest);
  }
}

export function isGoogleOAuthConfigured(): boolean {
  const cid = process.env.GOOGLE_CLIENT_ID?.trim();
  return Boolean(cid && cid.length >= 12 && !cid.startsWith('YOUR_'));
}

export function getYouTubeRedirectUri(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    return `${configuredAppUrl.replace(/\/+$/, '')}/auth/youtube/callback`;
  }
  const protoHeader = req.get('x-forwarded-proto');
  const proto = protoHeader ? protoHeader.split(',')[0].trim() : req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
  return `${proto}://${host}/auth/youtube/callback`;
}

export function extractYtmSessionId(req: Request): string | null {
  const headerToken = req.get('x-ytmusic-session')?.trim();
  if (headerToken && headerToken.length <= 128) {
    return headerToken;
  }
  const cookieToken = parseCookieValue(req, 'wc_ytm_session');
  if (cookieToken && cookieToken.length <= 128) {
    return cookieToken;
  }
  return null;
}

function sanitizeId(raw: string): string {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function parseIsoDurationSeconds(iso?: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const hours = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  return Math.max(0, hours * 3600 + mins * 60 + secs);
}

function pickThumbnailUrl(thumbs: any): string {
  if (!thumbs || typeof thumbs !== 'object') return '';
  return String(
    thumbs.maxres?.url ||
      thumbs.standard?.url ||
      thumbs.high?.url ||
      thumbs.medium?.url ||
      thumbs.default?.url ||
      ''
  ).trim();
}

function cleanVideoTrack(params: {
  videoId: string;
  title: string;
  channelTitle?: string;
  album?: string;
  artwork?: string;
  duration?: number;
}): Track | null {
  const videoId = params.videoId.trim();
  const title = params.title.trim();
  if (!videoId || !title) return null;
  if (title === 'Deleted video' || title === 'Private video') return null;

  let artist = (params.channelTitle || 'YouTube Music').trim();
  let trackTitle = title;
  artist = artist.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube Music';

  // Extract "Artist - Song" formatting when uploaded as a topic or music track
  const dashMatch = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch && (!params.channelTitle || artist.toLowerCase() === 'various artists' || artist === 'YouTube Music')) {
    artist = dashMatch[1].trim();
    trackTitle = dashMatch[2].trim();
  }

  return {
    id: sanitizeId(`ytm_${videoId}`),
    provider: 'youtube',
    title: trackTitle,
    artist,
    album: params.album || 'YouTube Music',
    artwork: params.artwork || '',
    duration: params.duration || 0,
    playbackRef: videoId,
    videoId,
    externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    sourceId: 'youtube_music',
    sourceName: 'YouTube Music',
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
      qualityLabel: 'YouTube Music · Auto-Resolve Audio',
    },
  };
}

async function fetchGoogleUserInfo(accessToken: string): Promise<{
  sub?: string;
  name?: string;
  email?: string;
  picture?: string;
}> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return {};
    const json = (await res.json()) as any;
    return {
      sub: typeof json?.sub === 'string' ? json.sub : undefined,
      name: typeof json?.name === 'string' ? json.name : undefined,
      email: typeof json?.email === 'string' ? json.email : undefined,
      picture: typeof json?.picture === 'string' ? json.picture : undefined,
    };
  } catch {
    return {};
  }
}

async function fetchYouTubeProfilesWithToken(
  accessToken: string,
  fallbackUser?: { name?: string; email?: string; picture?: string }
): Promise<{
  profiles: YouTubeMusicProfile[];
  apiNotice?: string;
  unauthorized?: boolean;
}> {
  const userInfo = await fetchGoogleUserInfo(accessToken);
  const googleName = userInfo.name || fallbackUser?.name || 'YouTube Music User';
  const googleEmail = userInfo.email || fallbackUser?.email;
  const googleAvatar = userInfo.picture || fallbackUser?.picture || '';
  const defaultHandle = googleEmail
    ? `@${googleEmail.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '')}`
    : undefined;

  const profiles: YouTubeMusicProfile[] = [];
  let apiNotice: string | undefined;

  try {
    const channelsRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true&maxResults=25',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (channelsRes.status === 401) {
      return { profiles: [], unauthorized: true };
    }

    if (channelsRes.ok) {
      const data = (await channelsRes.json()) as { items?: any[] };
      const items = Array.isArray(data?.items) ? data.items : [];
      for (let i = 0; i < items.length; i++) {
        const ch = items[i];
        const id = String(ch?.id || '').trim();
        const snippet = ch?.snippet;
        const name = String(snippet?.title || googleName).trim();
        if (!id || !name) continue;
        const rawHandle = String(snippet?.customUrl || '').trim();
        const handle = rawHandle
          ? rawHandle.startsWith('@')
            ? rawHandle
            : `@${rawHandle}`
          : defaultHandle;
        const avatarUrl = pickThumbnailUrl(snippet?.thumbnails) || googleAvatar;

        profiles.push({
          id,
          pageId: id,
          name,
          handle,
          byline: i === 0 ? 'YouTube channel' : 'Linked channel',
          avatarUrl,
          isBrandAccount: i > 0,
          isSelected: i === 0,
        });
      }
    } else {
      const errJson = (await channelsRes.json().catch(() => ({}))) as any;
      const reason = String(errJson?.error?.errors?.[0]?.reason || '').trim();
      if (channelsRes.status === 403 && reason === 'accessNotConfigured') {
        apiNotice =
          'YouTube Data API v3 is not enabled for this Google Cloud project. Enable YouTube Data API v3 to sync playlists and liked music.';
      } else if (channelsRes.status === 403) {
        apiNotice =
          'YouTube Data API access was restricted or permission was not granted for channel sync.';
      }
    }
  } catch {
    apiNotice = 'Unable to reach YouTube Data API profile endpoint.';
  }

  if (profiles.length === 0) {
    profiles.push({
      id: sanitizeId(`ytm_google_${userInfo.sub || googleEmail || 'account'}`),
      name: googleName,
      handle: defaultHandle,
      byline: googleEmail || 'Google account',
      avatarUrl: googleAvatar || undefined,
      isBrandAccount: false,
      isSelected: true,
    });
  }

  return { profiles, apiNotice };
}

async function refreshGoogleOAuthToken(session: YtmSessionRecord): Promise<YtmSessionRecord | null> {
  if (!session.refreshToken || !isGoogleOAuthConfigured()) {
    return null;
  }
  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (!json.access_token) return null;
    session.accessToken = json.access_token;
    if (json.refresh_token) session.refreshToken = json.refresh_token;
    session.expiresAt = Date.now() + Math.max(60, Number(json.expires_in) || 3500) * 1000;
    session.expired = false;
    return session;
  } catch {
    return null;
  }
}

async function getYtmSessionState(
  req: Request
): Promise<{ session: YtmSessionRecord | null; expired: boolean }> {
  const sid = extractYtmSessionId(req);
  if (!sid) return { session: null, expired: false };
  const session = ytmSessions.get(sid);
  if (!session) return { session: null, expired: false };

  const reqOwner = getOwnerKeyFromRequest(req);
  if (session.ownerKey !== reqOwner) {
    return { session: null, expired: false };
  }

  if (session.expired || session.expiresAt <= Date.now() + 30_000) {
    if (session.refreshToken && isGoogleOAuthConfigured()) {
      const refreshed = await refreshGoogleOAuthToken(session);
      if (refreshed) {
        return { session: refreshed, expired: false };
      }
    }
    session.expired = true;
    return { session, expired: true };
  }

  return { session, expired: false };
}

export function createYouTubeOAuthUrl(req: Request): {
  ok: boolean;
  mode: 'google-oauth-pkce' | 'firebase-google-popup';
  url?: string;
  state?: string;
  redirectUri?: string;
  error?: string;
} {
  const platform = req.query.platform === 'android' ? 'android' : 'web';
  const redirectUri =
    platform === 'android' ? 'wavechord://oauth/youtube' : getYouTubeRedirectUri(req);

  if (!isGoogleOAuthConfigured()) {
    return {
      ok: false,
      mode: 'firebase-google-popup',
      redirectUri,
    };
  }

  pruneYtmMaps();
  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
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
      mode: 'google-oauth-pkce',
      error: 'Authentication required. Sign in with your WaveChord account first.',
    };
  }

  pendingYtmStates.set(state, {
    codeVerifier,
    redirectUri,
    origin,
    ownerKey,
    platform,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_YOUTUBE_SCOPES,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'select_account consent',
    state,
  });

  return {
    ok: true,
    mode: 'google-oauth-pkce',
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    state,
    redirectUri,
  };
}

async function exchangeGoogleOAuthCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  ownerKey: string;
  origin?: string;
}): Promise<{
  ok: boolean;
  sessionId?: string;
  activeProfile?: YouTubeMusicProfile | null;
  availableProfiles?: YouTubeMusicProfile[];
  apiNotice?: string;
  origin?: string;
  error?: string;
}> {
  if (!isGoogleOAuthConfigured()) {
    return { ok: false, origin: params.origin, error: 'GOOGLE_CLIENT_ID is not configured.' };
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  const body = new URLSearchParams({
    code: params.code,
    client_id: clientId,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
    grant_type: 'authorization_code',
  });
  if (clientSecret) {
    body.set('client_secret', clientSecret);
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    return {
      ok: false,
      origin: params.origin,
      error: `Google token exchange failed (HTTP ${tokenRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
    };
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenJson.access_token) {
    return { ok: false, origin: params.origin, error: 'Google did not return an access token.' };
  }

  const { profiles, apiNotice } = await fetchYouTubeProfilesWithToken(tokenJson.access_token);
  const sessionId = crypto.randomBytes(24).toString('base64url');
  const expiresInMs = Math.max(60, Number(tokenJson.expires_in) || 3500) * 1000;

  const selectedProfile = profiles.find((p) => p.isSelected) || profiles[0] || null;
  ytmSessions.set(sessionId, {
    sessionId,
    ownerKey: params.ownerKey,
    authMode: 'google-oauth',
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + expiresInMs,
    expired: false,
    availableProfiles: profiles,
    selectedProfileId: selectedProfile?.id,
    apiNotice,
  });

  return {
    ok: true,
    sessionId,
    activeProfile: selectedProfile,
    availableProfiles: profiles,
    apiNotice,
    origin: params.origin,
  };
}

export async function handleYouTubeOAuthCallback(params: {
  code?: string;
  state?: string;
  error?: string;
}): Promise<{
  ok: boolean;
  sessionId?: string;
  activeProfile?: YouTubeMusicProfile | null;
  availableProfiles?: YouTubeMusicProfile[];
  apiNotice?: string;
  origin?: string;
  error?: string;
}> {
  if (params.error) {
    return {
      ok: false,
      error:
        params.error === 'access_denied'
          ? 'Google sign-in was cancelled.'
          : `Google sign-in error: ${params.error}`,
    };
  }

  const state = params.state?.trim() || '';
  const code = params.code?.trim() || '';
  if (!state || !code) {
    return { ok: false, error: 'Missing Google OAuth authorization code or state.' };
  }

  const pending = pendingYtmStates.get(state);
  pendingYtmStates.delete(state);
  if (!pending || pending.expiresAt <= Date.now()) {
    return { ok: false, error: 'Authorization session expired. Please try signing in again.' };
  }

  return exchangeGoogleOAuthCode({
    code,
    codeVerifier: pending.codeVerifier,
    redirectUri: pending.redirectUri,
    ownerKey: pending.ownerKey,
    origin: pending.origin,
  });
}

export async function exchangeAndroidYouTubeCallback(
  req: Request,
  body: { code?: string; state?: string; codeVerifier?: string; redirectUri?: string }
) {
  const code = body.code?.trim() || '';
  const state = body.state?.trim() || '';
  if (!code) {
    return { ok: false, error: 'Missing authorization code.' };
  }

  if (state && pendingYtmStates.has(state)) {
    const pending = pendingYtmStates.get(state)!;
    pendingYtmStates.delete(state);
    if (pending.expiresAt <= Date.now()) {
      return { ok: false, error: 'Google OAuth state expired.' };
    }
    return exchangeGoogleOAuthCode({
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.redirectUri,
      ownerKey: getOwnerKeyFromRequest(req) || pending.ownerKey,
      origin: pending.origin,
    });
  }

  const codeVerifier = body.codeVerifier?.trim() || '';
  const redirectUri = body.redirectUri?.trim() || 'wavechord://oauth/youtube';
  if (!codeVerifier || redirectUri !== 'wavechord://oauth/youtube') {
    return { ok: false, error: 'Invalid Android Google OAuth PKCE exchange request.' };
  }

  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return { ok: false, error: 'Authentication required. Sign in with your WaveChord account first.' };
  }

  return exchangeGoogleOAuthCode({
    code,
    codeVerifier,
    redirectUri,
    ownerKey,
  });
}

export async function createYtmSessionFromGoogleToken(
  req: Request,
  payload: {
    accessToken: string;
    displayName?: string;
    email?: string;
    photoURL?: string;
    expiresIn?: number;
  }
): Promise<{
  ok: boolean;
  sessionId?: string;
  status: YouTubeMusicAccountStatus;
}> {
  pruneYtmMaps();
  const accessToken = payload.accessToken.trim();
  const ownerKey = getOwnerKeyFromRequest(req);
  if (!ownerKey) {
    return {
      ok: false,
      status: {
        connected: false,
        expired: false,
        googleOAuthConfigured: isGoogleOAuthConfigured(),
        authPending: false,
        deviceCode: null,
        activeProfile: null,
        availableProfiles: [],
        supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
        error: 'Authentication required. Sign in with your WaveChord account first.',
      },
    };
  }

  const { profiles, apiNotice, unauthorized } = await fetchYouTubeProfilesWithToken(accessToken, {
    name: payload.displayName,
    email: payload.email,
    picture: payload.photoURL,
  });

  if (unauthorized) {
    return {
      ok: false,
      status: {
        connected: false,
        expired: true,
        googleOAuthConfigured: isGoogleOAuthConfigured(),
        authPending: false,
        deviceCode: null,
        activeProfile: null,
        availableProfiles: [],
        supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
        error: 'Google authorization token was rejected or expired.',
      },
    };
  }

  const sessionId = crypto.randomBytes(24).toString('base64url');
  const selected = profiles.find((p) => p.isSelected) || profiles[0] || null;
  const expiresInMs = Math.max(300, Number(payload.expiresIn) || 3500) * 1000;

  const existingSid = extractYtmSessionId(req);
  if (existingSid) {
    ytmSessions.delete(existingSid);
  }

  ytmSessions.set(sessionId, {
    sessionId,
    ownerKey,
    authMode: 'firebase-google',
    accessToken,
    expiresAt: Date.now() + expiresInMs,
    expired: false,
    availableProfiles: profiles,
    selectedProfileId: selected?.id,
    apiNotice,
  });

  return {
    ok: true,
    sessionId,
    status: {
      connected: true,
      expired: false,
      authMode: 'firebase-google',
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      authPending: false,
      deviceCode: null,
      activeProfile: selected,
      availableProfiles: profiles,
      supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
      premiumVerified: false,
      premiumNotice:
        'Google OAuth does not expose Premium billing entitlement to third-party web apps; playback honors your active YouTube session when supported.',
      apiNotice,
    },
  };
}

export async function getYouTubeMusicAuthStatus(req: Request): Promise<YouTubeMusicAccountStatus> {
  const googleOAuthConfigured = isGoogleOAuthConfigured();
  const { session, expired } = await getYtmSessionState(req);

  if (!session) {
    return {
      connected: false,
      expired: false,
      googleOAuthConfigured,
      authPending: false,
      deviceCode: null,
      activeProfile: null,
      availableProfiles: [],
      supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
    };
  }

  if (expired || session.expired) {
    const fallbackProfile =
      session.availableProfiles.find((p) => p.isSelected) || session.availableProfiles[0] || null;
    return {
      connected: false,
      expired: true,
      authMode: session.authMode,
      googleOAuthConfigured,
      authPending: false,
      deviceCode: null,
      activeProfile: fallbackProfile,
      availableProfiles: session.availableProfiles,
      lastSyncedAt: session.lastSyncedAt,
      supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
      error: 'Your YouTube Music session expired. Sign in again to continue syncing.',
    };
  }

  const activeProfile =
    session.availableProfiles.find((p) => p.isSelected) || session.availableProfiles[0] || null;

  return {
    connected: true,
    expired: false,
    authMode: session.authMode,
    googleOAuthConfigured,
    authPending: false,
    deviceCode: null,
    activeProfile,
    availableProfiles: session.availableProfiles,
    lastSyncedAt: session.lastSyncedAt,
    supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
    premiumVerified: false,
    premiumNotice:
      'Google OAuth does not expose Premium billing entitlement to third-party web apps; playback honors your active YouTube session when supported.',
    apiNotice: session.apiNotice,
  };
}

export async function switchYouTubeMusicProfile(
  req: Request,
  profileId?: string
): Promise<YouTubeMusicAccountStatus> {
  const { session, expired } = await getYtmSessionState(req);
  if (!session || expired) {
    return getYouTubeMusicAuthStatus(req);
  }

  const target = session.availableProfiles.find(
    (p) => p.id === profileId || p.pageId === profileId
  );

  if (target) {
    session.selectedProfileId = target.id;
    session.availableProfiles = session.availableProfiles.map((p) => ({
      ...p,
      isSelected: p.id === target.id,
    }));
  }

  return getYouTubeMusicAuthStatus(req);
}

export async function disconnectYouTubeMusic(req: Request): Promise<YouTubeMusicAccountStatus> {
  const sid = extractYtmSessionId(req);
  if (sid) {
    const session = ytmSessions.get(sid);
    if (!session || session.ownerKey === getOwnerKeyFromRequest(req)) {
      ytmSessions.delete(sid);
    }
  }
  return {
    connected: false,
    expired: false,
    googleOAuthConfigured: isGoogleOAuthConfigured(),
    authPending: false,
    deviceCode: null,
    activeProfile: null,
    availableProfiles: [],
    supportedQualityLabel: 'High (256 kbps AAC / 160 kbps Opus)',
  };
}

async function fetchYouTubeVideoDetails(
  videoIds: string[],
  accessToken: string
): Promise<Map<string, { duration: number; artwork?: string }>> {
  const map = new Map<string, { duration: number; artwork?: string }>();
  const uniqueIds = Array.from(new Set(videoIds)).slice(0, 50);
  if (uniqueIds.length === 0) return map;
  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
        uniqueIds.join(',')
      )}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return map;
    const json = (await res.json()) as { items?: any[] };
    for (const item of json?.items || []) {
      const id = String(item?.id || '').trim();
      if (!id) continue;
      map.set(id, {
        duration: parseIsoDurationSeconds(item?.contentDetails?.duration),
        artwork: pickThumbnailUrl(item?.snippet?.thumbnails) || undefined,
      });
    }
  } catch {
    // Non-fatal duration enrichment
  }
  return map;
}

export async function syncYouTubeMusicLibrary(req: Request): Promise<{
  ok: boolean;
  expired?: boolean;
  library?: YouTubeMusicLibrarySync;
  error?: string;
}> {
  const { session, expired } = await getYtmSessionState(req);
  if (!session || expired) {
    return {
      ok: false,
      expired: Boolean(expired),
      error: expired
        ? 'Your YouTube Music session expired. Sign in again to refresh your library.'
        : 'Sign in to YouTube Music to synchronize your library.',
    };
  }

  const activeProfile =
    session.availableProfiles.find((p) => p.isSelected) || session.availableProfiles[0] || null;
  const likedTracks: Track[] = [];
  const playlists: YouTubeMusicLibrarySync['playlists'] = [];
  const followedArtists: ArtistSummary[] = [];
  const recommendations: Track[] = [];
  const mixes: YouTubeMusicLibrarySync['mixes'] = [];
  const notices: string[] = [];

  // 1. Authorized YouTube Playlists (mine=true)
  try {
    const plRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=25',
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    if (plRes.status === 401) {
      session.expired = true;
      return { ok: false, expired: true, error: 'YouTube Music session expired.' };
    }
    if (plRes.ok) {
      const plJson = (await plRes.json()) as { items?: any[] };
      const rawPlaylists = Array.isArray(plJson?.items) ? plJson.items : [];
      const seenPl = new Set<string>();

      for (const pl of rawPlaylists) {
        const playlistId = String(pl?.id || '').trim();
        const title = String(pl?.snippet?.title || '').trim();
        if (!playlistId || !title || seenPl.has(playlistId)) continue;
        seenPl.add(playlistId);
        const itemCount = Number(pl?.contentDetails?.itemCount || 0);
        playlists.push({
          id: sanitizeId(`ytm_lib_pl_${playlistId}`),
          playlistId,
          title,
          subtitle: `YouTube Music · ${itemCount} ${itemCount === 1 ? 'track' : 'tracks'}`,
          artwork: pickThumbnailUrl(pl?.snippet?.thumbnails),
          tracks: [],
        });
      }

      // Fetch tracks for top 8 playlists via YouTube Data API v3, falling back to Innertube playlist read
      const toHydrate = playlists.slice(0, 8);
      await Promise.allSettled(
        toHydrate.map(async (pl) => {
          try {
            const itemsRes = await fetch(
              `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(
                pl.playlistId
              )}&maxResults=25`,
              { headers: { Authorization: `Bearer ${session.accessToken}` } }
            );
            if (itemsRes.ok) {
              const itemsJson = (await itemsRes.json()) as { items?: any[] };
              const rows = Array.isArray(itemsJson?.items) ? itemsJson.items : [];
              const seenVid = new Set<string>();
              const tracks: Track[] = [];
              for (const row of rows) {
                const vid = String(
                  row?.contentDetails?.videoId || row?.snippet?.resourceId?.videoId || ''
                ).trim();
                if (!vid || seenVid.has(vid)) continue;
                seenVid.add(vid);
                const mapped = cleanVideoTrack({
                  videoId: vid,
                  title: String(row?.snippet?.title || ''),
                  channelTitle: String(row?.snippet?.videoOwnerChannelTitle || ''),
                  album: pl.title,
                  artwork: pickThumbnailUrl(row?.snippet?.thumbnails) || pl.artwork,
                });
                if (mapped) tracks.push(mapped);
              }
              if (tracks.length > 0) {
                pl.tracks = tracks;
                if (!pl.artwork && tracks[0]?.artwork) pl.artwork = tracks[0].artwork;
                return;
              }
            }
            const innertubePl = await getInnertubePlaylistTracks(pl.playlistId, 25).catch(() => null);
            if (innertubePl?.tracks?.length) {
              pl.tracks = innertubePl.tracks;
              if (!pl.artwork) pl.artwork = innertubePl.artwork;
            }
          } catch {
            // Skip single playlist failure
          }
        })
      );
    } else if (plRes.status === 403) {
      const errJson = (await plRes.json().catch(() => ({}))) as any;
      const reason = String(errJson?.error?.errors?.[0]?.reason || '');
      if (reason === 'accessNotConfigured') {
        notices.push('YouTube Data API v3 is not enabled on this Google Cloud project.');
      } else {
        notices.push('Playlist read permission was denied by Google.');
      }
    }
  } catch {
    notices.push('Could not sync YouTube playlists right now.');
  }

  // 2. Authorized Liked Music / Videos (myRating=like)
  try {
    const likedRes = await fetch(
      'https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&myRating=like&maxResults=35',
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    if (likedRes.status === 401) {
      session.expired = true;
      return { ok: false, expired: true, error: 'YouTube Music session expired.' };
    }
    if (likedRes.ok) {
      const likedJson = (await likedRes.json()) as { items?: any[] };
      const rows = Array.isArray(likedJson?.items) ? likedJson.items : [];
      const seenVid = new Set<string>();
      for (const row of rows) {
        const vid = String(row?.id || '').trim();
        if (!vid || seenVid.has(vid)) continue;
        seenVid.add(vid);
        const categoryId = String(row?.snippet?.categoryId || '');
        const title = String(row?.snippet?.title || '');
        // Prefer Music category (10) or Topic/music-formatted items if clearly music, otherwise include liked items cleanly
        const isLikelyMusic =
          categoryId === '10' ||
          /- topic$/i.test(String(row?.snippet?.channelTitle || '')) ||
          /\b(official|audio|music|song|lyrics|remix|mix|feat|ft\.?)\b/i.test(title) ||
          likedTracks.length < 15;
        if (!isLikelyMusic) continue;

        const mapped = cleanVideoTrack({
          videoId: vid,
          title,
          channelTitle: String(row?.snippet?.channelTitle || ''),
          album: 'Liked Music',
          artwork: pickThumbnailUrl(row?.snippet?.thumbnails),
          duration: parseIsoDurationSeconds(row?.contentDetails?.duration),
        });
        if (mapped) likedTracks.push(mapped);
      }
    }
  } catch {
    // Non-fatal
  }

  // Enrich playlist track durations cleanly where missing
  const playlistVideoIds = playlists
    .flatMap((p) => p.tracks || [])
    .filter((t) => t.videoId && !t.duration)
    .map((t) => t.videoId!)
    .slice(0, 50);
  if (playlistVideoIds.length > 0) {
    const metaMap = await fetchYouTubeVideoDetails(playlistVideoIds, session.accessToken);
    for (const pl of playlists) {
      if (!pl.tracks) continue;
      pl.tracks = pl.tracks.map((tr) => {
        const meta = tr.videoId ? metaMap.get(tr.videoId) : undefined;
        return meta
          ? {
              ...tr,
              duration: meta.duration || tr.duration,
              artwork: tr.artwork || meta.artwork || '',
            }
          : tr;
      });
    }
  }

  // 3. Subscribed Creators / Artists (mine=true)
  try {
    const subRes = await fetch(
      'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=25',
      { headers: { Authorization: `Bearer ${session.accessToken}` } }
    );
    if (subRes.ok) {
      const subJson = (await subRes.json()) as { items?: any[] };
      const rows = Array.isArray(subJson?.items) ? subJson.items : [];
      const seenArt = new Set<string>();
      for (const row of rows) {
        const chId = String(row?.snippet?.resourceId?.channelId || '').trim();
        const name = String(row?.snippet?.title || '').replace(/\s*-\s*Topic$/i, '').trim();
        if (!name || seenArt.has(name.toLowerCase())) continue;
        seenArt.add(name.toLowerCase());
        followedArtists.push({
          id: sanitizeId(`ytm_art_${chId || name}`),
          provider: 'youtube',
          name,
          artwork: pickThumbnailUrl(row?.snippet?.thumbnails),
        });
      }
    }
  } catch {
    // Non-fatal
  }

  // 4. Generate Up Next personalized recommendations & mixes from synced seed tracks
  const seedCandidates = [
    ...likedTracks.slice(0, 2),
    ...playlists.flatMap((p) => p.tracks || []).slice(0, 2),
  ].filter((t) => Boolean(t.videoId));

  const seenSeeds = new Set<string>();
  const uniqueSeedTracks = seedCandidates.filter((t) => {
    if (!t.videoId || seenSeeds.has(t.videoId)) return false;
    seenSeeds.add(t.videoId);
    return true;
  });

  if (uniqueSeedTracks.length > 0) {
    const upNextResults = await Promise.allSettled(
      uniqueSeedTracks.slice(0, 2).map((seed) => getInnertubeUpNextTracks(seed.videoId!, 14))
    );
    const seenRecIds = new Set<string>(likedTracks.map((t) => t.id));
    upNextResults.forEach((r, idx) => {
      if (r.status !== 'fulfilled' || r.value.length === 0) return;
      const seed = uniqueSeedTracks[idx];
      const tracks = r.value.filter((t: Track) => t.videoId !== seed.videoId);
      if (tracks.length > 0) {
        mixes.push({
          id: sanitizeId(`ytm_personal_mix_${seed.videoId}`),
          title: `${seed.artist} Mix`,
          subtitle: `Based on ${seed.title}`,
          artwork: tracks[0]?.artwork || seed.artwork,
          tracks: [seed, ...tracks.slice(0, 12)],
        });
        for (const tr of tracks) {
          if (!seenRecIds.has(tr.id) && recommendations.length < 24) {
            seenRecIds.add(tr.id);
            recommendations.push(tr);
          }
        }
      }
    });
  }

  const syncedAt = Date.now();
  session.lastSyncedAt = syncedAt;
  const combinedNotice = notices.length > 0 ? notices.join(' · ') : session.apiNotice;
  session.apiNotice = combinedNotice;

  return {
    ok: true,
    library: {
      syncedAt,
      activeProfile,
      likedTracks,
      playlists,
      savedAlbums: [],
      followedArtists: filterGenuineMusicArtists(followedArtists, likedTracks),
      historyTracks: [],
      recommendations,
      mixes,
      apiNotice: combinedNotice,
    },
  };
}

export function renderYouTubeCallbackHtml(payload: {
  ok: boolean;
  sessionId?: string;
  activeProfile?: YouTubeMusicProfile | null;
  availableProfiles?: YouTubeMusicProfile[];
  apiNotice?: string;
  origin?: string;
  error?: string;
}): string {
  const safeJson = JSON.stringify({
    type: payload.ok ? 'YTMUSIC_AUTH_SUCCESS' : 'YTMUSIC_AUTH_ERROR',
    sessionToken: payload.sessionId || null,
    activeProfile: payload.activeProfile || null,
    availableProfiles: payload.availableProfiles || [],
    apiNotice: payload.apiNotice || null,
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
    ? '/?ytmusic_auth=ok'
    : `/?ytmusic_auth=error&message=${encodeURIComponent(payload.error || 'YouTube Music sign-in cancelled')}`;

  const safeTitle = payload.ok ? 'YouTube Music Connected' : 'YouTube Music Sign-In';
  const safeMsg = (payload.ok
    ? 'Returning to WaveChord...'
    : payload.error || 'Could not complete YouTube Music sign-in.'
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
