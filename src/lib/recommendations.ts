import type { ListeningStats } from './db';
import type {
  AlbumSummary,
  ArtistSummary,
  HomeFeedPayload,
  Playlist,
  SpotifyLibrarySync,
  Track,
  YouTubeMusicLibrarySync,
} from '../types/music';
import {
  buildKnownMusicTrackIds,
  filterMusicOnlyTracks,
  isMusicOnlyTrack,
} from './musicFilter';

export interface TasteSignalInput {
  history: { track: Track; playedAt: number | null }[];
  listeningStats: ListeningStats;
  likedTracks: Track[];
  playlists: Playlist[];
  favoriteArtists: ArtistSummary[];
  savedAlbums: AlbumSummary[];
  preferredLanguages: string[];
  ytMusicConnected: boolean;
  ytMusicLibrary: YouTubeMusicLibrarySync | null;
  spotifyConnected?: boolean;
  spotifyLibrary?: SpotifyLibrarySync | null;
  currentTrackId?: string | null;
  dislikedTrackIds?: string[];
}

export interface UserTasteProfile {
  artistWeights: Map<string, number>;
  genreWeights: Map<string, number>;
  languageWeights: Map<string, number>;
  likedIds: Set<string>;
  recentIds: Set<string>;
  playlistTrackIds: Set<string>;
  skippedIds: Set<string>;
  ytRecommendedIds: Set<string>;
  topArtists: string[];
  topGenres: string[];
  seedQueries: string[];
  hasPersonalSignals: boolean;
}

export type TopPickItem =
  | { kind: 'track'; track: Track; eyebrow: string }
  | { kind: 'album'; album: AlbumSummary; eyebrow: string }
  | { kind: 'artist'; artist: ArtistSummary; eyebrow: string }
  | {
      kind: 'mood';
      mix: HomeFeedPayload['dailyMixes'][number];
      eyebrow: string;
      variant: 'sky' | 'emerald' | 'amber';
    };

export interface DiscoveryExpansionPayload {
  tracks: Track[];
  albums: AlbumSummary[];
  artists: ArtistSummary[];
}

function norm(value?: string | null): string {
  return (value || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtists(artistStr?: string): string[] {
  if (!artistStr) return [];
  return artistStr
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
    .map((s) => norm(s))
    .filter((s) => s.length >= 2);
}

function splitGenres(genreStr?: string): string[] {
  if (!genreStr) return [];
  return genreStr
    .split(/[,/&|]+/)
    .map((s) => norm(s))
    .filter((s) => s.length >= 3 && s !== 'music' && s !== 'song' && s !== 'songs');
}

function addWeight(map: Map<string, number>, key: string, delta: number) {
  if (!key || !Number.isFinite(delta) || delta === 0) return;
  map.set(key, (map.get(key) || 0) + delta);
}

function deduplicateTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t || !t.id) continue;
    const fp = `${norm(t.title)}::${norm(t.artist)}`;
    if (seen.has(t.id) || (fp.length > 4 && seen.has(fp))) continue;
    seen.add(t.id);
    if (fp.length > 4) seen.add(fp);
    out.push(t);
  }
  return out;
}

