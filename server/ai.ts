import { GoogleGenAI, Type } from '@google/genai';
import type { AiDiscoveryResponse, Track } from '../src/types/music.ts';
import { searchAllProviders } from './providers.ts';

interface GeminiIntentPlan {
  playlistTitle: string;
  mood: string;
  summary: string;
  language?: string;
  searchQueries: string[];
}

export async function runWaveChordAiDiscovery(params: {
  prompt: string;
  preferredLanguages?: string[];
  recentArtists?: string[];
  likedTitles?: string[];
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
  if (params.preferredLanguages?.length) {
    userContextLines.push(`User preferred languages: ${params.preferredLanguages.join(', ')}`);
  }
  if (params.recentArtists?.length) {
    userContextLines.push(`Recently listened artists: ${params.recentArtists.slice(0, 8).join(', ')}`);
  }
  if (params.likedTitles?.length) {
    userContextLines.push(`Liked songs: ${params.likedTitles.slice(0, 8).join(', ')}`);
  }

  const systemInstruction = `You are WaveChord AI, an expert music curator and catalog search planner.
Your job is to translate a listener's natural-language mood, activity, language, or taste prompt into concise, real-world search queries that will be executed against live music streaming APIs (Audius, iTunes, Jamendo, YouTube).
Rules:
- Never fabricate URLs or pretend tracks are available.
- Return 4 to 6 targeted search queries (real artist names, real genres, real regional song/composer keywords like Telugu, Hindi, Tamil, Malayalam, Kannada, Punjabi, Korean, English).
- Keep the playlist title concise (2-5 words), natural, and editorial.
- Keep the curator summary to 1-2 crisp sentences.`;

  const contents = [
    `Listener request: "${params.prompt.trim()}"`,
    userContextLines.length > 0 ? userContextLines.join('\n') : '',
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
          language: {
            type: Type.STRING,
            description: 'Primary language if specified (e.g., Telugu, Hindi, English, Tamil, Korean, All).',
          },
          searchQueries: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '4 to 6 concrete catalog search queries (real artists, songs, or genre terms).',
          },
        },
        required: ['playlistTitle', 'mood', 'summary', 'searchQueries'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  const plan = JSON.parse(rawText) as GeminiIntentPlan;
  const queries = Array.isArray(plan.searchQueries)
    ? plan.searchQueries.map((q) => String(q).trim()).filter(Boolean).slice(0, 6)
    : [params.prompt.trim()];

  // Resolve Gemini's search intents against actual live provider catalogs
  const searchResults = await Promise.allSettled(
    queries.map((q) =>
      searchAllProviders({
        query: q,
        filter: 'all',
        language: plan.language && plan.language !== 'All' ? plan.language : undefined,
        explicitFilter: params.explicitFilter,
      })
    )
  );

  const uniqueTracks = new Map<string, Track>();
  const providerNotes = new Set<string>();

  for (const res of searchResults) {
    if (res.status !== 'fulfilled') continue;
    for (const err of res.value.providerErrors || []) {
      providerNotes.add(`${err.provider}: ${err.message}`);
    }
    for (const track of res.value.tracks.slice(0, 4)) {
      if (!uniqueTracks.has(track.id)) {
        uniqueTracks.set(track.id, track);
      }
    }
  }

  return {
    playlistTitle: plan.playlistTitle || 'Curated Session',
    mood: plan.mood || 'Curated Discovery',
    summary: plan.summary || 'Resolved live tracks matching your request.',
    intents: queries,
    tracks: Array.from(uniqueTracks.values()).slice(0, 18),
    providerNotes: providerNotes.size > 0 ? Array.from(providerNotes) : undefined,
  };
}
