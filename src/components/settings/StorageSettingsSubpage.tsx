import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, RefreshCw, Trash2 } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import {
  DEFAULT_SONG_CACHE_LIMIT_BYTES,
  formatStorageLimit,
  formatStorageSize,
  MAX_SONG_CACHE_LIMIT_BYTES,
  mediaCache,
  MIN_SONG_CACHE_LIMIT_BYTES,
  normalizeSongCacheLimitBytes,
  SONG_CACHE_STEP_BYTES,
  type MediaCacheStats,
} from '../../lib/mediaCache';
import { SettingsPageShell, SettingsSwitch } from './SettingsPrimitives';

interface StorageSettingsSubpageProps {
  onBack: () => void;
}

const StorageDriveIcon: React.FC<{ className?: string }> = ({ className = 'w-[22px] h-[22px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5.2 6.5h13.6a2 2 0 0 1 1.9 1.4l1.1 3.7a2 2 0 0 1 .1.6v4.3a2 2 0 0 1-2 2H4.1a2 2 0 0 1-2-2v-4.3a2 2 0 0 1 .1-.6l1.1-3.7a2 2 0 0 1 1.9-1.4Z" />
    <path d="M2.2 12.2h19.6" />
    <path d="M7 15.2v.1M9.5 15.2v.1M12 15.2v.1M14.5 15.2v.1M17 15.2v.1" strokeWidth="2.1" />
  </svg>
);

type ConfirmDialogType = 'song' | 'image' | null;

export const StorageSettingsSubpage: React.FC<StorageSettingsSubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, storageStats, pushToast } = useWaveChord();

  const savedLimitBytes = useMemo(
    () =>
      normalizeSongCacheLimitBytes(
        preferences.songCacheLimitBytes ?? DEFAULT_SONG_CACHE_LIMIT_BYTES
      ),
    [preferences.songCacheLimitBytes]
  );

  const [draftLimitBytes, setDraftLimitBytes] = useState<number>(savedLimitBytes);
  const [cacheStats, setCacheStats] = useState<MediaCacheStats>({
    songCacheBytes: 0,
    songCacheCount: 0,
    playableSongCacheCount: 0,
    imageCacheBytes: 0,
    imageCacheCount: 0,
    inMemoryImageCacheCount: 0,
    storageBackend: 'web',
  });
  const [loadingStats, setLoadingStats] = useState(true);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogType>(null);
  const [clearingKind, setClearingKind] = useState<ConfirmDialogType>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const commitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraftLimitBytes(savedLimitBytes);
  }, [savedLimitBytes]);

  const refreshCacheStats = useCallback(async () => {
    try {
      const next = await mediaCache.getStats();
      setCacheStats(next);
    } catch {
      // Keep last known stats cleanly
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void refreshCacheStats();
    const unsub = mediaCache.subscribe(() => {
      void refreshCacheStats();
    });
    return () => {
      unsub();
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, [refreshCacheStats]);

  const showCachedFolder = Boolean(preferences.showCachedSongsFolder);

  const handleToggleCachedSongsFolder = async (nextEnabled: boolean) => {
    setStatusError(null);
    try {
      await updatePreferences({ showCachedSongsFolder: nextEnabled });
      pushToast(
        nextEnabled
          ? 'Cached songs folder added to Library.'
          : 'Cached songs folder hidden from Library. Cached files were kept.',
        'info'
      );
    } catch {
      setStatusError('Could not save folder preference on this device.');
    }
  };

  const commitSongCacheLimit = useCallback(
    async (rawBytes: number) => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
      const normalized = normalizeSongCacheLimitBytes(rawBytes);
      setDraftLimitBytes(normalized);
      setStatusError(null);
      try {
        await updatePreferences({ songCacheLimitBytes: normalized });
        const eviction = await mediaCache.setSongCacheLimit(normalized);
        await refreshCacheStats();
        if (eviction.evictedCount > 0) {
          pushToast(
            `Song cache limit set to ${formatStorageLimit(normalized)} · Freed ${formatStorageSize(eviction.freedBytes)} from oldest cached songs.`,
            'info'
          );
        }
        if (eviction.errors.length > 0) {
          setStatusError(eviction.errors[0]);
        }
      } catch {
        setStatusError('Unable to apply the updated song cache limit.');
      }
    },
    [pushToast, refreshCacheStats, updatePreferences]
  );

  const handleSliderChange = (nextBytes: number) => {
    const normalized = normalizeSongCacheLimitBytes(nextBytes);
    setDraftLimitBytes(normalized);
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      void commitSongCacheLimit(normalized);
    }, 260);
  };

  const handleConfirmClear = async () => {
    const target = confirmDialog;
    if (!target || clearingKind) return;
    setClearingKind(target);
    setStatusError(null);
    try {
      if (target === 'song') {
        const res = await mediaCache.clearSongCache();
        await refreshCacheStats();
        setConfirmDialog(null);
        if (res.failedCount > 0) {
          const msg = res.partialFailure
            ? `Cleared ${formatStorageSize(res.freedBytes)}, but ${res.failedCount} cached item${res.failedCount === 1 ? '' : 's'} could not be removed.`
            : res.errors[0] || 'Unable to clear song cache.';
          setStatusError(msg);
          pushToast(msg, 'error');
        } else if (res.clearedCount === 0 && res.freedBytes === 0) {
          pushToast('Song cache is already empty.', 'info');
        } else {
          pushToast(
            `Cleared song cache · Freed ${formatStorageSize(res.freedBytes)}.`,
            'success'
          );
        }
      } else {
        const res = await mediaCache.clearImageCache();
        await refreshCacheStats();
        setConfirmDialog(null);
        if (res.failedCount > 0) {
          const msg = res.partialFailure
            ? `Cleared ${formatStorageSize(res.freedBytes)} of artwork cache, but ${res.failedCount} item${res.failedCount === 1 ? '' : 's'} could not be removed.`
            : res.errors[0] || 'Unable to clear image cache.';
          setStatusError(msg);
          pushToast(msg, 'error');
        } else if (res.clearedCount === 0 && res.freedBytes === 0) {
          pushToast('Image cache is already empty.', 'info');
        } else {
          pushToast(
            res.freedBytes > 0
              ? `Cleared image cache · Freed ${formatStorageSize(res.freedBytes)}.`
              : 'Cleared cached artwork and thumbnails.',
            'success'
          );
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Storage operation could not be completed.';
      setStatusError(msg);
      pushToast(msg, 'error');
      setConfirmDialog(null);
    } finally {
      setClearingKind(null);
    }
  };

  const sliderPercent = useMemo(() => {
    const span = MAX_SONG_CACHE_LIMIT_BYTES - MIN_SONG_CACHE_LIMIT_BYTES;
    if (span <= 0) return 0;
    const raw = ((draftLimitBytes - MIN_SONG_CACHE_LIMIT_BYTES) / span) * 100;
    return Math.max(0, Math.min(100, raw));
  }, [draftLimitBytes]);

  return (
    <SettingsPageShell title="Storage" onBack={onBack}>
      <div className="rounded-[22px] wc-glass-group overflow-hidden divide-y divide-black/[0.06] dark:divide-white/[0.06]">
        {/* 1. Show cached songs folder */}
        <div className="flex items-center justify-between gap-3.5 px-4 py-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <span className="mt-0.5 text-zinc-900 dark:text-white shrink-0">
              <RefreshCw className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-white leading-snug">
                Show cached songs folder
              </p>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.35] mt-1">
                Adds a Cached songs folder to Library with the YouTube and JioSaavn songs kept in the song cache
              </p>
            </div>
          </div>
          <div className="shrink-0 pl-1">
            <SettingsSwitch
              checked={showCachedFolder}
              onChange={(next) => void handleToggleCachedSongsFolder(next)}
              label="Show cached songs folder"
            />
          </div>
        </div>

        {/* 2. Song cache limit */}
        <div className="px-4 pt-4 pb-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <span className="mt-0.5 text-zinc-900 dark:text-white shrink-0">
                <StorageDriveIcon className="w-[22px] h-[22px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-white leading-snug">
                  Song cache limit
                </p>
                <p className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.35] mt-1">
                  Keeps downloaded audio on disk for instant seeking and replays
                </p>
              </div>
            </div>
            <span className="shrink-0 pt-0.5 text-[15px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
              {formatStorageLimit(draftLimitBytes)}
            </span>
          </div>

          {/* Custom horizontal slider matching reference: rounded dark track + tall white vertical bar thumb */}
          <div className="pl-[36px] pr-1">
            <div className="relative h-10 flex items-center select-none touch-none">
              <div className="relative w-full h-[14px] rounded-full bg-black/[0.09] dark:bg-white/[0.11] overflow-hidden">
                <div
                  className="h-full rounded-full bg-black/[0.18] dark:bg-white/[0.22] transition-[width] duration-75"
                  style={{ width: `${sliderPercent}%` }}
                />
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[5px] h-9 rounded-full bg-zinc-950 dark:bg-white shadow-[0_1px_6px_rgba(0,0,0,0.45)] transition-[left] duration-75"
                style={{ left: `calc(6px + (100% - 12px) * ${sliderPercent / 100})` }}
              />
              <input
                type="range"
                aria-label="Song cache limit"
                aria-valuetext={formatStorageLimit(draftLimitBytes)}
                min={MIN_SONG_CACHE_LIMIT_BYTES}
                max={MAX_SONG_CACHE_LIMIT_BYTES}
                step={SONG_CACHE_STEP_BYTES}
                value={draftLimitBytes}
                onChange={(e) => handleSliderChange(Number(e.target.value))}
                onPointerUp={() => void commitSongCacheLimit(draftLimitBytes)}
                onKeyUp={() => void commitSongCacheLimit(draftLimitBytes)}
                onBlur={() => {
                  if (draftLimitBytes !== savedLimitBytes) {
                    void commitSongCacheLimit(draftLimitBytes);
                  }
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* 3. Clear song cache */}
        <button
          type="button"
          onClick={() => {
            setStatusError(null);
            setConfirmDialog('song');
          }}
          className="w-full flex items-center justify-between gap-3 px-4 py-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] active:bg-black/[0.06] dark:active:bg-white/[0.08] transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span className="text-zinc-900 dark:text-white shrink-0">
              <Trash2 className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-white leading-snug">
                Clear song cache
              </p>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.35] mt-0.5">
                Frees space used by downloaded audio
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!loadingStats && cacheStats.songCacheBytes > 0 && (
              <span className="text-[13px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {formatStorageSize(cacheStats.songCacheBytes)}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-zinc-400 dark:text-zinc-500" />
          </div>
        </button>

        {/* 4. Clear image cache */}
        <button
          type="button"
          onClick={() => {
            setStatusError(null);
            setConfirmDialog('image');
          }}
          className="w-full flex items-center justify-between gap-3 px-4 py-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] active:bg-black/[0.06] dark:active:bg-white/[0.08] transition-colors"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span className="text-zinc-900 dark:text-white shrink-0">
              <Trash2 className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-white leading-snug">
                Clear image cache
              </p>
              <p className="text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.35] mt-0.5">
                Frees space used by album artwork
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!loadingStats && cacheStats.imageCacheBytes > 0 && (
              <span className="text-[13px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {formatStorageSize(cacheStats.imageCacheBytes)}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-zinc-400 dark:text-zinc-500" />
          </div>
        </button>
      </div>

      {/* Subtle real usage summary footer (preserves clean reference silhouette) */}
      <div className="px-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] text-zinc-500 dark:text-zinc-500 tabular-nums">
        <span>
          Song cache: {formatStorageSize(cacheStats.songCacheBytes)} /{' '}
          {formatStorageLimit(draftLimitBytes)}
          {cacheStats.playableSongCacheCount > 0
            ? ` (${cacheStats.playableSongCacheCount} ${
                cacheStats.playableSongCacheCount === 1 ? 'song' : 'songs'
              })`
            : ''}
        </span>
        <span>
          Image cache: {formatStorageSize(cacheStats.imageCacheBytes)}
          {storageStats.offlineCount > 0
            ? ` · Offline downloads (protected): ${formatStorageSize(
                storageStats.offlineAudioBytes ?? storageStats.totalBytes
              )}`
            : ''}
        </span>
      </div>

      {statusError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-300"
        >
          {statusError}
        </div>
      )}

      {/* Confirmation Dialog for Clear Song Cache / Clear Image Cache */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="storage-clear-dialog-title"
          className="fixed inset-0 z-[80] flex items-center justify-center p-5"
        >
          <button
            type="button"
            aria-label="Cancel clear cache"
            disabled={clearingKind !== null}
            onClick={() => setConfirmDialog(null)}
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
          />
          <div className="relative z-10 w-full max-w-[360px] rounded-[24px] wc-glass-modal p-5 space-y-4">
            <div className="space-y-1.5">
              <h2
                id="storage-clear-dialog-title"
                className="font-display text-[18px] font-bold text-zinc-950 dark:text-white"
              >
                {confirmDialog === 'song' ? 'Clear song cache?' : 'Clear image cache?'}
              </h2>
              {confirmDialog === 'song' ? (
                <p className="text-[13.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {cacheStats.songCacheBytes > 0
                    ? `This will remove ${formatStorageSize(
                        cacheStats.songCacheBytes
                      )} of cached streaming audio${
                        cacheStats.songCacheCount > 0
                          ? ` (${cacheStats.songCacheCount} cached ${
                              cacheStats.songCacheCount === 1 ? 'entry' : 'entries'
                            })`
                          : ''
                      }. `
                    : 'Your song cache is currently empty (0 B). '}
                  Your offline downloads, local music, playlists, and library data will not be deleted.
                </p>
              ) : (
                <p className="text-[13.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {cacheStats.imageCacheBytes > 0
                    ? `This will free ${formatStorageSize(
                        cacheStats.imageCacheBytes
                      )} of cached album artwork and thumbnails. `
                    : cacheStats.inMemoryImageCacheCount > 0
                    ? `This will clear ${cacheStats.inMemoryImageCacheCount} cached in-memory artwork entries. `
                    : 'Your disposable image cache is currently empty (0 B). '}
                  Offline download artwork and user images are preserved, and album artwork will reload automatically when needed.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={clearingKind !== null}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2.5 rounded-xl text-[13.5px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingKind !== null}
                onClick={() => void handleConfirmClear()}
                className="px-4 py-2.5 rounded-xl text-[13.5px] font-semibold bg-rose-600 text-white hover:bg-rose-500 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {clearingKind !== null ? 'Clearing...' : 'Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </SettingsPageShell>
  );
};
