import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  FileAudio,
  Folder,
  FolderOpen,
  ListMusic,
  Play,
  RefreshCw,
  Shuffle,
  User as UserIcon,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { androidAudioBridge } from '../../lib/androidAudioBridge';
import {
  buildLocalPlaylistsGroups,
  formatMinutesLabel,
  groupLocalTracksByAlbum,
  groupLocalTracksByArtist,
  groupLocalTracksByFolder,
  sortLocalTracks,
  type LibraryTrackSortKey,
  type LocalLibraryGroup,
} from '../../lib/localAudioMetadata';
import type { Track } from '../../types/music';
import { AppIcon } from '../AppIcon';
import { Artwork } from '../Artwork';
import { LibraryTopHeader, type SortOptionItem } from './LibraryTopHeader';
import { LibraryTrackListRow } from './LibraryTrackListRow';

type LocalSubTab = 'songs' | 'artists' | 'albums' | 'playlists' | 'folders';

interface LibraryLocalMusicViewProps {
  onBack: () => void;
}

const LOCAL_SORT_OPTIONS: SortOptionItem[] = [
  { id: 'recent', label: 'Recently added' },
  { id: 'title', label: 'Title (A–Z)' },
  { id: 'artist', label: 'Artist (A–Z)' },
  { id: 'duration', label: 'Longest duration' },
  { id: 'size', label: 'Largest size' },
];

const LOCAL_TABS: { id: LocalSubTab; label: string }[] = [
  { id: 'songs', label: 'Songs' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'folders', label: 'Folders' },
];

