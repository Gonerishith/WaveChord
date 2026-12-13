declare const __WAVECHORD_APP_VERSION__: string | undefined;

export interface SettingsFooterLinkEntry {
  id:
    | 'github'
    | 'developer'
    | 'discord'
    | 'website'
    | 'youtubeMusic'
    | 'listenTogetherBackend';
  label: string;
  url: string | null;
}

export const WAVECHORD_APP_NAME = 'WaveChord';

export const WAVECHORD_APP_VERSION: string =
  typeof __WAVECHORD_APP_VERSION__ === 'string' && __WAVECHORD_APP_VERSION__.trim()
    ? __WAVECHORD_APP_VERSION__.trim()
    : '1.0.0';

/**
 * Validates that a configured external URL is a safe public HTTPS destination.
 * Rejects placeholders ("#"), non-HTTPS schemes, embedded credentials, and private/local hosts.
 */
export function sanitizePublicExternalUrl(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '#') return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '0.0.0.0' ||
      host === '::1'
    ) {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

function readPublicLinkEnv(key: string): string | null {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return sanitizePublicExternalUrl(env?.[key]);
  } catch {
    return null;
  }
}

/**
 * Configurable public destinations for the Settings footer.
 * Any unconfigured entry resolves to `null` and renders as non-clickable text.
 */
export const WAVECHORD_PUBLIC_LINKS = {
  github:
    readPublicLinkEnv('VITE_WAVECHORD_GITHUB_URL') ??
    sanitizePublicExternalUrl('https://github.com/Gonerishith/WaveChord'),
  developer:
    readPublicLinkEnv('VITE_WAVECHORD_DEVELOPER_URL') ??
    sanitizePublicExternalUrl('https://github.com/Gonerishith'),
  discord: readPublicLinkEnv('VITE_WAVECHORD_DISCORD_URL'),
  website: readPublicLinkEnv('VITE_WAVECHORD_WEBSITE_URL'),
  youtubeMusic: readPublicLinkEnv('VITE_WAVECHORD_YTM_URL'),
  listenTogetherBackend: readPublicLinkEnv('VITE_WAVECHORD_LISTEN_TOGETHER_BACKEND_URL'),
} as const;

export const SETTINGS_FOOTER_PRIMARY_LINKS: readonly SettingsFooterLinkEntry[] = [
  { id: 'github', label: 'GitHub', url: WAVECHORD_PUBLIC_LINKS.github },
  { id: 'developer', label: 'Developer', url: WAVECHORD_PUBLIC_LINKS.developer },
  { id: 'discord', label: 'Discord', url: WAVECHORD_PUBLIC_LINKS.discord },
  { id: 'website', label: 'Website', url: WAVECHORD_PUBLIC_LINKS.website },
];

export const SETTINGS_FOOTER_SECONDARY_LINKS: readonly SettingsFooterLinkEntry[] = [
  { id: 'youtubeMusic', label: 'YouTube Music', url: WAVECHORD_PUBLIC_LINKS.youtubeMusic },
  {
    id: 'listenTogetherBackend',
    label: 'Listen Together Backend',
    url: WAVECHORD_PUBLIC_LINKS.listenTogetherBackend,
  },
];
