import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  Cloud,
  FileText,
  HardDrive,
  Info,
  Layers,
  LogIn,
  LogOut,
  Moon,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { EQ_LABELS, EQ_PRESETS } from '../lib/audioEngine';
import type {
  AccentKey,
  AudioQualityPreference,
  GlassIntensity,
  LyricsProviderId,
  ThemeMode,
} from '../types/music';
import {
  DEFAULT_LYRICS_PROVIDER_ORDER,
  LYRICS_PROVIDER_CATALOG,
  normalizeLyricsProviderOrder,
} from '../lib/lyricsProviders';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SettingsAudioSources } from '../components/SettingsAudioSources';

const ACCENT_OPTIONS: { id: AccentKey; label: string; swatch: string }[] = [
  { id: 'amber', label: 'Warm Amber', swatch: '#f59e0b' },
  { id: 'crimson', label: 'Studio Crimson', swatch: '#f43f5e' },
  { id: 'cobalt', label: 'Cobalt Blue', swatch: '#3b82f6' },
  { id: 'emerald', label: 'Emerald', swatch: '#10b981' },
  { id: 'violet', label: 'Ultraviolet', swatch: '#8b5cf6' },
];

const GLASS_OPTIONS: { id: GlassIntensity; label: string }[] = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'rich', label: 'Rich' },
];

