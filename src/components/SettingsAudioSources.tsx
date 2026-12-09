import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  HardDrive,
  Music2,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Trash2,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import type { AudioSourceDescriptor } from '../types/music';
import { AddAddonModal } from './AddAddonModal';
import { SpotifyBrandIcon, YouTubeMusicBrandIcon } from './BrandIcons';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsRow,
  SettingsSectionTitle,
  SettingsSwitch,
} from './settings/SettingsPrimitives';

interface SettingsAudioSourcesProps {
  onBack: () => void;
}

const getSourceMonochromeIcon = (source: AudioSourceDescriptor) => {
  if (source.id === 'spotify') return <SpotifyBrandIcon className="w-5 h-5" />;
  if (source.id === 'youtube_music') return <YouTubeMusicBrandIcon className="w-5 h-5" />;
  if (source.type === 'local' || source.id === 'local') return <HardDrive className="w-5 h-5" />;
  if (source.type === 'webdav') return <FolderOpen className="w-5 h-5" />;
  if (source.type === 'addon') return <Server className="w-5 h-5" />;
  if (source.id === 'saavn') return <Globe className="w-5 h-5" />;
  return <Music2 className="w-5 h-5" />;
};

export const SettingsAudioSources: React.FC<SettingsAudioSourcesProps> = ({ onBack }) => {
  const {
    audioSources,
    audioSourcesLoading,
    refreshAudioSources,
    preferences,
    updatePreferences,
    removeCustomAddon,
    removeWebDavSource,
    restoreDefaultAudioSourceOrder,
    setActiveSection,
    setSettingsSubView,
    spotifyStatus,
    ytMusicStatus,
    pushToast,
  } = useWaveChord();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const disabledSet = useMemo(
    () => new Set(preferences.disabledAudioSources || []),
    [preferences.disabledAudioSources]
  );

  const orderedIds = useMemo(
    () => audioSources.map((s) => s.id),
    [audioSources]
  );

  const moveSource = async (id: string, direction: -1 | 1) => {
    const idx = orderedIds.indexOf(id);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= orderedIds.length) return;
    const nextOrder = [...orderedIds];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved);
    await updatePreferences({ audioSourceOrder: nextOrder });
  };

  const toggleSourceEnabled = async (source: AudioSourceDescriptor) => {
    const current = new Set(preferences.disabledAudioSources || []);
    if (current.has(source.id)) {
      current.delete(source.id);
    } else {
      current.add(source.id);
    }
    await updatePreferences({ disabledAudioSources: Array.from(current) });
  };

  const updateSourceConfigField = async (sourceId: string, key: string, value: string | boolean) => {
    const existing = preferences.sourceConfigs || {};
    const prevObj = existing[sourceId] || {};
    await updatePreferences({
      sourceConfigs: {
        ...existing,
        [sourceId]: {
          ...prevObj,
          [key]: value,
        },
      },
    });
  };

  const handleDeleteSource = async (source: AudioSourceDescriptor) => {
    if (source.type === 'webdav') {
      await removeWebDavSource(source.id);
    } else if (source.type === 'addon') {
      await removeCustomAddon(source.id);
    }
    setExpandedId(null);
  };

  const getCompactSubtitle = (source: AudioSourceDescriptor, isDisabled: boolean): string => {
    if (isDisabled) return 'Disabled';
    if (source.id === 'spotify') {
      if (spotifyStatus?.connected) {
        return spotifyStatus.isPremium ? 'Connected · Premium audio' : 'Connected · Free metadata';
      }
      return spotifyStatus?.configured === false ? 'OAuth not configured' : 'Not connected';
    }
    if (source.id === 'youtube_music') {
      return ytMusicStatus?.connected
        ? `Connected · ${ytMusicStatus.activeProfile?.name || 'Personal'}`
        : 'Public catalog · Sign in in Accounts for library';
    }
    if (source.health === 'connected') {
      return source.capabilities?.maxQualityLabel
        ? `Active · ${source.capabilities.maxQualityLabel}`
        : 'Active';
    }
    if (source.health === 'auth_required') return 'Sign-in required';
    return source.healthMessage || 'Unavailable';
  };

  return (
    <SettingsPageShell
      title="Audio sources"
      subtitle="Playback resolves top to bottom across enabled sources."
      onBack={onBack}
      rightSlot={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refreshAudioSources(true)}
            disabled={audioSourcesLoading}
            aria-label="Refresh sources"
            className="w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white"
          >
            <RefreshCw className={`w-4 h-4 ${audioSourcesLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            aria-label="Add audio source"
            className="h-11 px-4 rounded-full wc-floating-glass-btn flex items-center gap-1.5 text-[13px] font-semibold text-zinc-900 dark:text-white"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </div>
      }
    >
      <div>
        <SettingsSectionTitle>Priority order</SettingsSectionTitle>
        <SettingsGroup>
          {audioSources.map((source, idx) => {
            const isDisabled = disabledSet.has(source.id) || !source.enabled;
            const isExpanded = expandedId === source.id;
            const srcCfg = (preferences.sourceConfigs || {})[source.id] || {};
            const dotColor = isDisabled
              ? 'bg-zinc-400 dark:bg-zinc-600'
              : source.health === 'connected'
              ? 'bg-[#1ed760]'
              : source.health === 'auth_required' || source.health === 'checking'
              ? 'bg-zinc-400'
              : 'bg-rose-400';

            return (
              <div key={source.id}>
                <div className="px-4 py-3.5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : source.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <span className="w-5 h-5 flex items-center justify-center text-zinc-600 dark:text-zinc-300 shrink-0">
                      {getSourceMonochromeIcon(source)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                        <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100 truncate">
                          {source.name}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 truncate">
                        {getCompactSubtitle(source, isDisabled)}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSource(source.id, -1)}
                      aria-label={`Move ${source.name} up`}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.06] disabled:opacity-25 transition-colors"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === audioSources.length - 1}
                      onClick={() => moveSource(source.id, 1)}
                      aria-label={`Move ${source.name} down`}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.06] disabled:opacity-25 transition-colors"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>

                  <SettingsSwitch
                    checked={!isDisabled}
                    onChange={() => toggleSourceEnabled(source)}
                    label={`Enable ${source.name}`}
                  />
                </div>

                {isExpanded && (
                  <div className="px-4 py-3.5 bg-black/[0.03] dark:bg-black/30 border-t border-black/[0.06] dark:border-white/[0.06] space-y-3">
                    {source.id === 'local' && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[12.5px] text-zinc-600 dark:text-zinc-400">
                          Manage local audio files in device storage
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveSection('local')}
                          className="px-3 py-1.5 rounded-lg bg-black/[0.06] text-[12px] font-medium text-zinc-900 hover:bg-black/[0.1] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14]"
                        >
                          Open local files
                        </button>
                      </div>
                    )}

                    {(source.id === 'spotify' || source.id === 'youtube_music') && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[12.5px] text-zinc-600 dark:text-zinc-400">
                          Account authentication is managed in Account & integrations
                        </span>
                        <button
                          type="button"
                          onClick={() => setSettingsSubView('accountIntegrations')}
                          className="px-3 py-1.5 rounded-lg bg-black/[0.06] text-[12px] font-medium text-zinc-900 hover:bg-black/[0.1] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14]"
                        >
                          Manage account
                        </button>
                      </div>
                    )}

                    {(source.id === 'audius' || source.id === 'jamendo' || source.id === 'saavn') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="block">
                          <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                            Quality preference
                          </span>
                          <select
                            value={String(srcCfg.preferredBitrate || 'best')}
                            onChange={(e) =>
                              updateSourceConfigField(source.id, 'preferredBitrate', e.target.value)
                            }
                            className="mt-1 w-full rounded-xl bg-white dark:bg-black/60 border border-black/[0.1] dark:border-white/[0.08] px-3 py-2 text-[13px] text-zinc-950 dark:text-white focus:outline-none"
                          >
                            <option value="best">Highest available</option>
                            <option value="320">320 kbps</option>
                            <option value="160">160 kbps</option>
                          </select>
                        </label>
                      </div>
                    )}

                    {(source.type === 'addon' || source.type === 'webdav') && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[12.5px] text-zinc-600 dark:text-zinc-400 truncate">
                          {source.baseUrl || source.description}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSource(source)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[12px] font-medium hover:bg-rose-500/25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </SettingsGroup>
      </div>

      <SettingsGroup>
        <SettingsRow
          icon={<RotateCcw className="w-4 h-4" />}
          title="Reset default priority"
          subtitle="Restore built-in source order and enable all sources"
          onClick={async () => {
            await restoreDefaultAudioSourceOrder();
            pushToast('Default source order restored.', 'success');
          }}
        />
      </SettingsGroup>

      <AddAddonModal isOpen={addModalOpen} onClose={() => setAddModalOpen(false)} />
    </SettingsPageShell>
  );
};
