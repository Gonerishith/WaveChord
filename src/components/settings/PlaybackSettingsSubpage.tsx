import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Download,
  Gauge,
  Loader2,
  RotateCcw,
  Sliders,
  Trash2,
  Usb,
  X,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { androidAudioBridge } from '../../lib/androidAudioBridge';
import { audioEngine } from '../../lib/audioEngine';
import {
  getAutomixThreadCount,
  getBitPerfectModeLabel,
  isSkipSilenceCompatible,
} from '../../lib/audioPresets';
import {
  automixModelManager,
  formatStorageBytes,
  type AutomixModelState,
} from '../../lib/automixModelManager';
import { triggerHaptic } from '../../lib/haptics';
import type {
  AudioHardwareCapabilities,
  AutomixPerformanceMode,
  BitPerfectMode,
  OutputPrecision,
} from '../../types/music';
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
    setSettingsSubView,
    activeAudioInfo,
    pushToast,
  } = useWaveChord();

  const [picker, setPicker] = useState<'speed' | 'sleep' | null>(null);
  const [hwCaps, setHwCaps] = useState<AudioHardwareCapabilities | null>(null);
  const [modelState, setModelState] = useState<AutomixModelState>(() => automixModelManager.getState());

  useEffect(() => {
    void automixModelManager.init();
    const unsub = automixModelManager.subscribe(setModelState);
    return unsub;
  }, []);

  const refreshHardwareCapabilities = async () => {
    if (androidAudioBridge.isNativeAndroidMedia3Available()) {
      const cap = await androidAudioBridge.getAudioHardwareCapabilities();
      if (cap) {
        setHwCaps(cap);
        return;
      }
    }
    const routesInfo = await androidAudioBridge.getAudioOutputRoutes();
    const webCap = await audioEngine.detectWebAudioCapabilities(
      routesInfo?.activeDeviceName,
      routesInfo?.activeRouteType
    );
    setHwCaps(webCap);
  };

  useEffect(() => {
    void refreshHardwareCapabilities();
    const unsub = androidAudioBridge.subscribeAudioRouteChanges(() => {
      void refreshHardwareCapabilities();
    });
    return unsub;
  }, [preferences.outputPrecision, preferences.bitPerfectMode, preferences.preferUsbDac]);

  const outputPrecision: OutputPrecision = preferences.outputPrecision || 'float32';
  const bitPerfectMode: BitPerfectMode = preferences.bitPerfectMode || 'off';
  const automixPerf: AutomixPerformanceMode = preferences.automixPerformance || 'balanced';
  const platform: 'android' | 'web' =
    hwCaps?.platform || (androidAudioBridge.isNativeAndroidMedia3Available() ? 'android' : 'web');
  const skipSilenceCheck = isSkipSilenceCompatible(outputPrecision, bitPerfectMode, platform);

  const engineLabel = hwCaps?.engineName || (androidAudioBridge.isNativeAndroidMedia3Available() ? 'AudioTrack' : 'Web Audio API');
  const activeDeviceLabel = hwCaps?.deviceName || 'System Output';
  const sampleRateKhz = hwCaps?.sampleRateHz
    ? `${(hwCaps.sampleRateHz / 1000).toFixed(hwCaps.sampleRateHz % 1000 === 0 ? 0 : 1)} kHz`
    : activeAudioInfo?.sampleRateHz
    ? `${(activeAudioInfo.sampleRateHz / 1000).toFixed(1)} kHz`
    : '48 kHz';
  const encodingSummary =
    hwCaps?.hardwarePrecisionLabel ||
    (platform === 'web'
      ? 'OS mixer · 32-bit float internal DSP'
      : outputPrecision === 'pcm16'
      ? 'PCM 16-bit sink'
      : '32-bit float sink');

  const handleOutputPrecisionSelect = async (next: OutputPrecision) => {
    if (next === 'pcm16' && hwCaps && !hwCaps.supportsPcm16) return;
    triggerHaptic('selection');
    await updatePreferences({ outputPrecision: next });
  };

  const handleRequestUsbPermission = async () => {
    const res = await androidAudioBridge.requestUsbDacPermission();
    if (res.granted) {
      pushToast(`USB DAC access granted${res.deviceName ? `: ${res.deviceName}` : ''}`);
      await refreshHardwareCapabilities();
    } else if (res.reason) {
      pushToast(res.reason);
    }
  };

  const automixPerfLabel =
    automixPerf === 'efficient'
      ? 'Efficient'
      : automixPerf === 'performance'
      ? 'Performance'
      : 'Balanced';

  return (
    <SettingsPageShell title="Playback" onBack={onBack} childrenSpacingClassName="space-y-6">
      {/* Output Precision & Hardware DAC Section */}
      <div>
        <SettingsSectionTitle>Output</SettingsSectionTitle>
        <SettingsGroup>
          {/* Output precision header + 16-bit / 32-bit rows */}
          <div className="px-4 py-3.5 space-y-3">
            <div>
              <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                Output precision
              </p>
              <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-snug">
                {engineLabel} · {activeDeviceLabel} · {sampleRateKhz} {encodingSummary}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={hwCaps !== null && !hwCaps.supportsPcm16}
                onClick={() => void handleOutputPrecisionSelect('pcm16')}
                className={`rounded-2xl px-3.5 py-2.5 text-left border transition-all ${
                  outputPrecision === 'pcm16'
                    ? 'wc-glass-chip-active border-black/15 dark:border-white/25 text-zinc-950 dark:text-white'
                    : 'wc-glass-chip border-transparent text-zinc-700 dark:text-zinc-300'
                } disabled:opacity-45 disabled:cursor-not-allowed`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold">16-bit PCM</span>
                  {outputPrecision === 'pcm16' && <Check className="w-4 h-4 shrink-0" />}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-tight">
                  {hwCaps && !hwCaps.supportsPcm16
                    ? 'Android AudioTrack only'
                    : 'Supports Skip silence'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => void handleOutputPrecisionSelect('float32')}
                className={`rounded-2xl px-3.5 py-2.5 text-left border transition-all ${
                  outputPrecision === 'float32'
                    ? 'wc-glass-chip-active border-black/15 dark:border-white/25 text-zinc-950 dark:text-white'
                    : 'wc-glass-chip border-transparent text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold">32-bit float</span>
                  {outputPrecision === 'float32' && <Check className="w-4 h-4 shrink-0" />}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-tight">
                  {platform === 'web' ? 'Internal Web Audio DSP' : 'Wide DSP headroom'}
                </p>
              </button>
            </div>
          </div>

          <SettingsToggleRow
            title="Prefer USB DAC"
            subtitle={
              hwCaps?.hasUsbDac
                ? `${hwCaps.usbDacName || 'USB Audio DAC'} connected${
                    hwCaps.usbDacPermissionGranted ? ' · Ready' : ' · Permission needed'
                  }`
                : 'Route audio to attached USB-C DACs when connected'
            }
            checked={preferences.preferUsbDac !== false}
            onChange={(val) => updatePreferences({ preferUsbDac: val })}
          />

          {hwCaps?.hasUsbDac && !hwCaps.usbDacPermissionGranted && androidAudioBridge.isNativeAndroidMedia3Available() && (
            <SettingsRow
              icon={<Usb className="w-4 h-4" />}
              title="Grant USB DAC permission"
              subtitle={`Authorize direct access to ${hwCaps.usbDacName || 'USB Audio DAC'}`}
              onClick={() => void handleRequestUsbPermission()}
              showChevron
            />
          )}

          <SettingsRow
            title="Bit-perfect output"
            subtitle={
              bitPerfectMode !== 'off'
                ? 'Active — software EQ, loudness and effects bypassed'
                : 'Bypass resampling and mixer when hardware supports it'
            }
            value={getBitPerfectModeLabel(bitPerfectMode)}
            onClick={() => setSettingsSubView('bitPerfectOutput')}
            showChevron
          />
        </SettingsGroup>
      </div>

      {/* Loudness Section */}
      <div>
        <SettingsSectionTitle>Loudness</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            title="Loudness normalization"
            subtitle="Match volume across tracks using BS.1770 loudness analysis"
            checked={preferences.loudnessNormalization !== false}
            disabled={bitPerfectMode !== 'off'}
            onChange={(val) => updatePreferences({ loudnessNormalization: val })}
          />
          <SettingsToggleRow
            title="Disable on Phone Speaker"
            subtitle="Keep full dynamic range when playing from built-in device speakers"
            checked={preferences.disableNormalizationOnSpeaker !== false}
            disabled={bitPerfectMode !== 'off' || preferences.loudnessNormalization === false}
            onChange={(val) => updatePreferences({ disableNormalizationOnSpeaker: val })}
          />
        </SettingsGroup>
      </div>

      {/* Automix Section */}
      <div>
        <div className="flex items-center gap-2 px-1 mb-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
            Automix
          </h2>
          <span className="rounded-full bg-black/[0.08] dark:bg-white/[0.12] px-2 py-[1.5px] text-[9.5px] font-bold uppercase tracking-[0.05em] text-zinc-700 dark:text-zinc-200">
            BETA
          </span>
        </div>

        <SettingsGroup>
          <SettingsToggleRow
            title="Automix"
            subtitle="Beat-matched, phrase-aligned transitions between songs"
            checked={Boolean(preferences.automixEnabled)}
            onChange={(val) => updatePreferences({ automixEnabled: val })}
          />
          <SettingsToggleRow
            title="Art transition"
            subtitle="Dissolve cover artwork smoothly during track changes"
            checked={preferences.artTransitionEnabled !== false}
            onChange={(val) => updatePreferences({ artTransitionEnabled: val })}
          />
          <SettingsToggleRow
            title="Mini-player art transition"
            subtitle="Animate cover artwork updates inside the mini-player bar"
            checked={Boolean(preferences.miniPlayerArtTransitionEnabled)}
            onChange={(val) => updatePreferences({ miniPlayerArtTransitionEnabled: val })}
          />

          {/* Downloadable AutoMix Signal Model Row */}
          <div className="w-full flex items-center gap-3.5 px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                Automix model
              </p>
              {modelState.status === 'downloading' ? (
                <div className="mt-1.5 space-y-1">
                  <div className="flex items-center justify-between text-[12px] text-zinc-600 dark:text-zinc-400 font-mono tabular-nums">
                    <span>Downloading signal weights…</span>
                    <span>
                      {modelState.progressPct}%
                      {modelState.totalBytes
                        ? ` · ${formatStorageBytes(modelState.downloadedBytes)} / ${formatStorageBytes(modelState.totalBytes)}`
                        : ''}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(5, modelState.progressPct)}%` }}
                      className="h-full wc-accent-bg transition-all duration-150"
                    />
                  </div>
                </div>
              ) : modelState.status === 'downloaded' ? (
                <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-snug">
                  Downloaded · {formatStorageBytes(modelState.storedSizeBytes)} stored locally
                </p>
              ) : modelState.status === 'failed' ? (
                <p className="mt-0.5 text-[12.5px] text-rose-600 dark:text-rose-400 leading-snug">
                  {modelState.errorMessage || 'Download failed'}
                </p>
              ) : (
                <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-snug">
                  On-device beat &amp; phrase signal model for transitions
                </p>
              )}
            </div>

            {modelState.status === 'downloading' ? (
              <button
                type="button"
                onClick={() => automixModelManager.cancelDownload()}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full wc-glass-chip text-[12.5px] font-semibold text-zinc-800 dark:text-white"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Cancel</span>
              </button>
            ) : modelState.status === 'downloaded' ? (
              <button
                type="button"
                onClick={() => void automixModelManager.deleteModel()}
                aria-label="Delete Automix model"
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full wc-glass-chip text-[12.5px] font-semibold text-rose-600 dark:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            ) : modelState.status === 'failed' ? (
              <button
                type="button"
                onClick={() => void automixModelManager.downloadModel()}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full wc-glass-chip-active text-[12.5px] font-semibold text-zinc-950 dark:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void automixModelManager.downloadModel()}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full wc-glass-chip-active text-[12.5px] font-semibold text-zinc-950 dark:text-white"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            )}
          </div>

          <SettingsRow
            title="Automix performance"
            value={automixPerfLabel}
            subtitle={`${getAutomixThreadCount(automixPerf)} ${
              getAutomixThreadCount(automixPerf) === 1 ? 'thread' : 'threads'
            } for track analysis`}
            onClick={() => setSettingsSubView('automixPerformance')}
            showChevron
          />
        </SettingsGroup>
      </div>

      {/* Sound Processing & Equalizer Entry */}
      <div>
        <SettingsSectionTitle>Audio processing</SettingsSectionTitle>
        <SettingsGroup>
          <SettingsToggleRow
            title="Skip silence"
            subtitle={
              skipSilenceCheck.compatible
                ? platform === 'android'
                  ? 'Automatically skip silent gaps in compatible 16-bit tracks'
                  : 'Automatically skip silent gaps detected in audio tracks'
                : skipSilenceCheck.reason || 'Unavailable with current output mode'
            }
            disabled={!skipSilenceCheck.compatible}
            checked={skipSilenceCheck.compatible && Boolean(preferences.skipSilenceEnabled)}
            onChange={(val) => updatePreferences({ skipSilenceEnabled: val })}
          />
          <SettingsToggleRow
            title="Fade out before pausing"
            subtitle="Smoothly fade audio out over 30 seconds before sleep timer stops"
            checked={preferences.fadeOutBeforePausing !== false}
            onChange={(val) => updatePreferences({ fadeOutBeforePausing: val })}
          />
          <SettingsToggleRow
            title="Spatial audio"
            subtitle={hwCaps?.spatialAudioEngineLabel || 'Mid/Side stereo field expansion for headphones'}
            disabled={bitPerfectMode !== 'off'}
            checked={bitPerfectMode === 'off' && Boolean(preferences.spatialAudioEnabled)}
            onChange={(val) => updatePreferences({ spatialAudioEnabled: val })}
          />
          <SettingsRow
            icon={<Sliders className="w-5 h-5" />}
            title="Equalizer"
            subtitle="Tone, seven bands and balance"
            value={
              bitPerfectMode !== 'off'
                ? 'Bypassed'
                : preferences.eqEnabled
                ? preferences.eqMode === 'dynamic'
                  ? 'Dynamic'
                  : preferences.eqPreset || 'On'
                : 'Off'
            }
            onClick={() => setSettingsSubView('equalizer')}
            showChevron
          />
        </SettingsGroup>
      </div>

      {/* Existing Transitions & Queue + Controls */}
      <div>
        <SettingsSectionTitle>Transitions &amp; queue</SettingsSectionTitle>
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
              className="w-full wc-slider bg-black/15 dark:bg-white/20 rounded-full h-1.5 cursor-pointer"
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

export const BitPerfectOutputSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, pushToast } = useWaveChord();
  const [hwCaps, setHwCaps] = useState<AudioHardwareCapabilities | null>(null);

  const loadCaps = async () => {
    if (androidAudioBridge.isNativeAndroidMedia3Available()) {
      const cap = await androidAudioBridge.getAudioHardwareCapabilities();
      if (cap) {
        setHwCaps(cap);
        return;
      }
    }
    const routesInfo = await androidAudioBridge.getAudioOutputRoutes();
    const webCap = await audioEngine.detectWebAudioCapabilities(
      routesInfo?.activeDeviceName,
      routesInfo?.activeRouteType
    );
    setHwCaps(webCap);
  };

  useEffect(() => {
    void loadCaps();
  }, []);

  const currentMode: BitPerfectMode = preferences.bitPerfectMode || 'off';

  const handleSelectMode = async (mode: BitPerfectMode) => {
    triggerHaptic('selection');
    if (mode === 'usb_direct' && hwCaps?.hasUsbDac && !hwCaps.usbDacPermissionGranted) {
      const perm = await androidAudioBridge.requestUsbDacPermission();
      if (!perm.granted) {
        if (perm.reason) pushToast(perm.reason);
        return;
      }
      await loadCaps();
    }
    await updatePreferences({ bitPerfectMode: mode });
  };

  const options: Array<{
    value: BitPerfectMode;
    title: string;
    subtitle: string;
    enabled: boolean;
  }> = [
    {
      value: 'off',
      title: 'Off',
      subtitle: 'Standard WaveChord DSP and system audio mixer',
      enabled: true,
    },
    {
      value: 'usb_direct',
      title: 'USB DAC (direct driver)',
      subtitle: hwCaps?.supportsUsbDirectDriver
        ? hwCaps.usbDacPermissionGranted
          ? `Ready (${hwCaps.usbDacName || 'USB Audio DAC'})`
          : hwCaps.usbDirectDriverReason || 'Tap to grant USB permission'
        : hwCaps?.usbDirectDriverReason || 'No compatible USB DAC connected',
      enabled: Boolean(hwCaps?.supportsUsbDirectDriver),
    },
    {
      value: 'aaudio_exclusive',
      title: 'Built-in DAC (AAudio exclusive)',
      subtitle: hwCaps?.supportsAaudioExclusive
        ? 'Low-latency exclusive hardware stream'
        : hwCaps?.aaudioExclusiveReason || 'Unavailable on this device',
      enabled: Boolean(hwCaps?.supportsAaudioExclusive),
    },
    {
      value: 'android14_usb',
      title: 'USB DAC',
      subtitle: hwCaps?.supportsAndroid14UsbBitPerfect
        ? `Android 14+ bit-perfect mixer (${hwCaps.usbDacName || 'USB DAC'})`
        : hwCaps?.android14UsbReason || 'Requires Android 14+ and compatible USB DAC',
      enabled: Boolean(hwCaps?.supportsAndroid14UsbBitPerfect),
    },
  ];

  return (
    <SettingsPageShell title="Bit-perfect output" onBack={onBack}>
      <SettingsGroup>
        {options.map((opt) => {
          const active = currentMode === opt.value;
          return (
            <SettingsRow
              key={opt.value}
              title={opt.title}
              subtitle={opt.subtitle}
              disabled={!opt.enabled}
              onClick={opt.enabled ? () => void handleSelectMode(opt.value) : undefined}
              rightElement={
                active ? <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" /> : null
              }
            />
          );
        })}
      </SettingsGroup>
      <p className="mt-2 px-1 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
        Bit-perfect output delivers unmodified audio frames straight to supported DAC hardware and
        automatically bypasses WaveChord&apos;s Equalizer, Loudness normalization, Skip silence, and
        Spatial audio while active.
      </p>
    </SettingsPageShell>
  );
};

