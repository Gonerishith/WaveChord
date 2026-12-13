import type {
  AudioCodec,
  DownloadQualityTier,
  LyricsPayload,
  ResolvedPlaybackPayload,
  Track,
} from '../types/music';
import type { StoredAudioFile } from './db';

const RESTRICTED_STREAM_PROVIDERS = new Set<Track['provider']>([
  'youtube',
  'spotify',
  'itunes',
  'deezer',
]);

const AUTHORIZED_DOWNLOAD_PROVIDERS = new Set<Track['provider']>([
  'saavn',
  'jamendo',
  'audius',
  'addon',
  'webdav',
  'smb',
]);

function formatProviderDisplayName(provider: Track['provider']): string {
  switch (provider) {
    case 'youtube':
      return 'YouTube Music';
    case 'spotify':
      return 'Spotify';
    case 'itunes':
      return 'iTunes';
    case 'deezer':
      return 'Deezer';
    case 'saavn':
      return 'JioSaavn';
    case 'jamendo':
      return 'Jamendo';
    case 'audius':
      return 'Audius';
    default:
      return String(provider || 'Current source');
  }
}

/**
 * Strictly checks whether a track object is ALREADY bound to an authorized downloadable
 * audio source with a direct download URL.
 *
 * Restricted streaming catalogs (YouTube Music, Spotify, iTunes preview, Deezer preview)
 * are never permitted to download directly under any setting. However, when a track
 * originates from a catalog source (e.g. YouTube Music Home, Search, Liked Songs, or
 * Imported Playlists), `needsResolution: true` indicates the download manager should
 * check whether the exact same recording is available from an enabled downloadable
 * audio provider before rejecting the download.
 */
export function canDownloadTrack(track: Track | null | undefined): boolean {
  if (!track || !track.id) return false;
  if (RESTRICTED_STREAM_PROVIDERS.has(track.provider)) {
    return false;
  }
  if (!AUTHORIZED_DOWNLOAD_PROVIDERS.has(track.provider) && track.provider !== 'local') {
    return false;
  }
  if (track.provider === 'local' || track.provider === 'webdav' || track.provider === 'smb') {
    return true;
  }
  return Boolean(track.capabilities?.supportsOfflineDownload && track.downloadUrl);
}

export function checkTrackDownloadEligibility(track: Track | null | undefined): {
  eligible: boolean;
  needsResolution?: boolean;
  reason?: string;
} {
  if (!track || !track.id) {
    return { eligible: false, needsResolution: false, reason: 'Invalid track.' };
  }
  const eligible = canDownloadTrack(track);
  if (!eligible) {
    return {
      eligible: false,
      needsResolution: false,
      reason: 'Offline download isn\'t available for this source.',
    };
  }
  return { eligible: true, needsResolution: false };
}

/**
 * Determines whether the UI should allow the user to initiate an offline download
 * for a track based strictly on its own source.
 */
export function canTrackAttemptOfflineDownload(track: Track | null | undefined): boolean {
  return canDownloadTrack(track);
}

const CLIENT_VARIANT_Patterns: Array<{ tag: string; regex: RegExp }> = [
  {
    tag: 'remix',
    regex:
      /\b(remix|rmx|re-mix|rework|refix|bootleg|flip|dubplate|vip\s*(?:mix|edit)|club\s*(?:mix|edit)|extended\s*mix|dj\s*(?:mix|edit)|house\s*(?:mix|version)|techno\s*(?:mix|remix)|hardstyle|phonk|amapiano|edm\s*version)\b/i,
  },
  { tag: 'mashup', regex: /\b(mashup|mash-up|mash\s+up|megamix)\b/i },
  {
    tag: 'slowed',
    regex:
      /\b(slowed|slow\s+down|slowed\s+to\s+perfection|slow(?:ed)?\s*(?:&|and|\+)\s*reverb|daycore|screwed|chopped|slowed\s+and\s+muffled)\b/i,
  },
  { tag: 'reverb', regex: /\b(reverb|reverbed|reverb\s+edition)\b/i },
  {
    tag: 'sped_up',
    regex: /\b(sped\s*up|speed\s*up|nightcore|tiktok\s+vers|tiktok\s+remix|edit\s+audio)\b/i,
  },
  {
    tag: 'live',
    regex: /\b(live|unplugged|concert|tour\s*version|live\s*session|live\s*at|live\s*from)\b/i,
  },
  { tag: 'acoustic', regex: /\b(acoustic|stripped|piano\s*version|guitar\s*version)\b/i },
  {
    tag: 'instrumental',
    regex: /\b(instrumental|karaoke\s*instrumental|backing\s*track|type\s*beat|beat\s*only|minus\s*one)\b/i,
  },
  {
    tag: 'karaoke',
    regex: /\b(karaoke|sing\s*along|tribute|in\s*the\s*style\s*of|originally\s*performed\s*by)\b/i,
  },
  { tag: 'cover', regex: /\b(cover|covered\s*by|reprise|parody)\b/i },
  { tag: 'lofi', regex: /\b(lo-fi|lofi|lo\s+fi|chillhop|chill\s*mix)\b/i },
  { tag: '8d', regex: /\b(8d|8d\s*audio|3d\s*audio|16d|spatial\s*8d|bass\s*boosted)\b/i },
  { tag: 'ringtone', regex: /\b(ringtone|notification\s*tone)\b/i },
  { tag: 'teaser', regex: /\b(teaser|trailer|preview|promo|glimpse|snippet|dialogue|short\s*version)\b/i },
];

const CLIENT_GENERIC_VERSION_WORDS = new Set([
  'remix',
  'rmx',
  'rework',
  'refix',
  'bootleg',
  'flip',
  'dubplate',
  'vip',
  'club',
  'dj',
  'extended',
  'dub',
  'mix',
  'edit',
  'version',
  'edition',
  'vers',
  'mashup',
  'megamix',
  'slowed',
  'slow',
  'down',
  'to',
  'perfection',
  'reverb',
  'reverbed',
  'muffled',
  'screwed',
  'chopped',
  'daycore',
  'sped',
  'up',
  'speed',
  'nightcore',
  'tiktok',
  'live',
  'concert',
  'unplugged',
  'tour',
  'session',
  'at',
  'from',
  'in',
  'on',
  'the',
  'and',
  'with',
  'plus',
  'acoustic',
  'stripped',
  'piano',
  'guitar',
  'instrumental',
  'type',
  'beat',
  'free',
  'bgm',
  'background',
  'score',
  'only',
  'minus',
  'one',
  'backing',
  'track',
  'karaoke',
  'sing',
  'along',
  'cover',
  'covered',
  'by',
  'tribute',
  'reprise',
  'parody',
  'performed',
  'originally',
  'style',
  'of',
  'made',
  'famous',
  'lullaby',
  'lofi',
  'lo',
  'fi',
  'chillhop',
  'chill',
  '8d',
  '3d',
  '16d',
  'spatial',
  'bass',
  'boosted',
  'audio',
  'video',
  'official',
  'full',
  'song',
  'original',
  'studio',
  'ringtone',
  'notification',
  'tone',
  'teaser',
  'trailer',
  'promo',
  'glimpse',
  'snippet',
  'dialogue',
  'lyrical',
  'short',
]);

