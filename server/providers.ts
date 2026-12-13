import type {
  AlbumSummary,
  ArtistSummary,
  HomeFeedPayload,
  MusicProviderId,
  ProviderStatus,
  ResolvedPlaybackPayload,
  SearchPlaylistSummary,
  SearchResponsePayload,
  Track,
} from '../src/types/music.ts';
import { apiCache } from './cache.ts';
import {
  getInnertubeAlbumDetails,
  getInnertubeArtistCatalog,
  searchInnertubeAlbums,
  searchInnertubeArtists,
  searchInnertubePlaylists,
  searchInnertubeSongs,
  searchInnertubeSoundtrackTracks,
  searchInnertubeVideos,
  searchInnertubeYouTubeCatalog,
} from './innertube.ts';
import { evaluateTrackMatch, extractRecordingVersions } from './trackMatcher.ts';

const AUDIUS_APP_NAME = 'WaveChord';
const AUDIUS_HOSTS = [
  'https://api.audius.co',
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
];

const YTMUSIC_SONGS_PARAMS = 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D';
const YTMUSIC_VIDEOS_PARAMS = 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D';

const SUPPORTED_LANGUAGES = [
  { language: 'Telugu', label: 'Telugu Hits', query: 'Telugu cinema hits Sid Sriram Thaman' },
  { language: 'Hindi', label: 'Hindi Essentials', query: 'Hindi Bollywood hits Arijit Singh' },
  { language: 'Tamil', label: 'Tamil Soundscapes', query: 'Tamil melody hits Anirudh' },
  { language: 'Malayalam', label: 'Malayalam Acoustics', query: 'Malayalam melody hits' },
  { language: 'Kannada', label: 'Kannada Favorites', query: 'Kannada hit songs' },
  { language: 'English', label: 'English Global', query: 'English pop indie acoustic hits' },
  { language: 'Punjabi', label: 'Punjabi Pulse', query: 'Punjabi hits Diljit Dosanjh' },
  { language: 'Korean', label: 'K-Pop & Korean', query: 'Korean K-Pop hits' },
];

const DAILY_MIX_CONFIGS = [
  {
    id: 'mix-midnight-focus',
    title: 'Midnight Focus',
    subtitle: 'Ambient electronic, piano, and deep instrumental calm',
    query: 'ambient chill instrumental lo-fi',
  },
  {
    id: 'mix-coastal-drive',
    title: 'Coastal Highway',
    subtitle: 'Warm indie, melodic synth, and dusk driving grooves',
    query: 'indie synthwave driving chill',
  },
  {
    id: 'mix-analog-sessions',
    title: 'Analog Sessions',
    subtitle: 'Acoustic soul, warm vinyl jazz, and vocal recordings',
    query: 'acoustic jazz soul vocal',
  },
];

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WaveChord/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// pure-JS DES-ECB decryption for JioSaavn encrypted_media_url -> aac.saavncdn.com
// Works in Node 18/20/22 without legacy OpenSSL flags and returns CORS-open AAC
// ============================================================================
const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];
const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];
const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2,
  59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36, 63, 55, 47, 39,
  31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37,
  29, 21, 13, 5, 28, 20, 12, 4,
];
const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
  26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
  51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11,
  12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21,
  22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];
const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];
const DES_S = [
  [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7,0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8,4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0,15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13],
  [15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10,3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5,0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15,13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9],
  [10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8,13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1,13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7,1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12],
  [7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15,13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9,10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4,3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14],
  [2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9,14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6,4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14,11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3],
  [12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11,10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8,9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6,4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13],
  [4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1,13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6,1,4,11,3,12,3,7,14,10,15,6,8,0,5,9,2,6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12],
  [13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7,1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2,7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8,2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11],
];
// Fix standard S7 row 2 entry (index 35 = 13)
DES_S[6][35] = 13;

const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];

function bytesToBits(buf: Uint8Array): number[] {
  const bits: number[] = [];
  for (let i = 0; i < buf.length; i++) {
    for (let b = 7; b >= 0; b--) bits.push((buf[i] >> b) & 1);
  }
  return bits;
}

function permuteBits(bits: number[], table: number[]): number[] {
  return table.map((idx) => bits[idx - 1]);
}

function buildDesDecryptSubkeys(keyStr: string): number[][] {
  const keyBits = bytesToBits(Buffer.from(keyStr, 'utf8'));
  const permKey = permuteBits(keyBits, DES_PC1);
  let C = permKey.slice(0, 28);
  let D = permKey.slice(28, 56);
  const subkeys: number[][] = [];
  for (let i = 0; i < 16; i++) {
    const s = DES_SHIFTS[i];
    C = C.slice(s).concat(C.slice(0, s));
    D = D.slice(s).concat(D.slice(0, s));
    subkeys.push(permuteBits(C.concat(D), DES_PC2));
  }
  return subkeys.reverse();
}

const SAAVN_DES_SUBKEYS = buildDesDecryptSubkeys('38346591');

function decryptDesBlock(blockBits: number[]): number[] {
  const ip = permuteBits(blockBits, DES_IP);
  let L = ip.slice(0, 32);
  let R = ip.slice(32, 64);
  for (let round = 0; round < 16; round++) {
    const eR = permuteBits(R, DES_E);
    const xored = eR.map((b, i) => b ^ SAAVN_DES_SUBKEYS[round][i]);
    const sOut: number[] = [];
    for (let box = 0; box < 8; box++) {
      const chunk = xored.slice(box * 6, box * 6 + 6);
      const row = (chunk[0] << 1) | chunk[5];
      const col = (chunk[1] << 3) | (chunk[2] << 2) | (chunk[3] << 1) | chunk[4];
      const val = DES_S[box][row * 16 + col];
      sOut.push((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1);
    }
    const fOut = permuteBits(sOut, DES_P);
    const nextR = L.map((b, i) => b ^ fOut[i]);
    L = R;
    R = nextR;
  }
  return permuteBits(R.concat(L), DES_FP);
}

export function decryptSaavnMediaUrl(encryptedBase64: string, has320 = true): string {
  try {
    const buf = Buffer.from(encryptedBase64.trim(), 'base64');
    if (buf.length < 8) return '';
    const outBytes: number[] = [];
    for (let offset = 0; offset < buf.length; offset += 8) {
      const block = buf.subarray(offset, offset + 8);
      if (block.length < 8) break;
      const decBits = decryptDesBlock(bytesToBits(block));
      for (let i = 0; i < 8; i++) {
        let byte = 0;
        for (let b = 0; b < 8; b++) byte = (byte << 1) | decBits[i * 8 + b];
        outBytes.push(byte);
      }
    }
    const pad = outBytes[outBytes.length - 1];
    const validLen = pad >= 1 && pad <= 8 ? outBytes.length - pad : outBytes.length;
    let url = Buffer.from(outBytes.slice(0, validLen)).toString('utf8').trim();
    const suffix = has320 ? '_320.mp4' : '_160.mp4';
    url = url
      .replace(/_96\.mp4|_160\.mp4|_320\.mp4/i, suffix)
      .replace(/^http:\/\//i, 'https://');
    if (!url.startsWith('https://')) return '';
    return url;
  } catch {
    return '';
  }
}

function upgradeSaavnArtwork(rawUrl?: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace(/^http:\/\//i, 'https://')
    .replace(/150x150|50x50/g, '500x500');
}

function capitalizeLanguage(raw?: string): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function mapSaavnTrack(item: any, languageHint?: string): Track | null {
  const encrypted = item?.more_info?.encrypted_media_url || item?.encrypted_media_url;
  if (!item?.id || !item?.title || !encrypted) return null;

  const is320 = String(item?.more_info?.['320kbps'] ?? 'true') === 'true';
  const streamUrl = decryptSaavnMediaUrl(String(encrypted), is320);
  if (!streamUrl) return null;

  const primaryArtists: any[] = item?.more_info?.artistMap?.primary_artists || [];
  const artistRoles: any[] = item?.more_info?.artistMap?.artists || [];
  const musicDirector = artistRoles.find((a: any) => a?.role === 'music')?.name || item?.more_info?.music;
  const singers = artistRoles.filter((a: any) => a?.role === 'singer').map((a: any) => a?.name);

  let artistNames = '';
  if (musicDirector && singers.length > 0) {
    const list = [musicDirector, ...singers.filter((s: string) => s !== musicDirector)];
    artistNames = list.map((n) => decodeHtmlEntities(String(n)).trim()).join(', ');
  } else if (primaryArtists.length > 0) {
    artistNames = primaryArtists
      .map((a) => decodeHtmlEntities(String(a?.name || '')).trim())
      .filter(Boolean)
      .join(', ');
  } else {
    artistNames = decodeHtmlEntities(String(musicDirector || item?.subtitle?.split(' - ')[0] || 'Artist'));
  }

  const title = decodeHtmlEntities(String(item.title)).trim();
  const album = decodeHtmlEntities(String(item?.more_info?.album || item?.album || 'Single')).trim();
  const duration = Number(item?.more_info?.duration || item?.duration || 0);
  const artwork = upgradeSaavnArtwork(item.image);
  const isExplicit = String(item.explicit_content) === '1';
  const language = capitalizeLanguage(item.language) || languageHint;

  return {
    id: sanitizeId(`saavn_${item.id}`),
    provider: 'saavn',
    title,
    artist: artistNames || 'Unknown Artist',
    album,
    artwork,
    duration,
    playbackRef: streamUrl,
    downloadUrl: streamUrl,
    externalUrl: item.perma_url ? String(item.perma_url) : undefined,
    language,
    releaseYear: item.year ? String(item.year).slice(0, 4) : undefined,
    isExplicit,
    isDownloadable: true,
    playbackStatus: 'full-audio',
    audioInfo: {
      codec: 'AAC',
      container: 'M4A/MP4',
      bitrateKbps: is320 ? 320 : 160,
      sampleRateHz: 44100,
      channels: 2,
      isLossless: false,
      sourceId: 'saavn',
      sourceName: 'JioSaavn',
      matchConfidence: 1,
    },
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: is320 ? '320 kbps AAC · Full Track' : '160 kbps AAC · Full Track',
    },
  };
}

export async function searchSaavn(
  query: string,
  limit = 14,
  options?: { languageHint?: string; explicitFilter?: boolean }
): Promise<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }> {
  const cacheKey = `saavn:search:${query.toLowerCase()}:${limit}:${Boolean(options?.explicitFilter)}`;
  const cached = apiCache.get<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }>(cacheKey);
  if (cached) return cached;

  try {
    const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=${limit}&p=1&q=${encodeURIComponent(query)}`;
    const json = (await fetchJsonWithTimeout(url, 7500)) as { results?: any[] };
    const results = Array.isArray(json?.results) ? json.results : [];

    const tracks: Track[] = [];
    const albumMap = new Map<string, AlbumSummary>();
    const artistMap = new Map<string, ArtistSummary>();

    for (const item of results) {
      const track = mapSaavnTrack(item, options?.languageHint);
      if (!track) continue;
      if (options?.explicitFilter && track.isExplicit) continue;
      tracks.push(track);

      const albumId = item?.more_info?.album_id;
      if (albumId && track.album && !albumMap.has(String(albumId))) {
        albumMap.set(String(albumId), {
          id: sanitizeId(`saavn_alb_${albumId}`),
          provider: 'saavn',
          title: track.album,
          artist: track.artist,
          artwork: track.artwork,
          releaseYear: track.releaseYear,
          language: track.language,
        });
      }

      const primaryArtists: any[] = item?.more_info?.artistMap?.primary_artists || [];
      for (const art of primaryArtists) {
        if (art?.id && art?.name && !artistMap.has(String(art.id))) {
          artistMap.set(String(art.id), {
            id: sanitizeId(`saavn_art_${art.id}`),
            provider: 'saavn',
            name: decodeHtmlEntities(String(art.name)),
            artwork: upgradeSaavnArtwork(art.image) || track.artwork,
          });
        }
      }
    }

    const payload = {
      tracks,
      albums: Array.from(albumMap.values()).slice(0, 10),
      artists: Array.from(artistMap.values()).slice(0, 10),
    };
    apiCache.set(cacheKey, payload, 10 * 60 * 1000);
    return payload;
  } catch {
    return { tracks: [], albums: [], artists: [] };
  }
}

async function fetchAudius(path: string): Promise<{ data?: any[] } | null> {
  for (const host of AUDIUS_HOSTS) {
    try {
      const separator = path.includes('?') ? '&' : '?';
      const url = `${host}${path}${separator}app_name=${AUDIUS_APP_NAME}`;
      const json = (await fetchJsonWithTimeout(url, 6500)) as { data?: any[] };
      if (json && Array.isArray(json.data)) {
        return json;
      }
    } catch {
      // Try next discovery node
    }
  }
  return null;
}

function mapAudiusTrack(item: any): Track | null {
  if (!item?.id || !item?.title) return null;
  if (item.is_streamable === false || item.access?.stream === false) return null;
  const artworkObj = item.artwork || {};
  const artwork =
    artworkObj['480x480'] ||
    artworkObj['1000x1000'] ||
    artworkObj['150x150'] ||
    '';
  const streamUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream?app_name=${AUDIUS_APP_NAME}`;
  const isDownloadable = Boolean(item.is_downloadable);

  return {
    id: sanitizeId(`audius_${item.id}`),
    provider: 'audius',
    title: String(item.title),
    artist: String(item.user?.name || 'Independent Artist'),
    album: String(item.mood || item.genre || 'Audius Single'),
    artwork,
    duration: Number(item.duration) || 0,
    playbackRef: streamUrl,
    downloadUrl: isDownloadable ? streamUrl : undefined,
    externalUrl: item.permalink ? `https://audius.co${item.permalink}` : undefined,
    genre: item.genre ? String(item.genre) : undefined,
    language: 'English',
    releaseYear: item.release_date ? String(item.release_date).slice(0, 4) : undefined,
    isExplicit: false,
    isDownloadable,
    playbackStatus: 'full-audio',
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: isDownloadable,
      isPreviewOnly: false,
      qualityLabel: 'Audius · Full Audio Stream',
    },
  };
}

