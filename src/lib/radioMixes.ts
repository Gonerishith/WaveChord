import type { ListeningStats } from './db';
import { getBestArtworkUrl } from './audioMetadataExport';
import { getCanonicalTrackKey } from './libraryHelpers';
import { filterHomeVideos, filterMusicOnlyTracks, isMusicOnlyTrack } from './musicFilter';
import type { DiscoveryExpansionPayload, UserTasteProfile } from './recommendations';
import { computeReplayMetrics } from './replayStats';
import { extractPrimaryArtistName, normalizeArtistLookupKey } from './topPicksCards';
import type {
  AlbumSummary,
  ArtistSummary,
  HistoryEntry,
  HomeFeedPayload,
  Playlist,
  SpotifyLibrarySync,
  Track,
  YouTubeMusicLibrarySync,
} from '../types/music';

export type FeaturedRadioStationId =
  | 'supermix'
  | 'discover'
  | 'new-release'
  | 'replay'
  | 'liked';

export interface FeaturedRadioCardDef {
  id: FeaturedRadioStationId;
  title: string;
  gradient: string;
  accentGlow: string;
  emptyTitle: string;
  emptyMessage: string;
}

export const FEATURED_RADIO_CARDS: FeaturedRadioCardDef[] = [
  {
    id: 'supermix',
    title: 'My Supermix',
    gradient: 'linear-gradient(145deg, #9B8CF2 0%, #6D93EC 52%, #47ACC0 100%)',
    accentGlow: 'radial-gradient(circle at 20% 18%, rgba(255,255,255,0.28), transparent 58%)',
    emptyTitle: 'My Supermix is waiting',
    emptyMessage: 'Play or like a few songs to blend a personalized worldwide station.',
  },
  {
    id: 'discover',
    title: 'Discover Mix',
    gradient: 'linear-gradient(145deg, #27B89A 0%, #2496C8 54%, #4B74DC 100%)',
    accentGlow: 'radial-gradient(circle at 22% 18%, rgba(255,255,255,0.26), transparent 58%)',
    emptyTitle: 'No fresh discoveries loaded yet',
    emptyMessage: 'Refresh your feed or play music you enjoy to unlock new artist recommendations.',
  },
  {
    id: 'new-release',
    title: 'New Release Mix',
    gradient: 'linear-gradient(145deg, #EA863B 0%, #DF5172 54%, #A244C0 100%)',
    accentGlow: 'radial-gradient(circle at 20% 20%, rgba(255,255,255,0.26), transparent 58%)',
    emptyTitle: 'No verified recent releases yet',
    emptyMessage: 'Recent releases appear here automatically when tracks or albums carry verified recent release dates.',
  },
  {
    id: 'replay',
    title: 'Replay Mix',
    gradient: 'linear-gradient(145deg, #DC5E4A 0%, #B84C8F 52%, #5C54C4 100%)',
    accentGlow: 'radial-gradient(circle at 22% 18%, rgba(255,255,255,0.26), transparent 58%)',
    emptyTitle: 'No Replay history yet',
    emptyMessage: 'Listen to tracks in WaveChord to build your Replay Mix from your most-played songs.',
  },
  {
    id: 'liked',
    title: 'Liked Music',
    gradient: 'linear-gradient(145deg, #7E5CE8 0%, #B64DC9 54%, #D9438B 100%)',
    accentGlow: 'radial-gradient(circle at 22% 18%, rgba(255,255,255,0.28), transparent 58%)',
    emptyTitle: 'No liked tracks yet',
    emptyMessage: 'Tap the heart on songs you love or connect YouTube Music / Spotify to hear your Liked Music mix.',
  },
];

export interface PersonalMixCardModel {
  id: string;
  numberLabel: string;
  title: string;
  subtitle: string;
  description: string;
  artwork: string;
  tracks: Track[];
  asPlaylist: Playlist;
}

