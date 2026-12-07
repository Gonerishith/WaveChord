import React, { useState } from 'react';
import { ListMusic, Plus, X } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { Artwork } from './Artwork';

export const AddToPlaylistModal: React.FC = () => {
  const {
    playlistModalTrack,
    setPlaylistModalTrack,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
  } = useWaveChord();
  const [newName, setNewName] = useState('');

  if (!playlistModalTrack) return null;

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await createPlaylist(newName.trim(), '', [playlistModalTrack]);
    setNewName('');
    setPlaylistModalTrack(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl border border-zinc-900/10 dark:border-white/12 bg-white/92 dark:bg-[#111116]/88 wc-glass-sheet p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Add to playlist
            </h2>
            <p className="text-xs text-zinc-500 truncate mt-0.5">
              {playlistModalTrack.title} · {playlistModalTrack.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPlaylistModalTrack(null)}
            aria-label="Close"
            className="p-2 rounded-full bg-zinc-900/[0.05] dark:bg-white/[0.08] text-zinc-500 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-900/10 dark:hover:bg-white/15 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreateAndAdd} className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name..."
            maxLength={120}
            className="flex-1 rounded-xl border border-zinc-900/10 dark:border-white/10 bg-zinc-900/[0.04] dark:bg-white/[0.05] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create
          </button>
        </form>

        <div className="max-h-64 overflow-y-auto divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
          {playlists.length === 0 ? (
            <p className="py-6 text-center text-sm text-zinc-500">
              No playlists yet. Create one above to save this track.
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={async () => {
                  await addTrackToPlaylist(pl.id, playlistModalTrack);
                  setPlaylistModalTrack(null);
                }}
                className="w-full flex items-center gap-3 py-3 px-2 rounded-xl hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.07] transition-colors text-left"
              >
                <Artwork src={pl.artwork || pl.tracks[0]?.artwork} alt={pl.name} className="w-10 h-10 shrink-0" rounded="rounded-lg" iconSize={16} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">{pl.name}</p>
                  <p className="text-xs text-zinc-500 tabular-nums">{pl.tracks.length} tracks</p>
                </div>
                <ListMusic className="w-4 h-4 text-zinc-400 shrink-0" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