export async function searchAudius(query: string, limit = 16): Promise<Track[]> {
  const cacheKey = `audius:search:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  const json = await fetchAudius(`/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}`);
  if (!json?.data) return [];
  const tracks = json.data
    .map(mapAudiusTrack)
    .filter((t): t is Track => Boolean(t));
  apiCache.set(cacheKey, tracks, 5 * 60 * 1000);
  return tracks;
}

export async function getAudiusTrending(limit = 18): Promise<Track[]> {
  const cacheKey = `audius:trending:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  const json = await fetchAudius(`/v1/tracks/trending?time=week&limit=${limit}`);
  if (!json?.data) return [];
  const tracks = json.data
    .map(mapAudiusTrack)
    .filter((t): t is Track => Boolean(t));
  apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
  return tracks;
}

function upgradeYouTubeThumb(thumbs: any[]): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  const best = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
  if (!best) return '';
  if (best.includes('googleusercontent.com')) {
    return best.replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
  }
  return best;
}

function parseClockDuration(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) return 0;
  const parts = trimmed.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Queries YouTube Music Innertube via YouTube.js (with raw WEB_REMIX fallback)
 * for worldwide song & official music video catalog discovery.
 */
export async function searchYouTubeMusic(
  query: string,
  limit = 10,
  options?: { mode?: 'songs' | 'videos'; languageHint?: string; gl?: string }
): Promise<Track[]> {
  const mode = options?.mode || 'videos';
  const gl = options?.gl || 'US';
  const cacheKey = `ytm:v2:${mode}:${gl}:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const ytjsTracks =
      mode === 'songs'
        ? await searchInnertubeSongs(query, limit, { languageHint: options?.languageHint })
        : await searchInnertubeVideos(query, limit, { languageHint: options?.languageHint });
    if (ytjsTracks.length > 0) {
      apiCache.set(cacheKey, ytjsTracks, 10 * 60 * 1000);
      return ytjsTracks;
    }
  } catch {
    // Fallback to direct WEB_REMIX below
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20241201.01.00',
            hl: 'en',
            gl,
          },
        },
        query,
        params: mode === 'videos' ? YTMUSIC_VIDEOS_PARAMS : YTMUSIC_SONGS_PARAMS,
      }),
    });

    if (!res.ok) return [];
    const json = (await res.json()) as any;
    const tabs = json?.contents?.tabbedSearchResultsRenderer?.tabs || [];
    const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    const shelf = sections.find((s: any) => s?.musicShelfRenderer)?.musicShelfRenderer;
    const items = Array.isArray(shelf?.contents) ? shelf.contents : [];

    const tracks: Track[] = [];
    for (const entry of items) {
      const item = entry?.musicResponsiveListItemRenderer;
      if (!item) continue;

      const titleRuns = item?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const title = String(titleRuns[0]?.text || '').trim();
      const videoId =
        item?.playlistItemData?.videoId ||
        titleRuns[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
        item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
          ?.watchEndpoint?.videoId;

      if (!videoId || !title) continue;

      const metaRuns = item?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const artists: string[] = [];
      let album = 'Music Video';
      let durationSec = 0;

      for (const run of metaRuns) {
        const text = String(run?.text || '').trim();
        if (!text || text === '•' || text === '&' || text === ',') continue;
        const pageType =
          run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
            ?.browseEndpointContextMusicConfig?.pageType;

        if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
          artists.push(text);
        } else if (pageType === 'MUSIC_PAGE_TYPE_ALBUM') {
          album = text;
        } else {
          const parsedDur = parseClockDuration(text);
          if (parsedDur > 0) {
            durationSec = parsedDur;
          } else if (
            artists.length === 0 &&
            !/^\d+(?:[.,]\d+)?[KMB]?\s*(views|plays)$/i.test(text) &&
            text !== 'Song' &&
            text !== 'Video'
          ) {
            artists.push(text);
          }
        }
      }

      const thumbs = item?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const artwork = upgradeYouTubeThumb(thumbs);
      const isExplicit = Boolean(
        item?.badges?.some(
          (b: any) => b?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE'
        )
      );

      tracks.push({
        id: sanitizeId(`ytm_${videoId}`),
        provider: 'youtube',
        title,
        artist: artists.length > 0 ? artists.join(', ') : 'YouTube Music',
        album,
        artwork,
        duration: durationSec,
        playbackRef: String(videoId),
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        language: options?.languageHint,
        isExplicit,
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
          qualityLabel: 'Official Music Video',
        },
      });

      if (tracks.length >= limit) break;
    }

    apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
    return tracks;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function upgradeItunesArtwork(url?: string): string {
  if (!url) return '';
  return url.replace(/100x100bb/g, '600x600bb').replace(/60x60bb/g, '600x600bb');
}

function mapItunesTrack(item: any, languageHint?: string): Track | null {
  if (!item?.trackId || !item?.trackName || !item?.previewUrl) return null;
  const isExplicit =
    item.trackExplicitness === 'explicit' || item.collectionExplicitness === 'explicit';
  const durationSec = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 30;

  return {
    id: sanitizeId(`itunes_${item.trackId}`),
    provider: 'itunes',
    title: String(item.trackName),
    artist: String(item.artistName || 'Unknown Artist'),
    album: String(item.collectionName || 'Single'),
    artwork: upgradeItunesArtwork(item.artworkUrl100),
    duration: durationSec > 0 ? durationSec : 0,
    playbackRef: String(item.previewUrl),
    externalUrl: item.trackViewUrl ? String(item.trackViewUrl) : undefined,
    genre: item.primaryGenreName ? String(item.primaryGenreName) : undefined,
    language: languageHint || undefined,
    releaseYear: item.releaseDate ? String(item.releaseDate).slice(0, 4) : undefined,
    isExplicit,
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
  };
}

export async function searchDeezerCatalog(
  query: string,
  limit = 16,
  options?: { explicitFilter?: boolean }
): Promise<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }> {
  const clean = query.trim();
  if (!clean) return { tracks: [], albums: [], artists: [] };
  const cacheKey = `deezer_cat_v1:${Boolean(options?.explicitFilter)}:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }>(cacheKey);
  if (cached) return cached;

  try {
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(clean)}&limit=${Math.min(limit, 25)}`;
    const json = (await fetchJsonWithTimeout(url, 5500)) as { data?: any[] };
    const items = Array.isArray(json?.data) ? json.data : [];

    const tracks: Track[] = [];
    const albumMap = new Map<string, AlbumSummary>();
    const artistMap = new Map<string, ArtistSummary>();

    for (const item of items) {
      if (!item?.id || !item?.title) continue;
      const isExplicit = Boolean(item.explicit_lyrics);
      if (options?.explicitFilter && isExplicit) continue;

      const artistName = String(item.artist?.name || 'Unknown Artist');
      const albumTitle = String(item.album?.title || 'Single');
      const artwork = String(
        item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || ''
      );
      const durationSec = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : 0;

      tracks.push({
        id: sanitizeId(`deezer_${item.id}`),
        provider: 'deezer',
        title: String(item.title),
        artist: artistName,
        album: albumTitle,
        artwork,
        duration: durationSec,
        playbackRef: String(item.preview || `deezer:${item.id}`),
        externalUrl: item.link ? String(item.link) : undefined,
        isrc: typeof item.isrc === 'string' && item.isrc.trim() ? item.isrc.trim() : undefined,
        isExplicit,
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
      });

      if (item.album?.id && item.album?.title) {
        const albId = sanitizeId(`deezer_alb_${item.album.id}`);
        if (!albumMap.has(albId)) {
          const rawDzType = String(item.album?.record_type || item.album?.type || '').toLowerCase();
          const dzRecordType: AlbumSummary['recordType'] =
            rawDzType === 'album' || rawDzType === 'single' || rawDzType === 'ep'
              ? rawDzType
              : undefined;
          albumMap.set(albId, {
            id: albId,
            provider: 'deezer',
            title: albumTitle,
            artist: artistName,
            artwork,
            recordType: dzRecordType,
          });
        }
      }

      if (item.artist?.id && item.artist?.name) {
        const artId = sanitizeId(`deezer_art_${item.artist.id}`);
        if (!artistMap.has(artId)) {
          artistMap.set(artId, {
            id: artId,
            provider: 'deezer',
            name: artistName,
            artwork: String(
              item.artist?.picture_xl || item.artist?.picture_big || item.artist?.picture_medium || artwork
            ),
          });
        }
      }
    }

    const payload = {
      tracks,
      albums: Array.from(albumMap.values()).slice(0, 10),
      artists: Array.from(artistMap.values()).slice(0, 10),
    };
    apiCache.set(cacheKey, payload, 8 * 60 * 1000);
    return payload;
  } catch {
    return { tracks: [], albums: [], artists: [] };
  }
}

export async function searchItunes(
  query: string,
  limit = 16,
  options?: { country?: string; languageHint?: string; explicitFilter?: boolean }
): Promise<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }> {
  const explicitParam = options?.explicitFilter ? 'No' : 'Yes';
  const countries = options?.country ? [options.country] : ['US', 'IN'];
  const cacheKey = `itunes_v2:${countries.join('_')}:${explicitParam}:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<{ tracks: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }>(cacheKey);
  if (cached) return cached;

  const resultsList = await Promise.all(
    countries.map(async (c) => {
      try {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}&country=${c}&explicit=${explicitParam}`;
        const json = (await fetchJsonWithTimeout(url, 6500)) as { results?: any[] };
        return Array.isArray(json?.results) ? json.results : [];
      } catch {
        return [];
      }
    })
  );

  const seenTrackIds = new Set<string>();
  const results: any[] = [];
  for (const item of resultsList.flat()) {
    const id = String(item?.trackId || '');
    if (id && !seenTrackIds.has(id)) {
      seenTrackIds.add(id);
      results.push(item);
    }
  }

  const tracks: Track[] = [];
  const albumMap = new Map<string, AlbumSummary>();
  const artistMap = new Map<string, ArtistSummary>();

  for (const item of results) {
    const track = mapItunesTrack(item, options?.languageHint);
    if (!track) continue;
    if (options?.explicitFilter && track.isExplicit) continue;
    tracks.push(track);

    if (item.collectionId && item.collectionName && !albumMap.has(String(item.collectionId))) {
      const colName = String(item.collectionName);
      const count = item.trackCount ? Number(item.trackCount) : undefined;
      albumMap.set(String(item.collectionId), {
        id: sanitizeId(`itunes_alb_${item.collectionId}`),
        provider: 'itunes',
        title: colName,
        artist: String(item.artistName || 'Various Artists'),
        artwork: track.artwork,
        releaseYear: track.releaseYear,
        trackCount: count,
        language: options?.languageHint,
        recordType: inferAlbumRecordType({ title: colName, trackCount: count }),
      });
    }

    if (item.artistId && item.artistName && !artistMap.has(String(item.artistId))) {
      artistMap.set(String(item.artistId), {
        id: sanitizeId(`itunes_art_${item.artistId}`),
        provider: 'itunes',
        name: String(item.artistName),
        artwork: track.artwork,
        genre: track.genre,
      });
    }
  }

  const payload = {
    tracks,
    albums: Array.from(albumMap.values()).slice(0, 10),
    artists: Array.from(artistMap.values()).slice(0, 10),
  };
  apiCache.set(cacheKey, payload, 10 * 60 * 1000);
  return payload;
}

function inferAlbumRecordType(opts: {
  rawType?: unknown;
  title?: string;
  trackCount?: number;
}): AlbumSummary['recordType'] {
  const raw = String(opts.rawType || '').trim().toLowerCase();
  if (raw === 'album' || raw === 'single' || raw === 'ep') return raw;
  const title = String(opts.title || '');
  if (/\s[-–—]\s*ep\b|\(ep\)|\[ep\]/i.test(title)) return 'ep';
  if (/\s[-–—]\s*single\b|\(single\)|\[single\]/i.test(title)) return 'single';
  if (typeof opts.trackCount === 'number' && opts.trackCount === 1) return 'single';
  if (typeof opts.trackCount === 'number' && opts.trackCount >= 7) return 'album';
  return undefined;
}

async function searchItunesAlbums(
  query: string,
  limit = 10,
  options?: { country?: string; languageHint?: string; explicitFilter?: boolean }
): Promise<AlbumSummary[]> {
  const country = options?.country || 'US';
  const explicitParam = options?.explicitFilter ? 'No' : 'Yes';
  const cacheKey = `itunes_alb_v1:${country}:${explicitParam}:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<AlbumSummary[]>(cacheKey);
  if (cached) return cached;

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&limit=${limit}&country=${country}&explicit=${explicitParam}`;
    const json = (await fetchJsonWithTimeout(url, 5500)) as { results?: any[] };
    const results = Array.isArray(json?.results) ? json.results : [];
    const albums: AlbumSummary[] = [];

    for (const item of results) {
      if (!item?.collectionId || !item?.collectionName) continue;
      if (options?.explicitFilter && item.collectionExplicitness === 'explicit') continue;
      const artistName = String(item.artistName || '').trim();
      if (!artistName || /^various artists$/i.test(artistName)) continue;
      const title = String(item.collectionName).trim();
      const artwork = upgradeItunesArtwork(item.artworkUrl100);
      if (!artwork) continue;
      const trackCount = item.trackCount ? Number(item.trackCount) : undefined;
      albums.push({
        id: sanitizeId(`itunes_alb_${item.collectionId}`),
        provider: 'itunes',
        title,
        artist: artistName,
        artwork,
        releaseYear: item.releaseDate ? String(item.releaseDate).slice(0, 4) : undefined,
        trackCount,
        language: options?.languageHint,
        recordType: inferAlbumRecordType({ title, trackCount }),
      });
    }

    apiCache.set(cacheKey, albums, 15 * 60 * 1000);
    return albums;
  } catch {
    return [];
  }
}

export async function searchJamendo(query: string, limit = 14): Promise<Track[]> {
  const clientId = process.env.JAMENDO_CLIENT_ID?.trim() || '56d30c95';

  const cacheKey = `jamendo:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=${limit}&search=${encodeURIComponent(query)}&audioformat=mp32`;
  const json = (await fetchJsonWithTimeout(url, 7000)) as { results?: any[] };
  const results = Array.isArray(json?.results) ? json.results : [];

  const tracks: Track[] = results
    .filter((item) => item?.id && item?.audio)
    .map((item) => {
      const downloadable = Boolean(item.audiodownload_allowed && item.audiodownload);
      return {
        id: sanitizeId(`jamendo_${item.id}`),
        provider: 'jamendo' as MusicProviderId,
        title: String(item.name || 'Untitled'),
        artist: String(item.artist_name || 'Jamendo Artist'),
        album: String(item.album_name || 'Jamendo Release'),
        artwork: String(item.album_image || item.image || ''),
        duration: Number(item.duration) || 0,
        playbackRef: String(item.audio),
        downloadUrl: downloadable ? String(item.audiodownload) : undefined,
        externalUrl: item.shareurl ? String(item.shareurl) : undefined,
        releaseYear: item.releasedate ? String(item.releasedate).slice(0, 4) : undefined,
        isExplicit: false,
        isDownloadable: downloadable,
        playbackStatus: 'full-audio' as const,
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: downloadable,
          isPreviewOnly: false,
          qualityLabel: 'Jamendo · 320 kbps CC Audio',
        },
      };
    });

  apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
  return tracks;
}

function parseIsoDuration(iso: string): number {
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return h * 3600 + m * 60 + s;
}

export async function searchYouTube(query: string, limit = 10): Promise<Track[]> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) return [];

  const cacheKey = `youtube:${query.toLowerCase()}:${limit}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=${limit}&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
  const searchJson = (await fetchJsonWithTimeout(searchUrl, 7000)) as { items?: any[] };
  const items = Array.isArray(searchJson?.items) ? searchJson.items : [];
  const videoIds = items.map((i) => i?.id?.videoId).filter(Boolean);
  if (videoIds.length === 0) return [];

  const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoIds.join(',')}&key=${encodeURIComponent(apiKey)}`;
  const detailsJson = (await fetchJsonWithTimeout(detailsUrl, 7000)) as { items?: any[] };
  const durationById = new Map<string, number>();
  for (const d of detailsJson?.items || []) {
    if (d?.id && d?.contentDetails?.duration) {
      durationById.set(d.id, parseIsoDuration(d.contentDetails.duration));
    }
  }

  const tracks: Track[] = items
    .filter((i) => i?.id?.videoId && i?.snippet?.title)
    .map((i) => {
      const videoId = String(i.id.videoId);
      const thumbs = i.snippet.thumbnails || {};
      const artwork = thumbs.high?.url || thumbs.medium?.url || thumbs.default?.url || '';
      return {
        id: sanitizeId(`youtube_${videoId}`),
        provider: 'youtube' as MusicProviderId,
        title: String(i.snippet.title),
        artist: String(i.snippet.channelTitle || 'YouTube Music'),
        album: 'YouTube Music Video',
        artwork,
        duration: durationById.get(videoId) || 0,
        playbackRef: videoId,
        externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
        releaseYear: i.snippet.publishedAt ? String(i.snippet.publishedAt).slice(0, 4) : undefined,
        isExplicit: false,
        isDownloadable: false,
        playbackStatus: 'official-video' as const,
        capabilities: {
          audioOnly: false,
          requiresVisibleVideo: true,
          supportsEqualizer: false,
          supportsVisualizer: false,
          supportsCrossfade: false,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: false,
          isPreviewOnly: false,
          qualityLabel: 'Official Music Video',
        },
      };
    });

  apiCache.set(cacheKey, tracks, 10 * 60 * 1000);
  return tracks;
}

// --- Normalization & Accurate Full-Length Audio Matching ---

function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(from\s+[^)]+\)|\[[^\]]*\]|\(feat\.?[^)]+\)|\(ft\.?[^)]+\)/gi, ' ')
    .replace(/-\s*from\s+["']?[^"']+["']?/gi, ' ')
    .replace(/[^a-z0-9\u0C00-\u0C7F\u0900-\u097F\u0B80-\u0BFF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i;
    for (let j = 1; j <= b.length; j++) {
      const val = a[i - 1] === b[j - 1] ? row[j - 1] : Math.min(row[j - 1], row[j], prev) + 1;
      row[j - 1] = prev;
      prev = val;
    }
    row[b.length] = prev;
  }
  return row[b.length];
}

function stringSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;
  if (na.includes(nb) || nb.includes(na)) return 0.88;
  const maxLen = Math.max(na.length, nb.length);
  const dist = levenshteinDistance(na, nb);
  return Math.max(0, 1 - dist / maxLen);
}

function tokenOverlapScore(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;
  if (nb.includes(na) || na.includes(nb)) return 0.85;
  const setA = new Set(na.split(' ').filter((w) => w.length > 1));
  const setB = new Set(nb.split(' ').filter((w) => w.length > 1));
  if (setA.size === 0 || setB.size === 0) return 0;
  let hits = 0;
  for (const w of setA) {
    if (setB.has(w)) hits++;
  }
  return hits / Math.max(setA.size, setB.size);
}

const COMPILATION_KEYWORDS = [
  'summer hot',
  'romantic waves',
  'top 10',
  'top 20',
  'top 50',
  'top 100',
  'best of',
  'greatest hits',
  'valentines',
  'valentine special',
  'world music day',
  'superhits',
  'blockbuster tollywood',
  'hits 20',
  'party hits',
  'weekend party',
  'wedding hits',
  'compilation',
  'various artists',
  'essential hits',
  'dance hits',
];

function isCompilationAlbum(albumTitle?: string): boolean {
  if (!albumTitle) return false;
  const lower = albumTitle.toLowerCase();
  return COMPILATION_KEYWORDS.some((kw) => lower.includes(kw));
}

const UNWANTED_VARIANT_WORDS = [
  'remix',
  'slowed',
  'reverb',
  '8d',
  'lofi',
  'lo-fi',
  'karaoke',
  'cover',
  'mashup',
  'sped up',
  'nightcore',
  'instrumental',
  'ringtone',
  'teaser',
  'trailer',
  'status',
];

const KNOWN_ORIGINALS: Record<string, string> = {
  starboy: 'The Weeknd',
  'blinding lights': 'The Weeknd',
  faded: 'Alan Walker',
  'gangnam style': 'PSY',
  despacito: 'Luis Fonsi',
  'shape of you': 'Ed Sheeran',
  chuttamalle: 'Anirudh Ravichander',
  'fear song': 'Anirudh Ravichander',
  daavudi: 'Anirudh Ravichander',
  'ayudha pooja': 'Anirudh Ravichander',
  'arjan vailly': 'Bhupinder Babbal',
  'hua main': 'Pritam',
  satranga: 'Arijit Singh',
  'pehle bhi main': 'Vishal Mishra',
  'jamal kudu': 'Harshavardhan Rameshwar',
  kalyani: 'ARJN',
  'bad guy': 'Billie Eilish',
  'someone like you': 'Adele',
  'rolling in the deep': 'Adele',
  'dance monkey': 'Tones and I',
  'uptown funk': 'Mark Ronson',
  'see you again': 'Wiz Khalifa',
  believer: 'Imagine Dragons',
  'counting stars': 'OneRepublic',
  thunder: 'Imagine Dragons',
  levitating: 'Dua Lipa',
  stay: 'The Kid LAROI',
  perfect: 'Ed Sheeran',
  senorita: 'Shawn Mendes',
  rockstar: 'Post Malone',
  sunflower: 'Post Malone',
  'save your tears': 'The Weeknd',
  'die for you': 'The Weeknd',
  'one dance': 'Drake',
  'gods plan': 'Drake',
  closer: 'The Chainsmokers',
  memories: 'Maroon 5',
  heathens: 'Twenty One Pilots',
  shallow: 'Lady Gaga',
};

export function detectSoundtrackIntent(query: string): { isSoundtrack: boolean; movieTitle: string } {
  const clean = query.trim();
  const m1 = clean.match(
    /^(.+?)\s+(?:original\s+motion\s+picture\s+soundtrack|original\s+soundtrack|movie\s+songs?|movie\s+soundtrack|soundtrack|film\s+songs?|movie|ost|songs?)$/i
  );
  if (m1 && m1[1] && m1[1].trim().length >= 2) {
    return { isSoundtrack: true, movieTitle: m1[1].trim() };
  }
  const m2 = clean.match(/^(?:original\s+soundtrack\s+(?:of|for)|soundtrack\s+(?:of|for)|songs?\s+(?:of|from|in))\s+(.+)$/i);
  if (m2 && m2[1] && m2[1].trim().length >= 2) {
    return { isSoundtrack: true, movieTitle: m2[1].trim() };
  }
  return { isSoundtrack: false, movieTitle: '' };
}

export async function searchSaavnSoundtrack(
  movieName: string,
  explicitFilter = false
): Promise<Track[]> {
  const cacheKey = `saavn_ost:${movieName.toLowerCase()}:${explicitFilter}`;
  const cached = apiCache.get<Track[]>(cacheKey);
  if (cached) return cached;

  try {
    const albSearchUrl = `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=6&p=1&q=${encodeURIComponent(movieName)}`;
    const json = (await fetchJsonWithTimeout(albSearchUrl, 6500)) as { results?: any[] };
    const albums = Array.isArray(json?.results) ? json.results : [];
    if (albums.length === 0) return [];

    const normMovie = normalizeText(movieName);
    const matchingAlbums = albums.filter((a) => {
      const tNorm = normalizeText(a.title);
      return tNorm.includes(normMovie) || normMovie.includes(tNorm);
    });

    const targetAlbums = matchingAlbums.length > 0 ? matchingAlbums.slice(0, 2) : [albums[0]];
    const allTracks: Track[] = [];

    for (const alb of targetAlbums) {
      if (!alb?.id) continue;
      try {
        const albDetUrl = `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&albumid=${alb.id}`;
        const detJson = (await fetchJsonWithTimeout(albDetUrl, 6500)) as any;
        const list = Array.isArray(detJson?.list) ? detJson.list : [];
        for (const item of list) {
          const tr = mapSaavnTrack(item);
          if (tr) {
            if (explicitFilter && tr.isExplicit) continue;
            allTracks.push(tr);
          }
        }
      } catch {
        // Skip
      }
    }

    apiCache.set(cacheKey, allTracks, 15 * 60 * 1000);
    return allTracks;
  } catch {
    return [];
  }
}

export async function verifyRecordingWithMusicBrainz(title: string, artist: string): Promise<{
  verified: boolean;
  firstReleaseDate?: string;
  artistCredit?: string;
  releaseTitle?: string;
} | null> {
  const cacheKey = `mbz:${normalizeText(title)}_${normalizeText(artist)}`;
  const cached = apiCache.get<any>(cacheKey);
  if (cached) return cached;

  try {
    const q = `recording:"${encodeURIComponent(title)}" AND artist:"${encodeURIComponent(artist)}"`;
    const url = `https://musicbrainz.org/ws/2/recording?query=${q}&fmt=json&limit=3`;
    const json = (await fetchJsonWithTimeout(url, 5000)) as any;
    const recordings = Array.isArray(json?.recordings) ? json.recordings : [];
    if (recordings.length === 0) return null;

    const rec = recordings[0];
    const firstRel = rec.releases?.[0];
    const res = {
      verified: true,
      firstReleaseDate: rec['first-release-date'] || firstRel?.date,
      artistCredit: rec['artist-credit']?.[0]?.name,
      releaseTitle: firstRel?.title,
    };
    apiCache.set(cacheKey, res, 24 * 60 * 60 * 1000);
    return res;
  } catch {
    return null;
  }
}

