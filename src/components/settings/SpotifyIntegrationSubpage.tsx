import React, { useEffect, useState } from 'react';
import { Download, Heart, Music, Play, RefreshCw } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { AppIcon } from '../AppIcon';
import { SpotifyBrandIcon } from '../BrandIcons';
import type { Playlist, Track } from '../../types/music';

interface SpotifyIntegrationSubpageProps {
  onBack: () => void;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const SpotifyIntegrationSubpage: React.FC<SpotifyIntegrationSubpageProps> = ({
  onBack,
}) => {
  const {
    spotifyStatus,
    spotifyConnecting,
    spotifySyncing,
    spotifyPlaylists,
    spotifyLibrary,
    connectSpotify,
    syncSpotifyLibrary,
    loadSpotifyPlaylistTracks,
    loadSpotifySavedTracks,
    importPlaylistToLibrary,
    playTrack,
  } = useWaveChord();

  const [scrolled, setScrolled] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState<{
    id: string;
    title: string;
    subtitle: string;
    artwork?: string;
    isLikedSongs?: boolean;
  } | null>(null);
  const [collectionTracks, setCollectionTracks] = useState<Track[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 6;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(readScroll);
    };
    readScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (selectedCollection) {
          setSelectedCollection(null);
        } else {
          onBack();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedCollection, onBack]);

  const playlists: Playlist[] = spotifyLibrary?.playlists || spotifyPlaylists || [];
  const savedTracks = spotifyLibrary?.savedTracks || [];
  const isConnected = Boolean(spotifyStatus?.connected);
  const isExpired = Boolean(spotifyStatus?.expired);
  const isConfigured = spotifyStatus?.configured !== false;

  const openLikedSongs = async () => {
    setSelectedCollection({
      id: 'spotify_liked_songs',
      title: 'Liked Songs',
      subtitle: spotifyStatus?.profile?.displayName || 'Spotify',
      isLikedSongs: true,
    });
    setLoadingTracks(true);
    try {
      const tracks = await loadSpotifySavedTracks();
      setCollectionTracks(tracks);
    } finally {
      setLoadingTracks(false);
    }
  };

  const openPlaylist = async (pl: Playlist) => {
    setSelectedCollection({
      id: pl.id,
      title: pl.name,
      subtitle: pl.ownerName || 'Spotify',
      artwork: pl.artwork,
    });
    setLoadingTracks(true);
    try {
      const tracks = await loadSpotifyPlaylistTracks(pl.id);
      setCollectionTracks(tracks);
    } finally {
      setLoadingTracks(false);
    }
  };

