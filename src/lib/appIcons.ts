import { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';

export interface SelectableAppIcon {
  id: string;
  label: string;
  img: string;
  androidAlias: string;
}

/**
 * All 12 user-selectable WaveChord App Icon variants displayed in
 * Settings -> Miscellaneous -> App Icon and mapped 1:1 to Android
 * `<activity-alias>` entries in AndroidManifest.xml.
 */
export const SELECTABLE_APP_ICONS: readonly SelectableAppIcon[] = [
  {
    id: 'crimson-classic',
    label: 'Crimson Classic',
    img: '/app-icons/icon-01-crimson-classic.png',
    androidAlias: 'com.wavechord.app.launcher.Icon01CrimsonClassicAlias',
  },
  {
    id: 'crimson-glow',
    label: 'Crimson Glow',
    img: '/app-icons/icon-02-crimson-glow.png',
    androidAlias: 'com.wavechord.app.launcher.Icon02CrimsonGlowAlias',
  },
  {
    id: 'silver-classic',
    label: 'Silver Classic',
    img: '/app-icons/icon-03-silver-classic.png',
    androidAlias: 'com.wavechord.app.launcher.Icon03SilverClassicAlias',
  },
  {
    id: 'frosted-glass',
    label: 'Frosted Glass',
    img: '/app-icons/icon-04-frosted-glass.png',
    androidAlias: 'com.wavechord.app.launcher.Icon04FrostedGlassAlias',
  },
  {
    id: 'obsidian-pink',
    label: 'Obsidian Pink',
    img: '/app-icons/icon-05-obsidian-pink.png',
    androidAlias: 'com.wavechord.app.launcher.Icon05ObsidianPinkAlias',
  },
  {
    id: 'obsidian-glow',
    label: 'Obsidian Glow',
    img: '/app-icons/icon-06-obsidian-glow.png',
    androidAlias: 'com.wavechord.app.launcher.Icon06ObsidianGlowAlias',
  },
  {
    id: 'ruby-glass',
    label: 'Ruby Glass',
    img: '/app-icons/icon-07-ruby-glass.png',
    androidAlias: 'com.wavechord.app.launcher.Icon07RubyGlassAlias',
  },
  {
    id: 'matte-graphite',
    label: 'Matte Graphite',
    img: '/app-icons/icon-08-matte-graphite.png',
    androidAlias: 'com.wavechord.app.launcher.Icon08MatteGraphiteAlias',
  },
  {
    id: 'liquid-onyx',
    label: 'Liquid Onyx',
    img: '/app-icons/icon-09-liquid-onyx.png',
    androidAlias: 'com.wavechord.app.launcher.Icon09LiquidOnyxAlias',
  },
  {
    id: 'glossy-rose',
    label: 'Glossy Rose',
    img: '/app-icons/icon-10-glossy-rose.png',
    androidAlias: 'com.wavechord.app.launcher.Icon10GlossyRoseAlias',
  },
  {
    id: 'pure-white',
    label: 'Pure White',
    img: '/app-icons/icon-11-pure-white.png',
    androidAlias: 'com.wavechord.app.launcher.Icon11PureWhiteAlias',
  },
  {
    id: 'pearl-satin',
    label: 'Pearl Satin',
    img: '/app-icons/icon-12-pearl-satin.png',
    androidAlias: 'com.wavechord.app.launcher.Icon12PearlSatinAlias',
  },
] as const;

export const DEFAULT_SELECTABLE_APP_ICON: SelectableAppIcon = SELECTABLE_APP_ICONS[0];

/**
 * Default WaveChord brand asset (Crimson Classic) when no custom icon has been chosen yet.
 */
export const DEFAULT_WAVECHORD_BRAND_ICON = DEFAULT_SELECTABLE_APP_ICON.img;

export const APP_ICON_MAP: Record<string, string> = Object.fromEntries([
  ['Default', DEFAULT_SELECTABLE_APP_ICON.img],
  ...SELECTABLE_APP_ICONS.map((icon) => [icon.id, icon.img]),
]);

const SELECTABLE_ICON_ID_SET = new Set(SELECTABLE_APP_ICONS.map((icon) => icon.id));
export const LOCAL_STORAGE_APP_ICON_KEY = 'wavechord_selected_app_icon_v2';
const appIconChangeListeners = new Set<(iconId: string | null) => void>();

function notifyAppIconChangeListeners(iconId: string | null): void {
  for (const listener of appIconChangeListeners) {
    try {
      listener(iconId);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function isSelectableAppIconId(id?: string | null): id is string {
  return Boolean(id && SELECTABLE_ICON_ID_SET.has(id));
}

export function getSelectableAppIconById(id?: string | null): SelectableAppIcon | undefined {
  if (!id) return undefined;
  return SELECTABLE_APP_ICONS.find((icon) => icon.id === id);
}

export function readPersistedAppIconId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LOCAL_STORAGE_APP_ICON_KEY);
    return isSelectableAppIconId(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Updates browser favicon and Apple touch icon links immediately with correct PNG MIME type.
 */
export function applyBrowserFavicon(iconUrl: string): void {
  if (typeof document === 'undefined' || !iconUrl) return;
  try {
    const iconLinks = document.querySelectorAll("link[rel*='icon']");
    if (iconLinks.length > 0) {
      iconLinks.forEach((link) => {
        link.setAttribute('href', iconUrl);
        if (link.getAttribute('rel') !== 'apple-touch-icon') {
          link.setAttribute('type', 'image/png');
        }
      });
    } else if (document.head) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.type = 'image/png';
      link.href = iconUrl;
      document.head.appendChild(link);
    }
    const touchLinks = document.querySelectorAll("link[rel='apple-touch-icon']");
    touchLinks.forEach((link) => {
      link.setAttribute('href', iconUrl);
    });
  } catch {
    // Ignore restricted DOM environments
  }
}

export function writePersistedAppIconId(iconId: string | null): void {
  const validId = iconId && isSelectableAppIconId(iconId) ? iconId : null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (validId) {
        window.localStorage.setItem(LOCAL_STORAGE_APP_ICON_KEY, validId);
      } else {
        window.localStorage.removeItem(LOCAL_STORAGE_APP_ICON_KEY);
      }
    }
  } catch {
    // Ignore restricted storage environments
  }
  const resolved = getSelectableAppIconById(validId) || DEFAULT_SELECTABLE_APP_ICON;
  applyBrowserFavicon(resolved.img);
  notifyAppIconChangeListeners(validId);
}

/**
 * Single source of truth for the active App Icon.
 * Device-level local storage always takes precedence over account/session preferences
 * so logging out, logging in, or switching accounts never resets the chosen icon.
 */
export function resolveSelectedAppIcon(preferredIconId?: string | null): SelectableAppIcon {
  const persisted = readPersistedAppIconId();
  if (persisted) {
    return getSelectableAppIconById(persisted) || DEFAULT_SELECTABLE_APP_ICON;
  }
  if (isSelectableAppIconId(preferredIconId)) {
    return getSelectableAppIconById(preferredIconId) || DEFAULT_SELECTABLE_APP_ICON;
  }
  return DEFAULT_SELECTABLE_APP_ICON;
}

/**
 * Resolves the active WaveChord App Icon image path from the single source of truth.
 */
export function getAppIconAsset(preferredIconId?: string | null): string {
  return resolveSelectedAppIcon(preferredIconId).img;
}

export function subscribeAppIconChange(
  listener: (iconId: string | null) => void
): () => void {
  appIconChangeListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === LOCAL_STORAGE_APP_ICON_KEY) {
      listener(isSelectableAppIconId(event.newValue) ? event.newValue : null);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }
  return () => {
    appIconChangeListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

/**
 * React hook subscribed to the device-level App Icon selection state.
 * Restores synchronously from localStorage before first render to prevent any old-logo flash.
 */
export function useSelectedAppIcon(preferredIconId?: string | null): SelectableAppIcon {
  const [persistedId, setPersistedId] = useState<string | null>(() => readPersistedAppIconId());

  useEffect(() => {
    return subscribeAppIconChange((nextId) => {
      setPersistedId(nextId);
    });
  }, []);

  if (persistedId && isSelectableAppIconId(persistedId)) {
    return getSelectableAppIconById(persistedId) || DEFAULT_SELECTABLE_APP_ICON;
  }
  return resolveSelectedAppIcon(preferredIconId);
}

export interface NativeAppIconStatus {
  supported: boolean;
  platform: string;
  activeIconId: string;
  activeAlias: string;
  isDefault: boolean;
  availableIconIds: string[];
}

export interface ApplyAppIconResult {
  appliedNative: boolean;
  changed: boolean;
  iconId: string;
  requiresLauncherRefresh: boolean;
}

interface WaveChordAppIconPluginInterface {
  getIconStatus(): Promise<NativeAppIconStatus>;
  setAppIcon(options: { iconId: string }): Promise<{
    applied: boolean;
    changed: boolean;
    iconId: string;
    aliasName: string;
    isDefault: boolean;
    requiresLauncherRefresh: boolean;
  }>;
  resetToDefaultIcon(): Promise<{
    applied: boolean;
    changed: boolean;
    iconId: string;
    aliasName: string;
    isDefault: boolean;
    requiresLauncherRefresh: boolean;
  }>;
}

const WaveChordAppIcon = registerPlugin<WaveChordAppIconPluginInterface>('WaveChordAppIcon');

export function isAndroidNativeAppIconSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function getNativeAndroidAppIconStatus(): Promise<NativeAppIconStatus | null> {
  if (!isAndroidNativeAppIconSupported()) return null;
  try {
    return await WaveChordAppIcon.getIconStatus();
  } catch {
    return null;
  }
}

export async function applySelectableAppIcon(iconId: string): Promise<ApplyAppIconResult> {
  if (!isSelectableAppIconId(iconId)) {
    throw new Error(`Invalid app icon selection: ${iconId}`);
  }

  if (isAndroidNativeAppIconSupported()) {
    const res = await WaveChordAppIcon.setAppIcon({ iconId });
    writePersistedAppIconId(iconId);
    return {
      appliedNative: true,
      changed: res.changed,
      iconId: res.iconId,
      requiresLauncherRefresh: res.requiresLauncherRefresh,
    };
  }

  // Browser / PWA preview: save selection locally and update browser favicon immediately.
  const previous = readPersistedAppIconId();
  writePersistedAppIconId(iconId);
  return {
    appliedNative: false,
    changed: previous !== iconId,
    iconId,
    requiresLauncherRefresh: false,
  };
}

/**
 * Reconciles the native Android launcher alias with WebView localStorage on startup
 * (independent of authentication state), preserving selections across restarts and upgrades.
 */
export async function syncAppIconWithNativeAndroid(): Promise<string | null> {
  const persisted = readPersistedAppIconId();
  if (!isAndroidNativeAppIconSupported()) {
    return persisted;
  }

  const status = await getNativeAndroidAppIconStatus();
  if (!status) {
    return persisted;
  }

  if (!status.isDefault && isSelectableAppIconId(status.activeIconId)) {
    if (persisted !== status.activeIconId) {
      writePersistedAppIconId(status.activeIconId);
    }
    return status.activeIconId;
  }

  if (persisted && isSelectableAppIconId(persisted)) {
    try {
      await WaveChordAppIcon.setAppIcon({ iconId: persisted });
    } catch {
      // Non-fatal if launcher alias switch is deferred
    }
    return persisted;
  }

  return persisted;
}
