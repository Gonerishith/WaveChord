import { searchInnertubeSongs } from './innertube.ts';
import {
  analyzeTrackRecordingVersion,
  cleanArtistChannelSuffixes,
  normalizeMatchText,
  type RecordingVersionTag,
} from './trackMatcher.ts';
import type { Track } from '../src/types/music.ts';

export interface ImportTrackQuery {
  title: string;
  artist: string;
  album?: string;
  duration?: number; // integer seconds when provided
}

export interface ImportMatchEvaluation {
  accepted: boolean;
  preferenceScore: number;
  reason?: string;
}

export interface ImportTrackMatchResult {
  matched: boolean;
  matchedVideoId?: string;
  artwork?: string;
  matchedDuration?: number;
  musicVideoType?: string;
  matchedTitle?: string;
  matchedArtist?: string;
  reason?: string;
}

type ExtraImportVersionTag =
  | RecordingVersionTag
  | 'demo'
  | 'acapella'
  | 'radio_edit'
  | 'pitched'
  | 'extended';

const MAX_DURATION_DIFF_SECONDS = 3;

const STRICT_BASE_VARIANT_TAGS = new Set<RecordingVersionTag>([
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
]);

function extractExtraImportVersionTags(rawTitle: string): ExtraImportVersionTag[] {
  const lower = String(rawTitle || '').toLowerCase();
  const extra: ExtraImportVersionTag[] = [];
  if (/\b(demo|demo\s+version)\b/.test(lower)) extra.push('demo');
  if (/\b(a\s*cappella|acapella|vocals?\s+only)\b/.test(lower)) extra.push('acapella');
  if (/\b(radio\s+edit|single\s+edit)\b/.test(lower)) extra.push('radio_edit');
  if (/\b(pitched|pitch\s+shifted|high\s+pitch|low\s+pitch)\b/.test(lower)) extra.push('pitched');
  if (/\b(extended\s+(?:version|edit|cut))\b/.test(lower)) extra.push('extended');
  return extra;
}

/**
 * Removes non-version parenthetical credits that commonly differ between Spotify CSV
 * exports and YouTube Music catalog titles (such as "(feat. Guest)", "(From 'Movie')",
 * "(Remastered 2011)", "[Official Audio]") while preserving version tags and core title words.
 */
