import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { AppIcon, type AppIconName } from './AppIcon';
import { EQ_LABELS, EQ_PRESETS, audioEngine } from '../lib/audioEngine';
import { androidAudioBridge } from '../lib/androidAudioBridge';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import type { AtmosphericPalette } from '../lib/blending';
import type { AudioOutputRoute, AudioRouteType, CastPromptResult } from '../hooks/useAudioOutputDevice';
import type { AudioStreamInfo, Track, UserPreferences } from '../types/music';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS = [null, 5, 10, 15, 30, 45, 60, 90];

export function mapRouteTypeToIcon(routeType: AudioRouteType): AppIconName {
  switch (routeType) {
    case 'bluetooth-earbuds':
    case 'neckband':
      return 'earbuds';
    case 'bluetooth-headphones':
      return 'headphones';
    case 'wired-headphones':
      return 'wired-earphones';
    case 'cast':
      return 'cast';
    case 'external-speaker':
      return 'external-speaker';
    case 'phone-speaker':
    default:
      return 'phone-device';
  }
}

export function mapRouteTypeToTriggerIcon(routeType: AudioRouteType): AppIconName {
  switch (routeType) {
    case 'bluetooth-earbuds':
    case 'neckband':
      return 'earbuds';
    case 'bluetooth-headphones':
      return 'headphones';
    case 'wired-headphones':
      return 'wired-earphones';
    case 'cast':
      return 'cast';
    case 'external-speaker':
      return 'external-speaker';
    case 'phone-speaker':
    default:
      return 'audio-output';
  }
}

function formatKhz(sampleRateHz?: number): string {
  const hz = sampleRateHz && sampleRateHz > 0 ? sampleRateHz : 44100;
  return `${(hz / 1000).toFixed(1).replace(/\.0$/, '')} kHz`;
}

export interface AudioOutputSheetProps {
  isOpen: boolean;
  onClose: () => void;
  atmosphere: AtmosphericPalette;
  currentTrack: Track;
  activeAudioInfo: AudioStreamInfo | null;
  volume: number;
  muted: boolean;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  playbackSpeed: number;
  setPlaybackSpeed: (speed: number) => void;
  sleepTimerMinutes: number | null;
  setSleepTimer: (minutes: number | null) => void;
  preferences: UserPreferences;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
  applyEqPreset: (preset: string) => void;
  routes: AudioOutputRoute[];
  activeRouteType: AudioRouteType;
  deviceName: string | null;
  localDeviceLabel: string;
  canSelectOutput: boolean;
  isCastActive: boolean;
  castDeviceName: string | null;
  engineSampleRateHz: number;
  selectOutput: () => Promise<void>;
  selectRoute: (routeId: string) => Promise<boolean>;
  promptCast: () => Promise<CastPromptResult>;
}