export interface BuildRadioMixesInput {
  homeFeed: HomeFeedPayload | null;
  expansion: DiscoveryExpansionPayload;
  tasteProfile: UserTasteProfile;
  history: HistoryEntry[];
  listeningStats: ListeningStats;
  likedTracks: Track[];
  favoriteArtists: ArtistSummary[];
  savedAlbums: AlbumSummary[];
  localTracks: Track[];
  offlineTracks: Track[];
  ytMusicConnected: boolean;
  ytMusicLibrary: YouTubeMusicLibrarySync | null;
  spotifyConnected?: boolean;
  spotifyLibrary?: SpotifyLibrarySync | null;
  preferredLanguages: string[];
  hideVideosFromHome: boolean;
  ownerName?: string;
  currentYear?: number;
}

export interface RadioStationsBundle {
  stations: Record<FeaturedRadioStationId, Track[]>;
  recentAlbumSeeds: AlbumSummary[];
  yourMixes: PersonalMixCardModel[];
}

function deduplicateTracksCanonically(tracks: Track[]): Track[] {
  const seenIds = new Set<string>();
  const seenCanon = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t?.id) continue;
    const canon = getCanonicalTrackKey(t);
    if (seenIds.has(t.id) || (canon && seenCanon.has(canon))) continue;
    seenIds.add(t.id);
    if (canon) seenCanon.add(canon);
    out.push(t);
  }
  return out;
}

function parseVerifiedReleaseYear(raw?: string): number | null {
  const match = String(raw || '').match(/\b(19\d{2}|20\d{2})\b/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 1950 && parsed <= 2035 ? parsed : null;
}

function interleaveByArtist(tracks: Track[], maxConsecutivePerArtist = 1, maxTotal = 30): Track[] {
  const remaining = [...tracks];
  const out: Track[] = [];
  let lastArtistKey = '';
  let consecutiveCount = 0;

  while (remaining.length > 0 && out.length < maxTotal) {
    let pickIdx = remaining.findIndex((t) => {
      const aKey = normalizeArtistLookupKey(extractPrimaryArtistName(t.artist));
      if (!aKey || aKey !== lastArtistKey) return true;
      return consecutiveCount < maxConsecutivePerArtist;
    });
    if (pickIdx === -1) pickIdx = 0;
    const [picked] = remaining.splice(pickIdx, 1);
    out.push(picked);
    const aKey = normalizeArtistLookupKey(extractPrimaryArtistName(picked.artist));
    if (aKey && aKey === lastArtistKey) {
      consecutiveCount++;
    } else {
      lastArtistKey = aKey;
      consecutiveCount = 1;
    }
  }

  return out;
}

function scoreTrackForTaste(
  track: Track,
  tasteProfile: UserTasteProfile,
  baseBoost = 0
): number {
  let score = baseBoost;
  const primaryArtistKey = normalizeArtistLookupKey(extractPrimaryArtistName(track.artist));
  const artistWeight = primaryArtistKey ? tasteProfile.artistWeights.get(primaryArtistKey) || 0 : 0;
  score += Math.min(36, artistWeight * 1.3);

  if (track.genre) {
    const genreKey = track.genre.toLowerCase().trim();
    score += Math.min(12, (tasteProfile.genreWeights.get(genreKey) || 0) * 1.1);
  }
  if (track.language) {
    const langKey = track.language.toLowerCase().trim();
    score += Math.min(14, (tasteProfile.languageWeights.get(langKey) || 0) * 1.1);
  }
  if (tasteProfile.likedIds.has(track.id)) score += 10;
  if (tasteProfile.ytRecommendedIds.has(track.id)) score += 8;
  if (tasteProfile.skippedIds.has(track.id)) score -= 30;
  if (getBestArtworkUrl(track) || track.artwork) score += 2;
  return score;
}

function formatUniqueArtistsSubtitle(tracks: Track[], fallback?: string): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const t of tracks) {
    const name = extractPrimaryArtistName(t.artist) || t.artist?.trim();
    const key = normalizeArtistLookupKey(name);
    if (!name || !key || seen.has(key)) continue;
    if (/^(unknown artist|various artists|artist)$/i.test(name)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= 3) break;
  }
  if (names.length > 0) return names.join(', ');
  return fallback?.trim() || 'Mixed tracks from your WaveChord library';
}

