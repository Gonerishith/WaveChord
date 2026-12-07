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

export function extractRecordingVersions(text: string): Set<RecordingVersionTag> {
  const tags = new Set<RecordingVersionTag>();
  const lower = String(text || '').toLowerCase();

  if (/\b(remix|rmx|rework|refix|bootleg|flip|dubplate|vip\s+(?:mix|edit)|club\s+(?:mix|edit)|dj\s+(?:mix|edit)|extended\s+mix|dub\s+mix|dancehall\s+(?:refix|mix)|afro\s*(?:refix|mix)|techno|hardstyle|phonk|house\s+(?:mix|version)|chill\s+house|ambient\s+version|hypertechno|amapiano|electronic\s+mix|edm\s+version)\b/.test(lower)) {
    tags.add('remix');
  }
  if (/\b(mashup|mash\s*up|megamix)\b/.test(lower) || /\s+x\s+/.test(lower)) {
    tags.add('mashup');
  }
  if (/\b(slowed|slow\s+down|slow\s*\+\s*reverb|slowed\s+to\s+perfection|screwed|chopped|slowed\s+and\s+muffled)\b/.test(lower)) {
    tags.add('slowed');
  }
  if (/\b(reverb|reverbed|reverb\s+edition)\b/.test(lower)) {
    tags.add('reverb');
  }
  if (/\b(sped\s*up|speed\s*up|nightcore|tiktok\s+vers|tiktok\s+remix|edit\s+audio)\b/.test(lower)) {
    tags.add('sped_up');
  }
  if (/\b(live|concert|mtv\s+unplugged|tour\s+version|session)\b/.test(lower)) {
    tags.add('live');
  }
  if (/\b(acoustic|unplugged|stripped|piano\s+version)\b/.test(lower)) {
    tags.add('acoustic');
  }
  if (/\b(instrumental|type\s+beat|free\s+beat|bgm|background\s+score|beat\s+only|minus\s+one)\b/.test(lower)) {
    tags.add('instrumental');
  }
  if (/\b(karaoke|sing\s+along)\b/.test(lower)) {
    tags.add('karaoke');
  }
  if (/\b(cover|tribute|reprise|parody|performed\s+by|originally\s+performed|in\s+the\s+style\s+of|made\s+famous\s+by|piano\s+tribute|lullaby)\b/.test(lower)) {
    tags.add('cover');
  }
  if (/\b(lofi|lo-fi|lo\s+fi|chillhop)\b/.test(lower)) {
    tags.add('lofi');
  }
  if (/\b(8d|3d\s+audio|spatial\s+8d|16d)\b/.test(lower)) {
    tags.add('8d');
  }
  if (/\b(ringtone|notification\s+tone)\b/.test(lower)) {
    tags.add('ringtone');
  }
  if (/\b(teaser|trailer|promo|glimpse|snippet|dialogue|lyrical\s+promo|whatsapp\s+status)\b/.test(lower)) {
    tags.add('teaser');
  }
  if (/\b(remaster|remastered)\b/.test(lower)) {
    tags.add('remaster');
  }
  if (/\b(ost|original\s+soundtrack|original\s+motion\s+picture|soundtrack|from\s+["'])\b/.test(lower)) {
    tags.add('soundtrack');
  }

  return tags;
}

export function extractCoreTrackTitle(rawTitle: string): string {
  const cleaned = String(rawTitle || '')
    .replace(/\s*\(from\s+["']?[^)"']+["']?\)/gi, '')
    .replace(/\s*-\s*from\s+["']?[^"']+["']?$/gi, '')
    .replace(/\s*\((?:official\s+)?(?:audio|music\s+video|video|lyric\s+video|lyrics|visualizer|hd|4k|explicit|clean|single\s+version|album\s+version|radio\s+edit|remastered(?:\s+\d{4})?)\)/gi, '')
    .replace(/\s*\[(?:official\s+)?(?:audio|music\s+video|video|lyric\s+video|lyrics|visualizer|hd|4k|explicit|clean)\]/gi, '')
    .replace(/\s*\((?:feat\.?|ft\.?|featuring)\s+[^)]+\)/gi, '')
    .replace(/\s*\[(?:feat\.?|ft\.?|featuring)\s+[^\]]+\]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/gi, '')
    .trim();

  return normalizeMatchText(cleaned);
}

export function extractArtistTokens(rawArtist: string): string[] {
  const norm = normalizeMatchText(rawArtist)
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
    } else if (t.length >= 4 && Array.from(setB).some((bt) => bt.startsWith(t) || t.startsWith(bt))) {
      hits += 0.7;
    }
  }
  return hits / Math.max(aTokens.length, 1);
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