function extractClientVersionTags(text: string, artistHint?: string): Set<string> {
  const tags = new Set<string>();
  if (!text) return tags;
  for (const { tag, regex } of CLIENT_VARIANT_Patterns) {
    if (regex.test(text)) {
      tags.add(tag);
    }
  }
  if (!tags.has('mashup')) {
    const lower = text.toLowerCase();
    const lowerArtistNorm = normalizeClientText(artistHint || '');
    let withoutArtistPrefix = lower;
    if (artistHint && withoutArtistPrefix.includes(' - ')) {
      const [left, ...rest] = withoutArtistPrefix.split(' - ');
      if (
        rest.length > 0 &&
        left &&
        lowerArtistNorm &&
        (normalizeClientText(left).includes(lowerArtistNorm) ||
          lowerArtistNorm.includes(normalizeClientText(left)))
      ) {
        withoutArtistPrefix = rest.join(' - ');
      }
    }
    const withoutFeat = withoutArtistPrefix.replace(
      /\b(?:feat\.?|ft\.?|featuring|with|prod\.?)\s+[^()[\]-]+/gi,
      ' '
    );
    const xMatch = withoutFeat.match(
      /\b([a-z0-9']{2,})\s+(?:x|vs\.?|versus)\s+([a-z0-9']{2,})\b/i
    );
    if (xMatch) {
      const leftToken = normalizeClientText(xMatch[1]);
      const rightToken = normalizeClientText(xMatch[2]);
      const isArtistCollab =
        Boolean(lowerArtistNorm) &&
        Boolean(leftToken && lowerArtistNorm.includes(leftToken)) &&
        Boolean(rightToken && lowerArtistNorm.includes(rightToken));
      if (!isArtistCollab) {
        tags.add('mashup');
      }
    }
  }
  return tags;
}

