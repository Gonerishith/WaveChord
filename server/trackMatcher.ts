import { apiCache } from './cache.ts';

export type RecordingVersionTag =
  | 'remix'
  | 'mashup'
  | 'slowed'
  | 'reverb'
  | 'sped_up'
  | 'live'
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'cover'
  | 'lofi'
  | '8d'
  | 'ringtone'
  | 'teaser'
  | 'remaster'
  | 'soundtrack';

export interface MatchTarget {
  title: string;
  artist: string;
  album?: string;
  duration?: number; // seconds
  releaseYear?: string;
  isrc?: string;
  language?: string;
}

export interface MatchCandidate {
  title: string;
  artist: string;
  album?: string;
  duration?: number; // seconds
  releaseYear?: string;
  isrc?: string;
  language?: string;
}

export interface TrackMatchEvaluation {
  score: number;
  confidence: number; // 0 - 1
  accepted: boolean;
  isExactVersionMatch: boolean;
  matchedBy: string[];
  rejectedReason?: string;
}

export function normalizeMatchText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractRecordingVersions(
  titleAndAlbumText: string,
  artistText?: string
): Set<RecordingVersionTag> {
  const tags = new Set<RecordingVersionTag>();
  const lower = String(titleAndAlbumText || '').toLowerCase();

  if (
    /\b(remix|rmx|re-mix|rework|refix|bootleg|flip|dubplate|vip\s*(?:mix|edit)|club\s*(?:mix|edit)|dj\s*(?:mix|edit)|extended\s+mix|dub\s+mix|dancehall\s+(?:refix|mix)|afro\s*(?:refix|mix)|techno\s*(?:mix|remix)|hardstyle|phonk|house\s+(?:mix|version)|chill\s+house|ambient\s+version|hypertechno|amapiano|electronic\s+mix|edm\s+version)\b/.test(
      lower
    )
  ) {
    tags.add('remix');
  }
  if (/\b(mashup|mash\s*up|mash-up|megamix)\b/.test(lower)) {
    tags.add('mashup');
  } else {
    // Detect "Song A x Song B" or "Song A vs Song B" mashups in track title/album (excluding artist collaborations)
    const lowerArtistNorm = normalizeMatchText(artistText || '');
    let titleWithoutArtistPrefix = lower;
    if (artistText && titleWithoutArtistPrefix.includes(' - ')) {
      const [left, ...rest] = titleWithoutArtistPrefix.split(' - ');
      if (
        rest.length > 0 &&
        left &&
        lowerArtistNorm &&
        (normalizeMatchText(left).includes(lowerArtistNorm) ||
          lowerArtistNorm.includes(normalizeMatchText(left)))
      ) {
        titleWithoutArtistPrefix = rest.join(' - ');
      }
    }
    const titleWithoutFeat = titleWithoutArtistPrefix.replace(
      /\b(?:feat\.?|ft\.?|featuring|with|prod\.?)\s+[^()[\]-]+/gi,
      ' '
    );
    const xMatch = titleWithoutFeat.match(
      /\b([a-z0-9']{2,})\s+(?:x|vs\.?|versus)\s+([a-z0-9']{2,})\b/i
    );
    if (xMatch) {
      const leftToken = normalizeMatchText(xMatch[1]);
      const rightToken = normalizeMatchText(xMatch[2]);
      const isArtistCollabInTitle =
        Boolean(lowerArtistNorm) &&
        Boolean(leftToken && lowerArtistNorm.includes(leftToken)) &&
        Boolean(rightToken && lowerArtistNorm.includes(rightToken));
      if (!isArtistCollabInTitle) {
        tags.add('mashup');
      }
    }
  }
  if (
    /\b(slowed|slow\s+down|slow\s*(?:\+|&|and)\s*reverb|slowed\s+to\s+perfection|daycore|screwed|chopped|slowed\s+and\s+muffled)\b/.test(
      lower
    )
  ) {
    tags.add('slowed');
  }
  if (/\b(reverb|reverbed|reverb\s+edition)\b/.test(lower)) {
    tags.add('reverb');
  }
  if (/\b(sped\s*up|speed\s*up|nightcore|tiktok\s+vers|tiktok\s+remix|edit\s+audio)\b/.test(lower)) {
    tags.add('sped_up');
  }
  if (/\b(live|concert|mtv\s+unplugged|tour\s+version|live\s+session|live\s+at|live\s+from)\b/.test(lower)) {
    tags.add('live');
  }
  if (/\b(acoustic|unplugged|stripped|piano\s+version|guitar\s+version)\b/.test(lower)) {
    tags.add('acoustic');
  }
  if (
    /\b(instrumental|type\s+beat|free\s+beat|bgm|background\s+score|beat\s+only|minus\s+one|backing\s+track)\b/.test(
      lower
    )
  ) {
    tags.add('instrumental');
  }
  if (/\b(karaoke|sing\s+along)\b/.test(lower)) {
    tags.add('karaoke');
  }
  if (
    /\b(cover|covered\s+by|tribute|reprise|parody|performed\s+by|originally\s+performed|in\s+the\s+style\s+of|made\s+famous\s+by|piano\s+tribute|lullaby)\b/.test(
      lower
    )
  ) {
    tags.add('cover');
  }
  if (/\b(lofi|lo-fi|lo\s+fi|chillhop|chill\s+mix)\b/.test(lower)) {
    tags.add('lofi');
  }
  if (/\b(8d|3d\s+audio|spatial\s+8d|16d|bass\s+boosted)\b/.test(lower)) {
    tags.add('8d');
  }
  if (/\b(ringtone|notification\s+tone)\b/.test(lower)) {
    tags.add('ringtone');
  }
  if (/\b(teaser|trailer|promo|glimpse|snippet|dialogue|lyrical\s+promo|whatsapp\s+status|short\s+version)\b/.test(lower)) {
    tags.add('teaser');
  }
  if (/\b(remaster|remastered)\b/.test(lower)) {
    tags.add('remaster');
  }
  if (/\b(ost|original\s+soundtrack|original\s+motion\s+picture|soundtrack|from\s+["'])\b/.test(lower)) {
    tags.add('soundtrack');
  }

  // Only inspect artist credits for karaoke/tribute/cover channel indicators — never let artist collaborations ("Artist A x Artist B") trigger mashup/remix tags
  if (artistText) {
    const lowerArtist = String(artistText).toLowerCase();
    if (/\b(karaoke|sing\s+along)\b/.test(lowerArtist)) {
      tags.add('karaoke');
    }
    if (
      /\b(tribute|originally\s+performed|in\s+the\s+style\s+of|made\s+famous\s+by|piano\s+tribute|cover\s+band)\b/.test(
        lowerArtist
      )
    ) {
      tags.add('cover');
    }
  }

  return tags;
}

export function cleanArtistChannelSuffixes(rawArtist: string): string {
  return String(rawArtist || '')
    .replace(/\s*-\s*topic\b/gi, '')
    .replace(/\bvevo\b/gi, '')
    .replace(/\s+official(?:\s+(?:channel|music|artist|video|audio))?$/gi, '')
    .trim();
}

const STRICT_VARIANT_TAGS: RecordingVersionTag[] = [
  'remix',
  'mashup',
  'slowed',
  'reverb',
  'sped_up',
  'live',
  'acoustic',
  'instrumental',
  'karaoke',
  'cover',
  'lofi',
  '8d',
  'ringtone',
  'teaser',
];

const GENERIC_VERSION_DESCRIPTOR_WORDS = new Set([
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
  'whatsapp',
  'status',
  'short',
]);

export interface AnalyzedRecordingVersion {
  allTags: Set<RecordingVersionTag>;
  variantTags: RecordingVersionTag[];
  isOriginalStudio: boolean;
  baseCoreTitle: string;
  versionClauses: string[];
  specificQualifierTokens: string[];
}

function stripNonVersionPromotionalNoise(rawTitle: string, artistHint?: string): string {
  let working = String(rawTitle || '').trim();

  // Strip pipe-delimited promotional metadata (e.g. "Kesariya (Full Video) | Brahmastra | Ranbir | Pritam")
  if (working.includes('|')) {
    const firstPipeSegment = working.split('|')[0]?.trim() || '';
    if (firstPipeSegment.length >= 2) {
      working = firstPipeSegment;
    }
  }

  // If the title begins with "Artist Name - Song Title", strip the redundant artist prefix
  if (artistHint) {
    const cleanArtist = cleanArtistChannelSuffixes(artistHint).split(/[,&]/)[0]?.trim() || '';
    const dashIdx = working.indexOf(' - ');
    if (cleanArtist.length >= 2 && dashIdx > 0) {
      const prefixNorm = normalizeMatchText(working.slice(0, dashIdx));
      const artistNorm = normalizeMatchText(cleanArtist);
      if (prefixNorm && artistNorm && (prefixNorm === artistNorm || artistNorm.includes(prefixNorm))) {
        working = working.slice(dashIdx + 3).trim();
      }
    }
  }

  return working
    .replace(/\s*\(from\s+["'“”]?[^)"'“”]+["'“”]?\)/gi, '')
    .replace(/\s*\[from\s+["'“”]?[^\]"'“”]+["'“”]?\]/gi, '')
    .replace(/\s*-\s*from\s+["'“”]?[^"'“”]+["'“”]?$/gi, '')
    .replace(
      /\s*\((?:(?:official|full|hd|4k|hq)\s+)*(?:music\s+video|lyric(?:al)?\s+video|lyric(?:al)?(?:\s+song)?|video\s+song|audio\s+song|full\s+song|full\s+video|full\s+audio|audio|video|lyrics|visualizer|hd|4k|hq|explicit|clean|single\s+version|album\s+version|radio\s+edit|remastered(?:\s+\d{4})?)\)/gi,
      ''
    )
    .replace(
      /\s*\[(?:(?:official|full|hd|4k|hq)\s+)*(?:music\s+video|lyric(?:al)?\s+video|lyric(?:al)?(?:\s+song)?|video\s+song|audio\s+song|full\s+song|full\s+video|full\s+audio|audio|video|lyrics|visualizer|hd|4k|hq|explicit|clean)\]/gi,
      ''
    )
    .replace(/\s*\((?:feat\.?|ft\.?|featuring)\s+[^)]+\)/gi, '')
    .replace(/\s*\[(?:feat\.?|ft\.?|featuring)\s+[^\]]+\]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+[^(\[\-]+$/gi, '')
    .trim();
}

/**
 * Identifies the requested recording version BEFORE normalizing the track title,
 * separates version clauses (e.g. "(slowed to perfection)", "(Tiësto Remix)", "(Acoustic)")
 * from the base song title, and extracts any specific non-generic version qualifiers.
 */
export function analyzeTrackRecordingVersion(
  rawTitle: string,
  rawArtist?: string,
  rawAlbum?: string
): AnalyzedRecordingVersion {
  // 1. Identify version tags from raw metadata first
  const allTags = extractRecordingVersions(`${rawTitle || ''} ${rawAlbum || ''}`, rawArtist);
  const variantTags = STRICT_VARIANT_TAGS.filter((t) => allTags.has(t));
  const isOriginalStudio = variantTags.length === 0;

  // 2. Strip promotional/non-version noise
  const promoCleaned = stripNonVersionPromotionalNoise(rawTitle, rawArtist);

  // 3. Extract parenthetical/bracketed/dash-suffixed clauses that carry recording version tags
  const versionClauses: string[] = [];
  let baseWorking = promoCleaned;

  baseWorking = baseWorking.replace(/\s*[\(\[\{]([^)\]\}]*)[\)\]\}]/g, (fullMatch, inner: string) => {
    const innerTags = extractRecordingVersions(inner);
    const hasStrictTag = STRICT_VARIANT_TAGS.some((t) => innerTags.has(t));
    if (hasStrictTag) {
      const normClause = normalizeMatchText(inner);
      if (normClause) versionClauses.push(normClause);
      return '';
    }
    return fullMatch;
  });

  // Also check trailing dash version suffix (e.g. "Attention - Slowed & Reverb" or "Attention - Tiësto Remix")
  const dashMatch = baseWorking.match(/^(.+?)\s+[-–—]\s+([^-–—]+)$/);
  if (dashMatch) {
    const [, beforeDash, afterDash] = dashMatch;
    const suffixTags = extractRecordingVersions(afterDash);
    const hasStrictTag = STRICT_VARIANT_TAGS.some((t) => suffixTags.has(t));
    if (hasStrictTag && beforeDash.trim().length >= 2) {
      const normClause = normalizeMatchText(afterDash);
      if (normClause) versionClauses.push(normClause);
      baseWorking = beforeDash.trim();
    }
  }

  // Strip trailing inline version keywords if not parenthesized (e.g. "Attention slowed to perfection")
  if (variantTags.length > 0 && versionClauses.length === 0) {
    const inlineCleaned = baseWorking
      .replace(
        /\s+\b(?:slowed\s+to\s+perfection|slowed\s*(?:\+|&|and)\s*reverb|slowed\s+and\s+muffled|slowed|sped\s*up|speed\s*up|nightcore|daycore|acoustic\s+version|acoustic|unplugged|live\s+version|instrumental|karaoke|lofi\s+mix|lofi|lo-fi|8d\s+audio|8d)\s*$/i,
        (match) => {
          const normClause = normalizeMatchText(match);
          if (normClause) versionClauses.push(normClause);
          return '';
        }
      )
      .trim();
    if (inlineCleaned.length >= 2) {
      baseWorking = inlineCleaned;
    }
  }

  const baseCoreTitle = normalizeMatchText(baseWorking) || normalizeMatchText(promoCleaned);

  // Extract specific qualifier tokens (e.g., remixer name "tiesto" in "tiesto remix")
  const specificQualifierTokens: string[] = [];
  for (const clause of versionClauses) {
    for (const token of clause.split(' ')) {
      if (token.length >= 3 && !GENERIC_VERSION_DESCRIPTOR_WORDS.has(token)) {
        if (!specificQualifierTokens.includes(token)) {
          specificQualifierTokens.push(token);
        }
      }
    }
  }

  return {
    allTags,
    variantTags,
    isOriginalStudio,
    baseCoreTitle,
    versionClauses,
    specificQualifierTokens,
  };
}

