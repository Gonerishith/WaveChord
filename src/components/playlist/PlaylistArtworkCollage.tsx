import React, { useMemo, useState } from 'react';
import { AppIcon } from '../AppIcon';
import { resolvePlaylistArtworkSources } from '../../lib/playlistTheme';
import type { Playlist } from '../../types/music';

interface PlaylistArtworkCollageProps {
  playlist: Playlist;
  className?: string;
  roundedClass?: string;
}

/**
 * BitChord-faithful square playlist cover:
 * - Renders custom playlist cover if present
 * - Otherwise builds an edge-to-edge 2x2 mosaic collage from the first 4 unique track artworks
 *   with zero internal gaps and zero internal rounding
 * - Gracefully handles 1–3 artworks or empty playlists
 */
export const PlaylistArtworkCollage: React.FC<PlaylistArtworkCollageProps> = React.memo(
  ({ playlist, className = 'w-[76vw] max-w-[320px] sm:max-w-[340px] aspect-square', roundedClass = 'rounded-[16px]' }) => {
    const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

    const { customCover, collageUrls } = useMemo(
      () => resolvePlaylistArtworkSources(playlist),
      [playlist]
    );

    const validCustom = customCover && !failedUrls[customCover] ? customCover : null;
    const validTiles = collageUrls.filter((u) => !failedUrls[u]);

    const markFailed = (url: string) => {
      setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
    };

    if (validCustom) {
      return (
        <div
          className={`relative overflow-hidden select-none shadow-[0_22px_52px_-16px_rgba(0,0,0,0.52)] ${roundedClass} ${className}`}
        >
          <img
            src={validCustom}
            alt={playlist.name}
            referrerPolicy="no-referrer"
            onError={() => markFailed(validCustom)}
            className="w-full h-full object-cover block"
          />
        </div>
      );
    }

    if (validTiles.length >= 4) {
      return (
        <div
          className={`relative overflow-hidden select-none grid grid-cols-2 grid-rows-2 gap-0 shadow-[0_22px_52px_-16px_rgba(0,0,0,0.52)] ${roundedClass} ${className}`}
        >
          {validTiles.slice(0, 4).map((src, idx) => (
            <img
              key={`${src}_${idx}`}
              src={src}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => markFailed(src)}
              className="w-full h-full object-cover block"
            />
          ))}
        </div>
      );
    }

    if (validTiles.length >= 1) {
      // Single clean full-bleed cover when fewer than 4 unique track artworks exist
      return (
        <div
          className={`relative overflow-hidden select-none shadow-[0_22px_52px_-16px_rgba(0,0,0,0.52)] ${roundedClass} ${className}`}
        >
          <img
            src={validTiles[0]}
            alt={playlist.name}
            referrerPolicy="no-referrer"
            onError={() => markFailed(validTiles[0])}
            className="w-full h-full object-cover block"
          />
        </div>
      );
    }

    return (
      <div
        className={`relative overflow-hidden select-none flex items-center justify-center bg-black/15 dark:bg-white/10 shadow-[0_22px_52px_-16px_rgba(0,0,0,0.42)] ${roundedClass} ${className}`}
      >
        <AppIcon name="playlist" className="w-16 h-16 opacity-50" />
      </div>
    );
  }
);

PlaylistArtworkCollage.displayName = 'PlaylistArtworkCollage';
