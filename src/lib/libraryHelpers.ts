import type { ArtistSummary, HistoryEntry, Track } from '../types/music';
import { filterGenuineMusicArtists, isGenuineMusicArtist, isMusicOnlyTrack } from './musicFilter';

export function getCanonicalTrackKey(track: Pick<Track, 'id' | 'videoId' | 'playbackRef'>): string {
  const videoId = String(track.videoId || '').trim();
  if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return `yt:${videoId}`;
  }
  const ref = String(track.playbackRef || '').trim();
  if (ref && /^[a-zA-Z0-9_-]{11}$/.test(ref)) {
    return `yt:${ref}`;
  }
  return String(track.id || '').trim();
}

/**
 * Deduplicates tracks across progressive continuation pages while preserving
 * first-seen order.
 */
export function mergeUniqueTracks(existing: Track[], incoming: Track[]): Track[] {
  if (incoming.length === 0) return existing;
  const seenIds = new Set<string>();
  const out: Track[] = [];
  for (const t of existing) {
    if (!t?.id) continue;
    const key = t.id;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    out.push(t);
  }
  for (const t of incoming) {
    if (!t?.id) continue;
    const key = t.id;
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    out.push(t);
  }
  return out;
}

/**
 * Merges device-local WaveChord listening history with synced YouTube Music
 * listening history while:
 * - Keeping `source: 'local' | 'youtube_music'` explicitly identifiable.
 * - Preserving actual `playedAt` timestamps on local events and `null` on
 *   remote TV history events (never fabricating timestamps).
 * - Preserving legitimate repeated listening events from device-local history.
 * - Avoiding duplicate representations when a remote item clearly mirrors a
 *   recent local play of the exact same track.
 */
export function mergeListeningHistory(
  localEntries: HistoryEntry[],
  remoteTracks: Track[],
  ytProfileId?: string | null
): HistoryEntry[] {
  const sortedLocal = [...localEntries]
    .filter((entry) => Boolean(entry?.track?.id) && isMusicOnlyTrack(entry.track, 'history'))
    .sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0));

  if (!remoteTracks || remoteTracks.length === 0) {
    return sortedLocal;
  }

  // Track recent local canonical keys (top 12 local plays) so an immediately echoed
  // remote item isn't shown twice right next to the local event, while still keeping
  // distinct historical local repeats intact.
  const recentLocalKeys = new Set<string>();
  for (const localEntry of sortedLocal.slice(0, 12)) {
    const canon = getCanonicalTrackKey(localEntry.track);
    if (canon) recentLocalKeys.add(canon);
    recentLocalKeys.add(localEntry.track.id);
  }

  const remoteEntries: HistoryEntry[] = [];
  const seenRemoteKeys = new Set<string>();
  const profileScope = (ytProfileId || 'default').trim();

  for (let idx = 0; idx < remoteTracks.length; idx++) {
    const track = remoteTracks[idx];
    if (!track?.id || !isMusicOnlyTrack(track, 'history')) continue;
    const canon = getCanonicalTrackKey(track);
    if (seenRemoteKeys.has(canon) || seenRemoteKeys.has(track.id)) continue;
    if (recentLocalKeys.has(canon) || recentLocalKeys.has(track.id)) continue;
    seenRemoteKeys.add(canon);
    seenRemoteKeys.add(track.id);
    remoteEntries.push({
      eventId: `ytm_hist:${profileScope}:${idx}:${track.id}`,
      track,
      playedAt: null,
      source: 'youtube_music',
      ytProfileId: profileScope,
      remoteOrderIndex: idx,
    });
  }

  return [...sortedLocal, ...remoteEntries];
}

