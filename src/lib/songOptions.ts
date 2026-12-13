import type {
  AudioStreamInfo,
  OfficialVideoCandidate,
  ResolvedStreamCandidate,
  Track,
} from '../types/music';
import type { StoredAudioFile } from './db';

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const MODIFIED_VERSION_RE =
  /\b(slowed(?:\s*(?:to\s+perfection|&|and|\+)?\s*(?:reverb)?)?|sped\s*up|speed\s*up|nightcore|daycore|reverb(?:ed)?|chopped\s*(?:&|and)?\s*screwed|8d\s*audio|8d|bass\s*boosted|remix|rmx|mashup)\b/i;

const VARIANT_BRACKET_RE =
  /\s*[\(\[]\s*(?:slowed(?:\s*(?:to\s+perfection|&|and|\+)?\s*(?:reverb)?)?|sped\s*up|speed\s*up|nightcore|daycore|reverb(?:ed)?|chopped\s*(?:&|and)?\s*screwed|8d(?:\s*audio)?|bass\s*boosted|[^)\]]*remix[^)\]]*)\s*[\)\]]/gi;

const VARIANT_SUFFIX_RE =
  /\s*[-–—|]\s*(?:slowed(?:\s*(?:to\s+perfection|&|and|\+)?\s*(?:reverb)?)?|sped\s*up|speed\s*up|nightcore|reverb(?:ed)?|8d(?:\s*audio)?|bass\s*boosted)\s*$/i;

const ARTIST_SPLIT_RE = /\s*(?:,|;|•|\s+&\s+|\b(?:featuring|feat\.?|ft\.?)(?=\s|$))\s*/i;

/**
 * Splits a multi-artist credit string cleanly into unique non-empty artist names
 * while preserving original display order.
 */
export function parseArtistNames(artistCredit?: string | null): string[] {
  if (!artistCredit) return [];
  const raw = artistCredit.trim();
  if (!raw || /^unknown artist$/i.test(raw)) return [];

  const parts = raw
    .split(ARTIST_SPLIT_RE)
    .map((p) => p.trim())
    .filter((p) => Boolean(p) && !/^unknown artist$/i.test(p));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out.length > 0 ? out : [raw];
}

/**
 * Detects whether a track title clearly marks an edited/slowed/sped-up/remix version.
 */
export function hasModifiedVariantTag(title?: string | null): boolean {
  if (!title) return false;
  return MODIFIED_VERSION_RE.test(title);
}

/**
 * Strips common slowed/sped-up/reverb/remix annotations to recover the base title.
 */
