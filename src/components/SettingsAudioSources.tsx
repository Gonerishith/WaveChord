import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ChevronRight,
  Cloud,
  CloudOff,
  Disc3,
  HardDrive,
  Menu,
  PlayCircle,
  Plus,
  Puzzle,
  Server,
  SlidersHorizontal,
  Waves,
} from 'lucide-react';
import { Reorder, useDragControls } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { triggerHaptic } from '../lib/haptics';
import type {
  AudioSourceDescriptor,
  CustomAddonConfig,
  SmbSourceConfig,
  WebDavSourceConfig,
} from '../types/music';
import { AddAddonModal, type SourceModalKind } from './AddAddonModal';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsSectionTitle,
  SettingsSwitch,
} from './settings/SettingsPrimitives';

interface SettingsAudioSourcesProps {
  onBack: () => void;
}

const getSourceMonochromeIcon = (source: AudioSourceDescriptor) => {
  if (source.iconUrl) {
    return (
      <img
        src={source.iconUrl}
        alt=""
        className="w-5 h-5 rounded-[5px] object-cover grayscale contrast-125"
        loading="lazy"
      />
    );
  }
  if (source.id === 'youtube_music') return <PlayCircle className="w-5 h-5 stroke-[1.9]" />;
  if (source.id === 'saavn') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <path d="M4 10v4" />
        <path d="M8 7v10" />
        <path d="M12 4v16" />
        <path d="M16 7v10" />
        <path d="M20 10v4" />
      </svg>
    );
  }
  if (source.id === 'audius') return <Waves className="w-5 h-5 stroke-[1.9]" />;
  if (source.id === 'jamendo') return <Disc3 className="w-5 h-5 stroke-[1.9]" />;
  if (source.type === 'local' || source.id === 'local') return <HardDrive className="w-5 h-5 stroke-[1.9]" />;
  if (source.type === 'webdav') return <Cloud className="w-5 h-5 stroke-[1.9]" />;
  if (source.type === 'smb') return <Server className="w-5 h-5 stroke-[1.9]" />;
  return <Puzzle className="w-5 h-5 stroke-[1.9]" />;
};

interface SortableSourceRowProps {
  source: AudioSourceDescriptor;
  indexNumber: number;
  isDisabled: boolean;
  onToggle: (source: AudioSourceDescriptor) => void;
  onOpenDetails: (source: AudioSourceDescriptor) => void;
  onMoveStep: (id: string, delta: -1 | 1) => void;
  totalReorderable: number;
}

