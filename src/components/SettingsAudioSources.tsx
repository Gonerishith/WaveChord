import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  Disc3,
  Download,
  Globe,
  GripVertical,
  HardDrive,
  Loader2,
  Music,
  Network,
  PlayCircle,
  Plus,
  Puzzle,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  Settings2,
  ShieldCheck,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { detectBrowserAudioSupport } from '../lib/audioSources';
import { AddAddonModal } from './AddAddonModal';
import type {
  AudioSourceDescriptor,
  SourceHealthState,
  WebDavSourceConfig,
} from '../types/music';

interface SettingsAudioSourcesProps {
  onBack: () => void;
}

const HEALTH_META: Record<
  SourceHealthState,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: {
    label: 'Connected',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-500 dark:text-emerald-400',
  },
  checking: {
    label: 'Checking availability',
    dotClass: 'bg-amber-400 animate-pulse',
    textClass: 'text-amber-500 dark:text-amber-400',
  },
  no_matching_track: {
    label: 'No matching track',
    dotClass: 'bg-zinc-400',
    textClass: 'text-zinc-400',
  },
  unavailable: {
    label: 'Service unavailable',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-500 dark:text-rose-400',
  },
  invalid_manifest: {
    label: 'Invalid manifest',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-500 dark:text-rose-400',
  },
  auth_required: {
    label: 'Authentication required',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-500 dark:text-amber-400',
  },
  unsupported_format: {
    label: 'Unsupported format',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-500 dark:text-rose-400',
  },
};

function renderSourceIcon(
  iconKey: string,
  sourceId?: string,
  iconUrl?: string,
  iconFailed?: boolean,
  onIconError?: () => void
) {
  if (iconUrl && !iconFailed) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        onError={onIconError}
        className="w-7 h-7 rounded-lg object-cover"
      />
    );
  }
  if (sourceId === 'spotify' || iconKey === 'spotify') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#1DB954]" fill="currentColor" aria-hidden="true">
        <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12S6.2 22.5 12 22.5 22.5 17.8 22.5 12 17.8 1.5 12 1.5zm4.82 15.16a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.15a.75.75 0 1 1-.33-1.46c4.57-1.04 8.5-.6 11.66 1.33.36.22.47.69.25 1.03zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.99-8.15-2.56-11.97-1.4a.94.94 0 1 1-.55-1.8c4.36-1.32 9.79-.68 13.5 1.6.44.27.58.85.31 1.29zm.13-3.41c-3.87-2.3-10.26-2.51-13.96-1.39a1.12 1.12 0 1 1-.65-2.15c4.24-1.29 11.29-1.04 15.75 1.61a1.12 1.12 0 0 1-1.14 1.93z" />
      </svg>
    );
  }
  if (sourceId === 'youtube_music' || iconKey === 'play-circle') {
    return <PlayCircle className="w-5 h-5 text-red-500" />;
  }
  if (sourceId === 'saavn' || iconKey === 'waveform' || iconKey === 'radio') {
    return <AudioLines className="w-5 h-5 text-emerald-400" />;
  }
  if (sourceId === 'audius' || iconKey === 'waves') {
    return <Waves className="w-5 h-5 text-purple-400" />;
  }
  if (sourceId === 'jamendo' || iconKey === 'disc') {
    return <Disc3 className="w-5 h-5 text-pink-400" />;
  }
  if (sourceId === 'local' || iconKey === 'hard-drive') {
    return <HardDrive className="w-5 h-5 text-blue-400" />;
  }
  if (iconKey === 'server') {
    return <Server className="w-5 h-5 text-cyan-400" />;
  }
  if (iconKey === 'puzzle') {
    return <Puzzle className="w-5 h-5 text-amber-400" />;
  }
  return <Music className="w-5 h-5 text-zinc-300" />;
}

