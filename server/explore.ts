import type {
  ExploreCategory,
  ExploreCategoryDetailPayload,
  ExploreCategoryPlaylist,
  ExploreCategorySection,
  Track,
} from '../src/types/music.ts';
import { apiCache } from './cache.ts';
import {
  getInnertubeCategoryShelves,
  getInnertubeExploreButtons,
  getInnertubePlaylistTracks,
  searchInnertubePlaylists,
} from './innertube.ts';
import { decryptSaavnMediaUrl, searchAllProviders, searchAudius } from './providers.ts';

interface CategorySeed {
  id: string;
  title: string;
  color: string;
  query: string;
  playlistQuery: string;
  kind: 'mood' | 'genre' | 'regional' | 'language';
  preferSaavn?: boolean;
  languageHint?: string;
}

const SOUTH_ASIAN_LANGUAGES = new Set([
  'hindi',
  'punjabi',
  'tamil',
  'telugu',
  'bengali',
  'malayalam',
  'kannada',
  'marathi',
  'gujarati',
  'haryanvi',
  'bhojpuri',
]);

const CATEGORY_SEEDS: CategorySeed[] = [
  // Primary Worldwide Moods & Activities (BitChord visual sequence + global multi-region seeds)
  { id: 'energy', title: 'Energy', color: '#0FB500', query: 'high energy upbeat pop rock electronic hits', playlistQuery: 'High Energy Hits', kind: 'mood' },
  { id: 'relax', title: 'Relax', color: '#00B2FF', query: 'relax chill ambient acoustic soft music', playlistQuery: 'Relaxing Chill Hits', kind: 'mood' },
  { id: 'feeling-blue', title: 'Feeling Blue', color: '#2040BF', query: 'emotional heartbreak sad acoustic ballads', playlistQuery: 'Emotional Ballads', kind: 'mood' },
  { id: 'chill', title: 'Chill', color: '#5C7CFA', query: 'chill lo-fi indie acoustic music', playlistQuery: 'Chill Hits', kind: 'mood' },
  { id: 'focus', title: 'Focus', color: '#6E7484', query: 'deep focus instrumental ambient concentration', playlistQuery: 'Deep Focus Instrumental', kind: 'mood' },
  { id: 'gaming', title: 'Gaming', color: '#5E35B1', query: 'gaming electronic synthwave phonk bass', playlistQuery: 'Gaming Electronic Hits', kind: 'mood' },
  { id: 'party', title: 'Party', color: '#B438CC', query: 'party dance club worldwide hits', playlistQuery: 'Party Dance Hits', kind: 'mood' },
  { id: 'romance', title: 'Romance', color: '#D61A3C', query: 'romantic love songs global pop soul acoustic', playlistQuery: 'Romantic Love Songs', kind: 'mood' },
  { id: 'commute', title: 'Commute', color: '#E09F00', query: 'drive commute pop r&b indie hits', playlistQuery: 'Commute Drive Hits', kind: 'mood' },
  { id: 'feel-good', title: 'Feel good', color: '#28B86A', query: 'happy feel good uplifting pop soul hits', playlistQuery: 'Feel Good Hits', kind: 'mood' },
  { id: 'sleep', title: 'Sleep', color: '#4E31AA', query: 'calm sleep piano ambient peaceful', playlistQuery: 'Sleep Ambient Piano', kind: 'mood' },
  { id: 'workout', title: 'Workout', color: '#EA580C', query: 'workout gym high energy cardio motivation', playlistQuery: 'Workout Motivation Hits', kind: 'mood' },
  { id: 'family', title: 'Family', color: '#0EA57A', query: 'family acoustic sing along classics', playlistQuery: 'Family Sing Along', kind: 'mood' },

  // Global Genres, Languages & Regional Scenes (alphabetical, BitChord-matched palette)
  { id: 'african', title: 'African', color: '#0B991C', query: 'afrobeats african hits', playlistQuery: 'Afrobeats Hits', kind: 'regional' },
  { id: 'arabic', title: 'Arabic', color: '#BA3800', query: 'arabic pop oud hits', playlistQuery: 'Arabic Pop Hits', kind: 'language' },
  { id: 'bengali', title: 'Bengali', color: '#D4BC49', query: 'bengali modern songs', playlistQuery: 'Bengali Romantic Hits', kind: 'language', preferSaavn: true, languageHint: 'Bengali' },
  { id: 'bhojpuri', title: 'Bhojpuri', color: '#9C10B2', query: 'bhojpuri hit songs', playlistQuery: 'Bhojpuri Hits', kind: 'language', preferSaavn: true, languageHint: 'Bhojpuri' },
  { id: 'blues', title: 'Blues', color: '#295899', query: 'classic modern blues guitar', playlistQuery: 'Blues Classics', kind: 'genre' },
  { id: 'cantopop', title: 'Cantopop', color: '#B04A6E', query: 'cantopop hong kong hits', playlistQuery: 'Cantopop Essentials', kind: 'language' },
  { id: 'carnatic-classical', title: 'Carnatic classical', color: '#E87512', query: 'carnatic classical vocal veena', playlistQuery: 'Carnatic Classical', kind: 'genre', preferSaavn: true },
  { id: 'christian-gospel', title: 'Christian & gospel', color: '#4B72B0', query: 'contemporary christian gospel', playlistQuery: 'Gospel Worship', kind: 'genre' },
  { id: 'classical', title: 'Classical', color: '#8F9096', query: 'classical orchestra piano', playlistQuery: 'Classical Essentials', kind: 'genre' },
  { id: 'country-americana', title: 'Country & Americana', color: '#1467E5', query: 'country americana acoustic', playlistQuery: 'Country Essentials', kind: 'genre' },
  { id: 'dance-electronic', title: 'Dance & electronic', color: '#0A7FA3', query: 'dance electronic edm house', playlistQuery: 'Electronic Dance Hits', kind: 'genre' },
  { id: 'decades', title: 'Decades', color: '#268526', query: '90s 2000s greatest hits', playlistQuery: '90s Greatest Hits', kind: 'genre' },
  { id: 'desi-hip-hop', title: 'Desi hip-hop', color: '#4E5056', query: 'desi hip hop rap divine', playlistQuery: 'Desi Hip Hop', kind: 'genre', preferSaavn: true },
  { id: 'devotional', title: 'Devotional', color: '#C66A12', query: 'indian devotional bhajan', playlistQuery: 'Morning Bhajans', kind: 'genre', preferSaavn: true },
  { id: 'folk-acoustic', title: 'Folk & acoustic', color: '#8C6239', query: 'folk acoustic singer songwriter', playlistQuery: 'Acoustic Folk', kind: 'genre' },
  { id: 'ghazal-sufi', title: 'Ghazal/sufi', color: '#8A4F2C', query: 'sufi ghazal qawwali', playlistQuery: 'Sufi Mehfil', kind: 'genre', preferSaavn: true },
  { id: 'gujarati', title: 'Gujarati', color: '#C75B12', query: 'gujarati hits garba', playlistQuery: 'Gujarati Hits', kind: 'language', preferSaavn: true, languageHint: 'Gujarati' },
  { id: 'haryanvi', title: 'Haryanvi', color: '#B8345F', query: 'haryanvi hits', playlistQuery: 'Haryanvi Hits', kind: 'language', preferSaavn: true, languageHint: 'Haryanvi' },
  { id: 'hindi', title: 'Hindi', color: '#C41E3A', query: 'hindi bollywood hits arijit singh', playlistQuery: 'Hindi Top Charts', kind: 'language', preferSaavn: true, languageHint: 'Hindi' },
  { id: 'hindustani-classical', title: 'Hindustani classical', color: '#A36A2E', query: 'hindustani classical sitar raga', playlistQuery: 'Hindustani Classical', kind: 'genre', preferSaavn: true },
  { id: 'hip-hop', title: 'Hip-hop', color: '#B44B1A', query: 'hip hop rap hits', playlistQuery: 'Hip Hop Essentials', kind: 'genre' },
  { id: 'indian-indie', title: 'Indian indie', color: '#3978A8', query: 'indian indie prateek kuhad', playlistQuery: 'Indian Indie', kind: 'regional', preferSaavn: true },
  { id: 'indian-pop', title: 'Indian pop', color: '#D14B82', query: 'indian pop hits', playlistQuery: 'Indipop Hits', kind: 'regional', preferSaavn: true },
  { id: 'indie-alternative', title: 'Indie & alternative', color: '#456D96', query: 'indie alternative rock', playlistQuery: 'Indie Alternative', kind: 'genre' },
  { id: 'indonesian', title: 'Indonesian', color: '#BE3144', query: 'indonesian pop hits', playlistQuery: 'Indonesian Pop Hits', kind: 'language' },
  { id: 'j-pop', title: 'J-Pop', color: '#D95B88', query: 'j-pop japanese city pop', playlistQuery: 'J-Pop Hits', kind: 'language' },
  { id: 'jazz', title: 'Jazz', color: '#2F5D8A', query: 'smooth jazz saxophone', playlistQuery: 'Jazz Classics', kind: 'genre' },
  { id: 'k-pop', title: 'K-pop', color: '#9C42D6', query: 'k-pop korean hits', playlistQuery: 'K-Pop ON', kind: 'language' },
  { id: 'kannada', title: 'Kannada', color: '#A86214', query: 'kannada hit songs', playlistQuery: 'Kannada Top Hits', kind: 'language', preferSaavn: true, languageHint: 'Kannada' },
  { id: 'latin', title: 'Latin', color: '#D84E24', query: 'latin reggaeton pop', playlistQuery: 'Latin Pop Hits', kind: 'regional' },
  { id: 'malayalam', title: 'Malayalam', color: '#1E8268', query: 'malayalam melody hits', playlistQuery: 'Malayalam Hits', kind: 'language', preferSaavn: true, languageHint: 'Malayalam' },
  { id: 'malaysian', title: 'Malaysian', color: '#2E789C', query: 'malaysian pop hits', playlistQuery: 'Malaysian Hits', kind: 'language' },
  { id: 'mandopop-cantopop', title: 'Mandopop & cantopop', color: '#AD486E', query: 'mandopop chinese hits', playlistQuery: 'Mandopop Hits', kind: 'language' },
  { id: 'marathi', title: 'Marathi', color: '#C2591B', query: 'marathi hit songs', playlistQuery: 'Marathi Hits', kind: 'language', preferSaavn: true, languageHint: 'Marathi' },
  { id: 'metal', title: 'Metal', color: '#505259', query: 'heavy metal rock', playlistQuery: 'Metal Essentials', kind: 'genre' },
  { id: 'monsoon', title: 'Monsoon', color: '#2C729C', query: 'rainy day acoustic soothing melodies', playlistQuery: 'Rainy Day Acoustic', kind: 'mood' },
  { id: 'pop', title: 'Pop', color: '#D93B75', query: 'global pop hits', playlistQuery: 'Pop Certified', kind: 'genre' },
  { id: 'punjabi', title: 'Punjabi', color: '#7D3AED', query: 'punjabi hits diljit ap dhillon', playlistQuery: 'Punjabi Top Hits', kind: 'language', preferSaavn: true, languageHint: 'Punjabi' },
  { id: 'r-and-b-soul', title: 'R&B & soul', color: '#7848A8', query: 'r&b soul modern', playlistQuery: 'R&B Essentials', kind: 'genre' },
  { id: 'reggae-caribbean', title: 'Reggae & caribbean', color: '#2B8E42', query: 'reggae dancehall caribbean', playlistQuery: 'Reggae Classics', kind: 'genre' },
  { id: 'rock', title: 'Rock', color: '#A62D2D', query: 'classic modern rock anthems', playlistQuery: 'Rock Anthems', kind: 'genre' },
  { id: 'soundtracks-musicals', title: 'Soundtracks & musicals', color: '#4E5B88', query: 'film score original soundtrack', playlistQuery: 'Movie Soundtracks', kind: 'genre' },
  { id: 'tamil', title: 'Tamil', color: '#1F7A7A', query: 'tamil melody hits anirudh', playlistQuery: 'Tamil Top Hits', kind: 'language', preferSaavn: true, languageHint: 'Tamil' },
  { id: 'telugu', title: 'Telugu', color: '#D67009', query: 'telugu cinema hits sid sriram', playlistQuery: 'Telugu Top Hits', kind: 'language', preferSaavn: true, languageHint: 'Telugu' },
  { id: 'thai', title: 'Thai', color: '#3974A6', query: 'thai pop hits', playlistQuery: 'Thai Pop Hits', kind: 'language' },
];

