import {
  extractArtworkPalette,
  getCachedArtworkPalette,
  hashFallbackPalette,
  hslToRgb,
  rgbToHsl,
  type DynamicPalette,
} from './colorExtract';
// Use unified getBestArtworkUrl for playlist track artwork thumbnails
import { getBestArtworkUrl } from './audioMetadataExport';
import type { Playlist, Track } from '../types/music';

export interface PlaylistSurfaceTheme {
  /** Base solid background color behind the full-bleed playlist page */
  pageBg: string;
  /** Seamless subtle vertical/radial artwork-derived backdrop gradient */
  backdropGradient: string;
  /** Ambient radial glow layered behind the artwork hero */
  heroGlowGradient: string;
  /** Scrolled compact top bar fade scrim */
  topFadeGradient: string;
  /** Hairline track divider color */
  dividerColor: string;
  /** Extracted primary & secondary RGB channels for global --wc-dynamic-* Liquid Glass tokens */
  dynamicRgb: [number, number, number];
  dynamicSecondaryRgb: [number, number, number];
  /** Adaptive primary/secondary/muted text colors */
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  /** High-contrast primary Play pill surface & label */
  playPillBg: string;
  playPillFg: string;
  /** Translucent inline search input surface tuned for the playlist backdrop */
  searchBg: string;
  searchBorder: string;
  /** Active track highlight tint */
  activeTrackTitle: string;
}

