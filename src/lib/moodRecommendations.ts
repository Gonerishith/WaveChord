import type { UserTasteProfile } from './recommendations';
import { isMusicOnlyTrack } from './musicFilter';
import type {
  ExploreCategory,
  HistoryEntry,
  Track,
  YouTubeMusicLibrarySync,
} from '../types/music';

export type MoodIllustrationId =
  | 'energy'
  | 'relax'
  | 'feeling-blue'
  | 'chill'
  | 'focus'
  | 'gaming'
  | 'party'
  | 'romance'
  | 'commute'
  | 'feel-good'
  | 'sleep'
  | 'workout'
  | 'family'
  | 'monsoon'
  | 'default';

export interface MoodVisualStyle {
  backgroundColor: string;
  illustrationId: MoodIllustrationId;
}

const MOOD_VISUAL_STYLES: Record<string, MoodVisualStyle> = {
  energy: { backgroundColor: '#0FB500', illustrationId: 'energy' },
  energize: { backgroundColor: '#0FB500', illustrationId: 'energy' },
  relax: { backgroundColor: '#00B2FF', illustrationId: 'relax' },
  'feeling-blue': { backgroundColor: '#2040BF', illustrationId: 'feeling-blue' },
  sad: { backgroundColor: '#2040BF', illustrationId: 'feeling-blue' },
  chill: { backgroundColor: '#5C7CFA', illustrationId: 'chill' },
  focus: { backgroundColor: '#6E7484', illustrationId: 'focus' },
  gaming: { backgroundColor: '#5E35B1', illustrationId: 'gaming' },
  party: { backgroundColor: '#B438CC', illustrationId: 'party' },
  romance: { backgroundColor: '#D61A3C', illustrationId: 'romance' },
  commute: { backgroundColor: '#E09F00', illustrationId: 'commute' },
  'feel-good': { backgroundColor: '#28B86A', illustrationId: 'feel-good' },
  sleep: { backgroundColor: '#4E31AA', illustrationId: 'sleep' },
  workout: { backgroundColor: '#EA580C', illustrationId: 'workout' },
  family: { backgroundColor: '#0EA57A', illustrationId: 'family' },
  monsoon: { backgroundColor: '#2C729C', illustrationId: 'monsoon' },
};

const MOOD_KEYWORDS: Record<string, string[]> = {
  energy: ['energy', 'energetic', 'upbeat', 'hype', 'power', 'rock', 'dance', 'pop', 'edm', 'fast', 'electro', 'workout'],
  relax: ['relax', 'calm', 'soft', 'acoustic', 'chill', 'breeze', 'easy', 'ambient', 'mellow', 'unplugged'],
  'feeling-blue': ['blue', 'sad', 'heartbreak', 'lonely', 'melancholy', 'miss', 'tears', 'broken', 'ballad', 'slowed', 'emotional'],
  chill: ['chill', 'lofi', 'lo-fi', 'indie', 'sunset', 'vibe', 'late night', 'smooth', 'r&b'],
  focus: ['focus', 'study', 'instrumental', 'piano', 'ambient', 'deep', 'concentration', 'classical', 'synth', 'minimal'],
  gaming: ['gaming', 'phonk', 'electronic', 'synthwave', 'bass', 'cyberpunk', 'edm', 'remix', 'trap', 'boss'],
  party: ['party', 'club', 'dance', 'disco', 'house', 'reggaeton', 'dj', 'mix', 'festival', 'hip-hop'],
  romance: ['love', 'romance', 'romantic', 'heart', 'valentine', 'kiss', 'duet', 'sweet', 'slow'],
  commute: ['drive', 'road', 'highway', 'commute', 'cruise', 'night', 'pop', 'alt', 'car'],
  'feel-good': ['happy', 'good', 'sunshine', 'joy', 'smile', 'bright', 'summer', 'uplift', 'funk', 'soul'],
  sleep: ['sleep', 'night', 'lullaby', 'dream', 'ambient', 'piano', 'rain', 'peaceful', 'meditation'],
  workout: ['workout', 'gym', 'run', 'cardio', 'hiit', 'beast', 'training', 'pump', 'motivation'],
  family: ['family', 'sing', 'classic', 'acoustic', 'warm', 'together', 'hits'],
  monsoon: ['rain', 'monsoon', 'storm', 'cloud', 'breeze', 'acoustic', 'water'],
};

