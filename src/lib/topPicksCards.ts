import { getBestArtworkCandidates, getBestArtworkUrl } from './audioMetadataExport';
import { filterHomeVideos, isMusicOnlyTrack } from './musicFilter';
import type { UserTasteProfile, TopPickItem, DiscoveryExpansionPayload } from './recommendations';
import { upgradeArtistOrAlbumArtworkUrl } from './replayStats';
import type {
  AlbumSummary,
  ArtistSummary,
  ExploreCategory,
  HomeFeedPayload,
  Track,
} from '../types/music';

export interface ArtistEnrichmentRecord {
  name: string;
  artwork?: string;
  followerCount?: number;
  genre?: string;
  relatedArtists: ArtistSummary[];
  tracks: Track[];
  latestRelease?: AlbumSummary | null;
  albums?: AlbumSummary[];
  singles?: AlbumSummary[];
}

export interface SimilarArtistCircle {
  name: string;
  artwork: string;
}

export type TopPickCardAction =
  | { kind: 'play'; track: Track; queue: Track[] }
  | { kind: 'album'; album: { title: string; artist: string; artwork?: string } }
  | { kind: 'artist'; artist: { name: string; artwork?: string } }
  | { kind: 'category'; category: ExploreCategory };

export type TopPickCardModel =
  | {
      id: string;
      cardType: 'release';
      eyebrow: string;
      title: string;
      subtitle?: string;
      artwork: string;
      fallbackUrls: string[];
      action: TopPickCardAction;
    }
  | {
      id: string;
      cardType: 'artist';
      eyebrow: string;
      title: string;
      subtitle?: string;
      artwork: string;
      fallbackUrls: string[];
      action: TopPickCardAction;
    }
  | {
      id: string;
      cardType: 'similar_artists';
      eyebrow: string;
      title: string;
      subtitle?: string;
      theme: 'green' | 'teal';
      portraits: SimilarArtistCircle[];
      action: TopPickCardAction;
    }
  | {
      id: string;
      cardType: 'station';
      eyebrow: string;
      title: string;
      subtitle?: string;
      theme: 'rose_orange' | 'indigo_teal';
      action: TopPickCardAction;
    }
  | {
      id: string;
      cardType: 'mood';
      eyebrow: string;
      title: string;
      subtitle?: string;
      accentBg: string;
      action: TopPickCardAction;
    };

const MOOD_CONCISE_DESCRIPTORS: Record<string, string> = {
  focus: 'Steady music to keep you in the zone.',
  chill: 'Laid-back tracks to help you unwind.',
  energize: 'Upbeat momentum to lift your day.',
  'feel-good': 'Bright favorites for an instant lift.',
  workout: 'High-energy rhythms to keep you moving.',
  commute: 'Easy listening for the road ahead.',
  party: 'Dance-floor favorites turned up.',
  romance: 'Warm melodies and heartfelt tracks.',
  sad: 'Reflective songs for quieter moments.',
  sleep: 'Soft ambient soundscapes to rest.',
  gaming: 'Driving beats to lock into play.',
  family: 'Warm sing-alongs for everyone.',
  monsoon: 'Rainy-day favorites and soothing melodies.',
};

const MOOD_GRAPHIC_COLORS: Record<string, string> = {
  focus: '#F57A00',
  workout: '#EA6B07',
  energize: '#D97706',
  chill: '#2563EB',
  'feel-good': '#16A34A',
  party: '#9333EA',
  romance: '#DC2626',
  sleep: '#4F46E5',
};

