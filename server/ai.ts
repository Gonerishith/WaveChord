import { GoogleGenAI, Type } from '@google/genai';
import type { AiDiscoveryResponse, Track } from '../src/types/music.ts';
import { searchAllProviders } from './providers.ts';

export interface AiQueryIntentItem {
  query: string;
  language?: string;
  country?: string;
}

interface GeminiIntentPlan {
  playlistTitle: string;
  mood: string;
  summary: string;
  languages?: string[];
  wantsModifiedVersions?: boolean;
  searchQueries: Array<AiQueryIntentItem | string>;
}

export interface AiConversationContextTurn {
  prompt: string;
  playlistTitle?: string;
  summary?: string;
  languages?: string[];
}

const MODIFIED_RECORDING_RE =
  /\b(slowed(?:\s*(?:to\s+perfection|&|and|\+)?\s*(?:reverb)?)?|sped\s*up|speed\s*up|spedup|nightcore|daycore|reverb(?:ed)?|chopped\s*(?:&|and)?\s*screwed|8d(?:\s*audio)?|16d|bass\s*boosted|remix|rmx|mashup|megamix|bootleg|refix|rework|flip|karaoke|minus\s*one|type\s*beat|backing\s*track|tribute|piano\s*cover|guitar\s*cover|covered\s*by|tommymuzzic|luke\s*muzzic|lofi|lo-fi)\b/i;

const EXPLICIT_MODIFIED_REQUEST_RE =
  /\b(remix|remixes|slowed|sped\s*up|speed\s*up|reverb|nightcore|daycore|lofi|lo-fi|mashup|8d|cover|covers|karaoke|instrumental|unplugged|acoustic|live|vip|bootleg|edit)\b/i;

const EXPLICIT_LONG_AUDIO_REQUEST_RE =
  /\b(mixtape|dj\s*set|continuous\s*mix|full\s*album|podcast|concert|live\s*set|1\s*hour|study\s*session)\b/i;

const SOUTH_ASIAN_LANGUAGES = new Set([
  'telugu',
  'hindi',
  'tamil',
  'malayalam',
  'kannada',
  'punjabi',
  'bengali',
  'marathi',
  'gujarati',
  'bhojpuri',
  'odia',
  'rajasthani',
  'urdu',
]);

const NON_SOUTH_ASIAN_EXPLICIT_LANGUAGES = new Set([
  'english',
  'korean',
  'japanese',
  'spanish',
  'french',
  'german',
  'portuguese',
  'italian',
  'arabic',
  'russian',
  'turkish',
  'thai',
  'indonesian',
  'vietnamese',
  'mandarin',
  'cantonese',
  'chinese',
]);

const LANGUAGE_TO_DEFAULT_COUNTRY: Record<string, string> = {
  english: 'US',
  korean: 'KR',
  japanese: 'JP',
  spanish: 'ES',
  french: 'FR',
  german: 'DE',
  portuguese: 'BR',
  italian: 'IT',
  telugu: 'IN',
  hindi: 'IN',
  tamil: 'IN',
  malayalam: 'IN',
  kannada: 'IN',
  punjabi: 'IN',
};

export function isUnofficialOrModifiedVariant(track: Track): boolean {
  const combined = `${track.title || ''} ${track.album || ''} ${track.artist || ''}`;
  return MODIFIED_RECORDING_RE.test(combined);
}

export function isMismatchedRegionalSaavnTrack(
  track: Track,
  targetLanguage?: string
): boolean {
  if (track.provider !== 'saavn') return false;
  const target = (targetLanguage || '').trim().toLowerCase();
  if (!target || !NON_SOUTH_ASIAN_EXPLICIT_LANGUAGES.has(target)) return false;
  const trackLang = (track.language || '').trim().toLowerCase();
  return Boolean(trackLang && SOUTH_ASIAN_LANGUAGES.has(trackLang));
}

function normalizeTrackDedupeKey(track: Track): string {
  const cleanTitle = (track.title || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\u00c0-\u024f\u0900-\u0d7f\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]+/gi, ' ')
    .trim();
  const primaryArtist = (track.artist || '')
    .split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0]
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u0900-\u0d7f\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]+/gi, ' ')
    .trim();
  return `${cleanTitle}__${primaryArtist}`;
}

