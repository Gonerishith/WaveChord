import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpDown,
  Check,
  Download,
  ListEnd,
  ListStart,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
// Use unified getBestArtworkUrl helper for playlist add-songs rows
import { getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { Artwork } from '../Artwork';
import type { Playlist, Track } from '../../types/music';

export type PlaylistSortMode = 'date_added' | 'default' | 'alpha_asc' | 'alpha_desc';

interface SortPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  sortMode: PlaylistSortMode;
  onSelect: (mode: PlaylistSortMode) => void;
  hasDateAddedMetadata: boolean;
  reduceMotion: boolean;
}

const SORT_OPTIONS: {
  id: PlaylistSortMode;
  label: string;
}[] = [
  { id: 'date_added', label: 'Date added' },
  { id: 'default', label: 'Default order' },
  { id: 'alpha_asc', label: 'Alphabetical (A to Z)' },
  { id: 'alpha_desc', label: 'Alphabetical (Z to A)' },
];

/**
 * Screenshot 3: Floating Liquid Glass Sort Popover anchored to the upper-right.
 */
export const PlaylistSortPopover: React.FC<SortPopoverProps> = ({
  isOpen,
  onClose,
  sortMode,
  onSelect,
  hasDateAddedMetadata,
  reduceMotion,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const noAnim = reduceMotion || prefersSystemReducedMotion();

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Sort playlist">
          {/* Dimmed backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: noAnim ? 0.06 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/38 dark:bg-black/48"
          />

          {/* Floating Liquid Glass Popover anchored near upper-right capsule */}
          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
            transition={
              noAnim
                ? { duration: 0.08 }
                : { type: 'spring', stiffness: 460, damping: 32, mass: 0.72 }
            }
            style={{
              top: 'calc(env(safe-area-inset-top, 0px) + 64px)',
              transformOrigin: 'top right',
            }}
            className="fixed right-4 sm:right-7 lg:right-10 z-10 w-[262px] max-w-[calc(100vw-32px)] rounded-[22px] wc-glass-menu wc-liquid-refract-pill wc-liquid-rim py-2 text-zinc-950 dark:text-white overflow-hidden"
          >
            {SORT_OPTIONS.map((opt) => {
              const disabled = opt.id === 'date_added' && !hasDateAddedMetadata;
              const selected = sortMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-disabled={disabled}
                  title={
                    disabled
                      ? 'Per-track date added timestamps are not recorded for this playlist.'
                      : undefined
                  }
                  onClick={() => {
                    if (disabled) return;
                    triggerHaptic('selection');
                    onSelect(opt.id);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14]'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block text-[15px] font-medium leading-tight truncate">
                      {opt.label}
                    </span>
                    {disabled && (
                      <span className="block text-[11px] opacity-70 mt-0.5">
                        Not recorded on tracks
                      </span>
                    )}
                  </div>
                  {selected && !disabled && (
                    <Check className="w-[18px] h-[18px] shrink-0 stroke-[2.2]" />
                  )}
                </button>
              );
            })}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface PlaylistOptionsPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  playlist: Playlist;
  isEditable: boolean;
  isPinned: boolean;
  hasEligibleDownloads: boolean;
  downloadedCount: number;
  onPlayNext: () => void;
  onAddToQueue: () => void;
  onDownloadAll: () => void;
  onShare: () => void;
  onTogglePin: () => void;
  onOpenRename: () => void;
  onOpenReorder: () => void;
  onRequestDeletePlaylist: () => void;
  onRequestDeleteDownloads: () => void;
  reduceMotion: boolean;
}

/**
 * Screenshot 4: Floating Liquid Glass Playlist-Level 3-Dot Menu anchored near upper-right.
 * Strict order matching reference:
 * 1. Play next
 * 2. Add to queue
 * 3. Download all
 * 4. Share
 * 5. Pin / Unpin
 * 6. Rename
 * 7. Reorder songs
 * 8. Delete playlist
 * 9. Delete download (when downloaded tracks exist)
 */
export const PlaylistOptionsPopover: React.FC<PlaylistOptionsPopoverProps> = ({
  isOpen,
  onClose,
  playlist,
  isEditable,
  isPinned,
  hasEligibleDownloads,
  downloadedCount,
  onPlayNext,
  onAddToQueue,
  onDownloadAll,
  onShare,
  onTogglePin,
  onOpenRename,
  onOpenReorder,
  onRequestDeletePlaylist,
  onRequestDeleteDownloads,
  reduceMotion,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const noAnim = reduceMotion || prefersSystemReducedMotion();
  const hasTracks = playlist.tracks.length > 0;
  const canReorder = isEditable && playlist.tracks.length >= 2;

  const items: {
    id: string;
    label: string;
    subtitle?: string;
    icon: React.ReactNode;
    disabled?: boolean;
    hidden?: boolean;
    danger?: boolean;
    onClick: () => void;
  }[] = [
    {
      id: 'play_next',
      label: 'Play next',
      icon: <ListStart className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !hasTracks,
      onClick: onPlayNext,
    },
    {
      id: 'add_to_queue',
      label: 'Add to queue',
      icon: <ListEnd className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !hasTracks,
      onClick: onAddToQueue,
    },
    {
      id: 'download_all',
      label: 'Download all',
      subtitle:
        hasTracks && !hasEligibleDownloads
          ? 'Source restricts offline downloads'
          : undefined,
      icon: <Download className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !hasTracks || !hasEligibleDownloads,
      onClick: onDownloadAll,
    },
    {
      id: 'share',
      label: 'Share',
      icon: <Share2 className="w-[19px] h-[19px] stroke-[1.8]" />,
      onClick: onShare,
    },
    {
      id: 'pin',
      label: isPinned ? 'Unpin' : 'Pin',
      icon: isPinned ? (
        <PinOff className="w-[19px] h-[19px] stroke-[1.8]" />
      ) : (
        <Pin className="w-[19px] h-[19px] stroke-[1.8]" />
      ),
      onClick: onTogglePin,
    },
    {
      id: 'rename',
      label: 'Rename',
      subtitle: !isEditable ? 'Imported playlist is read-only' : undefined,
      icon: <Pencil className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !isEditable,
      onClick: onOpenRename,
    },
    {
      id: 'reorder',
      label: 'Reorder songs',
      subtitle: !isEditable
        ? 'Imported playlist is read-only'
        : playlist.tracks.length < 2
        ? 'Needs at least 2 tracks'
        : undefined,
      icon: <ArrowUpDown className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !canReorder,
      onClick: onOpenReorder,
    },
    {
      id: 'delete_playlist',
      label: 'Delete playlist',
      subtitle: !isEditable ? 'Imported playlist is read-only' : undefined,
      icon: <Trash2 className="w-[19px] h-[19px] stroke-[1.8]" />,
      disabled: !isEditable,
      danger: isEditable,
      onClick: onRequestDeletePlaylist,
    },
    {
      id: 'delete_download',
      label: 'Delete download',
      subtitle:
        downloadedCount > 0
          ? `${downloadedCount} offline ${downloadedCount === 1 ? 'track' : 'tracks'}`
          : undefined,
      icon: <Trash2 className="w-[19px] h-[19px] stroke-[1.8]" />,
      hidden: downloadedCount <= 0,
      onClick: onRequestDeleteDownloads,
    },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70]"
          role="dialog"
          aria-modal="true"
          aria-label="Playlist options"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: noAnim ? 0.06 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/38 dark:bg-black/48"
          />

          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -6 }}
            transition={
              noAnim
                ? { duration: 0.08 }
                : { type: 'spring', stiffness: 460, damping: 32, mass: 0.72 }
            }
            style={{
              top: 'calc(env(safe-area-inset-top, 0px) + 64px)',
              maxHeight: 'calc(100dvh - env(safe-area-inset-top, 0px) - 96px)',
              transformOrigin: 'top right',
            }}
            className="fixed right-4 sm:right-7 lg:right-10 z-10 w-[256px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-[22px] wc-glass-menu wc-liquid-refract-pill wc-liquid-rim py-2 text-zinc-950 dark:text-white"
          >
            {items
              .filter((item) => !item.hidden)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  aria-disabled={item.disabled}
                  onClick={() => {
                    if (item.disabled) return;
                    triggerHaptic('selection');
                    onClose();
                    item.onClick();
                  }}
                  className={`w-full flex items-center gap-3.5 px-4 py-3 text-left transition-colors ${
                    item.disabled
                      ? 'opacity-40 cursor-not-allowed'
                      : item.danger
                      ? 'hover:bg-rose-500/12 active:bg-rose-500/20'
                      : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.09] active:bg-black/[0.1] dark:active:bg-white/[0.14]'
                  }`}
                >
                  <span
                    className={`shrink-0 ${
                      item.danger ? 'text-rose-600 dark:text-rose-400' : 'opacity-85'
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
  );
};

interface RenamePlaylistModalProps {
  isOpen: boolean;
  initialName: string;
  initialDescription: string;
  onClose: () => void;
  onSave: (name: string, description: string) => Promise<void>;
  reduceMotion: boolean;
}

export const RenamePlaylistModal: React.FC<RenamePlaylistModalProps> = ({
  isOpen,
  initialName,
  initialDescription,
  onClose,
  onSave,
  reduceMotion,
}) => {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setDescription(initialDescription);
      setSaving(false);
    }
  }, [isOpen, initialName, initialDescription]);

  const noAnim = reduceMotion || prefersSystemReducedMotion();

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rename playlist"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[4px]"
          />
          <motion.form
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim() || saving) return;
              setSaving(true);
              try {
                await onSave(name.trim(), description.trim());
                onClose();
              } finally {
                setSaving(false);
              }
            }}
            className="relative z-10 w-full max-w-sm rounded-[24px] wc-glass-dialog wc-liquid-rim p-5 space-y-4 text-zinc-950 dark:text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold tracking-tight">Rename playlist</h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium opacity-70 mb-1.5">Name</label>
                <input
                  type="text"
                  autoFocus
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Playlist name"
                  className="w-full rounded-xl wc-glass-input px-3.5 py-2.5 text-sm font-medium text-zinc-950 dark:text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium opacity-70 mb-1.5">
                  Description (optional)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add a short description"
                  className="w-full rounded-xl wc-glass-input px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full wc-glass-control text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!name.trim() || saving}
                className="px-5 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-xs font-bold disabled:opacity-40 transition-opacity"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </AnimatePresence>
  );
};

interface ConfirmActionModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  reduceMotion: boolean;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel,
  danger = true,
  onClose,
  onConfirm,
  reduceMotion,
}) => {
  const [busy, setBusy] = useState(false);
  const noAnim = reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (isOpen) setBusy(false);
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/52 backdrop-blur-[4px]"
          />
          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
            className="relative z-10 w-full max-w-sm rounded-[24px] wc-glass-dialog wc-liquid-rim p-5 space-y-4 text-zinc-950 dark:text-white"
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-bold tracking-tight">{title}</h3>
              <p className="text-sm opacity-75 leading-relaxed">{message}</p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="px-4 py-2 rounded-full wc-glass-control text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onConfirm();
                    onClose();
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`px-5 py-2 rounded-full text-xs font-bold transition-opacity disabled:opacity-50 ${
                  danger
                    ? 'bg-rose-600 text-white hover:bg-rose-500'
                    : 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                }`}
              >
                {busy ? 'Working...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

interface AddSongsToPlaylistModalProps {
  isOpen: boolean;
  playlist: Playlist;
  suggestedTracks: Track[];
  onClose: () => void;
  onAddTrack: (track: Track) => Promise<void>;
  reduceMotion: boolean;
}

/**
 * Clean Liquid Glass song picker triggered by the circular '+' button on editable local playlists.
 * Searches local library suggestions immediately and optionally queries WaveChord's existing /api/search.
 */
export const AddSongsToPlaylistModal: React.FC<AddSongsToPlaylistModalProps> = ({
  isOpen,
  playlist,
  suggestedTracks,
  onClose,
  onAddTrack,
  reduceMotion,
}) => {
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const existingIds = useMemo(() => new Set(playlist.tracks.map((t) => t.id)), [playlist.tracks]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setRemoteResults([]);
      setSearching(false);
      abortRef.current?.abort();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setSearching(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSearching(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&filter=songs&limit=20`,
          { signal: ctrl.signal }
        );
        if (!res.ok) throw new Error('Search failed');
        const data = await res.json();
        if (!ctrl.signal.aborted && Array.isArray(data.tracks)) {
          setRemoteResults(data.tracks);
        }
      } catch {
        // Ignore abort/offline errors; local suggestions remain available
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [isOpen, query]);

  const displayedTracks = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const localFiltered = suggestedTracks.filter((t) => {
      if (!trimmed) return true;
      return (
        t.title.toLowerCase().includes(trimmed) ||
        t.artist.toLowerCase().includes(trimmed)
      );
    });
    const combined: Track[] = [];
    const seen = new Set<string>();
    for (const t of [...remoteResults, ...localFiltered]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        combined.push(t);
      }
    }
    return combined.slice(0, 40);
  }, [query, remoteResults, suggestedTracks]);

  const noAnim = reduceMotion || prefersSystemReducedMotion();

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Add songs to ${playlist.name}`}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/52 backdrop-blur-[4px]"
          />
          <motion.div
            initial={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={noAnim ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            className="relative z-10 w-full max-w-md max-h-[82dvh] flex flex-col rounded-[26px] wc-glass-dialog wc-liquid-rim overflow-hidden text-zinc-950 dark:text-white"
          >
            <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold tracking-tight truncate">
                  Add songs
                </h3>
                <p className="text-xs opacity-65 truncate">to {playlist.name}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pb-3 shrink-0">
              <div className="relative flex items-center rounded-2xl wc-glass-input px-3.5 h-11">
                <Search className="w-4 h-4 opacity-55 shrink-0 mr-2.5" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search songs or artists"
                  className="flex-1 bg-transparent text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-white/45 focus:outline-none"
                />
                {searching ? (
                  <Loader2 className="w-4 h-4 animate-spin opacity-65 shrink-0" />
                ) : query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="p-1 opacity-65 hover:opacity-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
              {displayedTracks.length === 0 ? (
                <div className="py-10 text-center text-sm opacity-65">
                  {query.trim().length > 0
                    ? 'No matching songs found.'
                    : 'Type to search songs or add from your library.'}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {displayedTracks.map((track) => {
                    const alreadyIn = existingIds.has(track.id);
                    const isAdding = addingId === track.id;
                    return (
                      <div
                        key={track.id}
                        className="flex items-center gap-3 px-2.5 py-2 rounded-2xl hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors"
                      >
                        <Artwork
                          src={getBestArtworkUrl(track)}
                          fallbackUrls={getBestArtworkCandidates(track)}
                          alt={track.title}
                          className="w-11 h-11 shrink-0"
                          rounded="rounded-[10px]"
                          iconSize={18}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">{track.title}</p>
                          <p className="text-xs opacity-65 truncate">{track.artist}</p>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyIn || isAdding}
                          onClick={async () => {
                            if (alreadyIn || isAdding) return;
                            triggerHaptic('selection');
                            setAddingId(track.id);
                            try {
                              await onAddTrack(track);
                            } finally {
                              setAddingId(null);
                            }
                          }}
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all ${
                            alreadyIn
                              ? 'opacity-45 bg-black/[0.06] dark:bg-white/[0.08]'
                              : 'wc-glass-control active:scale-90'
                          }`}
                          aria-label={alreadyIn ? 'Already in playlist' : `Add ${track.title}`}
                        >
                          {alreadyIn ? (
                            <Check className="w-4 h-4" />
                          ) : isAdding ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Plus className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