export const SettingsAudioSources: React.FC<SettingsAudioSourcesProps> = ({ onBack }) => {
  const {
    preferences,
    updatePreferences,
    audioSources,
    audioSourcesLoading,
    refreshAudioSources,
    addCustomAddon,
    removeCustomAddon,
    addWebDavSource,
    removeWebDavSource,
    restoreDefaultAudioSourceOrder,
    spotifyStatus,
    spotifyConnecting,
    connectSpotify,
    disconnectSpotify,
    pushToast,
  } = useWaveChord();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});

  // Addon Modal state
  const [addonModalOpen, setAddonModalOpen] = useState(false);

  // WebDAV Modal state
  const [webdavModalOpen, setWebdavModalOpen] = useState(false);
  const [wdName, setWdName] = useState('');
  const [wdBaseUrl, setWdBaseUrl] = useState('');
  const [wdMusicPath, setWdMusicPath] = useState('');
  const [wdUsername, setWdUsername] = useState('');
  const [wdPassword, setWdPassword] = useState('');
  const [wdChecking, setWdChecking] = useState(false);
  const [wdError, setWdError] = useState<string | null>(null);
  const [wdVerifiedMsg, setWdVerifiedMsg] = useState<string | null>(null);

  // Per-source configuration drawer
  const [configuringSource, setConfiguringSource] = useState<AudioSourceDescriptor | null>(null);

  const browserSupport = useMemo(() => detectBrowserAudioSupport(), []);
  const disabledSet = new Set(preferences.disabledAudioSources || []);

  const reorderSources = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= audioSources.length) return;
    const ids = audioSources.map((s) => s.id);
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    await updatePreferences({ audioSourceOrder: ids });
  };

  const toggleSourceEnabled = async (source: AudioSourceDescriptor) => {
    if (source.id === 'youtube_music') {
      pushToast('YouTube Music serves as the global catalog baseline and stays enabled.', 'info');
      return;
    }
    if (source.id === 'spotify' && !spotifyStatus?.connected) {
      await connectSpotify();
      return;
    }
    const nextDisabled = disabledSet.has(source.id)
      ? Array.from(disabledSet).filter((id) => id !== source.id)
      : [...Array.from(disabledSet), source.id];
    await updatePreferences({ disabledAudioSources: nextDisabled });
  };

  const handleTestWebDav = async () => {
    setWdError(null);
    setWdVerifiedMsg(null);
    if (!wdBaseUrl.trim()) {
      setWdError('Enter a WebDAV server URL (https://...).');
      return;
    }
    setWdChecking(true);
    try {
      const res = await fetch('/api/sources/webdav/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: wdName.trim() || 'WebDAV Music',
          baseUrl: wdBaseUrl.trim(),
          musicPath: wdMusicPath.trim(),
          username: wdUsername.trim() || undefined,
          password: wdPassword || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setWdError(json.message || 'WebDAV connection test failed.');
        return;
      }
      setWdVerifiedMsg(json.message || 'WebDAV connection verified.');
    } catch {
      setWdError('Unable to test WebDAV connection right now.');
    } finally {
      setWdChecking(false);
    }
  };

  const handleSaveWebDav = async () => {
    if (!wdBaseUrl.trim()) {
      setWdError('Enter a WebDAV server URL.');
      return;
    }
    const id = `webdav_${Date.now().toString(36)}`;
    const config: WebDavSourceConfig = {
      id,
      name: wdName.trim() || 'Personal WebDAV',
      baseUrl: wdBaseUrl.trim().replace(/\/+$/, ''),
      musicPath: wdMusicPath.trim(),
      username: wdUsername.trim() || undefined,
      password: wdPassword || undefined,
      allowDownloads: true,
      addedAt: Date.now(),
    };
    await addWebDavSource(config);
    setWebdavModalOpen(false);
    setWdName('');
    setWdBaseUrl('');
    setWdMusicPath('');
    setWdUsername('');
    setWdPassword('');
    setWdError(null);
    setWdVerifiedMsg(null);
    pushToast('WebDAV source connected successfully', 'success');
  };

  const updateSourceConfigValue = async (sourceId: string, key: string, value: string | boolean) => {
    const current = preferences.sourceConfigs || {};
    await updatePreferences({
      sourceConfigs: {
        ...current,
        [sourceId]: {
          ...(current[sourceId] || {}),
          [key]: value,
        },
      },
    });
  };

  return (
    <div className="space-y-6 pb-24 max-w-4xl mx-auto">
      {/* Floating Back Button & Header (BitChord Style) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full bg-zinc-900/80 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-white active:scale-95 transition-all shadow-md shrink-0"
            aria-label="Back to Settings"
          >
            <ArrowLeft className="w-5 h-5 -ml-0.5" />
          </button>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Audio Sources
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Configure priority order, fallback behavior, and personal music addons
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => refreshAudioSources(true)}
            disabled={audioSourcesLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900/60 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${audioSourcesLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={restoreDefaultAudioSourceOrder}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900/60 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore default priority
          </button>
        </div>
      </div>

      {/* Top Banner & Quick Action Buttons */}
      <section className="rounded-2xl bg-zinc-900/80 border border-white/[0.08] p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-white">
              Priority Order &amp; Automatic Fallback
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed max-w-xl">
              When playing a track, WaveChord checks enabled audio sources in numbered priority order. If an authorized recording is unavailable on the top source, it falls back seamlessly to the next configured provider.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAddonModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold px-4 py-2 text-xs shadow-md transition-all active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              Add an addon
            </button>
            <button
              type="button"
              onClick={() => {
                setWdError(null);
                setWdVerifiedMsg(null);
                setWebdavModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-zinc-800/80 hover:bg-zinc-700/80 text-white font-medium px-3.5 py-2 text-xs transition-colors"
            >
              <Server className="w-3.5 h-3.5 text-cyan-400" />
              Connect WebDAV
            </button>
          </div>
        </div>

        {/* Browser Decoder Strip */}
        <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            Browser audio decoder support:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['FLAC', browserSupport.flac],
                ['ALAC', browserSupport.alac],
                ['WAV', browserSupport.wav],
                ['AAC', browserSupport.aac],
                ['OPUS', browserSupport.opus],
                ['MP3', browserSupport.mp3],
              ] as [string, boolean][]
            ).map(([codec, supported]) => (
              <span
                key={codec}
                className={`px-2 py-0.5 rounded-md ${
                  supported
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20'
                    : 'bg-white/[0.04] text-zinc-500 line-through'
                }`}
              >
                {codec}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* BitChord-Style Numbered Audio Sources List */}
      <section className="rounded-2xl bg-zinc-900/90 border border-white/[0.08] overflow-hidden divide-y divide-white/[0.07] shadow-lg">
        {audioSources.length === 0 && audioSourcesLoading ? (
          <div className="p-8 flex items-center justify-center gap-2.5 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            Loading audio sources...
          </div>
        ) : (
          audioSources.map((source, idx) => {
            const healthInfo = HEALTH_META[source.health] || HEALTH_META.unavailable;
            const isDragging = dragIndex === idx;
            const isDragOver = dragOverIndex === idx && dragIndex !== idx;

            return (
              <div
                key={source.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDragLeave={() => setDragOverIndex(null)}
                onDrop={async (e) => {
                  e.preventDefault();
                  if (dragIndex !== null && dragIndex !== idx) {
                    await reorderSources(dragIndex, idx);
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                className={`p-4 sm:p-5 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isDragging ? 'opacity-40 scale-[0.99]' : ''
                } ${isDragOver ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500/40' : ''}`}
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  {/* Priority Number + Reorder Controls */}
                  <div className="flex items-center gap-1.5 pt-0.5 shrink-0">
                    <span
                      title="Drag to reorder priority"
                      className="cursor-grab active:cursor-grabbing text-zinc-500 hover:text-zinc-200 p-1"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => reorderSources(idx, idx - 1)}
                        aria-label={`Move ${source.name} higher`}
                        className="p-0.5 text-zinc-500 hover:text-white disabled:opacity-20"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === audioSources.length - 1}
                        onClick={() => reorderSources(idx, idx + 1)}
                        aria-label={`Move ${source.name} lower`}
                        className="p-0.5 text-zinc-500 hover:text-white disabled:opacity-20"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Circular Priority Number Badge */}
                    <span className="w-7 h-7 rounded-full bg-zinc-800 border border-white/10 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 shadow-inner">
                      {idx + 1}
                    </span>
                  </div>

                  {/* Provider Icon */}
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border transition-colors overflow-hidden ${
                      source.enabled
                        ? 'bg-zinc-800/90 border-white/12 shadow-sm'
                        : 'bg-zinc-900/40 border-white/5 opacity-50'
                    }`}
                  >
                    {renderSourceIcon(
                      source.iconKey,
                      source.id,
                      source.iconUrl,
                      Boolean(failedIcons[source.id]),
                      () => setFailedIcons((prev) => ({ ...prev, [source.id]: true }))
                    )}
                  </div>

                  {/* Title, Description & Status Badges */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={`text-[15px] font-semibold leading-tight ${
                          source.enabled ? 'text-white' : 'text-zinc-500'
                        }`}
                      >
                        {source.name}
                      </p>
                      {source.id === 'spotify' && spotifyStatus?.connected && (
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            spotifyStatus.isPremium
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                          }`}
                        >
                          {spotifyStatus.isPremium ? 'Premium' : 'Free · Catalog Only'}
                        </span>
                      )}
                      {source.version && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-zinc-300">
                          v{source.version}
                        </span>
                      )}
                      {source.capabilities.supportsLossless && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                          Lossless
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          source.capabilities.supportsDownloads
                            ? 'bg-emerald-500/12 text-emerald-400'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {source.capabilities.supportsDownloads ? (
                          <>
                            <Download className="w-2.5 h-2.5" />
                            Downloads
                          </>
                        ) : (
                          'Stream'
                        )}
                      </span>
                    </div>

                    <p className="text-xs text-zinc-400 leading-snug">
                      {source.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${healthInfo.textClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${healthInfo.dotClass}`} />
                        {healthInfo.label}
                      </span>
                      {source.healthMessage && (
                        <span className="text-zinc-500">{source.healthMessage}</span>
                      )}
                      <span className="font-mono text-zinc-400">
                        {source.capabilities.maxQualityLabel}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Controls: Spotify OAuth, Configure, Remove, Premium Green Switch */}
                <div className="flex items-center justify-end gap-2.5 shrink-0 pl-11 sm:pl-0">
                  {source.id === 'spotify' && (
                    spotifyStatus?.connected ? (
                      <button
                        type="button"
                        onClick={disconnectSpotify}
                        className="rounded-xl border border-white/15 bg-zinc-800/80 hover:bg-zinc-700/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={connectSpotify}
                        disabled={spotifyConnecting}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] text-zinc-950 font-semibold px-3 py-1.5 text-xs transition-colors disabled:opacity-50"
                      >
                        {spotifyConnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Connect Spotify
                      </button>
                    )
                  )}
                  {source.configurable && (
                    <button
                      type="button"
                      onClick={() => setConfiguringSource(source)}
                      aria-label={`Configure ${source.name}`}
                      className="p-2 rounded-xl border border-white/10 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                    >
                      <Settings2 className="w-4 h-4" />
                    </button>
                  )}
                  {source.removable && (
                    <button
                      type="button"
                      onClick={() =>
                        source.type === 'webdav'
                          ? removeWebDavSource(source.id)
                          : removeCustomAddon(source.id)
                      }
                      aria-label={`Remove ${source.name}`}
                      className="p-2 rounded-xl border border-rose-500/20 text-rose-400 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  {/* BitChord Premium Green Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={source.enabled}
                    aria-label={`Enable ${source.name}`}
                    onClick={() => toggleSourceEnabled(source)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      source.enabled ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        source.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Reusable Add Addon Configuration Modal */}
      <AddAddonModal
        isOpen={addonModalOpen}
        onClose={() => setAddonModalOpen(false)}
      />

      {/* Connect Personal WebDAV Modal */}
      {webdavModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-zinc-900 border border-white/15 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                  <Server className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-white">Connect WebDAV</h3>
                  <p className="text-xs text-zinc-400">Link your personal NAS or Nextcloud audio collection</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWebdavModalOpen(false)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-zinc-300 leading-relaxed">
              Stream FLAC, ALAC, WAV, AAC, and MP3 tracks directly from your WebDAV collection. Connection settings are stored securely in your browser.
            </p>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-300">Collection Name</label>
                <input
                  type="text"
                  value={wdName}
                  onChange={(e) => setWdName(e.target.value)}
                  placeholder="My Lossless Music"
                  className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400 transition-colors"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-300">WebDAV Base URL</label>
                <input
                  type="url"
                  value={wdBaseUrl}
                  onChange={(e) => setWdBaseUrl(e.target.value)}
                  placeholder="https://cloud.example.com/remote.php/dav/files/user"
                  className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400 transition-colors"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-300">Music Subfolder Path (optional)</label>
                <input
                  type="text"
                  value={wdMusicPath}
                  onChange={(e) => setWdMusicPath(e.target.value)}
                  placeholder="Music/FLAC"
                  className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-cyan-400 transition-colors"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-300">Username (optional)</label>
                  <input
                    type="text"
                    value={wdUsername}
                    onChange={(e) => setWdUsername(e.target.value)}
                    className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-cyan-400 transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-zinc-300">Password / Token (optional)</label>
                  <input
                    type="password"
                    value={wdPassword}
                    onChange={(e) => setWdPassword(e.target.value)}
                    className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-cyan-400 transition-colors"
                  />
                </div>
              </div>
            </div>

            {wdError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 p-3 flex items-start gap-2.5 text-xs text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{wdError}</span>
              </div>
            )}

            {wdVerifiedMsg && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 flex items-center gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{wdVerifiedMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setWebdavModalOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTestWebDav}
                disabled={wdChecking}
                className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50 transition-colors"
              >
                {wdChecking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Test Connection
              </button>
              <button
                type="button"
                onClick={handleSaveWebDav}
                disabled={!wdVerifiedMsg}
                className="rounded-xl bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-bold px-4 py-2 text-xs disabled:opacity-40 transition-all shadow-md"
              >
                Connect WebDAV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Source Configuration Drawer */}
      {configuringSource && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-white/15 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">
                Configure {configuringSource.name}
              </h3>
              <button
                type="button"
                onClick={() => setConfiguringSource(null)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {configuringSource.baseUrl && (
              <div className="text-xs font-mono text-zinc-400 break-all bg-zinc-800 rounded-xl p-3 border border-white/5">
                Endpoint: {configuringSource.baseUrl}
              </div>
            )}

            {configuringSource.settingsSchema && configuringSource.settingsSchema.length > 0 ? (
              <div className="space-y-3">
                {configuringSource.settingsSchema.map((setting) => {
                  const currentVal =
                    preferences.sourceConfigs?.[configuringSource.id]?.[setting.key] ??
                    setting.defaultValue ??
                    '';
                  return (
                    <div key={setting.key} className="space-y-1.5">
                      <label className="text-xs font-medium text-zinc-300 block">{setting.label}</label>
                      {setting.type === 'select' && setting.options ? (
                        <select
                          value={String(currentVal)}
                          onChange={(e) =>
                            updateSourceConfigValue(configuringSource.id, setting.key, e.target.value)
                          }
                          className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                        >
                          {setting.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : setting.type === 'boolean' ? (
                        <button
                          type="button"
                          onClick={() =>
                            updateSourceConfigValue(configuringSource.id, setting.key, !currentVal)
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                            currentVal ? 'bg-emerald-500 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {currentVal ? 'Enabled' : 'Disabled'}
                        </button>
                      ) : (
                        <input
                          type="text"
                          value={String(currentVal)}
                          onChange={(e) =>
                            updateSourceConfigValue(configuringSource.id, setting.key, e.target.value)
                          }
                          className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                        />
                      )}
                      {setting.description && (
                        <p className="text-[11px] text-zinc-500">{setting.description}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-zinc-400">
                This source uses automatic manifest settings. You can reorder its priority or toggle it on the Audio Sources screen.
              </p>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setConfiguringSource(null)}
                className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold px-4 py-2 text-xs transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