export function evaluateTrackMatch(
  target: MatchTarget,
  candidate: MatchCandidate
): TrackMatchEvaluation {
  const matchedBy: string[] = [];
  let score = 0;

  // 1. Exact ISRC verification (strongest signal for original recordings)
  const targetIsrc = target.isrc?.trim().toUpperCase();
  const candIsrc = candidate.isrc?.trim().toUpperCase();
  const hasIsrcMatch = Boolean(targetIsrc && candIsrc && targetIsrc === candIsrc);
  if (hasIsrcMatch) {
    score += 48;
    matchedBy.push('isrc');
  }

  // 2. Version / recording integrity check
  const targetTags = extractRecordingVersions(`${target.title} ${target.album || ''}`);
  const candTags = extractRecordingVersions(`${candidate.title} ${candidate.album || ''} ${candidate.artist}`);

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

  // Reject clear mismatches when original recording is requested
  const hardDisqualifiers: RecordingVersionTag[] = ['karaoke', 'cover', 'ringtone', 'teaser', '8d'];
  for (const bad of hardDisqualifiers) {
    if (unwantedTags.includes(bad) && !hasIsrcMatch) {
      return {
        score: -100,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy,
        rejectedReason: `Rejected ${bad} version when original recording was requested`,
      };
    }
  }

  // Also reject remix/slowed/mashup/lofi/sped_up substitution for original songs
  const variantDisqualifiers: RecordingVersionTag[] = ['remix', 'mashup', 'slowed', 'sped_up', 'lofi', 'instrumental'];
  const badVariants = variantDisqualifiers.filter((t) => unwantedTags.includes(t));
  if (badVariants.length > 0 && !hasIsrcMatch) {
    return {
      score: -80,
      confidence: 0,
      accepted: false,
      isExactVersionMatch: false,
      matchedBy,
      rejectedReason: `Rejected ${badVariants.join('/')} variant when original was requested`,
    };
  }

  // If user specifically wants slowed+reverb or mashup, ensure candidate matches that intent
  if (targetTags.has('slowed') && !candTags.has('slowed')) {
    score -= 40;
  }
  if (targetTags.has('mashup') && !candTags.has('mashup')) {
    score -= 35;
  }
  if (targetTags.has('remix') && !candTags.has('remix')) {
    score -= 22;
  }
  if (unwantedTags.includes('live') || unwantedTags.includes('acoustic')) {
    score -= 35;
  }

  const isExactVersionMatch = unwantedTags.length === 0 && missingRequiredTags.length === 0;
  if (isExactVersionMatch) {
    score += 12;
    matchedBy.push('version');
  }

  // 3. Title matching
  const targetTitleFull = normalizeMatchText(target.title);
  const candTitleFull = normalizeMatchText(candidate.title);
  const targetTitleCore = extractCoreTrackTitle(target.title);
  const candTitleCore = extractCoreTrackTitle(candidate.title);

  const targetTitleTokens = targetTitleCore.split(' ').filter((w) => w.length >= 2);
  const candTitleTokens = candTitleCore.split(' ').filter((w) => w.length >= 2);
  const titleOverlap = tokenOverlapRatio(targetTitleTokens, candTitleTokens);
  const reverseTitleOverlap = tokenOverlapRatio(candTitleTokens, targetTitleTokens);

  if (targetTitleFull && candTitleFull === targetTitleFull) {
    score += 55;
    matchedBy.push('exact_title');
  } else if (targetTitleCore && candTitleCore === targetTitleCore) {
    score += 50;
    matchedBy.push('core_title');
  } else if (
    targetTitleCore.length >= 3 &&
    (candTitleCore.includes(targetTitleCore) || targetTitleCore.includes(candTitleCore))
  ) {
    score += 36;
    matchedBy.push('partial_title');
  } else if (titleOverlap >= 0.75 && reverseTitleOverlap >= 0.5) {
    score += Math.round(32 * titleOverlap);
    matchedBy.push('title_tokens');
  } else if (titleOverlap >= 0.5) {
    score += Math.round(18 * titleOverlap);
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
  const targetArtistNorm = normalizeMatchText(target.artist);
  const candArtistNorm = normalizeMatchText(candidate.artist);
  const targetArtistTokens = extractArtistTokens(target.artist);
  const candArtistTokens = extractArtistTokens(candidate.artist);
  const artistOverlap = tokenOverlapRatio(targetArtistTokens, candArtistTokens);
  const artistPrecision = tokenOverlapRatio(candArtistTokens, targetArtistTokens);

  const targetPrimaryNorm = normalizeMatchText(target.artist.split(/[,&]/)[0] || '');
  const candPrimaryNorm = normalizeMatchText(candidate.artist.split(/[,&]/)[0] || '');
  const targetHasCandPrimary = Boolean(candPrimaryNorm && targetArtistNorm.includes(candPrimaryNorm));
  const candHasTargetPrimary = Boolean(targetPrimaryNorm && candArtistNorm.includes(targetPrimaryNorm));
  const candHasTargetArtist = Boolean(targetArtistNorm && candArtistNorm.includes(targetArtistNorm));
  const targetHasCandArtist = Boolean(candArtistNorm && targetArtistNorm.includes(candArtistNorm));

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

  const candTitleNorm = normalizeMatchText(candidate.title);
  const candAlbumNorm = normalizeMatchText(candidate.album || '');

  const isSoundtrack =
    targetTags.has('soundtrack') ||
    Boolean(target.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i)) ||
    Boolean(candidate.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i)) ||
    Boolean(candidate.album?.match(/soundtrack|ost|part\s+\d+|from\s+/i));

  const targetArtistInAlbumOrTitle =
    Boolean(targetArtistNorm && targetArtistNorm.length >= 3 && (candAlbumNorm.includes(targetArtistNorm) || candTitleNorm.includes(targetArtistNorm)));

  const hasUnrequestedExtraArtists =
    !hasIsrcMatch &&
    !candHasTargetArtist &&
    !candHasTargetPrimary &&
    !targetHasCandPrimary &&
    !targetArtistInAlbumOrTitle &&
    targetArtistTokens.length > 0 &&
    candArtistTokens.length >= targetArtistTokens.length + 2 &&
    artistPrecision < 0.55;

  if (targetArtistNorm && candArtistNorm === targetArtistNorm) {
    score += 40;
    matchedBy.push('exact_artist');
  } else if (targetArtistNorm && (candHasTargetArtist || targetHasCandArtist)) {
    if (candIntroducesExtraArtists) {
      score += 8;
    } else {
      score += 32;
      matchedBy.push('artist_match');
    }
  } else if (candHasTargetPrimary || targetHasCandPrimary) {
    if (candIntroducesExtraArtists) {
      score += 4;
    } else {
      score += 28;
      matchedBy.push('primary_artist_match');
    }
  } else if (artistOverlap >= 0.5 && !hasUnrequestedExtraArtists) {
    score += Math.round(28 * artistOverlap);
    matchedBy.push('artist_tokens');
  } else if (targetArtistInAlbumOrTitle && (isSoundtrack || targetTitleCore.length >= 3)) {
    score += 32;
    matchedBy.push('soundtrack_album_artist');
  } else if (hasUnrequestedExtraArtists) {
    if (artistOverlap === 0 && !hasIsrcMatch) {
      return {
        score: -65,
        confidence: 0,
        accepted: false,
        isExactVersionMatch,
        matchedBy,
        rejectedReason: 'Artist does not match target recording',
      };
    }
    score -= 35;
  } else if (artistOverlap > 0) {
    score += Math.round(14 * artistOverlap);
  } else if (!hasIsrcMatch) {
    const targetArtistInCandTitle =
      Boolean(targetArtistNorm && targetArtistNorm.length >= 3 && candTitleNorm.includes(targetArtistNorm)) ||
      Boolean(targetPrimaryNorm && targetPrimaryNorm.length >= 3 && candTitleNorm.includes(targetPrimaryNorm)) ||
      (targetArtistTokens.length > 0 && targetArtistTokens.every((t) => candTitleNorm.includes(t)));

    const targetTitleInCandTitle =
      Boolean(targetTitleCore && targetTitleCore.length >= 3 && candTitleNorm.includes(targetTitleCore)) ||
      Boolean(targetTitleFull && targetTitleFull.length >= 3 && candTitleNorm.includes(targetTitleFull));

    if (targetArtistInCandTitle && targetTitleInCandTitle) {
      score += 32;
      matchedBy.push('artist_in_title');
    } else {
      const isEponymousSingle = Boolean(
        targetTitleCore &&
          target.album &&
          normalizeMatchText(target.album) === targetTitleCore
      );

      // Album matching alone cannot substitute for completely different artists on non-soundtrack albums or eponymous singles
      const albumMatches =
        !isEponymousSingle &&
        ((isSoundtrack &&
          targetArtistNorm &&
          candidate.album &&
          normalizeMatchText(candidate.album).includes(targetArtistNorm)) ||
          (target.album &&
            candidate.album &&
            normalizeMatchText(candidate.album).includes(normalizeMatchText(target.album)) &&
            (artistOverlap > 0 || isSoundtrack)));

      if (!albumMatches) {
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
    const diff = Math.abs(tDur - cDur);
    if ((candIntroducesExtraArtists || hasUnrequestedExtraArtists) && diff > 8 && !hasIsrcMatch) {
      return {
        score: -85,
        confidence: 0,
        accepted: false,
        isExactVersionMatch,
        matchedBy,
        rejectedReason: 'Unverified extra collaborator upload with mismatched duration',
      };
    }
    if (diff <= 4) {
      score += 16;
      matchedBy.push('duration_exact');
    } else if (diff <= 10) {
      score += 8;
      matchedBy.push('duration_close');
    } else if (diff <= 16) {
      score -= 8;
    } else if (!hasIsrcMatch) {
      return {
        score: -85,
        confidence: 0,
        accepted: false,
        isExactVersionMatch: false,
        matchedBy,
        rejectedReason: `Duration difference (${diff}s) exceeds authentic master tolerance`,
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
