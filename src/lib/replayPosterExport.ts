import {
  REPLAY_BRAND_LOGO_URL,
  REPLAY_FONT_STACK,
  drawReplayBrandOnCanvas,
} from '../components/replay/ReplayBrandMark';
import { androidAudioBridge } from './androidAudioBridge';
import { getBestArtworkUrl } from './audioMetadataExport';
import type { ReplayMetricsSummary, ReplayTimeRange } from './replayStats';

export type ReplayStorySlideId =
  | 'intro'
  | 'listening_time'
  | 'top_artist'
  | 'top_song'
  | 'top_album'
  | 'top_genres'
  | 'summary';

export interface ReplayStoryGradientSpec {
  topColor: string;
  midColor: string;
  bottomColor: string;
  glowColor: string;
  cssBackground: string;
}

export const REPLAY_STORY_GRADIENTS: Record<ReplayStorySlideId, ReplayStoryGradientSpec> = {
  intro: {
    topColor: '#0D4368',
    midColor: '#0B243B',
    bottomColor: '#131622',
    glowColor: 'rgba(30, 122, 180, 0.34)',
    cssBackground:
      'radial-gradient(90% 55% at 50% 24%, rgba(30, 122, 180, 0.34) 0%, transparent 70%), linear-gradient(160deg, #0D4368 0%, #0B243B 54%, #131622 100%)',
  },
  listening_time: {
    topColor: '#41206B',
    midColor: '#27173E',
    bottomColor: '#15121E',
    glowColor: 'rgba(128, 70, 214, 0.28)',
    cssBackground:
      'radial-gradient(90% 55% at 50% 24%, rgba(128, 70, 214, 0.28) 0%, transparent 70%), linear-gradient(160deg, #41206B 0%, #27173E 54%, #15121E 100%)',
  },
  top_artist: {
    topColor: '#505054',
    midColor: '#303033',
    bottomColor: '#161618',
    glowColor: 'rgba(180, 180, 190, 0.14)',
    cssBackground:
      'radial-gradient(85% 50% at 50% 24%, rgba(190, 190, 200, 0.14) 0%, transparent 70%), linear-gradient(160deg, #505054 0%, #303033 52%, #161618 100%)',
  },
  top_song: {
    topColor: '#761157',
    midColor: '#450B38',
    bottomColor: '#1E0A1B',
    glowColor: 'rgba(205, 34, 145, 0.28)',
    cssBackground:
      'radial-gradient(85% 50% at 50% 24%, rgba(205, 34, 145, 0.28) 0%, transparent 70%), linear-gradient(160deg, #761157 0%, #450B38 54%, #1E0A1B 100%)',
  },
  top_album: {
    topColor: '#6D5E0D',
    midColor: '#433A0A',
    bottomColor: '#1A1809',
    glowColor: 'rgba(196, 168, 22, 0.24)',
    cssBackground:
      'radial-gradient(85% 50% at 50% 24%, rgba(196, 168, 22, 0.24) 0%, transparent 70%), linear-gradient(160deg, #6D5E0D 0%, #433A0A 54%, #1A1809 100%)',
  },
  top_genres: {
    topColor: '#446E16',
    midColor: '#1F3F22',
    bottomColor: '#132127',
    glowColor: 'rgba(92, 165, 58, 0.26)',
    cssBackground:
      'radial-gradient(85% 55% at 35% 24%, rgba(92, 165, 58, 0.26) 0%, transparent 70%), linear-gradient(160deg, #446E16 0%, #1F3F22 52%, #132127 100%)',
  },
  summary: {
    topColor: '#521E30',
    midColor: '#351624',
    bottomColor: '#1A1016',
    glowColor: 'rgba(168, 52, 92, 0.24)',
    cssBackground:
      'radial-gradient(85% 55% at 50% 22%, rgba(168, 52, 92, 0.24) 0%, transparent 70%), linear-gradient(160deg, #521E30 0%, #351624 54%, #1A1016 100%)',
  },
};

export interface CollageTileData {
  url: string;
  shape: 'square' | 'circle';
}

