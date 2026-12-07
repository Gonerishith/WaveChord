import { Innertube, Log } from 'youtubei.js';
import type { AlbumSummary, ArtistSummary, Track } from '../src/types/music.ts';
import { apiCache } from './cache.ts';

let logConfigured = false;
let innertubePromise: Promise<Innertube> | null = null;

function ensureInnertubeLogConfigured(): void {
  if (!logConfigured) {
    Log.setLevel(Log.Level.NONE);
    logConfigured = true;
  }
}

export async function getInnertubeClient(): Promise<Innertube> {
  ensureInnertubeLogConfigured();
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      retrieve_player: false,
      generate_session_locally: true,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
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

      albums.push({
        id: sanitizeId(`ytm_alb_${id}`),
        provider: 'youtube',
        title,
        artist,
        artwork: upgradeGoogleThumb(item?.thumbnails || []),
        releaseYear: item?.year ? String(item.year).slice(0, 4) : undefined,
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

    const payload = {
      album: {
        id: sanitizeId(`ytm_alb_${match.id}`),
        provider: 'youtube' as const,
        title,
        artist,
        artwork,
        releaseYear,
        trackCount: tracks.length,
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
        for (const item of contents) {
          const albId = String(item?.id || '').trim();
          const albTitle = String(item?.title?.text || item?.title || '').trim();
          if (!albId || !albTitle) continue;
          albums.push({
            id: sanitizeId(`ytm_alb_${albId}`),
            provider: 'youtube',
            title: albTitle,
            artist: resolvedName,
            artwork: upgradeGoogleThumb(item?.thumbnails || item?.thumbnail?.contents || []),
            releaseYear: item?.year ? String(item.year).slice(0, 4) : undefined,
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
  limit = 8
): Promise<InnertubePlaylistSummary[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `ytjs:pl_search:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<InnertubePlaylistSummary[]>(cacheKey);
  if (cached) return cached;

  try {
    const yt = await getInnertubeClient();
    const res = await yt.music.search(clean, { type: 'playlist' });
    const items = Array.isArray((res as any)?.playlists?.contents)
      ? (res as any).playlists.contents
      : [];
    const out: InnertubePlaylistSummary[] = [];
    for (const item of items) {
      const rawId = String(item?.id || '').trim();
      const title = String(item?.title?.text || item?.title || '').trim();
      if (!rawId || !title) continue;
      const artwork = upgradeGoogleThumb(item?.thumbnails || item?.thumbnail?.contents || []);
      if (!artwork) continue;
      const playlistId = rawId.startsWith('VL') ? rawId.slice(2) : rawId;
      out.push({
        id: sanitizeId(`ytm_pl_${playlistId}`),
        playlistId,
        title,
        subtitle: String(item?.author?.name || 'YouTube Music').trim(),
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
): Promise<{ title: string; artwork: string; tracks: Track[] } | null> {
  const cleanId = playlistId.trim().replace(/^VL/, '');
  if (!cleanId) return null;
  const cacheKey = `ytjs:pl_tracks:v2:${cleanId}:${limit}`;
  const cached = apiCache.get<{ title: string; artwork: string; tracks: Track[] }>(cacheKey);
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

    // 3. Standard YouTube Music Playlist ID (PL..., RDCLAK...)
    const pl = await yt.music.getPlaylist(cleanId);
    const title = String((pl as any)?.header?.title?.text || 'Playlist').trim();
    const artwork = upgradeGoogleThumb((pl as any)?.header?.thumbnail?.contents || []);
    const items = Array.isArray((pl as any)?.items) ? (pl as any).items : [];
    const tracks: Track[] = [];

    for (const item of items) {
      const mapped = mapInnertubeMusicItem(item, {
        fallbackAlbum: title,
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
  } catch {
    return null;
  }
}

