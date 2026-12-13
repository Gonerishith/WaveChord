import { getLocalDateKey, type ListeningStats } from './db';
import { getCanonicalTrackKey } from './libraryHelpers';
import type { AlbumSummary, ArtistSummary, HistoryEntry, Track } from '../types/music';

export type ReplayTimeRange = 'weekly' | 'monthly' | 'yearly' | 'lifetime';

export interface ReplaySongRank {
  rank: number;
  track: Track;
  plays: number;
  activeSeconds: number;
  durationLabel: string;
}

export interface ReplayArtistRank {
  rank: number;
  name: string;
  artwork?: string;
  plays: number;
  activeSeconds: number;
  durationLabel: string;
}

export interface ReplayAlbumRank {
  rank: number;
  title: string;
  artist: string;
  artwork?: string;
  plays: number;
  activeSeconds: number;
  durationLabel: string;
}

export interface ReplayGenreRank {
  rank: number;
  genre: string;
  plays: number;
  activeSeconds: number;
  durationLabel: string;
}

export interface ReplayMetricsSummary {
  timeRange: ReplayTimeRange;
  rangeSubtitle: string;
  totalMinutes: number;
  totalHours: number;
  totalActiveSeconds: number;
  playCount: number;
  peakListeningHourLabel: string | null;
  memberLabel: string;
  memberSince: string;
  topSongs: ReplaySongRank[];
  topArtists: ReplayArtistRank[];
  topAlbums: ReplayAlbumRank[];
  topGenres: ReplayGenreRank[];
  hasTimedDurationData: boolean;
  historyEventsInWindow: number;
  missingTrackingNotice: string | null;
  genreMissingNotice: string | null;
}