const FALLBACK_PALETTE = [
  '#C60D15',
  '#1467E5',
  '#0B991C',
  '#6C3AD2',
  '#EA6B07',
  '#0A7FA3',
  '#9C10B2',
  '#8F9096',
  '#C59A00',
  '#268526',
];

function normalizeCatKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function decodeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function upgradeSaavnImage(url?: string): string {
  if (!url) return '';
  return String(url)
    .replace(/^http:\/\//i, 'https://')
    .replace(/150x150|50x50/g, '500x500');
}

async function fetchJsonTimeout(url: string, timeoutMs = 2600): Promise<any> {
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
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchSaavnPlaylists(
  query: string,
  limit = 8
): Promise<ExploreCategoryPlaylist[]> {
  const clean = query.trim();
  if (!clean) return [];
  const cacheKey = `saavn:pl_search:v1:${clean.toLowerCase()}:${limit}`;
  const cached = apiCache.get<ExploreCategoryPlaylist[]>(cacheKey);
  if (cached) return cached;

  const url = `https://www.jiosaavn.com/api.php?__call=search.getPlaylistResults&_format=json&n=${limit}&p=1&q=${encodeURIComponent(clean)}`;
  const data = await fetchJsonTimeout(url, 3200);
  const results = Array.isArray(data?.results) ? data.results : [];
  const playlists: ExploreCategoryPlaylist[] = [];

  for (const item of results) {
    const listid = String(item?.listid || '').trim();
    const title = decodeHtml(String(item?.listname || '')).trim();
    const artwork = upgradeSaavnImage(item?.image);
    if (!listid || !title || !artwork) continue;
    playlists.push({
      id: `saavn_pl_${listid}`,
      playlistId: listid,
      provider: 'saavn',
      title,
      subtitle: item?.firstname ? `${item.firstname} ${item.lastname || ''}`.trim() : 'Curated Playlist',
      artwork,
      trackCount: Number(item?.count) || undefined,
    });
  }

  apiCache.set(cacheKey, playlists, 2 * 60 * 60 * 1000);
  return playlists;
}

export async function getSaavnPlaylistTracks(
  listid: string,
  limit = 40
): Promise<{ title: string; artwork: string; tracks: Track[] } | null> {
  const cleanId = listid.trim();
  if (!cleanId) return null;
  const cacheKey = `saavn:pl_tracks:v1:${cleanId}:${limit}`;
  const cached = apiCache.get<{ title: string; artwork: string; tracks: Track[] }>(cacheKey);
  if (cached) return cached;

  const url = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&_format=json&cc=in&listid=${encodeURIComponent(cleanId)}`;
  const data = await fetchJsonTimeout(url, 4500);
  const title = decodeHtml(String(data?.listname || 'Playlist')).trim();
  const artwork = upgradeSaavnImage(data?.image);
  const songs = Array.isArray(data?.songs) ? data.songs : [];
  const tracks: Track[] = [];

  for (const s of songs) {
    const encrypted = s?.encrypted_media_url;
    if (!s?.id || !s?.song || !encrypted) continue;
    const has320 = String(s?.['320kbps'] ?? 'true') === 'true';
    const streamUrl = decryptSaavnMediaUrl(String(encrypted), has320);
    if (!streamUrl) continue;

    const codecQuality = has320 ? '320 kbps · AAC' : '160 kbps · AAC';
    tracks.push({
      id: `saavn_${String(s.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      provider: 'saavn',
      title: decodeHtml(String(s.song)),
      artist: decodeHtml(String(s.primary_artists || 'Artist')),
      album: decodeHtml(String(s.album || title)),
      artwork: upgradeSaavnImage(s.image) || artwork,
      duration: Number(s.duration) || 0,
      playbackRef: streamUrl,
      externalUrl: s.perma_url,
      language: s.language ? String(s.language).charAt(0).toUpperCase() + String(s.language).slice(1) : undefined,
      releaseYear: s.year ? String(s.year).slice(0, 4) : undefined,
      isExplicit: String(s.explicit_content) === '1',
      isDownloadable: false,
      playbackStatus: 'full-audio',
      sourceId: 'saavn',
      sourceName: 'Saavn Audio',
      audioInfo: {
        codec: 'AAC',
        container: 'M4A/MP4',
        bitrateKbps: has320 ? 320 : 160,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: 'saavn',
        sourceName: 'Saavn Audio',
      },
      capabilities: {
        audioOnly: true,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: codecQuality,
      },
    });
    if (tracks.length >= limit) break;
  }

  const payload = { title, artwork, tracks };
  apiCache.set(cacheKey, payload, 20 * 60 * 1000);
  return payload;
}

async function resolveArtworkCandidatesForCategory(seed: {
  title: string;
  playlistQuery: string;
  preferSaavn?: boolean;
  innertubeBrowseId?: string;
  innertubeParams?: string;
}): Promise<string[]> {
  const candidates: string[] = [];

  if (seed.preferSaavn) {
    const saavnPls = await searchSaavnPlaylists(seed.playlistQuery, 4);
    for (const p of saavnPls) candidates.push(p.artwork);
  }

  // Global iTunes album artwork first for non-Saavn-specific / worldwide mood categories
  if (candidates.length === 0) {
    const itunes = await fetchJsonTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(seed.playlistQuery)}&entity=album&limit=3`,
      2400
    );
    const items = Array.isArray(itunes?.results) ? itunes.results : [];
    for (const it of items) {
      if (it?.artworkUrl100) {
        candidates.push(String(it.artworkUrl100).replace('100x100bb', '600x600bb'));
      }
    }
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

let inFlightCategories: Promise<ExploreCategory[]> | null = null;

const INNERTUBE_TITLE_ALIASES: Record<string, string> = {
  energize: 'energy',
  sad: 'feeling-blue',
  chill: 'relax',
};

export async function getExploreCategories(): Promise<ExploreCategory[]> {
  const cacheKey = 'explore:categories:v3';
  const cached = apiCache.get<ExploreCategory[]>(cacheKey);
  if (cached && cached.length > 0) return cached;

  if (inFlightCategories) return inFlightCategories;

  inFlightCategories = (async () => {
    try {
      const liveButtons = await getInnertubeExploreButtons();
      const liveMap = new Map<string, { title: string; browseId: string; params: string }>();
      for (const b of liveButtons) {
        const key = normalizeCatKey(b.title);
        liveMap.set(key, b);
        const aliased = INNERTUBE_TITLE_ALIASES[key];
        if (aliased && !liveMap.has(aliased)) {
          liveMap.set(aliased, b);
        }
      }

      const mergedSeeds: (CategorySeed & { innertubeBrowseId?: string; innertubeParams?: string })[] = [];
      const seenKeys = new Set<string>();

      // Start with curated ordered list enriched with live Innertube endpoints
      for (const seed of CATEGORY_SEEDS) {
        const norm = normalizeCatKey(seed.title);
        if (seenKeys.has(seed.id) || seenKeys.has(norm)) continue;
        const live = liveMap.get(seed.id) || liveMap.get(norm);
        seenKeys.add(norm);
        seenKeys.add(seed.id);
        mergedSeeds.push({
          ...seed,
          innertubeBrowseId: live?.browseId,
          innertubeParams: live?.params,
        });
      }

      // Append any extra live Innertube categories not already in curated list
      let extraIdx = 0;
      for (const btn of liveButtons) {
        const norm = normalizeCatKey(btn.title);
        const aliasTarget = INNERTUBE_TITLE_ALIASES[norm];
        if (seenKeys.has(norm) || (aliasTarget && seenKeys.has(aliasTarget))) continue;
        // Skip seasonal/holiday outliers if desired or keep cleanly styled
        seenKeys.add(norm);
        mergedSeeds.push({
          id: norm,
          title: btn.title,
          color: FALLBACK_PALETTE[extraIdx % FALLBACK_PALETTE.length],
          query: `${btn.title} music hits`,
          playlistQuery: `${btn.title} music`,
          kind: 'genre',
          innertubeBrowseId: btn.browseId,
          innertubeParams: btn.params,
        });
        extraIdx++;
      }

      // Resolve artwork candidates concurrently in bounded batches (concurrency = 10)
      const candidatesByIndex: string[][] = new Array(mergedSeeds.length).fill([]);
      let cursor = 0;
      const workerCount = 10;
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < mergedSeeds.length) {
            const idx = cursor++;
            const seed = mergedSeeds[idx];
            try {
              candidatesByIndex[idx] = await resolveArtworkCandidatesForCategory(seed);
            } catch {
              candidatesByIndex[idx] = [];
            }
          }
        })
      );

      // Assign unique artwork URLs wherever possible
      const usedArtwork = new Set<string>();
      const categories: ExploreCategory[] = mergedSeeds.map((seed, idx) => {
        const pool = candidatesByIndex[idx] || [];
        const uniqueArt = pool.find((url) => !usedArtwork.has(url)) || pool[0] || '';
        if (uniqueArt) usedArtwork.add(uniqueArt);
        return {
          id: seed.id,
          title: seed.title,
          color: seed.color,
          artwork: uniqueArt,
          query: seed.query,
          kind: seed.kind,
          innertubeBrowseId: seed.innertubeBrowseId,
          innertubeParams: seed.innertubeParams,
          languageHint: seed.languageHint,
        };
      });

      apiCache.set(cacheKey, categories, 6 * 60 * 60 * 1000);
      return categories;
    } finally {
      inFlightCategories = null;
    }
  })();

  return inFlightCategories;
}

export async function getExploreCategoryDetail(options: {
  id?: string;
  title?: string;
  query?: string;
  color?: string;
  artwork?: string;
  browseId?: string;
  params?: string;
  languageHint?: string;
  explicitFilter?: boolean;
  seedArtists?: string[];
  seedGenres?: string[];
  preferredLanguages?: string[];
}): Promise<ExploreCategoryDetailPayload> {
  const allCats = await getExploreCategories();
  const normalizedId = options.id === 'energize' ? 'energy' : options.id === 'sad' ? 'feeling-blue' : options.id;
  const matchedCat =
    (normalizedId ? allCats.find((c) => c.id === normalizedId) : undefined) ||
    (options.title ? allCats.find((c) => c.title.toLowerCase() === options.title!.toLowerCase()) : undefined);

  const category: ExploreCategory = matchedCat || {
    id: normalizedId || normalizeCatKey(options.title || options.query || 'explore'),
    title: options.title || options.query || 'Explore',
    color: options.color || '#C60D15',
    artwork: options.artwork || '',
    query: options.query || options.title || 'popular music',
    kind: 'genre',
    innertubeBrowseId: options.browseId,
    innertubeParams: options.params,
    languageHint: options.languageHint,
  };

  const seedArtists = (options.seedArtists || []).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const seedGenres = (options.seedGenres || []).map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const preferredLanguages = (options.preferredLanguages || []).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const userWantsSouthAsian = preferredLanguages.some((l) =>
    SOUTH_ASIAN_LANGUAGES.has(l.toLowerCase())
  );

  const personalSig = [
    seedArtists.join('|').toLowerCase(),
    seedGenres.join('|').toLowerCase(),
    preferredLanguages.join('|').toLowerCase(),
  ].join('::');

  const cacheKey = `explore:cat_detail:v2:${category.id}:${category.innertubeParams || ''}:${options.explicitFilter ? '1' : '0'}:${personalSig}`;
  const cached = apiCache.get<ExploreCategoryDetailPayload>(cacheKey);
  if (cached) return cached;

  const browseId = category.innertubeBrowseId || options.browseId;
  const params = category.innertubeParams || options.params;

  const matchedSeed = CATEGORY_SEEDS.find((s) => s.id === category.id);
  const shouldIncludeSaavnPlaylists = Boolean(
    matchedSeed?.preferSaavn ||
      category.kind === 'regional' ||
      category.kind === 'language' ||
      userWantsSouthAsian
  );

  // Personalized mood query blending user's preferred artists/genres with the selected mood
  const personalMoodQuery =
    category.kind === 'mood' && (seedArtists.length > 0 || seedGenres.length > 0)
      ? `${seedArtists[0] || seedGenres[0]} ${category.title} mood songs`.trim()
      : '';

  const effectiveLangHint =
    category.languageHint ||
    (preferredLanguages.length === 1 && preferredLanguages[0].toLowerCase() !== 'english'
      ? preferredLanguages[0]
      : undefined);

  const [
    ytShelves,
    ytmPlaylists,
    saavnPlaylists,
    searchPayload,
    audiusMoodTracks,
    personalSearchPayload,
  ] = await Promise.all([
    browseId && params ? getInnertubeCategoryShelves(browseId, params) : Promise.resolve([]),
    searchInnertubePlaylists(`${category.title} music`, 12),
    shouldIncludeSaavnPlaylists ? searchSaavnPlaylists(category.title, 8) : Promise.resolve([]),
    searchAllProviders({
      query: category.query,
      filter: 'all',
      language: effectiveLangHint,
      explicitFilter: options.explicitFilter,
    }),
    searchAudius(category.query, 12).catch(() => []),
    personalMoodQuery
      ? searchAllProviders({
          query: personalMoodQuery,
          filter: 'all',
          language: effectiveLangHint,
          explicitFilter: options.explicitFilter,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const sections: ExploreCategorySection[] = [];
  const seenPl = new Set<string>();
  const flatPlaylists: ExploreCategoryPlaylist[] = [];

  const pushPl = (pl: ExploreCategoryPlaylist, target: ExploreCategoryPlaylist[]) => {
    const key = `${pl.provider}:${pl.playlistId}`;
    if (seenPl.has(key)) return;
    seenPl.add(key);
    target.push(pl);
    flatPlaylists.push(pl);
  };

  // Global YouTube Music category shelves & curated playlists always lead for worldwide discovery
  if (ytShelves.length > 0) {
    for (const shelf of ytShelves.slice(0, 4)) {
      const list: ExploreCategoryPlaylist[] = [];
      for (const item of shelf.playlists) {
        pushPl(
          {
            id: item.id,
            playlistId: item.playlistId,
            provider: 'youtube',
            title: item.title,
            subtitle: item.subtitle,
            artwork: item.artwork,
          },
          list
        );
      }
      if (list.length > 0) {
        sections.push({ title: shelf.title, playlists: list });
      }
    }
  }

  if (ytmPlaylists.length > 0) {
    const ytmList: ExploreCategoryPlaylist[] = [];
    for (const item of ytmPlaylists) {
      pushPl(
        {
          id: item.id,
          playlistId: item.playlistId,
          provider: 'youtube',
          title: item.title,
          subtitle: item.subtitle,
          artwork: item.artwork,
        },
        ytmList
      );
    }
    if (ytmList.length > 0) {
      sections.push({ title: `Worldwide ${category.title}`, playlists: ytmList });
    }
  }

  // Regional/language or explicit South Asian preference playlists appear cleanly without overshadowing global shelves
  if (saavnPlaylists.length > 0) {
    const saavnList: ExploreCategoryPlaylist[] = [];
    for (const item of saavnPlaylists) {
      pushPl(item, saavnList);
    }
    if (saavnList.length > 0) {
      sections.push({
        title: `${category.title} Regional Picks`,
        playlists: saavnList,
      });
    }
  }

  // Merge personalized mood tracks + multi-provider global catalog + Audius independent tracks
  const mergedTracks: Track[] = [];
  const seenTracks = new Set<string>();
  const pushTrack = (t: Track) => {
    if (!t?.id || (options.explicitFilter && t.isExplicit)) return;
    const fp = `${t.title.toLowerCase().trim()}::${(t.artist || '').toLowerCase().trim()}`;
    if (seenTracks.has(t.id) || seenTracks.has(fp)) return;
    seenTracks.add(t.id);
    seenTracks.add(fp);
    mergedTracks.push(t);
  };

  if (personalSearchPayload?.tracks?.length) {
    for (const t of personalSearchPayload.tracks.slice(0, 10)) {
      pushTrack(t);
    }
  }

  // Interleave global catalog results and Audius independent tracks so all supported providers surface
  const primaryTracks = searchPayload.tracks || [];
  const maxLen = Math.max(primaryTracks.length, audiusMoodTracks.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < primaryTracks.length) pushTrack(primaryTracks[i]);
    if (i < audiusMoodTracks.length && i % 3 === 1) pushTrack(audiusMoodTracks[i]);
  }
  for (const t of audiusMoodTracks) {
    pushTrack(t);
  }

  let tracks = mergedTracks;
  if (tracks.length < 10 && flatPlaylists[0]) {
    const firstPl = flatPlaylists[0];
    const plData =
      firstPl.provider === 'saavn'
        ? await getSaavnPlaylistTracks(firstPl.playlistId, 20)
        : await getInnertubePlaylistTracks(firstPl.playlistId, 20);
    if (plData?.tracks?.length) {
      for (const t of plData.tracks) {
        pushTrack(t);
      }
    }
  }

  if (!category.artwork && flatPlaylists[0]?.artwork) {
    category.artwork = flatPlaylists[0].artwork;
  }

  const detail: ExploreCategoryDetailPayload = {
    category,
    tracks: tracks.slice(0, 30),
    albums: (searchPayload.albums || []).slice(0, 12),
    playlists: flatPlaylists.slice(0, 24),
    sections: sections.slice(0, 5),
  };

  apiCache.set(cacheKey, detail, 30 * 60 * 1000);
  return detail;
}

export async function getExplorePlaylistDetail(options: {
  provider: 'youtube' | 'saavn';
  playlistId: string;
}): Promise<{ title: string; artwork: string; tracks: Track[] } | null> {
  if (options.provider === 'saavn') {
    return getSaavnPlaylistTracks(options.playlistId, 50);
  }
  return getInnertubePlaylistTracks(options.playlistId, 50);
}
