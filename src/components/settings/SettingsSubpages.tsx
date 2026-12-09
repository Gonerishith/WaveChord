import React, { useRef, useState } from 'react';
import {
  Check,
  Clock,
  Download,
  FileAudio,
  FolderPlus,
  Gauge,
  Globe,
  HardDrive,
  Info,
  Keyboard,
  Languages,
  Palette,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Watch,
  Wifi,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { EQ_LABELS, EQ_PRESETS } from '../../lib/audioEngine';
import type { AccentKey, AudioQualityPreference, GlassIntensity, ThemeMode } from '../../types/music';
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
    await updatePreferences({ eqEnabled: true, eqPreset: 'Custom', eqBands: nextBands });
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
            title="Enable 5-band equalizer"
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
            <div className="grid grid-cols-5 gap-2">
              {EQ_LABELS.map((label, idx) => {
                const gain = preferences.eqBands[idx] ?? 0;
                return (
                  <div key={label} className="flex flex-col items-center gap-1.5">
                    <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                      {gain > 0 ? `+${gain}` : gain} dB
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={gain}
                      aria-label={`${label} gain`}
                      onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                      className="w-full accent-[#1ed760] cursor-pointer"
                    />
                    <span className="text-[11px] text-zinc-600 dark:text-zinc-400">{label}</span>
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
                step={1}
                value={preferences.bassBoost}
                aria-label="Bass boost"
                onChange={(e) => updatePreferences({ bassBoost: Number(e.target.value) })}
                className="w-full accent-[#1ed760] cursor-pointer"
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
export const DownloadsSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { offlineFiles, storageStats, playTrack, removeStoredAudio, clearOfflineDownloads } =
    useWaveChord();

  const offlineBytes = offlineFiles.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);

  return (
    <SettingsPageShell title="Downloads" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Offline library</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Download className="w-5 h-5" />}
            title="Storage location"
            subtitle="Device browser IndexedDB offline vault"
            value={formatBytes(offlineBytes || storageStats.totalBytes)}
          />
          {offlineFiles.length > 0 && (
            <SettingsRow
              icon={<Trash2 className="w-5 h-5" />}
              title="Remove all downloads"
              subtitle={`${offlineFiles.length} saved ${offlineFiles.length === 1 ? 'track' : 'tracks'}`}
              onClick={clearOfflineDownloads}
              destructive
            />
          )}
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Downloaded tracks ({offlineFiles.length})</SettingsSectionTitle>
        <SettingsGroup>
          {offlineFiles.length === 0 ? (
            <SettingsRow
              title="No downloaded tracks"
              subtitle="Download licensed tracks from song options for offline playback"
            />
          ) : (
            offlineFiles.map((item) => (
              <div key={item.id} className="px-4 py-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => playTrack(item.track)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  {item.track.artwork ? (
                    <img
                      src={item.track.artwork}
                      alt={item.track.title}
                      className="w-10 h-10 rounded-lg object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                      <Play className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">{item.track.title}</p>
                    <p className="text-[12px] text-zinc-600 dark:text-zinc-400 truncate">
                      {item.track.artist} · {formatBytes(item.sizeBytes)}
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
            ))
          )}
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

/* 3. Playback */
export const PlaybackSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const {
    preferences,
    updatePreferences,
    autoplay,
    toggleAutoplay,
    playbackSpeed,
    setPlaybackSpeed,
    sleepTimerMinutes,
    setSleepTimer,
  } = useWaveChord();

  const [picker, setPicker] = useState<'speed' | 'sleep' | null>(null);

  return (
    <SettingsPageShell title="Playback" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Transitions & queue</SettingsSectionTitle>
        <SettingsGroup>
          <div className="px-4 py-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">Crossfade</p>
              <span className="text-[13px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                {preferences.crossfadeSeconds === 0 ? 'Off' : `${preferences.crossfadeSeconds}s`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={preferences.crossfadeSeconds}
              aria-label="Crossfade duration"
              onChange={(e) => updatePreferences({ crossfadeSeconds: Number(e.target.value) })}
              className="w-full accent-[#1ed760] cursor-pointer"
            />
          </div>

          <SettingsToggleRow
            title="Gapless playback"
            subtitle="Eliminate silence between consecutive tracks"
            checked={preferences.gaplessPlayback}
            onChange={(val) => updatePreferences({ gaplessPlayback: val })}
          />

          <SettingsToggleRow
            title="Autoplay similar music"
            subtitle="Continue playing related tracks after queue finishes"
            checked={autoplay}
            onChange={() => toggleAutoplay()}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Controls</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Gauge className="w-5 h-5" />}
            title="Playback speed"
            value={`${playbackSpeed}×`}
            onClick={() => setPicker('speed')}
            showChevron
          />
          <SettingsRow
            icon={<Clock className="w-5 h-5" />}
            title="Sleep timer"
            value={sleepTimerMinutes ? `${sleepTimerMinutes} min` : 'Off'}
            onClick={() => setPicker('sleep')}
            showChevron
          />
        </SettingsGroup>
      </div>

      <SettingsPickerSheet<number>
        open={picker === 'speed'}
        title="Playback speed"
        selectedValue={playbackSpeed}
        onSelect={(val) => setPlaybackSpeed(val)}
        onClose={() => setPicker(null)}
        options={[
          { value: 0.75, label: '0.75×' },
          { value: 0.9, label: '0.9×' },
          { value: 1, label: '1.0× (Normal)' },
          { value: 1.15, label: '1.15×' },
          { value: 1.25, label: '1.25×' },
          { value: 1.5, label: '1.5×' },
          { value: 2, label: '2.0×' },
        ]}
      />

      <SettingsPickerSheet<number>
        open={picker === 'sleep'}
        title="Sleep timer"
        selectedValue={sleepTimerMinutes ?? 0}
        onSelect={(val) => setSleepTimer(val === 0 ? null : val)}
        onClose={() => setPicker(null)}
        options={[
          { value: 0, label: 'Off' },
          { value: 15, label: '15 minutes' },
          { value: 30, label: '30 minutes' },
          { value: 45, label: '45 minutes' },
          { value: 60, label: '60 minutes' },
          { value: 90, label: '90 minutes' },
        ]}
      />
    </SettingsPageShell>
  );
};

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
    <SettingsPageShell title="Content preferences" onBack={onBack}>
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
                  active ? <Check className="w-4 h-4 text-emerald-600 dark:text-[#1ed760]" /> : undefined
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
export const AppearanceSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences } = useWaveChord();
  const [picker, setPicker] = useState<'theme' | 'accent' | 'glass' | null>(null);

  const themeLabel =
    preferences.theme === 'system'
      ? 'System'
      : preferences.theme === 'amoled'
      ? 'AMOLED Black'
      : preferences.theme === 'light'
      ? 'Light'
      : 'Dark';

  const glassLabel =
    preferences.glassIntensity === 'rich'
      ? 'Rich'
      : preferences.glassIntensity === 'subtle'
      ? 'Subtle'
      : 'Balanced';

  return (
    <SettingsPageShell title="Appearance" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Theme & color</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Palette className="w-5 h-5" />}
            title="Theme"
            value={themeLabel}
            onClick={() => setPicker('theme')}
            showChevron
          />
          <SettingsRow
            title="Accent color"
            value={preferences.accentColor.charAt(0).toUpperCase() + preferences.accentColor.slice(1)}
            onClick={() => setPicker('accent')}
            showChevron
          />
          <SettingsToggleRow
            icon={<Sparkles className="w-5 h-5" />}
            title="Dynamic artwork colors"
            subtitle="Tint Now Playing and glass highlights from current album art"
            checked={preferences.dynamicArtworkColors}
            onChange={(val) => updatePreferences({ dynamicArtworkColors: val })}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Liquid glass</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            title="Glass reflection intensity"
            value={glassLabel}
            onClick={() => setPicker('glass')}
            showChevron
          />
          <div className="px-4 py-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">Backdrop blur radius</p>
              <span className="text-[13px] font-mono text-zinc-600 dark:text-zinc-400 tabular-nums">
                {preferences.blurIntensity ?? 20}px
              </span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              step={2}
              value={preferences.blurIntensity ?? 20}
              aria-label="Backdrop blur radius"
              onChange={(e) => updatePreferences({ blurIntensity: Number(e.target.value) })}
              className="w-full accent-[#1ed760] cursor-pointer"
            />
          </div>
        </SettingsGroup>
      </div>

      <SettingsPickerSheet<ThemeMode>
        open={picker === 'theme'}
        title="Theme"
        selectedValue={preferences.theme}
        onSelect={(val) => updatePreferences({ theme: val })}
        onClose={() => setPicker(null)}
        options={[
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'amoled', label: 'AMOLED Black' },
          { value: 'system', label: 'System', subtitle: 'Match device appearance' },
        ]}
      />

      <SettingsPickerSheet<AccentKey>
        open={picker === 'accent'}
        title="Accent color"
        selectedValue={preferences.accentColor}
        onSelect={(val) => updatePreferences({ accentColor: val })}
        onClose={() => setPicker(null)}
        options={[
          { value: 'amber', label: 'Amber' },
          { value: 'emerald', label: 'Emerald' },
          { value: 'cobalt', label: 'Cobalt' },
          { value: 'crimson', label: 'Crimson' },
          { value: 'violet', label: 'Violet' },
        ]}
      />

      <SettingsPickerSheet<GlassIntensity>
        open={picker === 'glass'}
        title="Glass reflection intensity"
        selectedValue={preferences.glassIntensity || 'balanced'}
        onSelect={(val) => updatePreferences({ glassIntensity: val })}
        onClose={() => setPicker(null)}
        options={[
          { value: 'subtle', label: 'Subtle', subtitle: 'Higher opacity, lighter color tint' },
          { value: 'balanced', label: 'Balanced' },
          { value: 'rich', label: 'Rich', subtitle: 'Stronger artwork tint through glass' },
        ]}
      />
    </SettingsPageShell>
  );
};

