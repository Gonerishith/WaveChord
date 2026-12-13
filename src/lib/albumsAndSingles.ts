import { getBestArtworkCandidates, getBestArtworkUrl } from './audioMetadataExport';
import { filterHomeVideos, isMusicOnlyTrack } from './musicFilter';
import type { DiscoveryExpansionPayload, UserTasteProfile } from './recommendations';
import {
  extractPrimaryArtistName,
  normalizeArtistLookupKey,
  upgradeTopPickArtworkUrl,
  type ArtistEnrichmentRecord,
} from './topPicksCards';
import type {
  AlbumSummary,
  HomeFeedPayload,
  SpotifyLibrarySync,
  Track,
  YouTubeMusicLibrarySync,
} from '../types/music';

export type ReleaseCategory = 'album' | 'single' | 'ep';

export type AlbumsAndSinglesAction =
  | {
      kind: 'album';
      album: { title: string; artist: string; artwork?: string };
    }
  | {
      kind: 'play';
      track: Track;
    };

export interface AlbumsAndSinglesItem {
  id: string;
  title: string;
  artist: string;
  releaseType?: ReleaseCategory;
  metadataLine: string;
  artwork: string;
  fallbackUrls: string[];
  releaseYear?: string;
  language?: string;
  action: AlbumsAndSinglesAction;
}

export interface BuildAlbumsAndSinglesInput {
  homeFeed: HomeFeedPayload | null;
  expansion: DiscoveryExpansionPayload;
  artistEnrichments: Record<string, ArtistEnrichmentRecord>;
  tasteProfile: UserTasteProfile;
  savedAlbums: AlbumSummary[];
  ytMusicConnected: boolean;
  ytMusicLibrary: YouTubeMusicLibrarySync | null;
  spotifyConnected?: boolean;
  spotifyLibrary?: SpotifyLibrarySync | null;
  likedTracks: Track[];
  recentTracks: Track[];
  personalizedTrending: Track[];
  hideVideosFromHome?: boolean;
  limit?: number;
}

const PLACEHOLDER_ALBUM_TITLES = new Set([
  'single',
  'audius single',
  'unknown album',
  'unknown',
  'youtube music',
  'youtube',
  'soundcloud',
  'jamendo',
]);

const PLACEHOLDER_ARTISTS = new Set([
  'various artists',
  'unknown artist',
  'youtube music',
  'artist',
  'wavechord',
]);

const UNOFFICIAL_OR_SPAM_RELEASE_RE =
  /\b(karaoke|ringtone|8d audio|slowed\s*\+?\s*reverb|sped up|nightcore|instrumental tribute|made famous by|originally performed by|super\s*top\s*hits|top\s*hits\s*20\d\d|nonstop\s*hits)\b/i;

function cleanReleaseDisplayTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*[-–—]\s*(single|ep)\s*$/i, '')
    .replace(/\s*\((single|ep)\)\s*$/i, '')
    .replace(/\s*\[(single|ep)\]\s*$/i, '')
    .trim();
}

