import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { runWaveChordAiDiscovery } from './server/ai.ts';
import { lookupMultiProviderLyrics } from './server/lyrics.ts';
import { DEFAULT_LYRICS_PROVIDER_ORDER } from './src/lib/lyricsProviders.ts';
import type { LyricsProviderId } from './src/types/music.ts';
import {
  buildHomeFeed,
  decryptSaavnMediaUrl,
  getAlbumDetails,
  getArtistDetails,
  getProviderStatuses,
  isAllowedDownloadUrl,
  searchAllProviders,
} from './server/providers.ts';
import {
  getSourceRegistryDescriptors,
  resolvePlaybackAcrossSources,
  testSmbGatewayConnection,
  testWebDavConnection,
  validateAddonManifest,
} from './server/audioSources.ts';
import { registerStreamTicket, resolveStreamTicket, safeFetch } from './server/netSecurity.ts';
import {
  getVerifiedUidFromRequest,
  optionalFirebaseAuth,
  requireFirebaseAuth,
} from './server/firebaseAuth.ts';
import {
  getExploreCategories,
  getExploreCategoryDetail,
  getExplorePlaylistDetail,
} from './server/explore.ts';
import {
  createSpotifyAuthUrl,
  disconnectSpotifySession,
  exchangeAndroidSpotifyCallback,
  getSpotifyConnectionStatus,
  getSpotifyPlaylistTracks,
  getSpotifyPlaylists,
  getSpotifySavedTracks,
  getSpotifySessionFromRequest,
  handleSpotifyCallback,
  invalidateSpotifySessionById,
  renderSpotifyCallbackHtml,
  searchSpotifyTracks,
  syncSpotifyLibrary,
} from './server/spotify.ts';
import {
  connectListenBrainzSession,
  createDiscordAuthUrl,
  createLastFmAuthUrl,
  disconnectDiscordSession,
  disconnectLastFmSession,
  disconnectListenBrainzSession,
  getDiscordStatus,
  getLastFmStatus,
  getListenBrainzStatus,
  handleDiscordCallback,
  handleLastFmCallback,
  submitLastFmScrobble,
  submitListenBrainzScrobble,
} from './server/integrations.ts';
import type {
  AudioQualityPreference,
  CustomAddonConfig,
  SmbSourceConfig,
  WebDavSourceConfig,
} from './src/types/music.ts';
import {
  getInnertubeAuthStatus,
  getInnertubeHomeFeed,
  getInnertubeLibraryPage,
  getInnertubePlaylistDetails,
  getInnertubeUpNextTracks,
  initInnertubeAuthOnBoot,
  logoutInnertube,
  resolveInnertubeAudioStream,
  invalidateInnertubeStreamUrlCache,
  searchInnertubeSongs,
  selectInnertubeProfile,
  startInnertubeDeviceLogin,
  syncInnertubeLibrary,
  validateContinuationToken,
} from './server/innertube.ts';
import {
  matchImportedTrackOnYouTubeMusic,
  type ImportTrackQuery,
} from './server/importTrackMatcher.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

let cachedApp: express.Application | null = null;

