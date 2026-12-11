import type { ArtistSummary, HistoryEntry, Track } from '../types/music';
import { isMusicOnlyTrack } from './musicFilter';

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

/**
 * Builds the Recently Played track strip for HomeView.
 * Unlike the previous fallback that dropped remote YouTube Music history once
 * 3 local tracks existed, this blends recent local plays with non-duplicate
 * remote YouTube Music history so both sources remain visible without duplicates.
 */
export function buildRecentlyPlayedTracks(
  localEntries: HistoryEntry[],
  remoteTracks: Track[],
  fallbackTracks: Track[],
  limit = 12
): Track[] {
  const safeLimit = Math.max(1, limit);
  const localUnique: Track[] = [];
  const seenLocalKeys = new Set<string>();

  for (const entry of localEntries) {
    const track = entry?.track;
    if (!track?.id || !isMusicOnlyTrack(track, 'history')) continue;
    const canon = getCanonicalTrackKey(track);
    if (seenLocalKeys.has(canon) || seenLocalKeys.has(track.id)) continue;
    seenLocalKeys.add(canon);
    seenLocalKeys.add(track.id);
    localUnique.push(track);
  }

  const remoteUnique: Track[] = [];
  const seenRemoteKeys = new Set<string>(seenLocalKeys);
  for (const track of remoteTracks || []) {
    if (!track?.id || !isMusicOnlyTrack(track, 'history')) continue;
    const canon = getCanonicalTrackKey(track);
    if (seenRemoteKeys.has(canon) || seenRemoteKeys.has(track.id)) continue;
    seenRemoteKeys.add(canon);
    seenRemoteKeys.add(track.id);
    remoteUnique.push(track);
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

  // Reserve up to 4 slots for remote YTM history when local history exceeds limit,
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

  for (const a of favoriteArtists || []) {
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