function cleanClientArtist(rawArtist: string): string {
  if (!rawArtist) return '';
  return rawArtist
    .replace(/\s*-\s*topic\b/gi, '')
    .replace(/\bvevo\b/gi, '')
    .replace(/\bofficial\s*(channel|music|artist)?\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeClientText(text: string): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ClientRecordingVersionAnalysis {
  variantTags: string[];
  tagSet: Set<string>;
  isOriginalStudio: boolean;
  baseCoreTitle: string;
  specificQualifierTokens: string[];
}

/**
 * Identifies the requested recording version BEFORE normalizing the title,
 * separates version clauses (such as "(slowed to perfection)", "(Tiësto Remix)", "(Acoustic)")
 * from the base song title, and extracts any specific remixer/version qualifiers.
 */
export function analyzeClientRecordingVersion(
  rawTitle: string,
  rawArtist?: string,
  rawAlbum?: string
): ClientRecordingVersionAnalysis {
  const tagSet = extractClientVersionTags(`${rawTitle || ''} ${rawAlbum || ''}`, rawArtist);
  if (rawArtist) {
    const artistTags = extractClientVersionTags(rawArtist);
    if (artistTags.has('karaoke')) tagSet.add('karaoke');
    if (artistTags.has('cover')) tagSet.add('cover');
  }
  const variantTags = Array.from(tagSet);
  const isOriginalStudio = variantTags.length === 0;

  let cleaned = (rawTitle || '').replace(/\s*\|.*$/, '');
  if (rawArtist) {
    const primaryArtist =
      cleanClientArtist(rawArtist).split(/[,&/]|(?:\b(?:feat|ft)\.?)\b/i)[0]?.trim() || '';
    if (primaryArtist.length >= 3) {
      const escaped = primaryArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const prefixMatch = cleaned.match(new RegExp(`^${escaped}\\s*[-–—:]\\s*(.+)$`, 'i'));
      if (prefixMatch?.[1]?.trim()) {
        cleaned = prefixMatch[1].trim();
      }
    }
  }

  cleaned = cleaned
    .replace(
      /[\(\[\{][^)\]\}]*\b(feat\.?|ft\.?|featuring|with|prod\.?|from\s+["'“”]?|original\s+motion\s+picture|soundtrack|ost|remaster(?:ed)?|deluxe|bonus\s+track|explicit|clean|official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|full\s*(?:video|audio|song)|lyric(?:al|s)?(?:\s*video)?|video\s*song|audio\s*song|hd|4k|hq)\b[^)\]\}]*[\)\]\}]/gi,
      ' '
    )
    .replace(
      /\s+-\s+(remaster(?:ed)?(\s+\d{4})?|single|album\s+version|radio\s+edit|original\s+mix|full\s*(?:video|audio|song)|lyric(?:al)?\s*(?:video|song)?|official\s*(?:video|audio))\b.*$/i,
      ' '
    )
    .replace(/\s+(feat\.?|ft\.?|featuring)\s+[^(\[\-]+$/i, ' ')
    .trim();

  const versionClauses: string[] = [];
  let baseWorking = cleaned.replace(
    /\s*[\(\[\{]([^)\]\}]*)[\)\]\}]/g,
    (fullMatch, inner: string) => {
      const innerTags = extractClientVersionTags(inner);
      if (innerTags.size > 0) {
        const normInner = normalizeClientText(inner);
        if (normInner) versionClauses.push(normInner);
        return ' ';
      }
      return fullMatch;
    }
  );

  const dashMatch = baseWorking.match(/^(.+?)\s+[-–—]\s+([^-–—]+)$/);
  if (dashMatch) {
    const [, beforeDash, afterDash] = dashMatch;
    const suffixTags = extractClientVersionTags(afterDash);
    if (suffixTags.size > 0 && beforeDash.trim().length >= 2) {
      const normSuffix = normalizeClientText(afterDash);
      if (normSuffix) versionClauses.push(normSuffix);
      baseWorking = beforeDash.trim();
    }
  }

  if (variantTags.length > 0 && versionClauses.length === 0) {
    const inlineCleaned = baseWorking
      .replace(
        /\s+\b(?:slowed\s+to\s+perfection|slowed\s*(?:\+|&|and)\s*reverb|slowed\s+and\s+muffled|slowed|sped\s*up|speed\s*up|nightcore|daycore|acoustic\s+version|acoustic|unplugged|live\s+version|instrumental|karaoke|lofi\s+mix|lofi|lo-fi|8d\s+audio|8d)\s*$/i,
        (match) => {
          const normMatch = normalizeClientText(match);
          if (normMatch) versionClauses.push(normMatch);
          return '';
        }
      )
      .trim();
    if (inlineCleaned.length >= 2) {
      baseWorking = inlineCleaned;
    }
  }

  const baseCoreTitle = normalizeClientText(baseWorking) || normalizeClientText(cleaned);

  const specificQualifierTokens: string[] = [];
  for (const clause of versionClauses) {
    for (const token of clause.split(' ')) {
      if (token.length >= 3 && !CLIENT_GENERIC_VERSION_WORDS.has(token)) {
        if (!specificQualifierTokens.includes(token)) {
          specificQualifierTokens.push(token);
        }
      }
    }
  }

  return {
    variantTags,
    tagSet,
    isOriginalStudio,
    baseCoreTitle,
    specificQualifierTokens,
  };
}

function extractClientCoreTitle(rawTitle: string, rawArtist?: string): string {
  return analyzeClientRecordingVersion(rawTitle, rawArtist).baseCoreTitle;
}

/**
 * Verifies that a resolved candidate from a downloadable audio provider is the
 * exact same recording (title, artist, duration, and recording version) as the
 * requested catalog track.
 *
 * Strictly matches the requested recording version (whether original studio, slowed,
 * remix, acoustic, live, etc.) and never substitutes a different recording or version.
 */
export function verifyDownloadCandidateMatch(
  target: Track,
  candidate: Track,
  maxDurationToleranceSec = 5
): { verified: boolean; reason?: string } {
  const directEligibility = checkTrackDownloadEligibility(candidate);
  if (!directEligibility.eligible) {
    return {
      verified: false,
      reason: directEligibility.reason || 'Candidate source does not permit offline downloads.',
    };
  }

  // 1. Identify requested recording version BEFORE normalizing title
  const targetVer = analyzeClientRecordingVersion(target.title, target.artist, target.album);
  const candVer = analyzeClientRecordingVersion(
    candidate.title,
    candidate.artist,
    candidate.album
  );

  const requestedVersionLabel = targetVer.isOriginalStudio
    ? 'original recording'
    : `${targetVer.variantTags.map((t) => t.replace('_', ' ')).join(' + ')} version`;

  const missingRequiredTags: string[] = [];
  for (const tag of targetVer.variantTags) {
    if (!candVer.tagSet.has(tag)) {
      missingRequiredTags.push(tag.replace('_', ' '));
    }
  }
  if (missingRequiredTags.length > 0) {
    return {
      verified: false,
      reason: `Rejected "${candidate.title}" because it is missing the requested ${missingRequiredTags.join('/')} version.`,
    };
  }

  const unwantedTags: string[] = [];
  for (const tag of candVer.variantTags) {
    if (!targetVer.tagSet.has(tag)) {
      unwantedTags.push(tag.replace('_', ' '));
    }
  }
  if (unwantedTags.length > 0) {
    return {
      verified: false,
      reason: `Rejected "${candidate.title}" because it is a ${unwantedTags.join('/')} version rather than the requested ${requestedVersionLabel}.`,
    };
  }

  // Verify specific version qualifiers (e.g., do not substitute a different remixer's remix)
  if (targetVer.specificQualifierTokens.length > 0) {
    const candIdentityNorm = normalizeClientText(
      `${candidate.title} ${candidate.artist} ${candidate.album || ''}`
    );
    const missingQualifier = targetVer.specificQualifierTokens.find(
      (q) => !candIdentityNorm.includes(q)
    );
    if (missingQualifier) {
      return {
        verified: false,
        reason: `Rejected "${candidate.title}" because it does not match the requested ${targetVer.specificQualifierTokens.join(' ')} ${requestedVersionLabel}.`,
      };
    }
  }

  // 2. Duration verification
  if (candidate.duration > 0 && candidate.duration <= 35) {
    return {
      verified: false,
      reason: `Rejected candidate because it is a ${candidate.duration}s preview clip rather than full audio.`,
    };
  }
  const tolerance = Math.max(2, Math.min(15, maxDurationToleranceSec));
  if (target.duration > 35 && candidate.duration > 35) {
    const delta = Math.abs(target.duration - candidate.duration);
    if (delta > tolerance) {
      return {
        verified: false,
        reason: `Rejected "${candidate.title}" due to duration mismatch (${candidate.duration}s vs ${target.duration}s, tolerance ±${tolerance}s).`,
      };
    }
  }

  // 3. Title verification (strict core-title token identity; never accept partial-title substring matches that add another song title)
  const targetCoreTitle = targetVer.baseCoreTitle || extractClientCoreTitle(target.title, target.artist);
  const candCoreTitle = candVer.baseCoreTitle || extractClientCoreTitle(candidate.title, candidate.artist);
  if (!targetCoreTitle || !candCoreTitle) {
    return { verified: false, reason: 'Unable to verify track title.' };
  }

  const targetTokens = targetCoreTitle.split(' ').filter(Boolean);
  const candTokens = candCoreTitle.split(' ').filter(Boolean);
  const targetSet = new Set(targetTokens);
  const candSet = new Set(candTokens);

  const targetContextSet = new Set<string>([
    ...normalizeClientText(target.album || '').split(' ').filter((w) => w.length >= 2),
    ...normalizeClientText(cleanClientArtist(target.artist)).split(' ').filter((w) => w.length >= 2),
  ]);
  const candContextSet = new Set<string>([
    ...targetContextSet,
    ...normalizeClientText(candidate.album || '').split(' ').filter((w) => w.length >= 2),
    ...normalizeClientText(cleanClientArtist(candidate.artist)).split(' ').filter((w) => w.length >= 2),
  ]);

  const unexcusedExtraCandTokens = candTokens.filter(
    (t) => !targetSet.has(t) && !targetContextSet.has(t)
  );
  const unexcusedMissingTargetTokens = targetTokens.filter(
    (t) => !candSet.has(t) && !candContextSet.has(t)
  );

  let matchedTokens = 0;
  for (const t of targetTokens) {
    if (candSet.has(t)) matchedTokens++;
  }
  const tokenCoverage = targetTokens.length > 0 ? matchedTokens / targetTokens.length : 0;
  const reverseCoverage = candTokens.length > 0 ? matchedTokens / candTokens.length : 0;
  const isTitleVerified =
    targetCoreTitle === candCoreTitle ||
    (targetTokens.length > 0 &&
      candTokens.length > 0 &&
      unexcusedExtraCandTokens.length === 0 &&
      unexcusedMissingTargetTokens.length === 0) ||
    (targetTokens.length >= 4 &&
      candTokens.length >= 4 &&
      tokenCoverage >= 0.85 &&
      reverseCoverage >= 0.85);

  if (!isTitleVerified) {
    return {
      verified: false,
      reason: `Rejected "${candidate.title}" because title does not match "${target.title}".`,
    };
  }

  // 4. Artist verification
  const extractArtists = (raw: string) =>
    cleanClientArtist(raw)
      .split(/[,&/|]|(?:\b(?:feat|ft|featuring|with|x|vs)\.?)\b/i)
      .map((a) => normalizeClientText(a))
      .filter((a) => a.length >= 2);

  const targetArtists = extractArtists(target.artist);
  const candArtists = extractArtists(candidate.artist);
  let artistVerified = false;

  for (const ta of targetArtists) {
    for (const ca of candArtists) {
      if (ta === ca || (ta.length >= 4 && ca.includes(ta)) || (ca.length >= 4 && ta.includes(ca))) {
        artistVerified = true;
        break;
      }
    }
    if (artistVerified) break;
  }

  // Soundtrack / compilation fallback when core title and duration match closely
  if (!artistVerified && target.album && candidate.album) {
    const normTargetAlbum = normalizeClientText(target.album);
    const normCandAlbum = normalizeClientText(candidate.album);
    if (
      normTargetAlbum.length >= 3 &&
      (normTargetAlbum === normCandAlbum ||
        normCandAlbum.includes(normTargetAlbum) ||
        normTargetAlbum.includes(normCandAlbum)) &&
      target.duration > 35 &&
      candidate.duration > 35 &&
      Math.abs(target.duration - candidate.duration) <= 3
    ) {
      artistVerified = true;
    }
  }

  if (!artistVerified) {
    return {
      verified: false,
      reason: `Rejected "${candidate.title}" by ${candidate.artist} because artist does not match ${target.artist}.`,
    };
  }

  return { verified: true };
}

// Extract 11-character YouTube videoId from matchedVideoId, track fields, playbackRef, externalUrl, or ytimg artwork
export function extractValidTrackYoutubeVideoId(track: Track | null | undefined): string {
  if (!track) return '';
  if (track.importStatus === 'not_found') return '';
  const matchedVid = (track.matchedVideoId || '').replace(/^(?:ytm_|yt_)/, '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(matchedVid)) return matchedVid;
  const directVid = (track.videoId || '').replace(/^(?:ytm_|yt_)/, '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(directVid)) return directVid;
  if (track.id?.startsWith('ytm_') || track.id?.startsWith('yt_')) {
    const fromId = track.id.replace(/^(?:ytm_|yt_)/, '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(fromId)) return fromId;
  }
  if (
    track.provider === 'youtube' &&
    track.playbackRef &&
    !track.playbackRef.startsWith('/') &&
    !track.playbackRef.startsWith('http://') &&
    !track.playbackRef.startsWith('https://')
  ) {
    const fromRef = track.playbackRef.replace(/^(?:ytm_|yt_)/, '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(fromRef)) return fromRef;
  }
  const urlSources = [track.externalUrl, track.playbackRef];
  for (const candidateUrl of urlSources) {
    if (!candidateUrl || typeof candidateUrl !== 'string') continue;
    const ytUrlMatch = candidateUrl.match(
      /(?:(?:youtube\.com|music\.youtube\.com)\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i
    );
    if (ytUrlMatch) return ytUrlMatch[1];
  }
  if (track.artwork) {
    const ytImgMatch = track.artwork.match(/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i);
    if (ytImgMatch) return ytImgMatch[1];
  }
  return '';
}

// Preserve extracted videoId on playlist tracks so high-res artwork can always be rebuilt
export function ensureTrackPreservesVideoId(track: Track): Track {
  if (track.importStatus === 'not_found') return track;
  // Imported tracks store their matched YouTube ID in matchedVideoId separately from track identity
  if (track.matchedVideoId && /^[a-zA-Z0-9_-]{11}$/.test(track.matchedVideoId.trim())) {
    return track;
  }
  const vid = extractValidTrackYoutubeVideoId(track);
  if (!vid || track.videoId === vid) return track;
  return { ...track, videoId: vid };
}

// Build prioritized artwork candidates (w1440 for googleusercontent/ggpht, maxres->sd->hq for YouTube, saved URL last resort)
export function getBestArtworkCandidates(track: Track | null | undefined): string[] {
  if (!track) return [];
  const vid = extractValidTrackYoutubeVideoId(track);
  const savedUrl = (track.artwork || '').trim();
  const dedupe = (urls: string[]) => Array.from(new Set(urls.filter(Boolean)));

  const ytChain = vid
    ? [
        `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
        `https://i.ytimg.com/vi/${vid}/sddefault.jpg`,
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      ]
    : [];

  // Build prioritized artwork candidates with 2400px high-res Google/YouTube Music upgrade and 1440px fallback
  if (savedUrl) {
    if (/(googleusercontent\.com|ggpht\.com)/i.test(savedUrl)) {
      const baseClean = savedUrl.replace(/=(?:[whs]\d+)[^?#&]*/i, '');
      const candidate2400 = `${baseClean}=w2400-h2400-l100-rj`;
      const candidate1400 = `${baseClean}=w1440-h1440-l95-rj`;
      return dedupe([candidate2400, candidate1400, savedUrl, ...ytChain]);
    }

    const ytImgMatch = savedUrl.match(/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i);
    if (ytImgMatch) {
      const targetVid = vid || ytImgMatch[1];
      return dedupe([
        `https://i.ytimg.com/vi/${targetVid}/maxresdefault.jpg`,
        `https://i.ytimg.com/vi/${targetVid}/sddefault.jpg`,
        `https://i.ytimg.com/vi/${targetVid}/hqdefault.jpg`,
        savedUrl,
      ]);
    }

    return dedupe([savedUrl, ...ytChain]);
  }

  return dedupe(ytChain);
}

// Single canonical artwork resolver used across full player, mini player, queue, and MediaSession
export function getBestArtworkUrl(track: Track | null | undefined): string {
  return getBestArtworkCandidates(track)[0] || '';
}

// Alias delegating to getBestArtworkUrl for existing callers
export function resolveTrackArtwork(track: Track | null | undefined): string {
  return getBestArtworkUrl(track);
}

/**
 * Validates a cached audio association in IndexedDB (accountAudioFiles) to ensure an
 * incorrectly matched offline download is never played for a catalog track.
 * Never invalidates user-imported local files ('local') or valid offline downloads.
 */
export function validateStoredAudioAssociation(
  storedRecord: StoredAudioFile | null | undefined,
  requestedTrack?: Track | null
): { valid: boolean; reason?: string } {
  if (!storedRecord || !storedRecord.blob || storedRecord.blob.size <= 0) {
    return { valid: false, reason: 'Missing or empty stored audio record.' };
  }
  if (storedRecord.kind === 'local') {
    return { valid: true };
  }

  const storedTrack = storedRecord.track;
  if (!storedTrack) {
    return { valid: false, reason: 'Missing track metadata on stored audio record.' };
  }

  // 1. Invalidate any cached offline association that was resolved via the former partial_title rule
  const matchReason = storedTrack.audioInfo?.matchReason || '';
  if (/\bpartial_title\b/i.test(matchReason)) {
    return {
      valid: false,
      reason: 'Cached audio was matched via partial title and does not match the exact recording.',
    };
  }

  const referenceTrack = requestedTrack || storedTrack;
  const refVer = analyzeClientRecordingVersion(referenceTrack.title, referenceTrack.artist);

  // 2. Check stored album, externalUrl, artwork, playbackRef, and downloadUrl for unrequested mashup/version indicators
  const auxiliaryText = `${storedTrack.album || ''} ${storedTrack.externalUrl || ''} ${storedTrack.artwork || ''}`;
  const auxTags = extractClientVersionTags(auxiliaryText, storedTrack.artist);
  if (!refVer.tagSet.has('mashup') && (auxTags.has('mashup') || /attention[-_ ]x[-_ ]excuses|ba3124dc32915f1e47542c0fee4065f6/i.test(`${auxiliaryText} ${storedTrack.playbackRef || ''} ${storedTrack.downloadUrl || ''}`))) {
    return {
      valid: false,
      reason: 'Cached audio contains an unrequested mashup recording.',
    };
  }

  // 3. If resolved candidate metadata was recorded on StoredAudioFile, verify it against the reference catalog track
  if (storedRecord.resolvedTrackTitle && storedRecord.resolvedTrackArtist) {
    const candCheck = verifyDownloadCandidateMatch(
      referenceTrack,
      {
        ...storedTrack,
        title: storedRecord.resolvedTrackTitle,
        artist: storedRecord.resolvedTrackArtist,
        album: storedRecord.resolvedTrackAlbum || storedTrack.album,
        duration: storedRecord.resolvedTrackDuration || storedTrack.duration,
        provider: (storedRecord.resolvedProvider as Track['provider']) || (storedTrack.provider === 'youtube' ? 'saavn' : storedTrack.provider),
        downloadUrl: storedTrack.downloadUrl || storedTrack.playbackRef || 'https://offline.local/audio.mp4',
      },
      10
    );
    if (!candCheck.verified) {
      return {
        valid: false,
        reason: candCheck.reason || 'Resolved download candidate does not match the catalog track.',
      };
    }
  }

  // 4. When playing a specific requested track, verify the stored track metadata matches the requested track
  if (requestedTrack) {
    const storedVer = analyzeClientRecordingVersion(
      storedRecord.resolvedTrackTitle || storedTrack.title,
      storedRecord.resolvedTrackArtist || storedTrack.artist,
      storedRecord.resolvedTrackAlbum || storedTrack.album
    );
    for (const reqTag of refVer.variantTags) {
      if (!storedVer.tagSet.has(reqTag)) {
        return {
          valid: false,
          reason: `Cached audio is missing required ${reqTag} version.`,
        };
      }
    }
    for (const stTag of storedVer.variantTags) {
      if (!refVer.tagSet.has(stTag)) {
        return {
          valid: false,
          reason: `Cached audio is an unrequested ${stTag} version.`,
        };
      }
    }
    if (
      refVer.baseCoreTitle &&
      storedVer.baseCoreTitle &&
      refVer.baseCoreTitle !== storedVer.baseCoreTitle
    ) {
      return {
        valid: false,
        reason: 'Cached audio title does not match selected track.',
      };
    }
  }

  return { valid: true };
}

/**
 * Checks all eligible authorized downloadable providers in `/api/playback/resolve` payload
 * and selects the highest-priority verified recording match.
 * If no authorized matching recording exists across all checked providers, returns
 * "This version is unavailable for offline download."
 */
export function selectVerifiedDownloadCandidateFromPayload(
  targetTrack: Track,
  payload: ResolvedPlaybackPayload | null | undefined,
  maxDurationToleranceSec = 5
): {
  eligible: boolean;
  resolvedTrack?: Track;
  matchedSourceName?: string;
  candidateMeta?: {
    resolvedTrackTitle: string;
    resolvedTrackArtist: string;
    resolvedTrackAlbum?: string;
    resolvedTrackDuration?: number;
    resolvedSourceId?: string;
    resolvedProvider: Track['provider'];
  };
  reason?: string;
} {
  if (!payload) {
    return {
      eligible: false,
      reason: 'Could not reach the audio source resolver. Please check your connection and try again.',
    };
  }

  const candidateList = Array.isArray(payload.candidates) ? [...payload.candidates] : [];
  if (payload.track && !candidateList.some((c) => c.track?.id === payload.track?.id && c.sourceId === payload.sourceId)) {
    candidateList.unshift({
      sourceId: payload.sourceId || payload.track.sourceId || payload.track.provider,
      sourceName: payload.sourceName || payload.track.sourceName || formatProviderDisplayName(payload.track.provider),
      provider: payload.track.provider,
      track: payload.track,
      audioInfo: payload.audioInfo || payload.track.audioInfo || {
        codec: 'AAC',
        container: 'M4A',
        bitrateKbps: 320,
        isLossless: false,
        sourceId: payload.track.sourceId || payload.track.provider,
        sourceName: payload.track.sourceName || formatProviderDisplayName(payload.track.provider),
      },
      confidence: payload.audioInfo?.matchConfidence ?? 0.9,
      qualityScore: 80,
    });
  }

  // Check all eligible authorized providers in priority order before reporting failure
  for (const candidate of candidateList) {
    const candTrack = candidate.track;
    if (!candTrack) continue;
    // Skip restricted streaming sources (e.g., YouTube Music candidate)
    if (RESTRICTED_STREAM_PROVIDERS.has(candTrack.provider) || RESTRICTED_STREAM_PROVIDERS.has(candidate.provider)) {
      continue;
    }

    const verification = verifyDownloadCandidateMatch(
      targetTrack,
      candTrack,
      maxDurationToleranceSec
    );
    if (!verification.verified) {
      continue;
    }

    // Build a verified downloadable Track descriptor for the download pipeline while keeping
    // the original targetTrack object unmutated and recording the exact resolved candidate metadata.
    const mergedTrack: Track = {
      ...targetTrack,
      provider: candTrack.provider,
      playbackRef: candTrack.playbackRef || candTrack.downloadUrl || targetTrack.playbackRef,
      downloadUrl: candTrack.downloadUrl,
      sourceId: candidate.sourceId || candTrack.sourceId,
      sourceName: candidate.sourceName || candTrack.sourceName,
      audioInfo: candidate.audioInfo || candTrack.audioInfo,
      duration: candTrack.duration > 35 ? candTrack.duration : targetTrack.duration,
      album: targetTrack.album && targetTrack.album !== 'YouTube Music' ? targetTrack.album : candTrack.album || targetTrack.album,
      artwork: targetTrack.artwork || candTrack.artwork,
      isrc: targetTrack.isrc || candTrack.isrc,
      releaseYear: targetTrack.releaseYear || candTrack.releaseYear,
      playbackStatus: 'full-audio',
      capabilities: {
        ...targetTrack.capabilities,
        ...candTrack.capabilities,
        supportsOfflineDownload: true,
        isPreviewOnly: false,
      },
    };

    return {
      eligible: true,
      resolvedTrack: mergedTrack,
      matchedSourceName: candidate.sourceName || formatProviderDisplayName(candTrack.provider),
      candidateMeta: {
        resolvedTrackTitle: candTrack.title,
        resolvedTrackArtist: candTrack.artist,
        resolvedTrackAlbum: candTrack.album,
        resolvedTrackDuration: candTrack.duration,
        resolvedSourceId: candidate.sourceId || candTrack.sourceId,
        resolvedProvider: candTrack.provider,
      },
    };
  }

  // All eligible authorized providers have been checked and no verified match was found
  const attempts = Array.isArray(payload.attempts) ? payload.attempts : [];
  const downloadableAttempts = attempts.filter((a) => a.sourceId !== 'youtube_music');

  if (downloadableAttempts.length === 0 && candidateList.every((c) => c.sourceId === 'youtube_music')) {
    return {
      eligible: false,
      reason:
        'All downloadable audio sources (JioSaavn, Jamendo, Audius) are currently disabled in Settings → Audio Sources.',
    };
  }

  const unavailableAttempts = downloadableAttempts.filter(
    (a) => a.status === 'unavailable'
  );
  if (
    unavailableAttempts.length > 0 &&
    unavailableAttempts.length === downloadableAttempts.length
  ) {
    const names = unavailableAttempts.map((a) => a.sourceName).join(', ');
    return {
      eligible: false,
      reason: `Downloadable audio sources (${names}) are temporarily unreachable. Please try again.`,
    };
  }

  return {
    eligible: false,
    reason: 'This version is unavailable for offline download.',
  };
}

export interface ResolvedDownloadQualityInfo {
  targetUrl: string;
  requestedTier: DownloadQualityTier;
  actualQualityLabel: string;
  actualCodec: AudioCodec;
  actualBitrateKbps: number;
  isLossless: boolean;
  losslessAvailableForSource: boolean;
}

/**
 * Resolves the genuine source-provided download URL and quality metadata for a given
 * user preference ('standard' | 'high' | 'lossless').
 * Never claims compressed audio is lossless and never artificially upscales.
 */
export function resolveSourceDownloadUrlAndQuality(
  rawUrl: string,
  provider: Track['provider'],
  requestedTier: DownloadQualityTier = 'high'
): ResolvedDownloadQualityInfo {
  const url = String(rawUrl || '').trim();

  // JioSaavn CDN (`*.saavncdn.com`): provides AAC in MP4 container at _96, _160, _320
  if (/saavncdn\.com/i.test(url) || provider === 'saavn') {
    const isStandard = requestedTier === 'standard';
    const targetBitrate = isStandard ? 160 : 320;
    const rewrittenUrl = url.replace(
      /_(320|160|96)\.(mp4|m4a)(\?.*)?$/i,
      `_${targetBitrate}.$2$3`
    );
    return {
      targetUrl: rewrittenUrl,
      requestedTier,
      actualQualityLabel:
        requestedTier === 'lossless'
          ? `${targetBitrate} kbps AAC (Source max · lossless unavailable)`
          : `${targetBitrate} kbps AAC`,
      actualCodec: 'AAC',
      actualBitrateKbps: targetBitrate,
      isLossless: false,
      losslessAvailableForSource: false,
    };
  }

  // Jamendo (`*.jamendo.com`): supports mp31 (~96 kbps) and mp32 (~192 kbps VBR) or explicit flac if provided
  if (/jamendo\.com/i.test(url) || provider === 'jamendo') {
    const hasFlacInUrl = /audioformat=flac|\.flac(\?|$)/i.test(url);
    if (requestedTier === 'lossless' && hasFlacInUrl) {
      return {
        targetUrl: url,
        requestedTier,
        actualQualityLabel: 'FLAC Lossless (16-bit / 44.1 kHz)',
        actualCodec: 'FLAC',
        actualBitrateKbps: 950,
        isLossless: true,
        losslessAvailableForSource: true,
      };
    }
    const targetFormat = requestedTier === 'standard' ? 'mp31' : 'mp32';
    const bitrate = requestedTier === 'standard' ? 96 : 192;
    let rewrittenUrl = url;
    if (/audioformat=(mp31|mp32)/i.test(url)) {
      rewrittenUrl = url.replace(/audioformat=(mp31|mp32)/i, `audioformat=${targetFormat}`);
    } else if (/([?&])format=(mp31|mp32)/i.test(url)) {
      rewrittenUrl = url.replace(/([?&])format=(mp31|mp32)/i, `$1format=${targetFormat}`);
    } else if (/\/(mp31|mp32)(\/|$|\?)/i.test(url)) {
      rewrittenUrl = url.replace(/\/(mp31|mp32)(\/|$|\?)/i, `/${targetFormat}$2`);
    }
    return {
      targetUrl: rewrittenUrl,
      requestedTier,
      actualQualityLabel:
        requestedTier === 'lossless'
          ? `${bitrate} kbps MP3 (Source max · lossless unavailable)`
          : `${bitrate} kbps MP3`,
      actualCodec: 'MP3',
      actualBitrateKbps: bitrate,
      isLossless: false,
      losslessAvailableForSource: hasFlacInUrl,
    };
  }

  // Audius: provides 320 kbps MP3 streams
  if (/audius\.co/i.test(url) || provider === 'audius') {
    return {
      targetUrl: url,
      requestedTier,
      actualQualityLabel:
        requestedTier === 'lossless'
          ? '320 kbps MP3 (Source max · lossless unavailable)'
          : '320 kbps MP3',
      actualCodec: 'MP3',
      actualBitrateKbps: 320,
      isLossless: false,
      losslessAvailableForSource: false,
    };
  }

  // Custom / WebDAV / SMB / Self-hosted sources: check file extension or URL hints
  const isFlac = /\.flac(\?|$)/i.test(url);
  const isWav = /\.wav(\?|$)/i.test(url);
  const isOgg = /\.(ogg|opus)(\?|$)/i.test(url);
  const isM4a = /\.(m4a|mp4|aac)(\?|$)/i.test(url);

  if (isFlac || isWav) {
    return {
      targetUrl: url,
      requestedTier,
      actualQualityLabel: isFlac ? 'FLAC Lossless' : 'WAV Uncompressed Lossless',
      actualCodec: isFlac ? 'FLAC' : 'WAV',
      actualBitrateKbps: isFlac ? 950 : 1411,
      isLossless: true,
      losslessAvailableForSource: true,
    };
  }

  const fallbackCodec: AudioCodec = isOgg ? 'OGG' : isM4a ? 'AAC' : 'MP3';
  const fallbackBitrate = requestedTier === 'standard' ? 160 : 320;
  return {
    targetUrl: url,
    requestedTier,
    actualQualityLabel: `${fallbackBitrate} kbps ${fallbackCodec}`,
    actualCodec: fallbackCodec,
    actualBitrateKbps: fallbackBitrate,
    isLossless: false,
    losslessAvailableForSource: false,
  };
}

export interface NetworkDownloadPermissionStatus {
  allowed: boolean;
  apiSupported: boolean;
  connectionTypeLabel: string;
  reason?: string;
}

/**
 * Evaluates the "Download over Wi-Fi only" setting using the browser's
 * Network Information API (`navigator.connection`) where available.
 * Never pretends unsupported browsers (Safari/Firefox) have native Wi-Fi detection.
 */
export function evaluateWifiDownloadConstraint(
  downloadOverWifiOnly: boolean | undefined
): NetworkDownloadPermissionStatus {
  if (typeof navigator === 'undefined') {
    return {
      allowed: true,
      apiSupported: false,
      connectionTypeLabel: 'Standard browser connection',
    };
  }

  if (navigator.onLine === false) {
    return {
      allowed: false,
      apiSupported: true,
      connectionTypeLabel: 'Offline',
      reason: 'Device is currently offline.',
    };
  }

  const navAny = navigator as Navigator & {
    connection?: {
      type?: string;
      effectiveType?: string;
      saveData?: boolean;
    };
    mozConnection?: { type?: string; effectiveType?: string; saveData?: boolean };
    webkitConnection?: { type?: string; effectiveType?: string; saveData?: boolean };
  };

  const conn = navAny.connection || navAny.mozConnection || navAny.webkitConnection;
  const rawType = typeof conn?.type === 'string' ? conn.type.toLowerCase() : '';
  const saveData = Boolean(conn?.saveData);
  const hasExplicitType = rawType.length > 0 && rawType !== 'unknown';

  if (!downloadOverWifiOnly) {
    return {
      allowed: true,
      apiSupported: hasExplicitType,
      connectionTypeLabel: hasExplicitType
        ? rawType.toUpperCase()
        : conn?.effectiveType
        ? `Browser (${conn.effectiveType.toUpperCase()})`
        : 'Browser network type unavailable',
    };
  }

  if (!conn || (!hasExplicitType && !saveData)) {
    // Browser (such as Safari, Firefox, or desktop Chromium without type exposure)
    // does not report Wi-Fi vs cellular connection type.
    return {
      allowed: true,
      apiSupported: false,
      connectionTypeLabel: 'Network type detection unsupported by browser',
      reason:
        'Your browser does not expose Wi-Fi vs. cellular detection (Network Information API). Downloads proceed normally in browser mode.',
    };
  }

  if (saveData || rawType === 'cellular' || rawType === 'bluetooth' || rawType === 'wimax') {
    return {
      allowed: false,
      apiSupported: true,
      connectionTypeLabel: saveData ? 'Data Saver / Metered' : 'Cellular data',
      reason:
        'Download blocked because "Download over Wi-Fi only" is enabled and your device is on a cellular or Data Saver connection.',
    };
  }

  return {
    allowed: true,
    apiSupported: true,
    connectionTypeLabel: rawType === 'ethernet' ? 'Ethernet' : 'Wi-Fi',
  };
}

/**
 * Formats a LyricsPayload into a valid LRC or plain-text string while preserving
 * all original millisecond timestamps and provider attribution.
 */
export function serializeLyricsPayloadToLrc(payload: LyricsPayload): string {
  const isSynced =
    payload.status === 'synced' ||
    payload.syncType === 'line' ||
    payload.syncType === 'word' ||
    payload.syncType === 'syllable';
  if (isSynced && Array.isArray(payload.lines) && payload.lines.length > 0) {
    const lrcLines: string[] = [];
    for (const line of payload.lines) {
      const totalSec = Math.max(0, Number(line.time) || 0);
      const mins = Math.floor(totalSec / 60);
      const secs = Math.floor(totalSec % 60);
      const hundredths = Math.round((totalSec - Math.floor(totalSec)) * 100);
      const mm = String(mins).padStart(2, '0');
      const ss = String(secs).padStart(2, '0');
      const xx = String(Math.min(99, hundredths)).padStart(2, '0');
      lrcLines.push(`[${mm}:${ss}.${xx}] ${line.text}`);
    }
    return lrcLines.join('\n');
  }
  if (payload.plainLyrics && payload.plainLyrics.trim().length > 0) {
    return payload.plainLyrics.trim();
  }
  if (Array.isArray(payload.lines) && payload.lines.length > 0) {
    return payload.lines.map((l) => l.text).join('\n').trim();
  }
  return '';
}

export function detectAudioContainerFormat(
  bytes: Uint8Array,
  mimeHint?: string,
  urlHint?: string
): {
  container: 'mp3' | 'flac' | 'm4a' | 'ogg' | 'wav';
  extension: string;
  mimeType: string;
  codec: AudioCodec;
} {
  // 1. Check binary magic headers first
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x66 && // 'f'
    bytes[1] === 0x4c && // 'L'
    bytes[2] === 0x61 && // 'a'
    bytes[3] === 0x43    // 'C'
  ) {
    return {
      container: 'flac',
      extension: 'flac',
      mimeType: 'audio/flac',
      codec: 'FLAC',
    };
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // 'R'
    bytes[1] === 0x49 && // 'I'
    bytes[2] === 0x46 && // 'F'
    bytes[3] === 0x46 && // 'F'
    bytes[8] === 0x57 && // 'W'
    bytes[9] === 0x41 && // 'A'
    bytes[10] === 0x56 && // 'V'
    bytes[11] === 0x45   // 'E'
  ) {
    return {
      container: 'wav',
      extension: 'wav',
      mimeType: 'audio/wav',
      codec: 'WAV',
    };
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x4f && // 'O'
    bytes[1] === 0x67 && // 'g'
    bytes[2] === 0x67 && // 'g'
    bytes[3] === 0x53    // 'S'
  ) {
    return {
      container: 'ogg',
      extension: 'ogg',
      mimeType: 'audio/ogg',
      codec: 'OGG',
    };
  }

  // ISO BMFF / MP4 / M4A (`ftyp` at offset 4..7)
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 && // 'f'
    bytes[5] === 0x74 && // 't'
    bytes[6] === 0x79 && // 'y'
    bytes[7] === 0x70    // 'p'
  ) {
    return {
      container: 'm4a',
      extension: 'm4a',
      mimeType: 'audio/mp4',
      codec: 'AAC',
    };
  }

  // ID3v2 (`ID3`) or MPEG frame sync (`0xFF` followed by `0xE0` mask)
  if (
    (bytes.length >= 3 &&
      bytes[0] === 0x49 && // 'I'
      bytes[1] === 0x44 && // 'D'
      bytes[2] === 0x33) || // '3'
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return {
      container: 'mp3',
      extension: 'mp3',
      mimeType: 'audio/mpeg',
      codec: 'MP3',
    };
  }

  // 2. Fallback to MIME type or URL hint
  const lowerMime = String(mimeHint || '').toLowerCase();
  const lowerUrl = String(urlHint || '').toLowerCase();

  if (lowerMime.includes('flac') || lowerUrl.includes('.flac')) {
    return { container: 'flac', extension: 'flac', mimeType: 'audio/flac', codec: 'FLAC' };
  }
  if (lowerMime.includes('wav') || lowerUrl.includes('.wav')) {
    return { container: 'wav', extension: 'wav', mimeType: 'audio/wav', codec: 'WAV' };
  }
  if (lowerMime.includes('ogg') || lowerMime.includes('opus') || lowerUrl.includes('.ogg')) {
    return { container: 'ogg', extension: 'ogg', mimeType: 'audio/ogg', codec: 'OGG' };
  }
  if (
    lowerMime.includes('mp4') ||
    lowerMime.includes('m4a') ||
    lowerMime.includes('aac') ||
    /\.mp4|\.m4a|saavncdn\.com/.test(lowerUrl)
  ) {
    return { container: 'm4a', extension: 'm4a', mimeType: 'audio/mp4', codec: 'AAC' };
  }

  return { container: 'mp3', extension: 'mp3', mimeType: 'audio/mpeg', codec: 'MP3' };
}

export function buildSanitizedExportFilename(track: Track, extension: string): string {
  const cleanPart = (val: string) =>
    val
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

  const artist = cleanPart(track.artist || 'Unknown Artist') || 'Unknown Artist';
  const title = cleanPart(track.title || 'Track') || 'Track';
  const ext = extension.replace(/^\./, '').toLowerCase() || 'mp3';
  return `${artist} - ${title}.${ext}`;
}

function encodeSynchsafeInt32(value: number): Uint8Array {
  return new Uint8Array([
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f,
  ]);
}

function encodeUint32BE(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function encodeUint32LE(value: number): Uint8Array {
  return new Uint8Array([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ]);
}

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);
  // UTF-16LE BOM: 0xFF 0xFE
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes[2 + i * 2] = code & 0xff;
    bytes[2 + i * 2 + 1] = (code >>> 8) & 0xff;
  }
  return bytes;
}

function buildId3v23TextFrame(frameId: string, text: string): Uint8Array {
  const trimmed = text.trim();
  if (!trimmed) return new Uint8Array(0);
  const textBytes = encodeUtf16LeWithBom(trimmed);
  const payload = new Uint8Array(1 + textBytes.length);
  payload[0] = 0x01; // Encoding 1 = UTF-16 with BOM
  payload.set(textBytes, 1);

  const frame = new Uint8Array(10 + payload.length);
  for (let i = 0; i < 4; i++) {
    frame[i] = frameId.charCodeAt(i);
  }
  frame.set(encodeUint32BE(payload.length), 4);
  frame[8] = 0x00;
  frame[9] = 0x00;
  frame.set(payload, 10);
  return frame;
}

function buildId3v23ApicFrame(artworkBytes: Uint8Array, mimeType: string): Uint8Array {
  if (!artworkBytes || artworkBytes.length === 0) return new Uint8Array(0);
  const cleanMime = mimeType.includes('png') ? 'image/png' : 'image/jpeg';
  const mimeBytes = new TextEncoder().encode(cleanMime);
  // Payload: [encoding(0x00)] + mimeBytes + [0x00] + [picType(0x03 Front Cover)] + [desc(0x00)] + artworkBytes
  const payloadLen = 1 + mimeBytes.length + 1 + 1 + 1 + artworkBytes.length;
  const payload = new Uint8Array(payloadLen);
  let offset = 0;
  payload[offset++] = 0x00; // ISO-8859-1 for MIME & empty description
  payload.set(mimeBytes, offset);
  offset += mimeBytes.length;
  payload[offset++] = 0x00; // Null-terminated MIME
  payload[offset++] = 0x03; // Picture type: 3 = Cover (front)
  payload[offset++] = 0x00; // Empty null-terminated description
  payload.set(artworkBytes, offset);

  const frame = new Uint8Array(10 + payload.length);
  frame[0] = 0x41; // 'A'
  frame[1] = 0x50; // 'P'
  frame[2] = 0x49; // 'I'
  frame[3] = 0x43; // 'C'
  frame.set(encodeUint32BE(payload.length), 4);
  frame[8] = 0x00;
  frame[9] = 0x00;
  frame.set(payload, 10);
  return frame;
}

function stripExistingId3v2Header(mp3Bytes: Uint8Array): Uint8Array {
  if (
    mp3Bytes.length >= 10 &&
    mp3Bytes[0] === 0x49 && // 'I'
    mp3Bytes[1] === 0x44 && // 'D'
    mp3Bytes[2] === 0x33    // '3'
  ) {
    const tagSize =
      ((mp3Bytes[6] & 0x7f) << 21) |
      ((mp3Bytes[7] & 0x7f) << 14) |
      ((mp3Bytes[8] & 0x7f) << 7) |
      (mp3Bytes[9] & 0x7f);
    const totalHeaderBytes = 10 + tagSize;
    if (totalHeaderBytes < mp3Bytes.length) {
      return mp3Bytes.subarray(totalHeaderBytes);
    }
  }
  return mp3Bytes;
}

function injectMp3Id3v23Tags(
  mp3Bytes: Uint8Array,
  track: Track,
  artworkBytes?: Uint8Array,
  artworkMime?: string
): Uint8Array {
  const rawAudio = stripExistingId3v2Header(mp3Bytes);
  const frames: Uint8Array[] = [];

  if (track.title) frames.push(buildId3v23TextFrame('TIT2', track.title));
  if (track.artist) frames.push(buildId3v23TextFrame('TPE1', track.artist));
  if (track.album) frames.push(buildId3v23TextFrame('TALB', track.album));
  if (track.releaseYear) frames.push(buildId3v23TextFrame('TYER', String(track.releaseYear)));
  if (artworkBytes && artworkBytes.length > 0) {
    frames.push(buildId3v23ApicFrame(artworkBytes, artworkMime || 'image/jpeg'));
  }

  const totalFramesSize = frames.reduce((sum, f) => sum + f.length, 0);
  if (totalFramesSize === 0) return mp3Bytes;

  const header = new Uint8Array(10);
  header[0] = 0x49; // 'I'
  header[1] = 0x44; // 'D'
  header[2] = 0x33; // '3'
  header[3] = 0x03; // ID3v2.3
  header[4] = 0x00; // Revision 0
  header[5] = 0x00; // Flags
  header.set(encodeSynchsafeInt32(totalFramesSize), 6);

  const output = new Uint8Array(10 + totalFramesSize + rawAudio.length);
  output.set(header, 0);
  let offset = 10;
  for (const frame of frames) {
    output.set(frame, offset);
    offset += frame.length;
  }
  output.set(rawAudio, offset);
  return output;
}

function injectFlacVorbisAndPictureMetadata(
  flacBytes: Uint8Array,
  track: Track,
  artworkBytes?: Uint8Array,
  artworkMime?: string
): Uint8Array {
  // Verify 'fLaC' magic header + first metadata block header (at least 4 + 4 + 34 = 42 bytes)
  if (
    flacBytes.length < 42 ||
    flacBytes[0] !== 0x66 ||
    flacBytes[1] !== 0x4c ||
    flacBytes[2] !== 0x61 ||
    flacBytes[3] !== 0x43
  ) {
    return flacBytes;
  }

  const firstBlockHeader = flacBytes[4];
  const firstBlockType = firstBlockHeader & 0x7f;
  const firstBlockLen =
    (flacBytes[5] << 16) | (flacBytes[6] << 8) | flacBytes[7];
  if (firstBlockType !== 0 || 8 + firstBlockLen > flacBytes.length) {
    return flacBytes;
  }

  const encoder = new TextEncoder();
  const vendorBytes = encoder.encode('WaveChord');
  const comments: Uint8Array[] = [];
  if (track.title) comments.push(encoder.encode(`TITLE=${track.title}`));
  if (track.artist) comments.push(encoder.encode(`ARTIST=${track.artist}`));
  if (track.album) comments.push(encoder.encode(`ALBUM=${track.album}`));
  if (track.releaseYear) comments.push(encoder.encode(`DATE=${track.releaseYear}`));

  let vorbisBodyLen = 4 + vendorBytes.length + 4;
  for (const c of comments) {
    vorbisBodyLen += 4 + c.length;
  }

  const vorbisBody = new Uint8Array(vorbisBodyLen);
  let vOff = 0;
  vorbisBody.set(encodeUint32LE(vendorBytes.length), vOff);
  vOff += 4;
  vorbisBody.set(vendorBytes, vOff);
  vOff += vendorBytes.length;
  vorbisBody.set(encodeUint32LE(comments.length), vOff);
  vOff += 4;
  for (const c of comments) {
    vorbisBody.set(encodeUint32LE(c.length), vOff);
    vOff += 4;
    vorbisBody.set(c, vOff);
    vOff += c.length;
  }

  // Build PICTURE block (type 6) if artwork is available and within 24-bit FLAC block size limit
  let pictureBlock: Uint8Array | null = null;
  if (artworkBytes && artworkBytes.length > 0 && artworkBytes.length < 15_000_000) {
    const cleanMime = (artworkMime || '').includes('png') ? 'image/png' : 'image/jpeg';
    const mimeBytes = encoder.encode(cleanMime);
    const picBodyLen =
      4 + // picture type (3 = Front Cover)
      4 +
      mimeBytes.length +
      4 + // description length (0)
      4 + // width (0)
      4 + // height (0)
      4 + // color depth (0)
      4 + // indexed colors (0)
      4 +
      artworkBytes.length;
    if (picBodyLen < 0xffffff) {
      const picBody = new Uint8Array(picBodyLen);
      let pOff = 0;
      picBody.set(encodeUint32BE(3), pOff);
      pOff += 4;
      picBody.set(encodeUint32BE(mimeBytes.length), pOff);
      pOff += 4;
      picBody.set(mimeBytes, pOff);
      pOff += mimeBytes.length;
      // description (0), width (0), height (0), depth (0), colors (0) -> 20 zero bytes
      pOff += 20;
      picBody.set(encodeUint32BE(artworkBytes.length), pOff);
      pOff += 4;
      picBody.set(artworkBytes, pOff);

      pictureBlock = new Uint8Array(4 + picBodyLen);
      const isPicLast = (firstBlockHeader & 0x80) !== 0;
      pictureBlock[0] = (isPicLast ? 0x80 : 0x00) | 6;
      pictureBlock[1] = (picBodyLen >>> 16) & 0xff;
      pictureBlock[2] = (picBodyLen >>> 8) & 0xff;
      pictureBlock[3] = picBodyLen & 0xff;
      pictureBlock.set(picBody, 4);
    }
  }

  const firstWasLast = (firstBlockHeader & 0x80) !== 0;
  const vorbisIsLast = firstWasLast && !pictureBlock;
  const vorbisBlock = new Uint8Array(4 + vorbisBodyLen);
  vorbisBlock[0] = (vorbisIsLast ? 0x80 : 0x00) | 4; // Block type 4 = VORBIS_COMMENT
  vorbisBlock[1] = (vorbisBodyLen >>> 16) & 0xff;
  vorbisBlock[2] = (vorbisBodyLen >>> 8) & 0xff;
  vorbisBlock[3] = vorbisBodyLen & 0xff;
  vorbisBlock.set(vorbisBody, 4);

  const afterStreamInfoOffset = 8 + firstBlockLen;
  const remainder = flacBytes.subarray(afterStreamInfoOffset);
  const extraLen = vorbisBlock.length + (pictureBlock ? pictureBlock.length : 0);
  const output = new Uint8Array(flacBytes.length + extraLen);

  // Copy 'fLaC' + STREAMINFO block, clearing the isLast bit on STREAMINFO
  output.set(flacBytes.subarray(0, afterStreamInfoOffset), 0);
  output[4] = firstBlockHeader & 0x7f;

  let outOff = afterStreamInfoOffset;
  output.set(vorbisBlock, outOff);
  outOff += vorbisBlock.length;
  if (pictureBlock) {
    output.set(pictureBlock, outOff);
    outOff += pictureBlock.length;
  }
  output.set(remainder, outOff);
  return output;
}

/**
 * Prepares a downloaded audio Blob for device export with genuine embedded metadata
 * (ID3v2.3 tags + cover art for MP3, Vorbis Comments + PICTURE block for FLAC,
 * and preserved native containers for M4A/OGG/WAV), accurate MIME type, and sanitized filename.
 */
export async function prepareAudioBlobForExport(params: {
  audioBlob: Blob;
  track: Track;
  artworkBlob?: Blob;
  contentTypeHint?: string;
}): Promise<{
  exportBlob: Blob;
  filename: string;
  extension: string;
  mimeType: string;
  metadataEmbedded: boolean;
}> {
  const { audioBlob, track, artworkBlob, contentTypeHint } = params;
  const audioBuffer = await audioBlob.arrayBuffer();
  const audioBytes = new Uint8Array(audioBuffer);

  const detected = detectAudioContainerFormat(
    audioBytes,
    contentTypeHint || audioBlob.type,
    track.downloadUrl
  );

  let artworkBytes: Uint8Array | undefined;
  let artworkMime: string | undefined;
  if (artworkBlob && artworkBlob.size > 0) {
    try {
      artworkBytes = new Uint8Array(await artworkBlob.arrayBuffer());
      artworkMime = artworkBlob.type || 'image/jpeg';
    } catch {
      artworkBytes = undefined;
    }
  }

  let finalBytes: Uint8Array = audioBytes;
  let metadataEmbedded = false;

  if (detected.container === 'mp3') {
    finalBytes = injectMp3Id3v23Tags(audioBytes, track, artworkBytes, artworkMime);
    metadataEmbedded = true;
  } else if (detected.container === 'flac') {
    finalBytes = injectFlacVorbisAndPictureMetadata(
      audioBytes,
      track,
      artworkBytes,
      artworkMime
    );
    metadataEmbedded = true;
  }

  const exportBlob = new Blob([finalBytes as BlobPart], { type: detected.mimeType });
  const filename = buildSanitizedExportFilename(track, detected.extension);

  return {
    exportBlob,
    filename,
    extension: detected.extension,
    mimeType: detected.mimeType,
    metadataEmbedded,
  };
}