const SortableSourceRow: React.FC<SortableSourceRowProps> = ({
  source,
  indexNumber,
  isDisabled,
  onToggle,
  onOpenDetails,
  onMoveStep,
  totalReorderable,
}) => {
  const dragControls = useDragControls();
  const isErrorHealth =
    !isDisabled &&
    (source.health === 'unavailable' ||
      source.health === 'invalid_manifest' ||
      source.health === 'auth_required' ||
      source.health === 'unsupported_format');

  const isClickable =
    source.type === 'addon' ||
    source.type === 'webdav' ||
    source.type === 'smb' ||
    source.id === 'local' ||
    Boolean(source.settingsSchema?.length);

  const primaryMetaLine = (() => {
    if (source.id === 'saavn') {
      return 'May match the wrong version of a song. Enable at your own risk.';
    }
    if (source.type === 'local') {
      return source.healthMessage || source.description;
    }
    if (source.type === 'addon') {
      return source.capabilities?.supportsLossless
        ? 'Lossless'
        : source.capabilities?.maxQualityLabel || 'Audio';
    }
    if (source.type === 'webdav' || source.type === 'smb') {
      return source.baseUrl || source.description;
    }
    return source.capabilities?.maxQualityLabel || source.description;
  })();

  const showDownloadBadge =
    source.type === 'addon' ||
    source.type === 'webdav' ||
    source.type === 'smb' ||
    source.id === 'audius' ||
    source.id === 'jamendo';

  return (
    <Reorder.Item
      value={source.id}
      dragListener={false}
      dragControls={dragControls}
      as="div"
      className="relative bg-[#f1f0f5] dark:bg-[#141417]"
    >
      <div className="px-4 py-3.5 flex items-center gap-3">
        {/* Priority Index */}
        <span className="w-5 text-center text-[14px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
          {indexNumber}
        </span>

        {/* Monochrome Source Icon */}
        <span
          className={`w-6 h-6 flex items-center justify-center shrink-0 ${
            isDisabled
              ? 'text-zinc-400 dark:text-zinc-500'
              : 'text-zinc-950 dark:text-zinc-100'
          }`}
        >
          {getSourceMonochromeIcon(source)}
        </span>

        {/* Source Title, Quality/Settings, Live Health Error & Download Permission */}
        <button
          type="button"
          disabled={!isClickable}
          onClick={() => isClickable && onOpenDetails(source)}
          className={`min-w-0 flex-1 text-left ${isClickable ? 'cursor-pointer' : 'cursor-default'}`}
        >
          <p
            className={`text-[15.5px] font-medium leading-snug truncate ${
              isDisabled
                ? 'text-zinc-400 dark:text-zinc-500'
                : 'text-zinc-950 dark:text-zinc-100'
            }`}
          >
            {source.name}
          </p>

          {/* Subtitle / Capability / Settings link */}
          {source.type === 'addon' ? (
            <div className="mt-0.5 flex items-center gap-1 text-[12.5px] text-zinc-600 dark:text-zinc-400">
              <SlidersHorizontal className="w-3 h-3 shrink-0" />
              <span className="truncate">{primaryMetaLine}</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-65" />
            </div>
          ) : (
            <p className="mt-0.5 text-[12.5px] leading-snug text-zinc-500 dark:text-zinc-400">
              {primaryMetaLine}
            </p>
          )}

          {/* Genuine Error Line */}
          {isErrorHealth && source.healthMessage && (
            <p className="mt-0.5 text-[12.5px] leading-snug text-rose-700 dark:text-rose-400">
              {source.healthMessage}
            </p>
          )}

          {/* Genuine Download Permission Status */}
          {showDownloadBadge && (
            <p className="mt-0.5 flex items-center gap-1 text-[12px] text-zinc-500 dark:text-zinc-400">
              {source.capabilities?.supportsDownloads ? (
                <>
                  <ArrowDownCircle className="w-3 h-3 shrink-0" />
                  <span>Downloads allowed</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3 h-3 shrink-0" />
                  <span>Streaming only</span>
                </>
              )}
            </p>
          )}
        </button>

        {/* Green Toggle & 3-bar Drag Handle */}
        <div className="flex items-center gap-2.5 shrink-0">
          <SettingsSwitch
            checked={!isDisabled}
            onChange={() => onToggle(source)}
            label={`Enable ${source.name}`}
          />
          <button
            type="button"
            onPointerDown={(e) => {
              triggerHaptic('selection');
              dragControls.start(e);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' && indexNumber > 1) {
                e.preventDefault();
                onMoveStep(source.id, -1);
              } else if (e.key === 'ArrowDown' && indexNumber < totalReorderable) {
                e.preventDefault();
                onMoveStep(source.id, 1);
              }
            }}
            aria-label={`Reorder ${source.name}. Use arrow keys or drag.`}
            className="w-8 h-9 flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-grab active:cursor-grabbing touch-none"
          >
            <Menu className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Inset Hairline Divider aligned with source name column */}
      <div className="ml-[60px] mr-4 border-t border-black/[0.07] dark:border-white/[0.07]" />
    </Reorder.Item>
  );
};