function normalizeReleaseTitleKey(rawTitle: string): string {
  return cleanReleaseDisplayTitle(rawTitle)
    .toLowerCase()
    .replace(/\s*\((deluxe|explicit|clean|remastered|special edition|expanded edition)[^)]*\)/gi, '')
    .replace(/\s*\[(deluxe|explicit|clean|remastered|special edition|expanded edition)[^\]]*\]/gi, '')
    .replace(/[^a-z0-9\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferReleaseType(opts: {
  recordType?: string;
  title?: string;
  trackCount?: number;
}): ReleaseCategory | undefined {
  const explicit = String(opts.recordType || '').trim().toLowerCase();
  if (explicit === 'album' || explicit === 'single' || explicit === 'ep') {
    return explicit;
  }

  const title = String(opts.title || '');
  if (/\s[-–—]\s*ep\b|\(ep\)|\[ep\]/i.test(title)) {
    return 'ep';
  }
  if (/\s[-–—]\s*single\b|\(single\)|\[single\]/i.test(title)) {
    return 'single';
  }

  if (typeof opts.trackCount === 'number' && Number.isFinite(opts.trackCount)) {
    if (opts.trackCount === 1) return 'single';
    if (opts.trackCount >= 7) return 'album';
  }

  return undefined;
}

export function formatReleaseMetadataLine(
  releaseType: ReleaseCategory | undefined,
  artist: string
): string {
  const cleanArtist = artist.trim() || 'Artist';
  if (releaseType === 'album') return `Album · ${cleanArtist}`;
  if (releaseType === 'single') return `Single · ${cleanArtist}`;
  if (releaseType === 'ep') return `EP · ${cleanArtist}`;
  return cleanArtist;
}

interface CandidateRelease {
  item: AlbumsAndSinglesItem;
  dedupeKey: string;
  primaryArtistKey: string;
  score: number;
}

function isValidReleaseArtwork(url?: string): boolean {
  const clean = (url || '').trim();
  if (!clean) return false;
  if (clean.startsWith('data:') || clean.startsWith('blob:') || clean.startsWith('http://') || clean.startsWith('https://')) {
    return true;
  }
  return false;
}

function scoreReleaseCandidate(opts: {
  title: string;
  artist: string;
  releaseType?: ReleaseCategory;
  releaseYear?: string;
  language?: string;
  provider?: string;
  baseWeight: number;
  tasteProfile: UserTasteProfile;
}): number {
  let score = opts.baseWeight;

  const primaryKey = normalizeArtistLookupKey(extractPrimaryArtistName(opts.artist));
  const fullArtistKey = normalizeArtistLookupKey(opts.artist);
  const artistAffinity =
    (primaryKey ? opts.tasteProfile.artistWeights.get(primaryKey) || 0 : 0) +
    (fullArtistKey && fullArtistKey !== primaryKey
      ? (opts.tasteProfile.artistWeights.get(fullArtistKey) || 0) * 0.5
      : 0);
  score += Math.min(48, artistAffinity * 1.45);

  if (opts.language) {
    const langKey = opts.language.trim().toLowerCase();
    score += Math.min(18, (opts.tasteProfile.languageWeights.get(langKey) || 0) * 1.1);
  }

  const yearNum = Number(String(opts.releaseYear || '').slice(0, 4));
  const currentYear = new Date().getFullYear();
  if (Number.isFinite(yearNum) && yearNum >= 1950) {
    if (yearNum >= currentYear - 1) score += 10;
    else if (yearNum >= currentYear - 3) score += 6;
    else if (yearNum >= currentYear - 8) score += 2;
  }

  // Prefer releases with verified metadata & official catalog sources
  if (opts.releaseType) score += 5;
  if (opts.provider === 'itunes' || opts.provider === 'deezer' || opts.provider === 'youtube' || opts.provider === 'spotify') {
    score += 4;
  }

  // Mild penalty for deluxe / instrumental / live alternate editions when original exists
  if (/\b(live|instrumental|karaoke|commentary|sped up|slowed)\b/i.test(opts.title)) {
    score -= 12;
  }

  return score;
}

export function buildAlbumsAndSinglesList(
  input: BuildAlbumsAndSinglesInput
): AlbumsAndSinglesItem[] {
  const {
    homeFeed,
    expansion,
    artistEnrichments,
    tasteProfile,
    savedAlbums,
    ytMusicConnected,
    ytMusicLibrary,
    spotifyConnected,
    spotifyLibrary,
    likedTracks,
    recentTracks,
    personalizedTrending,
    hideVideosFromHome = false,
    limit = 16,
  } = input;

  const byKey = new Map<string, CandidateRelease>();

  const registerAlbumCandidate = (
    album: AlbumSummary,
    baseWeight: number,
    fallbackArtworks: string[] = []
  ) => {
    const rawTitle = (album?.title || '').trim();
    const artist = (album?.artist || '').trim();
    if (!rawTitle || !artist) return;

    const lowerTitle = rawTitle.toLowerCase();
    const lowerArtist = artist.toLowerCase();
    if (PLACEHOLDER_ALBUM_TITLES.has(lowerTitle) || PLACEHOLDER_ARTISTS.has(lowerArtist)) return;
    if (UNOFFICIAL_OR_SPAM_RELEASE_RE.test(rawTitle) || UNOFFICIAL_OR_SPAM_RELEASE_RE.test(artist)) {
      return;
    }

    const upgradedArt = upgradeTopPickArtworkUrl(album.artwork);
    if (!isValidReleaseArtwork(upgradedArt)) return;

    const releaseType = inferReleaseType({
      recordType: album.recordType,
      title: rawTitle,
      trackCount: album.trackCount,
    });
    const displayTitle = cleanReleaseDisplayTitle(rawTitle) || rawTitle;
    const normTitle = normalizeReleaseTitleKey(rawTitle);
    const primaryArtist = extractPrimaryArtistName(artist) || artist;
    const primaryArtistKey = normalizeArtistLookupKey(primaryArtist);
    if (!normTitle || !primaryArtistKey) return;

    const dedupeKey = `${normTitle}::${primaryArtistKey}`;
    const score = scoreReleaseCandidate({
      title: rawTitle,
      artist,
      releaseType,
      releaseYear: album.releaseYear,
      language: album.language,
      provider: album.provider,
      baseWeight,
      tasteProfile,
    });

    const candidate: CandidateRelease = {
      dedupeKey,
      primaryArtistKey,
      score,
      item: {
        id: `as_${album.id || dedupeKey}`,
        title: displayTitle,
        artist,
        releaseType,
        metadataLine: formatReleaseMetadataLine(releaseType, artist),
        artwork: upgradedArt,
        fallbackUrls: Array.from(
          new Set([upgradedArt, album.artwork, ...fallbackArtworks].filter(Boolean))
        ),
        releaseYear: album.releaseYear,
        language: album.language,
        action: {
          kind: 'album',
          album: {
            title: displayTitle,
            artist,
            artwork: upgradedArt,
          },
        },
      },
    };

    const existing = byKey.get(dedupeKey);
    if (!existing) {
      byKey.set(dedupeKey, candidate);
      return;
    }

    // Prefer candidate with higher score, or merge missing releaseType without duplicating card
    if (candidate.score > existing.score) {
      const mergedType = candidate.item.releaseType || existing.item.releaseType;
      byKey.set(dedupeKey, {
        ...candidate,
        item: {
          ...candidate.item,
          releaseType: mergedType,
          metadataLine: formatReleaseMetadataLine(mergedType, candidate.item.artist),
        },
      });
    } else if (!existing.item.releaseType && candidate.item.releaseType) {
      existing.item.releaseType = candidate.item.releaseType;
      existing.item.metadataLine = formatReleaseMetadataLine(
        candidate.item.releaseType,
        existing.item.artist
      );
    }
  };

  const registerTrackAsRelease = (track: Track, baseWeight: number) => {
    if (!track?.id || !isMusicOnlyTrack(track, 'recommendation')) return;
    if (hideVideosFromHome && track.musicVideoType === 'OMV') return;

    const cleanTrackTitle = (track.title || '').trim();
    const rawAlbum = (track.album || '').trim();
    const artist = (track.artist || '').trim();
    if (!cleanTrackTitle || !artist) return;

    const bestArt = upgradeTopPickArtworkUrl(getBestArtworkUrl(track) || track.artwork);
    if (!isValidReleaseArtwork(bestArt)) return;
    const candidates = getBestArtworkCandidates(track).map((u) => upgradeTopPickArtworkUrl(u));

    const lowerAlbum = rawAlbum.toLowerCase();
    const hasDistinctNamedAlbum =
      Boolean(rawAlbum) &&
      !PLACEHOLDER_ALBUM_TITLES.has(lowerAlbum) &&
      !UNOFFICIAL_OR_SPAM_RELEASE_RE.test(rawAlbum);

    if (hasDistinctNamedAlbum) {
      const normalizedAlb = normalizeReleaseTitleKey(rawAlbum);
      const normalizedTrack = normalizeReleaseTitleKey(cleanTrackTitle);
      const explicitSingle =
        normalizedAlb === normalizedTrack ||
        /\s[-–—]\s*single\b|\(single\)/i.test(rawAlbum);
      const explicitEp = /\s[-–—]\s*ep\b|\(ep\)/i.test(rawAlbum);

      registerAlbumCandidate(
        {
          id: `tr_alb_${track.id}`,
          provider: track.provider,
          title: rawAlbum,
          artist,
          artwork: bestArt,
          releaseYear: track.releaseYear,
          language: track.language,
          recordType: explicitEp ? 'ep' : explicitSingle ? 'single' : undefined,
        },
        baseWeight,
        candidates
      );
    } else if (!UNOFFICIAL_OR_SPAM_RELEASE_RE.test(cleanTrackTitle) && !PLACEHOLDER_ARTISTS.has(artist.toLowerCase())) {
      // Genuine standalone track without album wrapper -> treat as playable Single
      const primaryArtist = extractPrimaryArtistName(artist) || artist;
      const primaryArtistKey = normalizeArtistLookupKey(primaryArtist);
      const normTitle = normalizeReleaseTitleKey(cleanTrackTitle);
      if (!normTitle || !primaryArtistKey) return;
      const dedupeKey = `${normTitle}::${primaryArtistKey}`;
      if (byKey.has(dedupeKey)) return;

      const score = scoreReleaseCandidate({
        title: cleanTrackTitle,
        artist,
        releaseType: 'single',
        releaseYear: track.releaseYear,
        language: track.language,
        provider: track.provider,
        baseWeight: baseWeight - 2,
        tasteProfile,
      });

      byKey.set(dedupeKey, {
        dedupeKey,
        primaryArtistKey,
        score,
        item: {
          id: `as_tr_${track.id}`,
          title: cleanTrackTitle,
          artist,
          releaseType: 'single',
          metadataLine: formatReleaseMetadataLine('single', artist),
          artwork: bestArt,
          fallbackUrls: candidates,
          releaseYear: track.releaseYear,
          language: track.language,
          action: { kind: 'play', track },
        },
      });
    }
  };

  // 1. User's saved albums & connected streaming account albums
  for (const alb of savedAlbums) registerAlbumCandidate(alb, 32);
  if (ytMusicConnected && ytMusicLibrary) {
    for (const alb of ytMusicLibrary.savedAlbums || []) registerAlbumCandidate(alb, 34);
  }
  if (spotifyConnected && spotifyLibrary) {
    for (const alb of spotifyLibrary.savedAlbums || []) registerAlbumCandidate(alb, 32);
  }

  // 2. Artist enrichments (real discography: albums, singles, EPs for user's top artists)
  for (const enriched of Object.values(artistEnrichments)) {
    if (enriched.latestRelease) registerAlbumCandidate(enriched.latestRelease, 28);
    for (const alb of (enriched.albums || []).slice(0, 3)) {
      registerAlbumCandidate(alb, 25);
    }
    for (const single of (enriched.singles || []).slice(0, 3)) {
      registerAlbumCandidate(single, 24);
    }
  }

  // 3. Personalized expansion albums from user's live taste seed queries
  for (const alb of expansion.albums || []) {
    registerAlbumCandidate(alb, 24);
  }

  // 4. Worldwide + regional home feed featured albums (iTunes, YTM, Saavn)
  for (const alb of homeFeed?.featuredAlbums || []) {
    registerAlbumCandidate(alb, 20);
  }

  // 5. Real listening history, liked tracks, YTM recommendations, and global trending tracks
  const safeLiked = filterHomeVideos(likedTracks, hideVideosFromHome).slice(0, 10);
  const safeRecent = filterHomeVideos(recentTracks, hideVideosFromHome).slice(0, 10);
  const safeTrending = filterHomeVideos(personalizedTrending, hideVideosFromHome).slice(0, 14);
  const ytExtraTracks =
    ytMusicConnected && ytMusicLibrary
      ? filterHomeVideos(
          [...(ytMusicLibrary.recommendations || []), ...(ytMusicLibrary.likedTracks || [])],
          hideVideosFromHome
        ).slice(0, 12)
      : [];

  for (const t of safeLiked) registerTrackAsRelease(t, 19);
  for (const t of safeRecent) registerTrackAsRelease(t, 17);
  for (const t of ytExtraTracks) registerTrackAsRelease(t, 18);
  for (const t of safeTrending) registerTrackAsRelease(t, 13);

  // Rank by composite score and enforce artist diversity (max 2 per primary artist)
  const ranked = Array.from(byKey.values()).sort((a, b) => b.score - a.score);
  const selected: CandidateRelease[] = [];
  const artistCount = new Map<string, number>();

  for (const entry of ranked) {
    const count = artistCount.get(entry.primaryArtistKey) || 0;
    if (count >= 2) continue;
    artistCount.set(entry.primaryArtistKey, count + 1);
    selected.push(entry);
    if (selected.length >= limit * 2) break;
  }

  // Balance mix across albums, singles/EPs, and languages in the top shelf
  const albumsAndUnspecified = selected.filter(
    (s) => s.item.releaseType === 'album' || !s.item.releaseType
  );
  const singlesAndEps = selected.filter(
    (s) => s.item.releaseType === 'single' || s.item.releaseType === 'ep'
  );

  const balanced: AlbumsAndSinglesItem[] = [];
  const usedIds = new Set<string>();
  const pushUnique = (entry?: CandidateRelease) => {
    if (!entry || usedIds.has(entry.item.id)) return;
    usedIds.add(entry.item.id);
    balanced.push(entry.item);
  };

  // Interleave singles/EPs and albums smoothly while respecting highest relevance at top
  let ai = 0;
  let si = 0;
  while (balanced.length < limit && (ai < albumsAndUnspecified.length || si < singlesAndEps.length)) {
    const nextAlb = albumsAndUnspecified[ai];
    const nextSingle = singlesAndEps[si];
    if (nextSingle && (!nextAlb || nextSingle.score >= nextAlb.score - 4)) {
      pushUnique(nextSingle);
      si++;
      if (balanced.length < limit && nextAlb) {
        pushUnique(nextAlb);
        ai++;
      }
    } else if (nextAlb) {
      pushUnique(nextAlb);
      ai++;
      if (balanced.length < limit && nextSingle) {
        pushUnique(nextSingle);
        si++;
      }
    }
  }

  return balanced.slice(0, limit);
}