export function buildUserTasteProfile(input: TasteSignalInput): UserTasteProfile {
  const artistWeights = new Map<string, number>();
  const genreWeights = new Map<string, number>();
  const languageWeights = new Map<string, number>();
  const likedIds = new Set<string>();
  const recentIds = new Set<string>();
  const playlistTrackIds = new Set<string>();
  const skippedIds = new Set<string>();
  const ytRecommendedIds = new Set<string>();

  const now = Date.now();
  const trackStats = input.listeningStats?.trackStats || {};
  const knownMusicIds = buildKnownMusicTrackIds({
    likedTracks: input.likedTracks,
    playlists: input.playlists,
    ytLikedTracks:
      input.ytMusicConnected && input.ytMusicLibrary
        ? input.ytMusicLibrary.likedTracks
        : undefined,
  });
  const filterOpts = { knownMusicIds };

  // 1. Explicit language preferences
  for (let i = 0; i < input.preferredLanguages.length; i++) {
    const lang = norm(input.preferredLanguages[i]);
    if (lang) addWeight(languageWeights, lang, Math.max(4, 12 - i * 2));
  }

  // 2. Favorite & YouTube-followed artists
  const allFavArtists = [
    ...input.favoriteArtists,
    ...(input.ytMusicConnected && input.ytMusicLibrary ? input.ytMusicLibrary.followedArtists : []),
  ];
  const displayArtistNames = new Map<string, string>();

  for (const artist of allFavArtists) {
    const key = norm(artist.name);
    if (key) {
      addWeight(artistWeights, key, 14);
      if (!displayArtistNames.has(key)) displayArtistNames.set(key, artist.name);
    }
    for (const g of splitGenres(artist.genre)) {
      addWeight(genreWeights, g, 7);
    }
  }

  // 3. Saved albums (WaveChord + YouTube + Spotify)
  const allSavedAlbums = [
    ...input.savedAlbums,
    ...(input.ytMusicConnected && input.ytMusicLibrary ? input.ytMusicLibrary.savedAlbums : []),
    ...(input.spotifyConnected && input.spotifyLibrary ? input.spotifyLibrary.savedAlbums : []),
  ];
  for (const album of allSavedAlbums) {
    for (const a of splitArtists(album.artist)) {
      addWeight(artistWeights, a, 6);
    }
    if (album.language) addWeight(languageWeights, norm(album.language), 4);
  }

  // 4. Liked songs (WaveChord + YouTube Music + Spotify Saved Songs)
  const allLiked = [
    ...input.likedTracks,
    ...(input.ytMusicConnected && input.ytMusicLibrary ? input.ytMusicLibrary.likedTracks : []),
    ...(input.spotifyConnected && input.spotifyLibrary ? input.spotifyLibrary.savedTracks : []),
  ];
  const artistLikeCap = new Map<string, number>();
  for (const tr of allLiked) {
    likedIds.add(tr.id);
    for (const a of splitArtists(tr.artist)) {
      const count = artistLikeCap.get(a) || 0;
      if (count < 4) {
        addWeight(artistWeights, a, 6);
        artistLikeCap.set(a, count + 1);
      }
      if (!displayArtistNames.has(a) && tr.artist) {
        displayArtistNames.set(a, tr.artist.split(/,|&|\bfeat\.?\b/i)[0].trim());
      }
    }
    for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, 4);
    if (tr.language) addWeight(languageWeights, norm(tr.language), 4);
  }

  // 5. Saved playlists (WaveChord + YouTube Music + Spotify)
  const playlistTracks: Track[] = [];
  for (const pl of input.playlists) {
    if (pl.tracks?.length) playlistTracks.push(...pl.tracks);
  }
  if (input.ytMusicConnected && input.ytMusicLibrary?.playlists) {
    for (const pl of input.ytMusicLibrary.playlists) {
      if (pl.tracks?.length) playlistTracks.push(...pl.tracks);
    }
  }
  if (input.spotifyConnected && input.spotifyLibrary?.playlists) {
    for (const pl of input.spotifyLibrary.playlists) {
      if (pl.tracks?.length) playlistTracks.push(...pl.tracks);
    }
  }
  const artistPlaylistCap = new Map<string, number>();
  for (const tr of playlistTracks) {
    playlistTrackIds.add(tr.id);
    for (const a of splitArtists(tr.artist)) {
      const count = artistPlaylistCap.get(a) || 0;
      if (count < 3) {
        addWeight(artistWeights, a, 3.5);
        artistPlaylistCap.set(a, count + 1);
      }
      if (!displayArtistNames.has(a) && tr.artist) {
        displayArtistNames.set(a, tr.artist.split(/,|&|\bfeat\.?\b/i)[0].trim());
      }
    }
    for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, 2.5);
    if (tr.language) addWeight(languageWeights, norm(tr.language), 2.5);
  }

  // 6. Connected YouTube Music history & recommendations (music-only verified)
  if (input.ytMusicConnected && input.ytMusicLibrary) {
    const ytRecs = filterMusicOnlyTracks(
      input.ytMusicLibrary.recommendations || [],
      'recommendation',
      filterOpts
    );
    for (const tr of ytRecs) {
      ytRecommendedIds.add(tr.id);
      for (const a of splitArtists(tr.artist)) addWeight(artistWeights, a, 3);
      for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, 2);
    }
    const ytHist = filterMusicOnlyTracks(
      input.ytMusicLibrary.historyTracks || [],
      'recommendation',
      filterOpts
    );
    for (let i = 0; i < ytHist.length; i++) {
      const tr = ytHist[i];
      if (i < 10) recentIds.add(tr.id);
      const decay = 1 / (1 + i * 0.2);
      for (const a of splitArtists(tr.artist)) {
        addWeight(artistWeights, a, 6 * decay);
        if (!displayArtistNames.has(a) && tr.artist) {
          displayArtistNames.set(a, tr.artist.split(/,|&|\bfeat\.?\b/i)[0].trim());
        }
      }
      for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, 3.5 * decay);
      if (tr.language) addWeight(languageWeights, norm(tr.language), 3.5 * decay);
    }
  }

  // 7. WaveChord Listening History + Skip Detection (negative signal; music-only)
  const musicHistory = (input.history || []).filter((entry) =>
    isMusicOnlyTrack(entry?.track, 'recommendation', filterOpts)
  );
  for (let i = 0; i < musicHistory.length; i++) {
    const entry = musicHistory[i];
    const tr = entry.track;
    if (!tr) continue;
    if (i < 12) recentIds.add(tr.id);

    const stats = trackStats[tr.id];
    const plays = stats?.plays || 0;
    const activeSec = stats?.activeSeconds || 0;
    const elapsedSinceStart =
      typeof entry.playedAt === 'number' && Number.isFinite(entry.playedAt)
        ? now - entry.playedAt
        : null;
    const isCurrent = input.currentTrackId === tr.id;

    // Detect early skip: started, no longer active (or another track started after it), < 18s listened, 0 counted plays
    const isSkipped =
      !isCurrent &&
      (i > 0 || (elapsedSinceStart !== null && elapsedSinceStart > 35_000)) &&
      tr.duration > 30 &&
      plays === 0 &&
      activeSec < 18 &&
      !likedIds.has(tr.id);

    if (isSkipped) {
      skippedIds.add(tr.id);
      for (const a of splitArtists(tr.artist)) {
        addWeight(artistWeights, a, -3.5);
      }
      continue;
    }

    const decay = 1 / (1 + i * 0.16);
    const durationBoost = Math.min(2.2, Math.max(0.6, activeSec / 60));
    for (const a of splitArtists(tr.artist)) {
      addWeight(artistWeights, a, 5.2 * decay * durationBoost);
      if (!displayArtistNames.has(a) && tr.artist) {
        displayArtistNames.set(a, tr.artist.split(/,|&|\bfeat\.?\b/i)[0].trim());
      }
    }
    for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, 3.5 * decay);
    if (tr.language) addWeight(languageWeights, norm(tr.language), 3 * decay);
  }

  // 8. Listening frequency & repeat plays from persistent listeningStats (music-only)
  for (const stat of Object.values(trackStats)) {
    if (!stat?.track || !isMusicOnlyTrack(stat.track, 'recommendation', filterOpts)) continue;
    const tr = stat.track;
    const repeatWeight = Math.min(18, stat.plays * 3.2 + Math.min(stat.activeSeconds / 75, 10));
    if (repeatWeight <= 0) continue;
    for (const a of splitArtists(tr.artist)) {
      addWeight(artistWeights, a, repeatWeight * 0.65);
      if (!displayArtistNames.has(a) && tr.artist) {
        displayArtistNames.set(a, tr.artist.split(/,|&|\bfeat\.?\b/i)[0].trim());
      }
    }
    for (const g of splitGenres(tr.genre)) addWeight(genreWeights, g, repeatWeight * 0.4);
    if (tr.language) addWeight(languageWeights, norm(tr.language), repeatWeight * 0.35);
  }

  // 9. Explicit user-disliked tracks exclude/down-rank recommendations immediately
  if (Array.isArray(input.dislikedTrackIds)) {
    for (const id of input.dislikedTrackIds) {
      if (id) skippedIds.add(id);
    }
  }

  const topArtists = Array.from(artistWeights.entries())
    .filter(([, w]) => w > 1.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([key]) => displayArtistNames.get(key) || key);

  const topGenres = Array.from(genreWeights.entries())
    .filter(([, w]) => w > 1.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([g]) => g);

  const seedQueries: string[] = [];
  for (const art of topArtists.slice(0, 2)) {
    seedQueries.push(art);
  }
  if (topGenres[0]) {
    seedQueries.push(`${topGenres[0]} music`);
  }

  const hasPersonalSignals =
    topArtists.length > 0 ||
    topGenres.length > 0 ||
    likedIds.size > 0 ||
    musicHistory.length > 0 ||
    ytRecommendedIds.size > 0;

  return {
    artistWeights,
    genreWeights,
    languageWeights,
    likedIds,
    recentIds,
    playlistTrackIds,
    skippedIds,
    ytRecommendedIds,
    topArtists,
    topGenres,
    seedQueries: Array.from(new Set(seedQueries)).slice(0, 3),
    hasPersonalSignals,
  };
}

