import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Compass,
  Download,
  EyeOff,
  FileAudio,
  FolderPlus,
  Gauge,
  Globe,
  HardDrive,
  Heart,
  Home,
  Info,
  Keyboard,
  Languages,
  LayoutGrid,
  Library,
  Loader2,
  Palette,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Search,
  ShieldAlert,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Video,
  Users,
  Volume2,
  Watch,
  Wifi,
  X,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import {
  SELECTABLE_APP_ICONS,
  applySelectableAppIcon,
  getNativeAndroidAppIconStatus,
  isAndroidNativeAppIconSupported,
  isSelectableAppIconId,
  readPersistedAppIconId,
  subscribeAppIconChange,
  writePersistedAppIconId,
  type SelectableAppIcon,
} from '../../lib/appIcons';
import { EQ_LABELS, EQ_PRESETS } from '../../lib/audioEngine';
import { detectMatchingEqPreset } from '../../lib/audioPresets';
import { evaluateWifiDownloadConstraint } from '../../lib/audioMetadataExport';
import { StorageSettingsSubpage } from './StorageSettingsSubpage';
import {
  LIQUID_GLASS_PRESETS,
  clampGlassLevel,
  getGlassPresetLabel,
  getPresetDefaultLevel,
  inferPresetFromLevel,
} from '../../lib/liquidGlass';
import type { AudioQualityPreference, GlassIntensity, ThemeMode } from '../../types/music';
import { GlassSegmentedControl } from '../LiquidGlass';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsPickerSheet,
  SettingsRow,
  SettingsSectionTitle,
  SettingsToggleRow,
} from './SettingsPrimitives';