export function normalizeArtistLookupKey(name?: string | null): string {
  return (name || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPrimaryArtistName(artistStr?: string | null): string {
  const clean = String(artistStr || '').trim();
  if (!clean) return '';
  return clean.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() || clean;
}

export function upgradeTopPickArtworkUrl(url?: string | null): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  const upgradedGoogle = upgradeArtistOrAlbumArtworkUrl(clean);
  // Upgrade JioSaavn 150x150 / 50x50 thumbnails to 500x500 when present
  if (/saavncdn\.com/i.test(upgradedGoogle)) {
    return upgradedGoogle.replace(/-\d{2,3}x\d{2,3}(\.(?:jpg|jpeg|png|webp))$/i, '-500x500$1');
  }
  // Upgrade iTunes / Apple Music artwork thumbnails cleanly
  if (/mzstatic\.com/i.test(upgradedGoogle)) {
    return upgradedGoogle.replace(/\/\d{2,4}x\d{2,4}bb\.(jpg|png|webp)/i, '/1000x1000bb.$1');
  }
  return upgradedGoogle;
}

export function formatCompactListeners(count?: number): string | undefined {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) return undefined;
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M listeners`;
  }
  if (count >= 1_000) {
    return `${Math.round(count / 1_000)}K listeners`;
  }
  return `${Math.round(count)} listeners`;
}

function cleanValidYear(year?: string): string | undefined {
  const match = String(year || '').match(/\b(19\d{2}|20\d{2})\b/);
  return match ? match[1] : undefined;
}

function deduplicateTrackList(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

function filterValidMusicQueue(tracks: Track[], hideVideos: boolean): Track[] {
  const musicOnly = deduplicateTrackList(tracks).filter((t) =>
    isMusicOnlyTrack(t, 'recommendation')
  );
  return filterHomeVideos(musicOnly, hideVideos);
}

function buildTrackReleaseCard(
  track: Track,
  queue: Track[]
): TopPickCardModel | null {
  const artwork = upgradeTopPickArtworkUrl(getBestArtworkUrl(track) || track.artwork);
  if (!artwork) return null;
  const primaryArtist = extractPrimaryArtistName(track.artist) || 'WaveChord';
  const year = cleanValidYear(track.releaseYear);
  const currentYear = new Date().getFullYear();
  const isRecentRelease = Boolean(year && Number(year) >= currentYear - 1);

  const eyebrow = isRecentRelease
    ? `New from ${primaryArtist}`
    : `Top pick from ${primaryArtist}`;

  let subtitle: string | undefined;
  if (year) {
    subtitle = `Single · ${year}`;
  } else if (track.album && track.album.toLowerCase() !== track.title.toLowerCase()) {
    subtitle = track.album;
  } else if (track.genre) {
    subtitle = track.genre;
  }

  return {
    id: `pick-release-tr-${track.id}`,
    cardType: 'release',
    eyebrow,
    title: track.title,
    subtitle,
    artwork,
    fallbackUrls: getBestArtworkCandidates(track).map((u) => upgradeTopPickArtworkUrl(u)),
    action: {
      kind: 'play',
      track,
      queue: queue.length > 0 ? queue : [track],
    },
  };
}

function buildAlbumReleaseCard(album: AlbumSummary): TopPickCardModel | null {
  const artwork = upgradeTopPickArtworkUrl(album.artwork);
  if (!artwork) return null;
  const primaryArtist = extractPrimaryArtistName(album.artist) || 'WaveChord';
  const year = cleanValidYear(album.releaseYear);
  const currentYear = new Date().getFullYear();
  const isRecent = Boolean(year && Number(year) >= currentYear - 1);
  const kindLabel = album.trackCount === 1 ? 'Single' : 'Album';

  const metaParts: string[] = [];
  if (year) {
    metaParts.push(kindLabel, year);
  } else if (album.trackCount && album.trackCount > 1) {
    metaParts.push(kindLabel, `${album.trackCount} songs`);
  }

  return {
    id: `pick-release-alb-${album.id}`,
    cardType: 'release',
    eyebrow: isRecent ? `New from ${primaryArtist}` : `Album by ${primaryArtist}`,
    title: album.title,
    subtitle: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
    artwork,
    fallbackUrls: [artwork],
    action: {
      kind: 'album',
      album: {
        title: album.title,
        artist: album.artist,
        artwork,
      },
    },
  };
}

export interface BuildTopPicksCardsInput {
  userFirstName?: string;
  topPicks: TopPickItem[];
  homeFeed: HomeFeedPayload | null;
  personalizedTrending: Track[];
  recentTracks: Track[];
  likedTracks: Track[];
  favoriteArtists: ArtistSummary[];
  exploreCategories: ExploreCategory[];
  tasteProfile: UserTasteProfile;
  expansion: DiscoveryExpansionPayload;
  artistEnrichments: Record<string, ArtistEnrichmentRecord>;
  hideVideosFromHome: boolean;
}

export function buildTopPicksCards(input: BuildTopPicksCardsInput): TopPickCardModel[] {
  const {
    userFirstName,
    topPicks,
    homeFeed,
    personalizedTrending,
    recentTracks,
    likedTracks,
    favoriteArtists,
    exploreCategories,
    tasteProfile,
    expansion,
    artistEnrichments,
    hideVideosFromHome,
  } = input;

  // 1. Gather clean music pools respecting hideVideosFromHome
  const trendingQueue = filterValidMusicQueue(
    [
      ...personalizedTrending,
      ...(homeFeed?.recommended || []),
      ...expansion.tracks,
      ...(homeFeed?.discoverNew || []),
    ],
    hideVideosFromHome
  );

  const personalStationQueue = filterValidMusicQueue(
    [
      ...personalizedTrending,
      ...likedTracks,
      ...recentTracks,
      ...(homeFeed?.recommended || []),
    ],
    hideVideosFromHome
  );

  const discoveryStationQueue = filterValidMusicQueue(
    [
      ...(homeFeed?.discoverNew || []),
      ...expansion.tracks,
      ...personalizedTrending.filter((t) => !tasteProfile.recentIds.has(t.id)),
    ],
    hideVideosFromHome
  );

  // 2. Collect candidate releases (tracks + albums)
  const releaseCards: TopPickCardModel[] = [];
  const usedReleaseKeys = new Set<string>();

  for (const item of topPicks) {
    if (item.kind === 'track') {
      if (hideVideosFromHome && item.track.musicVideoType === 'OMV') continue;
      const key = `tr:${item.track.id}`;
      if (usedReleaseKeys.has(key)) continue;
      const card = buildTrackReleaseCard(item.track, trendingQueue);
      if (card) {
        usedReleaseKeys.add(key);
        releaseCards.push(card);
      }
    } else if (item.kind === 'album') {
      const key = `alb:${item.album.id}`;
      if (usedReleaseKeys.has(key)) continue;
      const card = buildAlbumReleaseCard(item.album);
      if (card) {
        usedReleaseKeys.add(key);
        releaseCards.push(card);
      }
    }
  }

  for (const t of [...(homeFeed?.discoverNew || []), ...trendingQueue]) {
    if (releaseCards.length >= 3) break;
    const key = `tr:${t.id}`;
    if (usedReleaseKeys.has(key)) continue;
    const card = buildTrackReleaseCard(t, trendingQueue);
    if (card) {
      usedReleaseKeys.add(key);
      releaseCards.push(card);
    }
  }

  for (const alb of [...expansion.albums, ...(homeFeed?.featuredAlbums || [])]) {
    if (releaseCards.length >= 4) break;
    const key = `alb:${alb.id}`;
    if (usedReleaseKeys.has(key)) continue;
    const card = buildAlbumReleaseCard(alb);
    if (card) {
      usedReleaseKeys.add(key);
      releaseCards.push(card);
    }
  }

  // 3. Collect real artists merged with /api/artist enrichments
  const artistRegistry = new Map<string, ArtistSummary>();
  const registerArtist = (a?: ArtistSummary | null) => {
    if (!a?.name) return;
    const key = normalizeArtistLookupKey(a.name);
    if (!key) return;
    const prev = artistRegistry.get(key);
    const enriched = artistEnrichments[key];
    artistRegistry.set(key, {
      id: prev?.id || a.id,
      provider: prev?.provider || a.provider,
      name: enriched?.name || prev?.name || a.name,
      artwork: upgradeTopPickArtworkUrl(enriched?.artwork || a.artwork || prev?.artwork || ''),
      genre: enriched?.genre || prev?.genre || a.genre,
      followerCount: enriched?.followerCount || prev?.followerCount || a.followerCount,
    });
  };

  for (const item of topPicks) {
    if (item.kind === 'artist') registerArtist(item.artist);
  }
  for (const a of favoriteArtists) registerArtist(a);
  for (const a of expansion.artists) registerArtist(a);
  for (const a of homeFeed?.popularArtists || []) registerArtist(a);
  for (const enriched of Object.values(artistEnrichments)) {
    registerArtist({
      id: `enr_${normalizeArtistLookupKey(enriched.name)}`,
      provider: 'saavn',
      name: enriched.name,
      artwork: enriched.artwork || '',
      genre: enriched.genre,
      followerCount: enriched.followerCount,
    });
  }

  // Prioritize artists aligned with user's taste profile, then popular catalog artists with artwork
  const orderedArtistCandidates: ArtistSummary[] = [];
  const seenArtists = new Set<string>();
  const pushArtistCandidate = (nameOrSummary?: string | ArtistSummary | null) => {
    const key =
      typeof nameOrSummary === 'string'
        ? normalizeArtistLookupKey(nameOrSummary)
        : normalizeArtistLookupKey(nameOrSummary?.name);
    if (!key || seenArtists.has(key)) return;
    const record = artistRegistry.get(key);
    if (record && record.artwork) {
      seenArtists.add(key);
      orderedArtistCandidates.push(record);
    }
  };

  for (const topName of tasteProfile.topArtists) pushArtistCandidate(topName);
  for (const item of topPicks) {
    if (item.kind === 'artist') pushArtistCandidate(item.artist);
  }
  for (const a of artistRegistry.values()) pushArtistCandidate(a);

  // Build Similar Artists Card(s)
  const buildSimilarArtistsCard = (
    anchor: ArtistSummary,
    theme: 'green' | 'teal'
  ): TopPickCardModel | null => {
    const anchorKey = normalizeArtistLookupKey(anchor.name);
    const enriched = artistEnrichments[anchorKey];
    const portraits: SimilarArtistCircle[] = [];
    const usedPortraits = new Set<string>();

    const pushPortrait = (name: string, artwork?: string) => {
      const cleanArt = upgradeTopPickArtworkUrl(artwork);
      const k = normalizeArtistLookupKey(name);
      if (!k || !cleanArt || usedPortraits.has(k)) return;
      usedPortraits.add(k);
      portraits.push({ name, artwork: cleanArt });
    };

    pushPortrait(anchor.name, enriched?.artwork || anchor.artwork);

    for (const rel of enriched?.relatedArtists || []) {
      if (portraits.length >= 3) break;
      pushPortrait(rel.name, rel.artwork);
    }

    for (const peer of orderedArtistCandidates) {
      if (portraits.length >= 3) break;
      pushPortrait(peer.name, peer.artwork);
    }

    if (portraits.length < 2) return null;

    // Collect real playable tracks by anchor & similar artists
    const relatedNames = new Set(portraits.map((p) => normalizeArtistLookupKey(p.name)));
    const matchingTracks = filterValidMusicQueue(
      [
        ...(enriched?.tracks || []),
        ...trendingQueue.filter((t) => {
          const primaryKey = normalizeArtistLookupKey(extractPrimaryArtistName(t.artist));
          return relatedNames.has(primaryKey);
        }),
      ],
      hideVideosFromHome
    );

    const action: TopPickCardAction =
      matchingTracks.length > 0
        ? { kind: 'play', track: matchingTracks[0], queue: matchingTracks.slice(0, 18) }
        : { kind: 'artist', artist: { name: anchor.name, artwork: anchor.artwork } };

    return {
      id: `pick-similar-${anchorKey}-${theme}`,
      cardType: 'similar_artists',
      eyebrow: `Featuring ${anchor.name}`,
      title: `${anchor.name} & Similar Artists`,
      theme,
      portraits,
      action,
    };
  };

  const similarArtistsCard1 = orderedArtistCandidates[0]
    ? buildSimilarArtistsCard(orderedArtistCandidates[0], 'green')
    : null;
  const similarArtistsCard2 = orderedArtistCandidates[1]
    ? buildSimilarArtistsCard(orderedArtistCandidates[1], 'teal')
    : null;

  // Build Featured Artist Card (prefer a distinct artist from Similar Card 1 if available)
  const featuredArtistTarget =
    orderedArtistCandidates[2] || orderedArtistCandidates[1] || orderedArtistCandidates[0] || null;

  const featuredArtistCard: TopPickCardModel | null = featuredArtistTarget
    ? {
        id: `pick-artist-${normalizeArtistLookupKey(featuredArtistTarget.name)}`,
        cardType: 'artist',
        eyebrow: `Featuring ${featuredArtistTarget.name}`,
        title: featuredArtistTarget.name,
        subtitle:
          formatCompactListeners(featuredArtistTarget.followerCount) ||
          featuredArtistTarget.genre ||
          undefined,
        artwork: featuredArtistTarget.artwork,
        fallbackUrls: [featuredArtistTarget.artwork],
        action: {
          kind: 'artist',
          artist: {
            name: featuredArtistTarget.name,
            artwork: featuredArtistTarget.artwork,
          },
        },
      }
    : null;

  // Build Station Cards
  const cleanFirstName = (userFirstName || '').trim();
  const personalStationCard: TopPickCardModel | null =
    personalStationQueue.length > 0
      ? {
          id: 'pick-station-personal',
          cardType: 'station',
          eyebrow: 'Made for You',
          title: cleanFirstName ? `${cleanFirstName}'s Station` : 'Your Station',
          theme: 'rose_orange',
          action: {
            kind: 'play',
            track: personalStationQueue[0],
            queue: personalStationQueue.slice(0, 24),
          },
        }
      : null;

  const discoveryStationCard: TopPickCardModel | null =
    discoveryStationQueue.length > 0
      ? {
          id: 'pick-station-discovery',
          cardType: 'station',
          eyebrow: 'Made for You',
          title: 'Discovery Station',
          theme: 'indigo_teal',
          action: {
            kind: 'play',
            track: discoveryStationQueue[0],
            queue: discoveryStationQueue.slice(0, 24),
          },
        }
      : null;

  // Build Mood for You Card (anchored on real Focus or primary mood ExploreCategory)
  const moodCategories = exploreCategories.filter((c) => c.kind === 'mood');
  const preferredMoodCategory =
    moodCategories.find((c) => c.id === 'focus' || c.title.toLowerCase() === 'focus') ||
    moodCategories[0] ||
    null;

  const moodCard: TopPickCardModel | null = preferredMoodCategory
    ? {
        id: `pick-mood-${preferredMoodCategory.id}`,
        cardType: 'mood',
        eyebrow: 'Mood for You',
        title: preferredMoodCategory.title,
        subtitle: MOOD_CONCISE_DESCRIPTORS[preferredMoodCategory.id.toLowerCase()],
        accentBg:
          MOOD_GRAPHIC_COLORS[preferredMoodCategory.id.toLowerCase()] ||
          preferredMoodCategory.color ||
          '#F57A00',
        action: {
          kind: 'category',
          category: preferredMoodCategory,
        },
      }
    : null;

  // 4. Assemble cards in balanced visual rhythm matching reference screenshots
  const finalCards: TopPickCardModel[] = [];
  const pushCard = (card: TopPickCardModel | null | undefined) => {
    if (!card || finalCards.some((c) => c.id === card.id)) return;
    finalCards.push(card);
  };

  pushCard(releaseCards[0]);
  pushCard(similarArtistsCard1);
  pushCard(personalStationCard);
  pushCard(discoveryStationCard);
  pushCard(moodCard);
  pushCard(featuredArtistCard);
  pushCard(similarArtistsCard2);
  pushCard(releaseCards[1]);

  return finalCards.slice(0, 8);
}

/**
 * Picks up to 3 primary artist names whose `/api/artist` portrait + related artists
 * will power Featured Artist and Similar Artists Top Pick cards.
 */
export function selectTopPickArtistSeeds(params: {
  tasteProfile: UserTasteProfile;
  topPicks: TopPickItem[];
  favoriteArtists: ArtistSummary[];
  expansion: DiscoveryExpansionPayload;
  homeFeed: HomeFeedPayload | null;
}): string[] {
  const seeds: string[] = [];
  const seen = new Set<string>();
  const add = (raw?: string | null) => {
    const primary = extractPrimaryArtistName(raw);
    const key = normalizeArtistLookupKey(primary);
    if (!key || seen.has(key)) return;
    seen.add(key);
    seeds.push(primary);
  };

  for (const name of params.tasteProfile.topArtists) add(name);
  for (const item of params.topPicks) {
    if (item.kind === 'artist') add(item.artist.name);
  }
  for (const a of params.favoriteArtists) add(a.name);
  for (const a of params.expansion.artists) add(a.name);
  for (const a of params.homeFeed?.popularArtists || []) add(a.name);

  return seeds.slice(0, 3);
}