function scoreMatchCandidate(
  candidate: Track,
  target: { title: string; artist: string; album?: string; duration?: number }
): number {
  if (candidate.capabilities.isPreviewOnly || candidate.capabilities.requiresVisibleVideo) {
    return -100;
  }

  const titleScore = Math.max(
    tokenOverlapScore(target.title, candidate.title),
    stringSimilarity(target.title, candidate.title)
  );
  if (titleScore < 0.45) return -50;

  const artistScore = tokenOverlapScore(target.artist, candidate.artist);
  const albumScore = target.album ? tokenOverlapScore(target.album, candidate.album) : 0;

  let score = titleScore * 60 + artistScore * 30 + albumScore * 10;

  const targetLower = target.title.toLowerCase();
  const candLower = `${candidate.title} ${candidate.album} ${candidate.artist}`.toLowerCase();
  for (const word of UNWANTED_VARIANT_WORDS) {
    if (candLower.includes(word) && !targetLower.includes(word)) {
      score -= 48;
    }
  }

  if (isCompilationAlbum(candidate.album)) {
    score -= 35;
  }

  if (candidate.duration > 60) {
    score += 12;
  } else if (candidate.duration > 0 && candidate.duration <= 35) {
    score -= 25;
  }

  if (target.duration && target.duration > 40 && candidate.duration > 40) {
    const diff = Math.abs(target.duration - candidate.duration);
    if (diff <= 12) score += 12;
    else if (diff > 60) score -= 18;
  }

  return score;
}

