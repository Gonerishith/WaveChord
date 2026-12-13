import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronRight,
  Clock,
  Contrast,
  Droplet,
  EyeOff,
  Globe,
  GripVertical,
  Languages,
  Maximize2,
  Palette,
  PenTool,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsPickerSheet,
  SettingsRow,
  SettingsSwitch,
  SettingsToggleRow,
} from './SettingsPrimitives';
import { ACCENT_PRESETS, getAccentPreset } from '../../lib/accentColors';
import { DEFAULT_LYRICS_PROVIDER_ORDER, LYRICS_PROVIDER_CATALOG } from '../../lib/lyricsProviders';
import {
  DEFAULT_ARTIST_SIGNATURE_API_URL,
  SignatureTestResult,
  testArtistSignatureEndpoint,
} from '../../lib/artistSignatures';
import {
  SupportedTranslationLanguage,
  TRANSLATION_LANGUAGES,
  getLanguageName,
} from '../../lib/translationService';
import type { AccentKey, LyricsProviderId, ThemeMode } from '../../types/music';

interface AppearanceSubpageProps {
  onBack: () => void;
}

export const AppearanceSubpage: React.FC<AppearanceSubpageProps> = ({ onBack }) => {
  const { preferences, updatePreferences, pushToast } = useWaveChord();

  // Dialog and subpage view states
  const [accentPickerOpen, setAccentPickerOpen] = useState(false);
  const [fontSubpageOpen, setFontSubpageOpen] = useState(false);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [lyricsSourcesModalOpen, setLyricsSourcesModalOpen] = useState(false);
  const [translationModalOpen, setTranslationModalOpen] = useState(false);

  // Signature modal state
  const currentSignatureUrl =
    preferences.artistSignatureApiUrl !== undefined
      ? preferences.artistSignatureApiUrl
      : DEFAULT_ARTIST_SIGNATURE_API_URL;
  const [editingSignatureUrl, setEditingSignatureUrl] = useState(currentSignatureUrl);
  const [signatureTesting, setSignatureTesting] = useState(false);
  const [signatureTestResult, setSignatureTestResult] = useState<SignatureTestResult | null>(null);

  // Translation search state
  const [searchLangQuery, setSearchLangQuery] = useState('');

  // Lyrics sources ordering state
  const orderedProviders = useMemo(() => {
    const list = preferences.lyricsSourceOrder || DEFAULT_LYRICS_PROVIDER_ORDER;
    const disabledSet = new Set(preferences.disabledLyricsProviders || []);
    return list.map((id) => ({
      id,
      meta: LYRICS_PROVIDER_CATALOG[id] || { id, name: id, description: '', supportsWordSync: false },
      enabled: !disabledSet.has(id),
    }));
  }, [preferences.lyricsSourceOrder, preferences.disabledLyricsProviders]);

  const enabledSourcesSummary = useMemo(() => {
    const disabledSet = new Set(preferences.disabledLyricsProviders || []);
    const order = preferences.lyricsSourceOrder || DEFAULT_LYRICS_PROVIDER_ORDER;
    return order
      .filter((id) => !disabledSet.has(id))
      .map((id) => LYRICS_PROVIDER_CATALOG[id]?.name || id)
      .join(', ');
  }, [preferences.lyricsSourceOrder, preferences.disabledLyricsProviders]);

  // Handle reordering of lyrics sources
  const moveProvider = (index: number, direction: 'up' | 'down') => {
    const currentOrder = [...(preferences.lyricsSourceOrder || DEFAULT_LYRICS_PROVIDER_ORDER)];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentOrder.length) return;
    const temp = currentOrder[index];
    currentOrder[index] = currentOrder[targetIndex];
    currentOrder[targetIndex] = temp;
    updatePreferences({ lyricsSourceOrder: currentOrder });
  };

  const toggleProviderEnabled = (id: LyricsProviderId) => {
    const currentDisabled = new Set(preferences.disabledLyricsProviders || []);
    if (currentDisabled.has(id)) {
      currentDisabled.delete(id);
    } else {
      currentDisabled.add(id);
    }
    updatePreferences({ disabledLyricsProviders: Array.from(currentDisabled) });
  };

  const resetLyricsProviders = () => {
    updatePreferences({
      lyricsSourceOrder: [...DEFAULT_LYRICS_PROVIDER_ORDER],
      disabledLyricsProviders: [],
      prioritizeSyllableLyrics: true,
    });
    pushToast('Lyrics sources reset to default order', 'success');
  };

  // Filtered languages for translation dialog
  const filteredLanguages = useMemo(() => {
    const q = searchLangQuery.trim().toLowerCase();
    if (!q) return TRANSLATION_LANGUAGES;
    return TRANSLATION_LANGUAGES.filter(
      (l) => l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
    );
  }, [searchLangQuery]);

  // =========================================================================
  // FONT SUBPAGE (Matches BitChord Screenshot 2)
  // =========================================================================
  if (fontSubpageOpen) {
    const currentFont = preferences.fontStyle || 'default';
    return (
      <SettingsPageShell title="Font" onBack={() => setFontSubpageOpen(false)}>
        <SettingsGroup>
          <button
            type="button"
            onClick={() => updatePreferences({ fontStyle: 'default' })}
            className="w-full flex items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.03]"
          >
            <div>
              <p className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-100">Default</p>
              <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                SF Pro Display · Apple Music weights
              </p>
            </div>
            {currentFont === 'default' && <Check className="w-5 h-5 wc-accent-text shrink-0 stroke-[2.5]" />}
          </button>

          <button
            type="button"
            onClick={() => updatePreferences({ fontStyle: 'legacy' })}
            className="w-full flex items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.03]"
          >
            <div>
              <p className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-100">Legacy</p>
              <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                SF Pro Display · Original heavy weights
              </p>
            </div>
            {currentFont === 'legacy' && <Check className="w-5 h-5 wc-accent-text shrink-0 stroke-[2.5]" />}
          </button>
        </SettingsGroup>

        <p className="px-1 text-[13px] text-zinc-500 dark:text-zinc-400 leading-relaxed mt-2.5">
          Legacy brings back the heavier, tighter type the app used before it was matched to Apple Music.
        </p>
      </SettingsPageShell>
    );
  }

  // =========================================================================
  // MAIN APPEARANCE SETTINGS PAGE (Matches BitChord Screenshots 1 & 3)
  // =========================================================================
  const activeAccent = getAccentPreset(preferences.accentColor);
  const fontDisplayLabel =
    preferences.fontStyle === 'legacy' ? 'Legacy' : 'Default';
  const fontSubtitle =
    preferences.fontStyle === 'legacy'
      ? 'SF Pro Display · Original heavy weights'
      : 'SF Pro Display · Apple Music weights';

  return (
    <SettingsPageShell title="Appearance" onBack={onBack}>
      <SettingsGroup>
        {/* 1. Theme (Segmented Control: System | Light | Dark) */}
        <div className="px-4 py-3.5 space-y-3">
          <div className="flex items-center gap-3">
            <span className="w-5 h-5 flex items-center justify-center text-zinc-600 dark:text-zinc-300">
              <Sun className="w-5 h-5 stroke-[1.8]" />
            </span>
            <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">Theme</p>
          </div>

          <div className="grid grid-cols-3 rounded-[16px] bg-zinc-200/70 dark:bg-zinc-800/80 p-1 border border-black/[0.05] dark:border-white/[0.07]">
            {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => {
              const active = preferences.theme === mode;
              const label = mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark';
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updatePreferences({ theme: mode })}
                  className={`py-2 text-[13.5px] font-semibold rounded-[12px] transition-all select-none ${
                    active
                      ? 'bg-[#636366] text-white shadow-sm'
                      : 'text-zinc-700 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Accent Color (Opens Liquid Glass color selection sheet) */}
        <SettingsRow
          icon={<Palette className="w-5 h-5 stroke-[1.8]" />}
          title="Accent Color"
          subtitle="Choose the highlight color used throughout WaveChord."
          onClick={() => setAccentPickerOpen(true)}
          rightElement={
            <span className="inline-flex items-center gap-2 shrink-0">
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-full ring-1 ring-black/15 dark:ring-white/25 shadow-xs"
                style={{ backgroundColor: activeAccent.swatch }}
              />
              <span className="text-[13px] text-zinc-600 dark:text-zinc-400">
                {activeAccent.label}
              </span>
            </span>
          }
          showChevron
        />

        {/* 3. Font (Navigates to Font subpage) */}
        <SettingsRow
          icon={<Type className="w-5 h-5 stroke-[1.8]" />}
          title="Font"
          subtitle={fontSubtitle}
          value={fontDisplayLabel}
          onClick={() => setFontSubpageOpen(true)}
          showChevron
        />

        {/* 3. Reduce animation */}
        <SettingsToggleRow
          icon={<EyeOff className="w-5 h-5 stroke-[1.8]" />}
          title="Reduce animation"
          subtitle="Freezes the main player's gradient instead of drifting"
          checked={Boolean(preferences.reduceAnimation)}
          onChange={(val) => updatePreferences({ reduceAnimation: val })}
        />

        {/* 4. Reduce dynamic blur */}
        <SettingsToggleRow
          icon={<Droplet className="w-5 h-5 stroke-[1.8]" />}
          title="Reduce dynamic blur"
          subtitle="Swaps frosted glass for solid fills across the app"
          checked={Boolean(preferences.reduceDynamicBlur)}
          onChange={(val) => updatePreferences({ reduceDynamicBlur: val })}
        />

        {/* 5. Disable blend effects */}
        <SettingsToggleRow
          icon={<Contrast className="w-5 h-5 stroke-[1.8]" />}
          title="Disable blend effects"
          subtitle="Shows player icons, text and dark menus in plain white instead of tinting them with the artwork"
          checked={Boolean(preferences.disableBlendEffects)}
          onChange={(val) => updatePreferences({ disableBlendEffects: val })}
        />

        {/* 6. Liquid Glass */}
        <SettingsToggleRow
          icon={<Sparkles className="w-5 h-5 stroke-[1.8]" />}
          title="Liquid Glass"
          subtitle="Real refracting glass on the floating nav bar. Android 12+ only; uses more GPU."
          checked={preferences.liquidGlassEnabled !== false}
          onChange={(val) => updatePreferences({ liquidGlassEnabled: val })}
        />

        {/* 7. Better Performance for Glass */}
        <div className="w-full flex items-center justify-between px-4 py-3 pl-12 text-left">
          <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">
            Better Performance for Glass
          </p>
          <SettingsSwitch
            checked={Boolean(preferences.betterPerformanceForGlass)}
            onChange={(val) => updatePreferences({ betterPerformanceForGlass: val })}
            label="Better Performance for Glass"
          />
        </div>

        {/* 8. Progressive Blur */}
        <div className="w-full flex items-center justify-between px-4 py-3 pl-12 text-left">
          <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">
            Progressive Blur
          </p>
          <SettingsSwitch
            checked={Boolean(preferences.progressiveBlurEnabled)}
            onChange={(val) => updatePreferences({ progressiveBlurEnabled: val })}
            label="Progressive Blur"
          />
        </div>

        {/* 9. Full-screen cover art */}
        <SettingsToggleRow
          icon={<Maximize2 className="w-5 h-5 stroke-[1.8]" />}
          title="Full-screen cover art"
          subtitle="Runs the cover to the edges of the player instead of a square sleeve"
          checked={preferences.fullScreenCoverArt !== false}
          onChange={(val) => updatePreferences({ fullScreenCoverArt: val })}
        />

        {/* 10. Full-screen album/playlist cover */}
        <SettingsToggleRow
          icon={<Maximize2 className="w-5 h-5 stroke-[1.8] rotate-90" />}
          title="Full-screen album/playlist cover"
          subtitle="Runs album and playlist covers to the edges of the page instead of a framed sleeve"
          checked={Boolean(preferences.fullScreenAlbumCover)}
          onChange={(val) => updatePreferences({ fullScreenAlbumCover: val })}
        />

        {/* 11. Show total duration */}
        <SettingsToggleRow
          icon={<Clock className="w-5 h-5 stroke-[1.8]" />}
          title="Show total duration"
          subtitle="Shows the song's full length instead of the time remaining"
          checked={Boolean(preferences.showTotalDuration)}
          onChange={(val) => updatePreferences({ showTotalDuration: val })}
        />

        {/* 12. Player theme (Segmented: Default | Legacy | Simple) */}
        <div className="px-4 py-3.5 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-5 h-5 flex items-center justify-center text-zinc-600 dark:text-zinc-300 mt-0.5">
              <Contrast className="w-5 h-5 stroke-[1.8]" />
            </span>
            <div>
              <p className="text-[15px] font-medium text-zinc-950 dark:text-zinc-100">Player theme</p>
              <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                Brings back the drifting colour blobs behind the player from v1.5
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 rounded-[16px] bg-zinc-200/70 dark:bg-zinc-800/80 p-1 border border-black/[0.05] dark:border-white/[0.07]">
            {(['default', 'legacy', 'simple'] as const).map((thm) => {
              const active = (preferences.playerTheme || 'default') === thm;
              const label = thm === 'default' ? 'Default' : thm === 'legacy' ? 'Legacy' : 'Simple';
              return (
                <button
                  key={thm}
                  type="button"
                  onClick={() => updatePreferences({ playerTheme: thm })}
                  className={`py-2 text-[13.5px] font-semibold rounded-[12px] transition-all select-none ${
                    active
                      ? 'bg-[#636366] text-white shadow-sm'
                      : 'text-zinc-700 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 13. Animated cover art */}
        <SettingsToggleRow
          icon={<Activity className="w-5 h-5 stroke-[1.8]" />}
          title="Animated cover art"
          subtitle="Plays the looping video some releases ship instead of a still sleeve"
          checked={Boolean(preferences.animatedCoverArt)}
          onChange={(val) => updatePreferences({ animatedCoverArt: val })}
        />

        {/* 14. Artist signatures */}
        <SettingsToggleRow
          icon={<PenTool className="w-5 h-5 stroke-[1.8]" />}
          title="Artist signatures"
          subtitle="Shows a handwritten signature when Apple Music has no title logo"
          checked={preferences.artistSignaturesEnabled !== false}
          onChange={(val) => updatePreferences({ artistSignaturesEnabled: val })}
        />

        {/* 15. Signature API URL row */}
        <button
          type="button"
          onClick={() => {
            setEditingSignatureUrl(
              preferences.artistSignatureApiUrl !== undefined
                ? preferences.artistSignatureApiUrl
                : DEFAULT_ARTIST_SIGNATURE_API_URL
            );
            setSignatureTestResult(null);
            setSignatureModalOpen(true);
          }}
          className="w-full flex items-center justify-between px-4 py-3.5 pl-12 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.03] transition-colors"
        >
          <span className="text-[13.5px] font-mono text-zinc-600 dark:text-zinc-400 truncate max-w-[280px] sm:max-w-md">
            {preferences.artistSignatureApiUrl !== undefined
              ? preferences.artistSignatureApiUrl || 'None configured'
              : DEFAULT_ARTIST_SIGNATURE_API_URL}
          </span>
          <ChevronRight className="w-4 h-4 text-zinc-400 dark:text-zinc-500 shrink-0" />
        </button>

        {/* 16. Hide Lyrics Preview */}
        <SettingsToggleRow
          icon={<EyeOff className="w-5 h-5 stroke-[1.8]" />}
          title="Hide Lyrics Preview"
          subtitle="Hides the lyrics line on the main player screen"
          checked={Boolean(preferences.hideLyricsPreview)}
          onChange={(val) => updatePreferences({ hideLyricsPreview: val })}
        />

        {/* 17. Blur unfocused lyrics */}
        <SettingsToggleRow
          icon={<Droplet className="w-5 h-5 stroke-[1.8]" />}
          title="Blur unfocused lyrics"
          subtitle="Keeps the spotlight on the current line"
          checked={preferences.blurUnfocusedLyrics !== false}
          onChange={(val) => updatePreferences({ blurUnfocusedLyrics: val })}
        />

        {/* 18. Lyrics sources */}
        <SettingsRow
          icon={<Globe className="w-5 h-5 stroke-[1.8]" />}
          title="Lyrics sources"
          subtitle={enabledSourcesSummary || 'None enabled'}
          onClick={() => setLyricsSourcesModalOpen(true)}
          showChevron
        />

        {/* 19. Translation language */}
        <SettingsRow
          icon={<Languages className="w-5 h-5 stroke-[1.8]" />}
          title="Translation language"
          subtitle={getLanguageName(preferences.translationLanguage || 'en')}
          onClick={() => {
            setSearchLangQuery('');
            setTranslationModalOpen(true);
          }}
          showChevron
        />
      </SettingsGroup>

      {/* ======================================================================= */}
      {/* SIGNATURE API URL DIALOG MODAL (Matches BitChord Screenshot 4)           */}
      {/* ======================================================================= */}
      {signatureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
          <div className="relative w-full max-w-sm rounded-[28px] bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden text-center">
            <div className="p-6 pb-5">
              <h2 className="text-[18px] font-bold text-white tracking-tight">Signature API URL</h2>
              <p className="text-[12.5px] text-zinc-400 mt-1 leading-snug">
                Shows a handwritten signature when Apple Music has no title logo
              </p>

              <div className="mt-4">
                <input
                  type="url"
                  value={editingSignatureUrl}
                  onChange={(e) => {
                    setEditingSignatureUrl(e.target.value);
                    setSignatureTestResult(null);
                  }}
                  placeholder="https://artistsignature.velixir.run"
                  className="w-full rounded-[14px] bg-zinc-800/90 border border-white/10 px-3.5 py-2.5 text-[14px] text-white text-center focus:outline-none focus:border-white/30"
                />
              </div>

              {signatureTestResult && (
                <div
                  className={`mt-3 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    signatureTestResult.ok
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                      : 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                  }`}
                >
                  {signatureTestResult.message}
                </div>
              )}
            </div>

            <div className="border-t border-white/[0.08] divide-y divide-white/[0.08]">
              <button
                type="button"
                disabled={signatureTesting}
                onClick={async () => {
                  setSignatureTesting(true);
                  const res = await testArtistSignatureEndpoint(editingSignatureUrl);
                  setSignatureTestResult(res);
                  setSignatureTesting(false);
                }}
                className="w-full py-3.5 text-[15px] font-semibold text-white hover:bg-white/5 active:bg-white/10 transition-colors disabled:opacity-50"
              >
                {signatureTesting ? 'Testing connection…' : 'Test'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const cleaned = editingSignatureUrl.trim();
                  updatePreferences({ artistSignatureApiUrl: cleaned });
                  pushToast('Signature API URL saved', 'success');
                  setSignatureModalOpen(false);
                }}
                className="w-full py-3.5 text-[15px] font-bold text-white hover:bg-white/5 active:bg-white/10 transition-colors"
              >
                Save
              </button>

              <button
                type="button"
                onClick={() => {
                  updatePreferences({ artistSignatureApiUrl: '' });
                  pushToast('Signature API endpoint removed', 'info');
                  setSignatureModalOpen(false);
                }}
                className="w-full py-3.5 text-[15px] font-semibold text-[#FF453A] hover:bg-white/5 active:bg-white/10 transition-colors"
              >
                Remove
              </button>

              <button
                type="button"
                onClick={() => setSignatureModalOpen(false)}
                className="w-full py-3.5 text-[15px] font-medium text-white/80 hover:bg-white/5 active:bg-white/10 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* LYRICS SOURCES MODAL DIALOG (Matches BitChord Screenshots 5 & 6)         */}
      {/* ======================================================================= */}
      {lyricsSourcesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
          <div className="relative w-full max-w-md rounded-[28px] bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 pb-3 border-b border-white/[0.08] text-center">
              <h2 className="text-[18px] font-bold text-white tracking-tight">Lyrics sources</h2>
              <p className="text-[12px] text-zinc-400 mt-1 leading-snug px-3">
                Sources are tried in this order. Drag to reorder them. The first source with lyrics wins unless syllable lyrics are prioritized.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] px-2 py-1">
              {orderedProviders.map(({ id, meta, enabled }, index) => (
                <div
                  key={id}
                  className="flex items-center gap-3 px-3 py-3 hover:bg-white/[0.03] rounded-xl transition-colors"
                >
                  {/* Reorder buttons */}
                  <div className="flex items-center gap-1 text-zinc-500">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveProvider(index, 'up')}
                      aria-label="Move provider up"
                      className="p-1 hover:text-white disabled:opacity-20"
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      disabled={index === orderedProviders.length - 1}
                      onClick={() => moveProvider(index, 'down')}
                      aria-label="Move provider down"
                      className="p-1 hover:text-white disabled:opacity-20"
                    >
                      ▼
                    </button>
                    <GripVertical className="w-4 h-4 ml-0.5 opacity-60" />
                  </div>

                  {/* Provider Info */}
                  <div className="flex-1 min-w-0 pr-2">
                    <p className="text-[14.5px] font-semibold text-white truncate">{meta.name}</p>
                    <p className="text-[11.5px] text-zinc-400 mt-0.5 leading-tight line-clamp-2">
                      {meta.description}
                    </p>
                  </div>

                  {/* Enable / Disable toggle button */}
                  <button
                    type="button"
                    onClick={() => toggleProviderEnabled(id)}
                    aria-label={`Toggle ${meta.name}`}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 ${
                      enabled
                        ? 'bg-white/15 text-white'
                        : 'bg-white/5 text-transparent hover:border-white/20'
                    }`}
                  >
                    <Check className={`w-4 h-4 stroke-[2.5] ${enabled ? 'opacity-100' : 'opacity-0'}`} />
                  </button>
                </div>
              ))}
            </div>

            {/* Bottom Options & Actions */}
            <div className="p-4 border-t border-white/[0.08] space-y-3 bg-zinc-900/90">
              <div className="flex items-center justify-between gap-3 px-1">
                <div>
                  <p className="text-[13.5px] font-semibold text-white">Prioritize syllable lyrics</p>
                  <p className="text-[11.5px] text-zinc-400 mt-0.5 leading-snug">
                    Keep searching past a line-synced match for word-by-word lyrics
                  </p>
                </div>
                <SettingsSwitch
                  checked={preferences.prioritizeSyllableLyrics !== false}
                  onChange={(val) => updatePreferences({ prioritizeSyllableLyrics: val })}
                  label="Prioritize syllable lyrics"
                />
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={resetLyricsProviders}
                  className="w-full py-2.5 text-[14px] font-semibold text-white/70 hover:text-white transition-colors"
                >
                  Reset to default
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsSourcesModalOpen(false)}
                  className="w-full py-3 rounded-full bg-zinc-800 text-[15px] font-bold text-white hover:bg-zinc-700 active:scale-[0.98] transition-all"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* TRANSLATION LANGUAGE SEARCH MODAL (Matches BitChord Screenshots 7 & 8)   */}
      {/* ======================================================================= */}
      {translationModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
          <div className="relative w-full max-w-sm rounded-[28px] bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 pb-3 border-b border-white/[0.08] text-center">
              <h2 className="text-[18px] font-bold text-white tracking-tight">Translation language</h2>
              <p className="text-[12px] text-zinc-400 mt-1 leading-snug">
                The language the translate button turns lyrics into.
              </p>

              {/* Search Bar */}
              <div className="mt-3.5 relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchLangQuery}
                  onChange={(e) => setSearchLangQuery(e.target.value)}
                  placeholder="Search languages"
                  className="w-full rounded-full bg-zinc-800/90 border border-white/10 pl-9 pr-3.5 py-2 text-[13.5px] text-white placeholder-zinc-500 focus:outline-none focus:border-white/30"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] px-2 py-1">
              {/* App language option */}
              <button
                type="button"
                onClick={() => {
                  updatePreferences({ translationLanguage: 'app' });
                  setTranslationModalOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-3 hover:bg-white/[0.04] rounded-xl text-left transition-colors"
              >
                <div>
                  <p className="text-[14.5px] font-medium text-white">App language</p>
                  <p className="text-[11.5px] text-zinc-400 mt-0.5">Follows the app language</p>
                </div>
                {(preferences.translationLanguage === 'app' || !preferences.translationLanguage) && (
                  <Check className="w-5 h-5 wc-accent-text stroke-[2.5]" />
                )}
              </button>

              {/* Languages List */}
              {filteredLanguages.map((lang) => {
                const isSelected = preferences.translationLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      updatePreferences({ translationLanguage: lang.code });
                      setTranslationModalOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-3 hover:bg-white/[0.04] rounded-xl text-left transition-colors"
                  >
                    <div>
                      <p className="text-[14.5px] font-medium text-white">{lang.name}</p>
                      <p className="text-[11.5px] text-zinc-400 mt-0.5">{lang.subCode || lang.code}</p>
                    </div>
                    {isSelected && <Check className="w-5 h-5 wc-accent-text stroke-[2.5]" />}
                  </button>
                );
              })}
            </div>

            <div className="p-4 border-t border-white/[0.08] bg-zinc-900/95">
              <button
                type="button"
                onClick={() => setTranslationModalOpen(false)}
                className="w-full py-3 rounded-full bg-zinc-800 text-[15px] font-bold text-white hover:bg-zinc-700 active:scale-[0.98] transition-all"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================================= */}
      {/* ACCENT COLOR SELECTION SHEET (Reuses existing Liquid Glass picker)      */}
      {/* ======================================================================= */}
      <SettingsPickerSheet<AccentKey>
        open={accentPickerOpen}
        title="Accent Color"
        selectedValue={activeAccent.id}
        onSelect={(selectedColor) => updatePreferences({ accentColor: selectedColor })}
        onClose={() => setAccentPickerOpen(false)}
        options={ACCENT_PRESETS.map((preset) => ({
          value: preset.id,
          label: preset.label,
          leading: (
            <span
              aria-hidden="true"
              className="w-[18px] h-[18px] rounded-full ring-1 ring-black/15 dark:ring-white/25 shadow-xs"
              style={{ backgroundColor: preset.swatch }}
            />
          ),
        }))}
      />
    </SettingsPageShell>
  );
};
