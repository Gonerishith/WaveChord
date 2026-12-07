import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  Globe,
  HardDrive,
  Info,
  Layers,
  Lock,
  Moon,
  Music,
  RotateCcw,
  Search,
   Shield,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  Zap,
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

const BitChordToggle: React.FC<{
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
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
      checked ? 'bg-[#1ed760]' : 'bg-zinc-800'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 rounded-full bg-white shadow-md transition-transform duration-200 ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

export const SettingsView: React.FC = () => {
  const {
    user,
    setAuthModalOpen,
    setAccountMenuOpen,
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
    localFiles,
    offlineFiles,
    pushToast,
    setActiveSection,
  } = useWaveChord();

  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');
  const [activeCategoryModal, setActiveCategoryModal] = useState<string | null>(null);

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

  // Settings items indexed for search
  const settingsCategories = [
    { id: 'downloads', label: 'Downloads', icon: Download, desc: 'Offline storage & downloaded music' },
    { id: 'playback', label: 'Playback', icon: Volume2, desc: 'Autoplay, crossfade, equalizer & gapless' },
    { id: 'content', label: 'Content Preferences', icon: Globe, desc: 'Preferred languages, regions & explicit filter' },
    { id: 'appearance', label: 'Appearance', icon: Sparkles, desc: 'Theme, accent color & Liquid Glass intensity' },
    { id: 'performance', label: 'Performance', icon: Zap, desc: 'Reduce motion & resource optimization' },
    { id: 'local', label: 'Local Music', icon: Music, desc: 'Browser local audio files & imported collections' },
    { id: 'storage', label: 'Storage', icon: HardDrive, desc: 'Cache size, telemetry & cleanup' },
    { id: 'backup', label: 'Backup and Restore', icon: Cloud, desc: 'Export & import versioned JSON library backups' },
    { id: 'misc', label: 'Miscellaneous', icon: Info, desc: 'About WaveChord & keyboard shortcuts' },
    { id: 'language', label: 'Language', icon: Globe, desc: 'Interface language & synced lyrics translation' },
  ];

  const filteredCategories = useMemo(() => {
    const q = settingsSearchQuery.trim().toLowerCase();
    if (!q) return settingsCategories;
    return settingsCategories.filter(
      (c) => c.label.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)
    );
  }, [settingsSearchQuery]);

  const exportBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      preferences,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wavechord-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Backup exported successfully.', 'success');
  };

  return (
    <div className="space-y-6 pb-32 max-w-4xl mx-auto w-full px-4 pt-4 bg-black text-white min-h-screen">
      {/* Top Header with Back Button */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setActiveSection('home')}
          className="w-10 h-10 rounded-full bg-zinc-900/80 border border-white/10 backdrop-blur-xl flex items-center justify-center text-white hover:bg-zinc-800 transition-colors shadow-md"
          aria-label="Back to home"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold tracking-tight text-white flex-1 text-center">Settings</h1>
        <button
          type="button"
          onClick={() => setAccountMenuOpen(true)}
          aria-label="Account menu"
          className="w-10 h-10 rounded-full bg-zinc-900/80 border border-white/10 backdrop-blur-xl flex items-center justify-center text-white overflow-hidden shadow-md"
        >
          {user?.photoURL ? (
            <img src={user.photoURL} alt={user.displayName || 'Profile'} className="w-full h-full object-cover" />
          ) : (
            <Info className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Rounded Search Settings Input */}
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={settingsSearchQuery}
          onChange={(e) => setSettingsSearchQuery(e.target.value)}
          placeholder="Search settings (e.g., quality, equalizer, cache, downloads)..."
          className="w-full h-12 rounded-full bg-zinc-900/90 border border-white/10 backdrop-blur-2xl pl-11 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30 transition-all shadow-md"
        />
      </div>

      {/* Audio Sources quick card */}
      <button
        type="button"
        onClick={() => setSettingsSubView('audioSources')}
        className="w-full text-left rounded-2xl bg-zinc-900/80 border border-white/10 p-5 flex items-center justify-between gap-4 group hover:border-white/25 transition-all shadow-md"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-white/10 text-white flex items-center justify-center shrink-0 shadow-md">
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">Audio Sources</h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                {connectedAudioCount}/{enabledAudioCount || audioSources.length} active
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Manage multi-source priority, custom BitChord addons, and WebDAV FLAC streaming
            </p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:text-white shrink-0 transition-transform group-hover:translate-x-0.5" />
      </button>

      {/* Account & Integrations */}
      <section className="rounded-2xl bg-zinc-900/80 border border-white/10 p-5 space-y-4 shadow-md">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Cloud className="w-5 h-5 text-zinc-400" />
            <div>
              <h2 className="text-base font-bold text-white">Account &amp; Integrations</h2>
              <p className="text-xs text-zinc-400">
                {user
                  ? `Signed in as ${user.displayName || user.email}`
                  : 'Guest Mode · Library saved locally'}
              </p>
            </div>
          </div>

          {user ? (
            <button
              type="button"
              onClick={logout}
              className="px-3.5 py-2 rounded-xl border border-white/15 text-xs font-medium text-zinc-300 hover:bg-white/10 transition-colors"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition-colors"
            >
              Sign In
            </button>
          )}
        </div>

        {user && (
          <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/10">
            <div>
              <p className="text-sm font-medium text-white">Firestore Library Sync</p>
              <p className="text-xs text-zinc-400">Sync playlists and favorites securely</p>
            </div>
            <BitChordToggle
              checked={preferences.cloudSyncEnabled}
              onChange={(next) => updatePreferences({ cloudSyncEnabled: next })}
              label="Enable cloud synchronization"
            />
          </div>
        )}
      </section>

      {/* Main Settings Category Container (Continuous grouped container with 10 entries) */}
      <section className="rounded-2xl bg-zinc-900/80 border border-white/10 overflow-hidden divide-y divide-white/[0.06] shadow-md">
        <div className="px-5 py-3.5 bg-white/[0.02]">
          <h2 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Preferences &amp; System</h2>
        </div>
        {filteredCategories.map((cat) => {
          const IconComp = cat.icon;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategoryModal(cat.id)}
              className="w-full flex items-center justify-between p-4 text-left hover:bg-white/[0.06] transition-colors group"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/[0.08] flex items-center justify-center text-white shrink-0">
                  <IconComp className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{cat.label}</p>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">{cat.desc}</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-white shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          );
        })}
      </section>

      {/* Category Modal / Expandable Details for quick tweaking */}
      {activeCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-zinc-950 border border-white/15 rounded-3xl p-6 space-y-6 shadow-2xl text-white relative max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold capitalize">
                {activeCategoryModal} Settings
              </h2>
              <button
                type="button"
                onClick={() => setActiveCategoryModal(null)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Dynamic content based on activeCategoryModal */}
            {activeCategoryModal === 'downloads' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">Manage downloaded songs and offline storage cache.</p>
                <div className="p-4 rounded-2xl bg-zinc-900 border border-white/10 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold">Offline Downloads</p>
                    <p className="text-xs text-zinc-400">{offlineFiles.length} tracks stored locally</p>
                  </div>
                  <span className="text-xs font-mono text-emerald-400">{formatBytes(storageStats.totalBytes)}</span>
                </div>
              </div>
            )}

            {activeCategoryModal === 'playback' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <label htmlFor="pref-audio-qual" className="text-xs font-semibold text-zinc-400">Audio Quality</label>
                  <select
                    id="pref-audio-qual"
                    value={preferences.audioQuality}
                    onChange={(e) => updatePreferences({ audioQuality: e.target.value as AudioQualityPreference })}
                    className="w-full rounded-xl bg-zinc-900 border border-white/15 px-3.5 py-2.5 text-sm text-white"
                  >
                    <option value="standard">Standard (128 kbps)</option>
                    <option value="high">High (320 kbps)</option>
                    <option value="lossless">Lossless / Direct Stream</option>
                  </select>
                </div>

                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold">5-Band Equalizer</p>
                      <p className="text-xs text-zinc-400">Web Audio API parametric DSP</p>
                    </div>
                    <BitChordToggle
                      checked={preferences.eqEnabled}
                      onChange={(next) => updatePreferences({ eqEnabled: next })}
                      label="Toggle EQ"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {Object.keys(EQ_PRESETS).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => applyEqPreset(preset)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          preferences.eqPreset === preset
                            ? 'bg-white text-black font-bold'
                            : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeCategoryModal === 'content' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">Preferred music languages for home feed recommendations.</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_LANGUAGES.map((lang) => {
                    const active = preferences.preferredLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleLanguage(lang)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                          active ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-300 border border-white/10'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-white/10">
                  <div>
                    <p className="text-sm font-bold">Explicit Content Filter</p>
                    <p className="text-xs text-zinc-400">Exclude explicit tracks</p>
                  </div>
                  <BitChordToggle
                    checked={preferences.explicitFilter}
                    onChange={(next) => updatePreferences({ explicitFilter: next })}
                    label="Explicit filter"
                  />
                </div>
              </div>
            )}

            {activeCategoryModal === 'appearance' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-400">Theme Mode</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['dark', 'light', 'amoled'] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updatePreferences({ theme: mode })}
                        className={`py-2 rounded-xl text-xs font-bold capitalize transition-colors ${
                          preferences.theme === mode ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-300 border border-white/10'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <p className="text-xs font-semibold text-zinc-400">Accent Color</p>
                  <div className="flex flex-wrap gap-2">
                    {ACCENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updatePreferences({ accentColor: opt.id })}
                        className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 border ${
                          preferences.accentColor === opt.id
                            ? 'border-white bg-white/10 text-white font-bold'
                            : 'border-white/10 bg-zinc-900 text-zinc-400'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full" style={{ backgroundColor: opt.swatch }} />
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeCategoryModal === 'performance' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold">Reduce Motion</p>
                    <p className="text-xs text-zinc-400">Minimize animations</p>
                  </div>
                  <BitChordToggle
                    checked={preferences.reduceMotion}
                    onChange={(next) => updatePreferences({ reduceMotion: next })}
                    label="Reduce motion"
                  />
                </div>
              </div>
            )}

            {activeCategoryModal === 'local' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">IndexedDB local audio files and browser storage.</p>
                <div className="p-4 rounded-2xl bg-zinc-900 border border-white/10">
                  <p className="text-sm font-bold">{localFiles.length} local audio files imported</p>
                </div>
              </div>
            )}

            {activeCategoryModal === 'storage' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-zinc-900 border border-white/10 space-y-2">
                  <p className="text-sm font-bold">Storage Statistics</p>
                  <p className="text-xs text-zinc-400 tabular-nums">Total Local Audio: {formatBytes(storageStats.totalBytes)}</p>
                  <p className="text-xs text-zinc-400 tabular-nums">Listened: {Math.floor(listeningStats.totalActiveSeconds / 60)} minutes ({listeningStats.countedPlays} plays)</p>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => { clearHistory(); pushToast('History cleared.', 'success'); }}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                  >
                    Clear History
                  </button>
                  <button
                    type="button"
                    onClick={() => { resetListeningStats(); pushToast('Stats reset.', 'success'); }}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                  >
                    Reset Stats
                  </button>
                  <button
                    type="button"
                    onClick={() => { clearRecentSearches(); pushToast('Recent searches cleared.', 'success'); }}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                  >
                    Clear Searches
                  </button>
                </div>
              </div>
            )}

            {activeCategoryModal === 'backup' && (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">Export your preferences and library settings to a versioned JSON file.</p>
                <button
                  type="button"
                  onClick={exportBackup}
                  className="w-full py-3 rounded-xl bg-white text-black font-bold text-sm hover:bg-zinc-200 transition-colors"
                >
                  Export JSON Backup
                </button>
              </div>
            )}

            {activeCategoryModal === 'misc' || activeCategoryModal === 'language' ? (
              <div className="space-y-3">
                <p className="text-xs text-zinc-400">WaveChord v2.5 · BitChord Architecture</p>
                <div className="text-xs text-zinc-400 space-y-1 font-mono pt-2 border-t border-white/10">
                  <p>Space: Play / Pause</p>
                  <p>Shift + Left / Right: Prev / Next Track</p>
                  <p>M: Mute / Unmute</p>
                  <p>F: Toggle Now Playing</p>
                </div>
              </div>
            ) : null}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveCategoryModal(null)}
                className="px-5 py-2.5 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Application Information Footer */}
      <footer className="pt-8 text-center space-y-2">
        <p className="text-sm font-bold tracking-tight text-white">WaveChord</p>
        <p className="text-xs text-zinc-400 font-mono">v2.5.0 · BitChord Edition</p>
        <p className="text-xs text-zinc-500 italic">Music Without Boundaries</p>
      </footer>
    </div>
  );
};