/**
 * Separates metadata discovery from full-length AUDIO playback source resolution.
 * Resolves strictly to direct full-length audio streams (Saavn 320kbps AAC, Audius, Jamendo).
 * Never resolves an audio track to an embedded YouTube video or 30-second preview.
 */
export async function resolveFullPlaybackSource(params: {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  language?: string;
}): Promise<ResolvedPlaybackPayload> {
  const cleanTitle = params.title
    .replace(/\(from\s+[^)]+\)|\[[^\]]*\]/gi, ' ')
    .replace(/-\s*from\s+.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanArtist = params.artist.split(/[,&]/)[0].trim();
  const query = `${cleanTitle} ${cleanArtist}`.trim();
  if (!query) {
    return { resolved: false, sourceType: 'unavailable', track: null, reason: 'Missing track metadata.' };
  }

  const cacheKey = `resolve:audio:v4:${query.toLowerCase()}:${params.language || ''}`;
  const cached = apiCache.get<ResolvedPlaybackPayload>(cacheKey);
  if (cached) return cached;

  const [saavnRes, audiusRes, jamendoRes] = await Promise.allSettled([
    searchSaavn(query, 8, { languageHint: params.language }),
    searchAudius(query, 6),
    searchJamendo(query, 6),
  ]);

  const audioCandidates: Track[] = [
    ...(saavnRes.status === 'fulfilled' ? saavnRes.value.tracks : []),
    ...(audiusRes.status === 'fulfilled' ? audiusRes.value : []),
    ...(jamendoRes.status === 'fulfilled' ? jamendoRes.value : []),
  ];

  let bestAudio: { track: Track; score: number } | null = null;
  for (const cand of audioCandidates) {
    const sc = scoreMatchCandidate(cand, params);
    if (!bestAudio || sc > bestAudio.score) {
      bestAudio = { track: cand, score: sc };
    }
  }

  // Require solid title + artist confidence so wrong covers/remixes never play
  const threshold = bestAudio?.track.provider === 'saavn' ? 50 : 70;
  if (bestAudio && bestAudio.score >= threshold) {
    const result: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'full-audio',
      track: {
        ...bestAudio.track,
        language: params.language || bestAudio.track.language,
      },
    };
    apiCache.set(cacheKey, result, 15 * 60 * 1000);
    return result;
  }

  const fallback: ResolvedPlaybackPayload = {
    resolved: false,
    sourceType: 'unavailable',
    track: null,
    reason: 'Full-length audio stream is unavailable for this track across connected audio providers.',
  };
  apiCache.set(cacheKey, fallback, 5 * 60 * 1000);
  return fallback;
}

