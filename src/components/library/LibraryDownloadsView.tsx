import React, { useEffect, useMemo, useState } from 'react';
import { Play, Shuffle } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import {
  filterCompletedOfflineRecords,
  formatMinutesLabel,
  sortStoredRecords,
  type LibraryTrackSortKey,
} from '../../lib/localAudioMetadata';
import { LibraryTopHeader, type SortOptionItem } from './LibraryTopHeader';
import { LibraryTrackListRow } from './LibraryTrackListRow';

interface LibraryDownloadsViewProps {
  onBack: () => void;
}

const DOWNLOAD_SORT_OPTIONS: SortOptionItem[] = [
  { id: 'recent', label: 'Recently added' },
  { id: 'title', label: 'Title (A–Z)' },
  { id: 'artist', label: 'Artist (A–Z)' },
  { id: 'duration', label: 'Longest duration' },
  { id: 'size', label: 'Largest size' },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const DownloadHeroGlyph: React.FC<{ className?: string }> = ({ className = 'w-20 h-20' }) => (
  <svg
    viewBox="0 0 80 80"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path
      d="M40 16v30m0 0-12.5-12.5M40 46l12.5-12.5"
      stroke="currentColor"
      strokeWidth="9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M17 61h46"
      stroke="currentColor"
      strokeWidth="9"
      strokeLinecap="round"
    />
  </svg>
);

export const LibraryDownloadsView: React.FC<LibraryDownloadsViewProps> = ({ onBack }) => {
  const {
    offlineFiles,
    downloadQueue,
    pauseDownload,
    resumeDownload,
    retryDownload,
    cancelDownload,
    clearCompletedAndFailedDownloads,
    removeStoredAudio,
    playTrack,
    shuffle,
    toggleShuffle,
  } = useWaveChord();

  const [isScrolled, setIsScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibraryTrackSortKey>('recent');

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

  const completedRecords = useMemo(
    () => filterCompletedOfflineRecords(offlineFiles),
    [offlineFiles]
  );

  const visibleRecords = useMemo(() => {
    const sorted = sortStoredRecords(completedRecords, sortBy);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((rec) => {
      const t = rec.track;
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
      );
    });
  }, [completedRecords, sortBy, searchQuery]);

  const playableTracks = useMemo(
    () => visibleRecords.map((rec) => rec.track),
    [visibleRecords]
  );

  const totalDurationSec = useMemo(
    () => completedRecords.reduce((sum, rec) => sum + Math.max(0, rec.track.duration || 0), 0),
    [completedRecords]
  );

  const totalBytes = useMemo(
    () => completedRecords.reduce((sum, rec) => sum + Math.max(0, rec.sizeBytes || 0), 0),
    [completedRecords]
  );

  const activeTasks = useMemo(
    () => downloadQueue.filter((t) => t.status !== 'completed' && t.status !== 'cancelled'),
    [downloadQueue]
  );

  const hasFinishedQueueItems = useMemo(
    () =>
      downloadQueue.some(
        (t) => t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled'
      ),
    [downloadQueue]
  );

  const handlePlayAll = () => {
    if (playableTracks.length === 0) return;
    void playTrack(playableTracks[0], playableTracks);
  };

  const handleShuffleAll = () => {
    if (playableTracks.length === 0) return;
    if (!shuffle) toggleShuffle();
    const copy = [...playableTracks];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    void playTrack(copy[0], copy);
  };

  return (
    <div className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen overflow-x-clip">
      <LibraryTopHeader
        onBack={onBack}
        backLabel="Back to Library"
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
        searchPlaceholder="Search downloaded songs..."
        sortOptions={DOWNLOAD_SORT_OPTIONS}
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
        {/* Hero Artwork & Metadata */}
        <section className="flex flex-col items-center text-center">
          <div className="w-[62vw] max-w-[268px] aspect-square rounded-[22px] bg-[#E5E4EA] dark:bg-[#232325] ring-1 ring-black/[0.04] dark:ring-white/[0.06] shadow-[0_14px_38px_-14px_rgba(0,0,0,0.16)] dark:shadow-[0_18px_42px_-14px_rgba(0,0,0,0.65)] flex items-center justify-center">
            <DownloadHeroGlyph className="w-[82px] h-[82px] text-zinc-500/75 dark:text-[#66666A]" />
          </div>

          <h1 className="font-display text-[26px] sm:text-[29px] font-bold tracking-tight text-zinc-950 dark:text-white mt-5 leading-tight">
            Downloads
          </h1>
          <p className="text-[16px] sm:text-[17px] text-zinc-500 dark:text-zinc-400 mt-1">
            Downloaded songs
          </p>

          {completedRecords.length > 0 && (
            <p className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums mt-1.5">
              {completedRecords.length} {completedRecords.length === 1 ? 'Track' : 'Tracks'}
              {' · '}
              {formatMinutesLabel(totalDurationSec)}
              {totalBytes > 0 ? ` · ${formatBytes(totalBytes)}` : ''}
            </p>
          )}

          {playableTracks.length > 0 && (
            <div className="w-full max-w-[420px] grid grid-cols-2 gap-3.5 mt-6">
              <button
                type="button"
                onClick={handlePlayAll}
                className="min-h-[48px] rounded-full bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 font-display text-[15.5px] font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
              >
                <Play className="w-[17px] h-[17px] fill-current" />
                <span>Play</span>
              </button>
              <button
                type="button"
                onClick={handleShuffleAll}
                className="min-h-[48px] rounded-full wc-glass-control text-zinc-950 dark:text-white font-display text-[15.5px] font-bold flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
              >
                <Shuffle className="w-[17px] h-[17px]" />
                <span>Shuffle</span>
              </button>
            </div>
          )}
        </section>

        {/* Active Download Queue (isolated from completed playable list) */}
        {activeTasks.length > 0 && (
          <section
            aria-label="Active downloads"
            className="mt-7 rounded-[22px] wc-glass-group p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
                Download Queue
              </p>
              {hasFinishedQueueItems && (
                <button
                  type="button"
                  onClick={clearCompletedAndFailedDownloads}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                >
                  Clear finished
                </button>
              )}
            </div>

            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              {activeTasks.map((task) => (
                <div key={task.trackId} className="py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-zinc-950 dark:text-white truncate">
                        {task.track.title}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {task.track.artist}
                        {task.actualQualityLabel ? ` · ${task.actualQualityLabel}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.status === 'downloading' && (
                        <button
                          type="button"
                          onClick={() => pauseDownload(task.trackId)}
                          className="min-h-[36px] px-3 rounded-full wc-glass-control text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                        >
                          Pause
                        </button>
                      )}
                      {task.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => resumeDownload(task.trackId)}
                          className="min-h-[36px] px-3 rounded-full border border-amber-500/40 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                        >
                          Resume
                        </button>
                      )}
                      {task.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => retryDownload(task.trackId)}
                          className="min-h-[36px] px-3 rounded-full border border-amber-500/40 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                        >
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => cancelDownload(task.trackId)}
                        className="min-h-[36px] px-3 rounded-full border border-rose-500/30 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>

                  {(task.status === 'downloading' ||
                    task.status === 'paused' ||
                    task.status === 'queued') && (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${
                            task.status === 'paused' ? 'bg-amber-500' : 'bg-[#1ed760]'
                          }`}
                          style={{ width: `${Math.max(2, task.progressPct || 0)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                        <span>
                          {task.status === 'queued'
                            ? 'Queued'
                            : task.status === 'paused'
                              ? `Paused at ${task.progressPct}%`
                              : `Downloading · ${task.progressPct}%`}
                        </span>
                        <span>
                          {task.totalBytes && task.totalBytes > 0
                            ? `${formatBytes(task.receivedBytes)} / ${formatBytes(task.totalBytes)}`
                            : task.receivedBytes > 0
                              ? formatBytes(task.receivedBytes)
                              : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {task.status === 'failed' && task.errorMessage && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{task.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Empty State or Downloaded Tracks */}
        {completedRecords.length === 0 && activeTasks.length === 0 ? (
          <div className="mt-14 text-center space-y-1.5">
            <p className="text-[16px] text-zinc-500 dark:text-zinc-400">
              No downloaded tracks
            </p>
            <p className="text-[13px] text-zinc-400 dark:text-zinc-500">
              Use the three-dot menu on any song to download it for offline listening.
            </p>
          </div>
        ) : visibleRecords.length === 0 && searchQuery.trim() ? (
          <div className="mt-12 text-center space-y-3">
            <p className="text-[15.5px] text-zinc-500 dark:text-zinc-400">
              No downloaded songs match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="min-h-[40px] px-4 rounded-full wc-glass-control text-xs font-semibold text-zinc-900 dark:text-white"
            >
              Clear search
            </button>
          </div>
        ) : visibleRecords.length > 0 ? (
          <section aria-label="Downloaded songs list" className="mt-7 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
            {visibleRecords.map((record) => (
              <LibraryTrackListRow
                key={record.id}
                track={record.track}
                contextQueue={playableTracks}
                artworkOverride={record.artworkDataUrl}
                onRemoveTrack={() => {
                  void removeStoredAudio(record.id);
                }}
                removeTrackLabel="Remove download"
              />
            ))}
          </section>
        ) : null}
      </main>
    </div>
  );
};
