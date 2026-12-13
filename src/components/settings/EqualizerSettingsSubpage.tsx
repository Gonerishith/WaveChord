import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, SlidersHorizontal, Waves } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { androidAudioBridge } from '../../lib/androidAudioBridge';
import { audioEngine } from '../../lib/audioEngine';
import {
  clampBandDb,
  detectMatchingEqPreset,
  EQ_BAND_MAX_DB,
  EQ_BAND_MIN_DB,
  EQ_PRESET_NAMES,
  EQ_PRESETS,
  EQ_SHORT_LABELS,
  formatBandGainDb,
  migrateLegacyEqBands,
} from '../../lib/audioPresets';
import { triggerHaptic } from '../../lib/haptics';
import type { AudioHardwareCapabilities } from '../../types/music';
import { GlassSegmentedControl } from '../LiquidGlass';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsRow,
  SettingsSectionTitle,
  SettingsSwitch,
} from './SettingsPrimitives';

interface SubpageProps {
  onBack: () => void;
}

const PAD_COLS = 13;
const PAD_ROWS = 9;

interface DynamicTonePadProps {
  warmth: number;
  midrange: number;
  disabled?: boolean;
  onChange: (warmth: number, midrange: number) => void;
}

const DynamicTonePad: React.FC<DynamicTonePadProps> = ({
  warmth,
  midrange,
  disabled = false,
  onChange,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const lastIntRef = useRef<string>(`${Math.round(warmth)}:${Math.round(midrange)}`);

  const updateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = padRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      const padInset = 18;
      const innerW = Math.max(1, rect.width - padInset * 2);
      const innerH = Math.max(1, rect.height - padInset * 2);

      const normX = Math.max(0, Math.min(1, (clientX - rect.left - padInset) / innerW));
      const normY = Math.max(0, Math.min(1, (clientY - rect.top - padInset) / innerH));

      const nextWarmth = Math.round((normX * 2 - 1) * 10);
      const nextMid = Math.round((1 - normY * 2) * 10);
      const key = `${nextWarmth}:${nextMid}`;
      if (key !== lastIntRef.current) {
        lastIntRef.current = key;
        triggerHaptic('selection');
        onChange(nextWarmth, nextMid);
      }
    },
    [onChange]
  );

  const thumbLeftPct = ((warmth + 10) / 20) * 82 + 9;
  const thumbTopPct = ((10 - midrange) / 20) * 80 + 10;

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Dynamic Tone 2D Equalizer Pad"
      tabIndex={disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (disabled) return;
        let nw = warmth;
        let nm = midrange;
        if (e.key === 'ArrowLeft') nw = Math.max(-10, warmth - 1);
        else if (e.key === 'ArrowRight') nw = Math.min(10, warmth + 1);
        else if (e.key === 'ArrowUp') nm = Math.min(10, midrange + 1);
        else if (e.key === 'ArrowDown') nm = Math.max(-10, midrange - 1);
        else return;
        e.preventDefault();
        triggerHaptic('selection');
        onChange(nw, nm);
      }}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (disabled || (e.buttons & 1) === 0) return;
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      className={`relative w-full h-[216px] select-none touch-none px-4 py-4 flex flex-col justify-between ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      {/* 13x9 Dot Matrix Grid */}
      {Array.from({ length: PAD_ROWS }).map((_, r) => (
        <div key={r} className="flex items-center justify-between px-1">
          {Array.from({ length: PAD_COLS }).map((__, c) => {
            const isCenterAxis = c === Math.floor(PAD_COLS / 2) || r === Math.floor(PAD_ROWS / 2);
            return (
              <span
                key={c}
                className={`rounded-full transition-colors ${
                  isCenterAxis
                    ? 'w-[4px] h-[4px] bg-zinc-500/45 dark:bg-white/25'
                    : 'w-[3px] h-[3px] bg-zinc-400/35 dark:bg-white/15'
                }`}
              />
            );
          })}
        </div>
      ))}

      {/* Draggable Circular Thumb */}
      <div
        aria-hidden="true"
        style={{
          left: `${thumbLeftPct}%`,
          top: `${thumbTopPct}%`,
        }}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-zinc-950/90 dark:bg-zinc-950/95 border border-black/15 dark:border-white/25 shadow-[0_6px_18px_rgba(0,0,0,0.38)] backdrop-blur-md transition-[left,top] duration-75 ease-out pointer-events-none"
      />
    </div>
  );
};

interface VerticalBandSliderProps {
  label: string;
  gainDb: number;
  disabled?: boolean;
  onChange: (nextDb: number) => void;
}

const VerticalBandSlider: React.FC<VerticalBandSliderProps> = ({
  label,
  gainDb,
  disabled = false,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastStepRef = useRef<number>(gainDb);

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const rawDb = EQ_BAND_MIN_DB + ratio * (EQ_BAND_MAX_DB - EQ_BAND_MIN_DB);
      const snapped = clampBandDb(rawDb);
      if (snapped !== lastStepRef.current) {
        lastStepRef.current = snapped;
        triggerHaptic('selection');
        onChange(snapped);
      }
    },
    [onChange]
  );

  // Normalized 0..1 from bottom (-12) to top (+12)
  const normPos = (clampBandDb(gainDb) - EQ_BAND_MIN_DB) / (EQ_BAND_MAX_DB - EQ_BAND_MIN_DB);
  const fillBottomPct = Math.min(0.5, normPos) * 100;
  const fillHeightPct = Math.abs(normPos - 0.5) * 100;

  return (
    <div className="flex flex-col items-center gap-2.5 select-none">
      <span className="text-[11.5px] font-mono font-medium text-zinc-700 dark:text-zinc-300 tabular-nums h-4">
        {formatBandGainDb(gainDb)}
      </span>

      <div
        ref={trackRef}
        role="slider"
        aria-label={`${label} Hz equalizer band`}
        aria-valuemin={EQ_BAND_MIN_DB}
        aria-valuemax={EQ_BAND_MAX_DB}
        aria-valuenow={gainDb}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(clampBandDb(gainDb + 0.5));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(clampBandDb(gainDb - 0.5));
          }
        }}
        onDoubleClick={() => {
          if (!disabled) {
            triggerHaptic('selection');
            onChange(0);
          }
        }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (disabled || (e.buttons & 1) === 0) return;
          updateFromClientY(e.clientY);
        }}
        className={`relative w-8 h-[168px] flex items-center justify-center touch-none ${
          disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        {/* Rail */}
        <div className="relative w-[5px] h-full rounded-full bg-zinc-300/75 dark:bg-white/16 overflow-hidden">
          {/* Center 0 dB marker */}
          <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-zinc-500/40 dark:bg-white/30" />
          {/* Active gain fill from 0 dB */}
          <div
            style={{
              bottom: `${fillBottomPct}%`,
              height: `${fillHeightPct}%`,
            }}
            className="absolute inset-x-0 wc-accent-bg opacity-90 rounded-full"
          />
        </div>

        {/* Circular Thumb */}
        <div
          aria-hidden="true"
          style={{ bottom: `calc(${normPos * 100}% - 10px)` }}
          className="absolute w-5 h-5 rounded-full bg-zinc-950 dark:bg-white border-2 border-white dark:border-zinc-900 shadow-[0_2px_8px_rgba(0,0,0,0.35)] pointer-events-none"
        />
      </div>

      <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 tabular-nums">
        {label}
      </span>
    </div>
  );
};