function deduplicateAudioTracks(tracks: Track[], allowRemixVideos = false): Track[] {
  const map = new Map<string, Track>();
  for (const t of tracks) {
    if (t.capabilities.requiresVisibleVideo && !allowRemixVideos) continue;
    const normTitle = normalizeText(t.title);
    const primaryArtist = normalizeText(t.artist.split(/[,&]/)[0] || t.artist);
    const key = `${normTitle}__${primaryArtist}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, t);
      continue;
    }

    const existingArtistCount = existing.artist.split(/[,&]/).filter((s) => s.trim().length > 0).length;
    const nextArtistCount = t.artist.split(/[,&]/).filter((s) => s.trim().length > 0).length;
    const durDiff =
      existing.duration > 40 && t.duration > 40 ? Math.abs(existing.duration - t.duration) : 0;

    // Never let an unverified extra-collaborator upload (e.g. "Artist, Random") overwrite a solo/canonical recording
    if (nextArtistCount > existingArtistCount && durDiff > 15 && !t.isrc) {
      continue;
    }

    // Conversely, if a canonical solo/ISRC catalog entry arrives later for an unverified multi-artist upload with wrong duration, prefer canonical metadata
    const existingLooksLikeFakeCollab =
      existingArtistCount > nextArtistCount &&
      durDiff > 15 &&
      !existing.isrc &&
      (t.provider === 'deezer' || t.provider === 'itunes' || t.provider === 'youtube' || Boolean(t.isrc));

    const mergedMeta = {
      artwork: existing.artwork || t.artwork,
      isrc: existing.isrc || t.isrc,
      videoId: existing.videoId || t.videoId,
      duration: existingLooksLikeFakeCollab
        ? t.duration
        : existing.duration > 40
        ? existing.duration
        : t.duration > 40
        ? t.duration
        : existing.duration || t.duration,
      releaseYear: existing.releaseYear || t.releaseYear,
    };

    const existingFull = !existing.capabilities.isPreviewOnly && existing.playbackStatus === 'full-audio';
    const nextFull = !t.capabilities.isPreviewOnly && t.playbackStatus === 'full-audio';

    if (existingLooksLikeFakeCollab) {
      map.set(key, {
        ...t,
        ...mergedMeta,
        artwork: t.artwork || existing.artwork,
      });
    } else if (!existingFull && nextFull && durDiff <= 15 && nextArtistCount <= existingArtistCount) {
      map.set(key, { ...t, ...mergedMeta, artwork: t.artwork || existing.artwork });
    } else if (existingFull && nextFull && isCompilationAlbum(existing.album) && !isCompilationAlbum(t.album)) {
      map.set(key, { ...t, ...mergedMeta });
    } else {
      map.set(key, { ...existing, ...mergedMeta });
    }
  }
  return Array.from(map.values());
}

export function getProviderStatuses(): ProviderStatus[] {
  return [
    {
      id: 'saavn',
      name: 'Saavn 320 kbps Full-Length Audio',
      configured: true,
      mode: 'active',
      description: 'Full-length 320 kbps AAC direct audio streaming for Telugu, Hindi, Tamil, English & regional catalogs with Web Audio 5-band EQ.',
    },
    {
      id: 'audius',
      name: 'Audius Open Streaming',
      configured: true,
      mode: 'active',
      description: 'Full-length independent audio streaming and licensed offline downloads with 5-band Web Audio EQ.',
    },
    {
      id: 'local',
      name: 'Local Device Library (IndexedDB)',
      configured: true,
      mode: 'active',
      description: 'Import local MP3, FLAC, WAV, OGG, M4A files and .lrc lyrics with full offline playback and Web Audio EQ.',
    },
    {
      id: 'lrclib',
      name: 'LRCLIB Synchronized Lyrics',
      configured: true,
      mode: 'active',
      description: 'Time-synced and plain lyrics lookup plus custom .lrc file import.',
    },
    {
      id: 'itunes',
      name: 'Apple Music / iTunes Metadata',
      configured: true,
      mode: 'active',
      description: 'High-resolution album & artist metadata resolved automatically to full-length audio streams.',
    },
    {
      id: 'jamendo',
      name: 'Jamendo Licensed Audio',
      configured: Boolean(process.env.JAMENDO_CLIENT_ID?.trim()),
      mode: process.env.JAMENDO_CLIENT_ID?.trim() ? 'active' : 'optional-unconfigured',
      description: 'Creative Commons full-length tracks & downloads. Optional server config (JAMENDO_CLIENT_ID).',
    },
    {
      id: 'youtube_music',
      name: 'YouTube Music Catalog (Innertube)',
      configured: true,
      mode: 'active',
      description: 'Worldwide catalog discovery, albums, artists, soundtracks, music videos, and Up Next radio via YouTube.js.',
    },
    {
      id: 'spotify',
      name: 'Spotify Connect & Catalog',
      configured: Boolean(process.env.SPOTIFY_CLIENT_ID?.trim()),
      mode: process.env.SPOTIFY_CLIENT_ID?.trim() ? 'active' : 'optional-unconfigured',
      description: 'Optional official Spotify OAuth for playlists, track ID, and Premium Web Playback SDK.',
    },
    {
      id: 'gemini',
      name: 'WaveChord AI (Gemini)',
      configured: Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      mode:
        process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
          ? 'active'
          : 'optional-unconfigured',
      description: 'Natural-language music discovery resolved against full-length audio catalogs.',
    },
  ];
}

export async function buildHomeFeed(options: {
  languages?: string[];
  explicitFilter?: boolean;
}): Promise<HomeFeedPayload> {
  const selectedLangs =
    options.languages && options.languages.length > 0
      ? options.languages
      : ['English', 'Telugu', 'Hindi', 'Tamil', 'Korean'];
  const cacheKey = `home:audio:v5:${selectedLangs.join(',')}:${Boolean(options.explicitFilter)}`;
  const cached = apiCache.get<HomeFeedPayload>(cacheKey);
  if (cached) return cached;

  const providerErrors: { provider: string; message: string }[] = [];

  const [
    saavnTopRes,
    audiusTrendingRes,
    discoverAudiusRes,
    globalItunesRes,
    eastAsiaItunesRes,
    ytmGlobalAlbumsRes,
    ...langResults
  ] = await Promise.allSettled([
    searchSaavn(`${selectedLangs[0] || 'English'} top hits acoustic pop melody`, 14, {
      languageHint: selectedLangs[0],
      explicitFilter: options.explicitFilter,
    }),
    getAudiusTrending(14),
    searchAudius('electronic acoustic melodic', 12),
    searchItunesAlbums('2025 2026 pop r&b hip hop', 10, {
      country: 'US',
      languageHint: 'English',
      explicitFilter: options.explicitFilter,
    }),
    searchItunesAlbums('k-pop j-pop global indie', 8, {
      country: 'US',
      explicitFilter: options.explicitFilter,
    }),
    searchInnertubeAlbums(`${selectedLangs.slice(0, 2).join(' ')} music`, 10),
    ...SUPPORTED_LANGUAGES.map(async (lang) => {
      const saavnData = await searchSaavn(lang.query, 10, {
        languageHint: lang.language,
        explicitFilter: options.explicitFilter,
      });
      return {
        ...lang,
        tracks: deduplicateAudioTracks(saavnData.tracks),
        albums: saavnData.albums,
        artists: saavnData.artists,
      };
    }),
  ]);

  const saavnTop = saavnTopRes.status === 'fulfilled' ? saavnTopRes.value : { tracks: [], albums: [], artists: [] };
  const audiusTrending = audiusTrendingRes.status === 'fulfilled' ? audiusTrendingRes.value : [];
  if (audiusTrendingRes.status === 'rejected') {
    providerErrors.push({ provider: 'Audius', message: 'Audius trending feed temporarily unavailable.' });
  }

  const discoverNew = discoverAudiusRes.status === 'fulfilled' ? discoverAudiusRes.value : [];
  const globalItunesAlbums = globalItunesRes.status === 'fulfilled' ? globalItunesRes.value : [];
  const eastAsiaItunesAlbums = eastAsiaItunesRes.status === 'fulfilled' ? eastAsiaItunesRes.value : [];
  const ytmGlobalAlbums = ytmGlobalAlbumsRes.status === 'fulfilled' ? ytmGlobalAlbumsRes.value : [];

  const languageCollections: HomeFeedPayload['languageCollections'] = [];
  const featuredAlbumsMap = new Map<string, AlbumSummary>();
  const popularArtistsMap = new Map<string, ArtistSummary>();

  const pushFeaturedAlbum = (alb?: AlbumSummary) => {
    if (!alb?.title || !alb.artwork) return;
    const normTitle = alb.title
      .toLowerCase()
      .replace(/\s*[-–—]\s*(single|ep)\b|\((single|ep)\)|\[(single|ep)\]/gi, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const primaryArtist = alb.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim().toLowerCase();
    const dedupeKey = `${normTitle}::${primaryArtist}`;
    if (!normTitle || featuredAlbumsMap.has(dedupeKey)) return;
    featuredAlbumsMap.set(dedupeKey, alb);
  };

  for (const ar of saavnTop.artists) popularArtistsMap.set(ar.id, ar);

  const regionalAlbums: AlbumSummary[] = [...saavnTop.albums];
  for (const res of langResults) {
    if (res.status === 'fulfilled' && res.value.tracks.length > 0) {
      languageCollections.push({
        language: res.value.language,
        label: res.value.label,
        tracks: res.value.tracks,
      });
      regionalAlbums.push(...res.value.albums.slice(0, 3));
      for (const art of res.value.artists.slice(0, 3)) {
        if (!popularArtistsMap.has(art.id)) popularArtistsMap.set(art.id, art);
      }
    }
  }

  // Interleave global iTunes, YouTube Music, East-Asian/Indie, and multi-language regional albums
  const maxPoolLen = Math.max(
    globalItunesAlbums.length,
    ytmGlobalAlbums.length,
    eastAsiaItunesAlbums.length,
    regionalAlbums.length
  );
  for (let i = 0; i < maxPoolLen; i++) {
    pushFeaturedAlbum(globalItunesAlbums[i]);
    pushFeaturedAlbum(ytmGlobalAlbums[i]);
    pushFeaturedAlbum(regionalAlbums[i]);
    pushFeaturedAlbum(eastAsiaItunesAlbums[i]);
  }

  const dailyMixesSettled = await Promise.allSettled(
    DAILY_MIX_CONFIGS.map(async (mix) => {
      const [saavnMix, audiusMix] = await Promise.allSettled([
        searchSaavn(mix.query, 4, { explicitFilter: options.explicitFilter }),
        searchAudius(mix.query, 6),
      ]);
      const sTracks = saavnMix.status === 'fulfilled' ? saavnMix.value.tracks : [];
      const aTracks = audiusMix.status === 'fulfilled' ? audiusMix.value : [];
      const combined = deduplicateAudioTracks([...sTracks, ...aTracks]);
      const validTracks = combined.length > 0 ? combined : audiusTrending.slice(0, 6);
      const art = validTracks.find((t) => Boolean(t.artwork))?.artwork || '';
      return {
        id: mix.id,
        title: mix.title,
        subtitle: mix.subtitle,
        artwork: art,
        tracks: validTracks,
      };
    })
  );

  const dailyMixes = dailyMixesSettled
    .filter((r): r is PromiseFulfilledResult<HomeFeedPayload['dailyMixes'][number]> => r.status === 'fulfilled')
    .map((r) => r.value);

  const preferredLangTracks = languageCollections
    .filter((c) => selectedLangs.includes(c.language))
    .flatMap((c) => c.tracks.slice(0, 3));

  const recommended = deduplicateAudioTracks([
    ...preferredLangTracks,
    ...saavnTop.tracks.slice(0, 6),
    ...audiusTrending.filter((t) => Boolean(t.artwork)).slice(0, 6),
  ]).slice(0, 14);

  const trendingPool = deduplicateAudioTracks([
    ...saavnTop.tracks.filter((t) => Boolean(t.artwork)),
    ...preferredLangTracks.filter((t) => Boolean(t.artwork)),
    ...audiusTrending.filter((t) => Boolean(t.artwork)),
  ]);

  const payload: HomeFeedPayload = {
    trending: trendingPool,
    recommended,
    featuredAlbums: Array.from(featuredAlbumsMap.values()).slice(0, 24),
    popularArtists: Array.from(popularArtistsMap.values()).slice(0, 12),
    discoverNew: discoverNew.filter((t) => Boolean(t.artwork)).length > 0
      ? discoverNew.filter((t) => Boolean(t.artwork))
      : saavnTop.tracks.slice(0, 10),
    dailyMixes,
    languageCollections,
    providerErrors: providerErrors.length > 0 ? providerErrors : undefined,
  };

  apiCache.set(cacheKey, payload, 8 * 60 * 1000);
  return payload;
}

/**
 * Preserves version/modifier words inside parentheses and brackets (e.g. [Slowed + Reverb], (Remix), [Mashup])
 * while stripping only non-musical upload boilerplate (Official Video, Lyric Video, 4K, HD).
 */
function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(
      /\((?:official\s+)?(?:music\s+video|video|audio|lyric\s+video|lyrics|visualizer|hd|4k|hq|full\s+video)\)/gi,
      ' '
    )
    .replace(
      /\[(?:official\s+)?(?:music\s+video|video|audio|lyric\s+video|lyrics|visualizer|hd|4k|hq|full\s+video)\]/gi,
      ' '
    )
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(
      /[^a-z0-9\u0C00-\u0C7F\u0900-\u097F\u0B80-\u0BFF\u0D00-\u0D7F\u0C80-\u0CFF\u0A00-\u0A7F\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FAF\s]/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export type SearchVersionModifier =
  | 'slowed'
  | 'reverb'
  | 'remix'
  | 'mashup'
  | 'sped_up'
  | 'nightcore'
  | 'cover'
  | 'dubbed'
  | 'instrumental'
  | 'extended'
  | 'acoustic'
  | 'lofi'
  | '8d'
  | 'live';

function extractSearchVersionTags(text: string): Set<SearchVersionModifier> {
  const tags = new Set<SearchVersionModifier>();
  const lower = String(text || '').toLowerCase();

  if (
    /\b(slowed|slow\s+down|slow\s*\+\s*reverb|slowed\s+to\s+perfection|screwed|chopped|slowed\s+and\s+muffled|ultra\s+slowed)\b/.test(
      lower
    )
  ) {
    tags.add('slowed');
  }
  if (/\b(reverb|reverbed|reverb\s+edition)\b/.test(lower)) {
    tags.add('reverb');
  }
  if (
    /\b(remix|rmx|rework|refix|bootleg|flip|dubplate|vip\s*(?:mix|edit)|club\s*(?:mix|edit)|dj\s*(?:mix|edit)|phonk|hardstyle|hypertechno|amapiano|afro\s*(?:mix|refix)|house\s*(?:mix|version)|techno\s*(?:mix|version)|edm\s*(?:mix|version)|edit\s+audio)\b/.test(
      lower
    )
  ) {
    tags.add('remix');
  }
  if (
    /\b(mashup|mash\s*up|megamix|vs\.?)\b/.test(lower) ||
    /\b[a-z0-9']{2,}\s+x\s+[a-z0-9']{2,}\b/i.test(lower)
  ) {
    tags.add('mashup');
  }
  if (/\b(sped\s*up|speed\s*up|spedup|fast\s+version|tiktok\s+(?:version|speed))\b/.test(lower)) {
    tags.add('sped_up');
  }
  if (/\b(nightcore|daycore)\b/.test(lower)) {
    tags.add('nightcore');
  }
  if (
    /\b(cover|covered\s+by|reprise|female\s+version|male\s+version|tribute|piano\s+cover|guitar\s+cover)\b/.test(
      lower
    )
  ) {
    tags.add('cover');
  }
  if (
    /\b(dubbed|hindi\s+version|telugu\s+version|tamil\s+version|malayalam\s+version|kannada\s+version|english\s+version|korean\s+version|japanese\s+version|spanish\s+version)\b/.test(
      lower
    )
  ) {
    tags.add('dubbed');
  }
  if (
    /\b(instrumental|karaoke|bgm|background\s+score|minus\s+one|type\s+beat|free\s+beat|backing\s+track|beat\s+only)\b/.test(
      lower
    )
  ) {
    tags.add('instrumental');
  }
  if (/\b(extended|extended\s+mix|1\s*hour|loop|long\s+version|full\s+version|uncut)\b/.test(lower)) {
    tags.add('extended');
  }
  if (/\b(acoustic|unplugged|stripped|piano\s+version|guitar\s+version)\b/.test(lower)) {
    tags.add('acoustic');
  }
  if (/\b(lofi|lo-fi|lo\s+fi|chillhop)\b/.test(lower)) {
    tags.add('lofi');
  }
  if (/\b(8d|3d\s+audio|spatial\s+8d|16d)\b/.test(lower)) {
    tags.add('8d');
  }
  if (/\b(live|concert|mtv\s+unplugged|tour\s+version|live\s+session)\b/.test(lower)) {
    tags.add('live');
  }

  return tags;
}

function extractSearchCoreTitle(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\s*\(from\s+["']?[^)"']+["']?\)/gi, ' ')
    .replace(/\s*-\s*from\s+["']?[^"']+["']?$/gi, ' ')
    .replace(
      /\b(slowed\s+to\s+perfection|slowed|reverb|reverbed|remix|rmx|rework|refix|bootleg|flip|mashup|megamix|sped\s*up|speed\s*up|nightcore|cover|reprise|dubbed|instrumental|karaoke|bgm|extended|acoustic|unplugged|lofi|lo-fi|8d|live|official|music|video|audio|lyrics|lyric|visualizer|hd|4k|plus)\b/gi,
      ' '
    );
  return normalizeSearchText(cleaned);
}

function isAlternateOrRemixVersion(track: Track): boolean {
  const combined = `${track.title} ${track.album} ${track.artist}`;
  const tags = extractSearchVersionTags(combined);
  if (
    tags.has('remix') ||
    tags.has('mashup') ||
    tags.has('slowed') ||
    tags.has('reverb') ||
    tags.has('sped_up') ||
    tags.has('nightcore') ||
    tags.has('cover') ||
    tags.has('dubbed') ||
    tags.has('lofi') ||
    tags.has('8d') ||
    tags.has('extended') ||
    tags.has('instrumental') ||
    tags.has('acoustic')
  ) {
    return true;
  }
  return /\b(muzzic|edit|bootleg|flip|refix|rework|vip|phonk|hardstyle|nightcore|slowed|reverb|mashup)\b/i.test(
    combined
  );
}

function computeTokenOverlap(queryNorm: string, targetNorm: string): number {
  if (!queryNorm || !targetNorm) return 0;
  if (queryNorm === targetNorm) return 1;
  const qTokens = queryNorm.split(' ').filter((w) => w.length >= 2 || /^\d+$/.test(w));
  const tTokens = new Set(targetNorm.split(' ').filter((w) => w.length >= 2 || /^\d+$/.test(w)));
  if (qTokens.length === 0 || tTokens.size === 0) return 0;
  let hits = 0;
  for (const qt of qTokens) {
    if (tTokens.has(qt)) {
      hits += 1;
    } else if (
      qt.length >= 3 &&
      Array.from(tTokens).some((tt) => tt.startsWith(qt) || (tt.length >= 4 && qt.startsWith(tt)))
    ) {
      hits += 0.8;
    }
  }
  return hits / qTokens.length;
}

/**
 * 4-Tier Intelligent Search Result Ranking:
 *   Tier 1 (1000+): Exact title, artist, and version match.
 *   Tier 2 (600-999): Strong keyword match with version alignment.
 *   Tier 3 (250-599): Closely related song versions (alternate remixes, slowed, covers, or originals when a remix was searched).
 *   Tier 4 (0-249): Popularity and personalized relevance.
 */
function scoreCandidateForSearch(
  track: Track,
  cleanQuery: string,
  isSoundtrackTrack = false
): number {
  const flatQuery = cleanQuery.replace(/[—–\-|/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const qFull = normalizeSearchText(flatQuery);
  const tFull = normalizeSearchText(track.title);
  const aFull = normalizeSearchText(track.artist);
  const albFull = normalizeSearchText(track.album);
  const combinedFull = `${tFull} ${aFull} ${albFull}`.trim();

  const qCore = extractSearchCoreTitle(flatQuery) || qFull;
  const tCore = extractSearchCoreTitle(track.title) || tFull;

  const qTags = extractSearchVersionTags(cleanQuery);
  const candTags = extractSearchVersionTags(`${track.title} ${track.album} ${track.artist}`);

  const requestedTagCount = qTags.size;
  let matchedTagCount = 0;
  for (const tag of qTags) {
    if (candTags.has(tag)) {
      matchedTagCount++;
    } else if (tag === 'reverb' && candTags.has('slowed')) {
      matchedTagCount += 0.75;
    } else if (tag === 'slowed' && candTags.has('reverb')) {
      matchedTagCount += 0.5;
    } else if (tag === 'remix' && (candTags.has('mashup') || candTags.has('slowed') || candTags.has('sped_up'))) {
      matchedTagCount += 0.6;
    } else if (tag === 'mashup' && candTags.has('remix')) {
      matchedTagCount += 0.6;
    }
  }

  // Artist matching checks
  const artistSegments = track.artist
    .split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)
    .map((s) => normalizeSearchText(s))
    .filter((s) => s.length >= 2);
  const primaryArtist = artistSegments[0] || aFull;

  const artistExplicitlyInQuery =
    (aFull.length >= 3 && qFull.includes(aFull)) ||
    (primaryArtist.length >= 3 && qFull.includes(primaryArtist)) ||
    artistSegments.some((seg) => seg.length >= 3 && qFull.includes(seg));

  const queryIsArtistName =
    aFull.length >= 2 && (qFull === aFull || qFull === primaryArtist || aFull.startsWith(qFull));

  // Core title & full title similarity
  const fullTitleOverlap = computeTokenOverlap(qFull, tFull);
  const coreTitleOverlap = computeTokenOverlap(qCore, tCore);
  const reverseCoreTitleOverlap = computeTokenOverlap(tCore, qCore);
  const combinedOverlap = computeTokenOverlap(qFull, combinedFull);
  const coreInCombinedOverlap = computeTokenOverlap(qCore, `${tCore} ${aFull} ${albFull}`);

  const exactFullTitle = Boolean(tFull && qFull && tFull === qFull);
  const exactCoreTitle = Boolean(tCore && qCore && tCore === qCore);
  const exactTitleAndArtist =
    Boolean(tCore && tCore.length >= 2 && qCore.includes(tCore) && artistExplicitlyInQuery) ||
    Boolean(tFull && tFull.length >= 2 && qFull.includes(tFull) && artistExplicitlyInQuery);

  const queryMatchesAlbum =
    albFull.length >= 3 && (qFull.includes(albFull) || albFull === qFull);

  // Filter out completely unrelated results
  if (
    fullTitleOverlap < 0.25 &&
    coreTitleOverlap < 0.3 &&
    combinedOverlap < 0.35 &&
    coreInCombinedOverlap < 0.35 &&
    !exactTitleAndArtist &&
    !artistExplicitlyInQuery &&
    !queryIsArtistName &&
    !queryMatchesAlbum &&
    !isSoundtrackTrack
  ) {
    return -999;
  }

  // Determine version alignment between query and candidate
  const hasAllRequestedVersions =
    requestedTagCount > 0 && matchedTagCount >= requestedTagCount;
  const hasSomeRequestedVersions =
    requestedTagCount > 0 && matchedTagCount > 0;
  const missingRequestedVersion =
    requestedTagCount > 0 && matchedTagCount === 0;

  // When the user did NOT type a version modifier, an alternate version is still an exact match IF the user
  // explicitly queried the remix/cover creator's name (e.g. "Attention TommyMuzzic", "S&M Luke Muzzic").
  const hasUnrequestedVariantTags =
    requestedTagCount === 0 && candTags.size > 0 && !artistExplicitlyInQuery;

  const isExactVersionAlignment =
    requestedTagCount > 0
      ? hasAllRequestedVersions
      : !hasUnrequestedVariantTags;

  let tierBase = 0;

  // TIER 1 (1000 - 1400): Exact title, artist, and version match
  if (
    isExactVersionAlignment &&
    (exactFullTitle ||
      exactTitleAndArtist ||
      (exactCoreTitle && (artistExplicitlyInQuery || requestedTagCount > 0 || reverseCoreTitleOverlap >= 0.85)))
  ) {
    tierBase = 1050;
    if (exactFullTitle) tierBase += 120;
    if (exactTitleAndArtist) tierBase += 140;
    if (requestedTagCount > 0 && hasAllRequestedVersions) {
      tierBase += 90 + matchedTagCount * 25;
    }
  }
  // TIER 2 (600 - 999): Strong keyword match (preserves requested version modifiers; never lets plain original beat requested remix)
  else if (
    !missingRequestedVersion &&
    !hasUnrequestedVariantTags &&
    (combinedOverlap >= 0.72 ||
      fullTitleOverlap >= 0.75 ||
      (coreInCombinedOverlap >= 0.78 && (requestedTagCount === 0 || hasSomeRequestedVersions)) ||
      (isSoundtrackTrack && coreInCombinedOverlap >= 0.5))
  ) {
    tierBase = 620;
    tierBase += Math.round(combinedOverlap * 140 + fullTitleOverlap * 90);
    if (artistExplicitlyInQuery) tierBase += 65;
    if (hasAllRequestedVersions) tierBase += 75;
    else if (hasSomeRequestedVersions) tierBase += 40;
  }
  // TIER 3 (250 - 599): Closely related song versions (e.g. remixes/slowed when searching original, or original/other remixes when searching a remix)
  else if (
    exactCoreTitle ||
    (coreTitleOverlap >= 0.65 && reverseCoreTitleOverlap >= 0.5) ||
    combinedOverlap >= 0.5 ||
    coreInCombinedOverlap >= 0.55 ||
    isSoundtrackTrack
  ) {
    tierBase = 260;
    tierBase += Math.round(
      Math.max(coreTitleOverlap, combinedOverlap, coreInCombinedOverlap) * 160
    );
    if (hasSomeRequestedVersions) {
      tierBase += 70;
    } else if (missingRequestedVersion) {
      // Never allow an original song to jump above a requested remix
      tierBase -= 45;
    }
    if (artistExplicitlyInQuery) {
      tierBase += 45;
    }
  }
  // TIER 4 (0 - 249): Popularity and personalized relevance
  else {
    tierBase = Math.round(
      Math.max(combinedOverlap, coreInCombinedOverlap, fullTitleOverlap) * 140
    );
    if (queryIsArtistName || artistExplicitlyInQuery) {
      tierBase += 75;
    }
    if (queryMatchesAlbum) {
      tierBase += 55;
    }
  }

  // Fine-grained tie-breakers within each tier
  let tieBreaker = 0;

  if (isSoundtrackTrack) {
    tieBreaker += 35;
  }

  // Only apply KNOWN_ORIGINALS tie-breaker when user is NOT searching for a remix/slowed/cover AND did NOT specify another artist
  if (
    requestedTagCount === 0 &&
    !artistExplicitlyInQuery &&
    candTags.size === 0 &&
    KNOWN_ORIGINALS[tCore]
  ) {
    const expectedOrig = normalizeSearchText(KNOWN_ORIGINALS[tCore]);
    if (expectedOrig && aFull.includes(expectedOrig)) {
      tieBreaker += 32;
    }
  }

  if (!isCompilationAlbum(track.album)) {
    tieBreaker += 8;
  } else {
    tieBreaker -= 12;
  }

  if (track.duration >= 45) tieBreaker += 5;
  if (track.isrc) tieBreaker += 4;
  if (!track.capabilities.isPreviewOnly && track.playbackStatus === 'full-audio') {
    tieBreaker += 4;
  }

  return tierBase + tieBreaker;
}

/**
 * Deduplicates identical uploads across providers while strictly preserving genuinely different versions
 * (remixes, slowed+reverb, mashups, sped-up, nightcore, covers, dubbed, extended, or uploads by different creators).
 */
function deduplicateSearchTracks(tracks: Track[]): Track[] {
  const byVideoId = new Set<string>();
  const map = new Map<string, Track>();

  for (const t of tracks) {
    const vid = (t.videoId || (t.provider === 'youtube' ? t.playbackRef : '') || '').trim();
    if (vid && byVideoId.has(vid)) {
      continue;
    }
    if (vid) {
      byVideoId.add(vid);
    }

    const normFullTitle = normalizeSearchText(t.title);
    const primaryArtist = normalizeSearchText(t.artist.split(/[,&]/)[0] || t.artist);
    const versionSig =
      Array.from(extractSearchVersionTags(`${t.title} ${t.album}`))
        .sort()
        .join('|') || 'orig';

    const key = `${normFullTitle}__${primaryArtist}__${versionSig}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, t);
      continue;
    }

    const durDiff =
      existing.duration > 35 && t.duration > 35 ? Math.abs(existing.duration - t.duration) : 0;

    // If two tracks have the same title/artist/version tag but significantly different durations (> 12s),
    // treat them as distinct versions (e.g. radio edit vs extended version or different remix arrangement).
    if (durDiff > 12) {
      const distinctKey = `${key}__dur_${Math.round(t.duration / 10)}`;
      if (!map.has(distinctKey)) {
        map.set(distinctKey, t);
      }
      continue;
    }

    const mergedMeta = {
      artwork: existing.artwork || t.artwork,
      isrc: existing.isrc || t.isrc,
      videoId: existing.videoId || t.videoId,
      duration:
        existing.duration > 40
          ? existing.duration
          : t.duration > 40
          ? t.duration
          : existing.duration || t.duration,
      releaseYear: existing.releaseYear || t.releaseYear,
    };

    const existingFull = !existing.capabilities.isPreviewOnly && existing.playbackStatus === 'full-audio';
    const nextFull = !t.capabilities.isPreviewOnly && t.playbackStatus === 'full-audio';

    if (!existingFull && nextFull && durDiff <= 12) {
      map.set(key, { ...t, ...mergedMeta, artwork: t.artwork || existing.artwork });
    } else {
      map.set(key, { ...existing, ...mergedMeta });
    }
  }

  return Array.from(map.values());
}