export const AutomixPerformanceSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences } = useWaveChord();
  const current: AutomixPerformanceMode = preferences.automixPerformance || 'balanced';

  const modes: Array<{
    value: AutomixPerformanceMode;
    title: string;
    subtitle: string;
  }> = [
    {
      value: 'efficient',
      title: 'Efficient',
      subtitle: '1 thread · lowest heat and battery use · analysis may take longer',
    },
    {
      value: 'balanced',
      title: 'Balanced',
      subtitle: '2 threads · recommended balance of speed, heat and battery',
    },
    {
      value: 'performance',
      title: 'Performance',
      subtitle: '4 threads · fastest analysis · higher heat and battery use',
    },
  ];

  return (
    <SettingsPageShell title="Automix performance" onBack={onBack}>
      <SettingsGroup>
        {modes.map((m) => {
          const active = current === m.value;
          return (
            <SettingsRow
              key={m.value}
              title={m.title}
              subtitle={m.subtitle}
              onClick={() => {
                triggerHaptic('selection');
                void updatePreferences({ automixPerformance: m.value });
              }}
              rightElement={
                active ? <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" /> : null
              }
            />
          );
        })}
      </SettingsGroup>
      <p className="mt-2 px-1 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
        Higher performance analyses tracks faster, but can use more battery and make the phone warmer.
      </p>
    </SettingsPageShell>
  );
};