export function buildReplayCollageTiles(
  metrics: ReplayMetricsSummary,
  artistArtworkResolver: (artistName: string, fallback?: string) => string | undefined
): CollageTileData[] {
  const seen = new Set<string>();
  const addUnique = (url?: string): string | null => {
    const clean = String(url || '').trim();
    if (!clean || seen.has(clean)) return null;
    seen.add(clean);
    return clean;
  };

  const songArts: string[] = [];
  for (const s of metrics.topSongs) {
    const best = addUnique(getBestArtworkUrl(s.track) || s.track.artwork);
    if (best) songArts.push(best);
    if (songArts.length >= 4) break;
  }
  for (const a of metrics.topAlbums) {
    if (songArts.length >= 4) break;
    const best = addUnique(a.artwork);
    if (best) songArts.push(best);
  }

  const artistArts: string[] = [];
  for (const art of metrics.topArtists) {
    const resolved = addUnique(artistArtworkResolver(art.name, art.artwork));
    if (resolved) artistArts.push(resolved);
    if (artistArts.length >= 3) break;
  }

  const tiles: CollageTileData[] = [];
  if (songArts[0]) tiles.push({ url: songArts[0], shape: 'square' });
  if (songArts[1]) tiles.push({ url: songArts[1], shape: 'square' });
  if (songArts[2]) tiles.push({ url: songArts[2], shape: 'square' });
  if (artistArts[0]) tiles.push({ url: artistArts[0], shape: 'circle' });
  if (artistArts[1]) tiles.push({ url: artistArts[1], shape: 'circle' });
  if (artistArts[2]) {
    tiles.push({ url: artistArts[2], shape: 'circle' });
  } else if (songArts[3]) {
    tiles.push({ url: songArts[3], shape: 'circle' });
  }

  return tiles.slice(0, 6);
}

export const REPLAY_POSTER_WIDTH = 1080;
export const REPLAY_POSTER_HEIGHT = 1920;

interface LoadedImageResource {
  image: HTMLImageElement;
  objectUrlToRevoke?: string;
}

function loadElementFromSrc(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.referrerPolicy = 'no-referrer';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 6000);
    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function loadPosterSafeImage(
  url?: string | null,
  signal?: AbortSignal
): Promise<LoadedImageResource | null> {
  if (signal?.aborted) return null;
  const clean = String(url || '').trim();
  if (!clean) return null;

  // Data URLs, Blob URLs, or same-origin assets won't taint the canvas
  if (
    clean.startsWith('data:') ||
    clean.startsWith('blob:') ||
    clean.startsWith('/') ||
    clean.startsWith(window.location.origin)
  ) {
    const img = await loadElementFromSrc(clean);
    return img ? { image: img } : null;
  }

  // 1. Fetch through WaveChord's SSRF-protected same-origin artwork proxy first so canvas never taints
  if (clean.startsWith('https://')) {
    try {
      const proxyRes = await fetch(`/api/offline/artwork?url=${encodeURIComponent(clean)}`, {
        signal,
      });
      if (proxyRes.ok) {
        const blob = await proxyRes.blob();
        if (blob.size > 0 && blob.type.startsWith('image/')) {
          const objUrl = URL.createObjectURL(blob);
          const img = await loadElementFromSrc(objUrl);
          if (img) {
            return { image: img, objectUrlToRevoke: objUrl };
          }
          URL.revokeObjectURL(objUrl);
        }
      }
    } catch {
      if (signal?.aborted) return null;
      // Fall through to CORS fetch
    }
  }

  // 2. Try direct CORS fetch -> Blob Object URL
  try {
    const directRes = await fetch(clean, {
      mode: 'cors',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (directRes.ok) {
      const blob = await directRes.blob();
      if (blob.size > 0 && blob.type.startsWith('image/')) {
        const objUrl = URL.createObjectURL(blob);
        const img = await loadElementFromSrc(objUrl);
        if (img) {
          return { image: img, objectUrlToRevoke: objUrl };
        }
        URL.revokeObjectURL(objUrl);
      }
    }
  } catch {
    if (signal?.aborted) return null;
    // Fall through to crossOrigin img
  }

  // 3. Final CORS img attempt
  if (signal?.aborted) return null;
  const corsImg = await loadElementFromSrc(clean, 'anonymous');
  return corsImg ? { image: corsImg } : null;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: 'square' | 'circle',
  radius = 24,
  rotationRad = 0,
  placeholderTone = 'rgba(255,255,255,0.12)'
): void {
  ctx.save();
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.translate(cx, cy);
  if (rotationRad !== 0) ctx.rotate(rotationRad);

  const localX = -w / 2;
  const localY = -h / 2;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 18;

  if (shape === 'circle') {
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, h) / 2, 0, Math.PI * 2);
    ctx.closePath();
  } else {
    drawRoundedRectPath(ctx, localX, localY, w, h, radius);
  }
  ctx.fillStyle = '#18181b';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.fillStyle = placeholderTone;
    ctx.fillRect(localX, localY, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, h) * 0.18, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

type StyledSpan = { text: string; bold?: boolean; color?: string };

function drawWrappedStyledHeadline(
  ctx: CanvasRenderingContext2D,
  spans: StyledSpan[],
  startX: number,
  startY: number,
  maxWidth: number,
  fontSize: number,
  lineHeight: number
): number {
  type WordToken = { word: string; bold: boolean; color: string };
  const tokens: WordToken[] = [];
  for (const span of spans) {
    const parts = span.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      tokens.push({
        word: part,
        bold: Boolean(span.bold),
        color: span.color || (span.bold ? '#ffffff' : 'rgba(255,255,255,0.78)'),
      });
    }
  }

  const lines: WordToken[][] = [[]];
  let curWidth = 0;

  for (const token of tokens) {
    ctx.font = `${token.bold ? 800 : 500} ${fontSize}px ${REPLAY_FONT_STACK}`;
    const w = ctx.measureText(token.word).width;
    const isSpace = /^\s+$/.test(token.word);
    if (isSpace && lines[lines.length - 1].length === 0) continue;
    if (!isSpace && curWidth + w > maxWidth && lines[lines.length - 1].length > 0) {
      lines.push([token]);
      curWidth = w;
    } else {
      lines[lines.length - 1].push(token);
      curWidth += w;
    }
  }

  let y = startY;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (const line of lines) {
    let x = startX;
    for (const token of line) {
      ctx.font = `${token.bold ? 800 : 500} ${fontSize}px ${REPLAY_FONT_STACK}`;
      ctx.fillStyle = token.color;
      ctx.fillText(token.word, x, y);
      x += ctx.measureText(token.word).width;
    }
    y += lineHeight;
  }
  return y;
}