export async function searchAllProviders(options: {
  query: string;
  filter?: string;
  language?: string;
  country?: string;
  explicitFilter?: boolean;
  limit?: number;
  page?: number;
}): Promise<SearchResponsePayload> {
  const cleanQuery = options.query.trim().slice(0, 120);
  const normalizedQuery = cleanQuery.replace(/[—–]+/g, ' ').replace(/\s+/g, ' ').trim();
  const filter = options.filter || 'all';
  const page = Math.max(1, Number(options.page) || 1);
  const perPage = Math.min(60, Math.max(12, Number(options.limit) || 24));
  const targetCount = page * perPage;
  const countryHint = options.country ? options.country.trim().toUpperCase().slice(0, 2) : undefined;

  const cacheKey = `search:v5:${filter}:${options.language || 'all'}:${countryHint || 'default'}:${Boolean(
    options.explicitFilter
  )}:${page}:${perPage}:${cleanQuery.toLowerCase()}`;
  const cached = apiCache.get<SearchResponsePayload>(cacheKey);
  if (cached) return cached;

  // Detect soundtrack intent including "Devara original soundtrack", "Animal original soundtrack"
  const soundtrackIntent = detectSoundtrackIntent(normalizedQuery);
  const queryVersionTags = extractSearchVersionTags(cleanQuery);
  const searchTerm = soundtrackIntent.isSoundtrack ? soundtrackIntent.movieTitle : normalizedQuery;

  // When the user selects the "Remixes" filter chip without typing a remix keyword in the query,
  // run an additional remix/slowed/mashup query so real alternate versions are retrieved.
  const needsSupplementalRemixQuery =
    filter === 'remixes' && queryVersionTags.size === 0;
  const remixSearchQuery = needsSupplementalRemixQuery
    ? `${normalizedQuery} remix slowed reverb mashup`
    : normalizedQuery;

  const ytmSongLimit = page > 1 ? 24 : 16;
  const ytmVideoLimit = filter === 'videos' || filter === 'remixes' || page > 1 ? 18 : 12;
  const ytCatalogLimit =
    filter === 'remixes' || queryVersionTags.size > 0 || page > 1 ? 20 : 14;

  const [
    deezerRes,
    itunesRes,
    ytmSongsRes,
    saavnRes,
    soundtrackTracks,
    ytmOstRes,
    ytmAlbumsRes,
    ytmArtistsRes,
    ytmPlaylistsRes,
    audiusRes,
    jamendoRes,
    ytmVideosRes,
    ytCatalogRes,
    remixSuppYtmRes,
    remixSuppYtCatRes,
  ] = await Promise.allSettled([
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve({ tracks: [], albums: [], artists: [] })
      : searchDeezerCatalog(searchTerm, page > 1 ? 25 : 18, { explicitFilter: options.explicitFilter }),
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve({ tracks: [], albums: [], artists: [] })
      : searchItunes(searchTerm, page > 1 ? 24 : 16, {
          country: countryHint,
          explicitFilter: options.explicitFilter,
        }),
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve([])
      : searchYouTubeMusic(normalizedQuery, ytmSongLimit, {
          mode: 'songs',
          gl: countryHint || 'US',
        }),
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve({ tracks: [], albums: [], artists: [] })
      : searchSaavn(searchTerm, page > 1 ? 28 : 20, {
          languageHint: options.language && options.language !== 'All' ? options.language : undefined,
          explicitFilter: options.explicitFilter,
        }),
    soundtrackIntent.isSoundtrack && filter !== 'videos' && filter !== 'playlists'
      ? searchSaavnSoundtrack(soundtrackIntent.movieTitle, options.explicitFilter)
      : Promise.resolve([]),
    soundtrackIntent.isSoundtrack && filter !== 'videos' && filter !== 'playlists'
      ? searchInnertubeSoundtrackTracks(soundtrackIntent.movieTitle, 14)
      : Promise.resolve({ tracks: [], albums: [] }),
    filter === 'videos' || filter === 'playlists' || filter === 'remixes'
      ? Promise.resolve([])
      : searchInnertubeAlbums(searchTerm, filter === 'albums' ? 16 : 8),
    filter === 'videos' || filter === 'playlists' || filter === 'remixes'
      ? Promise.resolve([])
      : searchInnertubeArtists(searchTerm, filter === 'artists' ? 16 : 8),
    filter === 'videos' || filter === 'songs' || filter === 'remixes' || filter === 'artists' || filter === 'albums'
      ? Promise.resolve([])
      : searchInnertubePlaylists(searchTerm, filter === 'playlists' ? 18 : 8),
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve([])
      : searchAudius(normalizedQuery, page > 1 ? 16 : 10),
    filter === 'videos' || filter === 'playlists'
      ? Promise.resolve([])
      : searchJamendo(normalizedQuery, 8),
    filter === 'playlists'
      ? Promise.resolve([])
      : searchYouTubeMusic(remixSearchQuery, ytmVideoLimit, {
          mode: 'videos',
          gl: countryHint || 'US',
        }),
    filter === 'playlists'
      ? Promise.resolve([])
      : searchInnertubeYouTubeCatalog(remixSearchQuery, ytCatalogLimit, {
          languageHint: options.language && options.language !== 'All' ? options.language : undefined,
        }),
    needsSupplementalRemixQuery
      ? searchYouTubeMusic(`${normalizedQuery} slowed remix`, 14, {
          mode: 'songs',
          gl: countryHint || 'US',
        })
      : Promise.resolve([]),
    needsSupplementalRemixQuery
      ? searchAudius(`${normalizedQuery} remix`, 10)
      : Promise.resolve([]),
  ]);

  const deezerData = deezerRes.status === 'fulfilled' ? deezerRes.value : { tracks: [], albums: [], artists: [] };
  const itunesData = itunesRes.status === 'fulfilled' ? itunesRes.value : { tracks: [], albums: [], artists: [] };
  const ytmRawSongs = ytmSongsRes.status === 'fulfilled' ? ytmSongsRes.value : [];
  const saavnData = saavnRes.status === 'fulfilled' ? saavnRes.value : { tracks: [], albums: [], artists: [] };
  const ostTracks = soundtrackTracks.status === 'fulfilled' ? soundtrackTracks.value : [];
  const ytmOstData = ytmOstRes.status === 'fulfilled' ? ytmOstRes.value : { tracks: [], albums: [] };
  const ytmAlbums = ytmAlbumsRes.status === 'fulfilled' ? ytmAlbumsRes.value : [];
  const ytmArtists = ytmArtistsRes.status === 'fulfilled' ? ytmArtistsRes.value : [];
  const ytmPlaylists = ytmPlaylistsRes.status === 'fulfilled' ? ytmPlaylistsRes.value : [];
  const audiusTracks = audiusRes.status === 'fulfilled' ? audiusRes.value : [];
  const jamendoTracks = jamendoRes.status === 'fulfilled' ? jamendoRes.value : [];
  const ytmVideos = ytmVideosRes.status === 'fulfilled' ? ytmVideosRes.value : [];
  const ytCatalogVideos = ytCatalogRes.status === 'fulfilled' ? ytCatalogRes.value : [];
  const remixSuppYtm = remixSuppYtmRes.status === 'fulfilled' ? remixSuppYtmRes.value : [];
  const remixSuppAudius = remixSuppYtCatRes.status === 'fulfilled' ? remixSuppYtCatRes.value : [];

  const toGlobalCatalogTrack = (yt: Track): Track => ({
    ...yt,
    videoId: yt.videoId || yt.playbackRef,
    playbackStatus: 'preview-only',
    capabilities: {
      ...yt.capabilities,
      audioOnly: true,
      requiresVisibleVideo: false,
      isPreviewOnly: true,
      qualityLabel: 'Global Catalog · Auto-Resolve Audio',
    },
  });

  // Convert YouTube Music songs, YouTube Music video uploads, and YouTube general catalog music uploads
  // into playable catalog tracks so unofficial remixes, slowed+reverb, mashups, fan uploads, covers,
  // and regional songs categorized as videos by YouTube are included in Songs, Remixes, and All.
  const ytmCatalogTracks: Track[] = ytmRawSongs.map(toGlobalCatalogTrack);
  const ytmOstTracks: Track[] = ytmOstData.tracks.map(toGlobalCatalogTrack);
  const ytmVideoCatalogTracks: Track[] = ytmVideos.map(toGlobalCatalogTrack);
  const ytGeneralCatalogTracks: Track[] = ytCatalogVideos.map(toGlobalCatalogTrack);
  const remixSuppCatalogTracks: Track[] = remixSuppYtm.map(toGlobalCatalogTrack);

  const candidatePool: { track: Track; isSoundtrack: boolean }[] = [];

  for (const t of ostTracks) {
    candidatePool.push({ track: t, isSoundtrack: true });
  }
  for (const t of ytmOstTracks) {
    candidatePool.push({ track: t, isSoundtrack: true });
  }
  for (const t of ytmCatalogTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of ytGeneralCatalogTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of ytmVideoCatalogTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of remixSuppCatalogTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of remixSuppAudius) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of saavnData.tracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of deezerData.tracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of itunesData.tracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of audiusTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }
  for (const t of jamendoTracks) {
    candidatePool.push({ track: t, isSoundtrack: false });
  }

  const effectiveScoringQuery = needsSupplementalRemixQuery
    ? `${cleanQuery} remix slowed`
    : cleanQuery;

  const scored = candidatePool
    .filter((entry) => !(options.explicitFilter && entry.track.isExplicit))
    .map((entry, idx) => {
      const rank =
        scoreCandidateForSearch(entry.track, effectiveScoringQuery, entry.isSoundtrack) - idx * 0.08;
      return { track: entry.track, rank };
    })
    .filter((entry) => entry.rank > -100)
    .sort((a, b) => b.rank - a.rank)
    .map((entry) => entry.track);

  const deduplicatedTracks = deduplicateSearchTracks(scored);

  // Filter for 'remixes' chip: include mashups, slowed, sped-up, reverb, nightcore, covers, lofi, 8D, and alternate versions
  const filteredTracks =
    filter === 'remixes'
      ? deduplicatedTracks.filter((t) => isAlternateOrRemixVersion(t))
      : deduplicatedTracks;

  // Combine and deduplicate video results (YouTube Music videos + general YouTube catalog videos)
  const videoSeen = new Set<string>();
  const combinedVideos: Track[] = [];
  for (const v of [...ytmVideos, ...ytCatalogVideos]) {
    const vid = v.videoId || v.playbackRef;
    if (!vid || videoSeen.has(vid)) continue;
    videoSeen.add(vid);
    combinedVideos.push(v);
  }

  const albumMap = new Map<string, AlbumSummary>();
  for (const a of [
    ...ytmOstData.albums,
    ...ytmAlbums,
    ...deezerData.albums,
    ...saavnData.albums,
    ...itunesData.albums,
  ]) {
    const key = normalizeSearchText(`${a.title}_${a.artist}`);
    if (key && !albumMap.has(key)) albumMap.set(key, a);
  }

  const artistMap = new Map<string, ArtistSummary>();
  for (const ar of [...ytmArtists, ...deezerData.artists, ...saavnData.artists, ...itunesData.artists]) {
    const key = normalizeSearchText(ar.name);
    if (key && !artistMap.has(key)) artistMap.set(key, ar);
  }

  const playlists: SearchPlaylistSummary[] = ytmPlaylists.map((pl) => ({
    id: pl.id,
    playlistId: pl.playlistId,
    title: pl.title,
    subtitle: pl.subtitle,
    artwork: pl.artwork,
    provider: 'youtube',
  }));

  // Build rich autocomplete suggestions that preserve version modifiers
  const suggestionSet = new Set<string>();
  for (const t of filteredTracks.slice(0, 8)) {
    suggestionSet.add(t.title);
    if (t.artist && t.artist !== 'YouTube Music') {
      suggestionSet.add(`${t.title} — ${t.artist.split(',')[0].trim()}`);
      suggestionSet.add(t.artist);
    }
  }

  const allMatchingTracks = filter === 'videos' ? combinedVideos : filteredTracks;
  const pagedTracks = allMatchingTracks.slice(0, targetCount);
  const hasMore =
    allMatchingTracks.length > pagedTracks.length ||
    (page === 1 && allMatchingTracks.length >= 16);

  const payload: SearchResponsePayload = {
    query: cleanQuery,
    filter,
    tracks: pagedTracks,
    artists: Array.from(artistMap.values()).slice(0, filter === 'artists' ? 20 : 10),
    albums: Array.from(albumMap.values()).slice(0, filter === 'albums' ? 20 : 10),
    playlists: playlists.slice(0, filter === 'playlists' ? 20 : 10),
    videos: combinedVideos.slice(0, filter === 'videos' ? targetCount : 12),
    suggestions: Array.from(suggestionSet).slice(0, 8),
    hasMore,
  };

  apiCache.set(cacheKey, payload, 5 * 60 * 1000);
  return payload;
}