function makeSystemMixPlaylist(opts: {
  id: string;
  title: string;
  description: string;
  artwork?: string;
  tracks: Track[];
  ownerName?: string;
}): Playlist {
  const now = Date.now();
  return {
    id: opts.id,
    name: opts.title,
    description: opts.description,
    ownerName: opts.ownerName || 'WaveChord',
    trackCount: opts.tracks.length,
    artwork: opts.artwork || getBestArtworkUrl(opts.tracks[0]) || opts.tracks[0]?.artwork || undefined,
    tracks: opts.tracks,
    createdAt: now,
    updatedAt: now,
    isSystemMix: true,
    source: 'local',
    readOnly: true,
    tracksLoaded: true,
  };
}

export function buildRadioStationsAndMixes(
  input: BuildRadioMixesInput
): RadioStationsBundle {
  const {
    homeFeed,
    expansion,
    tasteProfile,
    history,
    listeningStats,
    likedTracks,
    favoriteArtists,
    savedAlbums,
    localTracks,
    offlineTracks,
    ytMusicConnected,
    ytMusicLibrary,
    spotifyConnected,
    spotifyLibrary,
    preferredLanguages,
    hideVideosFromHome,
    ownerName,
    currentYear = new Date().getFullYear(),
  } = input;

  const cleanTracks = (tracks: Track[], purpose: 'recommendation' | 'history' | 'library') =>
    filterHomeVideos(filterMusicOnlyTracks(tracks, purpose), hideVideosFromHome);

  // 1. Liked Music (WaveChord + connected YouTube Music + connected Spotify)
  const rawLikedPool = [
    ...likedTracks,
    ...(ytMusicConnected && ytMusicLibrary ? ytMusicLibrary.likedTracks || [] : []),
    ...(spotifyConnected && spotifyLibrary ? spotifyLibrary.savedTracks || [] : []),
  ];
  const liked = deduplicateTracksCanonically(cleanTracks(rawLikedPool, 'library'));

  // 2. Replay Mix (strictly from real Replay telemetry via computeReplayMetrics)
  const replaySummary = computeReplayMetrics({
    timeRange: 'lifetime',
    listeningStats,
    history,
    likedTracks,
    localTracks,
    offlineTracks,
    favoriteArtists,
    savedAlbums,
    memberLabel: ownerName || 'You',
    memberSince: String(currentYear),
  });
  const replay = deduplicateTracksCanonically(
    cleanTracks(
      replaySummary.topSongs.map((entry) => entry.track),
      'history'
    )
  ).slice(0, 30);

  // Shared global catalog pool across providers + languages
  const languageTracksInterleaved: Track[] = [];
  const collections = homeFeed?.languageCollections || [];
  const sortedCollections = [...collections].sort((a, b) => {
    const aPref = preferredLanguages.findIndex((l) => l.toLowerCase() === a.language.toLowerCase());
    const bPref = preferredLanguages.findIndex((l) => l.toLowerCase() === b.language.toLowerCase());
    const pa = aPref === -1 ? 99 : aPref;
    const pb = bPref === -1 ? 99 : bPref;
    return pa - pb;
  });
  const maxColLen = sortedCollections.reduce((m, c) => Math.max(m, c.tracks.length), 0);
  for (let i = 0; i < maxColLen; i++) {
    for (const col of sortedCollections) {
      if (col.tracks[i]) languageTracksInterleaved.push(col.tracks[i]);
    }
  }

  const catalogPool = deduplicateTracksCanonically(
    cleanTracks(
      [
        ...(homeFeed?.recommended || []),
        ...(ytMusicConnected && ytMusicLibrary ? ytMusicLibrary.recommendations || [] : []),
        ...(expansion.tracks || []),
        ...(homeFeed?.discoverNew || []),
        ...(homeFeed?.trending || []),
        ...languageTracksInterleaved,
        ...(homeFeed?.dailyMixes || []).flatMap((m) => m.tracks || []),
      ],
      'recommendation'
    )
  );

  // 3. My Supermix (history + liked + personalized catalog)
  const historyTracks = cleanTracks(
    [
      ...history.map((h) => h.track),
      ...(ytMusicConnected && ytMusicLibrary ? ytMusicLibrary.historyTracks || [] : []),
    ],
    'history'
  );
  const supermixCandidates = deduplicateTracksCanonically([
    ...liked,
    ...historyTracks,
    ...catalogPool,
  ]);
  const rankedSupermix = [...supermixCandidates].sort(
    (a, b) => scoreTrackForTaste(b, tasteProfile) - scoreTrackForTaste(a, tasteProfile)
  );
  const supermix = interleaveByArtist(rankedSupermix, 1, 30);

  // 4. Discover Mix (favoring unfamiliar artists & tracks matching user taste, across worldwide catalog)
  const familiarKeys = new Set<string>();
  for (const t of [...liked, ...historyTracks, ...replay]) {
    if (t.id) familiarKeys.add(t.id);
    const canon = getCanonicalTrackKey(t);
    if (canon) familiarKeys.add(canon);
  }
  const discoverCandidates = catalogPool.filter((t) => {
    if (tasteProfile.skippedIds.has(t.id)) return false;
    const canon = getCanonicalTrackKey(t);
    return !familiarKeys.has(t.id) && !(canon && familiarKeys.has(canon));
  });
  const discoverPool = discoverCandidates.length > 0 ? discoverCandidates : catalogPool;
  const rankedDiscover = [...discoverPool].sort((a, b) => {
    const sa =
      scoreTrackForTaste(a, tasteProfile) +
      (homeFeed?.discoverNew?.some((d) => d.id === a.id) ? 8 : 0) +
      (ytMusicLibrary?.recommendations?.some((r) => r.id === a.id) ? 6 : 0);
    const sb =
      scoreTrackForTaste(b, tasteProfile) +
      (homeFeed?.discoverNew?.some((d) => d.id === b.id) ? 8 : 0) +
      (ytMusicLibrary?.recommendations?.some((r) => r.id === b.id) ? 6 : 0);
    return sb - sa;
  });
  const discover = interleaveByArtist(rankedDiscover, 1, 30);

  // 5. New Release Mix (strictly verified recent releaseYear >= currentYear - 2 — zero invented dates)
  const minRecentYear = currentYear - 2;
  const verifiedRecentTracks = deduplicateTracksCanonically([
    ...catalogPool,
    ...liked,
  ]).filter((t) => {
    const yr = parseVerifiedReleaseYear(t.releaseYear);
    return yr !== null && yr >= minRecentYear;
  });
  const rankedNewRelease = [...verifiedRecentTracks].sort((a, b) => {
    const ya = parseVerifiedReleaseYear(a.releaseYear) || 0;
    const yb = parseVerifiedReleaseYear(b.releaseYear) || 0;
    const sa = scoreTrackForTaste(a, tasteProfile) + (ya - minRecentYear) * 7;
    const sb = scoreTrackForTaste(b, tasteProfile) + (yb - minRecentYear) * 7;
    return sb - sa;
  });
  const newRelease = interleaveByArtist(rankedNewRelease, 1, 30);

  const recentAlbumSeeds = [
    ...(ytMusicConnected && ytMusicLibrary ? ytMusicLibrary.savedAlbums || [] : []),
    ...savedAlbums,
    ...(expansion.albums || []),
    ...(homeFeed?.featuredAlbums || []),
  ].filter((alb) => {
    const yr = parseVerifiedReleaseYear(alb.releaseYear);
    return Boolean(alb?.title && alb?.artist && yr !== null && yr >= minRecentYear);
  });

  // 6. Your Mixes (My Mix 1, My Mix 2, ...) backed strictly by real tracks (YTM mixes, taste artist mixes, global daily mixes, language mixes)
  const mixCandidates: {
    id: string;
    subtitle?: string;
    description: string;
    artwork?: string;
    tracks: Track[];
  }[] = [];

  if (ytMusicConnected && ytMusicLibrary?.mixes?.length) {
    for (const m of ytMusicLibrary.mixes) {
      const mTracks = deduplicateTracksCanonically(cleanTracks(m.tracks || [], 'recommendation'));
      if (mTracks.length >= 3) {
        mixCandidates.push({
          id: `ytm_${m.id}`,
          subtitle: m.subtitle,
          description: m.subtitle || 'Connected YouTube Music mix tailored to your listening.',
          artwork: m.artwork,
          tracks: mTracks,
        });
      }
    }
  }

  // Build artist-cluster mixes around user's real top artists when backed by >= 4 real catalog/library tracks
  const personalTrackPool = deduplicateTracksCanonically([
    ...liked,
    ...historyTracks,
    ...replay,
    ...catalogPool,
  ]);
  for (const artistName of tasteProfile.topArtists.slice(0, 3)) {
    const key = normalizeArtistLookupKey(artistName);
    if (!key) continue;
    const matching = personalTrackPool.filter((t) =>
      t.artist.toLowerCase().includes(key)
    );
    // Pad mix with tracks of matching genre/language so it feels like a genuine artist mix
    const matchingGenre = matching[0]?.genre?.toLowerCase();
    const matchingLang = matching[0]?.language?.toLowerCase();
    const peers = personalTrackPool.filter((t) => {
      if (t.artist.toLowerCase().includes(key)) return false;
      if (matchingGenre && t.genre?.toLowerCase() === matchingGenre) return true;
      if (matchingLang && t.language?.toLowerCase() === matchingLang) return true;
      return false;
    });
    const combined = interleaveByArtist(
      deduplicateTracksCanonically([...matching, ...peers]),
      2,
      20
    );
    if (combined.length >= 4 && matching.length >= 1) {
      mixCandidates.push({
        id: `artist_mix_${key.replace(/\s+/g, '_')}`,
        description: `Built around ${artistName} with related tracks from your library and catalog.`,
        tracks: combined,
      });
    }
  }

  // Worldwide curated daily mixes from /api/home
  for (const dMix of homeFeed?.dailyMixes || []) {
    const clean = deduplicateTracksCanonically(cleanTracks(dMix.tracks || [], 'recommendation'));
    if (clean.length >= 4) {
      mixCandidates.push({
        id: `daily_${dMix.id}`,
        description: dMix.subtitle,
        artwork: dMix.artwork,
        tracks: clean,
      });
    }
  }

  // Diverse worldwide language collections (respecting user preferred languages first + global diversity)
  for (const col of sortedCollections) {
    const clean = deduplicateTracksCanonically(cleanTracks(col.tracks || [], 'recommendation'));
    if (clean.length >= 4) {
      mixCandidates.push({
        id: `lang_${col.language.toLowerCase()}`,
        description: `${col.label} — worldwide tracks in ${col.language}.`,
        tracks: clean,
      });
    }
  }

  // Deduplicate mixes whose top tracks overlap heavily (>= 60% identical first 5 tracks)
  const yourMixes: PersonalMixCardModel[] = [];
  const usedFingerprints: Set<string>[] = [];

  for (const cand of mixCandidates) {
    if (yourMixes.length >= 6) break;
    const fp = new Set(cand.tracks.slice(0, 6).map((t) => getCanonicalTrackKey(t) || t.id));
    const isDuplicate = usedFingerprints.some((prev) => {
      let overlap = 0;
      fp.forEach((k) => {
        if (prev.has(k)) overlap++;
      });
      return overlap >= Math.min(3, fp.size);
    });
    if (isDuplicate) continue;
    usedFingerprints.push(fp);

    const num = yourMixes.length + 1;
    const title = `My Mix ${num}`;
    const subtitle = formatUniqueArtistsSubtitle(cand.tracks, cand.subtitle);
    const artwork =
      cand.artwork ||
      getBestArtworkUrl(cand.tracks[0]) ||
      cand.tracks.find((t) => Boolean(t.artwork))?.artwork ||
      '';

    yourMixes.push({
      id: cand.id,
      numberLabel: String(num),
      title,
      subtitle,
      description: cand.description,
      artwork,
      tracks: cand.tracks,
      asPlaylist: makeSystemMixPlaylist({
        id: `radio_${cand.id}`,
        title,
        description: `${subtitle} • ${cand.description}`,
        artwork,
        tracks: cand.tracks,
        ownerName: ownerName || 'WaveChord',
      }),
    });
  }

  return {
    stations: {
      supermix,
      discover,
      'new-release': newRelease,
      replay,
      liked,
    },
    recentAlbumSeeds: recentAlbumSeeds.slice(0, 6),
    yourMixes,
  };
}