export const AudioOutputSheet: React.FC<AudioOutputSheetProps> = ({
  isOpen,
  onClose,
  atmosphere,
  currentTrack,
  activeAudioInfo,
  volume,
  muted,
  setVolume,
  toggleMute,
  playbackSpeed,
  setPlaybackSpeed,
  sleepTimerMinutes,
  setSleepTimer,
  preferences,
  updatePreferences,
  applyEqPreset,
  routes,
  activeRouteType,
  deviceName,
  localDeviceLabel,
  canSelectOutput,
  isCastActive,
  castDeviceName,
  engineSampleRateHz,
  selectOutput,
  selectRoute,
  promptCast,
}) => {
  const [view, setView] = useState<'main' | 'pipeline'>('main');
  const [castNotice, setCastNotice] = useState<string | null>(null);
  const [switchingRouteId, setSwitchingRouteId] = useState<string | null>(null);
  const dragControls = useDragControls();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  // Reset back to main Audio output view whenever sheet closes
  useEffect(() => {
    if (!isOpen) {
      const id = window.setTimeout(() => {
        setView('main');
        setCastNotice(null);
      }, 220);
      return () => window.clearTimeout(id);
    }
  }, [isOpen]);

  const effectiveVolume = muted ? 0 : Math.max(0, Math.min(1, volume));
  const volumePct = Math.round(effectiveVolume * 100);

  const volumeIconName: AppIconName =
    effectiveVolume <= 0.005 ? 'mute' : effectiveVolume < 0.45 ? 'volume-low' : 'volume';

  const pipelineSummary = useMemo(() => {
    const rateLabel = formatKhz(activeAudioInfo?.sampleRateHz || engineSampleRateHz);
    if (activeAudioInfo?.isLossless) {
      const bitDepth = activeAudioInfo.bitDepth || 24;
      return `${bitDepth}-bit lossless · ${rateLabel}`;
    }
    if (activeAudioInfo && activeAudioInfo.codec !== 'UNKNOWN') {
      const bitDepth = activeAudioInfo.bitDepth || 16;
      return `${bitDepth}-bit ${activeAudioInfo.codec.toLowerCase()} · ${rateLabel}`;
    }
    if (currentTrack.provider === 'youtube' && currentTrack.capabilities.requiresVisibleVideo) {
      return `16-bit fallback · ${rateLabel}`;
    }
    return `16-bit fallback · ${rateLabel}`;
  }, [activeAudioInfo, engineSampleRateHz, currentTrack.provider, currentTrack.capabilities.requiresVisibleVideo]);

  const engineModeLabel = useMemo(() => {
    if (androidAudioBridge.isNativeAndroidMedia3Available()) {
      return 'Android Media3 ExoPlayer';
    }
    if (currentTrack.provider === 'youtube' && currentTrack.capabilities.requiresVisibleVideo) {
      return 'YouTube Media Frame';
    }
    if (audioEngine.isWebAudioActive()) {
      return 'Web Audio 32-bit Float DSP';
    }
    return 'Direct HTMLAudio Stream';
  }, [currentTrack.provider, currentTrack.capabilities.requiresVisibleVideo]);

  const activeDisplayName = deviceName || localDeviceLabel;

  const handleSelectRoute = async (route: AudioOutputRoute) => {
    if (route.isActive) return;
    triggerHaptic('selection');
    setSwitchingRouteId(route.id);
    const switched = await selectRoute(route.id);
    setSwitchingRouteId(null);
    if (!switched && canSelectOutput) {
      await selectOutput();
    }
  };

  const handleCastClick = async () => {
    setCastNotice(null);
    const res = await promptCast();
    if (!res.ok && res.reason && res.reason !== 'cancelled') {
      setCastNotice(res.reason);
    }
  };

  const isDarkTheme =
    preferences.theme === 'dark' ||
    preferences.theme === 'amoled' ||
    (preferences.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="audio-output-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.08 : 0.2 }}
          className="fixed inset-0 z-50 bg-black/32 dark:bg-black/42 backdrop-blur-[5px] flex items-end justify-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            key="audio-output-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Audio output"
            initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', damping: 33, stiffness: 370, mass: 0.85 }
            }
            drag={reduceMotion ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 320 }}
            dragElastic={{ top: 0.04, bottom: 0.35 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 420) {
                onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] max-h-[82vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] border-t sm:border border-black/[0.08] dark:border-white/[0.13] backdrop-blur-2xl saturate-150 overflow-hidden wc-liquid-rim shadow-[0_-18px_48px_rgba(9,9,11,0.16),inset_0_1px_0.5px_rgba(255,255,255,0.9)] dark:shadow-[0_-18px_48px_rgba(0,0,0,0.56),inset_0_1px_0.5px_rgba(255,255,255,0.22)] will-change-transform text-zinc-950 dark:text-white"
            style={
              isDarkTheme
                ? {
                    backgroundColor: 'rgba(10, 10, 11, 0.66)',
                    backgroundImage: [
                      'radial-gradient(125% 110% at 12% 0%, rgba(255, 255, 255, 0.08) 0%, transparent 56%)',
                      `linear-gradient(180deg, ${atmosphere.midRgba(0.3)} 0%, ${atmosphere.deepRgba(0.54)} 48%, rgba(6, 6, 7, 0.84) 100%)`,
                    ].join(', '),
                  }
                : {
                    backgroundColor: 'rgba(250, 250, 252, 0.86)',
                    backgroundImage: [
                      `radial-gradient(125% 105% at 14% 0%, ${atmosphere.midRgba(0.1)} 0%, transparent 58%)`,
                      'linear-gradient(180deg, rgba(255, 255, 255, 0.92) 0%, rgba(244, 244, 248, 0.88) 100%)',
                    ].join(', '),
                  }
            }
          >
            {/* Top Grab Handle Area (swipe down to dismiss) */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="pt-3 pb-2.5 px-5 flex justify-center cursor-grab active:cursor-grabbing shrink-0 touch-none"
            >
              <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/35" />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pb-7 pb-safe">
              {view === 'main' ? (
                <div className="space-y-3">
                  {/* Bold Clean Header */}
                  <div
                    onPointerDown={(e) => dragControls.start(e)}
                    className="flex items-center justify-between pb-1 touch-none"
                  >
                    <h2 className="font-display text-[18px] font-bold tracking-tight text-zinc-950 dark:text-white">
                      Audio output
                    </h2>
                    {canSelectOutput && (
                      <button
                        type="button"
                        onClick={selectOutput}
                        className="text-[12.5px] font-semibold text-zinc-600 hover:text-zinc-950 dark:text-white/65 dark:hover:text-white transition-colors px-2 py-1 -mr-2"
                      >
                        Choose
                      </button>
                    )}
                  </div>

                  {/* 1. Dynamic Connected Output Device Rows */}
                  <div className="space-y-2.5">
                    {routes.map((route) => {
                      const rowIcon = mapRouteTypeToIcon(route.routeType);
                      const isBusy = switchingRouteId === route.id;
                      return (
                        <button
                          key={route.id}
                          type="button"
                          onClick={() => handleSelectRoute(route)}
                          className={`w-full rounded-[18px] px-4 py-3.5 flex items-center justify-between gap-3.5 text-left border transition-colors ${
                            route.isActive
                              ? 'bg-black/[0.06] border-black/[0.1] dark:bg-white/[0.11] dark:border-white/[0.13]'
                              : 'bg-black/[0.035] hover:bg-black/[0.06] border-black/[0.06] dark:bg-white/[0.07] dark:hover:bg-white/[0.1] dark:border-white/[0.08]'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0 flex-1">
                            <div className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.11] flex items-center justify-center text-zinc-900 dark:text-white shrink-0">
                              <AppIcon name={rowIcon} className="w-[19px] h-[19px]" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[15px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                                {route.name}
                              </p>
                              <p className="text-[12.5px] text-zinc-600 dark:text-white/55 truncate mt-0.5 leading-tight">
                                {isBusy ? 'Switching route…' : route.subtitle}
                              </p>
                            </div>
                          </div>
                          {route.isActive && (
                            <AppIcon name="check" className="w-[18px] h-[18px] text-zinc-950 dark:text-white shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* 2. Cast Row */}
                  <div>
                    <button
                      type="button"
                      onClick={handleCastClick}
                      className={`w-full rounded-[18px] px-4 py-3.5 flex items-center justify-between gap-3.5 text-left border transition-colors ${
                        isCastActive
                          ? 'bg-black/[0.06] border-black/[0.1] dark:bg-white/[0.11] dark:border-white/[0.13]'
                          : 'bg-black/[0.035] hover:bg-black/[0.06] border-black/[0.06] dark:bg-white/[0.075] dark:hover:bg-white/[0.11] dark:border-white/[0.085]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.11] flex items-center justify-center text-zinc-900 dark:text-white shrink-0">
                          <AppIcon name="cast" className="w-[19px] h-[19px]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[15px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                            {isCastActive && castDeviceName ? castDeviceName : 'Cast'}
                          </p>
                          <p className="text-[12.5px] text-zinc-600 dark:text-white/55 truncate mt-0.5 leading-tight">
                            {isCastActive
                              ? 'Playing here · Tap to manage Cast'
                              : 'Chromecast and Google Cast speakers'}
                          </p>
                        </div>
                      </div>
                      {isCastActive ? (
                        <AppIcon name="check" className="w-[18px] h-[18px] text-zinc-950 dark:text-white shrink-0" />
                      ) : (
                        <AppIcon name="forward" className="w-4 h-4 text-zinc-400 dark:text-white/45 shrink-0" />
                      )}
                    </button>
                    {castNotice && (
                      <p className="px-2 pt-1.5 text-[11.5px] text-zinc-600 dark:text-white/60 leading-snug">
                        {castNotice}
                      </p>
                    )}
                  </div>

                  {/* 3. Volume Control Card Row */}
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="w-full rounded-[18px] bg-black/[0.035] dark:bg-white/[0.075] border border-black/[0.06] dark:border-white/[0.085] px-4 py-3 flex items-center gap-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        toggleMute();
                      }}
                      aria-label={muted ? 'Unmute' : 'Mute'}
                      className="w-9 h-9 flex items-center justify-center text-zinc-700 hover:text-zinc-950 dark:text-white/85 dark:hover:text-white transition-colors shrink-0"
                    >
                      <AppIcon name={volumeIconName} className="w-5 h-5" />
                    </button>
                    <div className="relative flex-1 h-9 flex items-center touch-none">
                      <div className="w-full h-[7px] rounded-full bg-black/15 dark:bg-white/22 overflow-hidden pointer-events-none">
                        <div
                          className="h-full rounded-full bg-zinc-900 dark:bg-white transition-[width] duration-75 ease-out"
                          style={{ width: `${volumePct}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={effectiveVolume}
                        onChange={(e) => setVolume(Number(e.target.value))}
                        aria-label="Output volume"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* 4. Audio Pipeline Card Row */}
                  <button
                    type="button"
                    onClick={() => setView('pipeline')}
                    className="w-full rounded-[18px] bg-black/[0.035] hover:bg-black/[0.06] dark:bg-white/[0.075] dark:hover:bg-white/[0.11] border border-black/[0.06] dark:border-white/[0.085] px-4 py-3.5 flex items-center justify-between gap-3.5 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.11] flex items-center justify-center text-zinc-900 dark:text-white shrink-0">
                        <AppIcon name="audio-pipeline" className="w-[19px] h-[19px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                          Audio Pipeline
                        </p>
                        <p className="text-[12.5px] text-zinc-600 dark:text-white/55 truncate mt-0.5 leading-tight">
                          {pipelineSummary}
                        </p>
                      </div>
                    </div>
                    <AppIcon name="forward" className="w-4 h-4 text-zinc-400 dark:text-white/45 shrink-0" />
                  </button>
                </div>
              ) : (
                /* ================================================================ */
                /* EXPANDED AUDIO PIPELINE & DSP TUNING VIEW                         */
                /* ================================================================ */
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <button
                      type="button"
                      onClick={() => setView('main')}
                      className="inline-flex items-center gap-1.5 text-[16px] font-bold text-zinc-950 hover:text-zinc-700 dark:text-white dark:hover:text-white/85 transition-colors -ml-1 py-1 pr-2"
                    >
                      <AppIcon name="back" className="w-4 h-4 text-zinc-700 dark:text-white/75" />
                      <span>Audio Pipeline</span>
                    </button>
                    <span className="text-[11.5px] font-mono text-zinc-500 dark:text-white/55">
                      {formatKhz(activeAudioInfo?.sampleRateHz || engineSampleRateHz)}
                    </span>
                  </div>

                  {/* Pipeline Technical Telemetry Card */}
                  <div className="rounded-[18px] bg-black/[0.035] dark:bg-white/[0.075] border border-black/[0.06] dark:border-white/[0.085] divide-y divide-black/[0.06] dark:divide-white/[0.07] px-4">
                    <div className="py-3 flex items-center justify-between gap-3">
                      <span className="text-[13px] text-zinc-600 dark:text-white/60">Output Route</span>
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-950 dark:text-white truncate max-w-[60%]">
                        <AppIcon name={mapRouteTypeToIcon(activeRouteType)} className="w-3.5 h-3.5 text-zinc-700 dark:text-white/75 shrink-0" />
                        <span className="truncate">{activeDisplayName}</span>
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <span className="text-[13px] text-zinc-600 dark:text-white/60">Codec & Bit Depth</span>
                      <span className="text-[13px] font-mono text-zinc-950 dark:text-white">
                        {activeAudioInfo?.codec && activeAudioInfo.codec !== 'UNKNOWN'
                          ? `${activeAudioInfo.codec}${activeAudioInfo.bitDepth ? ` · ${activeAudioInfo.bitDepth}-bit` : ' · 16-bit'}`
                          : 'AAC / Stream · 16-bit'}
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <span className="text-[13px] text-zinc-600 dark:text-white/60">Stream Rate</span>
                      <span className="text-[13px] font-mono text-zinc-950 dark:text-white">
                        {activeAudioInfo?.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps · ` : ''}
                        {formatKhz(activeAudioInfo?.sampleRateHz || engineSampleRateHz)}
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <span className="text-[13px] text-zinc-600 dark:text-white/60">Processing Stage</span>
                      <span className="text-[13px] font-medium text-zinc-950 dark:text-white text-right">
                        {engineModeLabel}
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-3">
                      <span className="text-[13px] text-zinc-600 dark:text-white/60">Crossfade</span>
                      <span className="text-[13px] font-mono text-zinc-950 dark:text-white">
                        {preferences.crossfadeSeconds > 0 ? `${preferences.crossfadeSeconds}s` : 'Off'}
                      </span>
                    </div>
                  </div>

                  {/* Speed & Sleep Timer Row */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {currentTrack.capabilities.supportsPlaybackSpeed && (
                      <label className="rounded-[16px] bg-black/[0.035] dark:bg-white/[0.075] border border-black/[0.06] dark:border-white/[0.085] px-3.5 py-2.5 flex items-center justify-between text-[13px] text-zinc-700 dark:text-white/80">
                        <span>Speed</span>
                        <select
                          value={playbackSpeed}
                          onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                          aria-label="Playback speed"
                          className="bg-transparent font-mono text-zinc-950 dark:text-white font-semibold focus:outline-none text-right"
                        >
                          {SPEEDS.map((s) => (
                            <option key={s} value={s} className="bg-white text-zinc-950 dark:bg-zinc-900 dark:text-white">
                              {s}x
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label
                      className={`rounded-[16px] bg-black/[0.035] dark:bg-white/[0.075] border border-black/[0.06] dark:border-white/[0.085] px-3.5 py-2.5 flex items-center justify-between text-[13px] text-zinc-700 dark:text-white/80 ${
                        !currentTrack.capabilities.supportsPlaybackSpeed ? 'col-span-2' : ''
                      }`}
                    >
                      <span>Sleep Timer</span>
                      <select
                        value={sleepTimerMinutes ?? ''}
                        onChange={(e) => setSleepTimer(e.target.value ? Number(e.target.value) : null)}
                        aria-label="Sleep timer"
                        className="bg-transparent font-mono text-zinc-950 dark:text-white font-semibold focus:outline-none text-right"
                      >
                        {SLEEP_OPTIONS.map((m) => (
                          <option key={String(m)} value={m ?? ''} className="bg-white text-zinc-950 dark:bg-zinc-900 dark:text-white">
                            {m ? `${m}m` : 'Off'}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* 5-Band Equalizer (where stream supports DSP) */}
                  {currentTrack.capabilities.supportsEqualizer ? (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="rounded-[18px] bg-black/[0.035] dark:bg-white/[0.075] border border-black/[0.06] dark:border-white/[0.085] p-4 space-y-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[14px] font-semibold text-zinc-950 dark:text-white">5-Band Equalizer</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={preferences.eqEnabled}
                          aria-label="Toggle 5-Band Equalizer"
                          onClick={() => {
                            triggerHaptic('selection');
                            updatePreferences({ eqEnabled: !preferences.eqEnabled });
                          }}
                          className={`relative inline-flex h-[28px] w-[48px] items-center rounded-full transition-colors ${
                            preferences.eqEnabled ? 'bg-[#1ed760]' : 'bg-zinc-300 dark:bg-white/22'
                          }`}
                        >
                          <span
                            className={`inline-block h-[22px] w-[22px] rounded-full bg-white shadow transition-transform ${
                              preferences.eqEnabled ? 'translate-x-[23px]' : 'translate-x-[3px]'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {Object.keys(EQ_PRESETS).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => applyEqPreset(preset)}
                            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                              preferences.eqPreset === preset
                                ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                                : 'bg-black/[0.06] text-zinc-700 hover:text-zinc-950 dark:bg-white/10 dark:text-white/75 dark:hover:text-white'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>

                      {preferences.eqEnabled && (
                        <div className="space-y-2.5 pt-1">
                          {EQ_LABELS.map((label, idx) => (
                            <div key={label} className="grid grid-cols-12 items-center gap-2.5">
                              <span className="col-span-3 text-[11px] font-mono text-zinc-600 dark:text-white/65">
                                {label}
                              </span>
                              <input
                                type="range"
                                min={-12}
                                max={12}
                                step={1}
                                value={preferences.eqBands[idx] || 0}
                                onChange={(e) => {
                                  const next = [...preferences.eqBands];
                                  next[idx] = Number(e.target.value);
                                  updatePreferences({ eqEnabled: true, eqPreset: 'Custom', eqBands: next });
                                }}
                                aria-label={`${label} band gain`}
                                className="col-span-7 wc-slider bg-black/15 dark:bg-white/20 rounded-full h-1"
                              />
                              <span className="col-span-2 text-right text-[11px] font-mono tabular-nums text-zinc-800 dark:text-white/80">
                                {preferences.eqBands[idx] > 0
                                  ? `+${preferences.eqBands[idx]}`
                                  : preferences.eqBands[idx]}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[12px] text-zinc-600 dark:text-white/55 px-1 leading-relaxed">
                      Audio DSP equalizer applies to Audius, Jamendo, WebDAV, and local audio files. {activeAudioInfo?.sourceName || 'YouTube'} streams play directly through the active provider route.
                    </p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