export const LibraryLocalMusicView: React.FC<LibraryLocalMusicViewProps> = ({ onBack }) => {
  const {
    localFiles,
    nativeLocalTracks,
    nativeAudioScanning,
    nativeAudioPermissionGranted,
    playlists,
    importLocalAudioFiles,
    scanNativeLocalAudio,
    pickNativeLocalAudioFolder,
    removeStoredAudio,
    removeNativeLocalTrack,
    importTrackLrc,
    playTrack,
    shuffle,
    toggleShuffle,
  } = useWaveChord();

  const [isScrolled, setIsScrolled] = useState(false);
  const [activeTab, setActiveTab] = useState<LocalSubTab>('songs');
  const [selectedGroup, setSelectedGroup] = useState<LocalLibraryGroup | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibraryTrackSortKey>('recent');
  const [lrcTargetId, setLrcTargetId] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  const isNativeAndroid = androidAudioBridge.isNativeAndroidMedia3Available();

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

  // Merge browser-imported IndexedDB audio files and native Android MediaStore/SAF tracks
  const { combinedTracks, storedIdSet, nativeIdSet, addedAtById, sizeById, artworkById } = useMemo(() => {
    const storedIds = new Set<string>();
    const nativeIds = new Set<string>();
    const addedAtMap = new Map<string, number>();
    const sizeMap = new Map<string, number>();
    const artMap = new Map<string, string>();
    const seenKeys = new Set<string>();
    const merged: Track[] = [];

    for (const rec of localFiles) {
      if (!rec.blob || rec.blob.size <= 0 || !rec.track) continue;
      storedIds.add(rec.id);
      addedAtMap.set(rec.id, rec.addedAt || 0);
      sizeMap.set(rec.id, rec.sizeBytes || rec.blob.size || 0);
      const art = rec.artworkDataUrl || rec.track.artwork;
      if (art) artMap.set(rec.id, art);
      const normalizedTrack: Track = {
        ...rec.track,
        artwork: art || rec.track.artwork,
      };
      seenKeys.add(rec.id);
      if (rec.track.playbackRef) seenKeys.add(rec.track.playbackRef);
      merged.push(normalizedTrack);
    }

    for (const nt of nativeLocalTracks) {
      if (seenKeys.has(nt.id) || (nt.playbackRef && seenKeys.has(nt.playbackRef))) continue;
      nativeIds.add(nt.id);
      if (nt.artwork) artMap.set(nt.id, nt.artwork);
      merged.push(nt);
    }

    return {
      combinedTracks: merged,
      storedIdSet: storedIds,
      nativeIdSet: nativeIds,
      addedAtById: addedAtMap,
      sizeById: sizeMap,
      artworkById: artMap,
    };
  }, [localFiles, nativeLocalTracks]);

  const sortedAllTracks = useMemo(
    () => sortLocalTracks(combinedTracks, sortBy, addedAtById, sizeById),
    [combinedTracks, sortBy, addedAtById, sizeById]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSongs = useMemo(() => {
    if (!normalizedQuery) return sortedAllTracks;
    return sortedAllTracks.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(normalizedQuery) ||
        (t.artist || '').toLowerCase().includes(normalizedQuery) ||
        (t.album || '').toLowerCase().includes(normalizedQuery) ||
        (t.folderName || '').toLowerCase().includes(normalizedQuery)
    );
  }, [sortedAllTracks, normalizedQuery]);

  const artistGroups = useMemo(() => {
    const groups = groupLocalTracksByArtist(sortedAllTracks);
    if (!normalizedQuery) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(normalizedQuery) ||
        g.tracks.some((t) => t.title.toLowerCase().includes(normalizedQuery))
    );
  }, [sortedAllTracks, normalizedQuery]);

  const albumGroups = useMemo(() => {
    const groups = groupLocalTracksByAlbum(sortedAllTracks);
    if (!normalizedQuery) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(normalizedQuery) ||
        g.subtitle.toLowerCase().includes(normalizedQuery)
    );
  }, [sortedAllTracks, normalizedQuery]);

  const playlistGroups = useMemo(() => {
    const groups = buildLocalPlaylistsGroups(playlists, sortedAllTracks);
    if (!normalizedQuery) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(normalizedQuery));
  }, [playlists, sortedAllTracks, normalizedQuery]);

  const folderGroups = useMemo(() => {
    const groups = groupLocalTracksByFolder(sortedAllTracks);
    if (!normalizedQuery) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(normalizedQuery) ||
        g.subtitle.toLowerCase().includes(normalizedQuery)
    );
  }, [sortedAllTracks, normalizedQuery]);

  // Keep selected drill-down synchronized with underlying track removals/sorts
  const activeDrilldown = useMemo(() => {
    if (!selectedGroup) return null;
    const pool =
      activeTab === 'artists'
        ? artistGroups
        : activeTab === 'albums'
          ? albumGroups
          : activeTab === 'playlists'
            ? playlistGroups
            : activeTab === 'folders'
              ? folderGroups
              : [];
    const refreshed = pool.find((g) => g.id === selectedGroup.id);
    return refreshed || null;
  }, [selectedGroup, activeTab, artistGroups, albumGroups, playlistGroups, folderGroups]);

  const totalDurationSec = useMemo(
    () => combinedTracks.reduce((sum, t) => sum + Math.max(0, t.duration || 0), 0),
    [combinedTracks]
  );

  const playQueue = (tracksToPlay: Track[]) => {
    if (tracksToPlay.length === 0) return;
    void playTrack(tracksToPlay[0], tracksToPlay);
  };

  const shuffleQueue = (tracksToShuffle: Track[]) => {
    if (tracksToShuffle.length === 0) return;
    if (!shuffle) toggleShuffle();
    const copy = [...tracksToShuffle];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    void playTrack(copy[0], copy);
  };

  const handleFolderInputFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    void importLocalAudioFiles(files);
  };

  const renderGroupRow = (group: LocalLibraryGroup, fallbackKind: LocalSubTab) => {
    const FallbackIcon =
      fallbackKind === 'artists'
        ? UserIcon
        : fallbackKind === 'albums'
          ? Disc3
          : fallbackKind === 'playlists'
            ? ListMusic
            : Folder;

    return (
      <button
        key={group.id}
        type="button"
        onClick={() => setSelectedGroup(group)}
        className="w-full flex items-center gap-3.5 py-2.5 px-2 -mx-2 rounded-2xl text-left hover:bg-black/[0.03] active:bg-black/[0.06] dark:hover:bg-white/[0.045] dark:active:bg-white/[0.07] transition-colors group"
      >
        <div className="w-12 h-12 rounded-[10px] overflow-hidden bg-[#EAE9EE] dark:bg-[#1C1C1E] flex items-center justify-center shrink-0">
          {group.artwork ? (
            <Artwork
              src={group.artwork}
              alt={group.name}
              className="w-12 h-12"
              rounded="rounded-[10px]"
              iconSize={18}
            />
          ) : (
            <FallbackIcon className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
            {group.name}
          </p>
          <p className="text-[13px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5 tabular-nums">
            {group.subtitle}
            {group.totalDurationSec > 0 ? ` · ${formatMinutesLabel(group.totalDurationSec)}` : ''}
          </p>
        </div>
        <AppIcon
          name="forward"
          className="w-5 h-5 text-zinc-400 dark:text-zinc-500 group-hover:translate-x-0.5 transition-transform shrink-0"
        />
      </button>
    );
  };

  const renderTrackRow = (track: Track, list: Track[]) => {
    const isStored = storedIdSet.has(track.id);
    const isNative = nativeIdSet.has(track.id);
    return (
      <LibraryTrackListRow
        key={track.id}
        track={track}
        contextQueue={list}
        artworkOverride={artworkById.get(track.id)}
        onAttachLrc={
          isStored
            ? () => {
                setLrcTargetId(track.id);
                lrcInputRef.current?.click();
              }
            : undefined
        }
        onRemoveTrack={
          isStored
            ? () => {
                void removeStoredAudio(track.id);
              }
            : isNative
              ? () => {
                  void removeNativeLocalTrack(track.id);
                }
              : undefined
        }
        removeTrackLabel="Remove from Local Music"
      />
    );
  };

  const renderImportControls = (compact: boolean) => (
    <div
      className={
        compact
          ? 'flex items-center justify-between gap-2 flex-wrap py-1'
          : 'flex items-center justify-center gap-2.5 flex-wrap pt-2'
      }
    >
      {compact && (
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
          {activeTab === 'songs'
            ? `${filteredSongs.length} ${filteredSongs.length === 1 ? 'song' : 'songs'}`
            : activeTab === 'artists'
              ? `${artistGroups.length} ${artistGroups.length === 1 ? 'artist' : 'artists'}`
              : activeTab === 'albums'
                ? `${albumGroups.length} ${albumGroups.length === 1 ? 'album' : 'albums'}`
                : activeTab === 'playlists'
                  ? `${playlistGroups.length} ${playlistGroups.length === 1 ? 'playlist' : 'playlists'}`
                  : `${folderGroups.length} ${folderGroups.length === 1 ? 'folder' : 'folders'}`}
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap justify-center">
        {isNativeAndroid && (
          <>
            <button
              type="button"
              onClick={() => void scanNativeLocalAudio()}
              disabled={nativeAudioScanning}
              className="min-h-[38px] px-3.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-black text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition-transform active:scale-95"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${nativeAudioScanning ? 'animate-spin' : ''}`} />
              <span>{nativeAudioScanning ? 'Scanning...' : 'Scan Device'}</span>
            </button>
            <button
              type="button"
              onClick={() => void pickNativeLocalAudioFolder()}
              className="min-h-[38px] px-3.5 rounded-full wc-glass-control text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5 transition-transform active:scale-95"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Pick Folder</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => audioInputRef.current?.click()}
          className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-transform active:scale-95 ${
            isNativeAndroid
              ? 'wc-glass-control text-zinc-900 dark:text-zinc-100'
              : 'bg-zinc-950 text-white dark:bg-white dark:text-black'
          }`}
        >
          <FileAudio className="w-3.5 h-3.5" />
          <span>Import Files</span>
        </button>

        {!isNativeAndroid && (
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="min-h-[38px] px-3.5 rounded-full wc-glass-control text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5 transition-transform active:scale-95"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Select Folder</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragActive) setIsDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragActive(false);
        if (e.dataTransfer.files?.length) {
          void importLocalAudioFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden pickers for audio files, folders, and synchronized .lrc lyrics */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void importLocalAudioFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          handleFolderInputFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={lrcInputRef}
        type="file"
        accept=".lrc,.txt"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && lrcTargetId) {
            void importTrackLrc(lrcTargetId, file);
          }
          e.target.value = '';
          setLrcTargetId(null);
        }}
      />

      <LibraryTopHeader
        onBack={() => {
          if (activeDrilldown) {
            setSelectedGroup(null);
          } else {
            onBack();
          }
        }}
        backLabel={activeDrilldown ? 'Back to Local Music' : 'Back to Library'}
        isScrolled={isScrolled}
        showSearch
        searchOpen={searchOpen}
        onToggleSearch={() => {
          setSearchOpen((prev) => {
            if (prev) setSearchQuery('');
            return !prev;
          });
        }}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchPlaceholder="Search local songs, artists, folders..."
        sortOptions={LOCAL_SORT_OPTIONS}
        sortBy={sortBy}
        onSortChange={setSortBy}
      />

      <main
        className="w-full max-w-[920px] mx-auto px-5 sm:px-7 pb-36"
        style={{
          paddingTop: searchOpen
            ? 'calc(env(safe-area-inset-top, 0px) + 122px)'
            : 'calc(env(safe-area-inset-top, 0px) + 74px)',
        }}
      >
        {activeDrilldown ? (
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-[18px] overflow-hidden bg-[#E5E4EA] dark:bg-[#232325] flex items-center justify-center shrink-0">
                {activeDrilldown.artwork ? (
                  <Artwork
                    src={activeDrilldown.artwork}
                    alt={activeDrilldown.name}
                    className="w-20 h-20"
                    rounded="rounded-[18px]"
                    iconSize={28}
                  />
                ) : (
                  <Folder className="w-8 h-8 text-zinc-500/75 dark:text-[#66666A] fill-current" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-[24px] font-extrabold tracking-tight text-zinc-950 dark:text-white truncate">
                  {activeDrilldown.name}
                </h1>
                <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 truncate mt-1 tabular-nums">
                  {activeDrilldown.subtitle}
                  {activeDrilldown.totalDurationSec > 0
                    ? ` · ${formatMinutesLabel(activeDrilldown.totalDurationSec)}`
                    : ''}
                </p>
              </div>
            </div>

            {activeDrilldown.tracks.length > 0 && (
              <div className="grid grid-cols-2 gap-3 max-w-[380px]">
                <button
                  type="button"
                  onClick={() => playQueue(activeDrilldown.tracks)}
                  className="min-h-[46px] rounded-full bg-zinc-950 text-white dark:bg-white dark:text-black font-display text-[15px] font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  onClick={() => shuffleQueue(activeDrilldown.tracks)}
                  className="min-h-[46px] rounded-full wc-glass-control text-zinc-950 dark:text-white font-display text-[15px] font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
                >
                  <Shuffle className="w-4 h-4" />
                  <span>Shuffle</span>
                </button>
              </div>
            )}

            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              {activeDrilldown.tracks.map((track) =>
                renderTrackRow(track, activeDrilldown.tracks)
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Hero Centerpiece matching BitChord Local Music reference */}
            <section className="flex flex-col items-center text-center">
              <div
                className={`w-[62vw] max-w-[268px] aspect-square rounded-[22px] bg-[#E5E4EA] dark:bg-[#232325] ring-1 ring-black/[0.04] dark:ring-white/[0.06] shadow-[0_14px_38px_-14px_rgba(0,0,0,0.16)] dark:shadow-[0_18px_42px_-14px_rgba(0,0,0,0.65)] flex items-center justify-center transition-transform ${
                  isDragActive ? 'scale-[1.03] ring-2 ring-amber-500' : ''
                }`}
              >
                <Folder className="w-[84px] h-[84px] text-zinc-500/75 dark:text-[#66666A] fill-current" />
              </div>

              <h1 className="font-display text-[26px] sm:text-[29px] font-bold tracking-tight text-zinc-950 dark:text-white mt-5 leading-tight">
                Local Music
              </h1>
              <p className="text-[16px] sm:text-[17px] text-zinc-500 dark:text-zinc-400 mt-1">
                Audio files on device
              </p>
              <p className="text-[13.5px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums mt-1.5">
                {combinedTracks.length} {combinedTracks.length === 1 ? 'Track' : 'Tracks'} ·{' '}
                {formatMinutesLabel(totalDurationSec)}
              </p>

              {/* Play & Shuffle Actions */}
              <div className="w-full max-w-[440px] grid grid-cols-2 gap-3.5 mt-6">
                <button
                  type="button"
                  disabled={filteredSongs.length === 0}
                  onClick={() => playQueue(filteredSongs)}
                  className="min-h-[48px] rounded-full bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 font-display text-[15.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 transition-transform active:scale-[0.98]"
                >
                  <Play className="w-[17px] h-[17px] fill-current" />
                  <span>Play</span>
                </button>
                <button
                  type="button"
                  disabled={filteredSongs.length === 0}
                  onClick={() => shuffleQueue(filteredSongs)}
                  className="min-h-[48px] rounded-full wc-glass-control text-zinc-950 dark:text-white font-display text-[15.5px] font-bold flex items-center justify-center gap-2 disabled:opacity-40 transition-transform active:scale-[0.98]"
                >
                  <Shuffle className="w-[17px] h-[17px]" />
                  <span>Shuffle</span>
                </button>
              </div>
            </section>

            {/* 5-Tab Segmented Capsule: Songs | Artists | Albums | Playlists | Folders */}
            <nav aria-label="Local music categories" className="mt-6">
              <div className="max-w-[540px] mx-auto rounded-full wc-glass-segmented p-1 flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                {LOCAL_TABS.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroup(null);
                        setActiveTab(t.id);
                      }}
                      className={`flex-1 min-w-fit min-h-[40px] px-3 py-1.5 rounded-full text-[13px] sm:text-[13.5px] whitespace-nowrap transition-all ${
                        active
                          ? 'bg-white text-zinc-950 shadow-sm dark:bg-[#5E5E62] dark:text-white font-semibold'
                          : 'text-zinc-600 dark:text-zinc-300 font-medium hover:text-zinc-950 dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Permission denial feedback when native Android audio permission was declined */}
            {isNativeAndroid && nativeAudioPermissionGranted === false && (
              <div className="mt-5 rounded-[20px] wc-glass-group p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                    Audio permission required
                  </p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                    Allow device audio access to scan music folders, or use Pick Folder / Import Files manually.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void scanNativeLocalAudio()}
                  className="min-h-[40px] px-4 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-black text-xs font-semibold shrink-0"
                >
                  Grant Access
                </button>
              </div>
            )}

            {/* Empty State vs Populated Views */}
            {combinedTracks.length === 0 ? (
              <section
                aria-label="Import local audio"
                className="mt-7 rounded-[24px] wc-glass-group border-dashed p-7 text-center space-y-4"
              >
                <div className="space-y-1">
                  <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white">
                    No local audio files imported yet
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {isNativeAndroid
                      ? 'Scan your device audio library, pick a music folder, or import MP3, FLAC, WAV, OGG, M4A, or AAC files.'
                      : 'Select audio files or a music folder from your device, or drag and drop files here. Supports MP3, FLAC, WAV, OGG, M4A, and AAC.'}
                  </p>
                </div>
                {renderImportControls(false)}
              </section>
            ) : (
              <div className="mt-4 space-y-2">
                {renderImportControls(true)}

                {activeTab === 'songs' && (
                  filteredSongs.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        No local songs match &ldquo;{searchQuery.trim()}&rdquo;.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="min-h-[40px] px-4 rounded-full wc-glass-control text-xs font-semibold"
                      >
                        Clear search
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {filteredSongs.map((track) => renderTrackRow(track, filteredSongs))}
                    </div>
                  )
                )}

                {activeTab === 'artists' && (
                  artistGroups.length === 0 ? (
                    <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      No artists found.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {artistGroups.map((g) => renderGroupRow(g, 'artists'))}
                    </div>
                  )
                )}

                {activeTab === 'albums' && (
                  albumGroups.length === 0 ? (
                    <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      No albums found.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {albumGroups.map((g) => renderGroupRow(g, 'albums'))}
                    </div>
                  )
                )}

                {activeTab === 'playlists' && (
                  playlistGroups.length === 0 ? (
                    <div className="py-12 text-center space-y-1">
                      <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                        No playlists with local tracks yet
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Add any local song to a playlist using its three-dot menu.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {playlistGroups.map((g) => renderGroupRow(g, 'playlists'))}
                    </div>
                  )
                )}

                {activeTab === 'folders' && (
                  folderGroups.length === 0 ? (
                    <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
                      No folders found.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {folderGroups.map((g) => renderGroupRow(g, 'folders'))}
                    </div>
                  )
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