export function stripTrackModificationTags(title: string): string {
  return title
    .replace(VARIANT_BRACKET_RE, ' ')
    .replace(VARIANT_SUFFIX_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface RevertCapability {
  visible: boolean;
  reason: 'speed' | 'stream' | 'variant' | null;
  baseTitle?: string;
}

/**
 * Determines whether "Revert to original" is genuinely applicable for the selected track.
 * Keeps the option hidden for normal unmodified playback.
 */
export function getRevertCapability(
  track: Track | null | undefined,
  opts: {
    isCurrentPlayingTrack: boolean;
    playbackSpeed: number;
    availableStreamCandidates?: ResolvedStreamCandidate[];
  }
): RevertCapability {
  if (!track) return { visible: false, reason: null };

  if (opts.isCurrentPlayingTrack && Math.abs((opts.playbackSpeed || 1) - 1) > 0.01) {
    return { visible: true, reason: 'speed' };
  }

  const cands = opts.availableStreamCandidates || [];
  if (opts.isCurrentPlayingTrack && cands.length > 1) {
    const primaryRef = cands[0]?.track?.playbackRef;
    if (primaryRef && track.playbackRef && track.playbackRef !== primaryRef) {
      return { visible: true, reason: 'stream' };
    }
  }

  if (hasModifiedVariantTag(track.title)) {
    const baseTitle = stripTrackModificationTags(track.title);
    if (baseTitle && baseTitle.toLowerCase() !== track.title.trim().toLowerCase()) {
      return { visible: true, reason: 'variant', baseTitle };
    }
  }

  return { visible: false, reason: null };
}

/**
 * Validates search results to find an honest, high-confidence unmodified original catalog match.
 */
export function findVerifiedOriginalCatalogMatch(
  sourceTrack: Track,
  candidates: Track[]
): Track | null {
  const baseTitle = stripTrackModificationTags(sourceTrack.title).toLowerCase();
  if (!baseTitle || candidates.length === 0) return null;

  const sourceArtists = parseArtistNames(sourceTrack.artist).map((a) => a.toLowerCase());

  for (const cand of candidates) {
    if (!cand || cand.id === sourceTrack.id) continue;
    if (hasModifiedVariantTag(cand.title)) continue;

    const candBase = stripTrackModificationTags(cand.title).toLowerCase();
    if (!candBase) continue;

    const titleMatches =
      candBase === baseTitle ||
      candBase.includes(baseTitle) ||
      baseTitle.includes(candBase);
    if (!titleMatches) continue;

    const candArtistLower = (cand.artist || '').toLowerCase();
    const artistMatches =
      sourceArtists.length === 0 ||
      sourceArtists.some((a) => candArtistLower.includes(a));
    if (!artistMatches) continue;

    return cand;
  }

  return null;
}

/**
 * Resolves the verified Official Video candidate strictly for the selected track.
 */
export function resolveOfficialVideoCandidateForTrack(
  track: Track | null | undefined,
  currentTrack: Track | null | undefined,
  activeOfficialVideoCandidate: OfficialVideoCandidate | null | undefined
): OfficialVideoCandidate | null {
  if (!track) return null;
  if (currentTrack?.id === track.id && activeOfficialVideoCandidate?.videoId) {
    return activeOfficialVideoCandidate;
  }

  const directVideoId =
    track.videoId && YT_ID_RE.test(track.videoId)
      ? track.videoId
      : track.provider === 'youtube' && track.playbackRef && YT_ID_RE.test(track.playbackRef)
      ? track.playbackRef
      : null;

  if (!directVideoId) return null;

  return {
    videoId: directVideoId,
    title: track.title,
    artist: track.artist,
    duration: track.duration,
    artwork: track.artwork,
  };
}

/**
 * Builds an accurate, shareable link & text payload strictly for the selected track.
 */
export function buildSongSharePayload(track: Track): {
  title: string;
  text: string;
  url: string;
} {
  const directYtId =
    track.videoId && YT_ID_RE.test(track.videoId)
      ? track.videoId
      : track.provider === 'youtube' && track.playbackRef && YT_ID_RE.test(track.playbackRef)
      ? track.playbackRef
      : null;

  const url =
    track.externalUrl ||
    (directYtId ? `https://music.youtube.com/watch?v=${directYtId}` : '') ||
    (typeof window !== 'undefined' ? window.location.href : '');

  const credit = track.artist ? `${track.title} — ${track.artist}` : track.title;
  const text = url && url !== (typeof window !== 'undefined' ? window.location.href : '')
    ? `${credit}\n${url}`
    : credit;

  return {
    title: track.title,
    text,
    url,
  };
}

export function formatSongDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return 'Not available';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatProviderName(track: Track): string {
  if (track.sourceName) return track.sourceName;
  switch (track.provider) {
    case 'youtube':
      return 'YouTube Music';
    case 'saavn':
      return 'JioSaavn';
    case 'spotify':
      return 'Spotify';
    case 'audius':
      return 'Audius';
    case 'jamendo':
      return 'Jamendo';
    case 'soundcloud':
      return 'SoundCloud';
    case 'itunes':
      return 'iTunes';
    case 'deezer':
      return 'Deezer';
    case 'local':
      return 'Local Audio';
    case 'webdav':
      return 'WebDAV';
    case 'smb':
      return 'SMB Share';
    case 'addon':
      return 'Custom Addon';
    default:
      return String(track.provider || 'Unknown').toUpperCase();
  }
}

export interface SongMetadataRow {
  label: string;
  value: string;
}

/**
 * Builds verified metadata rows strictly for the selected track (zero fabricated fields
 * and zero cross-bleed from an unrelated currently-playing track).
 */
export function buildSongMetadataRows(
  track: Track,
  opts: {
    isCurrentPlayingTrack: boolean;
    activeAudioInfo?: AudioStreamInfo | null;
    offlineRecord?: StoredAudioFile;
    isCachedOnDevice: boolean;
  }
): SongMetadataRow[] {
  const audioInfo = opts.isCurrentPlayingTrack
    ? opts.activeAudioInfo || track.audioInfo
    : track.audioInfo;

  const qualitySummary =
    opts.offlineRecord?.actualQualityLabel ||
    (audioInfo
      ? [
          audioInfo.isLossless ? `Lossless ${audioInfo.codec}` : audioInfo.codec,
          audioInfo.bitrateKbps ? `${audioInfo.bitrateKbps} kbps` : null,
          audioInfo.sampleRateHz
            ? `${(audioInfo.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')} kHz`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null) ||
    track.capabilities?.qualityLabel ||
    'Standard stream';

  const storageLabel = opts.offlineRecord
    ? 'Downloaded for offline'
    : opts.isCachedOnDevice
    ? 'Cached on device'
    : track.provider === 'local'
    ? 'Local file'
    : 'Streaming';

  const rows: SongMetadataRow[] = [
    { label: 'Title', value: track.title },
    { label: 'Artist', value: track.artist || 'Unknown Artist' },
    { label: 'Album', value: track.album || 'Single / Not specified' },
  ];

  if (track.releaseYear) {
    rows.push({ label: 'Release', value: track.releaseYear });
  }
  if (track.genre) {
    rows.push({ label: 'Genre', value: track.genre });
  }

  rows.push(
    { label: 'Duration', value: formatSongDuration(track.duration) },
    { label: 'Source', value: audioInfo?.sourceName || formatProviderName(track) },
    { label: 'Audio Quality', value: qualitySummary },
    { label: 'Device Storage', value: storageLabel }
  );

  if (track.isrc) {
    rows.push({ label: 'ISRC', value: track.isrc });
  }
  if (track.videoId) {
    rows.push({ label: 'Video ID', value: track.videoId });
  }

  return rows;
}
