import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { PlaylistCardRect } from '../hooks/usePlaylistLongPress';
import type { Playlist } from '../types/music';

export interface ActivePlaylistContextMenu {
  playlist: Playlist;
  originRect: PlaylistCardRect;
}

interface PlaylistMenuContextValue {
  activeMenu: ActivePlaylistContextMenu | null;
  openPlaylistMenu: (playlist: Playlist, originRect: PlaylistCardRect) => void;
  closePlaylistMenu: () => void;
  pendingReorderPlaylistId: string | null;
  requestOpenPlaylistReorder: (playlistId: string) => void;
  consumePendingReorderPlaylistId: (playlistId: string) => boolean;
}

const PlaylistMenuContext = createContext<PlaylistMenuContextValue | null>(null);

export const PlaylistMenuProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeMenu, setActiveMenu] = useState<ActivePlaylistContextMenu | null>(null);
  const [pendingReorderPlaylistId, setPendingReorderPlaylistId] = useState<string | null>(null);

  const openPlaylistMenu = useCallback((playlist: Playlist, originRect: PlaylistCardRect) => {
    setActiveMenu({ playlist, originRect });
  }, []);

  const closePlaylistMenu = useCallback(() => {
    setActiveMenu(null);
  }, []);

  const requestOpenPlaylistReorder = useCallback((playlistId: string) => {
    setPendingReorderPlaylistId(playlistId);
  }, []);

  const consumePendingReorderPlaylistId = useCallback(
    (playlistId: string): boolean => {
      if (pendingReorderPlaylistId === playlistId) {
        setPendingReorderPlaylistId(null);
        return true;
      }
      return false;
    },
    [pendingReorderPlaylistId]
  );

  const value = useMemo<PlaylistMenuContextValue>(
    () => ({
      activeMenu,
      openPlaylistMenu,
      closePlaylistMenu,
      pendingReorderPlaylistId,
      requestOpenPlaylistReorder,
      consumePendingReorderPlaylistId,
    }),
    [
      activeMenu,
      openPlaylistMenu,
      closePlaylistMenu,
      pendingReorderPlaylistId,
      requestOpenPlaylistReorder,
      consumePendingReorderPlaylistId,
    ]
  );

  return (
    <PlaylistMenuContext.Provider value={value}>
      {children}
    </PlaylistMenuContext.Provider>
  );
};

export function usePlaylistMenu(): PlaylistMenuContextValue {
  const ctx = useContext(PlaylistMenuContext);
  if (!ctx) {
    throw new Error('usePlaylistMenu must be used inside PlaylistMenuProvider');
  }
  return ctx;
}