export function formatHourOfDayLabel(hour24: number): string {
  const normalized = ((Math.floor(hour24) % 24) + 24) % 24;
  const suffix = normalized >= 12 ? 'PM' : 'AM';
  const hour12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${hour12} ${suffix}`;
}

export function formatReplayDuration(activeSeconds: number): string {
  if (!Number.isFinite(activeSeconds) || activeSeconds <= 0) return '0m';
  if (activeSeconds < 60) {
    return `${Math.max(1, Math.round(activeSeconds))}s`;
  }
  const totalMinutes = Math.floor(activeSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

export function extractPrimaryArtistName(rawArtist?: string): string {
  const clean = String(rawArtist || '').trim();
  if (!clean) return '';
  return clean.split(/[,&]/)[0].trim();
}

export function getReplayRangeSubtitle(range: ReplayTimeRange): string {
  switch (range) {
    case 'weekly':
      return 'Last 7 days';
    case 'monthly':
      return 'Last 30 days';
    case 'yearly':
      return 'Last 365 days';
    case 'lifetime':
    default:
      return 'All time';
  }
}

export function upgradeArtistOrAlbumArtworkUrl(url?: string): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (/(googleusercontent\.com|ggpht\.com)/i.test(clean)) {
    const base = clean.replace(/=(?:[whs]\d+)[^?#&]*/i, '');
    return `${base}=w1440-h1440-l95-rj`;
  }
  return clean;
}

export function computeReplayMetrics(params: {
  timeRange: ReplayTimeRange;
  listeningStats: ListeningStats;
  history: HistoryEntry[];
  likedTracks: Track[];
  localTracks: Track[];
  offlineTracks: Track[];
  favoriteArtists: ArtistSummary[];
  savedAlbums: AlbumSummary[];
  memberLabel: string;
  memberSince: string;
}): ReplayMetricsSummary {
  const {
    timeRange,
    listeningStats,
    history,
    likedTracks,
    localTracks,
    offlineTracks,
    favoriteArtists,
    savedAlbums,
    memberLabel,
    memberSince,
  } = params;

  // Build exact track lookup maps (only matching by track id or canonical key) for metadata enrichment
  const trackById = new Map<string, Track>();
  const trackByCanon = new Map<string, Track>();
  const catalogSources: Track[] = [
    ...likedTracks,
    ...offlineTracks,
    ...localTracks,
    ...history.map((h) => h.track),
  ];
  for (const t of catalogSources) {
    if (!t?.id) continue;
    if (!trackById.has(t.id)) trackById.set(t.id, t);
    const canon = getCanonicalTrackKey(t);
    if (canon && !trackByCanon.has(canon)) trackByCanon.set(canon, t);
  }

  const enrichTrack = (track: Track): Track => {
    const exact = trackById.get(track.id) || trackByCanon.get(getCanonicalTrackKey(track));
    if (!exact) return track;
    return {
      ...exact,
      ...track,
      artwork: track.artwork || exact.artwork || '',
      album: track.album || exact.album || '',
      genre: track.genre || exact.genre,
    };
  };

  // Lookup maps for exact artist and album artwork
  const artistArtworkByName = new Map<string, string>();
  for (const art of favoriteArtists) {
    const key = String(art?.name || '').trim().toLowerCase();
    if (key && art.artwork && !artistArtworkByName.has(key)) {
      artistArtworkByName.set(key, upgradeArtistOrAlbumArtworkUrl(art.artwork));
    }
  }

  const albumArtworkByKey = new Map<string, string>();
  for (const alb of savedAlbums) {
    const titleKey = String(alb?.title || '').trim().toLowerCase();
    if (titleKey && alb.artwork && !albumArtworkByKey.has(titleKey)) {
      albumArtworkByKey.set(titleKey, upgradeArtistOrAlbumArtworkUrl(alb.artwork));
    }
  }

  // Select source buckets according to requested timeframe
  let totalActiveSeconds = 0;
  let playCount = 0;
  const mergedTrackStats: Record<string, { track: Track; plays: number; activeSeconds: number }> = {};
  const mergedHourlySeconds: Record<string, number> = {};

  const windowDays =
    timeRange === 'weekly' ? 7 : timeRange === 'monthly' ? 30 : timeRange === 'yearly' ? 365 : null;
  const cutoffMs = windowDays ? Date.now() - windowDays * 24 * 60 * 60 * 1000 : 0;
  const localHistoryInWindow = windowDays
    ? history.filter(
        (h) => h.source === 'local' && typeof h.playedAt === 'number' && h.playedAt >= cutoffMs
      )
    : history.filter((h) => h.source === 'local' && typeof h.playedAt === 'number' && h.playedAt > 0);
  const historyEventsInWindow = localHistoryInWindow.length;

  if (timeRange === 'lifetime') {
    totalActiveSeconds = Math.max(0, listeningStats?.totalActiveSeconds || 0);
    playCount = Math.max(0, listeningStats?.countedPlays || 0);
    for (const [id, entry] of Object.entries(listeningStats?.trackStats || {})) {
      if (!entry?.track?.id) continue;
      mergedTrackStats[id] = {
        track: enrichTrack(entry.track),
        plays: Math.max(0, entry.plays || 0),
        activeSeconds: Math.max(0, entry.activeSeconds || 0),
      };
    }
    for (const [hourKey, sec] of Object.entries(listeningStats?.hourlySeconds || {})) {
      const safeSec = Math.max(0, Number(sec) || 0);
      if (safeSec > 0) {
        mergedHourlySeconds[hourKey] = (mergedHourlySeconds[hourKey] || 0) + safeSec;
      }
    }
  } else {
    const days = windowDays || 7;
    const cutoffDateKey = getLocalDateKey(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    const dailyBuckets = listeningStats?.dailyStats || {};
    for (const bucket of Object.values(dailyBuckets)) {
      if (!bucket || !bucket.dateKey || bucket.dateKey < cutoffDateKey) continue;
      totalActiveSeconds += Math.max(0, bucket.totalActiveSeconds || 0);
      playCount += Math.max(0, bucket.countedPlays || 0);
      for (const [id, entry] of Object.entries(bucket.trackStats || {})) {
        if (!entry?.track?.id) continue;
        const prev = mergedTrackStats[id];
        if (prev) {
          mergedTrackStats[id] = {
            track: enrichTrack(entry.track),
            plays: prev.plays + Math.max(0, entry.plays || 0),
            activeSeconds: prev.activeSeconds + Math.max(0, entry.activeSeconds || 0),
          };
        } else {
          mergedTrackStats[id] = {
            track: enrichTrack(entry.track),
            plays: Math.max(0, entry.plays || 0),
            activeSeconds: Math.max(0, entry.activeSeconds || 0),
          };
        }
      }
      for (const [hourKey, sec] of Object.entries(bucket.hourlySeconds || {})) {
        const safeSec = Math.max(0, Number(sec) || 0);
        if (safeSec > 0) {
          mergedHourlySeconds[hourKey] = (mergedHourlySeconds[hourKey] || 0) + safeSec;
        }
      }
    }
  }

  // Derive genuine peak listening hour from recorded hourly active playback first,
  // falling back to local timestamped play events if hourly buckets don't exist yet.
  let peakListeningHourLabel: string | null = null;
  const hourlyEntries = Object.entries(mergedHourlySeconds).filter(([, sec]) => sec > 0);
  if (hourlyEntries.length > 0) {
    hourlyEntries.sort((a, b) => b[1] - a[1]);
    const parsedHour = Number(hourlyEntries[0][0]);
    if (Number.isFinite(parsedHour)) {
      peakListeningHourLabel = formatHourOfDayLabel(parsedHour);
    }
  } else if (totalActiveSeconds > 0 && localHistoryInWindow.length > 0) {
    const hourCounts = new Map<number, number>();
    for (const item of localHistoryInWindow) {
      if (typeof item.playedAt !== 'number' || item.playedAt <= 0) continue;
      const hr = new Date(item.playedAt).getHours();
      if (Number.isFinite(hr)) {
        hourCounts.set(hr, (hourCounts.get(hr) || 0) + 1);
      }
    }
    if (hourCounts.size > 0) {
      const bestHour = Array.from(hourCounts.entries()).sort((a, b) => b[1] - a[1])[0][0];
      peakListeningHourLabel = formatHourOfDayLabel(bestHour);
    }
  }

  const statList = Object.values(mergedTrackStats).filter(
    (entry) => entry.activeSeconds > 0 || entry.plays > 0
  );

  const hasTimedDurationData = totalActiveSeconds > 0 || statList.length > 0;

  let missingTrackingNotice: string | null = null;
  if (timeRange !== 'lifetime' && !hasTimedDurationData) {
    if (historyEventsInWindow > 0) {
      missingTrackingNotice =
        'Earlier playback history saved play timestamps without per-day duration. View Lifetime for all-time listening duration, or play music now to record Weekly, Monthly, and Yearly totals.';
    } else if ((listeningStats?.totalActiveSeconds || 0) > 0) {
      missingTrackingNotice =
        'No active playback has been recorded in this timeframe yet. Per-day duration tracking starts from this update — switch to Lifetime for earlier totals.';
    } else {
      missingTrackingNotice =
        'No listening activity recorded in this period yet. Start playing music to see your Replay rankings.';
    }
  } else if (timeRange === 'lifetime' && !hasTimedDurationData) {
    missingTrackingNotice =
      'No listening activity recorded yet. Play music in WaveChord to populate your Replay statistics.';
  }

  // 1. Top Songs
  const sortedSongs = [...statList].sort(
    (a, b) =>
      b.activeSeconds - a.activeSeconds ||
      b.plays - a.plays ||
      a.track.title.localeCompare(b.track.title)
  );
  const topSongs: ReplaySongRank[] = sortedSongs.map((entry, idx) => ({
    rank: idx + 1,
    track: entry.track,
    plays: entry.plays,
    activeSeconds: entry.activeSeconds,
    durationLabel: formatReplayDuration(entry.activeSeconds),
  }));

  // 2. Top Artists (aggregated from the sorted tracks so fallback artwork picks the artist's top track only)
  const artistMap = new Map<
    string,
    { name: string; artwork?: string; plays: number; activeSeconds: number }
  >();
  for (const entry of sortedSongs) {
    const artistName = extractPrimaryArtistName(entry.track.artist);
    if (!artistName || /^unknown artist$/i.test(artistName)) continue;
    const key = artistName.toLowerCase();
    const existing = artistMap.get(key);
    if (existing) {
      existing.plays += entry.plays;
      existing.activeSeconds += entry.activeSeconds;
      if (!existing.artwork && entry.track.artwork) {
        existing.artwork = entry.track.artwork;
      }
    } else {
      artistMap.set(key, {
        name: artistName,
        artwork: artistArtworkByName.get(key) || entry.track.artwork || undefined,
        plays: entry.plays,
        activeSeconds: entry.activeSeconds,
      });
    }
  }

  const topArtists: ReplayArtistRank[] = Array.from(artistMap.values())
    .sort((a, b) => b.activeSeconds - a.activeSeconds || b.plays - a.plays || a.name.localeCompare(b.name))
    .map((item, idx) => ({
      rank: idx + 1,
      name: item.name,
      artwork: item.artwork,
      plays: item.plays,
      activeSeconds: item.activeSeconds,
      durationLabel: formatReplayDuration(item.activeSeconds),
    }));

  // 3. Top Albums
  const albumMap = new Map<
    string,
    { title: string; artist: string; artwork?: string; plays: number; activeSeconds: number }
  >();
  for (const entry of sortedSongs) {
    const rawAlbum = String(entry.track.album || '').trim();
    if (!rawAlbum || /^unknown album$/i.test(rawAlbum)) continue;
    const key = rawAlbum.toLowerCase();
    const primaryArtist = extractPrimaryArtistName(entry.track.artist) || entry.track.artist || 'Unknown Artist';
    const existing = albumMap.get(key);
    if (existing) {
      existing.plays += entry.plays;
      existing.activeSeconds += entry.activeSeconds;
      if (!existing.artwork && entry.track.artwork) {
        existing.artwork = entry.track.artwork;
      }
    } else {
      albumMap.set(key, {
        title: rawAlbum,
        artist: primaryArtist,
        artwork: albumArtworkByKey.get(key) || entry.track.artwork || undefined,
        plays: entry.plays,
        activeSeconds: entry.activeSeconds,
      });
    }
  }

  const topAlbums: ReplayAlbumRank[] = Array.from(albumMap.values())
    .sort((a, b) => b.activeSeconds - a.activeSeconds || b.plays - a.plays || a.title.localeCompare(b.title))
    .map((item, idx) => ({
      rank: idx + 1,
      title: item.title,
      artist: item.artist,
      artwork: item.artwork,
      plays: item.plays,
      activeSeconds: item.activeSeconds,
      durationLabel: formatReplayDuration(item.activeSeconds),
    }));

  // 4. Top Genres (strictly from real genre metadata present on tracks; never fabricated)
  const genreMap = new Map<string, { genre: string; plays: number; activeSeconds: number }>();
  for (const entry of sortedSongs) {
    const rawGenre = String(entry.track.genre || '').trim();
    if (!rawGenre || /^unknown$/i.test(rawGenre)) continue;
    const key = rawGenre.toLowerCase();
    const existing = genreMap.get(key);
    if (existing) {
      existing.plays += entry.plays;
      existing.activeSeconds += entry.activeSeconds;
    } else {
      genreMap.set(key, {
        genre: rawGenre,
        plays: entry.plays,
        activeSeconds: entry.activeSeconds,
      });
    }
  }

  const topGenres: ReplayGenreRank[] = Array.from(genreMap.values())
    .sort((a, b) => b.activeSeconds - a.activeSeconds || b.plays - a.plays || a.genre.localeCompare(b.genre))
    .map((item, idx) => ({
      rank: idx + 1,
      genre: item.genre,
      plays: item.plays,
      activeSeconds: item.activeSeconds,
      durationLabel: formatReplayDuration(item.activeSeconds),
    }));

  const genreMissingNotice =
    hasTimedDurationData && topGenres.length === 0
      ? 'Genre metadata was not present on your played tracks in this period. Tracks with genre tags will rank here automatically.'
      : null;

  const totalMinutes = Math.floor(totalActiveSeconds / 60);
  const totalHours = Math.round(totalMinutes / 60);

  return {
    timeRange,
    rangeSubtitle: getReplayRangeSubtitle(timeRange),
    totalMinutes,
    totalHours,
    totalActiveSeconds,
    playCount,
    peakListeningHourLabel,
    memberLabel,
    memberSince,
    topSongs,
    topArtists,
    topAlbums,
    topGenres,
    hasTimedDurationData,
    historyEventsInWindow,
    missingTrackingNotice,
    genreMissingNotice,
  };
}
