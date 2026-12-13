import React, { useEffect, useMemo, useState } from 'react';
import { Download, Heart, LogOut, Music, Play, Shuffle } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import type { Playlist, Track } from '../../types/music';
import { SpotifyBrandIcon } from '../BrandIcons';
import { AutoMarqueeText } from '../AutoMarqueeText';
import { LibraryTopHeader } from './LibraryTopHeader';
import { LibraryTrackListRow } from './LibraryTrackListRow';

interface LibrarySpotifyViewProps {
  onBack: () => void;
  backLabel?: string;
}

interface SelectedSpotifyCollection {
  id: string;
  title: string;
  subtitle: string;
  artwork?: string;
  isLikedSongs?: boolean;
}

export const LibrarySpotifyView: React.FC<LibrarySpotifyViewProps> = ({
  onBack,
  backLabel = 'Back to Library',
}) => {
  const {
    spotifyStatus,
    spotifyConnecting,
    spotifySyncing,
    spotifyPlaylists,
    spotifyLibrary,
    connectSpotify,
    disconnectSpotify,
    syncSpotifyLibrary,
    loadSpotifyPlaylistTracks,
    loadSpotifySavedTracks,
    importPlaylistToLibrary,
    playTrack,
    shuffle,
    toggleShuffle,
  } = useWaveChord();

  const [isScrolled, setIsScrolled] = useState(false);
  const [selectedCollection, setSelectedCollection] = useState<SelectedSpotifyCollection | null>(
    null
  );
  const [collectionTracks, setCollectionTracks] = useState<Track[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 10;
      setIsScrolled((prev) => (prev === next ? prev : next));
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
        if (selectedCollection) {
          e.stopPropagation();
          setSelectedCollection(null);
          setCollectionError(null);
          setSearchQuery('');
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedCollection]);

  const playlists: Playlist[] = spotifyLibrary?.playlists || spotifyPlaylists || [];
  const savedTracks = spotifyLibrary?.savedTracks || [];
  const isConnected = Boolean(spotifyStatus?.connected);
  const isExpired = Boolean(spotifyStatus?.expired);
  const isConfigured = spotifyStatus?.configured !== false;

  const filteredPlaylists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || selectedCollection) return playlists;
    return playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        (pl.ownerName || '').toLowerCase().includes(q)
    );
  }, [playlists, searchQuery, selectedCollection]);

  const filteredCollectionTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !selectedCollection) return collectionTracks;
    return collectionTracks.filter(
      (tr) =>
        tr.title.toLowerCase().includes(q) ||
        tr.artist.toLowerCase().includes(q) ||
        (tr.album || '').toLowerCase().includes(q)
    );
  }, [collectionTracks, searchQuery, selectedCollection]);

  const openLikedSongs = async () => {
    setSelectedCollection({
      id: 'spotify_liked_songs',
      title: 'Liked Songs',
      subtitle: spotifyStatus?.profile?.displayName || 'Spotify',
      isLikedSongs: true,
    });
    setCollectionError(null);
    setSearchQuery('');
    setSearchOpen(false);
    setLoadingTracks(true);
    try {
      const tracks = await loadSpotifySavedTracks();
      setCollectionTracks(tracks);
    } catch (err) {
      setCollectionTracks([]);
      setCollectionError(
        err instanceof Error ? err.message : 'Unable to load Spotify Liked Songs.'
      );
    } finally {
      setLoadingTracks(false);
    }
  };

  const openPlaylist = async (pl: Playlist) => {
    setSelectedCollection({
      id: pl.id,
      title: pl.name,
      subtitle: pl.ownerName || spotifyStatus?.profile?.displayName || 'Spotify',
      artwork: pl.artwork,
    });
    setCollectionError(null);
    setSearchQuery('');
    setSearchOpen(false);
    setLoadingTracks(true);
    try {
      const tracks = await loadSpotifyPlaylistTracks(pl.id);
      setCollectionTracks(tracks);
    } catch (err) {
      setCollectionTracks([]);
      setCollectionError(
        err instanceof Error ? err.message : `Unable to load "${pl.name}".`
      );
    } finally {
      setLoadingTracks(false);
    }
  };

  const retryOpenCollection = () => {
    if (!selectedCollection) return;
    if (selectedCollection.isLikedSongs) {
      void openLikedSongs();
    } else {
      const matched = playlists.find((p) => p.id === selectedCollection.id);
      if (matched) void openPlaylist(matched);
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

  const handlePlayCollection = () => {
    const queueList = filteredCollectionTracks;
    if (queueList.length === 0) return;
    void playTrack(queueList[0], queueList);
  };

  const handleShuffleCollection = () => {
    const queueList = filteredCollectionTracks;
    if (queueList.length === 0) return;
    if (!shuffle) toggleShuffle();
    const copy = [...queueList];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    void playTrack(copy[0], copy);
  };

  return (
    <div className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
      <LibraryTopHeader
        onBack={() => {
          if (selectedCollection) {
            setSelectedCollection(null);
            setCollectionError(null);
            setSearchQuery('');
            setSearchOpen(false);
          } else {
            onBack();
          }
        }}
        backLabel={selectedCollection ? 'Back to Spotify' : backLabel}
        isScrolled={isScrolled}
        showSearch={isConnected}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((prev) => {
            if (prev) setSearchQuery('');
            return !prev;
          });
        }}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchPlaceholder={
          selectedCollection ? 'Search tracks in playlist...' : 'Filter Spotify playlists...'
        }
        onRefresh={
          isConnected && !selectedCollection
            ? () => {
                void syncSpotifyLibrary();
              }
            : undefined
        }
        refreshing={spotifySyncing}
        refreshLabel="Sync Spotify library"
      />

      <main
        className="w-full max-w-[920px] mx-auto px-5 sm:px-7 pb-36"
        style={{
          paddingTop: searchOpen
            ? 'calc(env(safe-area-inset-top, 0px) + 124px)'
            : 'calc(env(safe-area-inset-top, 0px) + 78px)',
        }}
      >
        {selectedCollection ? (
          <div className="space-y-6">
            {/* Playlist / Liked Songs Drill-Down Header */}
            <div className="flex items-center gap-4">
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
                <div className="w-20 h-20 rounded-[16px] bg-[#EAE9EE] dark:bg-[#1C1C1E] flex items-center justify-center shrink-0">
                  <Music className="w-7 h-7 text-zinc-400" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <AutoMarqueeText
                  as="h1"
                  text={selectedCollection.title}
                  resetKey={selectedCollection.id}
                  className="font-display text-[24px] font-extrabold tracking-tight text-zinc-950 dark:text-white leading-tight"
                />
                <AutoMarqueeText
                  as="p"
                  text={`${selectedCollection.subtitle}${
                    !loadingTracks
                      ? ` · ${collectionTracks.length} ${collectionTracks.length === 1 ? 'track' : 'tracks'}`
                      : ''
                  }`}
                  resetKey={`${selectedCollection.id}_sub`}
                  containerClassName="mt-1"
                  className="text-[14px] text-zinc-500 dark:text-zinc-400 tabular-nums"
                />
              </div>
            </div>

            {filteredCollectionTracks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handlePlayCollection}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 text-[14px] font-semibold transition-transform active:scale-[0.98]"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  onClick={handleShuffleCollection}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-full wc-glass-control text-zinc-950 dark:text-white text-[14px] font-semibold transition-transform active:scale-[0.98]"
                >
                  <Shuffle className="w-4 h-4" />
                  <span>Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportCollection()}
                  disabled={importing}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-full wc-glass-control text-zinc-900 dark:text-zinc-100 text-[14px] font-medium disabled:opacity-50 transition-transform active:scale-[0.98]"
                >
                  <Download className="w-4 h-4" />
                  <span>{importing ? 'Saving...' : 'Save to Library'}</span>
                </button>
              </div>
            )}

            {loadingTracks ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3.5 py-2">
                    <div className="w-12 h-12 rounded-[10px] wc-glass-skeleton shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-2/3 rounded-full wc-glass-skeleton" />
                      <div className="h-3 w-1/3 rounded-full wc-glass-skeleton" />
                    </div>
                  </div>
                ))}
              </div>
            ) : collectionError ? (
              <div className="rounded-[22px] wc-glass-group p-5 space-y-3">
                <p className="text-[14px] text-rose-600 dark:text-rose-400 font-medium">
                  {collectionError}
                </p>
                <button
                  type="button"
                  onClick={retryOpenCollection}
                  className="min-h-[40px] px-4 rounded-full wc-glass-control text-xs font-semibold text-zinc-950 dark:text-white"
                >
                  Retry
                </button>
              </div>
            ) : filteredCollectionTracks.length === 0 ? (
              <div className="rounded-[22px] wc-glass-group p-6 text-center space-y-2">
                <p className="text-[14.5px] font-medium text-zinc-700 dark:text-zinc-300">
                  {searchQuery.trim()
                    ? `No tracks match "${searchQuery.trim()}".`
                    : 'No tracks available in this Spotify collection right now.'}
                </p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="min-h-[38px] px-4 rounded-full wc-glass-control text-xs font-semibold"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {filteredCollectionTracks.map((tr) => (
                  <LibraryTrackListRow
                    key={tr.id}
                    track={tr}
                    contextQueue={filteredCollectionTracks}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            {/* Spotify Header matching BitChord Screenshot */}
            <header className="flex items-center gap-3.5 mb-7">
              <SpotifyBrandIcon className="w-10 h-10 text-zinc-950 dark:text-white shrink-0" />
              <h1 className="font-display text-[32px] sm:text-[34px] font-extrabold tracking-[-0.025em] text-zinc-950 dark:text-white leading-none">
                Spotify
              </h1>
            </header>

            {!isConfigured ? (
              <div className="rounded-[22px] wc-glass-group p-5 space-y-1.5">
                <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white">
                  Spotify OAuth not configured
                </p>
                <p className="text-[13.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Configure SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET on the server to link your Spotify account and load your playlists.
                </p>
              </div>
            ) : !isConnected ? (
              <div className="rounded-[22px] wc-glass-group p-6 space-y-4">
                <div>
                  <p className="text-[16.5px] font-semibold text-zinc-950 dark:text-white">
                    {isExpired ? 'Spotify session expired' : 'Connect your Spotify account'}
                  </p>
                  <p className="mt-1.5 text-[13.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isExpired
                      ? 'Your Spotify authorization expired. Reconnect to browse your playlists and Liked Songs.'
                      : 'Sign in with Spotify to browse your Liked Songs and playlists inside WaveChord.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void connectSpotify()}
                  disabled={spotifyConnecting}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 text-[14px] font-semibold disabled:opacity-50 transition-transform active:scale-[0.98]"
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
                {/* Liked Songs Row */}
                {(!searchQuery.trim() || 'liked songs'.includes(searchQuery.trim().toLowerCase())) && (
                  <button
                    type="button"
                    onClick={() => void openLikedSongs()}
                    className="w-full flex items-center gap-4 py-1.5 text-left rounded-2xl hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.045] dark:active:bg-white/[0.07] transition-colors px-1.5 -mx-1.5"
                  >
                    <div className="w-14 h-14 rounded-[12px] bg-gradient-to-br from-[#4F46E5] via-[#7C8CEB] to-[#9CE8D4] flex items-center justify-center shrink-0">
                      <Heart className="w-6 h-6 text-white fill-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[16px] font-semibold text-zinc-950 dark:text-white leading-snug">
                        Liked Songs
                      </p>
                      {savedTracks.length > 0 && (
                        <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5 tabular-nums">
                          {savedTracks.length} {savedTracks.length === 1 ? 'song' : 'songs'}
                        </p>
                      )}
                    </div>
                  </button>
                )}

                {/* Loading Skeletons or Playlist Rows */}
                {spotifySyncing && playlists.length === 0 ? (
                  <div className="space-y-4 pt-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-[12px] wc-glass-skeleton shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-44 rounded-full wc-glass-skeleton" />
                          <div className="h-3.5 w-24 rounded-full wc-glass-skeleton" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredPlaylists.length === 0 ? (
                  <div className="py-6 space-y-2">
                    <p className="text-[14.5px] text-zinc-500 dark:text-zinc-400">
                      {searchQuery.trim()
                        ? `No Spotify playlists match "${searchQuery.trim()}".`
                        : 'No playlists found on this Spotify account.'}
                    </p>
                    {!searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => void syncSpotifyLibrary()}
                        disabled={spotifySyncing}
                        className="min-h-[40px] px-4 rounded-full wc-glass-control text-xs font-semibold text-zinc-900 dark:text-white"
                      >
                        Refresh Playlists
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredPlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => void openPlaylist(pl)}
                        className="w-full flex items-center gap-4 py-1 text-left rounded-2xl hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.045] dark:active:bg-white/[0.07] transition-colors px-1.5 -mx-1.5"
                      >
                        {pl.artwork ? (
                          <img
                            src={pl.artwork}
                            alt={pl.name}
                            referrerPolicy="no-referrer"
                            className="w-14 h-14 rounded-[12px] object-cover bg-black/[0.04] dark:bg-white/[0.06] shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-[12px] bg-black/[0.04] dark:bg-white/[0.05] shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <AutoMarqueeText
                            as="p"
                            text={pl.name}
                            resetKey={pl.id}
                            className="text-[16px] font-semibold text-zinc-950 dark:text-white leading-snug"
                          />
                          <AutoMarqueeText
                            as="p"
                            text={pl.ownerName || spotifyStatus?.profile?.displayName || 'Spotify'}
                            resetKey={`${pl.id}_owner`}
                            containerClassName="mt-0.5"
                            className="text-[14px] text-zinc-500 dark:text-zinc-400 leading-snug"
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Honest Account & Disconnect Footer */}
                <div className="pt-6 mt-6 border-t border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400 truncate">
                      Signed in as {spotifyStatus?.profile?.displayName || 'Spotify User'}
                      {spotifyStatus?.profile?.product
                        ? ` · ${spotifyStatus.profile.product}`
                        : ''}
                    </p>
                    {spotifyStatus?.profile && spotifyStatus.profile.isPremium === false && (
                      <p className="text-[11.5px] text-zinc-500 dark:text-zinc-500 mt-0.5">
                        Direct Web Playback requires Spotify Premium; WaveChord resolves compatible audio sources where needed.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void disconnectSpotify()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-full wc-glass-control text-xs font-semibold text-rose-600 dark:text-rose-400"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