export const SettingsAudioSources: React.FC<SettingsAudioSourcesProps> = ({ onBack }) => {
  const {
    audioSources,
    preferences,
    updatePreferences,
    restoreDefaultAudioSourceOrder,
    setActiveSection,
  } = useWaveChord();

  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<SourceModalKind>('addon');
  const [editingAddon, setEditingAddon] = useState<CustomAddonConfig | null>(null);
  const [editingWebDav, setEditingWebDav] = useState<WebDavSourceConfig | null>(null);
  const [editingSmb, setEditingSmb] = useState<SmbSourceConfig | null>(null);

  const disabledSet = useMemo(
    () => new Set(preferences.disabledAudioSources || []),
    [preferences.disabledAudioSources]
  );

  const reorderableSources = useMemo(
    () => audioSources.filter((s) => s.id !== 'youtube_music'),
    [audioSources]
  );
  const youtubeSource = useMemo(
    () => audioSources.find((s) => s.id === 'youtube_music') || null,
    [audioSources]
  );

  const [localOrderIds, setLocalOrderIds] = useState<string[]>(() =>
    reorderableSources.map((s) => s.id)
  );

  useEffect(() => {
    setLocalOrderIds(reorderableSources.map((s) => s.id));
  }, [reorderableSources]);

  const orderedReorderableSources = useMemo(() => {
    const map = new Map(reorderableSources.map((s) => [s.id, s]));
    const list: AudioSourceDescriptor[] = [];
    for (const id of localOrderIds) {
      const s = map.get(id);
      if (s) list.push(s);
    }
    for (const s of reorderableSources) {
      if (!localOrderIds.includes(s.id)) list.push(s);
    }
    return list;
  }, [reorderableSources, localOrderIds]);

  const toleranceSec = useMemo(() => {
    const raw = Number(preferences.trackLengthToleranceSec);
    return Number.isFinite(raw) && raw >= 1 && raw <= 15 ? Math.round(raw) : 5;
  }, [preferences.trackLengthToleranceSec]);

  const handleReorder = (nextIds: string[]) => {
    setLocalOrderIds(nextIds);
    const fullOrder = [...nextIds, 'youtube_music'];
    void updatePreferences({ audioSourceOrder: fullOrder });
  };

  const handleMoveStep = (id: string, delta: -1 | 1) => {
    const idx = localOrderIds.indexOf(id);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= localOrderIds.length) return;
    const copy = [...localOrderIds];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    triggerHaptic('selection');
    handleReorder(copy);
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

  const openModal = (
    kind: SourceModalKind,
    opts?: {
      addon?: CustomAddonConfig | null;
      webdav?: WebDavSourceConfig | null;
      smb?: SmbSourceConfig | null;
    }
  ) => {
    setModalKind(kind);
    setEditingAddon(opts?.addon || null);
    setEditingWebDav(opts?.webdav || null);
    setEditingSmb(opts?.smb || null);
    setModalOpen(true);
  };

  const handleOpenSourceDetails = (source: AudioSourceDescriptor) => {
    if (source.id === 'local') {
      setActiveSection('local');
      return;
    }
    if (source.type === 'addon') {
      const cfg = (preferences.customAudioAddons || []).find((a) => a.id === source.id) || null;
      openModal('addon', { addon: cfg });
      return;
    }
    if (source.type === 'webdav') {
      const cfg = (preferences.webdavSources || []).find((w) => w.id === source.id) || null;
      openModal('webdav', { webdav: cfg });
      return;
    }
    if (source.type === 'smb') {
      const cfg = (preferences.smbSources || []).find((s) => s.id === source.id) || null;
      openModal('smb', { smb: cfg });
    }
  };

  const webdavSaved = preferences.webdavSources || [];
  const smbSaved = preferences.smbSources || [];
  const sliderPct = ((toleranceSec - 1) / 14) * 100;

  return (
    <SettingsPageShell title="Sources" onBack={onBack} childrenSpacingClassName="space-y-6">
      {/* Main Priority Sources Section */}
      <div>
        <SettingsSectionTitle>Sources, tried in this order</SettingsSectionTitle>

        <div className="rounded-[20px] bg-[#f1f0f5] dark:bg-[#141417] border border-black/[0.06] dark:border-white/[0.06] overflow-hidden">
          <Reorder.Group
            axis="y"
            values={localOrderIds}
            onReorder={handleReorder}
            as="div"
          >
            {orderedReorderableSources.map((source, idx) => (
              <SortableSourceRow
                key={source.id}
                source={source}
                indexNumber={idx + 1}
                isDisabled={disabledSet.has(source.id) || !source.enabled}
                onToggle={toggleSourceEnabled}
                onOpenDetails={handleOpenSourceDetails}
                onMoveStep={handleMoveStep}
                totalReorderable={orderedReorderableSources.length}
              />
            ))}
          </Reorder.Group>

          {/* Pinned YouTube Music Fallback Row */}
          <div className="px-4 py-3.5 flex items-center gap-3">
            <span className="w-5 text-center text-[14px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
              {orderedReorderableSources.length + 1}
            </span>
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
              <PlayCircle className="w-5 h-5 stroke-[1.9]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                {youtubeSource?.name || 'YouTube Music'}
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                Lossy · Full catalogue · Radio
              </p>
            </div>
            <span className="text-[14px] text-zinc-500 dark:text-zinc-400 shrink-0">
              Always on
            </span>
          </div>

          <div className="ml-[60px] mr-4 border-t border-black/[0.07] dark:border-white/[0.07]" />

          {/* Inline Add an addon Row */}
          <button
            type="button"
            onClick={() => openModal('addon')}
            className="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors"
          >
            <span className="w-5 shrink-0" />
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
              <Plus className="w-5 h-5 stroke-[2]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                Add an addon
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                Point WaveChord at an addon server you host or were given a link to
              </p>
            </div>
          </button>
        </div>

        <p className="mt-2.5 px-1 text-[13px] leading-[1.4] text-zinc-500 dark:text-zinc-400">
          If a source does not have a track or cannot be reached, WaveChord tries the next one.
          Sources above YouTube can replace its recording when they return a better version.
        </p>
      </div>

      {/* WEBDAV Section */}
      <div>
        <SettingsSectionTitle>WebDAV</SettingsSectionTitle>
        <SettingsGroup className="bg-[#f1f0f5] dark:bg-[#141417]">
          <button
            type="button"
            onClick={() => openModal('webdav', { webdav: webdavSaved[0] || null })}
            className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors"
          >
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
              <Cloud className="w-5 h-5 stroke-[1.9]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                WebDAV
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug truncate">
                {webdavSaved.length > 0
                  ? `${webdavSaved[0].baseUrl}`
                  : 'Connect a server under Sources'}
              </p>
            </div>
            <ChevronRight className="w-4.5 h-4.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
          </button>
        </SettingsGroup>
        <p className="mt-2.5 px-1 text-[13px] leading-[1.4] text-zinc-500 dark:text-zinc-400">
          Point WaveChord at a WebDAV music folder — your Nextcloud Music directory or any server
          speaking WebDAV.
        </p>
      </div>

      {/* SMB Section */}
      <div>
        <SettingsSectionTitle>SMB</SettingsSectionTitle>
        <SettingsGroup className="bg-[#f1f0f5] dark:bg-[#141417]">
          <button
            type="button"
            onClick={() => openModal('smb', { smb: smbSaved[0] || null })}
            className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.04] dark:active:bg-white/[0.07] transition-colors"
          >
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
              <Server className="w-5 h-5 stroke-[1.9]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                SMB
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug truncate">
                {smbSaved.length > 0
                  ? `${smbSaved[0].host}/${smbSaved[0].shareName}`
                  : 'Connect a share under Sources'}
              </p>
            </div>
            <ChevronRight className="w-4.5 h-4.5 text-zinc-400 dark:text-zinc-500 shrink-0" />
          </button>
        </SettingsGroup>
        <p className="mt-2.5 px-1 text-[13px] leading-[1.4] text-zinc-500 dark:text-zinc-400">
          Point WaveChord at a shared music folder — a NAS or Windows share speaking SMB.
        </p>
      </div>

      {/* SOURCE MATCHING Section */}
      <div>
        <SettingsSectionTitle>Source matching</SettingsSectionTitle>
        <div className="rounded-[20px] bg-[#f1f0f5] dark:bg-[#141417] border border-black/[0.06] dark:border-white/[0.06] p-4 space-y-4">
          <div className="flex items-start gap-3.5">
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100 mt-0.5">
              <SlidersHorizontal className="w-5 h-5 stroke-[1.9]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                Track length tolerance
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                Maximum duration difference allowed for a replacement stream
              </p>
            </div>
            <span className="text-[15px] font-medium tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0 pl-2">
              {toleranceSec} s
            </span>
          </div>

          {/* Chunky segmented iOS-style bar slider */}
          <div className="relative h-12 flex items-center select-none pl-9">
            <div className="relative w-full h-9 flex items-center">
              {/* Left Filled Bar */}
              <div
                className="h-8 rounded-[10px] bg-zinc-900 dark:bg-white transition-[width] duration-75"
                style={{ width: sliderPct > 0 ? `max(0px, calc(${sliderPct}% - 6px))` : '0px' }}
              />
              {/* Vertical Pill Thumb */}
              <div
                className="mx-1.5 w-[4.5px] h-11 rounded-full bg-zinc-900 dark:bg-white shrink-0 shadow-[0_0_0_2px_rgba(241,240,245,0.9)] dark:shadow-[0_0_0_2px_rgba(20,20,23,0.9)]"
              />
              {/* Right Recessed Track */}
              <div
                className="h-8 flex-1 rounded-[10px] bg-black/[0.06] dark:bg-white/[0.1]"
              />
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={toleranceSec}
                aria-label="Track length tolerance in seconds"
                onChange={(e) => {
                  const next = Math.max(1, Math.min(15, Number(e.target.value) || 5));
                  triggerHaptic('selection');
                  void updatePreferences({ trackLengthToleranceSec: next });
                }}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
            </div>
          </div>
        </div>
        <p className="mt-2.5 px-1 text-[13px] leading-[1.4] text-zinc-500 dark:text-zinc-400">
          A larger tolerance accepts more source matches; a smaller tolerance is stricter. The default
          is 5 seconds.
        </p>
      </div>

      {/* Subtle Footer Reset Action */}
      <div className="pt-1 pb-2 flex justify-center">
        <button
          type="button"
          onClick={() => void restoreDefaultAudioSourceOrder()}
          className="text-[13px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors px-3 py-2"
        >
          Reset default source order
        </button>
      </div>

      <AddAddonModal
        isOpen={modalOpen}
        mode={modalKind}
        editingAddon={editingAddon}
        editingWebDav={editingWebDav}
        editingSmb={editingSmb}
        onClose={() => setModalOpen(false)}
      />
    </SettingsPageShell>
  );
};