const ALL_LANGUAGES = [
  'Telugu',
  'Hindi',
  'Tamil',
  'Malayalam',
  'Kannada',
  'English',
  'Punjabi',
  'Korean',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const PillSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
      checked ? 'bg-amber-500' : 'bg-zinc-300 dark:bg-zinc-700'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const SettingsView: React.FC = () => {
  const {
    user,
    setAuthModalOpen,
    logout,
    preferences,
    updatePreferences,
    applyEqPreset,
    providerStatuses,
    audioSources,
    storageStats,
    listeningStats,
    clearHistory,
    resetListeningStats,
    clearRecentSearches,
    refreshHomeFeed,
    settingsSubView,
    setSettingsSubView,
  } = useWaveChord();

  if (settingsSubView === 'audioSources') {
    return <SettingsAudioSources onBack={() => setSettingsSubView('main')} />;
  }

  const enabledAudioCount = audioSources.filter((s) => s.enabled).length;
  const connectedAudioCount = audioSources.filter((s) => s.enabled && s.health === 'connected').length;

  const toggleLanguage = async (lang: string) => {
    const exists = preferences.preferredLanguages.includes(lang);
    const next = exists
      ? preferences.preferredLanguages.filter((l) => l !== lang)
      : [...preferences.preferredLanguages, lang];
    await updatePreferences({
      preferredLanguages: next.length > 0 ? next : ['English'],
    });
  };

  const lyricsOrder = normalizeLyricsProviderOrder(preferences.lyricsSourceOrder);
  const disabledLyricsSet = new Set<LyricsProviderId>(preferences.disabledLyricsProviders || []);

  const moveLyricsProvider = async (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= lyricsOrder.length) return;
    const copy = [...lyricsOrder];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    await updatePreferences({ lyricsSourceOrder: copy });
  };

  const toggleLyricsProviderEnabled = async (id: LyricsProviderId) => {
    const nextDisabled = disabledLyricsSet.has(id)
      ? Array.from(disabledLyricsSet).filter((x) => x !== id)
      : [...Array.from(disabledLyricsSet), id];
    await updatePreferences({ disabledLyricsProviders: nextDisabled });
  };

  return (
    <div className="space-y-8 pb-12 max-w-4xl">
      <div>
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Configuration</p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 mt-1">
          Settings
        </h1>
      </div>

      {/* Audio Sources (BitChord Multi-Source Priority, Addons & Personal Libraries) */}
      <button
        type="button"
        onClick={() => setSettingsSubView('audioSources')}
        className="w-full text-left rounded-2xl wc-card-surface p-6 flex items-center justify-between gap-4 group"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-md"
          >
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Audio Sources
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400">
                {connectedAudioCount}/{enabledAudioCount || audioSources.length} active
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Reorder source priority, manage built-in audio providers, connect custom BitChord addons, or link WebDAV &amp; local FLAC collections
            </p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-zinc-100 shrink-0 transition-transform group-hover:translate-x-0.5" />
      </button>

      {/* Account & Cloud Sync (Firebase) */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Cloud className="w-5 h-5 text-zinc-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Account &amp; Cloud Sync (Firebase)
              </h2>
              <p className="text-xs text-zinc-500">
                {user
                  ? `Signed in as ${user.displayName || user.email} ${user.emailVerified ? '· Cloud sync active' : '· Verify email to enable cloud writes'}`
                  : 'Listening in Guest Mode · Library & playlists saved locally in IndexedDB'}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In
            </button>
          )}
        </div>

        {user && (
          <div className="flex items-center justify-between gap-4 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Firestore Library Synchronization
              </p>
              <p className="text-xs text-zinc-500">
                Sync playlists, liked songs, albums, artists, and preferences privately to your account
              </p>
            </div>
            <PillSwitch
              checked={preferences.cloudSyncEnabled}
              onChange={(next) => updatePreferences({ cloudSyncEnabled: next })}
              label="Enable cloud synchronization"
            />
          </div>
        )}
      </section>

      {/* Appearance, Theme, Liquid Glass & Accent */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-5 h-5 text-zinc-400" />
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Appearance &amp; Liquid Glass
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Theme</p>
            <p className="text-xs text-zinc-500">Charcoal dark, daylight light, or pure #000000 AMOLED black</p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900/[0.05] dark:bg-white/[0.06]">
            {(
              [
                { id: 'dark', label: 'Dark', icon: <Moon className="w-3.5 h-3.5" /> },
                { id: 'light', label: 'Light', icon: <Sun className="w-3.5 h-3.5" /> },
                { id: 'amoled', label: 'AMOLED', icon: <Moon className="w-3.5 h-3.5" /> },
              ] as { id: ThemeMode; label: string; icon: React.ReactNode }[]
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => updatePreferences({ theme: mode.id })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  preferences.theme === mode.id
                    ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {mode.icon}
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Accent color</p>
          <div className="flex flex-wrap gap-2">
            {ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePreferences({ accentColor: opt.id })}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                  preferences.accentColor === opt.id
                    ? 'border-zinc-900 dark:border-white/70 bg-zinc-900/[0.06] dark:bg-white/[0.1] text-zinc-900 dark:text-zinc-100'
                    : 'border-zinc-900/12 dark:border-white/12 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: opt.swatch }} />
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <div className="space-y-2">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Liquid Glass intensity</p>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900/[0.05] dark:bg-white/[0.06]">
              {GLASS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePreferences({ glassIntensity: opt.id })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    preferences.glassIntensity === opt.id
                      ? 'bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="glass-blur-slider" className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Backdrop blur radius
              </label>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                {preferences.blurIntensity}px
              </span>
            </div>
            <input
              id="glass-blur-slider"
              type="range"
              min={0}
              max={28}
              step={2}
              value={preferences.blurIntensity}
              onChange={(e) => updatePreferences({ blurIntensity: Number(e.target.value) })}
              className="w-full wc-slider bg-zinc-900/12 dark:bg-white/15 rounded-full h-1"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Dynamic artwork tinting</p>
            <p className="text-xs text-zinc-500">Extract ambient palette from active track artwork for player glass</p>
          </div>
          <PillSwitch
            checked={preferences.dynamicArtworkColors}
            onChange={(next) => updatePreferences({ dynamicArtworkColors: next })}
            label="Dynamic artwork tinting"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Reduce motion</p>
            <p className="text-xs text-zinc-500">Minimize scroll collapse animations and surface transitions</p>
          </div>
          <PillSwitch
            checked={preferences.reduceMotion}
            onChange={(next) => updatePreferences({ reduceMotion: next })}
            label="Reduce motion"
          />
        </div>
      </section>

      {/* Audio Quality, Crossfade & Equalizer */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sliders className="w-5 h-5 text-zinc-400" />
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Audio Engine &amp; Equalizer
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="audio-quality-select" className="text-sm font-medium text-zinc-900 dark:text-zinc-100 block">
              Preferred streaming quality
            </label>
            <select
              id="audio-quality-select"
              value={preferences.audioQuality}
              onChange={(e) => updatePreferences({ audioQuality: e.target.value as AudioQualityPreference })}
              className="w-full rounded-xl border border-zinc-900/12 dark:border-white/12 bg-zinc-900/[0.03] dark:bg-white/[0.05] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100"
            >
              <option value="standard">Standard (128–192 kbps)</option>
              <option value="high">High (256–320 kbps)</option>
              <option value="lossless">Lossless / Direct (Local FLAC &amp; WAV)</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="crossfade-slider" className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Crossfade duration
              </label>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                {preferences.crossfadeSeconds === 0 ? 'Off' : `${preferences.crossfadeSeconds}s`}
              </span>
            </div>
            <input
              id="crossfade-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={preferences.crossfadeSeconds}
              onChange={(e) => updatePreferences({ crossfadeSeconds: Number(e.target.value) })}
              className="w-full wc-slider bg-zinc-900/12 dark:bg-white/15 rounded-full h-1"
            />
            <p className="text-xs text-zinc-500">Applies to supported direct audio streams and local files</p>
          </div>
        </div>

        {/* 5-Band Parametric Equalizer */}
        <div className="pt-4 border-t border-zinc-900/[0.06] dark:border-white/[0.07] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                5-Band Web Audio Equalizer
              </p>
              <p className="text-xs text-zinc-500">Active on local files and CORS-enabled direct audio streams</p>
            </div>
            <PillSwitch
              checked={preferences.eqEnabled}
              onChange={(next) => updatePreferences({ eqEnabled: next })}
              label="Enable Equalizer"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {Object.keys(EQ_PRESETS).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyEqPreset(preset)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  preferences.eqPreset === preset
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'bg-zinc-900/[0.05] dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-5 gap-3 pt-2">
            {EQ_LABELS.map((label, idx) => (
              <div key={label} className="flex flex-col items-center gap-2">
                <span className="text-xs font-mono tabular-nums text-zinc-500">
                  {preferences.eqBands[idx] > 0 ? `+${preferences.eqBands[idx]}` : preferences.eqBands[idx]} dB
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
                  aria-label={`${label} band`}
                  className="w-full wc-slider bg-zinc-900/12 dark:bg-white/15 rounded-full h-1"
                />
                <span className="text-[11px] font-mono text-zinc-500">{label}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="bass-boost-slider" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Low-shelf Bass Boost (95 Hz)
              </label>
              <span className="text-xs font-mono tabular-nums text-zinc-500">+{preferences.bassBoost} dB</span>
            </div>
            <input
              id="bass-boost-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={preferences.bassBoost}
              onChange={(e) => updatePreferences({ eqEnabled: true, bassBoost: Number(e.target.value) })}
              className="w-full wc-slider bg-zinc-900/12 dark:bg-white/15 rounded-full h-1"
            />
          </div>
        </div>
      </section>

      {/* Languages & Content Filtering */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Languages &amp; Content
            </h2>
            <p className="text-xs text-zinc-500">Select preferred languages for personalized home recommendations</p>
          </div>
          <button
            type="button"
            onClick={refreshHomeFeed}
            className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
          >
            Apply to Home
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {ALL_LANGUAGES.map((lang) => {
            const active = preferences.preferredLanguages.includes(lang);
            return (
              <button
                key={lang}
                type="button"
                onClick={() => toggleLanguage(lang)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'border border-zinc-900/12 dark:border-white/12 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Filter explicit content
            </p>
            <p className="text-xs text-zinc-500">
              Excludes tracks flagged explicit where provider metadata supports it
            </p>
          </div>
          <PillSwitch
            checked={preferences.explicitFilter}
            onChange={(next) => updatePreferences({ explicitFilter: next })}
            label="Filter explicit content"
          />
        </div>
      </section>

      {/* Lyrics Sources (BitChord Multi-Provider Priority & Configuration) */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-zinc-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Lyrics Sources
              </h2>
              <p className="text-xs text-zinc-500">
                Prioritize word-by-word lyrics across multiple providers, enable or disable sources, and reorder tie-breakers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              updatePreferences({
                lyricsAutoSelect: true,
                lyricsSourceOrder: DEFAULT_LYRICS_PROVIDER_ORDER,
                disabledLyricsProviders: [],
              })
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore default order
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Automatic quality-first selection
            </p>
            <p className="text-xs text-zinc-500">
              Ranks syllable &amp; word-by-word sync above line-by-line and plain lyrics across enabled sources
            </p>
          </div>
          <PillSwitch
            checked={preferences.lyricsAutoSelect !== false}
            onChange={(next) => updatePreferences({ lyricsAutoSelect: next })}
            label="Automatic lyrics quality selection"
          />
        </div>

        <div className="divide-y divide-zinc-900/[0.06] dark:divide-white/[0.07] border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
          {lyricsOrder.map((providerId, idx) => {
            const meta = LYRICS_PROVIDER_CATALOG[providerId];
            const enabled = !disabledLyricsSet.has(providerId);
            return (
              <div
                key={providerId}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveLyricsProvider(idx, -1)}
                      aria-label={`Move ${meta.name} up`}
                      className="p-0.5 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === lyricsOrder.length - 1}
                      onClick={() => moveLyricsProvider(idx, 1)}
                      aria-label={`Move ${meta.name} down`}
                      className="p-0.5 rounded text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-25"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={`text-sm font-medium ${
                          enabled
                            ? 'text-zinc-900 dark:text-zinc-100'
                            : 'text-zinc-400 dark:text-zinc-600'
                        }`}
                      >
                        {meta.name}
                      </p>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          meta.requiresServerKey
                            ? 'bg-zinc-900/[0.05] dark:bg-white/[0.07] text-zinc-500'
                            : meta.clientRestricted
                            ? 'bg-zinc-900/[0.05] dark:bg-white/[0.07] text-zinc-500'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {meta.requiresServerKey
                          ? 'Server key optional'
                          : meta.clientRestricted
                          ? 'Client-restricted'
                          : meta.supportsWordSync
                          ? 'Word sync capable'
                          : 'Line / Plain'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 truncate">{meta.description}</p>
                  </div>
                </div>

                <PillSwitch
                  checked={enabled}
                  onChange={() => toggleLyricsProviderEnabled(providerId)}
                  label={`Enable ${meta.name}`}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Music Services & Connected Sources */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-zinc-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Music Service Connections &amp; Status
            </h2>
            <p className="text-xs text-zinc-500">
              Automatic zero-configuration music streaming &amp; metadata sources — no manual API keys required
            </p>
          </div>
        </div>

        <div className="divide-y divide-zinc-900/[0.06] dark:divide-white/[0.07]">
          {providerStatuses.map((p) => (
            <div key={p.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{p.name}</p>
                <p className="text-xs text-zinc-500">{p.description}</p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  p.configured
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {p.configured && <CheckCircle2 className="w-3.5 h-3.5" />}
                {p.configured ? 'Connected' : 'Optional'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Storage, Privacy & PWA */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <HardDrive className="w-5 h-5 text-zinc-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Storage, Telemetry &amp; App Install
              </h2>
              <p className="text-xs text-zinc-500 tabular-nums">
                {formatBytes(storageStats.totalBytes)} local audio · {storageStats.localCount} local files · {Math.floor(listeningStats.totalActiveSeconds / 60)} min listened ({listeningStats.countedPlays} plays)
              </p>
            </div>
          </div>
          <PWAInstallButton compact />
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            onClick={clearHistory}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Listening History
          </button>
          <button
            type="button"
            onClick={resetListeningStats}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Reset Listening Stats
          </button>
          <button
            type="button"
            onClick={clearRecentSearches}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Recent Searches
          </button>
        </div>
      </section>

      {/* About & Shortcuts */}
      <section className="rounded-2xl wc-card-surface p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <Info className="w-5 h-5 text-zinc-400" />
          <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
            About WaveChord
          </h2>
        </div>
        <p className="text-xs text-zinc-500 leading-relaxed">
          WaveChord is a progressive web music application inspired by BitChord, with full-length YouTube Music streaming, Audius &amp; Jamendo audio, Web Audio API DSP, IndexedDB offline storage, LRCLIB synced lyrics, and Firebase library sync.
        </p>
        <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900/[0.06] dark:border-white/[0.07] flex flex-wrap gap-x-4 gap-y-1 font-mono">
          <span>Space: Play/Pause</span>
          <span>&larr;/&rarr;: Seek 10s</span>
          <span>Shift+&larr;/&rarr;: Prev/Next</span>
          <span>M: Mute</span>
          <span>F: Now Playing</span>
        </div>
      </section>
    </div>
  );
};