export function extractCoreTrackTitle(rawTitle: string, artistHint?: string): string {
  return analyzeTrackRecordingVersion(rawTitle, artistHint).baseCoreTitle;
}

function formatVersionTagLabel(tag: RecordingVersionTag): string {
  switch (tag) {
    case 'sped_up':
      return 'sped up';
    case '8d':
      return '8D';
    case 'lofi':
      return 'lo-fi';
    default:
      return tag;
  }
}

/**
 * Builds search queries for audio providers that preserve and target the exact requested
 * recording version (e.g. slowed, remix, acoustic, live) when a non-studio version is selected.
 */
export function buildVersionAwareSearchQueries(target: MatchTarget): string[] {
  const analysis = analyzeTrackRecordingVersion(target.title, target.artist, target.album);
  const baseTitle = analysis.baseCoreTitle || normalizeMatchText(target.title) || target.title.trim();
  const cleanArtist = cleanArtistChannelSuffixes(target.artist);
  const artistParts = cleanArtist.split(/[,&]/).map((a) => a.trim()).filter(Boolean);
  const primaryArtist = artistParts[0] || cleanArtist;
  const secondArtist = artistParts[1] || '';
  const fromMatch = target.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i);
  const soundtrackHint = fromMatch?.[1]?.trim() || target.album?.trim() || '';

  if (!analysis.isOriginalStudio) {
    const canonicalVersionKeywords = analysis.variantTags.map(formatVersionTagLabel).join(' ');
    const specificPhrase =
      analysis.specificQualifierTokens.length > 0
        ? `${analysis.specificQualifierTokens.join(' ')} ${canonicalVersionKeywords}`.trim()
        : canonicalVersionKeywords;
    const rawVersionClause = analysis.versionClauses[0] || specificPhrase;

    return Array.from(
      new Set(
        [
          primaryArtist ? `${baseTitle} ${rawVersionClause} ${primaryArtist}`.trim() : '',
          primaryArtist && specificPhrase !== rawVersionClause
            ? `${baseTitle} ${specificPhrase} ${primaryArtist}`.trim()
            : '',
          primaryArtist && canonicalVersionKeywords !== specificPhrase
            ? `${baseTitle} ${canonicalVersionKeywords} ${primaryArtist}`.trim()
            : '',
          `${baseTitle} ${rawVersionClause}`.trim(),
          specificPhrase !== rawVersionClause ? `${baseTitle} ${specificPhrase}`.trim() : '',
          canonicalVersionKeywords !== rawVersionClause
            ? `${baseTitle} ${canonicalVersionKeywords}`.trim()
            : '',
          secondArtist ? `${baseTitle} ${canonicalVersionKeywords} ${secondArtist}`.trim() : '',
        ].filter((q) => q.length >= 2)
      )
    );
  }

  return Array.from(
    new Set(
      [
        primaryArtist ? `${baseTitle} ${primaryArtist}`.trim() : '',
        secondArtist ? `${baseTitle} ${secondArtist}`.trim() : '',
        soundtrackHint ? `${baseTitle} ${soundtrackHint}`.trim() : '',
        baseTitle.trim(),
      ].filter((q) => q.length >= 2)
    )
  );
}