/* 6. Performance */
export const PerformanceSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, refreshExploreCategories } = useWaveChord();

  return (
    <SettingsPageShell title="Performance" onBack={onBack}>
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
            subtitle="Use lower glass blur radius for smoother scrolling"
            checked={(preferences.blurIntensity ?? 20) <= 10}
            onChange={(val) => updatePreferences({ blurIntensity: val ? 8 : 20 })}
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
export const StorageSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const {
    storageStats,
    offlineFiles,
    history,
    recentSearches,
    clearOfflineDownloads,
    clearHistory,
    clearRecentSearches,
    resetListeningStats,
  } = useWaveChord();

  const quotaRatio =
    storageStats.quotaBytes && storageStats.usageBytes
      ? Math.min(100, Math.round((storageStats.usageBytes / storageStats.quotaBytes) * 100))
      : 0;

  return (
    <SettingsPageShell title="Storage" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Usage breakdown</SettingsSectionTitle>
        <SettingsGroup>
          <div className="px-4 py-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-medium text-zinc-950 dark:text-white">Audio storage</span>
              <span className="text-[13px] font-mono text-zinc-600 dark:text-zinc-400">
                {formatBytes(storageStats.totalBytes)}
              </span>
            </div>
            {storageStats.quotaBytes ? (
              <>
                <div className="h-1.5 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1ed760]"
                    style={{ width: `${Math.max(2, quotaRatio)}%` }}
                  />
                </div>
                <p className="text-[12px] text-zinc-600 dark:text-zinc-400">
                  {formatBytes(storageStats.usageBytes || 0)} used of{' '}
                  {formatBytes(storageStats.quotaBytes)} browser quota
                </p>
              </>
            ) : null}
          </div>
          <SettingsRow
            icon={<HardDrive className="w-5 h-5" />}
            title="Offline downloads"
            value={`${storageStats.offlineCount} tracks`}
          />
          <SettingsRow
            icon={<FileAudio className="w-5 h-5" />}
            title="Local music files"
            value={`${storageStats.localCount} files`}
          />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Clear data</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            title="Clear offline downloads"
            value={`${offlineFiles.length}`}
            onClick={clearOfflineDownloads}
            disabled={offlineFiles.length === 0}
          />
          <SettingsRow
            title="Clear listening history"
            value={`${history.length}`}
            onClick={clearHistory}
            disabled={history.length === 0}
          />
          <SettingsRow
            title="Clear recent searches"
            value={`${recentSearches.length}`}
            onClick={clearRecentSearches}
            disabled={recentSearches.length === 0}
          />
          <SettingsRow
            title="Reset listening statistics"
            onClick={resetListeningStats}
            destructive
          />
        </SettingsGroup>
      </div>
    </SettingsPageShell>
  );
};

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
    pushToast,
  } = useWaveChord();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [restoring, setRestoring] = useState(false);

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

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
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

      <div>
        <SettingsSectionTitle>Actions</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow
            icon={<Download className="w-5 h-5" />}
            title="Export backup"
            subtitle="Save playlists, favorites, albums, artists, and settings as JSON"
            onClick={handleExport}
            showChevron
          />
          <SettingsRow
            icon={<Upload className="w-5 h-5" />}
            title={restoring ? 'Restoring backup...' : 'Restore from backup'}
            subtitle="Merge playlists, favorites, and preferences from a backup file"
            onClick={() => fileInputRef.current?.click()}
            showChevron
            disabled={restoring}
          />
        </SettingsGroup>
      </div>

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
  return (
    <SettingsPageShell title="Miscellaneous" onBack={onBack}>
      <div>
        <SettingsSectionTitle>Application</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow icon={<Info className="w-5 h-5" />} title="WaveChord" value="Web 1.0" />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Keyboard shortcuts</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsRow icon={<Keyboard className="w-5 h-5" />} title="Play / Pause" value="Space" />
          <SettingsRow title="Next / Previous track" value="Shift + → / ←" />
          <SettingsRow title="Volume up / down" value="↑ / ↓" />
        </SettingsGroup>
      </div>

      <div>
        <SettingsSectionTitle>Legal & provider acknowledgements</SettingsSectionTitle>
        <SettingsGroup>
          <div className="px-4 py-3.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed space-y-1.5">
            <p className="text-zinc-950 dark:text-zinc-200 font-medium">Catalog & Audio Integrations</p>
            <p>
              Music metadata, artwork, lyrics, and streams are provided through licensed APIs and
              open catalogs including YouTube Music, Spotify Web API/SDK, Audius, Jamendo, JioSaavn,
              LRCLIB, and ListenBrainz. All trademarks remain the property of their respective
              owners.
            </p>
          </div>
        </SettingsGroup>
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
                selectedLang === lang ? <Check className="w-4 h-4 text-emerald-600 dark:text-[#1ed760]" /> : undefined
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
                  <Check className="w-4 h-4 text-emerald-600 dark:text-[#1ed760]" />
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
                  <Check className="w-4 h-4 text-emerald-600 dark:text-[#1ed760]" />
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