function ellipsizeText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}…`;
}

function wrapPlainLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        current = [current, ...words.slice(i + 1)].join(' ');
        break;
      }
    }
  }
  lines.push(current);
  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  lines[lines.length - 1] = ellipsizeText(ctx, lines[lines.length - 1], maxWidth);
  return lines;
}

function drawCollageOnCanvas(
  ctx: CanvasRenderingContext2D,
  tiles: Array<{ img: HTMLImageElement | null; shape: 'square' | 'circle' }>
): void {
  if (tiles.length === 0) {
    drawCoverImage(ctx, null, 285, 670, 510, 510, 'square', 40, -0.02);
    return;
  }

  // Layer order matches the collage reference: main center card, outer floating tiles, then foreground badges
  const center = tiles[0];
  if (center) {
    drawCoverImage(ctx, center.img, 290, 690, 500, 500, 'square', 30, -0.03);
  }
  const topLeft = tiles[1];
  if (topLeft) {
    drawCoverImage(ctx, topLeft.img, 88, 510, 260, 260, 'square', 22, -0.1);
  }
  const topRight = tiles[2];
  if (topRight) {
    drawCoverImage(ctx, topRight.img, 675, 480, 230, 230, 'square', 22, 0.08);
  }
  const bottomLeft = tiles[3];
  if (bottomLeft) {
    drawCoverImage(ctx, bottomLeft.img, 68, 955, 195, 195, 'circle', 0, 0);
  }
  const midRight = tiles[4];
  if (midRight) {
    drawCoverImage(ctx, midRight.img, 758, 728, 230, 230, 'circle', 0, 0);
  }
  const bottomBadge = tiles[5];
  if (bottomBadge) {
    drawCoverImage(ctx, bottomBadge.img, 458, 1110, 195, 195, 'circle', 0, 0);
  }
}

function collectPosterAssetUrls(
  slideId: ReplayStorySlideId,
  metrics: ReplayMetricsSummary,
  artistArtworkResolver: (artistName: string, fallback?: string) => string | undefined,
  collageTiles: CollageTileData[]
): string[] {
  const urls = new Set<string>();
  if (slideId === 'intro' || slideId === 'listening_time') {
    for (const tile of collageTiles) urls.add(tile.url);
  }
  if (slideId === 'top_artist') {
    for (const item of metrics.topArtists.slice(0, 5)) {
      const u = artistArtworkResolver(item.name, item.artwork);
      if (u) urls.add(u);
    }
  }
  if (slideId === 'top_song') {
    for (const item of metrics.topSongs.slice(0, 5)) {
      const u = getBestArtworkUrl(item.track) || item.track.artwork;
      if (u) urls.add(u);
    }
  }
  if (slideId === 'top_album') {
    for (const item of metrics.topAlbums.slice(0, 5)) {
      if (item.artwork) urls.add(item.artwork);
    }
  }
  if (REPLAY_BRAND_LOGO_URL) {
    urls.add(REPLAY_BRAND_LOGO_URL);
  }
  return Array.from(urls);
}

export interface RenderedReplayPoster {
  slideId: ReplayStorySlideId;
  timeRange: ReplayTimeRange;
  filename: string;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
}

export function buildReplayPosterFilename(
  timeRange: ReplayTimeRange,
  slideId: ReplayStorySlideId
): string {
  return `wavechord-replay-${timeRange}-${slideId}.png`;
}

/**
 * Single shared poster rendering specification (1080x1920 PNG) used by BOTH
 * the "Share my Replay" live sheet preview and PNG Save/Share export.
 */
export async function renderReplayPoster(params: {
  slideId: ReplayStorySlideId;
  metrics: ReplayMetricsSummary;
  artistArtworkResolver: (artistName: string, fallback?: string) => string | undefined;
  signal?: AbortSignal;
}): Promise<RenderedReplayPoster> {
  const { slideId, metrics, artistArtworkResolver, signal } = params;

  if (signal?.aborted) {
    throw new DOMException('Poster rendering aborted', 'AbortError');
  }

  if (typeof document !== 'undefined' && document.fonts) {
    await Promise.race([
      Promise.all([
        document.fonts.ready,
        document.fonts.load(`800 64px "Figtree"`).catch(() => []),
        document.fonts.load(`500 32px "Figtree"`).catch(() => []),
      ]),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
    ]).catch(() => {});
  }

  if (signal?.aborted) {
    throw new DOMException('Poster rendering aborted', 'AbortError');
  }

  const collageTiles = buildReplayCollageTiles(metrics, artistArtworkResolver);
  const urlsToLoad = collectPosterAssetUrls(slideId, metrics, artistArtworkResolver, collageTiles);
  const loadedMap = new Map<string, LoadedImageResource>();

  try {
    await Promise.all(
      urlsToLoad.map(async (u) => {
        const res = await loadPosterSafeImage(u, signal);
        if (res) loadedMap.set(u, res);
      })
    );

    if (signal?.aborted) {
      throw new DOMException('Poster rendering aborted', 'AbortError');
    }

    const canvas = document.createElement('canvas');
    canvas.width = REPLAY_POSTER_WIDTH;
    canvas.height = REPLAY_POSTER_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas context.');

    const W = REPLAY_POSTER_WIDTH;
    const H = REPLAY_POSTER_HEIGHT;
    const padX = 76;
    const maxW = W - padX * 2;

    // 1. Blended gradient matching exact active story slide (NO status bar, progress bar, X, or UI buttons)
    const gradSpec = REPLAY_STORY_GRADIENTS[slideId];
    const linear = ctx.createLinearGradient(0, 0, W * 0.45, H);
    linear.addColorStop(0, gradSpec.topColor);
    linear.addColorStop(0.54, gradSpec.midColor);
    linear.addColorStop(1, gradSpec.bottomColor);
    ctx.fillStyle = linear;
    ctx.fillRect(0, 0, W, H);

    const radial = ctx.createRadialGradient(W * 0.5, H * 0.25, 60, W * 0.5, H * 0.25, W * 0.8);
    radial.addColorStop(0, gradSpec.glowColor);
    radial.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, W, H);

    // 2. Poster Top Branding Header:
    // Left: "Replay · {Timeframe}" + subtle "{MEMBER} · MEMBER SINCE {MM/YY}"
    // Right: transparent white WaveChord logo + "WaveChord" wordmark
    const headerY = 128;
    ctx.font = `700 34px ${REPLAY_FONT_STACK}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`Replay · ${metrics.rangeSubtitle}`, padX, headerY);

    ctx.font = `600 18px ${REPLAY_FONT_STACK}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fillText(
      ellipsizeText(ctx, `${metrics.memberLabel} · MEMBER SINCE ${metrics.memberSince}`, 540),
      padX,
      headerY + 34
    );

    const logoRes = REPLAY_BRAND_LOGO_URL ? loadedMap.get(REPLAY_BRAND_LOGO_URL) : undefined;
    drawReplayBrandOnCanvas(ctx, {
      rightX: W - padX,
      baselineY: headerY,
      fontSize: 36,
      logoImage: logoRes?.image || null,
    });

    const headlineY = 276;

    // 3. Active Slide Visual Content
    if (slideId === 'intro') {
      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'Your ' },
          { text: 'Replay', bold: true },
          { text: ' is ready.' },
        ],
        padX,
        headlineY,
        maxW,
        66,
        82
      );

      drawCollageOnCanvas(
        ctx,
        collageTiles.map((t) => ({
          img: loadedMap.get(t.url)?.image || null,
          shape: t.shape,
        }))
      );

      ctx.font = `500 30px ${REPLAY_FONT_STACK}`;
      ctx.fillStyle = 'rgba(255,255,255,0.74)';
      ctx.fillText('Built privately from your listening history on this device.', padX, 1745);
    } else if (slideId === 'listening_time') {
      const timePhrase =
        metrics.totalMinutes > 0 || metrics.totalActiveSeconds === 0
          ? `${metrics.totalMinutes.toLocaleString()} minutes`
          : `${metrics.totalActiveSeconds} seconds`;

      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'You spent ' },
          { text: timePhrase, bold: true },
          { text: ' with music.' },
        ],
        padX,
        headlineY,
        maxW,
        64,
        80
      );

      drawCollageOnCanvas(
        ctx,
        collageTiles.map((t) => ({
          img: loadedMap.get(t.url)?.image || null,
          shape: t.shape,
        }))
      );

      const hoursText =
        metrics.totalHours >= 1
          ? `${metrics.totalHours.toLocaleString()} ${metrics.totalHours === 1 ? 'hour' : 'hours'}`
          : `${metrics.totalMinutes.toLocaleString()} ${metrics.totalMinutes === 1 ? 'minute' : 'minutes'}`;
      const playsText = `${metrics.playCount.toLocaleString()} ${metrics.playCount === 1 ? 'play' : 'plays'}`;
      const peakText = metrics.peakListeningHourLabel
        ? `, mostly around ${metrics.peakListeningHourLabel}`
        : '';

      ctx.font = `500 32px ${REPLAY_FONT_STACK}`;
      ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.fillText(ellipsizeText(ctx, `${hoursText}, ${playsText}${peakText}.`, maxW), padX, 1745);
    } else if (slideId === 'top_artist') {
      const lead =
        metrics.timeRange === 'weekly'
          ? 'All week, '
          : metrics.timeRange === 'monthly'
            ? 'All month, '
            : metrics.timeRange === 'yearly'
              ? 'All year, '
              : 'All along, ';

      drawWrappedStyledHeadline(
        ctx,
        [
          { text: lead },
          { text: 'One artist', bold: true },
          { text: ' kept coming back.' },
        ],
        padX,
        headlineY,
        maxW,
        64,
        80
      );

      const hero = metrics.topArtists[0];
      if (hero) {
        const heroUrl = artistArtworkResolver(hero.name, hero.artwork) || '';
        const heroImg = heroUrl ? loadedMap.get(heroUrl)?.image || null : null;
        drawCoverImage(ctx, heroImg, padX, 495, 310, 310, 'circle', 0, 0);

        ctx.font = `800 54px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        const heroLines = wrapPlainLines(ctx, hero.name, 570, 2);
        let textY = heroLines.length > 1 ? 612 : 640;
        for (const l of heroLines) {
          ctx.fillText(l, 424, textY);
          textY += 66;
        }
        ctx.font = `500 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.76)';
        ctx.fillText(
          `${hero.durationLabel} · ${hero.plays} ${hero.plays === 1 ? 'play' : 'plays'}`,
          424,
          textY + 6
        );
      } else {
        ctx.font = `600 36px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText('No artist plays recorded in this timeframe yet.', padX, 560);
      }

      const runners = metrics.topArtists.slice(1, 5);
      let rowY = 1220;
      for (const item of runners) {
        ctx.font = `700 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.textAlign = 'center';
        ctx.fillText(String(item.rank), 94, rowY + 54);

        const rowUrl = artistArtworkResolver(item.name, item.artwork) || '';
        const rowImg = rowUrl ? loadedMap.get(rowUrl)?.image || null : null;
        drawCoverImage(ctx, rowImg, 146, rowY, 92, 92, 'circle', 0, 0);

        ctx.textAlign = 'left';
        ctx.font = `600 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ellipsizeText(ctx, item.name, 560), 270, rowY + 56);

        ctx.textAlign = 'right';
        ctx.font = `500 30px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillText(item.durationLabel, W - padX, rowY + 55);
        ctx.textAlign = 'left';
        rowY += 126;
      }
    } else if (slideId === 'top_song') {
      const periodWord =
        metrics.timeRange === 'weekly'
          ? 'week'
          : metrics.timeRange === 'monthly'
            ? 'month'
            : metrics.timeRange === 'yearly'
              ? 'year'
              : 'listening';

      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'In total, ' },
          {
            text: `${metrics.playCount.toLocaleString()} ${metrics.playCount === 1 ? 'song' : 'songs'}`,
            bold: true,
          },
          { text: ` filled your ${periodWord}.` },
        ],
        padX,
        headlineY,
        maxW,
        64,
        80
      );

      const hero = metrics.topSongs[0];
      if (hero) {
        const heroUrl = getBestArtworkUrl(hero.track) || hero.track.artwork || '';
        const heroImg = heroUrl ? loadedMap.get(heroUrl)?.image || null : null;
        drawCoverImage(ctx, heroImg, padX, 495, 310, 310, 'square', 24, 0);

        ctx.font = `800 48px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        const heroLines = wrapPlainLines(ctx, hero.track.title, 570, 3);
        let textY = heroLines.length >= 3 ? 574 : 614;
        for (const l of heroLines) {
          ctx.fillText(l, 424, textY);
          textY += 58;
        }
        ctx.font = `500 33px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillText(ellipsizeText(ctx, hero.track.artist, 570), 424, textY + 6);
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillText(
          `${hero.durationLabel} · ${hero.plays} ${hero.plays === 1 ? 'play' : 'plays'}`,
          424,
          textY + 52
        );
      } else {
        ctx.font = `600 36px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText('No song plays recorded in this timeframe yet.', padX, 560);
      }

      const runners = metrics.topSongs.slice(1, 5);
      let rowY = 1220;
      for (const item of runners) {
        ctx.font = `700 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.textAlign = 'center';
        ctx.fillText(String(item.rank), 94, rowY + 54);

        const rowUrl = getBestArtworkUrl(item.track) || item.track.artwork || '';
        const rowImg = rowUrl ? loadedMap.get(rowUrl)?.image || null : null;
        drawCoverImage(ctx, rowImg, 146, rowY, 92, 92, 'square', 16, 0);

        ctx.textAlign = 'left';
        ctx.font = `600 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ellipsizeText(ctx, item.track.title, 560), 270, rowY + 56);

        ctx.textAlign = 'right';
        ctx.font = `500 30px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillText(item.durationLabel, W - padX, rowY + 55);
        ctx.textAlign = 'left';
        rowY += 126;
      }
    } else if (slideId === 'top_album') {
      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'This time, ' },
          { text: 'One album', bold: true },
          { text: ' held your attention.' },
        ],
        padX,
        headlineY,
        maxW,
        64,
        80
      );

      const hero = metrics.topAlbums[0];
      if (hero) {
        const heroImg = hero.artwork ? loadedMap.get(hero.artwork)?.image || null : null;
        drawCoverImage(ctx, heroImg, padX, 495, 310, 310, 'square', 24, 0);

        ctx.font = `800 50px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        const heroLines = wrapPlainLines(ctx, hero.title, 570, 3);
        let textY = heroLines.length >= 3 ? 576 : 618;
        for (const l of heroLines) {
          ctx.fillText(l, 424, textY);
          textY += 60;
        }
        ctx.font = `500 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillText(ellipsizeText(ctx, hero.artist, 570), 424, textY + 6);
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillText(
          `${hero.durationLabel} · ${hero.plays} ${hero.plays === 1 ? 'play' : 'plays'}`,
          424,
          textY + 52
        );
      } else {
        ctx.font = `600 36px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText('No album metadata recorded in this timeframe yet.', padX, 560);
      }

      const runners = metrics.topAlbums.slice(1, 5);
      let rowY = 1220;
      for (const item of runners) {
        ctx.font = `700 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.52)';
        ctx.textAlign = 'center';
        ctx.fillText(String(item.rank), 94, rowY + 54);

        const rowImg = item.artwork ? loadedMap.get(item.artwork)?.image || null : null;
        drawCoverImage(ctx, rowImg, 146, rowY, 92, 92, 'square', 16, 0);

        ctx.textAlign = 'left';
        ctx.font = `600 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ellipsizeText(ctx, item.title, 560), 270, rowY + 56);

        ctx.textAlign = 'right';
        ctx.font = `500 30px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillText(item.durationLabel, W - padX, rowY + 55);
        ctx.textAlign = 'left';
        rowY += 126;
      }
    } else if (slideId === 'top_genres') {
      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'Together, ' },
          { text: 'Your genres', bold: true },
          { text: ' shaped your sound.' },
        ],
        padX,
        headlineY,
        maxW,
        64,
        80
      );

      const topGenre = metrics.topGenres[0];
      if (topGenre) {
        ctx.font = `800 108px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ellipsizeText(ctx, topGenre.genre, maxW), padX, 1110);

        ctx.font = `600 38px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.fillText(topGenre.durationLabel, padX, 1175);

        let rowY = 1295;
        for (const item of metrics.topGenres.slice(1, 5)) {
          ctx.font = `700 34px ${REPLAY_FONT_STACK}`;
          ctx.fillStyle = 'rgba(255,255,255,0.52)';
          ctx.textAlign = 'center';
          ctx.fillText(String(item.rank), 94, rowY);

          ctx.textAlign = 'left';
          ctx.font = `600 36px ${REPLAY_FONT_STACK}`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(ellipsizeText(ctx, item.genre, 640), 160, rowY);

          ctx.textAlign = 'right';
          ctx.font = `500 32px ${REPLAY_FONT_STACK}`;
          ctx.fillStyle = 'rgba(255,255,255,0.72)';
          ctx.fillText(item.durationLabel, W - padX, rowY);
          ctx.textAlign = 'left';
          rowY += 96;
        }
      } else {
        ctx.font = `700 48px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText('No genre metadata recorded', padX, 1110);

        ctx.font = `500 32px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        const noticeLines = wrapPlainLines(
          ctx,
          metrics.genreMissingNotice ||
            'Played tracks in this period did not include genre metadata.',
          maxW,
          3
        );
        let ny = 1180;
        for (const l of noticeLines) {
          ctx.fillText(l, padX, ny);
          ny += 46;
        }
      }
    } else if (slideId === 'summary') {
      const rangeTitle =
        metrics.timeRange === 'lifetime'
          ? 'All time'
          : metrics.timeRange === 'weekly'
            ? 'Weekly'
            : metrics.timeRange === 'monthly'
              ? 'Monthly'
              : 'Yearly';

      drawWrappedStyledHeadline(
        ctx,
        [
          { text: 'Your ' },
          { text: rangeTitle, bold: true },
          { text: ' in music.' },
        ],
        padX,
        headlineY,
        maxW,
        66,
        82
      );

      const summaryRows: Array<{ label: string; value: string }> = [
        {
          label: 'Minutes',
          value:
            metrics.totalMinutes > 0 || metrics.totalActiveSeconds === 0
              ? metrics.totalMinutes.toLocaleString()
              : `${metrics.totalActiveSeconds}s`,
        },
        {
          label: 'Top song',
          value: metrics.topSongs[0]?.track.title || 'Not recorded',
        },
        {
          label: 'Top artist',
          value: metrics.topArtists[0]?.name || 'Not recorded',
        },
        {
          label: 'Top album',
          value: metrics.topAlbums[0]?.title || 'Not recorded',
        },
        {
          label: 'Top genre',
          value: metrics.topGenres[0]?.genre || 'Not recorded',
        },
      ];

      let sy = 470;
      for (const row of summaryRows) {
        ctx.font = `500 34px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = 'rgba(255,255,255,0.58)';
        ctx.textAlign = 'left';
        ctx.fillText(row.label, padX, sy);

        ctx.font = `700 36px ${REPLAY_FONT_STACK}`;
        ctx.fillStyle = '#ffffff';
        const wrappedVal = wrapPlainLines(ctx, row.value, 610, 2);
        let vy = sy;
        for (const l of wrappedVal) {
          ctx.fillText(l, 385, vy);
          vy += 46;
        }
        sy += wrappedVal.length > 1 ? 132 : 96;
      }
    }

    // 4. Unobtrusive bottom WaveChord attribution on every exported poster
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `500 24px ${REPLAY_FONT_STACK}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.fillText('Counted on this device with WaveChord', padX, 1848);

    // 5. Generate 1080x1920 PNG Blob & local ObjectURL for exact preview/export parity
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
    );
    if (signal?.aborted) {
      throw new DOMException('Poster rendering aborted', 'AbortError');
    }
    if (!blob || blob.size === 0) {
      throw new Error('Unable to generate Replay poster image.');
    }

    const filename = buildReplayPosterFilename(metrics.timeRange, slideId);
    const previewUrl = URL.createObjectURL(blob);

    return {
      slideId,
      timeRange: metrics.timeRange,
      filename,
      blob,
      previewUrl,
      width: W,
      height: H,
    };
  } finally {
    for (const res of loadedMap.values()) {
      if (res.objectUrlToRevoke) {
        URL.revokeObjectURL(res.objectUrlToRevoke);
      }
    }
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.length > 0) {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to encode PNG poster data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read PNG poster blob.'));
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserPngDownload(blob: Blob, filename: string): void {
  const downloadUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);
  }
}

export interface ReplayPosterSaveResult {
  status: 'saved_gallery' | 'downloaded';
  filename: string;
}

export async function saveReplayPoster(
  poster: RenderedReplayPoster
): Promise<ReplayPosterSaveResult> {
  if (androidAudioBridge.isNativeAndroidReplayAvailable()) {
    const base64Png = await blobToBase64(poster.blob);
    await androidAudioBridge.saveReplayPosterToGalleryNative({
      base64Png,
      filename: poster.filename,
    });
    return { status: 'saved_gallery', filename: poster.filename };
  }

  triggerBrowserPngDownload(poster.blob, poster.filename);
  return { status: 'downloaded', filename: poster.filename };
}

export interface ReplayPosterExportResult {
  status: 'shared' | 'downloaded' | 'cancelled';
  filename?: string;
}

export async function shareReplayPoster(
  poster: RenderedReplayPoster,
  metrics: ReplayMetricsSummary
): Promise<ReplayPosterExportResult> {
  const title = `WaveChord Replay · ${metrics.rangeSubtitle}`;
  const text = `My WaveChord Replay (${metrics.rangeSubtitle})`;

  if (androidAudioBridge.isNativeAndroidReplayAvailable()) {
    const base64Png = await blobToBase64(poster.blob);
    await androidAudioBridge.shareReplayPosterImageNative({
      base64Png,
      filename: poster.filename,
      title,
      text,
    });
    return { status: 'shared', filename: poster.filename };
  }

  const file = new File([poster.blob], poster.filename, { type: 'image/png' });
  const canNativeShareFiles =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] });

  if (canNativeShareFiles) {
    try {
      await navigator.share({
        files: [file],
        title,
        text,
      });
      return { status: 'shared', filename: poster.filename };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled', filename: poster.filename };
      }
      // Fall through to clean PNG download if browser rejects share
    }
  }

  triggerBrowserPngDownload(poster.blob, poster.filename);
  return { status: 'downloaded', filename: poster.filename };
}
