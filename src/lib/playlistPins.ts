/**
 * Lightweight client-side persistence for pinned playlist IDs and local song dislike feedback.
 * Scoped cleanly per account key in localStorage so IndexedDB schemas remain untouched.
 */

const PIN_PREFIX = 'wc_pinned_playlists_v1_';
const DISLIKE_PREFIX = 'wc_disliked_tracks_v1_';
const PIN_EVENT = 'wc-pinned-playlists-changed';

function safeStorageKey(prefix: string, accountKey?: string | null): string {
  const clean = (accountKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${prefix}${clean}`;
}

export function loadPinnedPlaylistIds(accountKey?: string | null): string[] {
  try {
    const raw = window.localStorage.getItem(safeStorageKey(PIN_PREFIX, accountKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function isPlaylistPinned(playlistId: string, accountKey?: string | null): boolean {
  return loadPinnedPlaylistIds(accountKey).includes(playlistId);
}

export function togglePinnedPlaylist(playlistId: string, accountKey?: string | null): boolean {
  const current = loadPinnedPlaylistIds(accountKey);
  const exists = current.includes(playlistId);
  const next = exists
    ? current.filter((id) => id !== playlistId)
    : [playlistId, ...current];
  try {
    window.localStorage.setItem(safeStorageKey(PIN_PREFIX, accountKey), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(PIN_EVENT, { detail: { accountKey, next } }));
  } catch {
    // Ignore storage quota errors
  }
  return !exists;
}

export function subscribePinnedPlaylists(listener: () => void): () => void {
  const onEvent = () => listener();
  window.addEventListener(PIN_EVENT, onEvent);
  window.addEventListener('storage', onEvent);
  return () => {
    window.removeEventListener(PIN_EVENT, onEvent);
    window.removeEventListener('storage', onEvent);
  };
}

const DISLIKE_EVENT = 'wc-disliked-tracks-changed';

export function loadDislikedTrackIds(accountKey?: string | null): string[] {
  try {
    const raw = window.localStorage.getItem(safeStorageKey(DISLIKE_PREFIX, accountKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function setTrackDisliked(
  trackId: string,
  disliked: boolean,
  accountKey?: string | null
): boolean {
  if (!trackId) return false;
  const current = loadDislikedTrackIds(accountKey);
  const next = disliked
    ? [trackId, ...current.filter((id) => id !== trackId)].slice(0, 500)
    : current.filter((id) => id !== trackId);
  try {
    window.localStorage.setItem(safeStorageKey(DISLIKE_PREFIX, accountKey), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(DISLIKE_EVENT, { detail: { accountKey, trackId, disliked, next } }));
  } catch {
    // Ignore storage quota errors
  }
  return disliked;
}

export function toggleDislikedTrack(trackId: string, accountKey?: string | null): boolean {
  const current = loadDislikedTrackIds(accountKey);
  const exists = current.includes(trackId);
  return setTrackDisliked(trackId, !exists, accountKey);
}

export function subscribeDislikedTracks(listener: () => void): () => void {
  const onEvent = () => listener();
  window.addEventListener(DISLIKE_EVENT, onEvent);
  window.addEventListener('storage', onEvent);
  return () => {
    window.removeEventListener(DISLIKE_EVENT, onEvent);
    window.removeEventListener('storage', onEvent);
  };
}
