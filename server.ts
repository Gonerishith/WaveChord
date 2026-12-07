import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { runWaveChordAiDiscovery } from './server/ai.ts';
import { lookupMultiProviderLyrics } from './server/lyrics.ts';
import { DEFAULT_LYRICS_PROVIDER_ORDER } from './src/lib/lyricsProviders.ts';
import type { LyricsProviderId } from './src/types/music.ts';
import {
  buildHomeFeed,
  getAlbumDetails,
  getArtistDetails,
  getProviderStatuses,
  isAllowedDownloadUrl,
  searchAllProviders,
} from './server/providers.ts';
import {
  getSourceRegistryDescriptors,
  resolvePlaybackAcrossSources,
  testWebDavConnection,
  validateAddonManifest,
} from './server/audioSources.ts';
import { resolveStreamTicket, safeFetch } from './server/netSecurity.ts';
import { getInnertubeUpNextTracks } from './server/innertube.ts';
import {
  getExploreCategories,
  getExploreCategoryDetail,
  getExplorePlaylistDetail,
} from './server/explore.ts';
import {
  createSpotifyAuthUrl,
  disconnectSpotifySession,
  getSpotifyConnectionStatus,
  getSpotifyPlaylistTracks,
  getSpotifyPlaylists,
  getSpotifySessionFromRequest,
  handleSpotifyCallback,
  renderSpotifyCallbackHtml,
  searchSpotifyTracks,
} from './server/spotify.ts';
import type { AudioQualityPreference, CustomAddonConfig, WebDavSourceConfig } from './src/types/music.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  app.use('/api', apiLimiter);

  // Health & Provider Status (boolean config flags only — never exposes secret values)
  app.get('/api/providers/status', (_req, res) => {
    res.json({
      providers: getProviderStatuses(),
      timestamp: Date.now(),
    });
  });

  // Personalized Home Discovery Feed
  app.get('/api/home', async (req, res) => {
    try {
      const langsParam = typeof req.query.languages === 'string' ? req.query.languages : '';
      const languages = langsParam
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 40)
        .slice(0, 10);
      const explicitFilter = req.query.explicitFilter === 'true';

      const feed = await buildHomeFeed({ languages, explicitFilter });
      res.json(feed);
    } catch (err) {
      console.error('[GET /api/home] Error:', err);
      res.status(502).json({
        error: 'Unable to fetch discovery feeds from music providers right now.',
      });
    }
  });

  // Real-Time Multi-Provider Search
  app.get('/api/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q || q.length > 120) {
        res.status(400).json({ error: 'Provide a search query between 1 and 120 characters.' });
        return;
      }

      const allowedFilters = new Set(['all', 'songs', 'artists', 'albums', 'videos', 'playlists', 'genres', 'languages']);
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const filter = allowedFilters.has(rawFilter) ? rawFilter : 'all';
      const language = typeof req.query.language === 'string' ? req.query.language.slice(0, 40) : undefined;
      const explicitFilter = req.query.explicitFilter === 'true';

      const results = await searchAllProviders({
        query: q,
        filter,
        language,
        explicitFilter,
      });

      const spotifySession = await getSpotifySessionFromRequest(req).catch(() => null);
      if (spotifySession && (filter === 'all' || filter === 'songs')) {
        const spTracks = await searchSpotifyTracks(
          q,
          spotifySession.accessToken,
          spotifySession.profile.isPremium,
          6
        ).catch(() => []);
        if (spTracks.length > 0) {
          const existingKeys = new Set(
            results.tracks.map((t) => `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`)
          );
          const uniqueSp = spTracks.filter(
            (t) => !existingKeys.has(`${t.title.toLowerCase()}::${t.artist.toLowerCase()}`)
          );
          results.tracks = [...results.tracks, ...uniqueSp];
        }
      }

      res.json(results);
    } catch (err) {
      console.error('[GET /api/search] Error:', err);
      res.status(502).json({ error: 'Search providers failed to respond. Please try again.' });
    }
  });

  // YouTube Music Innertube Up Next Radio Endpoint
  app.get('/api/radio/upnext', async (req, res) => {
    try {
      const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim().slice(0, 32) : '';
      if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        res.status(400).json({ error: 'Valid seed videoId is required for Up Next radio.' });
        return;
      }
      const tracks = await getInnertubeUpNextTracks(videoId);
      res.json({ tracks });
    } catch (err) {
      console.error('[GET /api/radio/upnext] Error:', err);
      res.status(502).json({ error: 'Unable to load YouTube Music radio queue right now.' });
    }
  });

  // BitChord-inspired Explore Categories & Category Detail Endpoints
  app.get('/api/explore/categories', async (_req, res) => {
    try {
      const categories = await getExploreCategories();
      res.json({ categories });
    } catch (err) {
      console.error('[GET /api/explore/categories] Error:', err);
      res.status(502).json({ error: 'Unable to load Explore categories right now.' });
    }
  });

  app.get('/api/explore/category', async (req, res) => {
    try {
      const id = typeof req.query.id === 'string' ? req.query.id.trim().slice(0, 80) : undefined;
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 80) : undefined;
      const query = typeof req.query.query === 'string' ? req.query.query.trim().slice(0, 120) : undefined;
      const color = typeof req.query.color === 'string' ? req.query.color.trim().slice(0, 20) : undefined;
      const artwork = typeof req.query.artwork === 'string' ? req.query.artwork.trim().slice(0, 500) : undefined;
      const browseId = typeof req.query.browseId === 'string' ? req.query.browseId.trim().slice(0, 80) : undefined;
      const params = typeof req.query.params === 'string' ? req.query.params.trim().slice(0, 120) : undefined;
      const languageHint = typeof req.query.language === 'string' ? req.query.language.trim().slice(0, 40) : undefined;
      const explicitFilter = req.query.explicitFilter === 'true';

      if (!id && !title && !query) {
        res.status(400).json({ error: 'Category id, title, or query is required.' });
        return;
      }

      const detail = await getExploreCategoryDetail({
        id,
        title,
        query,
        color,
        artwork,
        browseId,
        params,
        languageHint,
        explicitFilter,
      });
      res.json(detail);
    } catch (err) {
      console.error('[GET /api/explore/category] Error:', err);
      res.status(502).json({ error: 'Unable to load category playlists and songs right now.' });
    }
  });

  app.get('/api/explore/playlist', async (req, res) => {
    try {
      const provider = req.query.provider === 'saavn' ? 'saavn' : 'youtube';
      const playlistId = typeof req.query.playlistId === 'string' ? req.query.playlistId.trim().slice(0, 120) : '';
      if (!playlistId) {
        res.status(400).json({ error: 'Playlist ID is required.' });
        return;
      }
      const data = await getExplorePlaylistDetail({ provider, playlistId });
      if (!data) {
        res.status(404).json({ error: 'Playlist tracks unavailable.' });
        return;
      }
      res.json(data);
    } catch (err) {
      console.error('[GET /api/explore/playlist] Error:', err);
      res.status(502).json({ error: 'Unable to load playlist tracks right now.' });
    }
  });

  // Optional Official Spotify OAuth & API Endpoints
  app.get('/api/spotify/status', async (req, res) => {
    try {
      const status = await getSpotifyConnectionStatus(req);
      res.json(status);
    } catch (err) {
      console.error('[GET /api/spotify/status] Error:', err);
      res.status(502).json({
        configured: false,
        connected: false,
        profile: null,
        isPremium: false,
        requiresPremiumForPlayback: true,
        reason: 'Unable to check Spotify status.',
      });
    }
  });

  app.get('/api/spotify/auth/url', (req, res) => {
    const authData = createSpotifyAuthUrl(req);
    if (!authData.ok) {
      res.status(400).json(authData);
      return;
    }
    res.json(authData);
  });

  const spotifyCallbackHandler = async (req: express.Request, res: express.Response) => {
    try {
      const result = await handleSpotifyCallback({
        code: typeof req.query.code === 'string' ? req.query.code : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        error: typeof req.query.error === 'string' ? req.query.error : undefined,
      });

      if (result.ok && result.sessionId) {
        const isHttps =
          req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
        const cookieParts = [
          `wc_spotify_session=${encodeURIComponent(result.sessionId)}`,
          'Path=/',
          'HttpOnly',
          'Max-Age=2592000',
        ];
        if (isHttps) {
          cookieParts.push('SameSite=None', 'Secure', 'Partitioned');
        } else {
          cookieParts.push('SameSite=Lax');
        }
        res.setHeader('Set-Cookie', cookieParts.join('; '));
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(result.ok ? 200 : 400).send(renderSpotifyCallbackHtml(result));
    } catch (err) {
      console.error('[GET /auth/spotify/callback] Error:', err);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(500).send(
        renderSpotifyCallbackHtml({
          ok: false,
          error: 'Spotify login failed due to an unexpected server error.',
        })
      );
    }
  };

  app.get('/auth/spotify/callback', spotifyCallbackHandler);
  app.get('/auth/spotify/callback/', spotifyCallbackHandler);

  app.post('/api/spotify/disconnect', (req, res) => {
    disconnectSpotifySession(req);
    const isHttps =
      req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
    const cookieParts = ['wc_spotify_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
    if (isHttps) cookieParts.push('SameSite=None', 'Secure', 'Partitioned');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
    res.json({ ok: true });
  });

  app.get('/api/spotify/token', async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    if (!session.profile.isPremium) {
      res.status(403).json({
        error: 'Spotify Premium is required for official Web Playback SDK audio playback.',
        code: 'SPOTIFY_PREMIUM_REQUIRED',
      });
      return;
    }
    res.json({
      accessToken: session.accessToken,
      expiresAt: session.expiresAt,
      isPremium: session.profile.isPremium,
    });
  });

  app.get('/api/spotify/search', async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    const tracks = await searchSpotifyTracks(q, session.accessToken, session.profile.isPremium, 12);
    res.json({ tracks });
  });

  app.get('/api/spotify/playlists', async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    try {
      const playlists = await getSpotifyPlaylists(session.accessToken, session.profile.isPremium);
      res.json({ playlists });
    } catch {
      res.status(502).json({ error: 'Unable to fetch Spotify playlists right now.' });
    }
  });

  app.get('/api/spotify/playlists/:id', async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    try {
      const tracks = await getSpotifyPlaylistTracks(
        req.params.id,
        session.accessToken,
        session.profile.isPremium
      );
      res.json({ tracks });
    } catch {
      res.status(502).json({ error: 'Unable to fetch Spotify playlist tracks right now.' });
    }
  });

  // Audio Source Registry & Live Health Checks (BitChord Multi-Source Architecture)
  app.post('/api/sources/registry', async (req, res) => {
    try {
      const body = req.body || {};
      const sourceOrder = Array.isArray(body.sourceOrder)
        ? body.sourceOrder.filter((s: unknown): s is string => typeof s === 'string').slice(0, 30)
        : undefined;
      const disabledSources = Array.isArray(body.disabledSources)
        ? body.disabledSources.filter((s: unknown): s is string => typeof s === 'string').slice(0, 30)
        : undefined;
      const customAddons = Array.isArray(body.customAddons)
        ? (body.customAddons as CustomAddonConfig[]).slice(0, 12)
        : [];
      const webdavSources = Array.isArray(body.webdavSources)
        ? (body.webdavSources as WebDavSourceConfig[]).slice(0, 6)
        : [];
      const refresh = Boolean(body.refresh);
      const localTrackCount = typeof body.localTrackCount === 'number' ? Math.max(0, Math.floor(body.localTrackCount)) : 0;
      const spotifySession = await getSpotifySessionFromRequest(req).catch(() => null);

      const sources = await getSourceRegistryDescriptors({
        sourceOrder,
        disabledSources,
        customAddons,
        webdavSources,
        refresh,
        localTrackCount,
        spotifySession,
      });
      res.json({ sources, timestamp: Date.now() });
    } catch (err) {
      console.error('[POST /api/sources/registry] Error:', err);
      res.status(502).json({ error: 'Unable to load audio source registry.' });
    }
  });

  // Validate Custom BitChord-Compatible Audio Addon Manifest (SSRF-Protected)
  app.post('/api/sources/addons/validate', async (req, res) => {
    try {
      const body = req.body || {};
      const url = typeof body.url === 'string' ? body.url.trim().slice(0, 1024) : '';
      const authToken = typeof body.authToken === 'string' ? body.authToken.trim().slice(0, 512) : undefined;
      const authHeaderName =
        typeof body.authHeaderName === 'string' ? body.authHeaderName.trim().slice(0, 64) : undefined;

      if (!url) {
        res.status(400).json({ ok: false, health: 'invalid_manifest', message: 'Addon URL is required.' });
        return;
      }

      const result = await validateAddonManifest({ url, authToken, authHeaderName });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('[POST /api/sources/addons/validate] Error:', err);
      res.status(502).json({
        ok: false,
        health: 'unavailable',
        message: 'Unable to validate addon manifest right now.',
      });
    }
  });

  // Test Personal WebDAV Music Collection Connection (SSRF-Protected)
  app.post('/api/sources/webdav/test', async (req, res) => {
    try {
      const body = req.body || {};
      const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim().slice(0, 1024) : '';
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : 'WebDAV Music';
      const musicPath = typeof body.musicPath === 'string' ? body.musicPath.trim().slice(0, 240) : '';
      const username = typeof body.username === 'string' ? body.username.trim().slice(0, 128) : undefined;
      const password = typeof body.password === 'string' ? body.password.slice(0, 256) : undefined;

      if (!baseUrl) {
        res.status(400).json({ ok: false, health: 'invalid_manifest', message: 'WebDAV server URL is required.' });
        return;
      }

      const result = await testWebDavConnection({
        id: 'test',
        name,
        baseUrl,
        musicPath,
        username,
        password,
        allowDownloads: true,
        addedAt: Date.now(),
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('[POST /api/sources/webdav/test] Error:', err);
      res.status(502).json({
        ok: false,
        health: 'unavailable',
        message: 'Unable to test WebDAV connection right now.',
      });
    }
  });

  // Multi-Source Audio Playback Resolver (POST with source order, addons, WebDAV, failover exclusions)
  app.post('/api/playback/resolve', async (req, res) => {
    try {
      const body = req.body || {};
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
      const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 200) : '';
      if (!title || !artist) {
        res.status(400).json({ error: 'Track title and artist are required.' });
        return;
      }

      const allowedQualities = new Set<AudioQualityPreference>(['standard', 'high', 'lossless']);
      const preferredQuality: AudioQualityPreference = allowedQualities.has(body.preferredQuality)
        ? body.preferredQuality
        : 'high';

      const spotifySession = await getSpotifySessionFromRequest(req).catch(() => null);

      const payload = await resolvePlaybackAcrossSources({
        title,
        artist,
        album: typeof body.album === 'string' ? body.album.trim().slice(0, 200) : undefined,
        duration: typeof body.duration === 'number' && Number.isFinite(body.duration) ? body.duration : undefined,
        releaseYear: typeof body.releaseYear === 'string' ? body.releaseYear.trim().slice(0, 10) : undefined,
        isrc: typeof body.isrc === 'string' ? body.isrc.trim().slice(0, 24) : undefined,
        language: typeof body.language === 'string' ? body.language.trim().slice(0, 40) : undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId.trim().slice(0, 32) : undefined,
        preferredQuality,
        sourceOrder: Array.isArray(body.sourceOrder)
          ? body.sourceOrder.filter((s: unknown): s is string => typeof s === 'string').slice(0, 30)
          : undefined,
        disabledSources: Array.isArray(body.disabledSources)
          ? body.disabledSources.filter((s: unknown): s is string => typeof s === 'string').slice(0, 30)
          : undefined,
        excludeSourceIds: Array.isArray(body.excludeSourceIds)
          ? body.excludeSourceIds.filter((s: unknown): s is string => typeof s === 'string').slice(0, 20)
          : undefined,
        customAddons: Array.isArray(body.customAddons)
          ? (body.customAddons as CustomAddonConfig[]).slice(0, 12)
          : [],
        webdavSources: Array.isArray(body.webdavSources)
          ? (body.webdavSources as WebDavSourceConfig[]).slice(0, 6)
          : [],
        sourceConfigs:
          body.sourceConfigs && typeof body.sourceConfigs === 'object' ? body.sourceConfigs : undefined,
        spotifySession,
      });

      res.json(payload);
    } catch (err) {
      console.error('[POST /api/playback/resolve] Error:', err);
      res.status(502).json({
        resolved: false,
        sourceType: 'unavailable',
        track: null,
        attempts: [],
        reason: 'Playback resolver temporarily unavailable.',
      });
    }
  });

  // Backwards-compatible GET Playback Source Resolver
  app.get('/api/playback/resolve', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';
      const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 200) : undefined;
      const language = typeof req.query.language === 'string' ? req.query.language.trim().slice(0, 40) : undefined;
      const duration = req.query.duration ? Number(req.query.duration) : undefined;
      const isrc = typeof req.query.isrc === 'string' ? req.query.isrc.trim().slice(0, 24) : undefined;
      const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim().slice(0, 32) : undefined;

      if (!title || !artist) {
        res.status(400).json({ error: 'Track title and artist are required.' });
        return;
      }

      const spotifySession = await getSpotifySessionFromRequest(req).catch(() => null);
      const payload = await resolvePlaybackAcrossSources({
        title,
        artist,
        album,
        duration,
        language,
        isrc,
        videoId,
        spotifySession,
      });
      res.json(payload);
    } catch (err) {
      console.error('[GET /api/playback/resolve] Error:', err);
      res.status(502).json({
        resolved: false,
        sourceType: 'unavailable',
        track: null,
        reason: 'Playback resolver temporarily unavailable.',
      });
    }
  });

  // SSRF-Protected HTTP Range Streaming Proxy for User-Configured Addons & WebDAV (Ephemeral Ticket Auth)
  app.get('/api/sources/stream-proxy', async (req, res) => {
    try {
      const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
      const entry = resolveStreamTicket(ticket);
      if (!entry) {
        res.status(403).json({ error: 'Stream ticket is invalid or expired.' });
        return;
      }

      const upstreamHeaders: Record<string, string> = {
        ...entry.headers,
      };
      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
        upstreamHeaders.Range = rangeHeader.trim();
      }

      const upstream = await safeFetch(entry.targetUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        timeoutMs: 18000,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status === 401 || upstream.status === 403 ? 401 : 502).json({
          error: `Upstream audio source returned HTTP ${upstream.status}.`,
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'private, no-store');

      if (!upstream.body) {
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      req.on('close', () => {
        reader.cancel().catch(() => {});
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          res.end();
          break;
        }
        if (value) {
          const ok = res.write(Buffer.from(value));
          if (!ok) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
      }
    } catch (err) {
      console.error('[GET /api/sources/stream-proxy] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to stream audio from configured source.' });
      } else {
        res.end();
      }
    }
  });

  // Synchronized Lyrics Lookup (BitChord Multi-Provider Engine)
  app.get('/api/lyrics', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';
      const album = typeof req.query.album === 'string' ? req.query.album.trim().slice(0, 200) : undefined;
      const duration = req.query.duration ? Number(req.query.duration) : undefined;
      const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim().slice(0, 40) : undefined;
      const isrc = typeof req.query.isrc === 'string' ? req.query.isrc.trim().slice(0, 24) : undefined;

      const validProviderIds = new Set<string>(DEFAULT_LYRICS_PROVIDER_ORDER);
      const rawSource = typeof req.query.source === 'string' ? req.query.source.trim() : 'auto';
      const source: 'auto' | LyricsProviderId =
        rawSource !== 'auto' && validProviderIds.has(rawSource)
          ? (rawSource as LyricsProviderId)
          : 'auto';

      const orderParam = typeof req.query.order === 'string' ? req.query.order : '';
      const order = orderParam
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is LyricsProviderId => validProviderIds.has(s));

      const disabledParam = typeof req.query.disabled === 'string' ? req.query.disabled : '';
      const disabled = disabledParam
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is LyricsProviderId => validProviderIds.has(s));

      const autoSelect = req.query.auto !== 'false';

      if (!title || !artist) {
        res.status(400).json({ error: 'Track title and artist are required for lyrics lookup.' });
        return;
      }

      const payload = await lookupMultiProviderLyrics({
        title,
        artist,
        album,
        duration,
        videoId,
        isrc,
        source,
        order: order.length > 0 ? order : undefined,
        disabled,
        autoSelect,
      });
      res.json(payload);
    } catch (err) {
      console.error('[GET /api/lyrics] Error:', err);
      res.status(502).json({
        status: 'unavailable',
        source: 'none',
        lines: [],
        message: 'Lyrics service is temporarily unavailable.',
      });
    }
  });

  // Album Details Endpoint
  app.get('/api/album', async (req, res) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
      const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : undefined;
      if (!title) {
        res.status(400).json({ error: 'Album title is required.' });
        return;
      }
      const data = await getAlbumDetails(title, artist);
      res.json(data);
    } catch (err) {
      console.error('[GET /api/album] Error:', err);
      res.status(502).json({ error: 'Unable to fetch album details.' });
    }
  });

  // Artist Details Endpoint
  app.get('/api/artist', async (req, res) => {
    try {
      const name = typeof req.query.name === 'string' ? req.query.name.trim().slice(0, 200) : '';
      if (!name) {
        res.status(400).json({ error: 'Artist name is required.' });
        return;
      }
      const data = await getArtistDetails(name);
      res.json(data);
    } catch (err) {
      console.error('[GET /api/artist] Error:', err);
      res.status(502).json({ error: 'Unable to fetch artist profile.' });
    }
  });

  // WaveChord AI — Gemini Discovery Intent Resolution
  app.post('/api/ai/discover', async (req, res) => {
    try {
      const body = req.body || {};
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt || prompt.length < 2 || prompt.length > 400) {
        res.status(400).json({ error: 'Please enter a music discovery request between 2 and 400 characters.' });
        return;
      }

      const preferredLanguages = Array.isArray(body.preferredLanguages)
        ? body.preferredLanguages.filter((s: unknown) => typeof s === 'string').slice(0, 8)
        : [];
      const recentArtists = Array.isArray(body.recentArtists)
        ? body.recentArtists.filter((s: unknown) => typeof s === 'string').slice(0, 10)
        : [];
      const likedTitles = Array.isArray(body.likedTitles)
        ? body.likedTitles.filter((s: unknown) => typeof s === 'string').slice(0, 10)
        : [];
      const explicitFilter = Boolean(body.explicitFilter);

      const discovery = await runWaveChordAiDiscovery({
        prompt,
        preferredLanguages,
        recentArtists,
        likedTitles,
        explicitFilter,
      });
      res.json(discovery);
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'GEMINI_NOT_CONFIGURED') {
        res.status(503).json({
          error: 'WaveChord AI is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to enable AI discovery.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
        return;
      }
      console.error('[POST /api/ai/discover] Error:', err);
      res.status(502).json({
        error: 'WaveChord AI could not complete your request right now. Please try again in a moment.',
      });
    }
  });

  // SSRF-Protected Proxy for Explicitly Downloadable Licensed Audio (Audius / Jamendo)
  app.get('/api/offline/download', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || !isAllowedDownloadUrl(rawUrl)) {
        res.status(403).json({ error: 'Offline download is only permitted for explicitly licensed Audius or Jamendo audio streams.' });
        return;
      }

      const upstream = await safeFetch(rawUrl, {
        headers: { 'User-Agent': 'WaveChord/1.0' },
        timeoutMs: 18000,
      });

      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Unable to fetch licensed audio stream for offline storage.' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentLength = upstream.headers.get('content-length');
      res.setHeader('Content-Type', contentType);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const reader = upstream.body.getReader();
      const pump = async (): Promise<void> => {
        const { done, value } = await reader.read();
        if (done) {
          res.end();
          return;
        }
        res.write(Buffer.from(value));
        await pump();
      };
      await pump();
    } catch (err) {
      console.error('[GET /api/offline/download] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Download interrupted.' });
      } else {
        res.end();
      }
    }
  });

  // Mount Vite Dev Middleware in Development or Serve Static Dist in Production
  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`WaveChord server running on http://0.0.0.0:${PORT}`);
    // Pre-warm Explore categories catalog in background so Explore opens instantaneously
    void getExploreCategories().catch(() => {});
  });
}

startServer().catch((err) => {
  console.error('Failed to start WaveChord server:', err);
  process.exit(1);
});