/**
 * Curated global moods ordered to match BitChord's visual hierarchy.
 * All queries are worldwide and multi-genre with zero region lock-in.
 */
export const WORLDWIDE_DEFAULT_MOODS: ExploreCategory[] = [
  { id: 'energy', title: 'Energy', color: '#0FB500', artwork: '', query: 'high energy upbeat pop rock electronic hits', kind: 'mood' },
  { id: 'relax', title: 'Relax', color: '#00B2FF', artwork: '', query: 'relax chill ambient acoustic soft music', kind: 'mood' },
  { id: 'feeling-blue', title: 'Feeling Blue', color: '#2040BF', artwork: '', query: 'emotional heartbreak sad acoustic ballads', kind: 'mood' },
  { id: 'chill', title: 'Chill', color: '#5C7CFA', artwork: '', query: 'chill lo-fi indie acoustic music', kind: 'mood' },
  { id: 'focus', title: 'Focus', color: '#6E7484', artwork: '', query: 'deep focus instrumental ambient concentration', kind: 'mood' },
  { id: 'gaming', title: 'Gaming', color: '#5E35B1', artwork: '', query: 'gaming electronic synthwave phonk bass', kind: 'mood' },
  { id: 'party', title: 'Party', color: '#B438CC', artwork: '', query: 'party dance club worldwide hits', kind: 'mood' },
  { id: 'romance', title: 'Romance', color: '#D61A3C', artwork: '', query: 'romantic love songs global pop soul acoustic', kind: 'mood' },
  { id: 'commute', title: 'Commute', color: '#E09F00', artwork: '', query: 'drive commute pop r&b indie hits', kind: 'mood' },
  { id: 'feel-good', title: 'Feel good', color: '#28B86A', artwork: '', query: 'happy feel good uplifting pop soul hits', kind: 'mood' },
  { id: 'sleep', title: 'Sleep', color: '#4E31AA', artwork: '', query: 'calm sleep piano ambient peaceful', kind: 'mood' },
  { id: 'workout', title: 'Workout', color: '#EA580C', artwork: '', query: 'workout gym high energy cardio motivation', kind: 'mood' },
  { id: 'family', title: 'Family', color: '#0EA57A', artwork: '', query: 'family acoustic sing along classics', kind: 'mood' },
];

export function getMoodVisualStyle(categoryIdOrTitle: string): MoodVisualStyle {
  const key = categoryIdOrTitle
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (MOOD_VISUAL_STYLES[key]) {
    return MOOD_VISUAL_STYLES[key];
  }
  return {
    backgroundColor: '#3B82F6',
    illustrationId: 'default',
  };
}

/**
 * Merges live backend exploreCategories with BitChord-aligned worldwide moods:
 * - Normalizes legacy aliases (`energize` -> `energy`, `sad` -> `feeling-blue`) while keeping live InnerTube tokens.
 * - Preserves curated global order (`Energy`, `Relax`, `Feeling Blue`, ...) without forcing regional bias.
 */
export function buildDisplayMoodCategories(exploreCategories: ExploreCategory[]): ExploreCategory[] {
  const incomingMoods = (exploreCategories || []).filter((c) => c.kind === 'mood');
  const byId = new Map<string, ExploreCategory>();

  for (const cat of incomingMoods) {
    const normalizedId =
      cat.id === 'energize' ? 'energy' : cat.id === 'sad' ? 'feeling-blue' : cat.id;
    const existing = byId.get(normalizedId);
    if (!existing) {
      byId.set(normalizedId, { ...cat, id: normalizedId });
    }
  }

  const ordered: ExploreCategory[] = [];
  const usedIds = new Set<string>();

  for (const seed of WORLDWIDE_DEFAULT_MOODS) {
    const live = byId.get(seed.id);
    const visual = getMoodVisualStyle(seed.id);
    ordered.push({
      ...seed,
      ...(live || {}),
      id: seed.id,
      title: seed.title,
      color: visual.backgroundColor,
      query: live?.query || seed.query,
    });
    usedIds.add(seed.id);
  }

  for (const cat of incomingMoods) {
    const normalizedId =
      cat.id === 'energize' ? 'energy' : cat.id === 'sad' ? 'feeling-blue' : cat.id;
    if (usedIds.has(normalizedId)) continue;
    usedIds.add(normalizedId);
    const visual = getMoodVisualStyle(normalizedId);
    ordered.push({
      ...cat,
      id: normalizedId,
      color: cat.color || visual.backgroundColor,
    });
  }

  return ordered;
}