export async function getAlbumDetails(albumTitle: string, artistName?: string): Promise<{
  album: AlbumSummary & { duration: number; tracks: Track[]; type?: string };
  tracks: Track[];
}> {
  const query = `${albumTitle} ${artistName || ''}`.trim();
  const cacheKey = `album_det_v4:${query.toLowerCase()}`;
  const cached = apiCache.get<any>(cacheKey);
  if (cached) return cached;

  let saavnAlbumTracks: Track[] = [];
  let saavnAlbumSummary: AlbumSummary | null = null;
  try {
    const albSearchUrl = `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=5&p=1&q=${encodeURIComponent(albumTitle)}`;
    const albSearchJson = (await fetchJsonWithTimeout(albSearchUrl, 6500)) as { results?: any[] };
    const albums = Array.isArray(albSearchJson?.results) ? albSearchJson.results : [];
    const match =
      albums.find((a) => a?.title && a.title.toLowerCase().includes(albumTitle.toLowerCase())) ||
      albums[0];
    if (match?.id) {
      const albDetUrl = `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&albumid=${match.id}`;
      const albDetJson = (await fetchJsonWithTimeout(albDetUrl, 6500)) as any;
      if (Array.isArray(albDetJson?.list) && albDetJson.list.length > 0) {
        saavnAlbumTracks = (albDetJson.list.map((item: any) => mapSaavnTrack(item)).filter(Boolean)) as Track[];
        const saavnTitle = decodeHtmlEntities(String(albDetJson.title || match.title));
        saavnAlbumSummary = {
          id: sanitizeId(`saavn_alb_${match.id}`),
          provider: 'saavn',
          title: saavnTitle,
          artist: decodeHtmlEntities(
            String(albDetJson.artistMap?.primary_artists?.[0]?.name || albDetJson.subtitle || match.subtitle || artistName || 'Artist')
          ),
          artwork: upgradeSaavnArtwork(albDetJson.image || match.image),
          releaseYear: albDetJson.year ? String(albDetJson.year).slice(0, 4) : undefined,
          trackCount: saavnAlbumTracks.length,
          language: albDetJson.language,
          recordType: inferAlbumRecordType({ title: saavnTitle, trackCount: saavnAlbumTracks.length }),
        };
      }
    }
  } catch {
    // Fall back to iTunes
  }

  let itunesAlbumTracks: Track[] = [];
  let itunesAlbumSummary: AlbumSummary | null = null;
  try {
    const itunesAlbUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=album&limit=3`;
    const itunesJson = (await fetchJsonWithTimeout(itunesAlbUrl, 6500)) as { results?: any[] };
    const itunesAlbums = Array.isArray(itunesJson?.results) ? itunesJson.results : [];
    const bestItunesAlb =
      itunesAlbums.find((a) => a?.collectionName && a.collectionName.toLowerCase().includes(albumTitle.toLowerCase())) ||
      itunesAlbums[0];
    if (bestItunesAlb?.collectionId) {
      const lookupUrl = `https://itunes.apple.com/lookup?id=${bestItunesAlb.collectionId}&entity=song&limit=40`;
      const lookupJson = (await fetchJsonWithTimeout(lookupUrl, 6500)) as { results?: any[] };
      const songResults = Array.isArray(lookupJson?.results) ? lookupJson.results.slice(1) : [];
      itunesAlbumTracks = (songResults.map((item: any) => mapItunesTrack(item)).filter(Boolean)) as Track[];
      const itunesTitle = String(bestItunesAlb.collectionName);
      itunesAlbumSummary = {
        id: sanitizeId(`itunes_alb_${bestItunesAlb.collectionId}`),
        provider: 'itunes',
        title: itunesTitle,
        artist: String(bestItunesAlb.artistName || artistName || 'Artist'),
        artwork: upgradeItunesArtwork(bestItunesAlb.artworkUrl100),
        releaseYear: bestItunesAlb.releaseDate ? String(bestItunesAlb.releaseDate).slice(0, 4) : undefined,
        trackCount: itunesAlbumTracks.length,
        recordType: inferAlbumRecordType({ title: itunesTitle, trackCount: itunesAlbumTracks.length }),
      };
    }
  } catch {
    // Ignore
  }

  let ytmAlbumTracks: Track[] = [];
  let ytmAlbumSummary: AlbumSummary | null = null;
  if (saavnAlbumTracks.length === 0 && itunesAlbumTracks.length === 0) {
    const ytmAlb = await getInnertubeAlbumDetails(albumTitle, artistName).catch(() => null);
    if (ytmAlb && ytmAlb.tracks.length > 0) {
      ytmAlbumSummary = ytmAlb.album;
      ytmAlbumTracks = ytmAlb.tracks.map((yt) => ({
        ...yt,
        videoId: yt.playbackRef,
        playbackStatus: 'preview-only' as const,
        capabilities: {
          ...yt.capabilities,
          audioOnly: true,
          requiresVisibleVideo: false,
          isPreviewOnly: true,
          qualityLabel: 'Global Catalog · Auto-Resolve Audio',
        },
      }));
    }
  }

  const tracks =
    saavnAlbumTracks.length > 0
      ? saavnAlbumTracks
      : itunesAlbumTracks.length > 0
      ? itunesAlbumTracks
      : ytmAlbumTracks;
  const albumMeta = saavnAlbumSummary || itunesAlbumSummary || ytmAlbumSummary || {
    id: sanitizeId(`alb_${albumTitle}`),
    provider: (saavnAlbumTracks.length > 0 ? 'saavn' : 'itunes') as any,
    title: albumTitle,
    artist: artistName || tracks[0]?.artist || 'Various Artists',
    artwork: tracks[0]?.artwork || '',
    releaseYear: tracks[0]?.releaseYear,
    trackCount: tracks.length,
  };

  const totalDuration = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const payload = {
    album: {
      ...albumMeta,
      duration: totalDuration,
      trackCount: tracks.length,
      type: tracks.length > 1 ? 'Album' : 'Single',
      tracks,
    },
    tracks,
  };

  apiCache.set(cacheKey, payload, 15 * 60 * 1000);
  return payload;
}