function getArtistMatchScore(artistStr: string, profile: UserTasteProfile): { score: number; matchedArtist?: string } {
  let best = 0;
  let matchedArtist: string | undefined;
  const parts = artistStr.split(/,|&|\bfeat\.?\b|\bft\.?\b/i).map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const key = norm(part);
    const w = profile.artistWeights.get(key) || 0;
    if (w > best) {
      best = w;
      matchedArtist = part;
    }
  }
  return { score: Math.min(36, best * 1.4), matchedArtist };
}

function scoreTrack(
  track: Track,
  profile: UserTasteProfile,
  options: { popularityBonus?: number; preferDiscovery?: boolean; trackStats?: ListeningStats['trackStats'] }
): { score: number; matchedArtist?: string; reason: string } {
  if (profile.skippedIds.has(track.id)) {
    return { score: -80, reason: 'Skipped' };
  }

  let score = options.popularityBonus || 0;
  let reason = `Featured · ${track.artist}`;

  const { score: artistScore, matchedArtist } = getArtistMatchScore(track.artist, profile);
  if (artistScore > 0) {
    score += artistScore;
    reason = matchedArtist ? `Inspired by ${matchedArtist}` : `For You · ${track.artist}`;
  }

  // Genre alignment
  let genreScore = 0;
  for (const g of splitGenres(track.genre)) {
    genreScore = Math.max(genreScore, profile.genreWeights.get(g) || 0);
  }
  if (genreScore > 0) {
    score += Math.min(18, genreScore * 1.3);
    if (artistScore === 0 && track.genre) {
      reason = `${track.genre} Pick`;
    }
  }

  // Language alignment
  if (track.language) {
    const langW = profile.languageWeights.get(norm(track.language)) || 0;
    score += Math.min(16, langW * 1.25);
  }

  // Connected YouTube Music recommendation boost
  if (profile.ytRecommendedIds.has(track.id)) {
    score += 20;
    if (artistScore === 0) reason = `YouTube Music · ${track.artist}`;
  }

  // Play count & completion duration weighting
  const stat = options.trackStats?.[track.id];
  const plays = stat?.plays || 0;
  const activeSec = stat?.activeSeconds || 0;
  if (plays >= 2 || activeSec >= 120) {
    // Reward favorites in trending/familiar ranking, while favoring fresh picks in discovery
    score += options.preferDiscovery ? 4 : Math.min(14, plays * 2.5);
  }

  // Freshness / discovery novelty for Top Picks
  if (options.preferDiscovery) {
    if (!profile.recentIds.has(track.id) && !profile.likedIds.has(track.id)) {
      score += 9;
    } else if (profile.recentIds.has(track.id)) {
      // Avoid repeating songs currently at the very top of Recents
      score -= 8;
    }
    const yearNum = Number(track.releaseYear);
    if (Number.isFinite(yearNum) && yearNum >= new Date().getFullYear() - 1) {
      score += 5;
      if (artistScore > 6) {
        reason = `New Release · ${track.artist}`;
      }
    }
  }

  if (track.artwork) score += 4;
  if (profile.playlistTrackIds.has(track.id)) score += 3;

  return { score, matchedArtist, reason };
}

