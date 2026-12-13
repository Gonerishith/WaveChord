import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
// Use unified getBestArtworkUrl when deriving playlist thumbnail fallback
import { getBestArtworkUrl } from '../lib/audioMetadataExport';
import { Artwork } from './Artwork';
import { AppIcon } from './AppIcon';

export const AddToPlaylistModal: React.FC = () => {
  const {
    playlistModalTrack,
    setPlaylistModalTrack,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
    preferences,
  } = useWaveChord();
  const [newName, setNewName] = useState('');
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!playlistModalTrack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlaylistModalTrack(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playlistModalTrack, setPlaylistModalTrack]);

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playlistModalTrack || !newName.trim()) return;
    triggerHaptic('selection');
    await createPlaylist(newName.trim(), '', [playlistModalTrack]);
    setNewName('');
    setPlaylistModalTrack(null);
  };

  return (
    <AnimatePresence>
      {playlistModalTrack && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add to playlist"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.18 }}
            onClick={() => setPlaylistModalTrack(null)}
            className="fixed inset-0 bg-black/35 dark:bg-black/58 backdrop-blur-[6px]"
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 10 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 420, damping: 32, mass: 0.78 }
            }
            className="relative z-10 w-full max-w-md rounded-[28px] wc-glass-dialog wc-liquid-rim p-6 space-y-5 text-zinc-950 dark:text-white"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-display text-[18px] font-bold text-zinc-950 dark:text-white tracking-tight">
                  Add to playlist
                </h2>
                <p className="text-[12.5px] text-zinc-600 dark:text-white/55 truncate mt-0.5">
                  {playlistModalTrack.title} · {playlistModalTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlaylistModalTrack(null)}
                aria-label="Close"
                className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.11] dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors shrink-0"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateAndAdd} className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New playlist name..."
                maxLength={120}
                className="flex-1 rounded-2xl wc-glass-input px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-white/40 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-4 py-2.5 text-sm font-semibold disabled:opacity-40 whitespace-nowrap shrink-0 active:scale-[0.97] transition-all hover:opacity-90"
              >
                <AppIcon name="add" className="w-4 h-4" />
                Create
              </button>
            </form>

            <div className="max-h-64 overflow-y-auto divide-y divide-black/[0.07] dark:divide-white/[0.07]">
              {playlists.filter((pl) => !pl.readOnly).length === 0 ? (
                <p className="py-6 text-center text-[13.5px] text-zinc-500 dark:text-white/50">
                  No local playlists yet. Create one above to save this track.
                </p>
              ) : (
                playlists
                  .filter((pl) => !pl.readOnly)
                  .map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={async () => {
                        triggerHaptic('selection');
                        await addTrackToPlaylist(pl.id, playlistModalTrack);
                        setPlaylistModalTrack(null);
                      }}
                      className="w-full flex items-center gap-3 py-3 px-2 rounded-xl hover:bg-black/[0.05] active:bg-black/[0.09] dark:hover:bg-white/[0.07] dark:active:bg-white/[0.11] transition-colors text-left"
                    >
                      <Artwork src={pl.artwork || getBestArtworkUrl(pl.tracks[0])} alt={pl.name} className="w-10 h-10 shrink-0" rounded="rounded-lg" iconSize={16} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">{pl.name}</p>
                        <p className="text-[12px] text-zinc-500 dark:text-white/50 tabular-nums">{pl.tracks.length} tracks</p>
                      </div>
                      <AppIcon name="playlist" className="w-4 h-4 text-zinc-400 dark:text-white/45 shrink-0" />
                    </button>
                  ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