export function extractArtistTokens(rawArtist: string): string[] {
  const norm = normalizeMatchText(cleanArtistChannelSuffixes(rawArtist))
    .replace(/\b(feat|ft|featuring|with|and|the|music|official|topic|vevo|records|entertainment)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return norm.split(' ').filter((t) => t.length >= 2);
}

function tokenOverlapRatio(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setB = new Set(bTokens);
  let hits = 0;
  for (const t of aTokens) {
    if (setB.has(t)) {
      hits += 1;
    } else if (
      t.length >= 6 &&
      Array.from(setB).some((bt) => bt.length >= 6 && (bt.startsWith(t) || t.startsWith(bt)))
    ) {
      hits += 0.7;
    }
  }
  return hits / Math.max(aTokens.length, 1);
}

export interface EvaluateTrackMatchOptions {
  maxDurationToleranceSec?: number;
}

export function evaluateTrackMatch(
  target: MatchTarget,
  candidate: MatchCandidate,
  options: EvaluateTrackMatchOptions = {}
): TrackMatchEvaluation {
  const matchedBy: string[] = [];
  let score = 0;

  // 1. Exact ISRC verification (strongest signal for identical recordings)
  const targetIsrc = target.isrc?.trim().toUpperCase();
  const candIsrc = candidate.isrc?.trim().toUpperCase();
  const hasIsrcMatch = Boolean(targetIsrc && candIsrc && targetIsrc === candIsrc);
  if (hasIsrcMatch) {
    score += 48;
    matchedBy.push('isrc');
  }

  // 2. Identify requested recording version BEFORE normalizing title
  const targetVer = analyzeTrackRecordingVersion(target.title, target.artist, target.album);
  const candVer = analyzeTrackRecordingVersion(
    candidate.title,
    candidate.artist,
    candidate.album
  );
  const targetTags = targetVer.allTags;
  const candTags = candVer.allTags;

  const unwantedTags: RecordingVersionTag[] = [];
  const missingRequiredTags: RecordingVersionTag[] = [];

  for (const tag of STRICT_VARIANT_TAGS) {
    const wanted = targetTags.has(tag);
    const present = candTags.has(tag);
    if (!wanted && present) {
      unwantedTags.push(tag);
    } else if (wanted && !present) {
      missingRequiredTags.push(tag);
    }
  }

  const requestedVersionLabel = targetVer.isOriginalStudio
    ? 'original recording'
    : `${targetVer.variantTags.map(formatVersionTagLabel).join(' + ')} version`;

  // If a specific version (slowed, remix, acoustic, live, etc.) was requested, reject candidates missing that version
  if (missingRequiredTags.length > 0 && !hasIsrcMatch) {
    return {
      score: -75,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy,
      rejectedReason: `Candidate is missing required ${missingRequiredTags.map(formatVersionTagLabel).join('/')} version (${requestedVersionLabel} was requested)`,
    };
  }

  // Reject candidates that introduce unrequested version tags
  const hardDisqualifiers: RecordingVersionTag[] = ['karaoke', 'cover', 'ringtone', 'teaser', '8d'];
  for (const bad of hardDisqualifiers) {
    if (unwantedTags.includes(bad) && !hasIsrcMatch) {
      return {
        score: -100,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy,
        rejectedReason: `Rejected ${formatVersionTagLabel(bad)} version when ${requestedVersionLabel} was requested`,
      };
    }
  }

  const variantDisqualifiers: RecordingVersionTag[] = [
    'remix',
    'mashup',
    'slowed',
    'reverb',
    'sped_up',
    'live',
    'acoustic',
    'lofi',
    'instrumental',
  ];
  const badVariants = variantDisqualifiers.filter((t) => unwantedTags.includes(t));
  if (badVariants.length > 0 && !hasIsrcMatch) {
    return {
      score: -80,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy,
      rejectedReason: `Rejected ${badVariants.map(formatVersionTagLabel).join('/')} version when ${requestedVersionLabel} was requested`,
    };
  }

  // Verify specific version qualifiers (e.g., do not substitute "Oliver Heldens Remix" when "Tiësto Remix" was requested)
  const candFullIdentityNorm = normalizeMatchText(`${candidate.title} ${candidate.artist} ${candidate.album || ''}`);
  if (targetVer.specificQualifierTokens.length > 0 && !hasIsrcMatch) {
    const missingQualifier = targetVer.specificQualifierTokens.find(
      (q) => !candFullIdentityNorm.includes(q)
    );
    if (missingQualifier) {
      return {
        score: -75,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy,
        rejectedReason: `Candidate does not match specific ${targetVer.specificQualifierTokens.join(' ')} ${requestedVersionLabel}`,
      };
    }
  }

  const isExactVersionMatch = unwantedTags.length === 0 && missingRequiredTags.length === 0;
  if (isExactVersionMatch) {
    score += 12;
    matchedBy.push('version');
  }

  // 3. Title matching (strict core-title token identity; never accept partial-title substring matches that add another song title)
  const targetTitleFull = normalizeMatchText(target.title);
  const candTitleFull = normalizeMatchText(candidate.title);
  const targetTitleCore = targetVer.baseCoreTitle;
  const candTitleCore = candVer.baseCoreTitle;

  const targetTitleTokens = targetTitleCore.split(' ').filter(Boolean);
  const candTitleTokens = candTitleCore.split(' ').filter(Boolean);
  const targetTitleTokenSet = new Set(targetTitleTokens);
  const candTitleTokenSet = new Set(candTitleTokens);

  const targetContextTokenSet = new Set<string>([
    ...normalizeMatchText(target.album || '').split(' ').filter((w) => w.length >= 2),
    ...normalizeMatchText(cleanArtistChannelSuffixes(target.artist)).split(' ').filter((w) => w.length >= 2),
  ]);
  const candContextTokenSet = new Set<string>([
    ...targetContextTokenSet,
    ...normalizeMatchText(candidate.album || '').split(' ').filter((w) => w.length >= 2),
    ...normalizeMatchText(cleanArtistChannelSuffixes(candidate.artist)).split(' ').filter((w) => w.length >= 2),
  ]);

  const unexcusedExtraCandTokens = candTitleTokens.filter(
    (t) => !targetTitleTokenSet.has(t) && !targetContextTokenSet.has(t)
  );
  const unexcusedMissingTargetTokens = targetTitleTokens.filter(
    (t) => !candTitleTokenSet.has(t) && !candContextTokenSet.has(t)
  );

  const titleOverlap = tokenOverlapRatio(targetTitleTokens, candTitleTokens);
  const reverseTitleOverlap = tokenOverlapRatio(candTitleTokens, targetTitleTokens);

  if (targetTitleFull && candTitleFull === targetTitleFull) {
    score += 55;
    matchedBy.push('exact_title');
  } else if (targetTitleCore && candTitleCore === targetTitleCore) {
    score += 50;
    matchedBy.push('core_title');
  } else if (
    targetTitleTokens.length > 0 &&
    candTitleTokens.length > 0 &&
    unexcusedExtraCandTokens.length === 0 &&
    unexcusedMissingTargetTokens.length === 0
  ) {
    score += 46;
    matchedBy.push('core_title');
  } else if (
    targetTitleTokens.length >= 4 &&
    candTitleTokens.length >= 4 &&
    titleOverlap >= 0.85 &&
    reverseTitleOverlap >= 0.85
  ) {
    score += Math.round(34 * titleOverlap);
    matchedBy.push('title_tokens');
  } else if (!hasIsrcMatch) {
    return {
      score: -50,
      confidence: 0,
      accepted: false,
      isExactVersionMatch,
      matchedBy,
      rejectedReason: 'Title does not match target recording',
    };
  }

  // 4. Artist matching (strictly against candidate.artist — never let uploader spoof artist in title)
  const cleanTargetArtistStr = cleanArtistChannelSuffixes(target.artist);
  const cleanCandArtistStr = cleanArtistChannelSuffixes(candidate.artist);
  const targetArtistNorm = normalizeMatchText(cleanTargetArtistStr);
  const candArtistNorm = normalizeMatchText(cleanCandArtistStr);
  const targetArtistTokens = extractArtistTokens(cleanTargetArtistStr);
  const candArtistTokens = extractArtistTokens(cleanCandArtistStr);
  const artistOverlap = tokenOverlapRatio(targetArtistTokens, candArtistTokens);
  const artistPrecision = tokenOverlapRatio(candArtistTokens, targetArtistTokens);

  const targetPrimaryNorm = normalizeMatchText(cleanTargetArtistStr.split(/[,&]/)[0] || '');
  const candPrimaryNorm = normalizeMatchText(cleanCandArtistStr.split(/[,&]/)[0] || '');
  const targetHasCandPrimary = Boolean(
    candPrimaryNorm && candPrimaryNorm.length >= 3 && targetArtistNorm.includes(candPrimaryNorm)
  );
  const candHasTargetPrimary = Boolean(
    targetPrimaryNorm && targetPrimaryNorm.length >= 3 && candArtistNorm.includes(targetPrimaryNorm)
  );
  const candHasTargetArtist = Boolean(
    targetArtistNorm && targetArtistNorm.length >= 3 && candArtistNorm.includes(targetArtistNorm)
  );
  const targetHasCandArtist = Boolean(
    candArtistNorm && candArtistNorm.length >= 3 && targetArtistNorm.includes(candArtistNorm)
  );

  // Detect fake multi-artist spam or unauthorized collaborator re-uploads
  const targetArtistSegments = target.artist
    .split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const candArtistSegments = candidate.artist
    .split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const isTargetSoloOrSingleGroup =
    targetArtistSegments.length === 1 && !targetTags.has('soundtrack');
  const candIntroducesExtraArtists =
    !hasIsrcMatch &&
    isTargetSoloOrSingleGroup &&
    candArtistSegments.length > 1 &&
    artistPrecision < 0.72;

  const candAlbumNorm = normalizeMatchText(candidate.album || '');

  const isSoundtrack =
    targetTags.has('soundtrack') ||
    Boolean(target.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i)) ||
    Boolean(candidate.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i)) ||
    Boolean(candidate.album?.match(/soundtrack|ost|part\s+\d+|from\s+/i));

  const targetArtistInCandAlbum = Boolean(
    isSoundtrack &&
      targetArtistNorm &&
      targetArtistNorm.length >= 3 &&
      candAlbumNorm.includes(targetArtistNorm)
  );

  const hasUnrequestedExtraArtists =
    !hasIsrcMatch &&
    !candHasTargetArtist &&
    !candHasTargetPrimary &&
    !targetHasCandPrimary &&
    !targetArtistInCandAlbum &&
    targetArtistTokens.length > 0 &&
    candArtistTokens.length >= targetArtistTokens.length + 2 &&
    artistPrecision < 0.55;

  if (targetArtistNorm && candArtistNorm === targetArtistNorm) {
    score += 40;
    matchedBy.push('exact_artist');
  } else if (targetArtistNorm && (candHasTargetArtist || targetHasCandArtist)) {
    if (candIntroducesExtraArtists) {
      score += 8;
      matchedBy.push('partial_artist');
    } else {
      score += 32;
      matchedBy.push('artist_match');
    }
  } else if (candHasTargetPrimary || targetHasCandPrimary) {
    if (candIntroducesExtraArtists) {
      score += 4;
      matchedBy.push('partial_artist');
    } else {
      score += 28;
      matchedBy.push('primary_artist_match');
    }
  } else if (artistOverlap >= 0.75 && !hasUnrequestedExtraArtists) {
    score += Math.round(28 * artistOverlap);
    matchedBy.push('artist_tokens');
  } else if (targetArtistInCandAlbum) {
    score += 28;
    matchedBy.push('soundtrack_album_artist');
  } else if (!hasIsrcMatch) {
    const isEponymousSingle = Boolean(
      targetTitleCore &&
        target.album &&
        normalizeMatchText(target.album) === targetTitleCore
    );

    const verifiedSoundtrackAlbumMatch =
      !isEponymousSingle &&
      isSoundtrack &&
      Boolean(
        target.album &&
          candidate.album &&
          normalizeMatchText(target.album).length >= 3 &&
          (candAlbumNorm === normalizeMatchText(target.album) ||
            candAlbumNorm.includes(normalizeMatchText(target.album)) ||
            normalizeMatchText(target.album).includes(candAlbumNorm))
      );

    if (!verifiedSoundtrackAlbumMatch) {
      return {
        score: -60,
        confidence: 0,
        accepted: false,
        isExactVersionMatch,
        matchedBy,
        rejectedReason: 'Artist does not match target recording',
      };
    }
    score += 24;
    matchedBy.push('soundtrack_album_artist');
  }

  // 5. Album & release year alignment
  if (target.album && candidate.album) {
    const tAlb = normalizeMatchText(target.album);
    const cAlb = normalizeMatchText(candidate.album);
    if (tAlb.length >= 3 && cAlb.length >= 3 && (cAlb.includes(tAlb) || tAlb.includes(cAlb))) {
      score += 10;
      matchedBy.push('album');
    }
  }
  if (target.releaseYear && candidate.releaseYear) {
    const yDiff = Math.abs(Number(target.releaseYear) - Number(candidate.releaseYear));
    if (Number.isFinite(yDiff) && yDiff <= 1) {
      score += 5;
      matchedBy.push('year');
    }
  }

  // 6. Duration matching (critical for avoiding previews, intros, sped-up bootlegs, or extended remixes)
  const tDur = Number(target.duration || 0);
  const cDur = Number(candidate.duration || 0);
  if (cDur > 0 && cDur <= 35 && tDur > 45) {
    return {
      score: -90,
      confidence: 0,
      accepted: false,
      isExactVersionMatch,
      matchedBy,
      rejectedReason: 'Candidate appears to be a short preview clip',
    };
  }
  if (tDur > 35 && cDur > 35) {
    const rawTol = Number(options.maxDurationToleranceSec);
    const toleranceSec =
      Number.isFinite(rawTol) && rawTol >= 1 && rawTol <= 15 ? Math.round(rawTol) : 5;
    const diff = Math.abs(tDur - cDur);
    if ((candIntroducesExtraArtists || hasUnrequestedExtraArtists) && diff > toleranceSec && !hasIsrcMatch) {
      return {
        score: -85,
        confidence: 0,
        accepted: false,
        isExactVersionMatch,
        matchedBy,
        rejectedReason: 'Unverified extra collaborator upload with mismatched duration',
      };
    }
    if (diff <= Math.max(2, Math.floor(toleranceSec * 0.6))) {
      score += 16;
      matchedBy.push('duration_exact');
    } else if (diff <= toleranceSec) {
      score += 8;
      matchedBy.push('duration_close');
    } else if (!hasIsrcMatch) {
      return {
        score: -85,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy,
        rejectedReason: `Duration difference (${diff}s) exceeds ${toleranceSec}s tolerance`,
      };
    }
  }

  const confidence = Math.max(0, Math.min(1, Number(((score + 10) / 115).toFixed(2))));
  const minAcceptScore = hasIsrcMatch ? 42 : 50;
  const accepted = score >= minAcceptScore;

  return {
    score,
    confidence,
    accepted,
    isExactVersionMatch,
    matchedBy,
    rejectedReason: accepted ? undefined : 'Match confidence below threshold',
  };
}