const DEFAULT_RGB: [number, number, number] = [110, 48, 62];
const DEFAULT_SECONDARY_RGB: [number, number, number] = [74, 34, 48];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbCss([r, g, b]: [number, number, number], alpha = 1): string {
  const cr = Math.round(clamp(r, 0, 255));
  const cg = Math.round(clamp(g, 0, 255));
  const cb = Math.round(clamp(b, 0, 255));
  return alpha >= 1 ? `rgb(${cr}, ${cg}, ${cb})` : `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;
}

/**
 * Determine the primary artwork URL(s) used to derive the playlist's visual palette.
 * Respects custom playlist cover if present; otherwise pulls unique track artworks.
 */
export function resolvePlaylistArtworkSources(playlist: Playlist): {
  customCover: string | null;
  collageUrls: string[];
  primaryColorSource: string | null;
} {
  const trackArts: string[] = [];
  const seen = new Set<string>();
  for (const t of playlist.tracks) {
    const src = (getBestArtworkUrl(t) || t.artwork || '').trim();
    if (src && !seen.has(src)) {
      seen.add(src);
      trackArts.push(src);
      if (trackArts.length >= 4) break;
    }
  }

  const rawCover = (playlist.artwork || '').trim();
  // Local playlists sometimes auto-copy tracks[0].artwork into playlist.artwork when tracks are added.
  // Treat playlist.artwork as a custom cover only when it is distinct from tracks[0].artwork
  // OR when fewer than 4 unique track artworks exist to build a 2x2 collage.
  const isDistinctCustomCover =
    Boolean(rawCover) &&
    (trackArts.length < 4 || (trackArts[0] !== rawCover && playlist.source === 'youtube_music'));

  const customCover = isDistinctCustomCover ? rawCover : null;
  const primaryColorSource = customCover || trackArts[0] || rawCover || null;

  return {
    customCover,
    collageUrls: trackArts,
    primaryColorSource,
  };
}

/**
 * Extract a harmonious dominant + secondary RGB pair from the playlist artwork (or 2x2 collage).
 */
export async function extractPlaylistPalette(
  playlist: Playlist,
  signal?: AbortSignal
): Promise<{
  rgb: [number, number, number];
  secondaryRgb: [number, number, number];
}> {
  const { customCover, collageUrls, primaryColorSource } = resolvePlaylistArtworkSources(playlist);
  const seed = `${playlist.id}:${playlist.name}`;

  if (customCover) {
    const pal = await extractArtworkPalette(customCover, seed, { signal });
    return {
      rgb: pal.rgb,
      secondaryRgb: pal.secondaryRgb || pal.rgb,
    };
  }

  if (collageUrls.length >= 2) {
    // Sample up to 4 tiles in parallel and blend their dominant tones for a true collage average
    const sampleUrls = collageUrls.slice(0, 4);
    const results = await Promise.all(
      sampleUrls.map((url, idx) =>
        extractArtworkPalette(url, `${seed}_${idx}`, { signal }).catch(() => null)
      )
    );
    const valid = results.filter((p): p is DynamicPalette => Boolean(p));
    if (valid.length > 0) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let wSum = 0;
      let mostVibrant = valid[0];
      let bestSat = -1;

      for (const p of valid) {
        const [, s, l] = rgbToHsl(p.rgb[0], p.rgb[1], p.rgb[2]);
        const weight = 0.7 + s * 1.4 + (l > 0.12 && l < 0.85 ? 0.4 : 0);
        rSum += p.rgb[0] * weight;
        gSum += p.rgb[1] * weight;
        bSum += p.rgb[2] * weight;
        wSum += weight;
        if (s > bestSat) {
          bestSat = s;
          mostVibrant = p;
        }
      }

      const avgRgb: [number, number, number] = [
        Math.round(rSum / Math.max(1, wSum)),
        Math.round(gSum / Math.max(1, wSum)),
        Math.round(bSum / Math.max(1, wSum)),
      ];
      const secondary: [number, number, number] =
        mostVibrant.secondaryRgb || valid[valid.length - 1].rgb || avgRgb;
      return { rgb: avgRgb, secondaryRgb: secondary };
    }
  }

  if (primaryColorSource) {
    const pal = await extractArtworkPalette(primaryColorSource, seed, { signal });
    return {
      rgb: pal.rgb,
      secondaryRgb: pal.secondaryRgb || pal.rgb,
    };
  }

  const fallback = hashFallbackPalette(seed);
  return {
    rgb: fallback.rgb,
    secondaryRgb: fallback.secondaryRgb || fallback.rgb,
  };
}

/**
 * Synchronous initial palette lookup so the playlist opens with zero flash.
 */
export function getInitialPlaylistPalette(playlist: Playlist): {
  rgb: [number, number, number];
  secondaryRgb: [number, number, number];
} {
  const { primaryColorSource } = resolvePlaylistArtworkSources(playlist);
  if (primaryColorSource) {
    const cached = getCachedArtworkPalette(primaryColorSource);
    if (cached) {
      return {
        rgb: cached.rgb,
        secondaryRgb: cached.secondaryRgb || cached.rgb,
      };
    }
  }
  const fallback = hashFallbackPalette(`${playlist.id}:${playlist.name}`);
  return {
    rgb: fallback.rgb || DEFAULT_RGB,
    secondaryRgb: fallback.secondaryRgb || DEFAULT_SECONDARY_RGB,
  };
}

/**
 * Build the complete adaptive Light Mode / Dark Mode / AMOLED Black playlist surface theme.
 * Respects global Liquid Glass intensity level (0..100) so Soft / Balanced / Rich
 * subtly modulate tint saturation and atmosphere seamlessly.
 */
export function computePlaylistSurfaceTheme(
  rawRgb: [number, number, number],
  rawSecondaryRgb: [number, number, number],
  options: {
    isDark: boolean;
    isAmoled?: boolean;
    glassLevel?: number; // 0..100
  }
): PlaylistSurfaceTheme {
  const { isDark, isAmoled = false, glassLevel = 65 } = options;
  const glassT = clamp(glassLevel / 100, 0, 1);

  const [h1, s1] = rgbToHsl(rawRgb[0], rawRgb[1], rawRgb[2]);
  const [h2, s2] = rgbToHsl(rawSecondaryRgb[0], rawSecondaryRgb[1], rawSecondaryRgb[2]);

  if (isDark) {
    // BitChord-inspired deep moody artwork-derived canvas (e.g. rich deep burgundy / plum / slate)
    const satBoost = 0.24 + glassT * 0.16; // 0.24 (Soft) .. 0.40 (Rich)
    const sTop = clamp(s1 * 0.78 + 0.08, 0.14, satBoost + 0.18);
    const sMid = clamp(s1 * 0.72 + 0.06, 0.12, satBoost + 0.14);
    const sBot = clamp(s2 * 0.62 + 0.04, 0.08, satBoost + 0.08);

    const topL = isAmoled ? 0.095 : 0.145 + glassT * 0.025;
    const midL = isAmoled ? 0.055 : 0.105 + glassT * 0.015;
    const botL = isAmoled ? 0.02 : 0.068;

    const topRgb = hslToRgb(h1, sTop, topL);
    const midRgb = hslToRgb(h1, sMid, midL);
    const botRgb = hslToRgb(h2, sBot, botL);
    const glowRgb = hslToRgb(h1, clamp(s1 * 0.9 + 0.12, 0.22, 0.68), 0.34);
    const dynamicRgb = hslToRgb(h1, clamp(s1 * 0.85 + 0.1, 0.2, 0.64), 0.42);
    const dynamicSecondaryRgb = hslToRgb(h2, clamp(s2 * 0.8 + 0.08, 0.16, 0.56), 0.32);

    return {
      pageBg: rgbCss(botRgb),
      backdropGradient: `linear-gradient(180deg, ${rgbCss(topRgb)} 0%, ${rgbCss(midRgb)} 46%, ${rgbCss(botRgb)} 100%)`,
      heroGlowGradient: `radial-gradient(88% 58% at 50% 18%, ${rgbCss(glowRgb, 0.26 + glassT * 0.14)} 0%, ${rgbCss(midRgb, 0.08)} 56%, transparent 100%)`,
      topFadeGradient: `linear-gradient(180deg, ${rgbCss(topRgb, 0.84)} 0%, ${rgbCss(topRgb, 0.44)} 58%, transparent 100%)`,
      dividerColor: 'rgba(255, 255, 255, 0.09)',
      dynamicRgb,
      dynamicSecondaryRgb,
      textPrimary: '#FFFFFF',
      textSecondary: 'rgba(255, 255, 255, 0.72)',
      textMuted: 'rgba(255, 255, 255, 0.54)',
      playPillBg: '#FFFFFF',
      playPillFg: '#101014',
      searchBg: 'rgba(255, 255, 255, 0.11)',
      searchBorder: 'rgba(255, 255, 255, 0.18)',
      activeTrackTitle: '#FFFFFF',
    };
  }

  // Light Mode: luminous airy artwork-derived pastel canvas — crisp dark typography, never inverted dark
  const sTopLight = clamp(s1 * 0.48 + 0.08, 0.12, 0.34 + glassT * 0.14);
  const sMidLight = clamp(s1 * 0.34 + 0.05, 0.08, 0.24 + glassT * 0.1);
  const sBotLight = clamp(s2 * 0.22 + 0.03, 0.05, 0.16);

  const topRgb = hslToRgb(h1, sTopLight, 0.89 - glassT * 0.025);
  const midRgb = hslToRgb(h1, sMidLight, 0.935 - glassT * 0.015);
  const botRgb = hslToRgb(h2, sBotLight, 0.968);
  const glowRgb = hslToRgb(h1, clamp(s1 * 0.7 + 0.12, 0.2, 0.58), 0.72);
  const dynamicRgb = hslToRgb(h1, clamp(s1 * 0.72 + 0.12, 0.18, 0.58), 0.54);
  const dynamicSecondaryRgb = hslToRgb(h2, clamp(s2 * 0.65 + 0.1, 0.14, 0.52), 0.6);

  return {
    pageBg: rgbCss(botRgb),
    backdropGradient: `linear-gradient(180deg, ${rgbCss(topRgb)} 0%, ${rgbCss(midRgb)} 46%, ${rgbCss(botRgb)} 100%)`,
    heroGlowGradient: `radial-gradient(88% 58% at 50% 18%, ${rgbCss(glowRgb, 0.22 + glassT * 0.12)} 0%, ${rgbCss(midRgb, 0.06)} 56%, transparent 100%)`,
    topFadeGradient: `linear-gradient(180deg, ${rgbCss(topRgb, 0.86)} 0%, ${rgbCss(topRgb, 0.46)} 58%, transparent 100%)`,
    dividerColor: 'rgba(15, 18, 28, 0.09)',
    dynamicRgb,
    dynamicSecondaryRgb,
    textPrimary: '#111116',
    textSecondary: 'rgba(17, 17, 22, 0.68)',
    textMuted: 'rgba(17, 17, 22, 0.50)',
    playPillBg: '#111116',
    playPillFg: '#FFFFFF',
    searchBg: 'rgba(255, 255, 255, 0.64)',
    searchBorder: 'rgba(15, 18, 28, 0.12)',
    activeTrackTitle: '#111116',
  };
}

/**
 * Format total playlist duration in BitChord style ("1h 7m", "42m", "< 1m").
 */
export function formatPlaylistDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce(
    (sum, t) => sum + (Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0),
    0
  );
  if (totalSec <= 0) return '0m';
  const totalMins = Math.floor(totalSec / 60);
  if (totalMins < 1) return `${Math.round(totalSec)}s`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}