/**
 * Pure helper to filter, deduplicate, and round-robin interleave live catalog tracks
 * across multi-language/multi-artist AI query buckets without India-only leakage or
 * unwanted slowed/remix spam.
 */
export function curateResolvedAiTracks(params: {
  queryBuckets: Array<{
    query: string;
    language?: string;
    tracks: Track[];
  }>;
  wantsModifiedVersions: boolean;
  wantsLongAudio?: boolean;
  dislikedIds?: Set<string>;
  limit?: number;
}): Track[] {
  const maxTracks = params.limit ?? 18;
  const disliked = params.dislikedIds ?? new Set<string>();

  const filteredBuckets = params.queryBuckets.map((bucket) => {
    const cleanCandidates: Track[] = [];
    const fallbackModified: Track[] = [];

    for (const track of bucket.tracks) {
      if (!track?.id || !track.title?.trim()) continue;
      if (disliked.has(track.id)) continue;
      if (!params.wantsLongAudio && track.duration > 720) continue;
      if (isMismatchedRegionalSaavnTrack(track, bucket.language)) continue;

      if (!params.wantsModifiedVersions && isUnofficialOrModifiedVariant(track)) {
        fallbackModified.push(track);
      } else {
        cleanCandidates.push(track);
      }
    }

    // Prefer clean studio/original recordings; only fall back to modified uploads if bucket would otherwise be empty
    return cleanCandidates.length > 0 ? cleanCandidates : fallbackModified.slice(0, 1);
  });

  const selected: Track[] = [];
  const seenIds = new Set<string>();
  const seenVideoIds = new Set<string>();
  const seenCoreKeys = new Set<string>();

  const maxDepth = Math.max(0, ...filteredBuckets.map((b) => b.length));
  for (let depth = 0; depth < maxDepth && selected.length < maxTracks; depth++) {
    for (let bIdx = 0; bIdx < filteredBuckets.length && selected.length < maxTracks; bIdx++) {
      const bucket = filteredBuckets[bIdx];
      // Scan forward from depth to grab one unused track from this bucket per round
      for (let i = depth; i < bucket.length; i++) {
        const cand = bucket[i];
        if (seenIds.has(cand.id)) continue;
        const vid = (cand.videoId || (cand.provider === 'youtube' ? cand.playbackRef : '') || '').trim();
        if (vid && seenVideoIds.has(vid)) continue;
        const coreKey = normalizeTrackDedupeKey(cand);
        if (coreKey && coreKey !== '__' && seenCoreKeys.has(coreKey)) continue;

        seenIds.add(cand.id);
        if (vid) seenVideoIds.add(vid);
        if (coreKey && coreKey !== '__') seenCoreKeys.add(coreKey);
        selected.push(cand);
        break;
      }
    }
  }

  return selected;
}

