import type { ThemeMode } from '../types/music';

/**
 * Official WaveChord transparent headphones logo assets for the Home header:
 * - Light theme uses the pure black headphones PNG.
 * - Dark / AMOLED themes use the pure white headphones PNG.
 */
export const WAVECHORD_HEADER_LIGHT_LOGO = '/assets/aistudio/IMG_20261213_112959_7b45c035.png';
export const WAVECHORD_HEADER_DARK_LOGO = '/assets/aistudio/IMG_20261213_112947_7d3f3736.png';
export const WAVECHORD_AI_LOGO = '/assets/aistudio/file_0000000056948211bc9945da80dbe627_0a2e2ca3.png';

export function resolveIsDarkTheme(themeMode: ThemeMode, systemPrefersDark: boolean): boolean {
  if (themeMode === 'system') return systemPrefersDark;
  return themeMode === 'dark' || themeMode === 'amoled';
}

export function getWaveChordHeaderLogoSrc(
  themeMode: ThemeMode,
  systemPrefersDark: boolean
): string {
  return resolveIsDarkTheme(themeMode, systemPrefersDark)
    ? WAVECHORD_HEADER_DARK_LOGO
    : WAVECHORD_HEADER_LIGHT_LOGO;
}

export function getTimeGreetingText(hour: number, firstName?: string): string {
  const normalizedHour = ((Math.floor(hour) % 24) + 24) % 24;
  const base =
    normalizedHour >= 5 && normalizedHour < 12
      ? 'Good morning'
      : normalizedHour >= 12 && normalizedHour < 17
        ? 'Good afternoon'
        : 'Good evening';

  const cleanName = (firstName || '').trim();
  return cleanName ? `${base}, ${cleanName}` : base;
}