function stripNonVersionCreditsFromTitle(rawTitle: string): string {
  return String(rawTitle || '')
    // Strip "(feat. ...)" / "[ft. ...]" / "(with ...)"
    .replace(/\s*[([](?:feat\.?|ft\.?|featuring|with)\s+[^)\]]+[)\]]/gi, ' ')
    // Strip trailing "feat. ..." / "ft. ..." outside parentheses
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+[^([\]-]+$/gi, ' ')
    // Strip "(From 'Movie')" / '(From "Movie")'
    .replace(/\s*[([]from\s+["'“”‘’][^)\]]+["'“”‘’][)\]]/gi, ' ')
    // Strip "(Remastered 2011)" / "- 2011 Remaster" / "(2020 Remastered Version)"
    .replace(/\s*[([](?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?[)\]]/gi, ' ')
    .replace(/\s*[-–—]\s*(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?$/gi, ' ')
    // Strip "(Official Audio)" / "[Official Music Video]" / "(Explicit)" / "(Clean)"
    .replace(/\s*[([](?:official\s+(?:audio|video|music\s+video|lyric\s+video|visualizer)|lyric\s+video|audio|explicit|clean|single\s+version|album\s+version)[)\]]/gi, ' ')
    .replace(/\s*[-–—]\s*(?:official\s+(?:audio|video|music\s+video|lyric\s+video)|single\s+version|album\s+version)$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripExtraVersionClausesFromCoreTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[([](?:demo(?:\s+version)?|a\s*cappella|acapella|vocals?\s+only|radio\s+edit|single\s+edit|pitched|pitch\s+shifted|extended\s+(?:version|edit|cut))[)\]]/gi, ' ')
    .replace(/\s*[-–—]\s*(?:demo(?:\s+version)?|a\s*cappella|acapella|radio\s+edit|single\s+edit|extended\s+(?:version|edit|cut))$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyzeImportTrackIdentity(title: string, artist: string): {
  coreTitle: string;
  versionTags: Set<ExtraImportVersionTag>;
  specificQualifierTokens: string[];
  primaryArtists: string[];
  allArtists: string[];
} {
  const preCleanedTitle = stripNonVersionCreditsFromTitle(title);
  // Analyze version strictly from title (+ artist only for karaoke/cover channel detection inside analyzeTrackRecordingVersion)
  const analyzed = analyzeTrackRecordingVersion(preCleanedTitle, artist);

  const versionTags = new Set<ExtraImportVersionTag>();
  for (const tag of analyzed.variantTags) {
    if (STRICT_BASE_VARIANT_TAGS.has(tag)) {
      versionTags.add(tag);
    }
  }
  for (const extra of extractExtraImportVersionTags(preCleanedTitle)) {
    versionTags.add(extra);
  }

  // Re-normalize baseCoreTitle after removing any extra version clauses (demo/acapella/radio edit)
  const coreSource = stripExtraVersionClausesFromCoreTitle(analyzed.baseCoreTitle);
  const coreTitle = normalizeMatchText(coreSource);

  const cleanedArtistRaw = cleanArtistChannelSuffixes(artist);
  const splitArtists = cleanedArtistRaw
    .split(/\s*(?:;|,|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)
    .map((part) => normalizeMatchText(cleanArtistChannelSuffixes(part)))
    .filter(Boolean);

  const primaryArtists: string[] = [];
  if (splitArtists.length > 0) {
    primaryArtists.push(splitArtists[0]);
    // Also support "Artist A & Artist B" or "Artist A x Artist B" where the first artist is primary
    const firstRaw = cleanedArtistRaw.split(/\s*(?:;|,|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)[0] || '';
    if (/\s+(?:&|x|×)\s+/i.test(firstRaw)) {
      const subParts = firstRaw
        .split(/\s+(?:&|x|×)\s+/i)
        .map((p) => normalizeMatchText(p))
        .filter(Boolean);
      if (subParts.length > 1 && subParts[0] && !primaryArtists.includes(subParts[0])) {
        primaryArtists.push(subParts[0]);
      }
    }
  }

  const allArtistsSet = new Set<string>(splitArtists);
  for (const part of cleanedArtistRaw.split(/\s*(?:;|,|&|\bx\b|×|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)) {
    const norm = normalizeMatchText(cleanArtistChannelSuffixes(part));
    if (norm) allArtistsSet.add(norm);
  }

  return {
    coreTitle,
    versionTags,
    specificQualifierTokens: analyzed.specificQualifierTokens,
    primaryArtists,
    allArtists: Array.from(allArtistsSet),
  };
}

function areVersionTagSetsIdentical(
  a: Set<ExtraImportVersionTag>,
  b: Set<ExtraImportVersionTag>
): boolean {
  if (a.size !== b.size) return false;
  for (const tag of a) {
    if (!b.has(tag)) return false;
  }
  return true;
}

/**
 * Evaluates a single YouTube Music candidate strictly against an imported track.
 *
 * ALL of the following must hold:
 *  1. Core title is EXACTLY identical after removing version tags (NO "contains" matching).
 *  2. Primary artist matches via exact normalized equality (NO substring/"contains" matching).
 *  3. Version tags are IDENTICAL (original stays original; slowed/sped_up/remix/mashup/live/acoustic/cover/etc. match).
 *  4. Duration is within <= 3 seconds whenever a target duration is provided.
 *
 * Among passing candidates, preferenceScore prefers official/original uploads (ATV > OMV > UGC,
 * official artist/Topic/VEVO channel, exact album match, closer duration).
 */
export function evaluateImportTrackMatch(
  target: ImportTrackQuery,
  candidate: Pick<Track, 'title' | 'artist' | 'album' | 'duration' | 'musicVideoType' | 'videoId'>,
  searchRankIndex = 0
): ImportMatchEvaluation {
  const targetId = analyzeImportTrackIdentity(target.title, target.artist);
  const candId = analyzeImportTrackIdentity(candidate.title, candidate.artist);

  if (!targetId.coreTitle || !candId.coreTitle) {
    return { accepted: false, preferenceScore: 0, reason: 'empty_core_title' };
  }

  // Gate 1: Exact core title equality after removing version tags (NEVER uses .includes / contains)
  if (candId.coreTitle !== targetId.coreTitle) {
    return {
      accepted: false,
      preferenceScore: 0,
      reason: `core_title_mismatch:${candId.coreTitle}!==${targetId.coreTitle}`,
    };
  }

  // Gate 2: Exact version tag parity (original stays original; variants must match identically)
  if (!areVersionTagSetsIdentical(targetId.versionTags, candId.versionTags)) {
    return {
      accepted: false,
      preferenceScore: 0,
      reason: `version_tags_mismatch:[${Array.from(candId.versionTags).join(',')}]!==[${Array.from(targetId.versionTags).join(',')}]`,
    };
  }

  // If both specify a remix/cover/live qualifier (e.g., "Tiesto Remix" vs "Kygo Remix"), require overlap
  if (
    targetId.versionTags.size > 0 &&
    targetId.specificQualifierTokens.length > 0 &&
    candId.specificQualifierTokens.length > 0
  ) {
    const hasSharedQualifier = targetId.specificQualifierTokens.some((tok) =>
      candId.specificQualifierTokens.includes(tok)
    );
    if (!hasSharedQualifier) {
      return {
        accepted: false,
        preferenceScore: 0,
        reason: 'version_qualifier_mismatch',
      };
    }
  }

  // Gate 3: Primary artist exact normalized match (NO substring / "contains" matching)
  if (targetId.primaryArtists.length === 0 || candId.allArtists.length === 0) {
    return { accepted: false, preferenceScore: 0, reason: 'missing_artist' };
  }

  const exactPrimaryPositionMatch = targetId.primaryArtists.some((tp) =>
    candId.primaryArtists.includes(tp)
  );
  const exactArtistCreditMatch =
    exactPrimaryPositionMatch ||
    targetId.primaryArtists.some((tp) => candId.allArtists.includes(tp));

  if (!exactArtistCreditMatch) {
    return {
      accepted: false,
      preferenceScore: 0,
      reason: `primary_artist_mismatch:${candId.primaryArtists[0] || ''}!==${targetId.primaryArtists[0] || ''}`,
    };
  }

  // Gate 4: Duration within <= 3 seconds when target duration is provided
  let durationDiff = 0;
  if (typeof target.duration === 'number' && Number.isFinite(target.duration) && target.duration > 0) {
    if (!candidate.duration || !Number.isFinite(candidate.duration) || candidate.duration <= 0) {
      return { accepted: false, preferenceScore: 0, reason: 'missing_candidate_duration' };
    }
    durationDiff = Math.abs(Math.round(candidate.duration) - Math.round(target.duration));
    if (durationDiff > MAX_DURATION_DIFF_SECONDS) {
      return {
        accepted: false,
        preferenceScore: 0,
        reason: `duration_mismatch:${durationDiff}s>${MAX_DURATION_DIFF_SECONDS}s`,
      };
    }
  }

  // Rank passing candidates to prefer official / original uploads
  let preferenceScore = 0;

  if (candidate.musicVideoType === 'ATV') {
    preferenceScore += 1000;
  } else if (candidate.musicVideoType === 'OMV') {
    preferenceScore += 450;
  }

  if (exactPrimaryPositionMatch) {
    preferenceScore += 220;
  }

  const rawCandArtist = String(candidate.artist || '');
  if (/(?:\s*-\s*topic\b|\bvevo\b|\bofficial\b)/i.test(rawCandArtist)) {
    preferenceScore += 120;
  }

  const targetAlbumNorm = normalizeMatchText(target.album || '');
  const candAlbumNorm = normalizeMatchText(candidate.album || '');
  if (targetAlbumNorm && candAlbumNorm && targetAlbumNorm === candAlbumNorm) {
    preferenceScore += 150;
  }

  if (typeof target.duration === 'number' && target.duration > 0) {
    preferenceScore += Math.max(0, 60 - durationDiff * 15);
  }

  preferenceScore += Math.max(0, 30 - searchRankIndex * 2);

  return {
    accepted: true,
    preferenceScore,
  };
}

function buildImportSearchQueries(target: ImportTrackQuery): string[] {
  const titleClean = String(target.title || '').trim();
  const primaryArtist =
    cleanArtistChannelSuffixes(target.artist)
      .split(/\s*(?:;|,)\s*/)[0]
      ?.trim() || target.artist.trim();

  const queries: string[] = [];
  const pushUnique = (q: string) => {
    const clean = q.replace(/\s+/g, ' ').trim().slice(0, 120);
    if (clean && !queries.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      queries.push(clean);
    }
  };

  pushUnique(`${titleClean} ${primaryArtist}`);

  const strippedTitle = stripNonVersionCreditsFromTitle(titleClean);
  if (strippedTitle && strippedTitle.toLowerCase() !== titleClean.toLowerCase()) {
    pushUnique(`${strippedTitle} ${primaryArtist}`);
  } else if (target.album && target.album.trim()) {
    pushUnique(`${titleClean} ${primaryArtist} ${target.album.trim()}`);
  }

  return queries.slice(0, 2);
}

/**
 * Matches a single imported track against YouTube Music via the existing
 * searchInnertubeSongs integration, accepting only candidates that pass every strict gate.
 */
export async function matchImportedTrackOnYouTubeMusic(
  target: ImportTrackQuery,
  searchFn: (query: string, limit?: number) => Promise<Track[]> = searchInnertubeSongs
): Promise<ImportTrackMatchResult> {
  const title = String(target.title || '').trim();
  const artist = String(target.artist || '').trim();
  if (!title || !artist) {
    return { matched: false, reason: 'invalid_query' };
  }

  const queries = buildImportSearchQueries({
    title,
    artist,
    album: target.album,
    duration: target.duration,
  });

  let bestTrack: Track | null = null;
  let bestScore = -1;
  let lastRejectionReason = 'no_candidates';
  const seenVideoIds = new Set<string>();

  for (let qIdx = 0; qIdx < queries.length; qIdx += 1) {
    const query = queries[qIdx];
    let candidates: Track[] = [];
    try {
      candidates = await searchFn(query, 10);
    } catch {
      lastRejectionReason = 'search_error';
      continue;
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const videoId = String(candidate.videoId || candidate.playbackRef || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
      if (seenVideoIds.has(videoId)) continue;
      seenVideoIds.add(videoId);

      const evaluation = evaluateImportTrackMatch(target, candidate, qIdx * 10 + i);
      if (evaluation.accepted && evaluation.preferenceScore > bestScore) {
        bestScore = evaluation.preferenceScore;
        bestTrack = candidate;
      } else if (!evaluation.accepted && evaluation.reason) {
        lastRejectionReason = evaluation.reason;
      }
    }

    // Stop early if we already found an official ATV recording on the primary query
    if (bestTrack && bestTrack.musicVideoType === 'ATV') {
      break;
    }
  }

  if (!bestTrack) {
    return {
      matched: false,
      reason: lastRejectionReason,
    };
  }

  const matchedVideoId = String(bestTrack.videoId || bestTrack.playbackRef || '').trim();
  return {
    matched: true,
    matchedVideoId,
    artwork: bestTrack.artwork || '',
    matchedDuration: bestTrack.duration > 0 ? Math.round(bestTrack.duration) : undefined,
    musicVideoType: bestTrack.musicVideoType,
    matchedTitle: bestTrack.title,
    matchedArtist: bestTrack.artist,
  };
}