export async function runWaveChordAiDiscovery(params: {
  prompt: string;
  preferredLanguages?: string[];
  musicRegion?: string;
  recentArtists?: string[];
  recentTracks?: string[];
  likedTitles?: string[];
  recentSearches?: string[];
  ytmPlaylists?: string[];
  ytmConnected?: boolean;
  dislikedIds?: string[];
  conversationHistory?: AiConversationContextTurn[];
  explicitFilter?: boolean;
}): Promise<AiDiscoveryResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_NOT_CONFIGURED');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const userContextLines: string[] = [];
  if (params.musicRegion) {
    userContextLines.push(`Account region setting: ${params.musicRegion}`);
  }
  if (params.recentArtists?.length) {
    userContextLines.push(
      `Listener's actual recent/favorite artists: ${params.recentArtists.slice(0, 12).join(', ')}`
    );
  }
  if (params.recentTracks?.length) {
    userContextLines.push(
      `Recently played songs: ${params.recentTracks.slice(0, 8).join(', ')}`
    );
  }
  if (params.likedTitles?.length) {
    userContextLines.push(
      `Liked songs${params.ytmConnected ? ' (including YouTube Music likes)' : ''}: ${params.likedTitles
        .slice(0, 12)
        .join(', ')}`
    );
  }
  if (params.recentSearches?.length) {
    userContextLines.push(
      `Recent search queries: ${params.recentSearches.slice(0, 8).join(', ')}`
    );
  }
  if (params.ytmPlaylists?.length) {
    userContextLines.push(
      `Connected YouTube Music playlists: ${params.ytmPlaylists.slice(0, 6).join(', ')}`
    );
  }
  if (params.preferredLanguages?.length) {
    userContextLines.push(
      `Fallback language defaults (use ONLY if the prompt and listening history do not specify a language/region): ${params.preferredLanguages.join(', ')}`
    );
  }
  if (params.conversationHistory?.length) {
    const historyLines = params.conversationHistory
      .slice(-4)
      .map(
        (turn, idx) =>
          `Turn ${idx + 1}: User asked "${turn.prompt}" -> Curated "${turn.playlistTitle || 'Session'}"${
            turn.languages?.length ? ` (${turn.languages.join(', ')})` : ''
          }`
      );
    userContextLines.push(`Prior conversation context:\n${historyLines.join('\n')}`);
  }

  const systemInstruction = `You are WaveChord AI, a worldwide, multi-cultural music curator and catalog search planner serving listeners everywhere on Earth.
Your job is to translate a listener's natural-language prompt into concise, real-world catalog search queries executed live against global streaming catalogs (YouTube Music, iTunes/Apple, Deezer, Audius, Jamendo, JioSaavn).

CRITICAL RULES:
1. Worldwide Neutrality: NEVER assume the listener is in India or prefers Indian languages unless their prompt OR their actual listening/liked/search history indicates it.
2. Strict Prompt Priority:
   - ALWAYS honor the exact language, country, region, genre, mood, artist, or mix requested by the listener (examples: American Pop, Korean R&B, Japanese City Pop, Spanish/Latin, UK Drill, Afrobeats, Telugu Romantic, Hindi Acoustic, French Indie, or mixed languages like "Mix English and Telugu songs").
   - For mixed-language or multi-style requests, split the 4 to 6 searchQueries evenly across every requested language/style so the final playlist balances all of them.
   - If the listener makes a follow-up request (e.g., "more like this", "make it upbeat", "mix in Korean R&B"), build naturally on the prior conversation context.
   - ONLY use "Fallback language defaults" when neither the prompt nor the listener's recent artists/liked songs/searches express a language or region.
3. Real Catalog Queries Only:
   - Never fabricate URLs, fake songs, or fake artists.
   - Write 4 to 6 clean "Artist Song" or "Artist Genre" queries using real artists and real iconic/well-matched tracks so live catalogs return verified songs with accurate artwork.
   - Keep query strings clean for original studio recordings. Do NOT add "slowed", "reverb", "remix", "8D", or "cover" unless the listener explicitly asks for remixes/edits/slowed/covers.
   - Set wantsModifiedVersions=true ONLY when the user explicitly requests remixes, slowed/reverb, sped-up, lofi, nightcore, mashups, covers, acoustic, or live versions.
   - Supply each query's target language (e.g. "English", "Korean", "Japanese", "Spanish", "Telugu", "Hindi", "Tamil") and 2-letter ISO storefront country hint ("US", "GB", "KR", "JP", "ES", "MX", "IN", "FR", "BR", "NG", etc.).
4. Presentation:
   - Keep playlistTitle concise (2-5 words), natural, and editorial.
   - Keep summary to 1-2 crisp, helpful sentences matching the actual global/regional direction.`;

  const contents = [
    `Listener request: "${params.prompt.trim()}"`,
    userContextLines.length > 0 ? userContextLines.join('\n\n') : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          playlistTitle: {
            type: Type.STRING,
            description: 'Short editorial playlist name for this session.',
          },
          mood: {
            type: Type.STRING,
            description: '2-3 word mood/energy label.',
          },
          summary: {
            type: Type.STRING,
            description: '1-2 sentence explanation of the curated direction.',
          },
          languages: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Target language(s) for this session, e.g. ["English"], ["Korean"], ["Japanese"], or ["English", "Telugu"].',
          },
          wantsModifiedVersions: {
            type: Type.BOOLEAN,
            description: 'True only if the user explicitly asked for remixes, slowed, sped up, lofi, acoustic, covers, or live recordings.',
          },
          searchQueries: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                query: {
                  type: Type.STRING,
                  description: 'Clean real-world catalog search query (Artist + Song or Artist + Style).',
                },
                language: {
                  type: Type.STRING,
                  description: 'Primary language of this specific query (e.g. English, Korean, Japanese, Spanish, Telugu, Hindi).',
                },
                country: {
                  type: Type.STRING,
                  description: 'Optional 2-letter ISO country code for catalog routing (US, KR, JP, GB, ES, IN, etc.).',
                },
              },
              required: ['query'],
            },
            description: '4 to 6 concrete catalog search queries across real artists and tracks.',
          },
        },
        required: ['playlistTitle', 'mood', 'summary', 'searchQueries'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  const plan = JSON.parse(rawText) as GeminiIntentPlan;
  const fallbackLanguage =
    Array.isArray(plan.languages) && plan.languages.length === 1 ? plan.languages[0] : undefined;

  const normalizedIntents: AiQueryIntentItem[] = (
    Array.isArray(plan.searchQueries) && plan.searchQueries.length > 0
      ? plan.searchQueries
      : [{ query: params.prompt.trim() }]
  )
    .map((entry): AiQueryIntentItem | null => {
      if (typeof entry === 'string') {
        const q = entry.trim();
        return q ? { query: q, language: fallbackLanguage } : null;
      }
      const q = String(entry?.query || '').trim();
      if (!q) return null;
      const lang = entry?.language ? String(entry.language).trim() : fallbackLanguage;
      const rawCountry = entry?.country
        ? String(entry.country).trim().toUpperCase().slice(0, 2)
        : lang
        ? LANGUAGE_TO_DEFAULT_COUNTRY[lang.toLowerCase()]
        : undefined;
      return {
        query: q,
        language: lang && lang !== 'All' && lang !== 'Worldwide' ? lang : undefined,
        country: /^[A-Z]{2}$/.test(rawCountry || '') ? rawCountry : undefined,
      };
    })
    .filter((item): item is AiQueryIntentItem => item !== null)
    .slice(0, 6);

  const intentsToRun =
    normalizedIntents.length > 0
      ? normalizedIntents
      : [{ query: params.prompt.trim(), language: fallbackLanguage }];

  const searchResults = await Promise.allSettled(
    intentsToRun.map((intent) =>
      searchAllProviders({
        query: intent.query,
        filter: 'songs',
        language: intent.language,
        country: intent.country,
        explicitFilter: params.explicitFilter,
        limit: 12,
      })
    )
  );

  const providerNotes = new Set<string>();
  const queryBuckets = intentsToRun.map((intent, idx) => {
    const res = searchResults[idx];
    if (!res || res.status !== 'fulfilled') {
      return { query: intent.query, language: intent.language, tracks: [] as Track[] };
    }
    for (const err of res.value.providerErrors || []) {
      providerNotes.add(`${err.provider}: ${err.message}`);
    }
    return {
      query: intent.query,
      language: intent.language,
      tracks: res.value.tracks,
    };
  });

  const wantsModifiedVersions =
    Boolean(plan.wantsModifiedVersions) || EXPLICIT_MODIFIED_REQUEST_RE.test(params.prompt);
  const wantsLongAudio = EXPLICIT_LONG_AUDIO_REQUEST_RE.test(params.prompt);

  const curatedTracks = curateResolvedAiTracks({
    queryBuckets,
    wantsModifiedVersions,
    wantsLongAudio,
    dislikedIds: new Set((params.dislikedIds || []).map((id) => String(id))),
    limit: 18,
  });

  return {
    playlistTitle: plan.playlistTitle || 'Curated Session',
    mood: plan.mood || 'Curated Discovery',
    summary: plan.summary || 'Resolved live tracks matching your request.',
    intents: intentsToRun.map((i) => i.query),
    languages: Array.isArray(plan.languages)
      ? plan.languages.map((l) => String(l).trim()).filter(Boolean)
      : undefined,
    tracks: curatedTracks,
    providerNotes: providerNotes.size > 0 ? Array.from(providerNotes) : undefined,
  };
}