  const handleImportCollection = async () => {
    if (!selectedCollection || collectionTracks.length === 0 || importing) return;
    setImporting(true);
    try {
      await importPlaylistToLibrary(
        selectedCollection.title,
        `Imported from Spotify (${selectedCollection.subtitle})`,
        collectionTracks,
        selectedCollection.artwork
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-black text-zinc-950 dark:text-white select-none">
      {/* Progressive Frozen Glass Header Overlay */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 z-30 pointer-events-none wc-top-frozen-glass transition-opacity duration-200 ${
          scrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      />

      {/* Floating circular frosted Back + Refresh control */}
      <div
        className="fixed top-0 inset-x-0 z-40 pointer-events-none"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <div className="max-w-[780px] mx-auto px-4 sm:px-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              if (selectedCollection) {
                setSelectedCollection(null);
              } else {
                onBack();
              }
            }}
            aria-label={selectedCollection ? 'Back to Spotify' : 'Back to Account & integrations'}
            className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white"
          >
            <AppIcon name="back" className="w-5 h-5" />
          </button>

          {isConnected && !selectedCollection && (
            <button
              type="button"
              onClick={() => syncSpotifyLibrary()}
              disabled={spotifySyncing}
              aria-label="Refresh Spotify playlists"
              className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-[18px] h-[18px] ${spotifySyncing ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 pt-[76px] pb-36">
        {selectedCollection ? (
          <div>
            {/* Playlist / Liked Songs Drill-Down Header */}
            <div className="flex items-center gap-4 mb-6">
              {selectedCollection.isLikedSongs ? (
                <div className="w-20 h-20 rounded-[16px] bg-gradient-to-br from-[#4F46E5] via-[#7C8CEB] to-[#9CE8D4] flex items-center justify-center shrink-0 shadow-sm">
                  <Heart className="w-8 h-8 text-white fill-white" />
                </div>
              ) : selectedCollection.artwork ? (
                <img
                  src={selectedCollection.artwork}
                  alt={selectedCollection.title}
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-[16px] object-cover bg-zinc-200 dark:bg-zinc-900 shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-[16px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] flex items-center justify-center shrink-0">
                  <Music className="w-7 h-7 text-zinc-400" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h1 className="text-[24px] font-extrabold tracking-tight text-zinc-950 dark:text-white leading-tight truncate">
                  {selectedCollection.title}
                </h1>
                <p className="mt-1 text-[14px] text-zinc-500 dark:text-zinc-400 truncate">
                  {selectedCollection.subtitle}
                  {!loadingTracks ? ` · ${collectionTracks.length} tracks` : ''}
                </p>
              </div>
            </div>

            {collectionTracks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 mb-6">
                <button
                  type="button"
                  onClick={() => playTrack(collectionTracks[0], collectionTracks)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-black text-[14px] font-semibold"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  onClick={handleImportCollection}
                  disabled={importing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#F1F0F5] text-zinc-900 dark:bg-[var(--wc-surface)] dark:text-zinc-100 text-[14px] font-medium disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>{importing ? 'Importing...' : 'Save to Library'}</span>
                </button>
              </div>
            )}

            {loadingTracks ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3.5 py-2 animate-pulse">
                    <div className="w-12 h-12 rounded-[10px] bg-black/[0.06] dark:bg-white/[0.08]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-2/3 rounded bg-black/[0.07] dark:bg-white/[0.09]" />
                      <div className="h-3 w-1/3 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : collectionTracks.length === 0 ? (
              <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] p-5 text-[14px] text-zinc-600 dark:text-zinc-400">
                No tracks available in this Spotify collection right now.
              </div>
            ) : (
              <div className="space-y-1.5">
                {collectionTracks.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => playTrack(tr, collectionTracks)}
                    className="w-full flex items-center gap-3.5 py-2 px-2 -mx-2 rounded-2xl hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.08] transition-colors text-left"
                  >
                    {tr.artwork ? (
                      <img
                        src={tr.artwork}
                        alt={tr.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-[10px] object-cover bg-zinc-200 dark:bg-zinc-900 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-[10px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] flex items-center justify-center shrink-0">
                        <Music className="w-5 h-5 text-zinc-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-medium text-zinc-950 dark:text-white truncate">
                        {tr.title}
                      </p>
                      <p className="text-[13px] text-zinc-500 dark:text-zinc-400 truncate">
                        {tr.artist}
                      </p>
                    </div>
                    {tr.duration > 0 && (
                      <span className="text-[12.5px] text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                        {formatDuration(tr.duration)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Main Spotify Subpage Header (matches reference Screenshot 3) */}
            <header className="flex items-center gap-3.5 mb-6">
              <SpotifyBrandIcon className="w-11 h-11 text-zinc-950 dark:text-white shrink-0" />
              <h1 className="text-[32px] font-extrabold tracking-[-0.025em] text-zinc-950 dark:text-white leading-none">
                Spotify
              </h1>
            </header>

            {!isConfigured ? (
              <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] p-5 space-y-1.5">
                <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white">
                  Spotify OAuth not configured
                </p>
                <p className="text-[13.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in environment secrets to connect your Spotify account and load playlists.
                </p>
              </div>
            ) : !isConnected ? (
              <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] p-5 space-y-4">
                <div>
                  <p className="text-[16px] font-semibold text-zinc-950 dark:text-white">
                    {isExpired ? 'Spotify session expired' : 'Not connected'}
                  </p>
                  <p className="mt-1 text-[13.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isExpired
                      ? 'Your Spotify authorization expired. Reconnect to load your playlists and Liked Songs.'
                      : 'Sign in with Spotify to browse your Liked Songs and playlists inside WaveChord.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={connectSpotify}
                  disabled={spotifyConnecting}
                  className="px-5 py-2.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-black text-[14px] font-semibold disabled:opacity-50"
                >
                  {spotifyConnecting
                    ? 'Connecting...'
                    : isExpired
                      ? 'Reconnect Spotify'
                      : 'Connect Spotify'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Liked Songs Special Row */}
                <button
                  type="button"
                  onClick={openLikedSongs}
                  className="w-full flex items-center gap-4 py-1 text-left rounded-2xl hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors px-1 -mx-1"
                >
                  <div className="w-14 h-14 rounded-[12px] bg-gradient-to-br from-[#4F46E5] via-[#7C8CEB] to-[#9CE8D4] flex items-center justify-center shrink-0">
                    <Heart className="w-6 h-6 text-white fill-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-semibold text-zinc-950 dark:text-white leading-snug">
                      Liked Songs
                    </p>
                    {savedTracks.length > 0 && (
                      <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">
                        {savedTracks.length} {savedTracks.length === 1 ? 'song' : 'songs'}
                      </p>
                    )}
                  </div>
                </button>

                {/* Loading state */}
                {spotifySyncing && playlists.length === 0 ? (
                  <div className="space-y-4 pt-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-4 animate-pulse">
                        <div className="w-14 h-14 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.08] shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-44 rounded bg-black/[0.07] dark:bg-white/[0.09]" />
                          <div className="h-3.5 w-24 rounded bg-black/[0.05] dark:bg-white/[0.06]" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : playlists.length === 0 ? (
                  <p className="pt-2 text-[14px] text-zinc-500 dark:text-zinc-400">
                    No playlists found on this Spotify account.
                  </p>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => openPlaylist(pl)}
                      className="w-full flex items-center gap-4 py-1 text-left rounded-2xl hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors px-1 -mx-1"
                    >
                      {pl.artwork ? (
                        <img
                          src={pl.artwork}
                          alt={pl.name}
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-[12px] object-cover bg-black/[0.04] dark:bg-white/[0.06] shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[16px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                          {pl.name}
                        </p>
                        <p className="text-[14px] text-zinc-500 dark:text-zinc-400 truncate leading-snug mt-0.5">
                          {pl.ownerName || spotifyStatus?.profile?.displayName || 'Spotify'}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
