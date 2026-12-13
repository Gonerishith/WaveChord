import type { Playlist, Track } from '../types/music';

export interface PlaylistEditability {
  editable: boolean;
  reason?: string;
}

/**
 * Determines whether a playlist can be modified (adding, removing, or reordering tracks)
 * and provides an honest user-facing explanation when editing is unsupported.
 */
export function getPlaylistEditability(
  playlist: Playlist | null | undefined
): PlaylistEditability {
  if (!playlist) {
    return { editable: false, reason: 'Playlist unavailable' };
  }
  if (playlist.source === 'youtube_music' || playlist.id.startsWith('ytm_lib_pl_')) {
    return {
      editable: false,
      reason: 'YouTube Music playlists are read-only',
    };
  }
  if (playlist.isSystemMix) {
    return {
      editable: false,
      reason: 'Auto-generated mix is read-only',
    };
  }
  if (playlist.source === 'spotify') {
    return {
      editable: false,
      reason: 'Spotify playlists are read-only',
    };
  }
  if (playlist.readOnly) {
    return {
      editable: false,
      reason: 'This playlist is read-only',
    };
  }
  return { editable: true };
}

/**
 * Checks whether a track belongs to the given playlist using its stable track identifier.
 */
export function isTrackInPlaylist(
  playlistTracks: readonly Track[] | null | undefined,
  trackId: string | null | undefined
): boolean {
  if (!trackId || !Array.isArray(playlistTracks) || playlistTracks.length === 0) {
    return false;
  }
  return playlistTracks.some((item) => item && item.id === trackId);
}

export interface RemoveTrackResult {
  changed: boolean;
  removedTrack: Track | null;
  updatedPlaylist: Playlist;
}

/**
 * Pure helper that removes ONLY the track matching `trackId` from a single playlist,
 * synchronizing `trackCount`, `updatedAt`, and auto-derived cover `artwork`.
 */
export function removeTrackByIdFromPlaylist(
  playlist: Playlist,
  trackId: string,
  now = Date.now()
): RemoveTrackResult {
  const existingIndex = playlist.tracks.findIndex((t) => t.id === trackId);
  if (existingIndex === -1) {
    return {
      changed: false,
      removedTrack: null,
      updatedPlaylist: playlist,
    };
  }

  const removedTrack = playlist.tracks[existingIndex];
  const nextTracks = playlist.tracks.filter((t) => t.id !== trackId);

  // If the playlist cover was auto-copied from the removed track, advance it cleanly
  // without overwriting a distinct custom cover image.
  const removedArt = (removedTrack.artwork || '').trim();
  const currentArt = (playlist.artwork || '').trim();
  const remainingHasCurrentArt =
    Boolean(currentArt) &&
    nextTracks.some((t) => (t.artwork || '').trim() === currentArt);

  let nextArtwork = playlist.artwork;
  if (currentArt && removedArt && currentArt === removedArt && !remainingHasCurrentArt) {
    nextArtwork = nextTracks[0]?.artwork;
  }

  const updatedPlaylist: Playlist = {
    ...playlist,
    tracks: nextTracks,
    trackCount: nextTracks.length,
    artwork: nextArtwork,
    updatedAt: now,
  };

  return {
    changed: true,
    removedTrack,
    updatedPlaylist,
  };
}
