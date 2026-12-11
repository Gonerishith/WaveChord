import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpDown,
  ChevronRight,
  CircleArrowDown,
  ListEnd,
  ListStart,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Play,
  Share,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { usePlaylistMenu } from '../../context/PlaylistMenuContext';
import { canTrackAttemptOfflineDownload } from '../../lib/audioMetadataExport';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import { isPlaylistPinned, togglePinnedPlaylist } from '../../lib/playlistPins';
import { extractPlaylistPalette, getInitialPlaylistPalette } from '../../lib/playlistTheme';
import { PlaylistArtworkCollage } from './PlaylistArtworkCollage';
import { ConfirmActionModal, RenamePlaylistModal } from './PlaylistPopovers';
import type { Playlist, Track } from '../../types/music';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * BitChord-style Floating Playlist Preview + 12-Action Liquid Glass Contextual Menu.
 * Matches attached reference screenshot:
 * - Soft dimmed + blurred backdrop keeping ambient artwork colors subtly visible.
 * - Lifted playlist card preview in sharp focus preserving artwork, proportions, pin indicator, title, owner & track count.
 * - Floating Liquid Glass menu immediately beneath the preview with viewport-safe repositioning & internal scrolling.
 * - Exact 12 actions wired to genuine existing WaveChord handlers + accurate read-only/offline protection.
 * - System Back button, Escape, and tap-outside dismissal preserving scroll position & ongoing playback.
 */