export function extractPrimaryArtistNorm(rawArtist: string): string {
  const cleaned = cleanArtistChannelSuffixes(rawArtist);
  const primarySegment =
    cleaned
      .split(/[,&;]|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b/i)[0]
      ?.trim() || cleaned;
  return normalizeMatchText(primarySegment);
}

/**
 * Strict fallback matcher for YouTube videoId tracks.
 * Keeps a candidate ONLY if ALL four conditions hold:
 * 1. Core title is exactly the same after removing version tags.
 * 2. Primary artist matches.
 * 3. Version tags are exactly the same (slowed, sped up, remix, mashup, live, acoustic, etc.).
 * 4. Duration is within 3 seconds of the requested track.
 */
export function evaluateStrictFallbackMatch(
  target: MatchTarget,
  candidate: MatchCandidate
): TrackMatchEvaluation {
  const targetVer = analyzeTrackRecordingVersion(target.title, target.artist, target.album);
  const candVer = analyzeTrackRecordingVersion(
    candidate.title,
    candidate.artist,
    candidate.album
  );

  // 1. Exact core title match after removing version tags
  if (
    !targetVer.baseCoreTitle ||
    !candVer.baseCoreTitle ||
    targetVer.baseCoreTitle !== candVer.baseCoreTitle
  ) {
    return {
      score: -100,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy: [],
      rejectedReason: `Core title mismatch ("${candVer.baseCoreTitle}" !== "${targetVer.baseCoreTitle}")`,
    };
  }

  // 2. Primary artist match
  const targetPrimary = extractPrimaryArtistNorm(target.artist);
  const candPrimary = extractPrimaryArtistNorm(candidate.artist);
  const primaryArtistMatches =
    Boolean(targetPrimary && candPrimary) &&
    (targetPrimary === candPrimary ||
      targetPrimary.replace(/\s+/g, '') === candPrimary.replace(/\s+/g, ''));

  if (!primaryArtistMatches) {
    return {
      score: -100,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy: [],
      rejectedReason: `Primary artist mismatch ("${candPrimary}" !== "${targetPrimary}")`,
    };
  }

  // 3. Exact version tags match (slowed, sped up, remix, mashup, live, acoustic, etc.)
  const targetTags = [...targetVer.variantTags].sort();
  const candTags = [...candVer.variantTags].sort();
  const versionTagsMatch =
    targetTags.length === candTags.length &&
    targetTags.every((t, idx) => t === candTags[idx]);

  if (!versionTagsMatch) {
    return {
      score: -100,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy: [],
      rejectedReason: `Version tags mismatch ([${candTags.join(', ')}] !== [${targetTags.join(', ')}])`,
    };
  }

  // Also ensure specific version qualifiers (e.g. remixer name) match when requested
  if (targetVer.specificQualifierTokens.length > 0) {
    const candFullNorm = normalizeMatchText(
      `${candidate.title} ${candidate.artist} ${candidate.album || ''}`
    );
    const missingQualifier = targetVer.specificQualifierTokens.find(
      (q) => !candFullNorm.includes(q)
    );
    if (missingQualifier) {
      return {
        score: -100,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy: [],
        rejectedReason: `Missing required version qualifier "${missingQualifier}"`,
      };
    }
  }

  // 4. Duration within 3 seconds of the requested track
  const tDur = Number(target.duration || 0);
  const cDur = Number(candidate.duration || 0);
  if (!(tDur > 0 && cDur > 0)) {
    return {
      score: -100,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: true,
      matchedBy: [],
      rejectedReason: `Duration unavailable for strict 3s check (target=${tDur}s, candidate=${cDur}s)`,
    };
  }
  const diffSec = Math.abs(tDur - cDur);
  if (diffSec > 3) {
    return {
      score: -100,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: true,
      matchedBy: [],
      rejectedReason: `Duration difference (${diffSec}s) exceeds 3s strict limit`,
    };
  }

  return {
    score: 100 - diffSec,
    confidence: 1,
    accepted: true,
    isExactVersionMatch: true,
    matchedBy: ['exact_core_title', 'primary_artist', 'exact_version_tags', 'duration_within_3s'],
  };
}

