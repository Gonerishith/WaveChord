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
  'binilyrics',
  'better_lyrics',
  'unison',
  'better_lyrics_portato',
  'lyricsplus',
  'youtube_music',
  'youtube_captions',
  'kugou',
  'lrclib',
  'genius',
];

export const LYRICS_PROVIDER_CATALOG: Record<LyricsProviderId, LyricsProviderMeta> = {
  lrc_red: {
    id: 'lrc_red',
    name: 'lrc.red',
    description: 'Apple timings by recording, syllable by syllable',
    supportsWordSync: true,
  },
  binilyrics: {
    id: 'binilyrics',
    name: 'BiniLyrics',
    description: 'The same Apple timings, matched on the recording itself',
    supportsWordSync: true,
    clientRestricted: true,
  },
  better_lyrics: {
    id: 'better_lyrics',
    name: 'BetterLyrics',
    description: 'Apple Music timings, word by word',
    supportsWordSync: true,
    requiresServerKey: true,
  },
  unison: {
    id: 'unison',
    name: 'Unison',
    description: 'Contributed by listeners, so it has what nobody licensed',
    supportsWordSync: true,
  },
  better_lyrics_portato: {
    id: 'better_lyrics_portato',
    name: 'BetterLyrics Portato',
    description: 'QQ Music karaoke timings through BetterLyrics',
    supportsWordSync: true,
  },
  lyricsplus: {
    id: 'lyricsplus',
    name: 'LyricsPlus',
    description: 'Syllable by syllable, on community mirrors',
    supportsWordSync: true,
  },
  youtube_music: {
    id: 'youtube_music',
    name: 'YouTube Music',
    description: "Timed lyrics from the playing video's Lyrics tab",
    supportsWordSync: false,
  },
  youtube_captions: {
    id: 'youtube_captions',
    name: 'YouTube captions',
    description: 'Timed captions matched to the exact playing video',
    supportsWordSync: false,
  },
  kugou: {
    id: 'kugou',
    name: 'KuGou',
    description: 'Whole lines, strong outside the English catalogue',
    supportsWordSync: false,
  },
  lrclib: {
    id: 'lrclib',
    name: 'LRCLIB',
    description: 'Whole lines only, and always up',
    supportsWordSync: true,
  },
  genius: {
    id: 'genius',
    name: 'Genius',
    description: 'Plain text fallback, massive web catalogue',
    supportsWordSync: false,
  },
  netease: {
    id: 'netease',
    name: 'NetEase',
    description: 'International & Asian catalog supporting YRC word-level and LRC line sync',
    supportsWordSync: true,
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
