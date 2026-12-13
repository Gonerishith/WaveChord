import React from 'react';
import type { Track } from '../../types/music';
import { SongOptionsMenu, SongInfoModal } from '../SongOptionsMenu';

interface PlaylistSongMenuProps {
  track: Track | null;
  anchorY: number | null;
  playlistId: string;
  playlistName: string;
  playlistTracks: Track[];
  isEditablePlaylist: boolean;
  playlistReadOnlyReason?: string;
  onClose: () => void;
  onRemoveFromPlaylist?: (trackId: string) => void | Promise<unknown>;
  onOpenSongInfo?: (track: Track) => void;
  reduceMotion: boolean;
}

export const PlaylistSongMenu: React.FC<PlaylistSongMenuProps> = ({
  track,
  anchorY,
  playlistId,
  playlistTracks,
  isEditablePlaylist,
  playlistReadOnlyReason,
  onClose,
  onRemoveFromPlaylist,
  reduceMotion,
}) => {
  return (
    <SongOptionsMenu
      track={track}
      anchorY={anchorY}
      context="playlist"
      contextQueue={playlistTracks}
      playlistId={playlistId}
      playlistTracks={playlistTracks}
      isEditablePlaylist={isEditablePlaylist}
      playlistReadOnlyReason={playlistReadOnlyReason}
      onRemoveFromPlaylist={onRemoveFromPlaylist}
      onClose={onClose}
      reduceMotion={reduceMotion}
    />
  );
};

export { SongInfoModal };
