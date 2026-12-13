import type { AccentKey } from '../types/music';

export interface AccentPresetMeta {
  id: AccentKey;
  label: string;
  swatch: string;
  lightText: string;
  darkText: string;
}

/**
 * The five built-in WaveChord accent presets matching `[data-accent="..."]`
 * token blocks in `src/index.css` and `AccentKey` in `src/types/music.ts`.
 */
export const ACCENT_PRESETS: readonly AccentPresetMeta[] = [
  {
    id: 'amber',
    label: 'Amber',
    swatch: '#f59e0b',
    lightText: '#c26d04',
    darkText: '#fbbf24',
  },
  {
    id: 'crimson',
    label: 'Crimson',
    swatch: '#f43f5e',
    lightText: '#e11d48',
    darkText: '#fb7185',
  },
  {
    id: 'cobalt',
    label: 'Cobalt',
    swatch: '#3b82f6',
    lightText: '#2563eb',
    darkText: '#60a5fa',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#10b981',
    lightText: '#059669',
    darkText: '#34d399',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#8b5cf6',
    lightText: '#7c3aed',
    darkText: '#a78bfa',
  },
] as const;

export const DEFAULT_ACCENT_KEY: AccentKey = 'amber';
export const LOCAL_STORAGE_ACCENT_KEY = 'wc_accent';

const VALID_ACCENT_SET = new Set<string>(ACCENT_PRESETS.map((p) => p.id));

export function isValidAccentKey(value: unknown): value is AccentKey {
  return typeof value === 'string' && VALID_ACCENT_SET.has(value);
}

export function normalizeAccentKey(
  value: unknown,
  fallback: AccentKey = DEFAULT_ACCENT_KEY
): AccentKey {
  return isValidAccentKey(value) ? value : fallback;
}

export function getAccentPreset(key: unknown): AccentPresetMeta {
  const valid = normalizeAccentKey(key);
  return ACCENT_PRESETS.find((p) => p.id === valid) || ACCENT_PRESETS[0];
}

export function readPersistedAccentKey(): AccentKey | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LOCAL_STORAGE_ACCENT_KEY);
    return isValidAccentKey(raw) ? raw : null;
  } catch {
    return null;
  }
}