export async function getApp(): Promise<express.Application> {
  if (cachedApp) return cachedApp;
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/import'),
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });

  const importMatchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const verifiedUid = getVerifiedUidFromRequest(req);
      if (verifiedUid) return `uid:${verifiedUid}`;
      return `ip:${req.ip || 'unknown'}`;
    },
    validate: { keyGeneratorIpFallback: false },
    handler: (_req, res) => {
      res.setHeader('Retry-After', '5');
      res.status(429).json({
        error: 'Import matching rate limit reached. Pausing briefly before retrying.',
        retryAfterSeconds: 5,
      });
    },
  });

  const ytmPaginationLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 35,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      ok: false,
      error: 'Too many pagination requests. Please wait a moment before loading more items.',
    },
  });

  app.use('/api', apiLimiter);

  // Health endpoint for deployment checks
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
  });

  // Health & Provider Status (boolean config flags only — never exposes secret values)
  app.get('/api/providers/status', (_req, res) => {
    res.json({
      providers: getProviderStatuses(),
      timestamp: Date.now(),
    });
  });

  // AutoMix Signal Analysis Model Package (cached locally in IndexedDB on client)
  app.get('/api/automix/model', (_req, res) => {
    // Deterministic calibrated multi-subband onset & beat-grid envelope weights (~36 KB payload with lookup tables)
    const hannWindow64 = Array.from({ length: 64 }, (_, i) =>
      Number((0.5 * (1 - Math.cos((2 * Math.PI * i) / 63))).toFixed(6))
    );
    const melFilterWeights = Array.from({ length: 24 }, (_, band) =>
      Array.from({ length: 32 }, (__, bin) => {
        const center = (band + 1) * 1.15;
        const dist = Math.abs(bin - center);
        return Number(Math.max(0, 1 - dist / 3.2).toFixed(5));
      })
    );
    const phaseCurve = Array.from({ length: 128 }, (_, i) => {
      const t = i / 127;
      return {
        outroGain: Number(Math.cos((t * Math.PI) / 2).toFixed(5)),
        introGain: Number(Math.sin((t * Math.PI) / 2).toFixed(5)),
      };
    });

    const payload = JSON.stringify({
      version: 1,
      name: 'wavechord-automix-dsp-v1',
      generatedFor: 'WaveChord Audio Signal Analyzer',
      onsetSubbandWeights: [0.44, 0.28, 0.18, 0.10],
      bpmRange: { min: 65, max: 185 },
      silenceThresholdDbfs: -46,
      targetLufs: -14,
      hannWindow64,
      melFilterWeights,
      phaseCurve,
    });

    const buffer = Buffer.from(payload, 'utf8');
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(buffer.byteLength));
    res.setHeader('x-wavechord-sha256', sha256);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  });

  // Official public origin configuration for Listen Together invitation URLs
  app.get('/api/listen-together/config', (req, res) => {
    const normalizePublicOrigin = (raw?: string): string | null => {
      if (!raw) return null;
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
        const host = parsed.hostname.toLowerCase();
        if (
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '0.0.0.0' ||
          host.endsWith('.local') ||
          host.includes('bitchord')
        ) {
          return null;
        }
        return parsed.origin;
      } catch {
        return null;
      }
    };

    const fromEnv =
      normalizePublicOrigin(process.env.PUBLIC_APP_URL) ||
      normalizePublicOrigin(process.env.APP_URL);

    let fromHeaders: string | null = null;
    if (!fromEnv) {
      const forwardedHost = req.get('x-forwarded-host')?.split(',')[0].trim();
      const rawHost = forwardedHost || req.get('host') || '';
      const proto = req.get('x-forwarded-proto')?.split(',')[0].trim() || req.protocol || 'https';
      if (rawHost) {
        fromHeaders = normalizePublicOrigin(`${proto}://${rawHost}`);
      }
    }

    res.json({
      appUrl: fromEnv || fromHeaders || null,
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

      const allowedFilters = new Set([
        'all',
        'songs',
        'remixes',
        'artists',
        'albums',
        'videos',
        'playlists',
        'genres',
        'languages',
      ]);
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const filter = allowedFilters.has(rawFilter) ? rawFilter : 'all';
      const language = typeof req.query.language === 'string' ? req.query.language.slice(0, 40) : undefined;
      const explicitFilter = req.query.explicitFilter === 'true';
      const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const page = typeof req.query.page === 'string' ? Number(req.query.page) : undefined;

      const results = await searchAllProviders({
        query: q,
        filter,
        language,
        explicitFilter,
        limit,
        page,
      });

      res.json(results);
    } catch (err) {
      console.error('[GET /api/search] Error:', err);
      res.status(502).json({ error: 'Search providers failed to respond. Please try again.' });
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
      const parseCsvParam = (raw: unknown, maxItems = 4): string[] =>
        typeof raw === 'string'
          ? raw
              .split(',')
              .map((s) => s.trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, maxItems)
          : [];
      const seedArtists = parseCsvParam(req.query.seedArtists, 3);
      const seedGenres = parseCsvParam(req.query.seedGenres, 3);
      const preferredLanguages = parseCsvParam(req.query.preferredLanguages, 4);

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
        seedArtists,
        seedGenres,
        preferredLanguages,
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

  const setSessionCookie = (
    req: express.Request,
    res: express.Response,
    name: string,
    value: string,
    maxAgeSeconds: number
  ) => {
    const isHttps =
      req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
    const cookieParts = [
      `${name}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${maxAgeSeconds}`,
    ];
    if (isHttps) {
      cookieParts.push('SameSite=None', 'Secure', 'Partitioned');
    } else {
      cookieParts.push('SameSite=Lax');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  };

  const allowedCorsOrigins = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);
  const configuredPublicOrigin = (() => {
    try {
      const raw = process.env.PUBLIC_APP_URL || process.env.APP_URL || '';
      return raw ? new URL(raw).origin : null;
    } catch {
      return null;
    }
  })();
  if (configuredPublicOrigin) allowedCorsOrigins.add(configuredPublicOrigin);

  const applyApiCors: express.RequestHandler = (req, res, next) => {
    const origin = req.get('origin');
    if (!origin) {
      next();
      return;
    }
    let allowed = false;
    try {
      const parsed = new URL(origin);
      const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
      const isSameHost = Boolean(expectedHost) && parsed.host.toLowerCase() === expectedHost;
      const isLocalDev =
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      allowed = isSameHost || isLocalDev || allowedCorsOrigins.has(parsed.origin);
    } catch {
      allowed = false;
    }
    if (!allowed) {
      next();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Spotify-Session, X-WaveChord-Client'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };

  const verifySameOriginMutation: express.RequestHandler = (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const originHeader = req.get('origin');
    const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
    const hasCustomHeader = Boolean(
      req.get('authorization') || req.get('x-spotify-session')
    );
    if (originHeader && expectedHost) {
      try {
        const parsedOrigin = new URL(originHeader);
        if (parsedOrigin.host.toLowerCase() !== expectedHost && !hasCustomHeader) {
          res.status(403).json({ error: 'Cross-origin mutation rejected.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }
    next();
  };

  app.use('/api', applyApiCors);
  app.use('/api/spotify', verifySameOriginMutation);
  app.use('/api/integrations', verifySameOriginMutation);
  app.use('/api/ytm', verifySameOriginMutation);
  app.use('/api/import', verifySameOriginMutation);

  const sanitizeImportQueryItem = (raw: unknown): ImportTrackQuery | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 180) : '';
    const artist = typeof obj.artist === 'string' ? obj.artist.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 200) : '';
    if (!title || !artist) return null;
    const album =
      typeof obj.album === 'string'
        ? obj.album.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 180) || undefined
        : undefined;
    const rawDuration = obj.duration;
    const duration =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 7200
        ? Math.round(rawDuration)
        : undefined;
    return { title, artist, album, duration };
  };

  // Strict CSV/list import matching (accepts only title, artist, album, duration; max 3 songs per batch)
  app.post(
    '/api/import/match-batch',
    requireFirebaseAuth,
    importMatchLimiter,
    async (req, res) => {
      try {
        const rawTracks = req.body?.tracks;
        if (!Array.isArray(rawTracks) || rawTracks.length === 0 || rawTracks.length > 3) {
          res.status(400).json({ error: 'Provide between 1 and 3 songs per batch.' });
          return;
        }
        const queries = rawTracks.map(sanitizeImportQueryItem);
        const results = await Promise.all(
          queries.map((q) =>
            q
              ? matchImportedTrackOnYouTubeMusic(q)
              : Promise.resolve({ matched: false, reason: 'invalid_query' })
          )
        );
        res.setHeader('Cache-Control', 'private, no-store');
        res.json({ results });
      } catch (err) {
        console.error('[POST /api/import/match-batch] Error:', err);
        res.status(502).json({ error: 'Unable to match songs against YouTube Music right now.' });
      }
    }
  );

  app.post(
    '/api/import/match-track',
    requireFirebaseAuth,
    importMatchLimiter,
    async (req, res) => {
      try {
        const query = sanitizeImportQueryItem(req.body);
        if (!query) {
          res.status(400).json({ error: 'Valid title and artist are required.' });
          return;
        }
        const result = await matchImportedTrackOnYouTubeMusic(query);
        res.setHeader('Cache-Control', 'private, no-store');
        res.json(result);
      } catch (err) {
        console.error('[POST /api/import/match-track] Error:', err);
        res.status(502).json({ error: 'Unable to match song against YouTube Music right now.' });
      }
    }
  );

  // Restore saved YouTube Music (InnerTube) backend sessions on boot
  void initInnertubeAuthOnBoot().catch((err) => {
    console.warn('[Server] InnerTube boot session restore skipped:', err);
  });

  // ==========================================================================
  // Backend-Only YouTube Music (InnerTube) TV Device-Code Auth & API Routes
  // ==========================================================================

  app.get('/api/ytm/status', requireFirebaseAuth, async (req, res) => {
    try {
      const ownerKey = req.verifiedUid!;
      const status = await getInnertubeAuthStatus(ownerKey);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(status);
    } catch (err) {
      console.error('[GET /api/ytm/status] Error:', err);
      res.status(502).json({
        connected: false,
        authPending: false,
        verificationUrl: null,
        userCode: null,
        profile: null,
        profiles: [],
        activeProfileId: null,
        lastError: 'Unable to check YouTube Music session status.',
        expiresAt: null,
        updatedAt: Date.now(),
      });
    }
  });

  app.post('/api/ytm/login/start', requireFirebaseAuth, async (req, res) => {
    const ownerKey = req.verifiedUid!;
    try {
      const result = await startInnertubeDeviceLogin(ownerKey);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(result.ok ? 200 : 502).json(result);
    } catch (err) {
      console.error('[POST /api/ytm/login/start] Error:', err);
      const status = await getInnertubeAuthStatus(ownerKey).catch(() => ({
        connected: false,
        authPending: false,
        verificationUrl: null,
        userCode: null,
        profile: null,
        profiles: [],
        activeProfileId: null,
        lastError: 'Unable to start YouTube Music TV device login.',
        expiresAt: null,
        updatedAt: Date.now(),
      }));
      res.status(502).json({
        ok: false,
        connected: false,
        authPending: false,
        verification_url: 'https://www.google.com/device',
        user_code: null,
        expires_in: 1800,
        interval: 5,
        error: 'Unable to start YouTube Music TV device login right now.',
        status,
      });
    }
  });

  app.post('/api/ytm/profile/select', requireFirebaseAuth, async (req, res) => {
    try {
      const ownerKey = req.verifiedUid!;
      const profileId =
        typeof req.body?.profileId === 'string' ? req.body.profileId.trim().slice(0, 160) : '';
      if (!profileId) {
        res.status(400).json({ error: 'profileId is required.' });
        return;
      }
      const status = await selectInnertubeProfile(ownerKey, profileId);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(status);
    } catch (err) {
      console.error('[POST /api/ytm/profile/select] Error:', err);
      res.status(502).json({ error: 'Unable to switch YouTube Music profile.' });
    }
  });

  const handleYtmLogout = async (req: express.Request, res: express.Response) => {
    try {
      const ownerKey = req.verifiedUid!;
      const status = await logoutInnertube(ownerKey);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(status);
    } catch (err) {
      console.error('[POST /api/ytm/logout] Error:', err);
      res.status(502).json({ error: 'Unable to disconnect YouTube Music session.' });
    }
  };

  app.post('/api/ytm/logout', requireFirebaseAuth, handleYtmLogout);
  app.post('/api/ytm/disconnect', requireFirebaseAuth, handleYtmLogout);

  app.get('/api/ytm/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
      if (!q) {
        res.json({ tracks: [] });
        return;
      }
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 12;
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(30, Math.floor(rawLimit))) : 12;
      const tracks = await searchInnertubeSongs(q, limit);
      res.json({ tracks });
    } catch (err) {
      console.error('[GET /api/ytm/search] Error:', err);
      res.status(502).json({ tracks: [], error: 'Unable to search YouTube Music right now.' });
    }
  });

  app.get('/api/ytm/home', optionalFirebaseAuth, async (req, res) => {
    try {
      const ownerKey = getVerifiedUidFromRequest(req);
      const feed = await getInnertubeHomeFeed(ownerKey);
      if (ownerKey) {
        res.setHeader('Cache-Control', 'private, no-store');
      }
      res.json(feed);
    } catch (err) {
      console.error('[GET /api/ytm/home] Error:', err);
      res.status(502).json({ sections: [], songs: [] });
    }
  });

  const handleYtmLibrarySync = async (req: express.Request, res: express.Response) => {
    try {
      const ownerKey = req.verifiedUid!;
      const library = await syncInnertubeLibrary(ownerKey);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(library);
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err || '');
      const isUnauth =
        msg.toLowerCase().includes('connect youtube music first') ||
        msg.toLowerCase().includes('not signed in') ||
        msg.toLowerCase().includes('401');
      if (isUnauth) {
        res.status(401).json({
          ok: false,
          expired: true,
          error: msg || 'YouTube Music is not connected.',
        });
        return;
      }
      console.error('[/api/ytm/library] Error:', err);
      res.status(502).json({
        ok: false,
        error: 'Unable to synchronize YouTube Music library right now.',
      });
    }
  };

  app.get('/api/ytm/library', requireFirebaseAuth, handleYtmLibrarySync);
  app.post('/api/ytm/sync', requireFirebaseAuth, handleYtmLibrarySync);

  app.get(
    '/api/ytm/library/page',
    requireFirebaseAuth,
    ytmPaginationLimiter,
    async (req, res) => {
      try {
        const ownerKey = req.verifiedUid!;
        const rawSection = typeof req.query.section === 'string' ? req.query.section.trim() : '';
        if (rawSection !== 'liked' && rawSection !== 'history') {
          res.status(400).json({ ok: false, error: 'Invalid library section.' });
          return;
        }
        const continuation = validateContinuationToken(req.query.continuation);
        if (!continuation) {
          res.status(400).json({ ok: false, error: 'Valid continuation token is required.' });
          return;
        }
        const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
        const limit =
          rawLimit !== undefined && Number.isFinite(rawLimit)
            ? Math.max(10, Math.min(200, Math.floor(rawLimit)))
            : undefined;

        const result = await getInnertubeLibraryPage(ownerKey, rawSection, continuation, { limit });
        res.setHeader('Cache-Control', 'private, no-store');

        if (!result.ok) {
          const statusCode = result.expired
            ? 401
            : result.status && result.status >= 400 && result.status < 600
            ? result.status
            : 502;
          res.status(statusCode).json({
            ok: false,
            expired: Boolean(result.expired),
            error: result.error || 'Unable to load additional library items.',
          });
          return;
        }

        res.json({
          ok: true,
          section: result.section,
          tracks: result.tracks,
          hasMore: result.hasMore,
          nextContinuation: result.nextContinuation,
          incompleteReason: result.incompleteReason,
        });
      } catch (err) {
        console.error('[GET /api/ytm/library/page] Error:', err);
        res.status(502).json({
          ok: false,
          error: 'Unable to load additional YouTube Music library items right now.',
        });
      }
    }
  );

  app.get(
    '/api/ytm/playlist/:playlistId',
    requireFirebaseAuth,
    ytmPaginationLimiter,
    async (req, res) => {
      try {
        const ownerKey = req.verifiedUid!;
        const rawId =
          typeof req.params.playlistId === 'string' ? req.params.playlistId.trim().slice(0, 128) : '';
        if (!rawId) {
          res.status(400).json({ ok: false, error: 'Playlist ID is required.' });
          return;
        }
        const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 150;
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(250, Math.floor(rawLimit))) : 150;
        const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
        const rawContinuation =
          typeof req.query.continuation === 'string' ? req.query.continuation.trim() : '';
        let continuation: string | null = null;
        if (rawContinuation) {
          continuation = validateContinuationToken(rawContinuation);
          if (!continuation) {
            res.status(400).json({ ok: false, error: 'Invalid continuation token.' });
            return;
          }
        }

        const result = await getInnertubePlaylistDetails(rawId, ownerKey, {
          limit,
          continuation,
          forceRefresh,
        });
        res.setHeader('Cache-Control', 'private, no-store');

        if (!result.ok || !result.detail) {
          const statusCode = result.expired
            ? 401
            : result.status && result.status >= 400 && result.status < 600
            ? result.status
            : 404;
          res.status(statusCode).json({
            ok: false,
            expired: Boolean(result.expired),
            clientType: result.clientType,
            error: result.error || 'Unable to load YouTube Music playlist tracks.',
          });
          return;
        }

        res.json(result.detail);
      } catch (err) {
        console.error('[GET /api/ytm/playlist/:playlistId] Error:', err);
        res.status(502).json({
          ok: false,
          error: 'Unable to load YouTube Music playlist right now.',
        });
      }
    }
  );

  app.get('/api/ytm/upnext/:videoId', async (req, res) => {
    try {
      const videoId = typeof req.params.videoId === 'string' ? req.params.videoId.trim().slice(0, 32) : '';
      if (!videoId) {
        res.json({ tracks: [] });
        return;
      }
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 12;
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(25, Math.floor(rawLimit))) : 12;
      const tracks = await getInnertubeUpNextTracks(videoId, limit);
      res.json({ tracks });
    } catch (err) {
      console.error('[GET /api/ytm/upnext/:videoId] Error:', err);
      res.status(502).json({ tracks: [] });
    }
  });

  app.get('/api/ytm/resolve/:videoId', optionalFirebaseAuth, async (req, res) => {
    try {
      const ownerKey = getVerifiedUidFromRequest(req);
      const rawId = typeof req.params.videoId === 'string' ? req.params.videoId.trim() : '';
      const cleanId = rawId.replace(/^ytm:/i, '').trim();
      if (!/^[a-zA-Z0-9_-]{8,16}$/.test(cleanId)) {
        res.status(400).json({ ok: false, error: 'Invalid YouTube video ID.' });
        return;
      }
      const resolved = await resolveInnertubeAudioStream(cleanId, ownerKey);
      res.setHeader('Cache-Control', 'private, no-store');
      if (!resolved.ok || !resolved.url) {
        res.status(404).json({
          ok: false,
          error: resolved.error || 'No playable audio stream found for this track.',
        });
        return;
      }
      const ticket = registerStreamTicket({
        targetUrl: resolved.url,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: '*/*',
          Referer: 'https://music.youtube.com/',
          Origin: 'https://music.youtube.com',
        },
        allowDownload: true,
        sourceId: `ytm:${cleanId}`,
      });
      res.json({
        ok: true,
        url: `/api/ytm/stream/${encodeURIComponent(cleanId)}?ticket=${encodeURIComponent(ticket)}`,
        codec: resolved.codec || 'OPUS',
        container: resolved.container || 'WEBM',
        bitrateKbps: resolved.bitrateKbps || 128,
        sampleRateHz: resolved.sampleRateHz || 48000,
        channels: resolved.channels || 2,
        mimeType: resolved.mimeType || 'audio/webm',
        clientUsed: resolved.clientUsed,
        deciphered: resolved.deciphered,
        timing: resolved.timing,
      });
    } catch (err) {
      console.error('[GET /api/ytm/resolve/:videoId] Error:', err);
      res.status(502).json({
        ok: false,
        error: 'Unable to resolve YouTube Music audio stream right now.',
      });
    }
  });

  function normalizeByteRangeHeader(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    // Matches bytes=start-end, bytes=start-, or bytes=-suffix (rejects empty bytes=-)
    const match = /^bytes=(\d+-\d*|-\d+)$/i.exec(trimmed);
    return match ? `bytes=${match[1]}` : null;
  }

  app.get('/api/ytm/stream/:videoId', async (req, res) => {
    const streamStartMs = performance.now();
    const upstreamAbort = new AbortController();
    let clientClosed = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        upstreamAbort.abort();
        reader?.cancel().catch(() => {});
      }
    });

    try {
      const rawId = typeof req.params.videoId === 'string' ? req.params.videoId.trim() : '';
      const cleanId = rawId.replace(/^ytm:/i, '').trim();
      if (!/^[a-zA-Z0-9_-]{8,16}$/.test(cleanId)) {
        res.status(400).json({ error: 'Invalid YouTube video ID.' });
        return;
      }

      let targetUrl: string | null = null;
      let fallbackMimeType = 'audio/webm';
      const ticketToken = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';

      if (ticketToken) {
        const ticketEntry = resolveStreamTicket(ticketToken);
        if (!ticketEntry || ticketEntry.sourceId !== `ytm:${cleanId}`) {
          res.status(403).json({ error: 'Invalid or expired audio stream ticket.' });
          return;
        }
        targetUrl = ticketEntry.targetUrl;
      } else {
        // Without a signed stream ticket, strictly use unauthenticated public catalog resolution
        const resolved = await resolveInnertubeAudioStream(cleanId, null);
        if (!resolved.ok || !resolved.url) {
          res.status(404).json({
            error: resolved.error || 'Playable audio stream unavailable for this track.',
          });
          return;
        }
        targetUrl = resolved.url;
        if (resolved.mimeType) {
          fallbackMimeType = resolved.mimeType.split(';')[0].trim();
        }
      }

      if (clientClosed || res.destroyed) return;

      const upstreamHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: '*/*',
        Referer: 'https://music.youtube.com/',
        Origin: 'https://music.youtube.com',
      };
      const forwardedRange = normalizeByteRangeHeader(req.headers.range);
      if (forwardedRange) {
        upstreamHeaders.Range = forwardedRange;
      }

      let upstream = await fetch(targetUrl, {
        method: 'GET',
        headers: upstreamHeaders,
        signal: upstreamAbort.signal,
      });

      let upstreamHeadersMs = Number((performance.now() - streamStartMs).toFixed(2));

      if (upstream.status === 416) {
        const upstreamContentRange = upstream.headers.get('content-range');
        res.status(416);
        res.setHeader('Accept-Ranges', 'bytes');
        if (upstreamContentRange) res.setHeader('Content-Range', upstreamContentRange);
        res.end();
        return;
      }

      // Expired/forbidden upstream URL: invalidate cached public URL and retry once.
      if (!upstream.ok && upstream.status !== 206 && !ticket && (upstream.status === 401 || upstream.status === 403 || upstream.status === 410)) {
        invalidateInnertubeStreamUrlCache(cleanId, null);
        const retried = await resolveInnertubeAudioStream(cleanId, null);
        if (retried.ok && retried.url) {
          console.log('[PlaybackTiming] YT stream URL expired, retried resolve', { videoId: cleanId, upstreamStatus: upstream.status });
          targetUrl = retried.url;
          upstream = await fetch(targetUrl, { method: 'GET', headers: upstreamHeaders, signal: upstreamAbort.signal });
          upstreamHeadersMs = Number((performance.now() - streamStartMs).toFixed(2));
        }
      }

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status === 401 || upstream.status === 403 ? 403 : 502).json({
          error: `Upstream YouTube audio stream returned HTTP ${upstream.status}.`,
        });
        return;
      }

      if (clientClosed || res.destroyed) {
        upstream.body?.cancel().catch(() => {});
        return;
      }

      const contentType = upstream.headers.get('content-type') || fallbackMimeType;
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.flushHeaders();

      if (!upstream.body) {
        res.end();
        return;
      }

      reader = upstream.body.getReader();
      let firstByteLogged = false;

      while (!clientClosed && !res.destroyed && !res.writableEnded) {
        const { done, value } = await reader.read();
        if (done) {
          if (!res.writableEnded) res.end();
          break;
        }
        if (value && value.byteLength > 0) {
          if (!firstByteLogged) {
            firstByteLogged = true;
            const ttfbMs = Number((performance.now() - streamStartMs).toFixed(2));
            console.log('[PlaybackTiming] Time to first byte (server stream):', {
              videoId: cleanId,
              range: forwardedRange || 'full',
              status: upstream.status,
              upstreamHeadersMs,
              ttfbMs,
              firstChunkBytes: value.byteLength,
            });
          }
          if (clientClosed || res.destroyed || res.writableEnded) {
            reader.cancel().catch(() => {});
            break;
          }
          const ok = res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          if (!ok && !clientClosed && !res.destroyed) {
            await new Promise<void>((resolve) => {
              const cleanup = () => {
                res.off('drain', onReady);
                res.off('close', onReady);
              };
              const onReady = () => {
                cleanup();
                resolve();
              };
              res.once('drain', onReady);
              res.once('close', onReady);
            });
          }
        }
      }
    } catch (err: any) {
      const isAbort =
        clientClosed ||
        upstreamAbort.signal.aborted ||
        err?.name === 'AbortError';
      if (isAbort) {
        if (res.headersSent && !res.writableEnded) {
          res.end();
        }
        return;
      }
      console.error('[GET /api/ytm/stream/:videoId] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to stream YouTube Music audio.' });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Optional Official Spotify OAuth & API Endpoints (Protected by Verified Firebase Auth)
  app.get('/api/spotify/status', requireFirebaseAuth, async (req, res) => {
    try {
      const status = await getSpotifyConnectionStatus(req);
      res.setHeader('Cache-Control', 'private, no-store');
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

  app.get('/api/spotify/auth/url', requireFirebaseAuth, (req, res) => {
    const authData = createSpotifyAuthUrl(req);
    if (!authData.ok) {
      res.status(400).json(authData);
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(authData);
  });

  app.post('/api/spotify/auth/exchange', requireFirebaseAuth, async (req, res) => {
    try {
      const result = await exchangeAndroidSpotifyCallback(req, {
        code: typeof req.body?.code === 'string' ? req.body.code : undefined,
        state: typeof req.body?.state === 'string' ? req.body.state : undefined,
        codeVerifier: typeof req.body?.codeVerifier === 'string' ? req.body.codeVerifier : undefined,
        redirectUri: typeof req.body?.redirectUri === 'string' ? req.body.redirectUri : undefined,
      });
      if (!result.ok || !result.sessionId) {
        res.status(400).json({ ok: false, error: result.error || 'Spotify authorization failed.' });
        return;
      }
      setSessionCookie(req, res, 'wc_spotify_session', result.sessionId, 2592000);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        ok: true,
        sessionToken: result.sessionId,
        profile: result.profile,
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to exchange Spotify authorization code.' });
    }
  });

  const spotifyCallbackHandler = async (req: express.Request, res: express.Response) => {
    try {
      const result = await handleSpotifyCallback({
        code: typeof req.query.code === 'string' ? req.query.code : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : undefined,
        error: typeof req.query.error === 'string' ? req.query.error : undefined,
      });

      if (result.ok && result.sessionId) {
        setSessionCookie(req, res, 'wc_spotify_session', result.sessionId, 2592000);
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

  app.post('/api/spotify/disconnect', requireFirebaseAuth, (req, res) => {
    disconnectSpotifySession(req);
    setSessionCookie(req, res, 'wc_spotify_session', '', 0);
    res.json({ ok: true });
  });

  app.get('/api/spotify/token', requireFirebaseAuth, async (req, res) => {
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
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      accessToken: session.accessToken,
      expiresAt: session.expiresAt,
      isPremium: session.profile.isPremium,
    });
  });

  app.get('/api/spotify/search', requireFirebaseAuth, async (req, res) => {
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

  app.post('/api/spotify/sync', requireFirebaseAuth, async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ expired: true, error: 'Spotify account is not connected.' });
      return;
    }
    try {
      const result = await syncSpotifyLibrary(session);
      if (!result.ok || !result.library) {
        if (result.expired) {
          invalidateSpotifySessionById(session.sessionId);
          setSessionCookie(req, res, 'wc_spotify_session', '', 0);
        }
        res.status(result.expired ? 401 : 502).json({
          expired: Boolean(result.expired),
          error: result.error || 'Unable to sync Spotify library.',
        });
        return;
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(result.library);
    } catch {
      res.status(502).json({ error: 'Unable to synchronize Spotify library right now.' });
    }
  });

  app.get('/api/spotify/playlists', requireFirebaseAuth, async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    try {
      const playlists = await getSpotifyPlaylists(session.accessToken, session.profile.isPremium);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ playlists });
    } catch (err: any) {
      if (err?.status === 401) {
        invalidateSpotifySessionById(session.sessionId);
        setSessionCookie(req, res, 'wc_spotify_session', '', 0);
        res.status(401).json({ expired: true, error: 'Spotify session expired. Please reconnect.' });
        return;
      }
      res.status(502).json({ error: 'Unable to fetch Spotify playlists right now.' });
    }
  });

  app.get('/api/spotify/playlists/:id', requireFirebaseAuth, async (req, res) => {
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
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ tracks });
    } catch (err: any) {
      if (err?.status === 401) {
        invalidateSpotifySessionById(session.sessionId);
        setSessionCookie(req, res, 'wc_spotify_session', '', 0);
        res.status(401).json({ expired: true, error: 'Spotify session expired. Please reconnect.' });
        return;
      }
      res.status(502).json({ error: 'Unable to fetch Spotify playlist tracks right now.' });
    }
  });

  app.get('/api/spotify/saved-tracks', requireFirebaseAuth, async (req, res) => {
    const session = await getSpotifySessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Spotify account is not connected.' });
      return;
    }
    try {
      const tracks = await getSpotifySavedTracks(session.accessToken, session.profile.isPremium, 50);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ tracks });
    } catch (err: any) {
      if (err?.status === 401) {
        invalidateSpotifySessionById(session.sessionId);
        setSessionCookie(req, res, 'wc_spotify_session', '', 0);
        res.status(401).json({ expired: true, error: 'Spotify session expired. Please reconnect.' });
        return;
      }
      res.status(502).json({ error: 'Unable to fetch Spotify liked songs right now.' });
    }
  });

  // ListenBrainz, Last.fm & Discord Integrations (Verified Firebase Auth + Cookie-Backed Sessions)
  app.get('/api/integrations/listenbrainz/status', requireFirebaseAuth, (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(getListenBrainzStatus(req));
  });

  app.post('/api/integrations/listenbrainz/validate', requireFirebaseAuth, async (req, res) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const result = await connectListenBrainzSession(req, res, token);
      res.status(result.valid ? 200 : 400).json(result);
    } catch {
      res.status(502).json({
        ok: false,
        valid: false,
        message: 'Unable to reach ListenBrainz API right now.',
      });
    }
  });

  app.post('/api/integrations/listenbrainz/disconnect', requireFirebaseAuth, (req, res) => {
    disconnectListenBrainzSession(req, res);
    res.json({ ok: true, connected: false });
  });

  app.post('/api/integrations/listenbrainz/scrobble', requireFirebaseAuth, async (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      const artist = typeof req.body?.artist === 'string' ? req.body.artist : '';
      const album = typeof req.body?.album === 'string' ? req.body.album : undefined;
      const duration = typeof req.body?.duration === 'number' ? req.body.duration : undefined;
      const playSessionId =
        typeof req.body?.playSessionId === 'string' ? req.body.playSessionId.slice(0, 80) : undefined;
      const listenType = req.body?.listenType === 'single' ? 'single' : 'playing_now';
      const result = await submitListenBrainzScrobble(req, res, {
        title,
        artist,
        album,
        duration,
        listenType,
        playSessionId,
      });
      res.status(result.expired ? 401 : 200).json(result);
    } catch {
      res.status(502).json({ ok: false });
    }
  });

  // Last.fm Official Web Authentication & Scrobbling
  app.get('/api/integrations/lastfm/status', requireFirebaseAuth, (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(getLastFmStatus(req));
  });

  app.get('/api/integrations/lastfm/auth/url', requireFirebaseAuth, (req, res) => {
    const authData = createLastFmAuthUrl(req, res);
    if (!authData.ok) {
      res.status(400).json(authData);
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(authData);
  });

  const lastFmCallbackHandler = async (req: express.Request, res: express.Response) => {
    try {
      const result = await handleLastFmCallback(req, res);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(result.statusCode).send(result.html);
    } catch (err) {
      console.error('[GET /auth/lastfm/callback] Error:', err);
      res.status(500).send('Last.fm authorization error.');
    }
  };
  app.get('/auth/lastfm/callback', lastFmCallbackHandler);
  app.get('/auth/lastfm/callback/', lastFmCallbackHandler);

  app.post('/api/integrations/lastfm/disconnect', requireFirebaseAuth, (req, res) => {
    disconnectLastFmSession(req, res);
    res.json({ ok: true, connected: false });
  });

  app.post('/api/integrations/lastfm/scrobble', requireFirebaseAuth, async (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      const artist = typeof req.body?.artist === 'string' ? req.body.artist : '';
      const album = typeof req.body?.album === 'string' ? req.body.album : undefined;
      const duration = typeof req.body?.duration === 'number' ? req.body.duration : undefined;
      const playSessionId =
        typeof req.body?.playSessionId === 'string' ? req.body.playSessionId.slice(0, 80) : undefined;
      const listenType = req.body?.listenType === 'single' ? 'single' : 'playing_now';
      const result = await submitLastFmScrobble(req, res, {
        title,
        artist,
        album,
        duration,
        listenType,
        playSessionId,
      });
      res.status(result.expired ? 401 : 200).json(result);
    } catch {
      res.status(502).json({ ok: false });
    }
  });

  // Discord Official OAuth2
  app.get('/api/integrations/discord/status', requireFirebaseAuth, (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(getDiscordStatus(req));
  });

  app.get('/api/integrations/discord/auth/url', requireFirebaseAuth, (req, res) => {
    const authData = createDiscordAuthUrl(req, res);
    if (!authData.ok) {
      res.status(400).json(authData);
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(authData);
  });

  const discordCallbackHandler = async (req: express.Request, res: express.Response) => {
    try {
      const result = await handleDiscordCallback(req, res);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(result.statusCode).send(result.html);
    } catch (err) {
      console.error('[GET /auth/discord/callback] Error:', err);
      res.status(500).send('Discord authorization error.');
    }
  };
  app.get('/auth/discord/callback', discordCallbackHandler);
  app.get('/auth/discord/callback/', discordCallbackHandler);

  app.post('/api/integrations/discord/disconnect', requireFirebaseAuth, (req, res) => {
    disconnectDiscordSession(req, res);
    res.json({ ok: true, connected: false });
  });

  // Audio Source Registry & Live Health Checks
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
      const smbSources = Array.isArray(body.smbSources)
        ? (body.smbSources as SmbSourceConfig[]).slice(0, 6)
        : [];
      const refresh = Boolean(body.refresh);
      const localTrackCount = typeof body.localTrackCount === 'number' ? Math.max(0, Math.floor(body.localTrackCount)) : 0;

      const sources = await getSourceRegistryDescriptors({
        sourceOrder,
        disabledSources,
        customAddons,
        webdavSources,
        smbSources,
        refresh,
        localTrackCount,
      });
      res.json({ sources, timestamp: Date.now() });
    } catch (err) {
      console.error('[POST /api/sources/registry] Error:', err);
      res.status(502).json({ error: 'Unable to load audio source registry.' });
    }
  });

  // Validate Custom Compatible Audio Addon Manifest (SSRF-Protected)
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

  // Test SMB Share via User-Controlled HTTPS Gateway (No Direct Raw LAN Proxying)
  app.post('/api/sources/smb/test', async (req, res) => {
    try {
      const body = req.body || {};
      const host = typeof body.host === 'string' ? body.host.trim().slice(0, 256) : '';
      const port =
        typeof body.port === 'number' && Number.isFinite(body.port)
          ? Math.max(1, Math.min(65535, Math.floor(body.port)))
          : 445;
      const shareName = typeof body.shareName === 'string' ? body.shareName.trim().slice(0, 128) : '';
      const folderPath = typeof body.folderPath === 'string' ? body.folderPath.trim().slice(0, 256) : '';
      const username = typeof body.username === 'string' ? body.username.trim().slice(0, 128) : undefined;
      const password = typeof body.password === 'string' ? body.password.slice(0, 256) : undefined;
      const gatewayUrl = typeof body.gatewayUrl === 'string' ? body.gatewayUrl.trim().slice(0, 1024) : undefined;

      if (!host || !shareName) {
        res.status(400).json({
          ok: false,
          health: 'invalid_manifest',
          message: 'SMB host and share name are required.',
        });
        return;
      }

      const result = await testSmbGatewayConnection({
        id: 'smb_test',
        name: `${host}/${shareName}`,
        host,
        port,
        shareName,
        folderPath,
        username,
        password,
        gatewayUrl,
        allowDownloads: true,
        addedAt: Date.now(),
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('[POST /api/sources/smb/test] Error:', err);
      res.status(502).json({
        ok: false,
        health: 'unavailable',
        message: 'Unable to test SMB gateway connection right now.',
      });
    }
  });

  // Multi-Source Audio Playback Resolver (POST with source order, addons, WebDAV, SMB, tolerance, failover)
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
      const rawTolerance = Number(body.trackLengthToleranceSec);
      const trackLengthToleranceSec =
        Number.isFinite(rawTolerance) && rawTolerance >= 1 && rawTolerance <= 15
          ? Math.round(rawTolerance)
          : 5;

      const payload = await resolvePlaybackAcrossSources({
        title,
        artist,
        album: typeof body.album === 'string' ? body.album.trim().slice(0, 200) : undefined,
        duration: typeof body.duration === 'number' && Number.isFinite(body.duration) ? body.duration : undefined,
        releaseYear: typeof body.releaseYear === 'string' ? body.releaseYear.trim().slice(0, 10) : undefined,
        isrc: typeof body.isrc === 'string' ? body.isrc.trim().slice(0, 24) : undefined,
        language: typeof body.language === 'string' ? body.language.trim().slice(0, 40) : undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId.trim().slice(0, 32) : undefined,
        mode:
          body.mode === 'download'
            ? 'download'
            : body.mode === 'youtube-fallback'
              ? 'youtube-fallback'
              : 'playback',
        preferredQuality,
        trackLengthToleranceSec,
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
        smbSources: Array.isArray(body.smbSources)
          ? (body.smbSources as SmbSourceConfig[]).slice(0, 6)
          : [],
        sourceConfigs:
          body.sourceConfigs && typeof body.sourceConfigs === 'object' ? body.sourceConfigs : undefined,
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

      const payload = await resolvePlaybackAcrossSources({
        title,
        artist,
        album,
        duration,
        language,
        isrc,
        videoId,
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
      const prioritizeSyllable = req.query.prioritizeSyllable !== 'false';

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
        prioritizeSyllableLyrics: prioritizeSyllable,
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
      const musicRegion =
        typeof body.musicRegion === 'string' ? body.musicRegion.trim().slice(0, 60) : undefined;
      const recentArtists = Array.isArray(body.recentArtists)
        ? body.recentArtists.filter((s: unknown) => typeof s === 'string').slice(0, 12)
        : [];
      const recentTracks = Array.isArray(body.recentTracks)
        ? body.recentTracks.filter((s: unknown) => typeof s === 'string').slice(0, 10)
        : [];
      const likedTitles = Array.isArray(body.likedTitles)
        ? body.likedTitles.filter((s: unknown) => typeof s === 'string').slice(0, 12)
        : [];
      const recentSearches = Array.isArray(body.recentSearches)
        ? body.recentSearches.filter((s: unknown) => typeof s === 'string').slice(0, 10)
        : [];
      const ytmPlaylists = Array.isArray(body.ytmPlaylists)
        ? body.ytmPlaylists.filter((s: unknown) => typeof s === 'string').slice(0, 8)
        : [];
      const dislikedIds = Array.isArray(body.dislikedIds)
        ? body.dislikedIds.filter((s: unknown) => typeof s === 'string').slice(0, 50)
        : [];
      const conversationHistory = Array.isArray(body.conversationHistory)
        ? body.conversationHistory
            .filter(
              (item: unknown): item is Record<string, unknown> =>
                Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).prompt === 'string')
            )
            .slice(-4)
            .map((item: Record<string, unknown>) => ({
              prompt: String(item.prompt).trim().slice(0, 300),
              playlistTitle:
                typeof item.playlistTitle === 'string' ? item.playlistTitle.trim().slice(0, 120) : undefined,
              summary: typeof item.summary === 'string' ? item.summary.trim().slice(0, 240) : undefined,
              languages: Array.isArray(item.languages)
                ? item.languages.filter((l): l is string => typeof l === 'string').slice(0, 4)
                : undefined,
            }))
        : [];
      const ytmConnected = Boolean(body.ytmConnected);
      const explicitFilter = Boolean(body.explicitFilter);

      const discovery = await runWaveChordAiDiscovery({
        prompt,
        preferredLanguages,
        musicRegion,
        recentArtists,
        recentTracks,
        likedTitles,
        recentSearches,
        ytmPlaylists,
        ytmConnected,
        dislikedIds,
        conversationHistory,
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

  // SSRF-Protected Proxy for Explicitly Downloadable Licensed Audio (Saavn / Audius / Jamendo / Permitted Custom Sources)
  app.get('/api/offline/download', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      const requestedQuality =
        req.query.quality === 'standard' || req.query.quality === 'lossless'
          ? req.query.quality
          : 'high';

      let targetUrl = rawUrl;
      let extraHeaders: Record<string, string> = {};
      let qualityLabel = '320 kbps';
      let codec = 'MP3';
      let bitrate = 320;
      let isLossless = false;

      // Support ephemeral ticket-backed custom sources ONLY when allowDownload is explicitly true
      if (rawUrl.startsWith('/api/sources/stream-proxy?')) {
        const ticketParam = new URL(rawUrl, 'http://localhost').searchParams.get('ticket') || '';
        const ticketEntry = resolveStreamTicket(ticketParam);
        if (!ticketEntry || !ticketEntry.allowDownload) {
          res.status(403).json({
            error: 'Offline download is not permitted for this stream ticket.',
          });
          return;
        }
        targetUrl = ticketEntry.targetUrl;
        extraHeaders = { ...ticketEntry.headers };
        if (/\.flac(\?|$)/i.test(targetUrl)) {
          codec = 'FLAC';
          bitrate = 950;
          isLossless = true;
          qualityLabel = 'FLAC Lossless';
        } else if (/\.wav(\?|$)/i.test(targetUrl)) {
          codec = 'WAV';
          bitrate = 1411;
          isLossless = true;
          qualityLabel = 'WAV Lossless';
        }
      } else {
        if (!rawUrl || !isAllowedDownloadUrl(rawUrl)) {
          res.status(403).json({
            error:
              'Offline download is only permitted for explicitly licensed catalog streams (JioSaavn, Audius, Jamendo).',
          });
          return;
        }

        // Apply genuine source-provided quality variants without falsifying lossless
        const parsedUrl = new URL(rawUrl);
        const host = parsedUrl.hostname.toLowerCase();
        if (host.endsWith('.saavncdn.com')) {
          const targetBr = requestedQuality === 'standard' ? 160 : 320;
          targetUrl = rawUrl.replace(
            /_(320|160|96)\.(mp4|m4a)(\?.*)?$/i,
            `_${targetBr}.$2$3`
          );
          codec = 'AAC';
          bitrate = targetBr;
          isLossless = false;
          qualityLabel =
            requestedQuality === 'lossless'
              ? `${targetBr} kbps AAC (Source max · lossless unavailable)`
              : `${targetBr} kbps AAC`;
        } else if (host.endsWith('.jamendo.com')) {
          const hasFlac = /audioformat=flac|\.flac(\?|$)/i.test(rawUrl);
          if (requestedQuality === 'lossless' && hasFlac) {
            codec = 'FLAC';
            bitrate = 950;
            isLossless = true;
            qualityLabel = 'FLAC Lossless';
          } else {
            const fmt = requestedQuality === 'standard' ? 'mp31' : 'mp32';
            bitrate = requestedQuality === 'standard' ? 96 : 192;
            codec = 'MP3';
            isLossless = false;
            targetUrl = rawUrl.replace(/audioformat=(mp31|mp32)/i, `audioformat=${fmt}`);
            qualityLabel =
              requestedQuality === 'lossless'
                ? `${bitrate} kbps MP3 (Source max · lossless unavailable)`
                : `${bitrate} kbps MP3`;
          }
        } else if (host.endsWith('.audius.co')) {
          codec = 'MP3';
          bitrate = 320;
          isLossless = false;
          qualityLabel =
            requestedQuality === 'lossless'
              ? '320 kbps MP3 (Source max · lossless unavailable)'
              : '320 kbps MP3';
        }
      }

      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'WaveChord/1.0',
        ...extraHeaders,
      };

      const rangeHeader = req.headers.range;
      if (typeof rangeHeader === 'string' && /^bytes=\d+-\d*$/i.test(rangeHeader.trim())) {
        upstreamHeaders.Range = rangeHeader.trim();
      }

      const upstream = await safeFetch(targetUrl, {
        headers: upstreamHeaders,
        timeoutMs: 22000,
      });

      if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
        res.status(upstream.status === 416 ? 416 : 502).json({
          error: 'Unable to fetch licensed audio stream for offline storage.',
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges =
        upstream.headers.get('accept-ranges') || (upstream.status === 206 ? 'bytes' : 'none');

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('X-WaveChord-Quality-Label', qualityLabel);
      res.setHeader('X-WaveChord-Codec', codec);
      res.setHeader('X-WaveChord-Bitrate', String(bitrate));
      res.setHeader('X-WaveChord-Lossless', isLossless ? 'true' : 'false');
      res.setHeader('Cache-Control', 'private, no-store');

      const reader = upstream.body.getReader();
      let clientClosed = false;
      req.on('close', () => {
        clientClosed = true;
        reader.cancel().catch(() => {});
      });

      while (!clientClosed) {
        const { done, value } = await reader.read();
        if (done) {
          res.end();
          break;
        }
        if (value) {
          const ok = res.write(Buffer.from(value));
          if (!ok && !clientClosed) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
      }
    } catch (err) {
      console.error('[GET /api/offline/download] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Download interrupted.' });
      } else {
        res.end();
      }
    }
  });

  // SSRF-Protected Artwork Proxy for Offline Track Cover Caching
  app.get('/api/offline/artwork', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || rawUrl.length > 1500) {
        res.status(400).json({ error: 'Artwork URL is required.' });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'Invalid artwork URL.' });
        return;
      }
      if (parsed.protocol !== 'https:') {
        res.status(403).json({ error: 'Only HTTPS artwork URLs are permitted.' });
        return;
      }

      const host = parsed.hostname.toLowerCase();
      const allowedArtworkDomain =
        host.endsWith('.saavncdn.com') ||
        host.endsWith('.audius.co') ||
        host.endsWith('.jamendo.com') ||
        host.endsWith('.mzstatic.com') ||
        host.endsWith('.dzcdn.net') ||
        host.endsWith('.ytimg.com') ||
        host.endsWith('.ggpht.com') ||
        host.endsWith('.googleusercontent.com') ||
        host.endsWith('.scdn.co') ||
        host.endsWith('.spotifycdn.com') ||
        host.endsWith('.unsplash.com') ||
        host.endsWith('.wikimedia.org');

      if (!allowedArtworkDomain) {
        res.status(403).json({ error: 'Artwork host is not in the permitted allowlist.' });
        return;
      }

      const upstream = await safeFetch(rawUrl, {
        headers: { 'User-Agent': 'WaveChord/1.0' },
        timeoutMs: 10000,
      });

      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Unable to fetch artwork image.' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        res.status(415).json({ error: 'Upstream resource is not a valid image.' });
        return;
      }

      const maxArtworkBytes = 5 * 1024 * 1024; // 5 MB cap
      const reader = upstream.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxArtworkBytes) {
            await reader.cancel().catch(() => {});
            res.status(413).json({ error: 'Artwork exceeds maximum allowed size.' });
            return;
          }
          chunks.push(Buffer.from(value));
        }
      }

      const fullBuffer = Buffer.concat(chunks);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(fullBuffer.byteLength));
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(fullBuffer);
    } catch (err) {
      console.error('[GET /api/offline/artwork] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to cache artwork.' });
      } else {
        res.end();
      }
    }
  });

  // SSRF-Protected Image Proxy (/api/img?url=...) for CORS-safe canvas colour extraction
  app.get('/api/img', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || rawUrl.length > 1500) {
        res.status(400).json({ error: 'Image URL is required.' });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'Invalid image URL.' });
        return;
      }
      if (parsed.protocol !== 'https:') {
        res.status(403).json({ error: 'Only HTTPS image URLs are permitted.' });
        return;
      }

      const host = parsed.hostname.toLowerCase();
      const allowedHosts = [
        'saavncdn.com',
        'audius.co',
        'jamendo.com',
        'mzstatic.com',
        'dzcdn.net',
        'ytimg.com',
        'ggpht.com',
        'googleusercontent.com',
        'scdn.co',
        'spotifycdn.com',
        'unsplash.com',
        'wikimedia.org',
      ];
      const isAllowed = allowedHosts.some((d) => host === d || host.endsWith(`.${d}`));
      if (!isAllowed) {
        res.status(403).json({ error: 'Image host is not permitted.' });
        return;
      }

      const upstream = await safeFetch(rawUrl, {
        headers: { 'User-Agent': 'WaveChord/1.0' },
        timeoutMs: 8000,
      });

      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Unable to fetch image.' });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/') || contentType.includes('svg')) {
        res.status(415).json({ error: 'Upstream resource is not a supported raster image.' });
        return;
      }

      const maxBytes = 5 * 1024 * 1024;
      const reader = upstream.body.getReader();
      const chunks: Buffer[] = [];
      let total = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            res.status(413).json({ error: 'Image exceeds maximum allowed size.' });
            return;
          }
          chunks.push(Buffer.from(value));
        }
      }

      const fullBuffer = Buffer.concat(chunks);
      res.setHeader('Content-Type', contentType.split(';')[0]);
      res.setHeader('Content-Length', String(fullBuffer.byteLength));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(fullBuffer);
    } catch (err) {
      console.error('[GET /api/img] Error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to proxy image.' });
      } else {
        res.end();
      }
    }
  });

  // Mount Vite Dev Middleware in Development or Serve Static Dist in Production
  if (!isProduction) {
    // Prevent vite-plugin-pwa dev entry point from calling import.meta.hot.send() when HMR is disabled
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(
        `export default function registerDevSW() {\n` +
          `  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {\n` +
          `    navigator.serviceWorker.getRegistrations().then((regs) => {\n` +
          `      for (const reg of regs) { reg.unregister().catch(() => {}); }\n` +
          `    }).catch(() => {});\n` +
          `  }\n` +
          `}\n`
      );
    });

    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(
        `self.addEventListener('install', () => { self.skipWaiting(); });\n` +
          `self.addEventListener('activate', () => {\n` +
          `  self.registration.unregister().then(() => self.clients.matchAll()).then((clients) => {\n` +
          `    clients.forEach((client) => { if (client.url && 'navigate' in client) client.navigate(client.url); });\n` +
          `  });\n` +
          `});\n`
      );
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json({
        id: '/',
        name: 'WaveChord Music',
        short_name: 'WaveChord',
        description:
          'High-fidelity multi-provider music streaming, local audio library, synced lyrics, and intelligent discovery.',
        theme_color: '#050507',
        background_color: '#050507',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      });
    });

    const { createServer: createViteServer } = await import('vite');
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

  cachedApp = app;
  return app;
}

async function startServer() {
  const app = await getApp();
  const httpServer = http.createServer(app);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`WaveChord server running on http://0.0.0.0:${PORT}`);
    // Pre-warm Explore categories catalog in background so Explore opens instantaneously
    void getExploreCategories().catch(() => {});
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start WaveChord server:', err);
    process.exit(1);
  });
}