export const PlaylistContextMenuOverlay: React.FC = () => {
  const {
    user,
    ytMusicStatus,
    preferences,
    playlists,
    shuffle,
    playTrack,
    toggleShuffle,
    addTracksToQueue,
    downloadPlaylistForOffline,
    offlineFiles,
    localFiles,
    isPlaylistSubscribedForOffline,
    removeStoredAudio,
    renamePlaylist,
    deletePlaylist,
    loadRemotePlaylistTracks,
    loadingRemotePlaylistId,
    setSelectedPlaylistId,
    setActiveSection,
    pushToast,
  } = useWaveChord();

  const {
    activeMenu,
    closePlaylistMenu,
    requestOpenPlaylistReorder,
  } = usePlaylistMenu();

  const accountKey = user?.uid || 'default';
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  // Resolve live playlist object so track loads, renames, pins, and downloads stay 100% reactive
  const livePlaylist = useMemo<Playlist | null>(() => {
    if (!activeMenu) return null;
    return playlists.find((p) => p.id === activeMenu.playlist.id) || activeMenu.playlist;
  }, [activeMenu, playlists]);

  const [isPinned, setIsPinned] = useState(false);
  const [paletteRgb, setPaletteRgb] = useState<{
    rgb: [number, number, number];
    secondaryRgb: [number, number, number];
  }>({ rgb: [120, 62, 118], secondaryRgb: [62, 34, 72] });

  // Secondary dialogs (kept alive even after main contextual menu closes)
  const [renameTarget, setRenameTarget] = useState<Playlist | null>(null);
  const [deletePlaylistTarget, setDeletePlaylistTarget] = useState<Playlist | null>(null);
  const [deleteDownloadTarget, setDeleteDownloadTarget] = useState<{
    playlist: Playlist;
    removableTracks: Track[];
    protectedCount: number;
  } | null>(null);

  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  // Track synthetic history entry for Android/browser system Back button dismissal
  const historyPushedRef = useRef(false);
  const closingFromPopStateRef = useRef(false);

  // Keep viewport metrics live on resize / orientation change
  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Sync pin status & trigger background remote playlist track load when opened
  useEffect(() => {
    if (!livePlaylist) return;
    setIsPinned(isPlaylistPinned(livePlaylist.id, accountKey));
    setPaletteRgb(getInitialPlaylistPalette(livePlaylist));

    const ctrl = new AbortController();
    extractPlaylistPalette(livePlaylist, ctrl.signal)
      .then((pal) => {
        if (!ctrl.signal.aborted) setPaletteRgb(pal);
      })
      .catch(() => {});

    if (
      livePlaylist.source === 'youtube_music' &&
      !livePlaylist.tracksLoaded &&
      loadingRemotePlaylistId !== livePlaylist.id
    ) {
      void loadRemotePlaylistTracks(livePlaylist.id);
    }

    return () => ctrl.abort();
  }, [livePlaylist?.id, accountKey]);

  // System Back button & Escape dismissal
  const dismissMenu = useCallback(() => {
    closePlaylistMenu();
  }, [closePlaylistMenu]);

  useEffect(() => {
    if (!activeMenu) {
      // If menu was closed via UI/Escape while our synthetic history entry is still active, pop it cleanly
      if (historyPushedRef.current && !closingFromPopStateRef.current) {
        historyPushedRef.current = false;
        try {
          if (window.history.state && window.history.state.__wcPlaylistMenu) {
            window.history.back();
          }
        } catch {
          // Ignore history errors in restricted iframes
        }
      }
      closingFromPopStateRef.current = false;
      return;
    }

    // Push a lightweight synthetic history state so mobile system Back closes the menu first
    if (!historyPushedRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __wcPlaylistMenu: true },
          ''
        );
        historyPushedRef.current = true;
      } catch {
        historyPushedRef.current = false;
      }
    }

    const onPopState = () => {
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        closingFromPopStateRef.current = true;
        closePlaylistMenu();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissMenu();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeMenu, closePlaylistMenu, dismissMenu]);

  // Compute offline download state & shared-playlist protection for the active playlist
  const downloadAnalysis = useMemo(() => {
    if (!livePlaylist) {
      return {
        hasEligible: false,
        downloadedTracks: [] as Track[],
        removableTracks: [] as Track[],
        protectedCount: 0,
      };
    }

    const offlineIdSet = new Set(offlineFiles.map((f) => f.id));
    const userLocalIdSet = new Set(localFiles.map((f) => f.id));

    // Tracks downloaded specifically in WaveChord's offline store (excluding user-imported local audio)
    const downloadedTracks = livePlaylist.tracks.filter(
      (t) =>
        t.provider !== 'local' &&
        !userLocalIdSet.has(t.id) &&
        offlineIdSet.has(t.id)
    );

    // Protect downloads that are still required by ANY other offline playlist
    // (either another offline-subscribed playlist OR another playlist containing downloaded offline tracks)
    const protectedByOtherPlaylists = new Set<string>();
    for (const other of playlists) {
      if (other.id === livePlaylist.id) continue;
      const otherIsOfflinePlaylist =
        isPlaylistSubscribedForOffline(other.id) ||
        other.tracks.some((t) => offlineIdSet.has(t.id));
      if (!otherIsOfflinePlaylist) continue;
      for (const t of other.tracks) {
        if (offlineIdSet.has(t.id)) {
          protectedByOtherPlaylists.add(t.id);
        }
      }
    }

    const removableTracks = downloadedTracks.filter(
      (t) => !protectedByOtherPlaylists.has(t.id)
    );
    const protectedCount = downloadedTracks.length - removableTracks.length;
    const hasEligible = livePlaylist.tracks.some((t) => canTrackAttemptOfflineDownload(t));

    return {
      hasEligible,
      downloadedTracks,
      removableTracks,
      protectedCount,
    };
  }, [livePlaylist, offlineFiles, localFiles, playlists, isPlaylistSubscribedForOffline]);

  // Compute safe, BitChord-faithful layout geometry for the lifted preview + menu underneath
  const layout = useMemo(() => {
    if (!activeMenu) return null;
    const { originRect } = activeMenu;
    const vw = viewport.w;
    const vh = viewport.h;
    const edgePad = 16;
    const safeTop = 52;
    const safeBottom = 20;
    const gap = 12;

    // Match original playlist card proportions cleanly
    const previewW = Math.round(clamp(originRect.width || 170, 158, 192));
    const previewH = previewW + 56;
    const menuW = Math.round(Math.min(264, vw - edgePad * 2));

    // Horizontal alignment: align left with card if it fits, else align cleanly to right edge
    const preferRightAlign = originRect.left + originRect.width * 0.5 > vw * 0.58;
    const maxBlockW = Math.max(previewW, menuW);

    let blockLeft: number;
    if (preferRightAlign) {
      const rightEdge = clamp(originRect.left + originRect.width, maxBlockW + edgePad, vw - edgePad);
      blockLeft = rightEdge - maxBlockW;
    } else {
      blockLeft = clamp(originRect.left, edgePad, vw - maxBlockW - edgePad);
    }

    const previewLeft = preferRightAlign ? blockLeft + (maxBlockW - previewW) : blockLeft;
    const menuLeft = preferRightAlign ? blockLeft + (maxBlockW - menuW) : blockLeft;

    // Vertical placement: lift card smoothly near its origin, sliding up if needed so menu has generous room underneath
    const desiredMenuMinH = Math.min(540, vh - safeTop - safeBottom - previewH - gap);
    const maxPreviewTop = Math.max(safeTop, vh - safeBottom - previewH - gap - Math.max(250, desiredMenuMinH));
    const previewTop = Math.round(clamp(originRect.top, safeTop, maxPreviewTop));
    const menuTop = previewTop + previewH + gap;
    const menuMaxHeight = Math.max(220, vh - safeBottom - menuTop);

    // Compute initial delta from originRect for smooth lift spring
    const initDx = originRect.left - previewLeft;
    const initDy = originRect.top - previewTop;

    return {
      previewW,
      previewH,
      previewLeft,
      previewTop,
      menuW,
      menuLeft,
      menuTop,
      menuMaxHeight,
      initDx,
      initDy,
      preferRightAlign,
    };
  }, [activeMenu, viewport]);

  const isLoadingTracks = Boolean(
    livePlaylist && loadingRemotePlaylistId === livePlaylist.id
  );
  const isEditable = Boolean(
    livePlaylist && !livePlaylist.readOnly && livePlaylist.source !== 'youtube_music'
  );
  const totalTrackCount = livePlaylist
    ? livePlaylist.tracks.length > 0
      ? livePlaylist.tracks.length
      : (livePlaylist.trackCount ?? 0)
    : 0;
  const ownerDisplay = useMemo(() => {
    if (!livePlaylist) return '';
    if (livePlaylist.ownerName?.trim()) return livePlaylist.ownerName.trim();
    if (livePlaylist.source === 'youtube_music') {
      return ytMusicStatus?.activeProfile?.name || 'YouTube Music';
    }
    return user?.displayName?.trim() || 'You';
  }, [livePlaylist, ytMusicStatus?.activeProfile?.name, user?.displayName]);

  // Action Handlers (100% wired to genuine existing WaveChord handlers)
  const ensureTracksOrNotify = (pl: Playlist): Track[] | null => {
    if (pl.tracks.length > 0) return pl.tracks;
    if (pl.source === 'youtube_music' && !pl.tracksLoaded) {
      void loadRemotePlaylistTracks(pl.id);
      pushToast('Loading playlist tracks — please try again in a moment.', 'info');
      return null;
    }
    pushToast('This playlist has no tracks yet.', 'info');
    return null;
  };

  const handlePlay = () => {
    if (!livePlaylist) return;
    const tracks = ensureTracksOrNotify(livePlaylist);
    if (!tracks) return;
    dismissMenu();
    void playTrack(tracks[0], tracks);
  };

  const handleShuffle = () => {
    if (!livePlaylist) return;
    const tracks = ensureTracksOrNotify(livePlaylist);
    if (!tracks) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (!shuffle) {
      toggleShuffle();
    }
    dismissMenu();
    void playTrack(shuffled[0], shuffled);
  };

  const handlePlayNext = () => {
    if (!livePlaylist) return;
    const tracks = ensureTracksOrNotify(livePlaylist);
    if (!tracks) return;
    dismissMenu();
    addTracksToQueue(tracks, true, livePlaylist.name);
  };

  const handleAddToQueue = () => {
    if (!livePlaylist) return;
    const tracks = ensureTracksOrNotify(livePlaylist);
    if (!tracks) return;
    dismissMenu();
    addTracksToQueue(tracks, false, livePlaylist.name);
  };

  const handleDownloadAll = () => {
    if (!livePlaylist) return;
    const tracks = ensureTracksOrNotify(livePlaylist);
    if (!tracks) return;
    dismissMenu();
    void downloadPlaylistForOffline(livePlaylist);
  };

  const handleOpenPlaylist = () => {
    if (!livePlaylist) return;
    const targetId = livePlaylist.id;
    dismissMenu();
    setSelectedPlaylistId(targetId);
    setActiveSection('playlists');
  };

  const handleShare = async () => {
    if (!livePlaylist) return;
    const hasPublicYtmUrl =
      livePlaylist.source === 'youtube_music' && Boolean(livePlaylist.remotePlaylistId);
    const shareUrl = hasPublicYtmUrl
      ? `https://music.youtube.com/playlist?list=${encodeURIComponent(
          livePlaylist.remotePlaylistId!
        )}`
      : undefined;
    const summaryText = shareUrl
      ? `${livePlaylist.name} — ${shareUrl}`
      : `${livePlaylist.name} (${totalTrackCount} ${
          totalTrackCount === 1 ? 'track' : 'tracks'
        } in WaveChord)`;

    dismissMenu();
    try {
      if (navigator.share) {
        await navigator.share(
          shareUrl
            ? { title: livePlaylist.name, text: livePlaylist.name, url: shareUrl }
            : { title: livePlaylist.name, text: summaryText }
        );
      } else {
        await navigator.clipboard.writeText(shareUrl || summaryText);
        pushToast(
          shareUrl
            ? 'Playlist link copied to clipboard.'
            : 'Playlist details copied to clipboard.',
          'success'
        );
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const handleTogglePin = () => {
    if (!livePlaylist) return;
    const nextPinned = togglePinnedPlaylist(livePlaylist.id, accountKey);
    setIsPinned(nextPinned);
    pushToast(
      nextPinned
        ? `Pinned "${livePlaylist.name}" to top of Playlists.`
        : `Unpinned "${livePlaylist.name}".`,
      'success'
    );
    dismissMenu();
  };

  const handleRename = () => {
    if (!livePlaylist || !isEditable) return;
    const pl = livePlaylist;
    dismissMenu();
    setRenameTarget(pl);
  };

  const handleReorder = () => {
    if (!livePlaylist || !isEditable || livePlaylist.tracks.length < 2) return;
    const targetId = livePlaylist.id;
    dismissMenu();
    requestOpenPlaylistReorder(targetId);
    setSelectedPlaylistId(targetId);
    setActiveSection('playlists');
  };

  const handleDeletePlaylistRequest = () => {
    if (!livePlaylist || !isEditable) return;
    const pl = livePlaylist;
    dismissMenu();
    setDeletePlaylistTarget(pl);
  };

  const handleDeleteDownloadRequest = () => {
    if (!livePlaylist || downloadAnalysis.removableTracks.length === 0) return;
    const pl = livePlaylist;
    const { removableTracks, protectedCount } = downloadAnalysis;
    dismissMenu();
    setDeleteDownloadTarget({
      playlist: pl,
      removableTracks,
      protectedCount,
    });
  };

  // Exact 12 Menu Items in Exact Reference Order
  const menuItems = (() => {
    if (!livePlaylist) return [];
    const hasLoadedTracks = livePlaylist.tracks.length > 0;
    const waitingForRemote =
      livePlaylist.source === 'youtube_music' && !livePlaylist.tracksLoaded;
    const playbackReady = hasLoadedTracks || waitingForRemote;
    const canDownload =
      (hasLoadedTracks && downloadAnalysis.hasEligible) || waitingForRemote;
    const canReorder = isEditable && livePlaylist.tracks.length >= 2;
    const canDeleteDownload = downloadAnalysis.removableTracks.length > 0;

    return [
      {
        id: 'play',
        label: 'Play',
        subtitle: waitingForRemote && isLoadingTracks ? 'Loading tracks...' : undefined,
        icon: isLoadingTracks && !hasLoadedTracks ? (
          <Loader2 className="w-[19px] h-[19px] animate-spin stroke-[1.85]" />
        ) : (
          <Play className="w-[19px] h-[19px] stroke-[1.85]" />
        ),
        disabled: !playbackReady,
        onClick: handlePlay,
      },
      {
        id: 'shuffle',
        label: 'Shuffle',
        icon: <Shuffle className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !playbackReady,
        onClick: handleShuffle,
      },
      {
        id: 'play_next',
        label: 'Play next',
        icon: <ListStart className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !playbackReady,
        onClick: handlePlayNext,
      },
      {
        id: 'add_to_queue',
        label: 'Add to queue',
        icon: <ListEnd className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !playbackReady,
        onClick: handleAddToQueue,
      },
      {
        id: 'download_all',
        label: 'Download all',
        subtitle:
          hasLoadedTracks && !downloadAnalysis.hasEligible
            ? 'Source restricts offline downloads'
            : undefined,
        icon: <CircleArrowDown className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !canDownload,
        onClick: handleDownloadAll,
      },
      {
        id: 'open_playlist',
        label: 'Open playlist',
        icon: <ChevronRight className="w-[19px] h-[19px] stroke-[1.95]" />,
        disabled: false,
        onClick: handleOpenPlaylist,
      },
      {
        id: 'share',
        label: 'Share',
        icon: <Share className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: false,
        onClick: () => void handleShare(),
      },
      {
        id: 'pin',
        label: isPinned ? 'Unpin' : 'Pin',
        icon: isPinned ? (
          <PinOff className="w-[19px] h-[19px] stroke-[1.85]" />
        ) : (
          <Pin className="w-[19px] h-[19px] stroke-[1.85]" />
        ),
        disabled: false,
        onClick: handleTogglePin,
      },
      {
        id: 'rename',
        label: 'Rename',
        subtitle: !isEditable ? 'Imported playlist is read-only' : undefined,
        icon: <Pencil className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !isEditable,
        onClick: handleRename,
      },
      {
        id: 'reorder',
        label: 'Reorder songs',
        subtitle: !isEditable
          ? 'Imported playlist is read-only'
          : livePlaylist.tracks.length < 2
          ? 'Needs at least 2 tracks'
          : undefined,
        icon: <ArrowUpDown className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !canReorder,
        onClick: handleReorder,
      },
      {
        id: 'delete_playlist',
        label: 'Delete playlist',
        subtitle: !isEditable ? 'Imported playlist is read-only' : undefined,
        icon: <Trash2 className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !isEditable,
        danger: isEditable,
        onClick: handleDeletePlaylistRequest,
      },
      {
        id: 'delete_download',
        label: 'Delete download',
        subtitle:
          downloadAnalysis.removableTracks.length > 0
            ? `${downloadAnalysis.removableTracks.length} offline ${
                downloadAnalysis.removableTracks.length === 1 ? 'track' : 'tracks'
              }`
            : downloadAnalysis.protectedCount > 0
            ? 'Kept for other offline playlists'
            : 'No offline downloads',
        icon: <Trash2 className="w-[19px] h-[19px] stroke-[1.85]" />,
        disabled: !canDeleteDownload,
        onClick: handleDeleteDownloadRequest,
      },
    ];
  })();

  const noAnim = reduceMotion || prefersSystemReducedMotion();

  const ambientCssVars = {
    '--wc-dynamic-r': String(paletteRgb.rgb[0]),
    '--wc-dynamic-g': String(paletteRgb.rgb[1]),
    '--wc-dynamic-b': String(paletteRgb.rgb[2]),
    '--wc-dynamic2-r': String(paletteRgb.secondaryRgb[0]),
    '--wc-dynamic2-g': String(paletteRgb.secondaryRgb[1]),
    '--wc-dynamic2-b': String(paletteRgb.secondaryRgb[2]),
  } as React.CSSProperties;

  return (
    <>
      <AnimatePresence>
        {activeMenu && livePlaylist && layout && (
          <div
            key={`playlist-context-overlay-${livePlaylist.id}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Actions for ${livePlaylist.name}`}
            style={ambientCssVars}
            className="fixed inset-0 z-[90] select-none"
          >
            {/* Dimmed & Softly Blurred Backdrop keeping surrounding artwork colors subtly visible */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: noAnim ? 0.08 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={dismissMenu}
              onContextMenu={(e) => {
                e.preventDefault();
                dismissMenu();
              }}
              className="fixed inset-0 bg-black/38 dark:bg-black/72 backdrop-blur-[20px] [-webkit-backdrop-filter:blur(20px)_saturate(155%)]"
            />

            {/* Subtle Ambient Artwork Glow behind the floating cluster */}
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: noAnim ? 0.08 : 0.28 }}
              className="fixed inset-0 pointer-events-none"
              style={{
                background: `radial-gradient(380px 340px at ${
                  layout.previewLeft + layout.previewW * 0.65
                }px ${layout.previewTop + layout.previewH + 140}px, rgba(${
                  paletteRgb.rgb[0]
                }, ${paletteRgb.rgb[1]}, ${paletteRgb.rgb[2]}, 0.22) 0%, transparent 72%)`,
              }}
            />

            {/* Floating Lifted Playlist Preview Card (Exact BitChord Screenshot Match) */}
            <motion.div
              initial={
                noAnim
                  ? { opacity: 0 }
                  : {
                      opacity: 0.72,
                      x: layout.initDx,
                      y: layout.initDy,
                      scale: 0.96,
                    }
              }
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={
                noAnim
                  ? { opacity: 0 }
                  : {
                      opacity: 0,
                      x: layout.initDx,
                      y: layout.initDy,
                      scale: 0.95,
                    }
              }
              transition={
                noAnim
                  ? { duration: 0.08 }
                  : { type: 'spring', stiffness: 420, damping: 32, mass: 0.78 }
              }
              style={{
                top: layout.previewTop,
                left: layout.previewLeft,
                width: layout.previewW,
              }}
              onClick={handleOpenPlaylist}
              className="fixed z-10 cursor-pointer rounded-[22px] p-2.5 wc-glass-menu wc-liquid-rim shadow-[0_24px_58px_-14px_rgba(0,0,0,0.62)] text-zinc-950 dark:text-white"
            >
              <PlaylistArtworkCollage
                playlist={livePlaylist}
                className="w-full aspect-square shadow-none"
                roundedClass="rounded-[14px]"
              />
              <div className="pt-2.5 px-0.5 space-y-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {isPinned && (
                    <Pin
                      aria-label="Pinned"
                      className="w-3.5 h-3.5 shrink-0 opacity-70 rotate-45"
                    />
                  )}
                  <p className="font-display text-[15px] font-bold leading-tight truncate">
                    {livePlaylist.name}
                  </p>
                </div>
                <p className="text-[12.5px] opacity-70 truncate tabular-nums">
                  {ownerDisplay} • {totalTrackCount}{' '}
                  {totalTrackCount === 1 ? 'track' : 'tracks'}
                </p>
              </div>
            </motion.div>

            {/* Floating Liquid Glass Contextual Menu directly beneath the lifted preview */}
            <motion.div
              initial={
                noAnim
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.9, y: -12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                noAnim
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.92, y: -8 }
              }
              transition={
                noAnim
                  ? { duration: 0.08 }
                  : { type: 'spring', stiffness: 440, damping: 32, mass: 0.74 }
              }
              style={{
                top: layout.menuTop,
                left: layout.menuLeft,
                width: layout.menuW,
                maxHeight: layout.menuMaxHeight,
                transformOrigin: layout.preferRightAlign ? 'top right' : 'top left',
              }}
              className="fixed z-20 overflow-y-auto overscroll-contain rounded-[28px] wc-glass-menu wc-liquid-refract-pill wc-liquid-rim py-2 text-zinc-950 dark:text-white"
            >
              {menuItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  aria-disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    triggerHaptic('selection');
                    item.onClick();
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-3.5 px-5 py-2.5 text-left transition-colors ${
                    item.disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : item.danger
                      ? 'hover:bg-rose-500/12 active:bg-rose-500/20'
                      : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.11] dark:active:bg-white/[0.15]'
                  }`}
                >
                  <span
                    className={`shrink-0 ${
                      item.danger ? 'text-rose-600 dark:text-rose-400' : 'opacity-90'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span
                      className={`block text-[15px] font-medium leading-tight truncate ${
                        item.danger ? 'text-rose-600 dark:text-rose-400' : ''
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.subtitle && (
                      <span className="block text-[11px] opacity-65 truncate mt-0.5">
                        {item.subtitle}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Rename Playlist Liquid Glass Dialog */}
      <RenamePlaylistModal
        isOpen={Boolean(renameTarget)}
        initialName={renameTarget?.name || ''}
        initialDescription={renameTarget?.description || ''}
        onClose={() => setRenameTarget(null)}
        onSave={async (nextName, nextDesc) => {
          if (!renameTarget) return;
          await renamePlaylist(renameTarget.id, nextName, nextDesc);
        }}
        reduceMotion={reduceMotion}
      />

      {/* Delete Playlist Confirmation Dialog */}
      <ConfirmActionModal
        isOpen={Boolean(deletePlaylistTarget)}
        title="Delete playlist?"
        message={
          deletePlaylistTarget
            ? `"${deletePlaylistTarget.name}" will be permanently removed from your WaveChord playlists. Downloaded audio files and unrelated library data will not be deleted.`
            : ''
        }
        confirmLabel="Delete playlist"
        danger
        onClose={() => setDeletePlaylistTarget(null)}
        onConfirm={async () => {
          if (!deletePlaylistTarget) return;
          await deletePlaylist(deletePlaylistTarget.id);
        }}
        reduceMotion={reduceMotion}
      />

      {/* Delete Download Confirmation Dialog (protects local user audio & shared offline playlists) */}
      <ConfirmActionModal
        isOpen={Boolean(deleteDownloadTarget)}
        title="Delete offline downloads?"
        message={
          deleteDownloadTarget
            ? `Remove ${deleteDownloadTarget.removableTracks.length} downloaded ${
                deleteDownloadTarget.removableTracks.length === 1 ? 'track' : 'tracks'
              } from "${deleteDownloadTarget.playlist.name}" off this device? The playlist itself will be kept.${
                deleteDownloadTarget.protectedCount > 0
                  ? ` ${deleteDownloadTarget.protectedCount} shared ${
                      deleteDownloadTarget.protectedCount === 1 ? 'track' : 'tracks'
                    } required by other offline playlists will be preserved.`
                  : ''
              }`
            : ''
        }
        confirmLabel="Delete downloads"
        danger
        onClose={() => setDeleteDownloadTarget(null)}
        onConfirm={async () => {
          if (!deleteDownloadTarget) return;
          const { playlist, removableTracks, protectedCount } = deleteDownloadTarget;
          for (const t of removableTracks) {
            await removeStoredAudio(t.id);
          }
          pushToast(
            protectedCount > 0
              ? `Removed ${removableTracks.length} offline ${
                  removableTracks.length === 1 ? 'track' : 'tracks'
                } from "${playlist.name}" (${protectedCount} kept for other offline playlists).`
              : `Removed ${removableTracks.length} offline ${
                  removableTracks.length === 1 ? 'track' : 'tracks'
                } from "${playlist.name}".`,
            'info'
          );
        }}
        reduceMotion={reduceMotion}
      />
    </>
  );
};