export function rankTrendingTracks(
  homeFeed: HomeFeedPayload | null,
  profile: UserTasteProfile,
  expansionTracks: Track[],
  listeningStats: ListeningStats
): Track[] {
  if (!homeFeed && expansionTracks.length === 0) return [];

  // Preserve real provider chart order as genuine popularity baseline
  const rawTrending = homeFeed?.trending || [];
  const rawDiscover = homeFeed?.discoverNew || [];
  const rawLangTracks = (homeFeed?.languageCollections || []).flatMap((c) => c.tracks.slice(0, 4));
  const rawRec = homeFeed?.recommended || [];

  const popularityMap = new Map<string, number>();
  rawTrending.forEach((t, idx) => {
    // Real position-based popularity signal from trending provider feeds
    const pop = Math.max(6, 30 - idx * 1.25);
    popularityMap.set(t.id, Math.max(popularityMap.get(t.id) || 0, pop));
  });
  rawDiscover.forEach((t, idx) => {
    const pop = Math.max(4, 16 - idx * 0.9);
    popularityMap.set(t.id, Math.max(popularityMap.get(t.id) || 0, pop));
  });
  rawLangTracks.forEach((t, idx) => {
    const pop = Math.max(3, 12 - (idx % 4) * 1.5);
    popularityMap.set(t.id, Math.max(popularityMap.get(t.id) || 0, pop));
  });

  const pool = deduplicateTracks([
    ...rawTrending,
    ...rawDiscover,
    ...rawRec,
    ...rawLangTracks,
    ...expansionTracks,
  ]).filter((t) => !profile.skippedIds.has(t.id) && isMusicOnlyTrack(t, 'recommendation'));

  const scored = pool.map((track) => {
    const popBonus = popularityMap.get(track.id) ?? 5;
    const { score } = scoreTrack(track, profile, {
      popularityBonus: popBonus,
      preferDiscovery: false,
      trackStats: listeningStats.trackStats,
    });
    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Enforce gentle artist diversity so 16 trending rows stay varied across genres & artists
  const selected: Track[] = [];
  const artistCap = new Map<string, number>();
  for (const item of scored) {
    const key = norm(item.track.artist.split(/,|&|\bfeat\.?\b/i)[0]);
    const count = artistCap.get(key) || 0;
    if (count >= 2 && selected.length < 12) continue;
    artistCap.set(key, count + 1);
    selected.push(item.track);
    if (selected.length >= 16) break;
  }
  return selected;
}

export function buildPersonalizedTopPicks(
  homeFeed: HomeFeedPayload | null,
  ytMusicLibrary: YouTubeMusicLibrarySync | null,
  ytMusicConnected: boolean,
  profile: UserTasteProfile,
  expansion: DiscoveryExpansionPayload,
  listeningStats: ListeningStats
): TopPickItem[] {
  const items: TopPickItem[] = [];
  const seenKeys = new Set<string>();

  // 1. Score & select candidate tracks (YTM recs + expansion tracks + global discover + home trending)
  const ytRecs =
    ytMusicConnected && ytMusicLibrary
      ? filterMusicOnlyTracks(ytMusicLibrary.recommendations || [], 'recommendation')
      : [];
  const trackPool = deduplicateTracks([
    ...ytRecs,
    ...expansion.tracks,
    ...(homeFeed?.recommended || []),
    ...(homeFeed?.discoverNew || []),
    ...(homeFeed?.trending || []),
  ]).filter(
    (t) =>
      Boolean(t.artwork) &&
      !profile.skippedIds.has(t.id) &&
      isMusicOnlyTrack(t, 'recommendation')
  );

  const scoredTracks = trackPool
    .map((track, idx) => {
      const { score, reason } = scoreTrack(track, profile, {
        popularityBonus: Math.max(0, 14 - idx * 0.45),
        preferDiscovery: true,
        trackStats: listeningStats.trackStats,
      });
      return { track, score, reason };
    })
    .sort((a, b) => b.score - a.score);

  const pickedTracks: { track: Track; eyebrow: string }[] = [];
  const trackArtistCount = new Map<string, number>();
  for (const cand of scoredTracks) {
    const artKey = norm(cand.track.artist.split(/,|&|\bfeat\.?\b/i)[0]);
    if ((trackArtistCount.get(artKey) || 0) >= 1 && pickedTracks.length < 4) continue;
    trackArtistCount.set(artKey, (trackArtistCount.get(artKey) || 0) + 1);
    pickedTracks.push({
      track: cand.track,
      eyebrow: profile.hasPersonalSignals ? cand.reason : `Discover · ${cand.track.artist}`,
    });
    if (pickedTracks.length >= 5) break;
  }

  // 2. Score & select personalized albums (expansion albums + featuredAlbums)
  const albumPool = [...expansion.albums, ...(homeFeed?.featuredAlbums || [])].filter((a) =>
    Boolean(a.artwork)
  );
  const scoredAlbums = albumPool
    .map((album, idx) => {
      const { score, matchedArtist } = getArtistMatchScore(album.artist, profile);
      const langScore = album.language ? (profile.languageWeights.get(norm(album.language)) || 0) : 0;
      return {
        album,
        score: score + langScore + Math.max(0, 10 - idx * 0.6),
        eyebrow: matchedArtist ? `Album by ${matchedArtist}` : `Featured Album · ${album.artist}`,
      };
    })
    .sort((a, b) => b.score - a.score);

  const pickedAlbum = scoredAlbums[0] || null;

  // 3. Score & select a related artist (expansion artists + popularArtists not already top-played)
  const artistPool = [...expansion.artists, ...(homeFeed?.popularArtists || [])].filter((a) =>
    Boolean(a.artwork)
  );
  const scoredArtists = artistPool
    .map((artist, idx) => {
      const artKey = norm(artist.name);
      const w = profile.artistWeights.get(artKey) || 0;
      let genreMatch = 0;
      for (const g of splitGenres(artist.genre)) {
        genreMatch = Math.max(genreMatch, profile.genreWeights.get(g) || 0);
      }
      // Prefer related/adjacent artists over already heavily-played artist
      const relatedScore = w > 0 && w < 18 ? w + 10 : genreMatch * 1.4 + Math.max(0, 8 - idx * 0.5);
      return {
        artist,
        score: relatedScore,
        eyebrow: artist.genre ? `Related Artist · ${artist.genre}` : 'Artist to Explore',
      };
    })
    .sort((a, b) => b.score - a.score);

  const pickedArtist = scoredArtists[0] || null;

  // 4. Select personalized mixes (YTM synced mixes + built Taste Mix + homeFeed dailyMixes)
  const mixes: { mix: HomeFeedPayload['dailyMixes'][number]; eyebrow: string }[] = [];
  if (ytMusicConnected && ytMusicLibrary?.mixes?.length) {
    for (const m of ytMusicLibrary.mixes.slice(0, 2)) {
      const cleanMixTracks = filterMusicOnlyTracks(m.tracks || [], 'recommendation');
      if (cleanMixTracks.length === 0) continue;
      mixes.push({
        mix: {
          ...m,
          artwork: m.artwork || cleanMixTracks[0]?.artwork || '',
          tracks: cleanMixTracks,
        },
        eyebrow: `YouTube Music Mix · ${cleanMixTracks.length} tracks`,
      });
    }
  }
  // Construct a live personalized session mix from user's top affinity tracks if personal signals exist
  if (profile.hasPersonalSignals && scoredTracks.length >= 4) {
    const personalMixTracks = scoredTracks.slice(0, 12).map((s) => s.track);
    const seedLabel = profile.topArtists[0]
      ? `${profile.topArtists[0]} & Similar`
      : profile.topGenres[0]
      ? `${profile.topGenres[0]} Essentials`
      : 'Your Taste Mix';
    mixes.unshift({
      mix: {
        id: 'wc-personal-discovery-mix',
        title: 'Discovery Mix',
        subtitle: `Tailored around ${seedLabel}`,
        artwork: personalMixTracks[0]?.artwork || '',
        tracks: personalMixTracks,
      },
      eyebrow: `Personalized · ${personalMixTracks.length} tracks`,
    });
  }
  for (const m of homeFeed?.dailyMixes || []) {
    mixes.push({
      mix: m,
      eyebrow: `Mood for You · ${m.tracks.length} tracks`,
    });
  }

  // Interleave track, personal mix, album, related artist, and mood mixes cleanly
  const pushUnique = (item: TopPickItem, key: string) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  if (pickedTracks[0]) {
    pushUnique({ kind: 'track', ...pickedTracks[0] }, `tr:${pickedTracks[0].track.id}`);
  }
  if (mixes[0]) {
    pushUnique({ kind: 'mood', ...mixes[0], variant: 'sky' }, `mix:${mixes[0].mix.id}`);
  }
  if (pickedAlbum) {
    pushUnique(
      { kind: 'album', album: pickedAlbum.album, eyebrow: pickedAlbum.eyebrow },
      `alb:${pickedAlbum.album.id}`
    );
  }
  if (pickedTracks[1]) {
    pushUnique({ kind: 'track', ...pickedTracks[1] }, `tr:${pickedTracks[1].track.id}`);
  }
  if (pickedArtist) {
    pushUnique(
      { kind: 'artist', artist: pickedArtist.artist, eyebrow: pickedArtist.eyebrow },
      `art:${pickedArtist.artist.id}`
    );
  }
  if (mixes[1]) {
    pushUnique({ kind: 'mood', ...mixes[1], variant: 'amber' }, `mix:${mixes[1].mix.id}`);
  }
  if (pickedTracks[2]) {
    pushUnique({ kind: 'track', ...pickedTracks[2] }, `tr:${pickedTracks[2].track.id}`);
  }
  if (mixes[2]) {
    pushUnique({ kind: 'mood', ...mixes[2], variant: 'emerald' }, `mix:${mixes[2].mix.id}`);
  }
  if (pickedTracks[3]) {
    pushUnique({ kind: 'track', ...pickedTracks[3] }, `tr:${pickedTracks[3].track.id}`);
  }

  return items;
}
