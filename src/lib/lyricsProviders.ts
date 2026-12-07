import type { LyricsProviderId, LyricsSyncType } from '../types/music';

export interface LyricsProviderMeta {
  id: LyricsProviderId;
  name: string;
  description: string;
  supportsWordSync: boolean;
  requiresServerKey?: boolean;
  clientRestricted?: boolean;
}

export const DEFAULT_LYRICS_PROVIDER_ORDER: LyricsProviderId[] = [
  'lrc_red',
  'lyricsplus',
  'unison',
  'lrclib',
  'netease',
  'kugou',
  'youtube_music',
  'youtube_captions',
  'better_lyrics',
  'paxsenix',
  'simpmusic',
  'binilyrics',
];

export const LYRICS_PROVIDER_CATALOG: Record<LyricsProviderId, LyricsProviderMeta> = {
  lrc_red: {
    id: 'lrc_red',
    name: 'lrc.red',
    description: 'ISRC-matched word-level TTML lyrics with Apple-style syllable & word timing',
    supportsWordSync: true,
  },
  lyricsplus: {
    id: 'lyricsplus',
    name: 'LyricsPlus',
    description: 'Community & multi-catalog word/syllable synchronized lyrics API',
    supportsWordSync: true,
  },
  unison: {
    id: 'unison',
    name: 'Unison',
    description: 'Rich-sync TTML & LRC community lyrics provider with ETag caching',
    supportsWordSync: true,
  },
  lrclib: {
    id: 'lrclib',
    name: 'LRCLIB',
    description: 'Open-source database with line-synced LRC & word-synced lyricsfile support',
    supportsWordSync: true,
  },
  netease: {
    id: 'netease',
    name: 'NetEase',
    description: 'International & Asian catalog supporting YRC word-level and LRC line sync',
    supportsWordSync: true,
  },
  kugou: {
    id: 'kugou',
    name: 'KuGou',
    description: 'Asian & global catalog LRC lyrics search',
    supportsWordSync: false,
  },
  youtube_music: {
    id: 'youtube_music',
    name: 'YouTube Music',
    description: 'Official YouTube Music browse lyrics fallback (plain text)',
    supportsWordSync: false,
  },
  youtube_captions: {
    id: 'youtube_captions',
    name: 'YouTube captions',
    description: 'Timed caption tracks for official music videos',
    supportsWordSync: false,
  },
  better_lyrics: {
    id: 'better_lyrics',
    name: 'Better Lyrics',
    description: 'Word-level TTML API (requires optional server X-API-Key)',
    supportsWordSync: true,
    requiresServerKey: true,
  },
  paxsenix: {
    id: 'paxsenix',
    name: 'Paxsenix',
    description: 'Apple Music / Musixmatch TTML aggregator (requires optional server API key)',
    supportsWordSync: true,
    requiresServerKey: true,
  },
  simpmusic: {
    id: 'simpmusic',
    name: 'SimpMusic',
    description: 'Official SimpMusic client-restricted lyrics service',
    supportsWordSync: false,
    clientRestricted: true,
  },
  binilyrics: {
    id: 'binilyrics',
    name: 'BiniLyrics',
    description: 'Word-level TTML endpoint (edge-protected)',
    supportsWordSync: true,
    clientRestricted: true,
  },
};

export function normalizeLyricsProviderOrder(order?: LyricsProviderId[]): LyricsProviderId[] {
  const validSet = new Set<LyricsProviderId>(DEFAULT_LYRICS_PROVIDER_ORDER);
  const seen = new Set<LyricsProviderId>();
  const result: LyricsProviderId[] = [];
  if (Array.isArray(order)) {
    for (const id of order) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  for (const id of DEFAULT_LYRICS_PROVIDER_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

export function formatSyncSummary(syncType: LyricsSyncType): string {
  switch (syncType) {
    case 'syllable':
    case 'word':
      return 'Word by word';
    case 'line':
      return 'Line by line';
    case 'plain':
      return 'Plain text, not synced';
    default:
      return 'Unavailable';
  }
}