interface SubpageProps {
  onBack: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/* 1. Audio Quality + Equalizer */
export const AudioQualitySubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, applyEqPreset, activeAudioInfo, ytMusicStatus } =
    useWaveChord();

  const [qualityPicker, setQualityPicker] = useState<'default' | 'wifi' | 'mobile' | 'preset' | null>(
    null
  );

  const qualityLabel =
    preferences.audioQuality === 'lossless'
      ? 'Lossless'
      : preferences.audioQuality === 'standard'
      ? 'Standard'
      : 'High';

  const handleBandChange = async (idx: number, gain: number) => {
    const nextBands = [...preferences.eqBands];
    nextBands[idx] = gain;
    await updatePreferences({
      eqEnabled: true,
      eqPreset: detectMatchingEqPreset(nextBands),
      eqBands: nextBands,
    });
  };

  return (
    <SettingsPageShell title="Audio quality" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Streaming quality</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<SlidersHorizontal className="w-5 h-5" />}
            title="Preferred stream quality"
            value={qualityLabel}
            onClick={() => setQualityPicker('default')}
            showChevron
          />
          <SettingsRow
            icon={<Wifi className="w-5 h-5" />}
            title="Wi-Fi streaming"
            value={preferences.wifiAudioQuality || 'Lossless'}
            onClick={() => setQualityPicker('wifi')}
            showChevron
          />
          <SettingsRow
            icon={<Gauge className="w-5 h-5" />}
            title="Mobile data streaming"
            value={preferences.mobileAudioQuality || 'High'}
            onClick={() => setQualityPicker('mobile')}
            showChevron
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Stream delivery</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            title="Prefer direct audio stream"
            subtitle="Route directly from resolved audio source when supported"
            checked={preferences.directSourceStream !== false}
            onChange={(val) => updatePreferences({ directSourceStream: val })}
          />
          <SettingsToggleRow
            title="YouTube Music high-bitrate stream"
            subtitle={
              ytMusicStatus?.connected
                ? 'Request highest available format on signed-in session'
                : 'Sign in to YouTube Music to enable'
            }
            checked={Boolean(preferences.ytMusicPremiumAudio)}
            onChange={(val) => updatePreferences({ ytMusicPremiumAudio: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Equalizer</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            title="Enable 7-band equalizer"
            checked={preferences.eqEnabled}
            onChange={(val) => updatePreferences({ eqEnabled: val })}
          />
          <SettingsRow
            title="Preset"
            value={preferences.eqPreset}
            onClick={() => setQualityPicker('preset')}
            showChevron
          />
          <div className="px-4 py-4 space-y-4">
            <div className="grid grid-cols-7 gap-1.5">
              {EQ_LABELS.map((label, idx) => {
                const gain = preferences.eqBands[idx] ?? 0;
                return (
                  <div key={label} className="flex flex-col items-center gap-1.5">
                    <span className="text-[10.5px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {gain > 0 ? `+${gain}` : gain}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={gain}
                      aria-label={`${label} gain`}
                      onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                      className="w-full wc-accent-range cursor-pointer"
                    />
                    <span className="text-[10px] text-zinc-600 dark:text-zinc-400 truncate max-w-full">
                      {label.replace(' Hz', '').replace(' kHz', 'k')}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
              <div className="flex items-center justify-between text-[13px] mb-1.5">
                <span className="text-zinc-900 dark:text-zinc-200 font-medium">Bass boost</span>
                <span className="font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                  +{preferences.bassBoost} dB
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={preferences.bassBoost}
                aria-label="Bass boost"
                onChange={(e) => updatePreferences({ bassBoost: Number(e.target.value) })}
                className="w-full wc-accent-range cursor-pointer"
              />
            </div>
          </div>
        </SettingsGroup>
      </div>

      {activeAudioInfo && (
        <div>
          <SettingsSectionTitle>Current output format</SettingsSectionTitle>
          <SettingsGroup>
            <SettingsRow
              title={activeAudioInfo.sourceName || 'Active stream'}
              subtitle={[
                activeAudioInfo.codec !== 'UNKNOWN' ? activeAudioInfo.codec : null,
                activeAudioInfo.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps` : null,
                activeAudioInfo.sampleRateHz
                  ? `${(activeAudioInfo.sampleRateHz / 1000).toFixed(1)} kHz`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              value={activeAudioInfo.isLossless ? 'Lossless' : 'Compressed'}
            />
          </SettingsGroup>
        </div>
      )}

      <SettingsPickerSheet<AudioQualityPreference>
        open={qualityPicker === 'default'}
        title="Preferred stream quality"
        selectedValue={preferences.audioQuality}
        onSelect={(val) => updatePreferences({ audioQuality: val })}
        onClose={() => setQualityPicker(null)}
        options={[
          { value: 'lossless', label: 'Lossless', subtitle: 'Best available bitrate & lossless' },
          { value: 'high', label: 'High', subtitle: '256–320 kbps high fidelity' },
          { value: 'standard', label: 'Standard', subtitle: 'Lower bandwidth usage' },
        ]}
      />

      <SettingsPickerSheet<'Lossless' | 'High' | 'Standard'>
        open={qualityPicker === 'wifi'}
        title="Wi-Fi streaming"
        selectedValue={preferences.wifiAudioQuality || 'Lossless'}
        onSelect={(val) => updatePreferences({ wifiAudioQuality: val })}
        onClose={() => setQualityPicker(null)}
        options={[
          { value: 'Lossless', label: 'Lossless' },
          { value: 'High', label: 'High' },
          { value: 'Standard', label: 'Standard' },
        ]}
      />

      <SettingsPickerSheet<'Lossless' | 'High' | 'Standard'>
        open={qualityPicker === 'mobile'}
        title="Mobile data streaming"
        selectedValue={preferences.mobileAudioQuality || 'High'}
        onSelect={(val) => updatePreferences({ mobileAudioQuality: val })}
        onClose={() => setQualityPicker(null)}
        options={[
          { value: 'Lossless', label: 'Lossless' },
          { value: 'High', label: 'High' },
          { value: 'Standard', label: 'Standard' },
        ]}
      />

      <SettingsPickerSheet<string>
        open={qualityPicker === 'preset'}
        title="Equalizer preset"
        selectedValue={preferences.eqPreset}
        onSelect={(val) => applyEqPreset(val)}
        onClose={() => setQualityPicker(null)}
        options={Object.keys(EQ_PRESETS).map((name) => ({ value: name, label: name }))}
      />
    </SettingsPageShell>
  );
};

/* 2. Downloads */
function formatDownloadSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null || !Number.isFinite(etaSeconds) || etaSeconds < 0) return '';
  if (etaSeconds < 1) return '<1s left';
  if (etaSeconds < 60) return `${Math.ceil(etaSeconds)}s left`;
  const m = Math.floor(etaSeconds / 60);
  const s = Math.ceil(etaSeconds % 60);
  return `${m}m ${s}s left`;
}

export const DownloadsSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const {
    offlineFiles,
    storageStats,
    playTrack,
    removeStoredAudio,
    clearOfflineDownloads,
    preferences,
    updatePreferences,
    setSettingsSubView,
    downloadQueue,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    retryDownload,
    clearCompletedAndFailedDownloads,
    offlineSubscribedPlaylistIds,
    requestStoragePersistence,
  } = useWaveChord();

  const [confirmClearDownloads, setConfirmClearDownloads] = useState(false);

  const offlineBytes = offlineFiles.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
  const quality = preferences.downloadQuality || 'lossless';
  const qualityLabel = quality.charAt(0).toUpperCase() + quality.slice(1);
  const qualitySubtitle =
    quality === 'lossless'
      ? 'Lossless FLAC/WAV when offered by source, or best available 192–320 kbps stream'
      : quality === 'high'
      ? 'High quality 192–320 kbps source stream (~8 MB per track)'
      : 'Standard ~96–160 kbps compact download (~4 MB per track)';

  const wifiStatus = evaluateWifiDownloadConstraint(Boolean(preferences.downloadOverWifiOnly));
  const wifiSubtitle = !wifiStatus.apiSupported
    ? 'Network Information API unavailable in this browser — connection type cannot be detected automatically'
    : preferences.downloadOverWifiOnly
    ? `Active (${wifiStatus.connectionTypeLabel}) — pauses new downloads when cellular data is detected`
    : `Prevent new downloads over mobile data (${wifiStatus.connectionTypeLabel} detected)`;

  const queueItems = downloadQueue.filter((t) => t.status !== 'cancelled');
  const activeCount = queueItems.filter((t) => t.status === 'downloading' || t.status === 'queued').length;
  const pausedCount = queueItems.filter((t) => t.status === 'paused').length;
  const failedCount = queueItems.filter((t) => t.status === 'failed').length;
  const hasFinishedOrFailed = downloadQueue.some(
    (t) => t.status === 'completed' || t.status === 'failed' || t.status === 'cancelled'
  );

  return (
    <SettingsPageShell title="Downloads" onBack={onBack}>
      <div>
        <SettingsGroup>
          <SettingsRow
            icon={<Download className="w-5 h-5" />}
            title="Download quality"
            subtitle={qualitySubtitle}
            value={qualityLabel}
            onClick={() => setSettingsSubView('downloadQuality')}
            showChevron
          />
          <SettingsToggleRow
            title="Download over Wi-Fi only"
            subtitle={wifiSubtitle}
            checked={Boolean(preferences.downloadOverWifiOnly)}
            onChange={(val) => updatePreferences({ downloadOverWifiOnly: val })}
          />
          <SettingsToggleRow
            title="Export compatible downloads"
            subtitle="Also save a tagged audio file (.mp3 / .flac / .m4a) with embedded ID3/Vorbis metadata & cover art to browser Downloads"
            checked={preferences.exportCompatibleDownloads !== false}
            onChange={(val) => updatePreferences({ exportCompatibleDownloads: val })}
          />
          <SettingsToggleRow
            title="Keep playlists updated"
            subtitle={`Checks subscribed offline playlists (${offlineSubscribedPlaylistIds.length}) for new eligible tracks on startup and while WaveChord is open. Never auto-deletes removed songs.`}
            checked={preferences.keepPlaylistsUpdated !== false}
            onChange={(val) => updatePreferences({ keepPlaylistsUpdated: val })}
          />
          <SettingsToggleRow
            title="Download liked songs"
            subtitle="Automatically queues eligible liked songs that permit offline downloading"
            checked={preferences.downloadLikedSongs !== false}
            onChange={(val) => updatePreferences({ downloadLikedSongs: val })}
          />
        </SettingsGroup>
      </div>

      {queueItems.length > 0 && (
        <div>
          <div className="flex items-center justify-between pr-2">
            <SettingsSectionTitle>
              Download queue ({activeCount} active{pausedCount > 0 ? ` · ${pausedCount} paused` : ''}
              {failedCount > 0 ? ` · ${failedCount} failed` : ''})
            </SettingsSectionTitle>
            {hasFinishedOrFailed && (
              <button
                type="button"
                onClick={clearCompletedAndFailedDownloads}
                className="text-[12px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
              >
                Clear finished
              </button>
            )}
          </div>
          <SettingsGroup>
            {queueItems.map((task) => {
              const speedLabel = formatDownloadSpeed(task.speedBytesPerSec);
              const etaLabel = formatEta(task.etaSeconds);
              const bytesLabel =
                task.totalBytes && task.totalBytes > 0
                  ? `${formatBytes(task.receivedBytes)} / ${formatBytes(task.totalBytes)}`
                  : task.receivedBytes > 0
                  ? formatBytes(task.receivedBytes)
                  : '';

              return (
                <div key={task.trackId} className="px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">
                        {task.track.title}
                      </p>
                      <p className="text-[12px] text-zinc-600 dark:text-zinc-400 truncate">
                        {task.track.artist}
                        {task.actualQualityLabel ? ` · ${task.actualQualityLabel}` : ''}
                        {bytesLabel ? ` · ${bytesLabel}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {task.status === 'downloading' && (
                        <button
                          type="button"
                          onClick={() => pauseDownload(task.trackId)}
                          title="Pause download"
                          aria-label={`Pause download for ${task.track.title}`}
                          className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                        >
                          <Pause className="w-4 h-4" />
                        </button>
                      )}
                      {task.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => resumeDownload(task.trackId)}
                          title="Resume download"
                          aria-label={`Resume download for ${task.track.title}`}
                          className="p-2 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                      )}
                      {task.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => retryDownload(task.trackId)}
                          title="Retry download"
                          aria-label={`Retry download for ${task.track.title}`}
                          className="p-2 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                      {task.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => cancelDownload(task.trackId)}
                          title="Cancel download"
                          aria-label={`Cancel download for ${task.track.title}`}
                          className="p-2 rounded-lg text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {(task.status === 'downloading' || task.status === 'paused' || task.status === 'queued') && (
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
                            ? 'Queued (max 2 simultaneous downloads)'
                            : task.status === 'paused'
                            ? `Paused at ${task.progressPct}%`
                            : `Downloading · ${task.progressPct}%`}
                        </span>
                        <span>
                          {[speedLabel, etaLabel].filter(Boolean).join(' · ')}
                        </span>
                      </div>
                    </div>
                  )}

                  {task.status === 'failed' && task.errorMessage && (
                    <p className="text-[11.5px] text-rose-600 dark:text-rose-400">
                      Failed: {task.errorMessage}
                    </p>
                  )}

                  {task.status === 'completed' && (
                    <p className="text-[11.5px] text-emerald-600 dark:text-emerald-400">
                      Completed · Saved to offline library
                    </p>
                  )}
                </div>
              );
            })}
          </SettingsGroup>
        </div>
      )}

      <div>
        <SettingsSectionTitle>Offline library</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<HardDrive className="w-5 h-5" />}
            title="Storage location"
            subtitle="Account-isolated IndexedDB offline vault (audio, artwork & synced lyrics)"
            value={formatBytes(offlineBytes || storageStats.totalBytes)}
          />
          <SettingsRow
            icon={<ShieldAlert className="w-5 h-5" />}
            title="Storage durability"
            subtitle={
              storageStats.isPersisted
                ? 'Browser persistent storage granted — protected against automatic eviction'
                : 'Best-effort browser storage — tap to request persistent storage protection'
            }
            value={storageStats.isPersisted ? 'Granted' : 'Best-effort'}
            onClick={storageStats.isPersisted ? undefined : () => void requestStoragePersistence()}
          />
          {offlineFiles.length > 0 && !confirmClearDownloads && (
            <SettingsRow
              icon={<Trash2 className="w-5 h-5" />}
              title="Remove all downloads"
              subtitle={`${offlineFiles.length} saved ${offlineFiles.length === 1 ? 'track' : 'tracks'}`}
              onClick={() => setConfirmClearDownloads(true)}
              destructive
            />
          )}
          {offlineFiles.length > 0 && confirmClearDownloads && (
            <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-rose-500/5">
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-rose-600 dark:text-rose-400">
                  Confirm removing all {offlineFiles.length} downloaded tracks?
                </p>
                <p className="text-[12px] text-zinc-600 dark:text-zinc-400">
                  This deletes cached offline audio, artwork, and offline lyrics for the current account.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearDownloads(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setConfirmClearDownloads(false);
                    await clearOfflineDownloads();
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500"
                >
                  Delete All
                </button>
              </div>
            </div>
          )}
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Downloaded tracks ({offlineFiles.length})</SettingsSectionTitle>
        <SettingsGroup>
          {offlineFiles.length === 0 ? (
            <SettingsRow
              title="No downloaded tracks"
              subtitle="Download licensed tracks from song, album, or playlist options for offline playback"
            />
          ) : (
            offlineFiles.map((item) => {
              const artSrc = item.artworkDataUrl || item.track.artwork;
              const qualityInfo = item.actualQualityLabel || item.actualCodec || '';
              return (
                <div key={item.id} className="px-4 py-3 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => playTrack(item.track)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    {artSrc ? (
                      <img
                        src={artSrc}
                        alt={item.track.title}
                        className="w-10 h-10 rounded-lg object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <Play className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">
                        {item.track.title}
                      </p>
                      <p className="text-[12px] text-zinc-600 dark:text-zinc-400 truncate">
                        {item.track.artist} · {formatBytes(item.sizeBytes)}
                        {qualityInfo ? ` · ${qualityInfo}` : ''}
                        {item.lyricsPayload ? ' · Lyrics saved' : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.track.title}`}
                    onClick={() => removeStoredAudio(item.id)}
                    className="p-2 rounded-lg text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* Download Quality Subpage */
export const DownloadQualitySubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences } = useWaveChord();
  const currentQuality = preferences.downloadQuality || 'lossless';

  const options: Array<{ id: 'lossless' | 'high' | 'standard'; title: string; subtitle: string }> = [
    {
      id: 'lossless',
      title: 'Lossless (when provided by source)',
      subtitle:
        'Downloads genuine FLAC/WAV where the music source provides lossless audio; uses the source’s highest 192–320 kbps stream when lossless is unavailable',
    },
    {
      id: 'high',
      title: 'High (192–320 kbps)',
      subtitle:
        'Selects 320 kbps AAC (JioSaavn), 320 kbps MP3 (Audius), or 192 kbps MP3 (Jamendo) · ~8 MB per track',
    },
    {
      id: 'standard',
      title: 'Standard (96–160 kbps)',
      subtitle:
        'Selects 160 kbps AAC (JioSaavn) or 96 kbps MP3 (Jamendo) to save device storage · ~4 MB per track',
    },
  ];

  return (
    <SettingsPageShell title="Download quality" onBack={onBack}>
      <SettingsGroup>
        {options.map((opt) => {
          const selected = currentQuality === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => updatePreferences({ downloadQuality: opt.id })}
              className="w-full flex items-center justify-between gap-4 px-4 py-4 text-left hover:bg-black/[0.035] dark:hover:bg-white/[0.035] transition-colors"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-white leading-snug">
                  {opt.title}
                </p>
                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  {opt.subtitle}
                </p>
              </div>
              {selected && <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" />}
            </button>
          );
        })}
      </SettingsGroup>
      <p className="px-4 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
        WaveChord never artificially upscales compressed streams or labels lossy audio as lossless.
        Each downloaded track records its genuine source codec and bitrate. Stream-only catalogs
        (such as YouTube Music and Spotify) do not permit offline file downloads.
      </p>
    </SettingsPageShell>
  );
};

/* 3. Playback, Bit-Perfect, Automix Performance, Equalizer & Presets */
export {
  AutomixPerformanceSubpage,
  BitPerfectOutputSubpage,
  PlaybackSubpage,
} from './PlaybackSettingsSubpage';
export {
  EqualizerPresetSubpage,
  EqualizerSubpage,
} from './EqualizerSettingsSubpage';

/* 4. Content Preferences */
const MUSIC_LANGUAGES = [
  'English',
  'Hindi',
  'Telugu',
  'Tamil',
  'Punjabi',
  'Korean',
  'Japanese',
  'Spanish',
  'Malayalam',
  'Kannada',
];

const REGIONS = ['Worldwide', 'India', 'United States', 'United Kingdom', 'Japan', 'South Korea'];

export const ContentPreferencesSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, refreshHomeFeed } = useWaveChord();
  const [regionOpen, setRegionOpen] = useState(false);

  const toggleLanguage = async (lang: string) => {
    const cur = preferences.preferredLanguages;
    const exists = cur.includes(lang);
    const next = exists ? cur.filter((l) => l !== lang) : [...cur, lang].slice(0, 12);
    if (next.length === 0) return;
    await updatePreferences({ preferredLanguages: next });
    refreshHomeFeed().catch(() => {});
  };

  return (
    <SettingsPageShell title="Content Preferences" onBack={onBack}>
      <div>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Video className="w-5 h-5" />}
            title="Prefer music-only version"
            subtitle="Music videos play as their audio version, and the next track in the queue is converted ahead of time so Automix and crossfade work"
            checked={preferences.preferMusicOnlyVersion !== false}
            onChange={(val) => updatePreferences({ preferMusicOnlyVersion: val })}
          />
          <SettingsToggleRow
            icon={<EyeOff className="w-5 h-5" />}
            title="Hide Recents"
            checked={Boolean(preferences.hideRecents)}
            onChange={(val) => updatePreferences({ hideRecents: val })}
          />
          <SettingsToggleRow
            icon={<EyeOff className="w-5 h-5" />}
            title="Hide videos from Home"
            subtitle="Shelves of only videos go too. Search, artists and playlists still show them"
            checked={Boolean(preferences.hideVideosFromHome)}
            onChange={(val) => updatePreferences({ hideVideosFromHome: val })}
          />
          <SettingsToggleRow
            icon={<Sparkles className="w-5 h-5" />}
            title="Hide Top Picks for You"
            checked={Boolean(preferences.hideTopPicksForYou)}
            onChange={(val) => updatePreferences({ hideTopPicksForYou: val })}
          />
          <SettingsToggleRow
            icon={<Star className="w-5 h-5" />}
            title="Hide Find Your Mood"
            checked={Boolean(preferences.hideFindYourMood)}
            onChange={(val) => updatePreferences({ hideFindYourMood: val })}
          />
          <SettingsToggleRow
            icon={<LayoutGrid className="w-5 h-5" />}
            title="Square video thumbnails"
            subtitle="Show music videos as squares everywhere, including the player"
            checked={Boolean(preferences.squareVideoThumbnails)}
            onChange={(val) => updatePreferences({ squareVideoThumbnails: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>YouTube Music integration display</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Clock className="w-5 h-5" />}
            title="Show YouTube Music history in Recent"
            subtitle="Include your remote YouTube Music watch history in Recent"
            checked={Boolean(preferences.showYtmHistoryInRecent)}
            onChange={(val) => {
              updatePreferences({ showYtmHistoryInRecent: val });
            }}
          />
          <SettingsToggleRow
            icon={<Heart className="w-5 h-5" />}
            title="Show my YouTube Music liked songs"
            subtitle="Include your remote YouTube Music liked songs in Likes"
            checked={Boolean(preferences.showYtmLikedSongs)}
            onChange={(val) => {
              updatePreferences({ showYtmLikedSongs: val });
            }}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Filtering & region</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<ShieldAlert className="w-5 h-5" />}
            title="Hide explicit content"
            subtitle="Exclude explicit tracks from discovery feeds"
            checked={preferences.explicitFilter}
            onChange={(val) => {
              updatePreferences({ explicitFilter: val });
              refreshHomeFeed().catch(() => {});
            }}
          />
          <SettingsRow
            icon={<Globe className="w-5 h-5" />}
            title="Content region"
            value={preferences.musicRegion || 'Worldwide'}
            onClick={() => setRegionOpen(true)}
            showChevron
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Preferred music languages</SettingsSectionTitle>
        <SettingsGroup>
          {MUSIC_LANGUAGES.map((lang) => {
            const active = preferences.preferredLanguages.includes(lang);
            return (
              <SettingsRow
                key={lang}
                title={lang}
                onClick={() => toggleLanguage(lang)}
                rightElement={
                  active ? <Check className="w-4 h-4 wc-accent-text" /> : undefined
                }
              />
            );
          })}
        </SettingsGroup>
      </div>

      <SettingsPickerSheet<string>
        open={regionOpen}
        title="Content region"
        selectedValue={preferences.musicRegion || 'Worldwide'}
        onSelect={(val) => updatePreferences({ musicRegion: val })}
        onClose={() => setRegionOpen(false)}
        options={REGIONS.map((r) => ({ value: r, label: r }))}
      />
    </SettingsPageShell>
  );
};

/* 5. Appearance */
export { AppearanceSubpage } from './AppearanceSubpage';

/* 6. Performance */
export const PerformanceSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, refreshExploreCategories } = useWaveChord();
  const effectiveGlassLevel = clampGlassLevel(
    preferences.glassIntensityLevel,
    getPresetDefaultLevel(preferences.glassIntensity)
  );
  const blurLightened = effectiveGlassLevel <= 30;

  return (
    <SettingsPageShell title="Performance" onBack={onBack}>
      <div>
        <SettingsSectionTitle>High performance mode</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Gauge className="w-5 h-5" />}
            title="High performance mode"
            subtitle="Uses full animations and blur, and requests a higher display refresh rate"
            checked={Boolean(preferences.highPerformanceMode)}
            onChange={(val) => updatePreferences({ highPerformanceMode: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Rendering & motion</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Gauge className="w-5 h-5" />}
            title="Reduce motion"
            subtitle="Minimize transitions, spring animations, and hover scaling"
            checked={preferences.reduceMotion}
            onChange={(val) => updatePreferences({ reduceMotion: val })}
          />
          <SettingsToggleRow
            title="Lighten blur effects"
            subtitle="Switch Liquid Glass to Soft intensity for lighter GPU load"
            checked={blurLightened}
            onChange={(val) =>
              updatePreferences(
                val
                  ? { glassIntensity: 'subtle', glassIntensityLevel: 20, blurIntensity: 8 }
                  : { glassIntensity: 'rich', glassIntensityLevel: 88, blurIntensity: 16 }
              )
            }
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Feed & artwork cache</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<RotateCcw className="w-5 h-5" />}
            title="Refresh explore categories"
            subtitle="Re-fetch discovery moods and genres cache"
            onClick={() => refreshExploreCategories(true)}
            showChevron
          />
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 7. Local Music */
export const LocalMusicSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { localFiles, importLocalAudioFiles, playTrack, removeStoredAudio } = useWaveChord();
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <SettingsPageShell title="Local music" onBack={onBack}>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.opus"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            importLocalAudioFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <SettingsGroup>
        <SettingsRow
          icon={<FolderPlus className="w-5 h-5" />}
          title="Import audio files"
          subtitle="Supports MP3, FLAC, WAV, OGG, M4A, AAC, and OPUS"
          onClick={() => fileInputRef.current?.click()}
          showChevron
        />
      </SettingsGroup>

      <div>
        <SettingsSectionTitle>Imported files ({localFiles.length})</SettingsSectionTitle>
        <SettingsGroup>
          {localFiles.length === 0 ? (
            <SettingsRow
              icon={<FileAudio className="w-5 h-5" />}
              title="No local audio files imported"
              subtitle="Imported files stay in private browser storage"
            />
          ) : (
            localFiles.map((file) => (
              <div key={file.id} className="px-4 py-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => playTrack(file.track)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className="w-10 h-10 rounded-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                    <FileAudio className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">{file.track.title}</p>
                    <p className="text-[12px] text-zinc-600 dark:text-zinc-400 truncate">
                      {file.track.artist} · {formatBytes(file.sizeBytes)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${file.track.title}`}
                  onClick={() => removeStoredAudio(file.id)}
                  className="p-2 rounded-lg text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.05]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 8. Storage */
export const StorageSubpage: React.FC<SubpageProps> = ({ onBack }) => (
  <StorageSettingsSubpage onBack={onBack} />
);

/* 9. Backup and Restore */
export const BackupRestoreSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const {
    playlists,
    likedTracks,
    savedAlbums,
    favoriteArtists,
    recentSearches,
    preferences,
    restoreBackupData,
    exportPlaylistsJson,
    importPlaylistsJson,
    legacyRecovery,
    recoverLegacyDeviceData,
    pushToast,
  } = useWaveChord();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const playlistFileInputRef = useRef<HTMLInputElement>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmLegacyImport, setConfirmLegacyImport] = useState(false);
  const [importingLegacy, setImportingLegacy] = useState(false);

  const handleLegacyImport = async () => {
    if (!confirmLegacyImport) {
      setConfirmLegacyImport(true);
      return;
    }
    setImportingLegacy(true);
    try {
      await recoverLegacyDeviceData();
      setConfirmLegacyImport(false);
    } finally {
      setImportingLegacy(false);
    }
  };

  const handleExport = () => {
    const payload = {
      app: 'WaveChord',
      version: 1,
      exportedAt: new Date().toISOString(),
      playlists,
      likedTracks,
      savedAlbums,
      favoriteArtists,
      recentSearches,
      preferences,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wavechord-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Library backup exported.', 'success');
  };

  const handlePlaylistFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    try {
      const count = await importPlaylistsJson(file);
      pushToast(`Imported ${count} playlist${count === 1 ? '' : 's'} from JSON.`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Unable to import playlists JSON.',
        'error'
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (Array.isArray(parsed)) {
        const count = await importPlaylistsJson(file);
        pushToast(`Imported ${count} playlist${count === 1 ? '' : 's'} from JSON.`, 'success');
        return;
      }
      if (!parsed || typeof parsed !== 'object' || parsed.app !== 'WaveChord') {
        throw new Error('Invalid WaveChord backup file.');
      }
      const res = await restoreBackupData({
        playlists: Array.isArray(parsed.playlists) ? (parsed.playlists as any) : undefined,
        likedTracks: Array.isArray(parsed.likedTracks) ? (parsed.likedTracks as any) : undefined,
        savedAlbums: Array.isArray(parsed.savedAlbums) ? (parsed.savedAlbums as any) : undefined,
        favoriteArtists: Array.isArray(parsed.favoriteArtists)
          ? (parsed.favoriteArtists as any)
          : undefined,
        recentSearches: Array.isArray(parsed.recentSearches)
          ? (parsed.recentSearches as any)
          : undefined,
        preferences:
          parsed.preferences && typeof parsed.preferences === 'object'
            ? (parsed.preferences as any)
            : undefined,
      });
      pushToast(`Restored ${res.restoredItems} items from backup.`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Unable to read backup file.',
        'error'
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <SettingsPageShell title="Backup and restore" onBack={onBack}>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={playlistFileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handlePlaylistFileChange}
      />

      <div>
        <SettingsSectionTitle>Playlists JSON Backup</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Download className="w-5 h-5" />}
            title="Export playlists (JSON)"
            subtitle="Download your on-device playlists as a JSON backup file"
            onClick={exportPlaylistsJson}
            showChevron
          />
          <SettingsRow
            icon={<Upload className="w-5 h-5" />}
            title={restoring ? 'Importing playlists...' : 'Import playlists (JSON)'}
            subtitle="Restore or merge playlists from a JSON backup file"
            onClick={() => playlistFileInputRef.current?.click()}
            showChevron
            disabled={restoring}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Full Library Actions</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Download className="w-5 h-5" />}
            title="Export full backup"
            subtitle="Save playlists, favorites, albums, artists, and settings as JSON"
            onClick={handleExport}
            showChevron
          />
          <SettingsRow
            icon={<Upload className="w-5 h-5" />}
            title={restoring ? 'Restoring backup...' : 'Restore from full backup'}
            subtitle="Merge playlists, favorites, and preferences from a backup file"
            onClick={() => fileInputRef.current?.click()}
            showChevron
            disabled={restoring}
          />
        </SettingsGroup>
      </div>

      {legacyRecovery?.hasLegacyData && (
        <div>
          <SettingsSectionTitle>Legacy Device Data</SettingsSectionTitle>
          <SettingsGroup>
            <SettingsRow
              icon={<Upload className="w-5 h-5" />}
              title={
                importingLegacy
                  ? 'Importing preserved device data...'
                  : confirmLegacyImport
                    ? 'Tap again to confirm import into this account'
                    : legacyRecovery.importedForCurrentAccount
                      ? 'Re-import preserved legacy device data'
                      : 'Import preserved legacy device data'
              }
              subtitle={`${legacyRecovery.counts.playlists} playlists, ${legacyRecovery.counts.likedTracks} likes, ${legacyRecovery.counts.history} history, ${legacyRecovery.counts.audioFiles} audio files preserved on this device`}
              onClick={handleLegacyImport}
              showChevron={!importingLegacy}
              disabled={importingLegacy}
            />
          </SettingsGroup>
        </div>
      )}

      <div>
        <SettingsSectionTitle>Included in export</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow title="Playlists" value={`${playlists.length}`} />
          <SettingsRow title="Liked tracks" value={`${likedTracks.length}`} />
          <SettingsRow title="Saved albums" value={`${savedAlbums.length}`} />
          <SettingsRow title="Favorite artists" value={`${favoriteArtists.length}`} />
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 10. Miscellaneous */
export const MiscSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, pushToast } = useWaveChord();
  const isNativeAndroid = isAndroidNativeAppIconSupported();

  const persistedIconId = readPersistedAppIconId();
  const resolvedSavedIconId =
    persistedIconId ||
    (isSelectableAppIconId(preferences.appIcon)
      ? preferences.appIcon
      : SELECTABLE_APP_ICONS[0].id);

  const [selectedIconId, setSelectedIconId] = useState<string>(resolvedSavedIconId);
  const [applyingIconId, setApplyingIconId] = useState<string | null>(null);

  useEffect(() => {
    return subscribeAppIconChange((nextId) => {
      if (nextId && isSelectableAppIconId(nextId)) {
        setSelectedIconId(nextId);
      }
    });
  }, []);

  useEffect(() => {
    if (!isNativeAndroid) return;
    let active = true;
    void getNativeAndroidAppIconStatus().then((status) => {
      if (!active || !status) return;
      if (!status.isDefault && isSelectableAppIconId(status.activeIconId)) {
        setSelectedIconId(status.activeIconId);
        writePersistedAppIconId(status.activeIconId);
      }
    });
    return () => {
      active = false;
    };
  }, [isNativeAndroid]);

  const handleSelectIcon = async (item: SelectableAppIcon) => {
    if (applyingIconId) return;
    const previousId = selectedIconId;
    setSelectedIconId(item.id);
    setApplyingIconId(item.id);
    try {
      const result = await applySelectableAppIcon(item.id);
      await updatePreferences({ appIcon: item.id });
      if (result.appliedNative) {
        pushToast(
          result.changed
            ? `App icon updated to ${item.label}. Your launcher may briefly refresh.`
            : `${item.label} is already your active Android launcher icon.`,
          'success'
        );
      } else {
        pushToast(
          `${item.label} applied. Android launcher icon switching applies in the installed Android app.`,
          'success'
        );
      }
    } catch (err) {
      setSelectedIconId(previousId);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Could not update the app icon on this device.';
      pushToast(message, 'error');
    } finally {
      setApplyingIconId(null);
    }
  };

  return (
    <SettingsPageShell title="Miscellaneous" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Playback & behavior</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<SkipForward className="w-5 h-5" />}
            title="Play next on swipe"
            subtitle="Swiping a song plays it next"
            checked={preferences.playNextOnSwipe !== false}
            onChange={(val) => updatePreferences({ playNextOnSwipe: val })}
          />
          <SettingsToggleRow
            icon={<Clock className="w-5 h-5" />}
            title="Don't repeat songs in current session"
            subtitle="AutoPlay won't suggest a song already played or suggested this session"
            checked={preferences.dontRepeatSessionSongs !== false}
            onChange={(val) => updatePreferences({ dontRepeatSessionSongs: val })}
          />
          <SettingsToggleRow
            icon={<RotateCcw className="w-5 h-5" />}
            title="Stop music on close from recents"
            subtitle="Stops playback when swiped away from recent apps"
            checked={Boolean(preferences.stopMusicOnCloseRecents)}
            onChange={(val) => updatePreferences({ stopMusicOnCloseRecents: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Player interface</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Volume2 className="w-5 h-5" />}
            title="Hide volume bar"
            subtitle="Removes the volume slider from the main player"
            checked={Boolean(preferences.hideVolumeBar)}
            onChange={(val) => updatePreferences({ hideVolumeBar: val })}
          />
          <SettingsToggleRow
            icon={<Users className="w-5 h-5" />}
            title="Show Listen Together button"
            subtitle="Off, the player shows only the audio output button between lyrics and the queue"
            checked={Boolean(preferences.showListenTogetherButton)}
            onChange={(val) => updatePreferences({ showListenTogetherButton: val })}
          />
          <SettingsToggleRow
            icon={<Sparkles className="w-5 h-5" />}
            title="Hide status bar in player"
            subtitle="Hides the clock, battery and notification icons while the main player is open"
            checked={preferences.hideStatusBarInPlayer !== false}
            onChange={(val) => updatePreferences({ hideStatusBarInPlayer: val })}
          />
          <SettingsToggleRow
            icon={<Clock className="w-5 h-5" />}
            title="Show queue history"
            subtitle="Show up to 25 previously played songs above Now playing in the queue"
            checked={preferences.showQueueHistory !== false}
            onChange={(val) => updatePreferences({ showQueueHistory: val })}
          />
          <SettingsToggleRow
            icon={<EyeOff className="w-5 h-5" />}
            title="Hide Song Status"
            subtitle='Hides the "Playing from" or "Played by" text in the main player'
            checked={Boolean(preferences.hideSongStatus)}
            onChange={(val) => updatePreferences({ hideSongStatus: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Advanced audio</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<SlidersHorizontal className="w-5 h-5" />}
            title="Smart audio alignment"
            subtitle="Analyze audio waveforms to match the exact corresponding playback moment"
            checked={preferences.smartAudioAlignment !== false}
            onChange={(val) => updatePreferences({ smartAudioAlignment: val })}
          />
          <SettingsToggleRow
            icon={<Star className="w-5 h-5" />}
            title="Best Part button"
            subtitle="A button on the artwork that skips to the part of the song people replay most"
            checked={preferences.bestPartButton !== false}
            onChange={(val) => updatePreferences({ bestPartButton: val })}
          />
          <SettingsToggleRow
            icon={<Gauge className="w-5 h-5" />}
            title="Show stats for nerds"
            subtitle="Codec, bitrate and sample rate on the player"
            checked={preferences.showStatsForNerds !== false}
            onChange={(val) => updatePreferences({ showStatsForNerds: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>App Icon</SettingsSectionTitle>
        <div className="px-4 py-3">
          <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-2 px-2 snap-x">
            {SELECTABLE_APP_ICONS.map((item) => {
              const selected = selectedIconId === item.id;
              const isApplying = applyingIconId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(applyingIconId)}
                  aria-pressed={selected}
                  onClick={() => handleSelectIcon(item)}
                  className="group flex flex-col items-center shrink-0 snap-start text-center focus-visible:outline-none disabled:opacity-70"
                >
                  <div
                    className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-[22px] overflow-hidden bg-black/40 flex items-center justify-center shadow-md transition-all ${
                      selected ? 'ring-2 ring-emerald-500 dark:ring-[#1ed760] scale-105' : 'hover:scale-102 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={item.img}
                      alt={item.label}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    {selected && (
                      <div className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-emerald-500 dark:bg-[#1ed760] text-zinc-950 flex items-center justify-center shadow">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    )}
                    {isApplying && (
                      <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                        <Loader2 className="w-5 h-5 text-white animate-spin" />
                      </div>
                    )}
                  </div>
                  <span className={`mt-2 text-[13px] font-medium transition-colors ${selected ? 'text-emerald-600 dark:text-[#1ed760]' : 'text-zinc-700 dark:text-zinc-300'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            {isNativeAndroid
              ? 'Updates the WaveChord Android launcher icon. Some launchers may take a few seconds or briefly refresh after switching.'
              : 'Your choice is saved locally. Changing the device home-screen icon applies in the installed Android app.'}
          </p>
        </div>
      </div>
    </SettingsPageShell>
  );
};

/* 11. Language */
const INTERFACE_LANGUAGES = [
  'English',
  'Hindi',
  'Telugu',
  'Tamil',
  'Spanish',
  'Japanese',
  'Korean',
];

export const LanguageSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, pushToast } = useWaveChord();
  const [selectedLang, setSelectedLang] = useState(
    preferences.preferredLanguages[0] || 'English'
  );

  const handleSelectPrimaryLanguage = async (lang: string) => {
    setSelectedLang(lang);
    const others = preferences.preferredLanguages.filter((l) => l !== lang);
    await updatePreferences({ preferredLanguages: [lang, ...others].slice(0, 12) });
    pushToast(`Primary catalog language set to ${lang}.`, 'success');
  };

  return (
    <SettingsPageShell title="Language" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Lyrics & formatting</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            icon={<Languages className="w-5 h-5" />}
            title="Romanize lyrics"
            subtitle="Show transliterated Latin script when available"
            checked={Boolean(preferences.romanizedLyrics)}
            onChange={(val) => updatePreferences({ romanizedLyrics: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Primary catalog language</SettingsSectionTitle>
        <SettingsGroup>
          {INTERFACE_LANGUAGES.map((lang) => (
            <SettingsRow
              key={lang}
              title={lang}
              onClick={() => handleSelectPrimaryLanguage(lang)}
              rightElement={
                selectedLang === lang ? <Check className="w-4 h-4 wc-accent-text" /> : undefined
              }
            />
          ))}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 12. Wi-Fi Audio Quality */
const STREAM_QUALITY_OPTIONS: Array<{
  value: 'Lossless' | 'High' | 'Standard';
  title: string;
  subtitle: string;
}> = [
  { value: 'Lossless', title: 'Lossless', subtitle: 'Highest fidelity available up to FLAC / ALAC' },
  { value: 'High', title: 'High', subtitle: '256–320 kbps high quality streaming' },
  { value: 'Standard', title: 'Standard', subtitle: 'Balanced quality with lower bandwidth usage' },
];

export const WifiQualitySubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences } = useWaveChord();
  const current = preferences.wifiAudioQuality || 'Lossless';

  return (
    <SettingsPageShell title="On Wi-Fi" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Wi-Fi streaming quality</SettingsSectionTitle>
        <SettingsGroup>
          {STREAM_QUALITY_OPTIONS.map((opt) => (
            <SettingsRow
              key={opt.value}
              icon={<Wifi className="w-5 h-5" />}
              title={opt.title}
              subtitle={opt.subtitle}
              onClick={() => updatePreferences({ wifiAudioQuality: opt.value })}
              rightElement={
                current === opt.value ? (
                  <Check className="w-4 h-4 wc-accent-text" />
                ) : undefined
              }
            />
          ))}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 13. Mobile Data Audio Quality */
export const MobileQualitySubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences } = useWaveChord();
  const current = preferences.mobileAudioQuality || 'High';

  return (
    <SettingsPageShell title="On mobile data" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Cellular streaming quality</SettingsSectionTitle>
        <SettingsGroup>
          {STREAM_QUALITY_OPTIONS.map((opt) => (
            <SettingsRow
              key={opt.value}
              icon={<Gauge className="w-5 h-5" />}
              title={opt.title}
              subtitle={opt.subtitle}
              onClick={() => updatePreferences({ mobileAudioQuality: opt.value })}
              rightElement={
                current === opt.value ? (
                  <Check className="w-4 h-4 wc-accent-text" />
                ) : undefined
              }
            />
          ))}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 14. WaveChord for Wear OS */
export const WearOsSubpage: React.FC<SubpageProps> = ({ onBack }) => (
  <SettingsPageShell title="WaveChord for Wear OS" onBack={onBack}>
    <div>
      <SettingsSectionTitle>Companion status</SettingsSectionTitle>
      <SettingsGroup>
        <SettingsRow
          icon={<Watch className="w-5 h-5" />}
          title="Wear OS companion"
          subtitle="Smartwatch companion pairing is not supported in a web browser."
          value="Not supported on web"
        />
      </SettingsGroup>
    </div>
  </SettingsPageShell>
);
