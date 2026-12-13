import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SELECTABLE_APP_ICON,
  DEFAULT_WAVECHORD_BRAND_ICON,
  LOCAL_STORAGE_APP_ICON_KEY,
  SELECTABLE_APP_ICONS,
  applyBrowserFavicon,
  applySelectableAppIcon,
  getAppIconAsset,
  readPersistedAppIconId,
  resolveSelectedAppIcon,
  subscribeAppIconChange,
  writePersistedAppIconId,
} from '../src/lib/appIcons';
import { stripAccountScopedPreferences } from '../src/lib/db';
import type { UserPreferences } from '../src/types/music';

// --- Minimal browser localStorage + document mock for Node test runtime ---
function createMockLocalStorage() {
  const store = new Map<string, string>();
  return {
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
  };
}

interface MockLinkEl {
  attrs: Record<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

function createMockLink(initial: Record<string, string>): MockLinkEl {
  const attrs: Record<string, string> = { ...initial };
  return {
    attrs,
    setAttribute(name: string, value: string) {
      attrs[name] = value;
    },
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

const mockStorage = createMockLocalStorage();
const listeners = new Map<string, Set<(ev: any) => void>>();
const faviconLink = createMockLink({
  rel: 'icon',
  type: 'image/svg+xml',
  href: '/icon.svg',
});
const appleTouchLink = createMockLink({
  rel: 'apple-touch-icon',
  href: '/apple-touch-icon.png',
});

(globalThis as any).window = {
  localStorage: mockStorage,
  addEventListener(type: string, fn: (ev: any) => void) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(fn);
  },
  removeEventListener(type: string, fn: (ev: any) => void) {
    listeners.get(type)?.delete(fn);
  },
};

(globalThis as any).document = {
  querySelectorAll(selector: string) {
    if (selector === "link[rel*='icon']") return [faviconLink, appleTouchLink];
    if (selector === "link[rel='apple-touch-icon']") return [appleTouchLink];
    return [];
  },
  head: {
    appendChild() {},
  },
};

const ROOT = process.cwd();

async function runTests() {
  // 1. Verify all 12 selectable icons & PNG assets exist
  assert.equal(SELECTABLE_APP_ICONS.length, 12, 'Expected exactly 12 selectable app icons');
  assert.equal(DEFAULT_SELECTABLE_APP_ICON.id, 'crimson-classic');
  assert.equal(DEFAULT_WAVECHORD_BRAND_ICON, '/app-icons/icon-01-crimson-classic.png');
  for (const icon of SELECTABLE_APP_ICONS) {
    const assetPath = path.join(ROOT, 'public', icon.img.replace(/^\//, ''));
    assert.ok(fs.existsSync(assetPath), `Missing public icon asset: ${assetPath}`);
  }

  // 2. Fresh state defaults to Crimson Classic without any legacy logo
  mockStorage.clear();
  assert.equal(readPersistedAppIconId(), null);
  assert.equal(resolveSelectedAppIcon().id, 'crimson-classic');
  assert.equal(getAppIconAsset('Default'), '/app-icons/icon-01-crimson-classic.png');
  assert.equal(getAppIconAsset(undefined), '/app-icons/icon-01-crimson-classic.png');

  // 3. Selecting Obsidian Glow updates storage, subscribers, asset resolution, and browser favicon
  const receivedEvents: Array<string | null> = [];
  const unsubscribe = subscribeAppIconChange((iconId) => receivedEvents.push(iconId));

  const resObsidian = await applySelectableAppIcon('obsidian-glow');
  assert.equal(resObsidian.iconId, 'obsidian-glow');
  assert.equal(resObsidian.changed, true);
  assert.equal(mockStorage.getItem(LOCAL_STORAGE_APP_ICON_KEY), 'obsidian-glow');
  assert.equal(resolveSelectedAppIcon().id, 'obsidian-glow');
  assert.equal(getAppIconAsset(), '/app-icons/icon-06-obsidian-glow.png');
  assert.equal(faviconLink.getAttribute('href'), '/app-icons/icon-06-obsidian-glow.png');
  assert.equal(faviconLink.getAttribute('type'), 'image/png');
  assert.equal(appleTouchLink.getAttribute('href'), '/app-icons/icon-06-obsidian-glow.png');
  assert.deepEqual(receivedEvents, ['obsidian-glow']);

  // 4. Logout / account switch / reload MUST NOT reset or override device-persisted icon
  const accountPrefs = {
    theme: 'dark',
    accent: 'rose',
    appIcon: 'obsidian-glow',
    audioQuality: 'high',
    recentSearches: ['test'],
  } as unknown as UserPreferences;
  const afterLogoutPrefs = stripAccountScopedPreferences(accountPrefs);
  assert.equal(afterLogoutPrefs.appIcon, 'obsidian-glow', 'Logout must preserve appIcon');
  assert.equal(
    resolveSelectedAppIcon('Default').id,
    'obsidian-glow',
    'Device-persisted icon must take precedence over Default account preference'
  );
  assert.equal(
    resolveSelectedAppIcon('silver-classic').id,
    'obsidian-glow',
    'Device-persisted icon must take precedence when switching to another account'
  );
  assert.equal(
    getAppIconAsset('Default'),
    '/app-icons/icon-06-obsidian-glow.png',
    'Login screen brand icon after logout must retain Obsidian Glow'
  );

  // 5. Switching to Crimson Classic updates immediately and syncs favicon
  const resCrimson = await applySelectableAppIcon('crimson-classic');
  assert.equal(resCrimson.iconId, 'crimson-classic');
  assert.equal(resCrimson.changed, true);
  assert.equal(mockStorage.getItem(LOCAL_STORAGE_APP_ICON_KEY), 'crimson-classic');
  assert.equal(resolveSelectedAppIcon().id, 'crimson-classic');
  assert.equal(faviconLink.getAttribute('href'), '/app-icons/icon-01-crimson-classic.png');
  assert.equal(faviconLink.getAttribute('type'), 'image/png');
  assert.deepEqual(receivedEvents, ['obsidian-glow', 'crimson-classic']);
  unsubscribe();

  // Direct applyBrowserFavicon check
  applyBrowserFavicon('/app-icons/icon-12-pearl-satin.png');
  assert.equal(faviconLink.getAttribute('href'), '/app-icons/icon-12-pearl-satin.png');
  assert.equal(appleTouchLink.getAttribute('href'), '/app-icons/icon-12-pearl-satin.png');

  // Invalid values do not corrupt device storage
  writePersistedAppIconId('obsidian-glow');
  await assert.rejects(() => applySelectableAppIcon('non-existent-icon'));
  assert.equal(readPersistedAppIconId(), 'obsidian-glow');

  // 6. Verify index.html synchronous boot script maps all 12 icons and removes legacy /icon.svg
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('/icon.svg'), 'index.html must not reference legacy /icon.svg');
  assert.ok(
    indexHtml.includes(LOCAL_STORAGE_APP_ICON_KEY),
    'index.html boot script must read wavechord_selected_app_icon_v2'
  );
  for (const icon of SELECTABLE_APP_ICONS) {
    assert.ok(indexHtml.includes(`'${icon.id}': '${icon.img}'`), `index.html missing icon map entry for ${icon.id}`);
  }

  // 7. Verify Login, Sidebar, and App loading screen use useSelectedAppIcon and no legacy waveform logo
  const brandFiles = [
    'src/components/AuthModal.tsx',
    'src/components/Sidebar.tsx',
    'src/App.tsx',
  ];
  for (const relPath of brandFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(
      content.includes('useSelectedAppIcon'),
      `${relPath} must read WaveChord brand icon via useSelectedAppIcon`
    );
    assert.ok(
      !content.includes('file_0000000034c48211960d36c80dfc3dae_0d609a3b.png'),
      `${relPath} must not reference legacy WaveChord waveform logo`
    );
  }

  // Confirm Home greeting restores original theme-aware headphones logo (NOT bound to selectable App Icon)
  const homeView = fs.readFileSync(path.join(ROOT, 'src/views/HomeView.tsx'), 'utf8');
  assert.ok(
    homeView.includes('getWaveChordHeaderLogoSrc'),
    'HomeView.tsx greeting must use the original theme-aware headphones logo via getWaveChordHeaderLogoSrc'
  );
  assert.ok(
    !homeView.includes('useSelectedAppIcon'),
    'HomeView.tsx greeting must not be bound to useSelectedAppIcon'
  );

  // Confirm WaveChord AI logo remains untouched
  const aiView = fs.readFileSync(path.join(ROOT, 'src/views/WaveChordAiView.tsx'), 'utf8');
  const searchView = fs.readFileSync(path.join(ROOT, 'src/views/SearchView.tsx'), 'utf8');
  assert.ok(aiView.includes('WAVECHORD_AI_LOGO'), 'WaveChord AI logo in WaveChordAiView must remain intact');
  assert.ok(searchView.includes('WAVECHORD_AI_LOGO'), 'WaveChord AI logo in SearchView must remain intact');

  // 8. Verify Android manifest, Capacitor plugin, MainActivity, and all 12 native icon resource sets
  const manifestPath = path.join(ROOT, 'android/app/src/main/AndroidManifest.xml');
  const pluginPath = path.join(
    ROOT,
    'android/app/src/main/java/com/wavechord/app/bridge/WaveChordAppIconPlugin.kt'
  );
  const mainActivityPath = path.join(
    ROOT,
    'android/app/src/main/java/com/wavechord/app/MainActivity.kt'
  );

  const manifestXml = fs.readFileSync(manifestPath, 'utf8');
  const pluginKt = fs.readFileSync(pluginPath, 'utf8');
  const mainActivityKt = fs.readFileSync(mainActivityPath, 'utf8');

  assert.ok(
    !manifestXml.includes('@drawable/ic_wavechord_logo'),
    'AndroidManifest.xml must not use legacy @drawable/ic_wavechord_logo'
  );
  assert.ok(
    manifestXml.includes('android:icon="@mipmap/ic_launcher_wc_01"'),
    'AndroidManifest.xml must default application & DefaultLauncherAlias to Crimson Classic (@mipmap/ic_launcher_wc_01)'
  );
  assert.ok(
    mainActivityKt.includes('WaveChordAppIconPlugin.ensurePersistedLauncherIconApplied(applicationContext)'),
    'MainActivity.kt must reconcile persisted launcher icon on startup'
  );
  assert.ok(
    pluginKt.includes('fun ensurePersistedLauncherIconApplied(context: Context)'),
    'WaveChordAppIconPlugin.kt must expose ensurePersistedLauncherIconApplied'
  );

  const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  SELECTABLE_APP_ICONS.forEach((icon, index) => {
    const num = String(index + 1).padStart(2, '0');
    const shortAlias = icon.androidAlias.replace(/^com\.wavechord\.app/, '');
    assert.ok(
      manifestXml.includes(`android:name="${shortAlias}"`),
      `AndroidManifest.xml missing activity-alias ${shortAlias}`
    );
    assert.ok(
      pluginKt.includes(`"${icon.id}"`),
      `WaveChordAppIconPlugin.kt missing iconId ${icon.id}`
    );
    assert.ok(
      pluginKt.includes(`"${shortAlias.replace(/^\./, '$MANIFEST_NAMESPACE.')}"`),
      `WaveChordAppIconPlugin.kt missing alias mapping for ${icon.androidAlias}`
    );

    const resRoot = path.join(ROOT, 'android/app/src/main/res');
    const adaptiveXml = path.join(resRoot, 'mipmap-anydpi-v26', `ic_launcher_wc_${num}.xml`);
    const adaptiveRoundXml = path.join(resRoot, 'mipmap-anydpi-v26', `ic_launcher_wc_${num}_round.xml`);
    const adaptiveDrawable = path.join(resRoot, 'drawable-nodpi', `ic_launcher_wc_${num}_adaptive.png`);
    assert.ok(fs.existsSync(adaptiveXml), `Missing adaptive icon XML: ${adaptiveXml}`);
    assert.ok(fs.existsSync(adaptiveRoundXml), `Missing round adaptive icon XML: ${adaptiveRoundXml}`);
    assert.ok(fs.existsSync(adaptiveDrawable), `Missing adaptive foreground PNG: ${adaptiveDrawable}`);

    for (const density of densities) {
      const legacyPng = path.join(resRoot, `mipmap-${density}`, `ic_launcher_wc_${num}.png`);
      const legacyRoundPng = path.join(resRoot, `mipmap-${density}`, `ic_launcher_wc_${num}_round.png`);
      assert.ok(fs.existsSync(legacyPng), `Missing ${density} icon PNG: ${legacyPng}`);
      assert.ok(fs.existsSync(legacyRoundPng), `Missing ${density} round icon PNG: ${legacyRoundPng}`);
    }
  });

  console.log('PASS: All Global App Icon synchronization & Android resource parity tests passed.');
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