export interface PersonalizedMoodSeedParams {
  seedArtists: string[];
  seedGenres: string[];
  preferredLanguages: string[];
}

export function buildPersonalizedMoodSeedParams(options: {
  tasteProfile?: UserTasteProfile | null;
  preferredLanguages?: string[];
  history?: HistoryEntry[];
  ytMusicConnected?: boolean;
  ytMusicLibrary?: YouTubeMusicLibrarySync | null;
}): PersonalizedMoodSeedParams {
  const artistList: string[] = [];
  const seenArtist = new Set<string>();
  const addArtist = (raw?: string | null) => {
    const clean = String(raw || '')
      .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
      .trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenArtist.has(key)) return;
    seenArtist.add(key);
    artistList.push(clean);
  };

  for (const a of options.tasteProfile?.topArtists || []) {
    addArtist(a);
    if (artistList.length >= 3) break;
  }
  if (artistList.length < 3 && options.history) {
    for (const entry of [...options.history].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0))) {
      if (!isMusicOnlyTrack(entry?.track, 'history')) continue;
      addArtist(entry.track.artist);
      if (artistList.length >= 3) break;
    }
  }
  if (artistList.length < 3 && options.ytMusicConnected && options.ytMusicLibrary?.historyTracks) {
    for (const tr of options.ytMusicLibrary.historyTracks) {
      if (!isMusicOnlyTrack(tr, 'history')) continue;
      addArtist(tr.artist);
      if (artistList.length >= 3) break;
    }
  }

  const seedGenres = (options.tasteProfile?.topGenres || []).slice(0, 3);
  const preferredLanguages = (options.preferredLanguages || [])
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 4);

  return {
    seedArtists: artistList.slice(0, 3),
    seedGenres,
    preferredLanguages,
  };
}

/**
 * Extracts strictly mood-aligned tracks from the listener's real history, likes,
 * and connected YouTube Music library. Never pads with unrelated songs.
 */
export function rankPersonalMoodTracks(options: {
  categoryId: string;
  history: HistoryEntry[];
  likedTracks: Track[];
  ytMusicConnected: boolean;
  ytMusicLibrary: YouTubeMusicLibrarySync | null;
  explicitFilter?: boolean;
  limit?: number;
}): Track[] {
  const normalizedId =
    options.categoryId === 'energize'
      ? 'energy'
      : options.categoryId === 'sad'
      ? 'feeling-blue'
      : options.categoryId.toLowerCase();
  const keywords = MOOD_KEYWORDS[normalizedId] || [normalizedId];
  const limit = Math.max(1, options.limit ?? 10);

  const pool: { track: Track; boost: number }[] = [];
  for (const h of options.history || []) {
    if (h?.track) pool.push({ track: h.track, boost: 2 });
  }
  for (const t of options.likedTracks || []) {
    pool.push({ track: t, boost: 3 });
  }
  if (options.ytMusicConnected && options.ytMusicLibrary) {
    for (const t of options.ytMusicLibrary.likedTracks || []) {
      pool.push({ track: t, boost: 3 });
    }
    for (const t of options.ytMusicLibrary.historyTracks || []) {
      pool.push({ track: t, boost: 2 });
    }
  }

  const seen = new Set<string>();
  const scored: { track: Track; score: number }[] = [];

  for (const item of pool) {
    const t = item.track;
    if (!t?.id || !isMusicOnlyTrack(t, 'recommendation')) continue;
    if (options.explicitFilter && t.isExplicit) continue;

    const fp = `${t.title.toLowerCase().trim()}::${(t.artist || '').toLowerCase().trim()}`;
    if (seen.has(t.id) || seen.has(fp)) continue;
    seen.add(t.id);
    seen.add(fp);

    const haystack = `${t.title} ${t.album || ''} ${t.genre || ''} ${t.artist || ''}`.toLowerCase();
    let keywordHits = 0;
    for (const kw of keywords) {
      if (haystack.includes(kw)) {
        keywordHits += 1;
      }
    }

    // Never include unrelated library tracks simply to fill the mood collection
    if (keywordHits === 0) continue;

    const score = keywordHits * 4 + item.boost;
    if (score >= 5) {
      scored.push({ track: t, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.track);
}