export interface MusicBrainzVerification {
  title: string;
  artist: string;
  album?: string;
  releaseYear?: string;
  duration?: number;
  isrc?: string;
}

export async function verifyRecordingWithMusicBrainz(
  title: string,
  artist: string
): Promise<MusicBrainzVerification | null> {
  const key = `mb_verify_v1:${normalizeMatchText(title)}:${normalizeMatchText(artist)}`;
  const cached = apiCache.get<MusicBrainzVerification | null>(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const lucene = `recording:"${title.replace(/"/g, '')}" AND artist:"${artist.replace(/"/g, '')}"`;
    const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(lucene)}&fmt=json&limit=3`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'WaveChord/1.0 (https://wavechord.local)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      apiCache.set(key, null, 15 * 60 * 1000);
      return null;
    }
    const json = (await res.json()) as { recordings?: any[] };
    const recordings = Array.isArray(json?.recordings) ? json.recordings : [];
    const isLiveTarget = /\b(live|concert|tour|festival)\b/i.test(`${title} ${artist}`);
    const top =
      recordings.find((r) => {
        const score = Number(r?.score || 0);
        if (score < 80) return false;
        const relTitle = String(r?.releases?.[0]?.title || '');
        const isLiveRel = /\b(live|concert|tour|bootleg|festival)\b/i.test(relTitle);
        return isLiveTarget ? isLiveRel : !isLiveRel;
      }) ||
      recordings.find((r) => Number(r?.score || 0) >= 85) ||
      recordings[0];
    if (!top?.title) {
      apiCache.set(key, null, 15 * 60 * 1000);
      return null;
    }

    const mbArtist = Array.isArray(top['artist-credit'])
      ? top['artist-credit'].map((c: any) => c?.name || c?.artist?.name || '').join(', ').trim()
      : artist;
    const firstRelease = Array.isArray(top.releases) ? top.releases[0] : null;
    const isrc = Array.isArray(top.isrcs) && typeof top.isrcs[0] === 'string' ? top.isrcs[0] : undefined;

    const result: MusicBrainzVerification = {
      title: String(top.title),
      artist: mbArtist || artist,
      album: firstRelease?.title ? String(firstRelease.title) : undefined,
      releaseYear: firstRelease?.date ? String(firstRelease.date).slice(0, 4) : undefined,
      duration: typeof top.length === 'number' && top.length > 0 ? Math.round(top.length / 1000) : undefined,
      isrc,
    };
    apiCache.set(key, result, 60 * 60 * 1000);
    return result;
  } catch {
    apiCache.set(key, null, 5 * 60 * 1000);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
