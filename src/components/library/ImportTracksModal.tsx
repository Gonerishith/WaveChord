import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, ListMusic, RefreshCw, Upload } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { AppIcon } from '../AppIcon';
import {
  MAX_IMPORT_SONGS,
  derivePlaylistNameFromFilename,
  limitImportSongsToMax,
  parseCsvTracks,
  parseTextTrackList,
  type ImportParseResult,
} from '../../lib/importListParser';
import {
  cancelImportJob,
  clearImportJobState,
  getImportJobSnapshot,
  resumeImportJob,
  startNewImportJob,
  startRetryUnmatchedJob,
  subscribeImportJobs,
  type ImportJobState,
} from '../../lib/importJobManager';

interface ImportTracksModalProps {
  open: boolean;
  onClose: () => void;
  onOpenPlaylist: (playlistId: string) => void;
}

export const ImportTracksModal: React.FC<ImportTracksModalProps> = ({
  open,
  onClose,
  onOpenPlaylist,
}) => {
  const { user, playlists, setAuthModalOpen, pushToast } = useWaveChord();
  const [inputMode, setInputMode] = useState<'csv' | 'list'>('csv');
  const [playlistName, setPlaylistName] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [csvRawText, setCsvRawText] = useState('');
  const [listRawText, setListRawText] = useState('');
  const [job, setJob] = useState<ImportJobState | null>(() => getImportJobSnapshot(user?.uid));
  const [forceSetupView, setForceSetupView] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setJob(getImportJobSnapshot(user?.uid));
    return subscribeImportJobs(() => {
      setJob(getImportJobSnapshot(user?.uid));
    });
  }, [user?.uid]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const parseResult: ImportParseResult | null = useMemo(() => {
    if (inputMode === 'csv') {
      if (!csvRawText.trim()) return null;
      return parseCsvTracks(csvRawText);
    }
    if (!listRawText.trim()) return null;
    return parseTextTrackList(listRawText);
  }, [inputMode, csvRawText, listRawText]);

  if (!open) return null;

  const isRunning = job?.status === 'running';
  const isResumable = job?.status === 'paused_resumable';
  const isCompleted = job?.status === 'completed' && !forceSetupView;
  const showProgressView = (isRunning || isResumable) && !forceSetupView;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      pushToast('File is too large. Please choose a CSV file under 10 MB.', 'error');
      return;
    }
    try {
      const text = await file.text();
      setSelectedFileName(file.name);
      setCsvRawText(text);
      setPlaylistName(derivePlaylistNameFromFilename(file.name));
    } catch {
      pushToast('Could not read the selected file.', 'error');
    }
  };

  const handleStartImport = (useFirst500Only = false) => {
    if (!user?.uid) {
      setAuthModalOpen(true);
      return;
    }
    if (!parseResult || parseResult.songs.length === 0) return;
    if (parseResult.exceedsLimit && !useFirst500Only) return;

    const songsToImport = useFirst500Only
      ? limitImportSongsToMax(parseResult.songs)
      : parseResult.songs;

    const resolvedName =
      playlistName.trim() ||
      (selectedFileName ? derivePlaylistNameFromFilename(selectedFileName) : 'Imported Playlist');

    setForceSetupView(false);
    startNewImportJob({
      uid: user.uid,
      playlistName: resolvedName,
      sourceType: parseResult.sourceType,
      songs: songsToImport,
    });
  };

  const handleRetryUnmatched = () => {
    if (!user?.uid || !job?.targetPlaylistId) return;
    const targetPlaylist = playlists.find((p) => p.id === job.targetPlaylistId);
    if (!targetPlaylist) {
      pushToast('Imported playlist could not be found.', 'error');
      return;
    }
    setForceSetupView(false);
    startRetryUnmatchedJob({ uid: user.uid, playlist: targetPlaylist });
  };

  const handleResetToNewImport = () => {
    if (!isRunning) {
      clearImportJobState(user?.uid);
    }
    setCsvRawText('');
    setListRawText('');
    setSelectedFileName('');
    setPlaylistName('');
    setForceSetupView(true);
  };

  const progressPct =
    job && job.totalCount > 0
      ? Math.min(100, Math.round((job.processedCount / job.totalCount) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Import from CSV or list"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/35 dark:bg-black/58 backdrop-blur-[6px]"
      />
      <div className="relative z-10 w-full max-w-lg max-h-[86vh] overflow-y-auto rounded-[28px] wc-glass-dialog wc-liquid-rim p-6 space-y-4 text-zinc-950 dark:text-white">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[18px] font-bold tracking-tight truncate">
              Import from CSV / list
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
              Parsed on your device and strictly matched on YouTube Music
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full shrink-0 bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white flex items-center justify-center transition-colors"
          >
            <AppIcon name="close" className="w-4 h-4" />
          </button>
        </div>

        {!user?.uid ? (
          <div className="rounded-2xl wc-glass-group p-4 space-y-3 text-center">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              Sign in with your WaveChord account to save imported playlists privately to your library.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                setAuthModalOpen(true);
              }}
              className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
            >
              Sign in
            </button>
          </div>
        ) : showProgressView && job ? (
          <div className="space-y-4">
            <div className="rounded-2xl wc-glass-group p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-sm font-bold truncate">
                  {job.mode === 'retry' ? `Retrying unmatched · ${job.playlistName}` : job.playlistName}
                </p>
                <span className="text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 shrink-0">
                  {job.processedCount} / {job.totalCount} ({progressPct}%)
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-900 dark:bg-white transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-600 dark:text-zinc-400 tabular-nums">
                <span>{job.matchedCount} matched</span>
                <span>{job.unmatchedCount} not found</span>
              </div>

              {job.currentBatchLabel && isRunning && (
                <p className="text-xs text-zinc-600 dark:text-zinc-400 truncate">
                  Matching: {job.currentBatchLabel}
                </p>
              )}

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isResumable
                  ? 'This import was paused before finishing. Resume to continue from where it left off.'
                  : 'You can close this dialog or browse other tabs — matching continues in the background.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => cancelImportJob(user.uid)}
                className="rounded-xl wc-glass-control px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400"
              >
                Cancel
              </button>
              {isResumable ? (
                <button
                  type="button"
                  onClick={() => resumeImportJob(user.uid)}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                >
                  Resume import
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                >
                  Continue in background
                </button>
              )}
            </div>
          </div>
        ) : isCompleted && job ? (
          <div className="space-y-4">
            <div className="rounded-2xl wc-glass-group p-4 space-y-2">
              <div className="flex items-center gap-2 text-zinc-950 dark:text-white">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                <p className="font-display text-sm font-bold truncate">{job.playlistName}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums">
                {job.matchedCount} matched, {job.unmatchedCount} not found
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                Saved to Library under the Imported section.
              </p>
            </div>

            {job.unmatchedSongs.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Unmatched songs ({job.unmatchedSongs.length})
                  </p>
                  <button
                    type="button"
                    onClick={handleRetryUnmatched}
                    className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-white"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-2xl wc-glass-group divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  {job.unmatchedSongs.map((item) => (
                    <div key={item.trackId} className="px-3.5 py-2.5 min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                        {item.artist}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleResetToNewImport}
                className="rounded-xl wc-glass-control px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                Import another
              </button>
              {job.targetPlaylistId && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = job.targetPlaylistId!;
                    onClose();
                    onOpenPlaylist(targetId);
                  }}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                >
                  Open playlist
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {job?.status === 'error' && job.errorMessage && (
              <div className="rounded-2xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{job.errorMessage}</span>
              </div>
            )}

            {/* Mode selector */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInputMode('csv')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs transition-all ${
                  inputMode === 'csv' ? 'wc-glass-chip-active font-bold' : 'wc-glass-chip font-medium'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                CSV file
              </button>
              <button
                type="button"
                onClick={() => setInputMode('list')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs transition-all ${
                  inputMode === 'list' ? 'wc-glass-chip-active font-bold' : 'wc-glass-chip font-medium'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" />
                Paste list
              </button>
            </div>

            {inputMode === 'csv' ? (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-2xl wc-glass-group border border-dashed border-black/15 dark:border-white/20 px-4 py-5 flex flex-col items-center justify-center gap-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
                >
                  <Upload className="w-5 h-5 text-zinc-700 dark:text-zinc-200" />
                  <span className="text-xs font-semibold text-zinc-900 dark:text-white">
                    {selectedFileName || 'Choose a .csv file'}
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Detects Track Name/Title, Artist, Album, and Duration columns automatically
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  One song per line (&ldquo;Title - Artist&rdquo;)
                </label>
                <textarea
                  value={listRawText}
                  onChange={(e) => setListRawText(e.target.value)}
                  rows={6}
                  placeholder={'Blinding Lights - The Weeknd\nStarboy - The Weeknd, Daft Punk\nMidnight City - M83'}
                  className="w-full rounded-2xl wc-glass-input px-3.5 py-2.5 text-xs sm:text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none resize-y"
                />
              </div>
            )}

            {/* Editable playlist name */}
            <div className="space-y-1.5">
              <label
                htmlFor="import-playlist-name"
                className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Playlist name
              </label>
              <input
                id="import-playlist-name"
                type="text"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                placeholder="Imported Playlist"
                maxLength={120}
                className="w-full rounded-2xl wc-glass-input px-3.5 py-2.5 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none"
              />
            </div>

            {/* Parse results / 500-song limit warning */}
            {parseResult && (
              <div className="space-y-2.5">
                {parseResult.error ? (
                  <div className="rounded-2xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{parseResult.error}</span>
                  </div>
                ) : (
                  <div className="rounded-2xl wc-glass-group p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-zinc-950 dark:text-white tabular-nums">
                        {parseResult.totalParsed} {parseResult.totalParsed === 1 ? 'song' : 'songs'} detected
                      </span>
                      {parseResult.skippedRows > 0 && (
                        <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {parseResult.skippedRows} skipped
                        </span>
                      )}
                    </div>

                    {parseResult.detectedColumns && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        Columns: {[
                          parseResult.detectedColumns.title,
                          parseResult.detectedColumns.artist,
                          parseResult.detectedColumns.album,
                          parseResult.detectedColumns.duration,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}

                    <div className="space-y-1 pt-0.5">
                      {parseResult.songs.slice(0, 3).map((song, idx) => (
                        <p
                          key={`${song.title}_${song.artist}_${idx}`}
                          className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate"
                        >
                          {idx + 1}. {song.title} — {song.artist}
                        </p>
                      ))}
                      {parseResult.songs.length > 3 && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          and {parseResult.songs.length - 3} more...
                        </p>
                      )}
                    </div>

                    {parseResult.exceedsLimit && (
                      <div className="rounded-xl bg-amber-500/12 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                        <p className="font-semibold">
                          Maximum {MAX_IMPORT_SONGS} songs per import
                        </p>
                        <p>
                          This list has {parseResult.totalParsed} songs. You can import the first{' '}
                          {MAX_IMPORT_SONGS} songs now.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Footer actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl wc-glass-control px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                Cancel
              </button>
              {parseResult && !parseResult.error && parseResult.exceedsLimit ? (
                <button
                  type="button"
                  onClick={() => handleStartImport(true)}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors"
                >
                  Import first {MAX_IMPORT_SONGS} songs
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!parseResult || Boolean(parseResult.error) || parseResult.songs.length === 0}
                  onClick={() => handleStartImport(false)}
                  className="rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 px-4 py-2 text-xs font-bold transition-colors disabled:opacity-40"
                >
                  Start import
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