function normalizeRecentsSegment(value?: string | null): string {
  return String(value || '')
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9()\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getSemanticTrackDedupKey(track: Pick<Track, 'title' | 'artist'>): string {
  const title = normalizeRecentsSegment(track.title);
  const primaryArtist = normalizeRecentsSegment(
    String(track.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
  );
  if (!title || !primaryArtist) return '';
  return `meta:${title}::${primaryArtist}`;
}

export function chunkRecentsColumns(tracks: Track[], groupSize = 4): Track[][] {
  const safeSize = Math.max(1, Math.floor(groupSize));
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const columns: Track[][] = [];
  for (let i = 0; i < tracks.length; i += safeSize) {
    columns.push(tracks.slice(i, i + safeSize));
  }
  return columns;
}

/**
 * Builds the Recently Played track strip for HomeView.
 * - Sorts local history strictly by actual `playedAt` timestamp (newest first).
 * - Deduplicates inconsistent track IDs pointing to the same recording across sources.
 * - Never injects recommendations unless a caller explicitly supplies fallbackTracks.
 */
export function buildRecentlyPlayedTracks(
  localEntries: HistoryEntry[],
  remoteTracks: Track[],
  fallbackTracks: Track[] = [],
  limit = 12
): Track[] {
  const safeLimit = Math.max(1, limit);
  const sortedLocal = [...(localEntries || [])].sort(
    (a, b) => (b?.playedAt ?? 0) - (a?.playedAt ?? 0)
  );

  const localUnique: Track[] = [];
  const seenKeys = new Set<string>();

  const registerIfNew = (track: Track | null | undefined, target: Track[]): boolean => {
    if (!track?.id || !isMusicOnlyTrack(track, 'history')) return false;
    const canon = getCanonicalTrackKey(track);
    const semantic = getSemanticTrackDedupKey(track);
    const isDuplicate =
      seenKeys.has(track.id) ||
      (canon && seenKeys.has(canon)) ||
      (semantic && seenKeys.has(semantic));
    seenKeys.add(track.id);
    if (canon) seenKeys.add(canon);
    if (semantic) seenKeys.add(semantic);
    if (isDuplicate) {
      return false;
    }
    target.push(track);
    return true;
  };

  for (const entry of sortedLocal) {
    registerIfNew(entry?.track, localUnique);
  }

  const remoteUnique: Track[] = [];
  for (const track of remoteTracks || []) {
    registerIfNew(track, remoteUnique);
  }

  if (localUnique.length === 0 && remoteUnique.length === 0) {
    return (fallbackTracks || []).slice(0, safeLimit);
  }

  if (remoteUnique.length === 0) {
    return localUnique.slice(0, safeLimit);
  }

  if (localUnique.length === 0) {
    return remoteUnique.slice(0, safeLimit);
  }

  // Reserve up to 4 slots for genuine remote YTM history when local history exceeds limit,
  // while keeping most-recent local WaveChord plays first.
  const reservedRemoteSlots = Math.min(4, remoteUnique.length, Math.floor(safeLimit / 2));
  const maxLocalSlots = Math.max(safeLimit - reservedRemoteSlots, safeLimit - remoteUnique.length);
  const chosenLocal = localUnique.slice(0, Math.min(localUnique.length, maxLocalSlots));
  const remainingSlots = Math.max(0, safeLimit - chosenLocal.length);
  const chosenRemote = remoteUnique.slice(0, remainingSlots);
  return [...chosenLocal, ...chosenRemote];
}

export interface LibraryArtistItem {
  id: string;
  name: string;
  artwork?: string;
  trackCount: number;
  isFavorited: boolean;
  followerCount?: number;
  hasNavigableId: boolean;
}

/**
 * Aggregates artists from followed/favorite artists, liked songs, listening history,
 * and local audio files without imposing an arbitrary 12-artist cutoff.
 */
export function buildLibraryArtistsList(
  favoriteArtists: ArtistSummary[],
  likedTracks: Track[],
  historyEntries: HistoryEntry[],
  localTracks: Track[]
): LibraryArtistItem[] {
  const map = new Map<string, LibraryArtistItem>();

  const cleanFavoriteArtists = filterGenuineMusicArtists(favoriteArtists, likedTracks);

  for (const a of cleanFavoriteArtists || []) {
    const name = String(a?.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    map.set(key, {
      id: a.id || `art_${key}`,
      name,
      artwork: a.artwork || undefined,
      trackCount: 0,
      isFavorited: true,
      followerCount: typeof a.followerCount === 'number' && a.followerCount > 0 ? a.followerCount : undefined,
      hasNavigableId: Boolean(a.id && !a.id.startsWith('art_')),
    });
  }

  const seenTrackIds = new Set<string>();
  const allTracks: Track[] = [
    ...(likedTracks || []),
    ...(historyEntries || [])
      .map((h) => h.track)
      .filter((t) => isMusicOnlyTrack(t, 'history')),
    ...(localTracks || []),
  ];

  for (const t of allTracks) {
    if (!t?.id || !t.artist) continue;
    if (seenTrackIds.has(t.id)) continue;
    seenTrackIds.add(t.id);

    const primaryArtist = t.artist.split(',')[0]?.trim() || t.artist.trim();
    if (!primaryArtist || /^unknown artist$/i.test(primaryArtist)) continue;
    if (!isGenuineMusicArtist({ name: primaryArtist })) continue;
    const key = primaryArtist.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.trackCount += 1;
      if (!existing.artwork && t.artwork) existing.artwork = t.artwork;
    } else {
      map.set(key, {
        id: `art_${key}`,
        name: primaryArtist,
        artwork: t.artwork || undefined,
        trackCount: 1,
        isFavorited: false,
        hasNavigableId: false,
      });
    }
  }

  // Keep followed/favorite artists first, then sort by track count descending
  return Array.from(map.values()).sort((a, b) => {
    if (a.isFavorited !== b.isFavorited) return a.isFavorited ? -1 : 1;
    return b.trackCount - a.trackCount || a.name.localeCompare(b.name);
  });
}

/**
 * Formats ONLY verified user playback counts from local WaveChord telemetry.
 * Never fabricates play metrics when no real play count exists.
 */
export function formatRealTrackPlayMetric(userPlayCount: number): string | null {
  if (!Number.isFinite(userPlayCount) || userPlayCount <= 0) {
    return null;
  }
  const count = Math.floor(userPlayCount);
  if (count >= 3) {
    return `${count} plays · In rotation`;
  }
  return count === 1 ? '1 play' : `${count} plays`;
}