export const EqualizerSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, setSettingsSubView, pushToast } = useWaveChord();
  const [hwCaps, setHwCaps] = useState<AudioHardwareCapabilities | null>(null);

  useEffect(() => {
    let active = true;
    const loadCaps = async () => {
      if (androidAudioBridge.isNativeAndroidMedia3Available()) {
        const cap = await androidAudioBridge.getAudioHardwareCapabilities();
        if (active && cap) {
          setHwCaps(cap);
          return;
        }
      }
      const webCap = await audioEngine.detectWebAudioCapabilities();
      if (active) setHwCaps(webCap);
    };
    void loadCaps();
    return () => {
      active = false;
    };
  }, []);

  const bitPerfectActive = (preferences.bitPerfectMode || 'off') !== 'off';
  const eqMode = preferences.eqMode === 'dynamic' ? 'dynamic' : 'manual';
  const eqBands = useMemo(() => migrateLegacyEqBands(preferences.eqBands), [preferences.eqBands]);
  const warmth = preferences.dynamicToneWarmth ?? 0;
  const midrange = preferences.dynamicToneMidrange ?? 0;
  const spread = preferences.dynamicToneSpread === 'focused' ? 'focused' : 'broad';
  const balance = preferences.stereoBalance ?? 0;

  const handleOpenSystemEqualizer = async () => {
    const res = await androidAudioBridge.openSystemEqualizer();
    if (!res.opened) {
      pushToast(res.reason || 'System equalizer is unavailable on this device.');
    }
  };

  const resetAllBands = () => {
    triggerHaptic('selection');
    void updatePreferences({
      eqPreset: 'Flat',
      eqBands: [0, 0, 0, 0, 0, 0, 0],
      bassBoost: 0,
    });
  };

  return (
    <SettingsPageShell
      title="Equalizer"
      subtitle="Shapes the sound inside WaveChord, before it reaches the system."
      onBack={onBack}
      childrenSpacingClassName="space-y-5"
    >
      {/* Master Equalizer Switch + Bit-Perfect Bypass Notice */}
      <SettingsGroup>
        <div className="w-full flex items-center justify-between gap-3.5 px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
              Enable equalizer
            </p>
            {bitPerfectActive && (
              <p className="mt-0.5 text-[12px] text-amber-600 dark:text-amber-400 leading-snug">
                Bypassed while Bit-perfect output is active
              </p>
            )}
          </div>
          <SettingsSwitch
            checked={preferences.eqEnabled}
            onChange={(val) => updatePreferences({ eqEnabled: val })}
            label="Enable equalizer"
          />
        </div>
      </SettingsGroup>

      {/* Dynamic / Manual Segmented Toggle */}
      <GlassSegmentedControl<'dynamic' | 'manual'>
        value={eqMode}
        onChange={(nextMode) => updatePreferences({ eqMode: nextMode })}
        ariaLabel="Equalizer mode"
        options={[
          { value: 'dynamic', label: 'Dynamic' },
          { value: 'manual', label: 'Manual' },
        ]}
      />

      {eqMode === 'dynamic' ? (
        <div>
          <SettingsSectionTitle>TONE</SettingsSectionTitle>
          <SettingsGroup>
            <DynamicTonePad
              warmth={warmth}
              midrange={midrange}
              disabled={bitPerfectActive}
              onChange={(nextWarmth, nextMid) =>
                updatePreferences({
                  eqEnabled: true,
                  dynamicToneWarmth: nextWarmth,
                  dynamicToneMidrange: nextMid,
                })
              }
            />

            {/* Numeric warmth & midrange readouts */}
            <div className="px-4 py-3 flex items-center justify-center gap-7 text-[14px] font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
              <div className="flex items-center gap-2" title="Warmth to Brightness tilt">
                <Waves className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                <span>{warmth > 0 ? `+${warmth}` : warmth}</span>
              </div>
              <div className="flex items-center gap-2" title="Midrange Scoop to Forward">
                <SlidersHorizontal className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                <span>{midrange > 0 ? `+${midrange}` : midrange}</span>
              </div>
              {(warmth !== 0 || midrange !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    void updatePreferences({ dynamicToneWarmth: 0, dynamicToneMidrange: 0 });
                  }}
                  className="text-[12px] font-sans font-semibold text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition-colors"
                >
                  Reset
                </button>
              )}
            </div>

            <SettingsRow
              title="Broad"
              onClick={() => {
                triggerHaptic('selection');
                void updatePreferences({ dynamicToneSpread: 'broad' });
              }}
              rightElement={
                spread === 'broad' ? (
                  <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" />
                ) : null
              }
            />
            <SettingsRow
              title="Focused"
              onClick={() => {
                triggerHaptic('selection');
                void updatePreferences({ dynamicToneSpread: 'focused' });
              }}
              rightElement={
                spread === 'focused' ? (
                  <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" />
                ) : null
              }
            />
          </SettingsGroup>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Drag left for a warmer sound and right for a brighter one; down scoops the middle, up
            brings it forward. Broad moves wide stretches of the spectrum at once.
          </p>
        </div>
      ) : (
        <>
          <SettingsGroup>
            <SettingsRow
              title="Preset"
              value={preferences.eqPreset || 'Flat'}
              onClick={() => setSettingsSubView('equalizerPreset')}
              showChevron
            />
          </SettingsGroup>

          <div>
            <SettingsSectionTitle>BANDS</SettingsSectionTitle>
            <SettingsGroup>
              <div className="px-3.5 pt-4 pb-3">
                <div className="grid grid-cols-7 gap-1 sm:gap-2">
                  {EQ_SHORT_LABELS.map((shortLabel, idx) => (
                    <VerticalBandSlider
                      key={shortLabel}
                      label={shortLabel}
                      gainDb={eqBands[idx] ?? 0}
                      disabled={bitPerfectActive}
                      onChange={(nextDb) => {
                        const updated = [...eqBands];
                        updated[idx] = nextDb;
                        void updatePreferences({
                          eqEnabled: true,
                          eqMode: 'manual',
                          eqPreset: detectMatchingEqPreset(updated),
                          eqBands: updated,
                        });
                      }}
                    />
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={resetAllBands}
                disabled={bitPerfectActive}
                className="w-full py-3.5 text-center text-[15px] font-medium text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors disabled:opacity-45"
              >
                Reset all bands
              </button>
            </SettingsGroup>
          </div>
        </>
      )}

      {/* Shared BALANCE Section */}
      <div>
        <SettingsSectionTitle>BALANCE</SettingsSectionTitle>
        <SettingsGroup>
          <div className="px-4 py-4 space-y-2.5">
            <div className="flex items-center justify-between text-[14px]">
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">L</span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  void updatePreferences({ stereoBalance: 0 });
                }}
                title="Tap to center balance"
                className="font-mono font-medium text-zinc-700 dark:text-zinc-300 tabular-nums hover:text-zinc-950 dark:hover:text-white transition-colors"
              >
                {balance > 0.005 ? `+${balance.toFixed(2)}` : balance < -0.005 ? balance.toFixed(2) : '0.00'}
              </button>
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">R</span>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={balance}
              disabled={bitPerfectActive}
              aria-label="Stereo L/R balance"
              onChange={(e) => {
                const raw = Number(e.target.value);
                const snapped = Math.abs(raw) < 0.03 ? 0 : Math.round(raw * 100) / 100;
                void updatePreferences({ eqEnabled: true, stereoBalance: snapped });
              }}
              className="w-full wc-slider bg-black/15 dark:bg-white/20 rounded-full h-1.5 cursor-pointer disabled:opacity-45"
            />
          </div>
        </SettingsGroup>
        <p className="mt-2 px-1 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Shifts the sound towards one ear by quietening the other.
        </p>
      </div>

      {/* System Equalizer Panel Launcher */}
      <div>
        <SettingsGroup>
          <SettingsRow
            icon={
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <line x1="4" y1="8" x2="4" y2="16" />
                <line x1="8" y1="5" x2="8" y2="19" />
                <line x1="12" y1="3" x2="12" y2="21" />
                <line x1="16" y1="6" x2="16" y2="18" />
                <line x1="20" y1="9" x2="20" y2="15" />
              </svg>
            }
            title="System equalizer"
            subtitle={
              hwCaps && !hwCaps.systemEqualizerAvailable
                ? hwCaps.systemEqualizerReason || "Your device's own panel is unavailable here"
                : "Your device's own panel"
            }
            disabled={!hwCaps?.systemEqualizerAvailable}
            onClick={hwCaps?.systemEqualizerAvailable ? handleOpenSystemEqualizer : undefined}
            showChevron
          />
        </SettingsGroup>
        <p className="mt-2 px-1 text-[12.5px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Runs after WaveChord&apos;s, on the whole audio session. Using both applies both.
        </p>
      </div>
    </SettingsPageShell>
  );
};

export const EqualizerPresetSubpage: React.FC<SubpageProps> = ({ onBack }) => {
  const { preferences, applyEqPreset, updatePreferences } = useWaveChord();
  const currentPreset = preferences.eqPreset || 'Flat';

  const handleSelectPreset = async (presetName: string) => {
    triggerHaptic('selection');
    if (presetName === 'Custom') {
      await updatePreferences({
        eqEnabled: true,
        eqMode: 'manual',
        eqPreset: 'Custom',
      });
    } else if (EQ_PRESETS[presetName]) {
      await applyEqPreset(presetName);
      await updatePreferences({ eqMode: 'manual' });
    }
    onBack();
  };

  return (
    <SettingsPageShell title="Preset" onBack={onBack}>
      <SettingsGroup>
        {EQ_PRESET_NAMES.map((presetName) => {
          const active = currentPreset === presetName;
          return (
            <SettingsRow
              key={presetName}
              title={presetName}
              onClick={() => void handleSelectPreset(presetName)}
              rightElement={
                active ? (
                  <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0" />
                ) : null
              }
            />
          );
        })}
      </SettingsGroup>
    </SettingsPageShell>
  );
};