export async function getArtistDetails(artistName: string): Promise<{
  artist: ArtistSummary;
  tracks: Track[];
  latestRelease: (AlbumSummary & { releaseDate?: string; recordType?: string }) | null;
  albums: (AlbumSummary & { releaseDate?: string; recordType?: string })[];
  singles: (AlbumSummary & { releaseDate?: string; recordType?: string })[];
  videos: Track[];
  relatedArtists: ArtistSummary[];
}> {
  const primaryName = artistName.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() || artistName.trim();
  const cacheKey = `artist_profile_v2:${primaryName.toLowerCase()}`;
  const cached = apiCache.get<any>(cacheKey);
  if (cached) return cached;

  const deezerBundlePromise = (async () => {
    try {
      const searchJson = (await fetchJsonWithTimeout(
        `https://api.deezer.com/search/artist?q=${encodeURIComponent(primaryName)}&limit=5`,
        4500
      )) as { data?: any[] };
      const list = Array.isArray(searchJson?.data) ? searchJson.data : [];
      const exact =
        list.find((a) => String(a?.name || '').toLowerCase() === primaryName.toLowerCase()) ||
        list[0];
      if (!exact?.id) return { artist: null, albums: [], related: [] };

      const [albumsJson, relatedJson] = await Promise.all([
        fetchJsonWithTimeout(`https://api.deezer.com/artist/${exact.id}/albums?limit=18`, 4500).catch(() => null),
        fetchJsonWithTimeout(`https://api.deezer.com/artist/${exact.id}/related?limit=10`, 4500).catch(() => null),
      ]);

      return {
        artist: exact,
        albums: Array.isArray((albumsJson as any)?.data) ? (albumsJson as any).data : [],
        related: Array.isArray((relatedJson as any)?.data) ? (relatedJson as any).data : [],
      };
    } catch {
      return { artist: null, albums: [], related: [] };
    }
  })();

  const [saavnRes, itunesRes, ytVideos, deezerBundle, ytmArtistCatalog] = await Promise.all([
    searchSaavn(primaryName, 24).catch(() => ({ tracks: [], albums: [], artists: [] })),
    searchItunes(primaryName, 24).catch(() => ({ tracks: [], albums: [], artists: [] })),
    searchYouTube(`${primaryName} official music video`, 6).catch(() => []),
    deezerBundlePromise,
    getInnertubeArtistCatalog(primaryName).catch(() => null),
  ]);

  const ytmArtistTracks = (ytmArtistCatalog?.tracks || []).map((yt) => ({
    ...yt,
    videoId: yt.playbackRef,
    playbackStatus: 'preview-only' as const,
    capabilities: {
      ...yt.capabilities,
      audioOnly: true,
      requiresVisibleVideo: false,
      isPreviewOnly: true,
      qualityLabel: 'Global Catalog · Auto-Resolve Audio',
    },
  }));

  const rawTracks = deduplicateAudioTracks([...saavnRes.tracks, ...itunesRes.tracks, ...ytmArtistTracks]);
  // Prioritize tracks whose artist field actually includes the queried artist
  const lowerPrimary = primaryName.toLowerCase();
  const tracks = [...rawTracks].sort((a, b) => {
    const aMatch = a.artist.toLowerCase().includes(lowerPrimary) ? 1 : 0;
    const bMatch = b.artist.toLowerCase().includes(lowerPrimary) ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    const aFull = !a.capabilities.isPreviewOnly ? 1 : 0;
    const bFull = !b.capabilities.isPreviewOnly ? 1 : 0;
    return bFull - aFull;
  });

  // Deduplicate albums & separate Full Albums vs Singles/EPs
  const albumMap = new Map<string, AlbumSummary & { releaseDate?: string; recordType?: AlbumSummary['recordType'] }>();
  for (const dzAlb of deezerBundle.albums) {
    const title = String(dzAlb?.title || '').trim();
    if (!title) continue;
    const key = title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (albumMap.has(key)) continue;
    const releaseDate = typeof dzAlb?.release_date === 'string' ? dzAlb.release_date : undefined;
    const recordType = inferAlbumRecordType({ rawType: dzAlb?.record_type, title }) || 'album';
    albumMap.set(key, {
      id: sanitizeId(`dz_alb_${dzAlb.id || title}`),
      provider: 'deezer',
      title,
      artist: String(deezerBundle.artist?.name || primaryName),
      artwork: String(dzAlb?.cover_xl || dzAlb?.cover_big || dzAlb?.cover_medium || ''),
      releaseYear: releaseDate ? releaseDate.slice(0, 4) : undefined,
      releaseDate,
      recordType,
    });
  }

  for (const alb of [...saavnRes.albums, ...itunesRes.albums, ...(ytmArtistCatalog?.albums || [])]) {
    const key = alb.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key || albumMap.has(key)) continue;
    const recordType =
      inferAlbumRecordType({
        rawType: alb.recordType,
        title: alb.title,
        trackCount: alb.trackCount,
      });
    albumMap.set(key, {
      ...alb,
      recordType,
    });
  }

  const allReleases = Array.from(albumMap.values()).sort((a, b) => {
    const da = a.releaseDate || `${a.releaseYear || '0000'}-01-01`;
    const db = b.releaseDate || `${b.releaseYear || '0000'}-01-01`;
    return db.localeCompare(da);
  });

  const albums = allReleases.filter((r) => r.recordType !== 'single' && r.recordType !== 'ep').slice(0, 14);
  const singles = allReleases.filter((r) => r.recordType === 'single' || r.recordType === 'ep').slice(0, 14);
  const latestRelease = allReleases[0] || null;

  // Build high-res ArtistSummary (prefer Deezer 1000x1000 portrait when matched)
  const fallbackArtist = [...saavnRes.artists, ...itunesRes.artists, ...(ytmArtistCatalog?.artist ? [ytmArtistCatalog.artist] : [])][0];
  const heroArt =
    deezerBundle.artist?.picture_xl ||
    deezerBundle.artist?.picture_big ||
    ytmArtistCatalog?.artist?.artwork ||
    fallbackArtist?.artwork ||
    tracks[0]?.artwork ||
    '';

  const matchedArtist: ArtistSummary = {
    id: fallbackArtist?.id || sanitizeId(`art_${primaryName}`),
    provider: fallbackArtist?.provider || 'saavn',
    name: String(deezerBundle.artist?.name || ytmArtistCatalog?.artist?.name || fallbackArtist?.name || primaryName),
    artwork: heroArt,
    genre: fallbackArtist?.genre || tracks.find((t) => t.genre)?.genre || tracks.find((t) => t.language)?.language,
    followerCount:
      typeof deezerBundle.artist?.nb_fan === 'number' && deezerBundle.artist.nb_fan > 0
        ? deezerBundle.artist.nb_fan
        : fallbackArtist?.followerCount,
  };

  // Build Related / Similar Artists
  const relatedMap = new Map<string, ArtistSummary>();
  for (const rel of deezerBundle.related) {
    const name = String(rel?.name || '').trim();
    if (!name || name.toLowerCase() === matchedArtist.name.toLowerCase()) continue;
    const key = name.toLowerCase();
    if (relatedMap.has(key)) continue;
    relatedMap.set(key, {
      id: sanitizeId(`dz_art_${rel.id || name}`),
      provider: 'saavn',
      name,
      artwork: String(rel?.picture_big || rel?.picture_medium || ''),
      followerCount: typeof rel?.nb_fan === 'number' ? rel.nb_fan : undefined,
    });
  }
  for (const a of [...saavnRes.artists, ...itunesRes.artists, ...(ytmArtistCatalog?.relatedArtists || [])]) {
    if (!a.name || a.name.toLowerCase() === matchedArtist.name.toLowerCase()) continue;
    const key = a.name.toLowerCase();
    if (relatedMap.has(key)) continue;
    relatedMap.set(key, a);
  }
  const relatedArtists = Array.from(relatedMap.values()).slice(0, 10);

  const mergedVideos = ytVideos.length > 0 ? ytVideos : ytmArtistCatalog?.videos || [];

  const payload = {
    artist: matchedArtist,
    tracks: tracks.slice(0, 20),
    latestRelease,
    albums,
    singles,
    videos: mergedVideos.slice(0, 6),
    relatedArtists,
  };

  apiCache.set(cacheKey, payload, 15 * 60 * 1000);
  return payload;
}

// Strict SSRF-safe allowlist for licensed offline audio downloads
const ALLOWED_DOWNLOAD_HOSTS = [
  'aac.saavncdn.com',
  'api.audius.co',
  'discoveryprovider.audius.co',
  'discoveryprovider2.audius.co',
  'discoveryprovider3.audius.co',
  'mp3d.jamendo.com',
  'prod-1.storage.jamendo.com',
];

export function isAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return (
      ALLOWED_DOWNLOAD_HOSTS.includes(host) ||
      host.endsWith('.saavncdn.com') ||
      host.endsWith('.audius.co') ||
      host.endsWith('.jamendo.com')
    );
  } catch {
    return false;
  }
}
