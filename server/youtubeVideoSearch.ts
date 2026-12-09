import { TtlCache } from './cache.ts';

export interface YouTubeVideoResult {
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
}

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const cache = new TtlCache(250);
const inflight = new Map<string, Promise<YouTubeVideoResult[]>>();

// Best-effort quota protection for a single process; YouTube enforces the project quota.
let dailyBudget = { day: '', requests: 0 };
const maxDailyRequests = 80;

export class YouTubeSearchError extends Error {
  readonly code: 'not-configured' | 'unavailable' | 'quota';

  constructor(code: YouTubeSearchError['code']) {
    super(code);
    this.code = code;
  }
}

export function mapYouTubeVideoResults(data: unknown): YouTubeVideoResult[] {
  const items = (data as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const results: YouTubeVideoResult[] = [];

  for (const raw of items) {
    const item = raw as {
      id?: { videoId?: unknown };
      snippet?: {
        title?: unknown;
        channelTitle?: unknown;
        thumbnails?: Record<string, { url?: unknown }>;
      };
    } | null;
    const id = item?.id?.videoId;
    const snippet = item?.snippet;
    if (typeof id !== 'string' || !videoIdPattern.test(id) || seen.has(id)) continue;
    if (typeof snippet?.title !== 'string' || !snippet.title.trim()) continue;
    const image = ['medium', 'default', 'high']
      .map((size) => snippet.thumbnails?.[size]?.url)
      .find((url): url is string => typeof url === 'string' && /^https:\/\/i\.ytimg\.com\//.test(url));
    seen.add(id);
    results.push({
      videoId: id,
      title: snippet.title,
      channel: typeof snippet.channelTitle === 'string' ? snippet.channelTitle : '',
      thumbnail: image ?? '',
    });
  }
  return results;
}

export async function searchYouTubeVideos(query: string, strict: boolean): Promise<YouTubeVideoResult[]> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) throw new YouTubeSearchError('not-configured');

  const cacheKey = JSON.stringify([query, strict]);
  const cached = cache.get<YouTubeVideoResult[]>(cacheKey);
  if (cached) return cached;
  const pending = inflight.get(cacheKey);
  if (pending) return pending;

  const day = new Date().toISOString().slice(0, 10);
  if (dailyBudget.day !== day) dailyBudget = { day, requests: 0 };
  if (dailyBudget.requests >= maxDailyRequests) throw new YouTubeSearchError('quota');
  dailyBudget.requests++;

  const request = (async () => {
    const params = new URLSearchParams({
      part: 'snippet', type: 'video', q: query, order: 'relevance', maxResults: '15',
      safeSearch: strict ? 'strict' : 'moderate',
      fields: 'items(id/videoId,snippet(title,channelTitle,thumbnails))',
    });
    // No Music category filter: dubbed, fan, and remix uploads may use other categories.
    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
      headers: { 'X-Goog-Api-Key': apiKey },
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new YouTubeSearchError('unavailable'); });

    if (!response.ok) {
      if (response.status === 429) throw new YouTubeSearchError('quota');
      throw new YouTubeSearchError('unavailable');
    }
    const videos = mapYouTubeVideoResults(await response.json());
    cache.set(cacheKey, videos, 10 * 60 * 1000);
    return videos;
  })();
  inflight.set(cacheKey, request);
  try {
    return await request;
  } finally {
    inflight.delete(cacheKey);
  }
}
