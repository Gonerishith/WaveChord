import React from 'react';
import { usePlaylistMenu } from '../../context/PlaylistMenuContext';
import { usePlaylistLongPress } from '../../hooks/usePlaylistLongPress';
import type { Playlist } from '../../types/music';

interface PlaylistInteractiveCardProps {
  playlist: Playlist;
  onOpen: () => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * Reusable interactive wrapper for playlist cards across WaveChord:
 * - Normal tap/click opens the playlist.
 * - Tap & hold (~450ms) opens the BitChord floating preview + Liquid Glass contextual menu.
 * - Right-click (desktop) and Shift+F10 / ContextMenu key open the contextual menu.
 * - Cancels automatically on scroll, prevents accidental navigation & text selection,
 *   and subtly dims the underlying card while its lifted preview is active.
 */
export const PlaylistInteractiveCard: React.FC<PlaylistInteractiveCardProps> = ({
  playlist,
  onOpen,
  className = '',
  children,
}) => {
  const { activeMenu, openPlaylistMenu } = usePlaylistMenu();
  const isLifted = activeMenu?.playlist.id === playlist.id;

  const gestureProps = usePlaylistLongPress({
    playlist,
    onTap: onOpen,
    onLongPress: openPlaylistMenu,
  });

  return (
    <button
      type="button"
      {...gestureProps}
      aria-haspopup="menu"
      aria-expanded={isLifted}
      className={`select-none [-webkit-touch-callout:none] [-webkit-user-select:none] transition-opacity duration-150 ${
        isLifted ? 'opacity-15' : ''
      } ${className}`}
    >
      {children}
    </button>
  );
};
