import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT_KEY,
  LOCAL_STORAGE_ACCENT_KEY,
  getAccentPreset,
  isValidAccentKey,
  normalizeAccentKey,
  readPersistedAccentKey,
} from '../src/lib/accentColors';
import {
  ACCOUNT_SCOPED_PREF_KEYS,
  DEFAULT_PREFERENCES,
  normalizePreferencesShape,
  stripAccountScopedPreferences,
} from '../src/lib/db';
import type { AccentKey, UserPreferences } from '../src/types/music';

// Mock localStorage for Node execution
const store = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  },
};

const ROOT = process.cwd();

function runTests() {
  // 1. Verify exactly the 5 existing presets exist with their exact colors
  const expectedIds: AccentKey[] = ['amber', 'crimson', 'cobalt', 'emerald', 'violet'];
  assert.deepEqual(
    ACCENT_PRESETS.map((p) => p.id),
    expectedIds,
    'Expected exactly the five existing AccentKey presets'
  );
  assert.equal(DEFAULT_ACCENT_KEY, 'amber');
  assert.equal(DEFAULT_PREFERENCES.accentColor, 'amber');
  assert.equal(LOCAL_STORAGE_ACCENT_KEY, 'wc_accent');

  // 2. Verify validation & safe fallback for all 5 presets + invalid inputs
  for (const preset of ACCENT_PRESETS) {
    assert.equal(isValidAccentKey(preset.id), true);
    assert.equal(normalizeAccentKey(preset.id), preset.id);
    assert.equal(getAccentPreset(preset.id).id, preset.id);

    // localStorage read/restore check
    store.set(LOCAL_STORAGE_ACCENT_KEY, preset.id);
    assert.equal(readPersistedAccentKey(), preset.id);

    // normalizePreferencesShape preserves valid existing selections
    const normalized = normalizePreferencesShape({ accentColor: preset.id });
    assert.equal(normalized.accentColor, preset.id);
  }

  for (const invalid of [null, undefined, '', 'pink', '#ff0000', 'default', 123, {}]) {
    assert.equal(isValidAccentKey(invalid), false);
    assert.equal(normalizeAccentKey(invalid), DEFAULT_ACCENT_KEY);
    const normalized = normalizePreferencesShape({ accentColor: invalid as unknown as AccentKey });
    assert.equal(normalized.accentColor, DEFAULT_ACCENT_KEY);
  }

  store.set(LOCAL_STORAGE_ACCENT_KEY, 'corrupt-value');
  assert.equal(readPersistedAccentKey(), null);

  // 3. Verify device-level persistence across logout / account switch
  assert.equal(
    ACCOUNT_SCOPED_PREF_KEYS.includes('accentColor'),
    false,
    'accentColor must remain device-scoped and not be stripped on logout'
  );

  for (const color of expectedIds) {
    const prefs: UserPreferences = {
      ...DEFAULT_PREFERENCES,
      accentColor: color,
      activeAccountName: 'Test Account',
      cloudSyncEnabled: false,
    };
    const afterLogout = stripAccountScopedPreferences(prefs);
    assert.equal(
      afterLogout.accentColor,
      color,
      `Logout must preserve device-level accentColor=${color}`
    );
  }

  // 4. Verify src/index.css defines all 5 light & dark token blocks, .wc-accent-bg, .wc-accent-range, and accent-driven switches
  const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  for (const preset of ACCENT_PRESETS) {
    assert.ok(css.includes(`[data-accent="${preset.id}"]`), `Missing CSS selector [data-accent="${preset.id}"]`);
    assert.ok(css.includes(`.dark[data-accent="${preset.id}"]`), `Missing dark CSS selector .dark[data-accent="${preset.id}"]`);
    assert.ok(css.includes(`--wc-accent: ${preset.swatch};`), `CSS swatch mismatch for ${preset.id}`);
    assert.ok(css.includes(`--wc-accent-text: ${preset.lightText};`), `CSS light text mismatch for ${preset.id}`);
    assert.ok(css.includes(`--wc-accent-text: ${preset.darkText};`), `CSS dark text mismatch for ${preset.id}`);
  }
  assert.ok(css.includes('.wc-accent-text {'), 'Missing .wc-accent-text utility');
  assert.ok(css.includes('.wc-accent-bg {'), 'Missing .wc-accent-bg utility');
  assert.ok(css.includes('.wc-accent-range {'), 'Missing .wc-accent-range utility');
  assert.ok(
    css.includes('.wc-glass-switch[data-checked="true"]') &&
      !css.includes('#27e36b') &&
      !css.includes('#16b850'),
    'Active Liquid Glass switches must use var(--wc-accent) instead of hardcoded green'
  );
  // Dynamic artwork variables & liquid glass bubble untouched
  assert.ok(css.includes('--wc-dynamic-r:'), 'Dynamic artwork variables must remain intact');
  assert.ok(css.includes('.wc-liquid-resting-bubble'), 'Liquid Glass bubble styles must remain intact');

  // 5. Verify Settings -> Appearance placement & wiring
  const appearance = fs.readFileSync(path.join(ROOT, 'src/components/settings/AppearanceSubpage.tsx'), 'utf8');
  const mainPageStart = appearance.indexOf('title="Appearance"');
  assert.ok(mainPageStart > -1, 'Main Appearance page shell not found');
  const mainAppearance = appearance.slice(mainPageStart);
  const themeIdx = mainAppearance.indexOf('1. Theme');
  const accentIdx = mainAppearance.indexOf('title="Accent Color"');
  const fontIdx = mainAppearance.indexOf('title="Font"');
  assert.ok(themeIdx > -1 && accentIdx > themeIdx && fontIdx > accentIdx, 'Accent Color must appear directly below Theme and before Font');
  assert.ok(
    appearance.includes('Choose the highlight color used throughout WaveChord.'),
    'Accent Color must include the exact required description'
  );
  assert.ok(
    appearance.includes('updatePreferences({ accentColor: selectedColor })'),
    'Accent Color picker must call updatePreferences({ accentColor: selectedColor })'
  );
  assert.ok(
    appearance.includes('<SettingsPickerSheet<AccentKey>'),
    'Accent Color must reuse existing SettingsPickerSheet<AccentKey>'
  );

  // 6. Verify navigation, player, playback/EQ, and settings components use accent utilities
  const mobileDock = fs.readFileSync(path.join(ROOT, 'src/components/MobileFloatingDock.tsx'), 'utf8');
  assert.ok(mobileDock.includes('wc-accent-text'), 'Mobile bottom nav active tab must use wc-accent-text');
  assert.ok(mobileDock.includes("backgroundColor: 'var(--wc-accent)'"), 'Mini-player progress bar must use var(--wc-accent)');

  const sidebar = fs.readFileSync(path.join(ROOT, 'src/components/Sidebar.tsx'), 'utf8');
  assert.ok(sidebar.includes('wc-accent-text'), 'Desktop sidebar active icon must use wc-accent-text');

  const playerBar = fs.readFileSync(path.join(ROOT, 'src/components/PlayerBar.tsx'), 'utf8');
  assert.ok(playerBar.includes("backgroundColor: 'var(--wc-accent)'"), 'Desktop player button must use var(--wc-accent)');

  const playbackSettings = fs.readFileSync(path.join(ROOT, 'src/components/settings/PlaybackSettingsSubpage.tsx'), 'utf8');
  assert.ok(playbackSettings.includes('wc-accent-bg'), 'Playback settings indicator must use wc-accent-bg');

  const eqSettings = fs.readFileSync(path.join(ROOT, 'src/components/settings/EqualizerSettingsSubpage.tsx'), 'utf8');
  assert.ok(eqSettings.includes('wc-accent-bg'), 'Equalizer settings bars must use wc-accent-bg');

  const settingsSubpages = fs.readFileSync(path.join(ROOT, 'src/components/settings/SettingsSubpages.tsx'), 'utf8');
  assert.ok(!settingsSubpages.includes('accent-[#1ed760]'), 'Settings range sliders must not hardcode #1ed760');
  assert.ok(settingsSubpages.includes('wc-accent-range'), 'Settings range sliders must use wc-accent-range');
  // App Icon selector untouched
  assert.ok(settingsSubpages.includes('SELECTABLE_APP_ICONS'), '12 App Icon selector must remain intact');

  // 7. Verify index.html pre-paint boot validates wc_accent
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes("localStorage.getItem('wc_accent')"), 'index.html must read wc_accent');
  assert.ok(
    indexHtml.includes("accent === 'crimson'") && indexHtml.includes("accent === 'emerald'"),
    'index.html must validate all 5 accent keys before applying data-accent'
  );

  console.log('PASS: All Accent Color restoration, validation, persistence, and protection tests passed.');
}

runTests();
