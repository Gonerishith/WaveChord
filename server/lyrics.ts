import type {
  LyricLine,
  LyricWord,
  LyricsPayload,
  LyricsProviderId,
  LyricsProviderResult,
  LyricsSyncType,
} from '../src/types/music.ts';
import {
  DEFAULT_LYRICS_PROVIDER_ORDER,
  LYRICS_PROVIDER_CATALOG,
  normalizeLyricsProviderOrder,
} from '../src/lib/lyricsProviders.ts';
import { apiCache } from './cache.ts';

const USER_AGENT = 'WaveChord/1.0 (https://wavechord.app)';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface EtagCacheEntry {
  etag: string;
  data: any;
  cachedAt: number;
}
const unisonEtagCache = new Map<string, EtagCacheEntry>();

export interface LyricsLookupParams {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  videoId?: string;
  isrc?: string;
  source?: 'auto' | LyricsProviderId;
  order?: LyricsProviderId[];
  disabled?: LyricsProviderId[];
  autoSelect?: boolean;
  prioritizeSyllableLyrics?: boolean;
}

const SYNC_QUALITY_RANK: Record<LyricsSyncType, number> = {
  syllable: 4,
  word: 3,
  line: 2,
  plain: 1,
  none: 0,
};

const VARIANT_KEYWORDS = [
  'remix',
  'slowed',
  'reverb',
  'sped up',
  'speed up',
  'nightcore',
  'phonk',
  'mashup',
  'acoustic',
  'instrumental',
  'karaoke',
  'acapella',
  'lofi',
  'lo-fi',
  '8d',
  'live',
];

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function cleanTrackMetadata(rawTitle: string, rawArtist: string): {
  cleanTitle: string;
  cleanArtist: string;
  primaryArtist: string;
  variantTokens: string[];
} {
  const lowerOrig = rawTitle.toLowerCase();
  const variantTokens = VARIANT_KEYWORDS.filter((kw) => lowerOrig.includes(kw));

  let title = rawTitle
    .replace(/\[(?:official|lyric|lyrics|audio|video|hd|4k|hq|visualizer|mv)[^\]]*\]/gi, ' ')
    .replace(/\((?:official|lyric|lyrics|audio|video|hd|4k|hq|visualizer|mv)[^)]*\)/gi, ' ')
    .replace(/\((?:from|feat\.?|ft\.?|with)\s+[^)]*\)/gi, ' ')
    .replace(/\[(?:from|feat\.?|ft\.?|with)\s+[^\]]*\]/gi, ' ')
    .replace(/-\s*from\s+["']?[^"'-]+["']?$/i, ' ')
    .replace(/-\s*topic$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!title) title = rawTitle.trim();

  const cleanArtist = rawArtist
    .replace(/-\s*topic$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const primaryArtist = cleanArtist
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\//i)[0]
    .trim() || cleanArtist;

  return { cleanTitle: title, cleanArtist, primaryArtist, variantTokens };
}

function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCandidateMatch(params: {
  targetTitle: string;
  targetArtist: string;
  targetDurationSec: number;
  targetVariants: string[];
  candTitle: string;
  candArtist: string;
  candDurationSec?: number;
}): number {
  const nt = normalizeForMatch(params.targetTitle);
  const nc = normalizeForMatch(params.candTitle);
  if (!nc) return -100;

  let score = 0;
  if (nt === nc) score += 50;
  else if (nc.includes(nt) || nt.includes(nc)) score += 30;
  else {
    const tWords = new Set(nt.split(' ').filter((w) => w.length > 1));
    const cWords = new Set(nc.split(' ').filter((w) => w.length > 1));
    let overlap = 0;
    for (const w of tWords) {
      if (cWords.has(w)) overlap++;
    }
    if (tWords.size > 0) {
      const ratio = overlap / tWords.size;
      if (ratio === 0) return -60;
      score += ratio * 28;
    }
  }

  const na = normalizeForMatch(params.targetArtist);
  const nca = normalizeForMatch(params.candArtist);
  if (na && nca) {
    if (nca === na || nca.includes(na) || na.includes(nca)) score += 25;
    else {
      const aWords = na.split(' ').filter((w) => w.length > 1);
      const matched = aWords.filter((w) => nca.includes(w)).length;
      score += aWords.length > 0 ? (matched / aWords.length) * 18 : 0;
    }
  }

  // Variant consistency (protect Remix / Slowed / Live / Instrumental)
  const candLower = params.candTitle.toLowerCase();
  for (const kw of VARIANT_KEYWORDS) {
    const inTarget = params.targetVariants.includes(kw);
    const inCand = candLower.includes(kw);
    if (inTarget && inCand) score += 12;
    else if (!inTarget && inCand) score -= 22;
    else if (inTarget && !inCand) score -= 14;
  }

  if (params.targetDurationSec > 20 && params.candDurationSec && params.candDurationSec > 20) {
    const diff = Math.abs(params.candDurationSec - params.targetDurationSec);
    if (diff <= 3) score += 20;
    else if (diff <= 8) score += 10;
    else if (diff <= 15) score += 2;
    else if (diff > 35) score -= 25;
  }

  return score;
}

function parseTtmlTimestamp(val: string): number | null {
  const s = val.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?s$/i.test(s)) return Number(s.slice(0, -1));
  if (/^\d+(\.\d+)?ms$/i.test(s)) return Number(s.slice(0, -2)) / 1000;
  const parts = s.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

function mergeSubwordTokens(
  rawTokens: { time: number; endTime?: number; text: string; hasTrailingSpace: boolean }[]
): LyricWord[] {
  const merged: LyricWord[] = [];
  let bufText = '';
  let bufStart = 0;
  let bufEnd: number | undefined;

  const flush = () => {
    const trimmed = bufText.trim();
    if (trimmed) {
      merged.push({
        time: bufStart,
        endTime: bufEnd !== undefined ? Math.max(bufStart + 0.05, bufEnd) : undefined,
        text: trimmed,
      });
    }
    bufText = '';
    bufEnd = undefined;
  };

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    const cleanPart = tok.text;
    if (!cleanPart.trim()) continue;
    if (!bufText) {
      bufStart = tok.time;
    }
    bufText += cleanPart;
    bufEnd = tok.endTime ?? (i + 1 < rawTokens.length ? rawTokens[i + 1].time : tok.time + 0.35);
    if (tok.hasTrailingSpace) {
      flush();
    }
  }
  flush();
  return merged;
}

function parseTtmlContent(ttmlText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  const lines: LyricLine[] = [];
  let hasWordTimestamps = false;
  const pRegex = /<p\b[^>]*\bbegin=["']([^"']+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  const endAttrRegex = /\bend=["']([^"']+)["']/i;
  const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  const beginAttrRegex = /\bbegin=["']([^"']+)["']/i;

  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(ttmlText)) !== null) {
    const pOpenTag = pMatch[0].slice(0, pMatch[0].indexOf('>') + 1);
    const pStart = parseTtmlTimestamp(pMatch[1]);
    if (pStart === null) continue;
    const pEndMatch = endAttrRegex.exec(pOpenTag);
    const pEnd = pEndMatch ? parseTtmlTimestamp(pEndMatch[1]) ?? undefined : undefined;
    const inner = pMatch[2];

    const rawSpanTokens: { time: number; endTime?: number; text: string; hasTrailingSpace: boolean }[] = [];
    spanRegex.lastIndex = 0;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = spanRegex.exec(inner)) !== null) {
      const attrs = sMatch[1];
      if (/ttm:role=["'](?:x-translation|x-roman)["']/i.test(attrs)) continue;
      const bMatch = beginAttrRegex.exec(attrs);
      if (!bMatch) continue;
      const wStart = parseTtmlTimestamp(bMatch[1]);
      if (wStart === null) continue;
      const sEndMatch = endAttrRegex.exec(attrs);
      const wEnd = sEndMatch ? parseTtmlTimestamp(sEndMatch[1]) ?? undefined : undefined;
      const rawText = decodeXmlEntities(sMatch[2].replace(/<[^>]+>/g, ''));
      const afterSpan = inner.slice(sMatch.index + sMatch[0].length, sMatch.index + sMatch[0].length + 2);
      const hasTrailingSpace = /\s$/.test(rawText) || /^\s/.test(afterSpan);
      const cleanedWord = rawText.replace(/\s+/g, ' ').trim();
      if (cleanedWord) {
        rawSpanTokens.push({
          time: wStart,
          endTime: wEnd,
          text: cleanedWord,
          hasTrailingSpace,
        });
      }
    }

    const words = rawSpanTokens.length > 0 ? mergeSubwordTokens(rawSpanTokens) : [];
    const strippedInner = inner.replace(/<span\b[^>]*ttm:role=["'](?:x-translation|x-roman)["'][^>]*>[\s\S]*?<\/span>/gi, '');
    const plainText = decodeXmlEntities(strippedInner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!plainText && words.length === 0) continue;

    if (words.length > 0) {
      hasWordTimestamps = true;
      for (let i = 0; i < words.length; i++) {
        if (words[i].endTime === undefined) {
          words[i].endTime = i + 1 < words.length ? words[i + 1].time : pEnd ?? words[i].time + 0.5;
        }
      }
    }

    lines.push({
      time: pStart,
      endTime: pEnd,
      text: words.length > 0 ? words.map((w) => w.text).join(' ') : plainText,
      words: words.length > 0 ? words : undefined,
    });
  }

  lines.sort((a, b) => a.time - b.time);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].endTime === undefined && i + 1 < lines.length) {
      lines[i].endTime = lines[i + 1].time;
    }
  }
  return { lines, hasWordTimestamps };
}

export function parseLrcContent(lrcText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  if (/<tt\b|<p\b[^>]*\bbegin=/i.test(lrcText)) {
    const ttml = parseTtmlContent(lrcText);
    if (ttml.lines.length > 0) return ttml;
  }

  const rawLines = lrcText.split(/\r?\n/);
  const lines: LyricLine[] = [];
  let hasWordTimestamps = false;

  const lineRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const wordRegex = /<(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]*)/g;

  for (const rawLine of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    lineRegex.lastIndex = 0;

    while ((match = lineRegex.exec(rawLine)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fracStr = match[3] || '0';
      const frac = Number(fracStr.padEnd(3, '0')) / 1000;
      timestamps.push(minutes * 60 + seconds + frac);
    }

    if (timestamps.length === 0) continue;

    const stripped = rawLine.replace(lineRegex, '').trim();
    if (!stripped) continue;

    const words: LyricWord[] = [];
    let trailingEndTime: number | undefined;
    wordRegex.lastIndex = 0;
    let wMatch: RegExpExecArray | null;
    while ((wMatch = wordRegex.exec(stripped)) !== null) {
      const wm = Number(wMatch[1]);
      const ws = Number(wMatch[2]);
      const wf = Number((wMatch[3] || '0').padEnd(3, '0')) / 1000;
      const ts = wm * 60 + ws + wf;
      const wordText = wMatch[4].trim();
      if (wordText) {
        words.push({ time: ts, text: wordText });
      } else {
        trailingEndTime = ts;
      }
    }

    const cleanText =
      words.length > 0
        ? words.map((w) => w.text).join(' ')
        : stripped.replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '').trim();

    if (words.length > 0) {
      hasWordTimestamps = true;
      for (let i = 0; i < words.length; i++) {
        if (i + 1 < words.length) {
          words[i].endTime = Math.max(words[i].time + 0.05, words[i + 1].time);
        } else if (trailingEndTime !== undefined && trailingEndTime > words[i].time) {
          words[i].endTime = trailingEndTime;
        }
      }
    }

    for (const ts of timestamps) {
      lines.push({
        time: ts,
        endTime: trailingEndTime && trailingEndTime > ts ? trailingEndTime : undefined,
        text: cleanText,
        words: words.length > 0 ? words : undefined,
      });
    }
  }

  lines.sort((a, b) => a.time - b.time);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].endTime === undefined && i + 1 < lines.length) {
      lines[i].endTime = lines[i + 1].time;
    }
  }
  return { lines, hasWordTimestamps };
}

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return s;
}

function parseLrclibLyricsfile(yamlText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  const lines: LyricLine[] = [];
  const rawLines = yamlText.split(/\r?\n/);
  let inLines = false;
  let inWords = false;
  let currentLine: {
    text: string;
    startMs?: number;
    endMs?: number;
    rawWords: { text: string; startMs: number; endMs?: number; hasTrailingSpace: boolean }[];
  } | null = null;
  let currentWord: { text: string; startMs?: number; endMs?: number; hasTrailingSpace: boolean } | null = null;

  const flushWord = () => {
    if (currentLine && currentWord && currentWord.startMs !== undefined && currentWord.text.trim()) {
      currentLine.rawWords.push({
        text: currentWord.text.trim(),
        startMs: currentWord.startMs,
        endMs: currentWord.endMs,
        hasTrailingSpace: currentWord.hasTrailingSpace,
      });
    }
    currentWord = null;
  };

  const flushLine = () => {
    flushWord();
    if (!currentLine || currentLine.startMs === undefined) {
      currentLine = null;
      return;
    }
    const lineText = currentLine.text.trim();
    const startSec = currentLine.startMs / 1000;
    const endSec = currentLine.endMs !== undefined ? currentLine.endMs / 1000 : undefined;

    const words = mergeSubwordTokens(
      currentLine.rawWords.map((w) => ({
        time: w.startMs / 1000,
        endTime: w.endMs !== undefined ? w.endMs / 1000 : undefined,
        text: w.text,
        hasTrailingSpace: w.hasTrailingSpace,
      }))
    );

    if (words.length > 0) {
      for (let i = 0; i < words.length; i++) {
        if (words[i].endTime === undefined) {
          words[i].endTime = i + 1 < words.length ? words[i + 1].time : endSec ?? words[i].time + 0.45;
        }
      }
    }

    if (lineText || words.length > 0) {
      lines.push({
        time: startSec,
        endTime: endSec,
        text: lineText || words.map((w) => w.text).join(' '),
        words: words.length > 0 ? words : undefined,
      });
    }
    currentLine = null;
  };

  for (const row of rawLines) {
    if (!inLines) {
      if (/^lines:\s*$/.test(row)) inLines = true;
      continue;
    }

    if (/^-\s+text:\s*(.*)$/.test(row)) {
      flushLine();
      inWords = false;
      const m = /^-\s+text:\s*(.*)$/.exec(row)!;
      currentLine = {
        text: unquoteYamlScalar(m[1]),
        rawWords: [],
      };
      continue;
    }

    if (!currentLine) continue;

    if (/^\s{2}start_ms:\s*(\d+)/.test(row)) {
      currentLine.startMs = Number(/^\s{2}start_ms:\s*(\d+)/.exec(row)![1]);
    } else if (/^\s{2}end_ms:\s*(\d+)/.test(row)) {
      currentLine.endMs = Number(/^\s{2}end_ms:\s*(\d+)/.exec(row)![1]);
    } else if (/^\s{2}words:\s*$/.test(row)) {
      inWords = true;
    } else if (inWords && /^\s{2}-\s+text:\s*(.*)$/.test(row)) {
      flushWord();
      const rawVal = unquoteYamlScalar(/^\s{2}-\s+text:\s*(.*)$/.exec(row)![1]);
      currentWord = {
        text: rawVal,
        hasTrailingSpace: /\s$/.test(rawVal),
      };
    } else if (inWords && currentWord && /^\s{4}start_ms:\s*(\d+)/.test(row)) {
      currentWord.startMs = Number(/^\s{4}start_ms:\s*(\d+)/.exec(row)![1]);
    } else if (inWords && currentWord && /^\s{4}end_ms:\s*(\d+)/.test(row)) {
      currentWord.endMs = Number(/^\s{4}end_ms:\s*(\d+)/.exec(row)![1]);
    }
  }
  flushLine();

  lines.sort((a, b) => a.time - b.time);
  const hasWordTimestamps = lines.some((l) => Boolean(l.words && l.words.length > 0));
  return { lines, hasWordTimestamps };
}

function parseNetEaseYrc(yrcText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  const lines: LyricLine[] = [];
  let hasWordTimestamps = false;
  const lineHeadRegex = /^\[(\d+),(\d+)\](.*)$/;
  const wordRegex = /\((\d+),(\d+),\d+\)([^()]*)/g;

  for (const raw of yrcText.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('{')) continue; // NetEase JSON metadata lines
    const head = lineHeadRegex.exec(trimmed);
    if (!head) continue;

    const lineStart = Number(head[1]) / 1000;
    const lineDur = Number(head[2]) / 1000;
    const body = head[3];
    const rawTokens: { time: number; endTime: number; text: string; hasTrailingSpace: boolean }[] = [];

    wordRegex.lastIndex = 0;
    let wm: RegExpExecArray | null;
    while ((wm = wordRegex.exec(body)) !== null) {
      const wStart = Number(wm[1]) / 1000;
      const wDur = Math.max(0.05, Number(wm[2]) / 1000);
      const wRaw = wm[3];
      if (!wRaw) continue;
      rawTokens.push({
        time: wStart,
        endTime: wStart + wDur,
        text: wRaw,
        hasTrailingSpace: /\s$/.test(wRaw),
      });
    }

    const words = mergeSubwordTokens(rawTokens);
    const plainText = rawTokens.map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
    if (!plainText && words.length === 0) continue;
    if (words.length > 0) hasWordTimestamps = true;

    lines.push({
      time: lineStart,
      endTime: lineStart + lineDur,
      text: plainText || words.map((w) => w.text).join(' '),
      words: words.length > 0 ? words : undefined,
    });
  }

  lines.sort((a, b) => a.time - b.time);
  return { lines, hasWordTimestamps };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function emptyProviderResult(
  providerId: LyricsProviderId,
  status: LyricsProviderResult['status'],
  errorMessage?: string
): LyricsProviderResult {
  const meta = LYRICS_PROVIDER_CATALOG[providerId];
  return {
    providerId,
    providerName: meta.name,
    status,
    syncType: 'none',
    lineCount: 0,
    lines: [],
    errorMessage,
    requiresAuth: status === 'auth_required',
  };
}

// Shared ISRC resolver via public Deezer track search API (zero credentials required)
async function resolveIsrcViaDeezer(
  cleanTitle: string,
  primaryArtist: string,
  expectedDur: number,
  variantTokens: string[]
): Promise<string | null> {
  const cacheKey = `deezer_isrc:${cleanTitle.toLowerCase()}:${primaryArtist.toLowerCase()}`;
  const cached = apiCache.get<string>(cacheKey);
  if (cached !== null) return cached || null;

  try {
    const queries = [
      `track:"${cleanTitle}" artist:"${primaryArtist}"`,
      `${cleanTitle} ${primaryArtist}`,
    ];
    let bestId: number | null = null;
    let bestScore = -100;

    for (const q of queries) {
      const res = await fetchWithTimeout(
        `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=5`,
        { headers: { 'User-Agent': USER_AGENT } },
        3500
      );
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: any[] };
      const rows = Array.isArray(json?.data) ? json.data : [];
      for (const item of rows) {
        const s = scoreCandidateMatch({
          targetTitle: cleanTitle,
          targetArtist: primaryArtist,
          targetDurationSec: expectedDur,
          targetVariants: variantTokens,
          candTitle: String(item?.title || ''),
          candArtist: String(item?.artist?.name || ''),
          candDurationSec: Number(item?.duration) || 0,
        });
        if (s > bestScore) {
          bestScore = s;
          bestId = Number(item?.id) || null;
        }
      }
      if (bestId && bestScore >= 35) break;
    }

    if (!bestId || bestScore < 15) {
      apiCache.set(cacheKey, '', 30 * 60 * 1000);
      return null;
    }

    const detailRes = await fetchWithTimeout(
      `https://api.deezer.com/track/${bestId}`,
      { headers: { 'User-Agent': USER_AGENT } },
      3500
    );
    if (!detailRes.ok) return null;
    const detail = (await detailRes.json()) as { isrc?: string };
    const isrc = typeof detail?.isrc === 'string' && detail.isrc.length >= 10 ? detail.isrc : '';
    apiCache.set(cacheKey, isrc, 6 * 60 * 60 * 1000);
    return isrc || null;
  } catch {
    return null;
  }
}

// Shared YouTube Music videoId resolver via YouTube Music Web Remix search
async function resolveYouTubeMusicVideoId(
  cleanTitle: string,
  primaryArtist: string
): Promise<string | null> {
  const cacheKey = `ytm_vid:${cleanTitle.toLowerCase()}:${primaryArtist.toLowerCase()}`;
  const cached = apiCache.get<string>(cacheKey);
  if (cached !== null) return cached || null;

  try {
    const res = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20240501.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          query: `${cleanTitle} ${primaryArtist}`,
          params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D',
        }),
      },
      4000
    );
    if (!res.ok) return null;
    const text = await res.text();
    const match = text.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    const vid = match?.[1] || '';
    apiCache.set(cacheKey, vid, 6 * 60 * 60 * 1000);
    return vid || null;
  } catch {
    return null;
  }
}

// 1. lrc.red (ISRC-based Apple-style TTML)
async function queryLrcRed(isrc: string | null): Promise<LyricsProviderResult> {
  if (!isrc) {
    return emptyProviderResult('lrc_red', 'not_found');
  }
  try {
    const res = await fetchWithTimeout(
      `https://lrc.red/s/${encodeURIComponent(isrc)}.ttml`,
      { headers: { 'User-Agent': USER_AGENT } },
      5000
    );
    if (res.status === 404) {
      return emptyProviderResult('lrc_red', 'not_found');
    }
    if (!res.ok) {
      return emptyProviderResult('lrc_red', 'error', `HTTP ${res.status}`);
    }
    const xml = await res.text();
    if (!xml || !/<p\b/i.test(xml)) {
      return emptyProviderResult('lrc_red', 'not_found');
    }
    const parsed = parseTtmlContent(xml);
    if (parsed.lines.length === 0) {
      return emptyProviderResult('lrc_red', 'not_found');
    }
    const syncType: LyricsSyncType = parsed.hasWordTimestamps ? 'word' : 'line';
    return {
      providerId: 'lrc_red',
      providerName: LYRICS_PROVIDER_CATALOG.lrc_red.name,
      status: 'found',
      syncType,
      lineCount: parsed.lines.length,
      lines: parsed.lines,
      attribution: `lrc.red · ISRC ${isrc}`,
    };
  } catch (err) {
    return emptyProviderResult(
      'lrc_red',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 2. LyricsPlus (KPoe v2 API)
async function queryLyricsPlus(params: {
  cleanTitle: string;
  primaryArtist: string;
  album?: string;
  expectedDur: number;
}): Promise<{ result: LyricsProviderResult; discoveredIsrc: string | null }> {
  const qs = new URLSearchParams({
    title: params.cleanTitle,
    artist: params.primaryArtist,
  });
  if (params.album && !['Single', 'Audius Single', 'Music Video'].includes(params.album)) {
    qs.set('album', params.album);
  }
  if (params.expectedDur > 0) {
    qs.set('duration', String(params.expectedDur));
  }

  const hosts = ['https://lyricsplus.binimum.org', 'https://lyricsplus.atomix.one'];
  let lastError: string | undefined;

  for (const host of hosts) {
    try {
      const res = await fetchWithTimeout(
        `${host}/v2/lyrics/get?${qs.toString()}`,
        { headers: { 'User-Agent': USER_AGENT } },
        5000
      );
      if (res.status === 404) {
        return {
          result: emptyProviderResult('lyricsplus', 'not_found'),
          discoveredIsrc: null,
        };
      }
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      const data = (await res.json()) as any;
      const rawItems = Array.isArray(data?.lyrics) ? data.lyrics : [];
      if (rawItems.length === 0) {
        return {
          result: emptyProviderResult('lyricsplus', 'not_found'),
          discoveredIsrc: null,
        };
      }

      const sourceUrl = String(data?.metadata?.sourceUrl || '');
      const isrcMatch = sourceUrl.match(/lrc\.red\/s\/([A-Z0-9]{10,15})/i);
      const discoveredIsrc = isrcMatch ? isrcMatch[1] : null;

      let hasWordTimestamps = false;
      const lines: LyricLine[] = [];

      for (const item of rawItems) {
        const startSec = Number(item?.time || 0) / 1000;
        const durSec = Number(item?.duration || 0) / 1000;
        const endSec = durSec > 0 ? startSec + durSec : undefined;
        const syllabus = Array.isArray(item?.syllabus) ? item.syllabus : [];

        const words =
          syllabus.length > 0
            ? mergeSubwordTokens(
                syllabus.map((syl: any) => {
                  const sStart = Number(syl?.time || 0) / 1000;
                  const sDur = Number(syl?.duration || 0) / 1000;
                  const rawTxt = String(syl?.text || '');
                  return {
                    time: sStart,
                    endTime: sDur > 0 ? sStart + sDur : undefined,
                    text: rawTxt.trim(),
                    hasTrailingSpace: /\s$/.test(rawTxt),
                  };
                })
              )
            : [];

        if (words.length > 0) {
          hasWordTimestamps = true;
          for (let i = 0; i < words.length; i++) {
            if (words[i].endTime === undefined) {
              words[i].endTime = i + 1 < words.length ? words[i + 1].time : endSec ?? words[i].time + 0.4;
            }
          }
        }

        const lineText = String(item?.text || '').replace(/\s+/g, ' ').trim();
        if (!lineText && words.length === 0) continue;

        lines.push({
          time: startSec,
          endTime: endSec,
          text: lineText || words.map((w) => w.text).join(' '),
          words: words.length > 0 ? words : undefined,
        });
      }

      if (lines.length === 0) {
        return {
          result: emptyProviderResult('lyricsplus', 'not_found'),
          discoveredIsrc,
        };
      }

      lines.sort((a, b) => a.time - b.time);
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].endTime === undefined && i + 1 < lines.length) {
          lines[i].endTime = lines[i + 1].time;
        }
      }

      const rawType = String(data?.type || '').toLowerCase();
      const syncType: LyricsSyncType = hasWordTimestamps
        ? rawType === 'syllable'
          ? 'syllable'
          : 'word'
        : 'line';

      const upstreamSource = data?.metadata?.source ? ` (${data.metadata.source})` : '';
      return {
        result: {
          providerId: 'lyricsplus',
          providerName: LYRICS_PROVIDER_CATALOG.lyricsplus.name,
          status: 'found',
          syncType,
          lineCount: lines.length,
          lines,
          attribution: `LyricsPlus${upstreamSource}`,
        },
        discoveredIsrc,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Couldn't reach it just now";
    }
  }

  return {
    result: emptyProviderResult('lyricsplus', 'error', lastError || "Couldn't reach it just now"),
    discoveredIsrc: null,
  };
}

// 3. Unison (unison.boidu.dev with ETag caching)
async function queryUnison(params: {
  cleanTitle: string;
  primaryArtist: string;
  expectedDur: number;
  videoId: string | null;
}): Promise<LyricsProviderResult> {
  try {
    const tryUrls: string[] = [];
    if (params.videoId) {
      tryUrls.push(`https://unison.boidu.dev/lyrics?v=${encodeURIComponent(params.videoId)}`);
    }
    const songQs = new URLSearchParams({
      song: params.cleanTitle,
      artist: params.primaryArtist,
    });
    if (params.expectedDur > 0) songQs.set('duration', String(params.expectedDur));
    tryUrls.push(`https://unison.boidu.dev/lyrics?${songQs.toString()}`);

    let payloadData: any = null;
    for (const url of tryUrls) {
      const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
      const cached = unisonEtagCache.get(url);
      if (cached) {
        headers['If-None-Match'] = cached.etag;
      }
      const res = await fetchWithTimeout(url, { headers }, 4500);
      if (res.status === 304 && cached) {
        payloadData = cached.data;
        break;
      }
      if (res.ok) {
        const json = (await res.json()) as any;
        const inner = json?.data ?? json;
        if (inner && inner.lyrics) {
          payloadData = inner;
          const etag = res.headers.get('etag');
          if (etag) {
            unisonEtagCache.set(url, { etag, data: inner, cachedAt: Date.now() });
          }
          break;
        }
      }
    }

    if (!payloadData) {
      return emptyProviderResult('unison', 'not_found');
    }

    const rawLyrics = String(payloadData.lyrics || '');
    const format = String(payloadData.format || '').toLowerCase();
    const upstreamSync = String(payloadData.syncType || '').toLowerCase();
    const submitter = payloadData?.submitter?.displayName
      ? ` · submitted by ${payloadData.submitter.displayName}`
      : '';

    if (format === 'plain' || upstreamSync === 'plain') {
      const plainText = rawLyrics.trim();
      if (!plainText) return emptyProviderResult('unison', 'not_found');
      return {
        providerId: 'unison',
        providerName: LYRICS_PROVIDER_CATALOG.unison.name,
        status: 'found',
        syncType: 'plain',
        lineCount: plainText.split(/\r?\n/).filter((l) => l.trim()).length,
        lines: [],
        plainLyrics: plainText,
        attribution: `Unison${submitter}`,
      };
    }

    const parsed = format === 'ttml' || /<tt\b/i.test(rawLyrics)
      ? parseTtmlContent(rawLyrics)
      : parseLrcContent(rawLyrics);

    if (parsed.lines.length > 0) {
      const syncType: LyricsSyncType = parsed.hasWordTimestamps ? 'word' : 'line';
      return {
        providerId: 'unison',
        providerName: LYRICS_PROVIDER_CATALOG.unison.name,
        status: 'found',
        syncType,
        lineCount: parsed.lines.length,
        lines: parsed.lines,
        attribution: `Unison${submitter}`,
      };
    }

    if (rawLyrics.trim()) {
      return {
        providerId: 'unison',
        providerName: LYRICS_PROVIDER_CATALOG.unison.name,
        status: 'found',
        syncType: 'plain',
        lineCount: rawLyrics.trim().split(/\r?\n/).filter((l) => l.trim()).length,
        lines: [],
        plainLyrics: rawLyrics.trim(),
        attribution: `Unison${submitter}`,
      };
    }

    return emptyProviderResult('unison', 'not_found');
  } catch (err) {
    return emptyProviderResult(
      'unison',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 4. LRCLIB (supports YAML word-synced lyricsfile, LRC, and plain lyrics)
async function queryLrclib(params: {
  cleanTitle: string;
  primaryArtist: string;
  album?: string;
  expectedDur: number;
  variantTokens: string[];
}): Promise<LyricsProviderResult> {
  try {
    const query = new URLSearchParams({
      track_name: params.cleanTitle,
      artist_name: params.primaryArtist,
    });
    if (params.album && !['Single', 'Audius Single', 'Music Video'].includes(params.album)) {
      query.set('album_name', params.album);
    }
    if (params.expectedDur > 0) {
      query.set('duration', String(params.expectedDur));
    }

    let bestItem: any = null;
    const directRes = await fetchWithTimeout(
      `https://lrclib.net/api/get?${query.toString()}`,
      { headers: { 'User-Agent': USER_AGENT } },
      5000
    );
    if (directRes.ok) {
      bestItem = await directRes.json();
    } else {
      const searchRes = await fetchWithTimeout(
        `https://lrclib.net/api/search?q=${encodeURIComponent(`${params.cleanTitle} ${params.primaryArtist}`)}`,
        { headers: { 'User-Agent': USER_AGENT } },
        5000
      );
      if (searchRes.ok) {
        const list = (await searchRes.json()) as any[];
        if (Array.isArray(list) && list.length > 0) {
          const scored = list
            .map((item) => {
              let s = scoreCandidateMatch({
                targetTitle: params.cleanTitle,
                targetArtist: params.primaryArtist,
                targetDurationSec: params.expectedDur,
                targetVariants: params.variantTokens,
                candTitle: String(item?.trackName || item?.name || ''),
                candArtist: String(item?.artistName || ''),
                candDurationSec: Number(item?.duration) || 0,
              });
              if (item?.lyricsfile) s += 18;
              else if (item?.syncedLyrics) s += 10;
              return { item, s };
            })
            .filter((x) => x.s >= 15)
            .sort((a, b) => b.s - a.s);
          bestItem = scored[0]?.item || null;
        }
      }
    }

    if (!bestItem) {
      return emptyProviderResult('lrclib', 'not_found');
    }

    // 1. Prefer word-synced lyricsfile YAML if present
    if (typeof bestItem.lyricsfile === 'string' && bestItem.lyricsfile.trim()) {
      const parsedYaml = parseLrclibLyricsfile(bestItem.lyricsfile);
      if (parsedYaml.lines.length > 0 && parsedYaml.hasWordTimestamps) {
        return {
          providerId: 'lrclib',
          providerName: LYRICS_PROVIDER_CATALOG.lrclib.name,
          status: 'found',
          syncType: 'word',
          lineCount: parsedYaml.lines.length,
          lines: parsedYaml.lines,
          plainLyrics: bestItem.plainLyrics ? String(bestItem.plainLyrics) : undefined,
          attribution: 'LRCLIB (lyricsfile)',
        };
      }
    }

    // 2. Standard or Enhanced LRC
    if (typeof bestItem.syncedLyrics === 'string' && bestItem.syncedLyrics.trim()) {
      const parsedLrc = parseLrcContent(bestItem.syncedLyrics);
      if (parsedLrc.lines.length > 0) {
        return {
          providerId: 'lrclib',
          providerName: LYRICS_PROVIDER_CATALOG.lrclib.name,
          status: 'found',
          syncType: parsedLrc.hasWordTimestamps ? 'word' : 'line',
          lineCount: parsedLrc.lines.length,
          lines: parsedLrc.lines,
          plainLyrics: bestItem.plainLyrics ? String(bestItem.plainLyrics) : undefined,
          attribution: 'LRCLIB',
        };
      }
    }

    // 3. Plain fallback
    if (typeof bestItem.plainLyrics === 'string' && bestItem.plainLyrics.trim()) {
      const plain = String(bestItem.plainLyrics).trim();
      return {
        providerId: 'lrclib',
        providerName: LYRICS_PROVIDER_CATALOG.lrclib.name,
        status: 'found',
        syncType: 'plain',
        lineCount: plain.split(/\r?\n/).filter((l) => l.trim()).length,
        lines: [],
        plainLyrics: plain,
        attribution: 'LRCLIB',
      };
    }

    return emptyProviderResult('lrclib', 'not_found');
  } catch (err) {
    return emptyProviderResult(
      'lrclib',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 5. NetEase Cloud Music (YRC word sync + LRC line sync)
async function queryNetEase(params: {
  cleanTitle: string;
  primaryArtist: string;
  expectedDur: number;
  variantTokens: string[];
}): Promise<LyricsProviderResult> {
  try {
    const q = `${params.cleanTitle} ${params.primaryArtist}`;
    const searchRes = await fetchWithTimeout(
      `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(q)}&type=1&limit=6`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          Referer: 'https://music.163.com/',
        },
      },
      5000
    );
    if (!searchRes.ok) {
      return emptyProviderResult('netease', 'error', `HTTP ${searchRes.status}`);
    }
    const searchJson = (await searchRes.json()) as any;
    const songs: any[] = Array.isArray(searchJson?.result?.songs) ? searchJson.result.songs : [];
    if (songs.length === 0) {
      return emptyProviderResult('netease', 'not_found');
    }

    const best = songs
      .map((song) => {
        const artistStr = Array.isArray(song?.ar)
          ? song.ar.map((a: any) => a?.name || '').join(', ')
          : Array.isArray(song?.artists)
          ? song.artists.map((a: any) => a?.name || '').join(', ')
          : '';
        const durSec = Number(song?.dt || song?.duration || 0) / 1000;
        const s = scoreCandidateMatch({
          targetTitle: params.cleanTitle,
          targetArtist: params.primaryArtist,
          targetDurationSec: params.expectedDur,
          targetVariants: params.variantTokens,
          candTitle: String(song?.name || ''),
          candArtist: artistStr,
          candDurationSec: durSec,
        });
        return { song, s };
      })
      .filter((x) => x.s >= 25)
      .sort((a, b) => b.s - a.s)[0];

    if (!best?.song?.id) {
      return emptyProviderResult('netease', 'not_found');
    }

    const lyricRes = await fetchWithTimeout(
      `https://music.163.com/api/song/lyric?id=${best.song.id}&lv=-1&tv=-1&rv=-1&yv=-1`,
      {
        headers: {
          'User-Agent': BROWSER_UA,
          Referer: 'https://music.163.com/',
        },
      },
      5000
    );
    if (!lyricRes.ok) {
      return emptyProviderResult('netease', 'error', `HTTP ${lyricRes.status}`);
    }
    const lJson = (await lyricRes.json()) as any;

    const yrcRaw = String(lJson?.yrc?.lyric || '').trim();
    if (yrcRaw) {
      const parsedYrc = parseNetEaseYrc(yrcRaw);
      if (parsedYrc.lines.length > 0 && parsedYrc.hasWordTimestamps) {
        return {
          providerId: 'netease',
          providerName: LYRICS_PROVIDER_CATALOG.netease.name,
          status: 'found',
          syncType: 'word',
          lineCount: parsedYrc.lines.length,
          lines: parsedYrc.lines,
          attribution: 'NetEase YRC',
        };
      }
    }

    const lrcRaw = String(lJson?.lrc?.lyric || '').trim();
    if (lrcRaw) {
      if (/纯音乐/.test(lrcRaw) && lrcRaw.split(/\r?\n/).length <= 5) {
        return emptyProviderResult('netease', 'not_found');
      }
      const parsedLrc = parseLrcContent(lrcRaw);
      const meaningfulSynced = parsedLrc.lines.filter(
        (line) => !/^(?:作词|作曲|编曲|制作人|Lyrics by|Composed by)/i.test(line.text)
      );
      if (meaningfulSynced.length >= 4) {
        return {
          providerId: 'netease',
          providerName: LYRICS_PROVIDER_CATALOG.netease.name,
          status: 'found',
          syncType: parsedLrc.hasWordTimestamps ? 'word' : 'line',
          lineCount: parsedLrc.lines.length,
          lines: parsedLrc.lines,
          attribution: 'NetEase LRC',
        };
      }
      const plainLines = lrcRaw
        .split(/\r?\n/)
        .map((l) => l.replace(/\[[^\]]*\]/g, '').trim())
        .filter(
          (l) =>
            l.length > 0 &&
            !/^(?:作词|作曲|编曲|制作人|Lyrics by|Composed by|纯音乐)/i.test(l)
        );
      if (plainLines.length >= 4) {
        return {
          providerId: 'netease',
          providerName: LYRICS_PROVIDER_CATALOG.netease.name,
          status: 'found',
          syncType: 'plain',
          lineCount: plainLines.length,
          lines: [],
          plainLyrics: plainLines.join('\n'),
          attribution: 'NetEase',
        };
      }
    }

    return emptyProviderResult('netease', 'not_found');
  } catch (err) {
    return emptyProviderResult(
      'netease',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 6. KuGou Lyrics
async function queryKuGou(params: {
  cleanTitle: string;
  primaryArtist: string;
  expectedDur: number;
  variantTokens: string[];
}): Promise<LyricsProviderResult> {
  try {
    const qs = new URLSearchParams({
      ver: '1',
      man: 'yes',
      client: 'pc',
      keyword: `${params.primaryArtist} - ${params.cleanTitle}`,
    });
    if (params.expectedDur > 0) {
      qs.set('duration', String(params.expectedDur * 1000));
    }

    const searchRes = await fetchWithTimeout(
      `https://lyrics.kugou.com/search?${qs.toString()}`,
      { headers: { 'User-Agent': USER_AGENT } },
      4500
    );
    if (!searchRes.ok) {
      return emptyProviderResult('kugou', 'error', `HTTP ${searchRes.status}`);
    }
    const searchJson = (await searchRes.json()) as any;
    const candidates: any[] = Array.isArray(searchJson?.candidates) ? searchJson.candidates : [];
    if (candidates.length === 0) {
      return emptyProviderResult('kugou', 'not_found');
    }

    const best = candidates
      .map((c) => {
        const s = scoreCandidateMatch({
          targetTitle: params.cleanTitle,
          targetArtist: params.primaryArtist,
          targetDurationSec: params.expectedDur,
          targetVariants: params.variantTokens,
          candTitle: String(c?.song || ''),
          candArtist: String(c?.singer || ''),
          candDurationSec: Number(c?.duration || 0) / 1000,
        });
        return { c, s: s + (Number(c?.score || 0) / 20) };
      })
      .filter((x) => x.s >= 22)
      .sort((a, b) => b.s - a.s)[0];

    if (!best?.c?.id || !best?.c?.accesskey) {
      return emptyProviderResult('kugou', 'not_found');
    }

    const dlQs = new URLSearchParams({
      ver: '1',
      client: 'pc',
      id: String(best.c.id),
      accesskey: String(best.c.accesskey),
      fmt: 'lrc',
      charset: 'utf8',
    });
    const dlRes = await fetchWithTimeout(
      `https://lyrics.kugou.com/download?${dlQs.toString()}`,
      { headers: { 'User-Agent': USER_AGENT } },
      4500
    );
    if (!dlRes.ok) {
      return emptyProviderResult('kugou', 'error', `HTTP ${dlRes.status}`);
    }
    const dlJson = (await dlRes.json()) as any;
    if (!dlJson?.content) {
      return emptyProviderResult('kugou', 'not_found');
    }

    const decoded = Buffer.from(String(dlJson.content), 'base64').toString('utf8');
    const parsed = parseLrcContent(decoded);
    if (parsed.lines.length > 0) {
      return {
        providerId: 'kugou',
        providerName: LYRICS_PROVIDER_CATALOG.kugou.name,
        status: 'found',
        syncType: parsed.hasWordTimestamps ? 'word' : 'line',
        lineCount: parsed.lines.length,
        lines: parsed.lines,
        attribution: 'KuGou',
      };
    }

    const cleanPlain = decoded.replace(/\[[^\]]+\]/g, '').trim();
    if (cleanPlain) {
      return {
        providerId: 'kugou',
        providerName: LYRICS_PROVIDER_CATALOG.kugou.name,
        status: 'found',
        syncType: 'plain',
        lineCount: cleanPlain.split(/\r?\n/).filter((l) => l.trim()).length,
        lines: [],
        plainLyrics: cleanPlain,
        attribution: 'KuGou',
      };
    }

    return emptyProviderResult('kugou', 'not_found');
  } catch (err) {
    return emptyProviderResult(
      'kugou',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 7. YouTube Music (Official browse lyrics — plain text)
async function queryYouTubeMusic(videoId: string | null): Promise<LyricsProviderResult> {
  if (!videoId) {
    return emptyProviderResult('youtube_music', 'not_found');
  }
  try {
    const nextRes = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20240501.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          videoId,
        }),
      },
      4500
    );
    if (!nextRes.ok) {
      return emptyProviderResult('youtube_music', 'error', `HTTP ${nextRes.status}`);
    }
    const nextText = await nextRes.text();
    const browseMatch = nextText.match(/"browseId":"(MPLYt_[^"]+)"/);
    if (!browseMatch) {
      return emptyProviderResult('youtube_music', 'not_found');
    }

    const browseRes = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20240501.01.00',
              hl: 'en',
              gl: 'US',
            },
          },
          browseId: browseMatch[1],
        }),
      },
      4500
    );
    if (!browseRes.ok) {
      return emptyProviderResult('youtube_music', 'error', `HTTP ${browseRes.status}`);
    }
    const browseJson = (await browseRes.json()) as any;
    const contents = browseJson?.contents?.sectionListRenderer?.contents;
    let plainText = '';
    if (Array.isArray(contents)) {
      for (const item of contents) {
        const runs = item?.musicDescriptionShelfRenderer?.description?.runs;
        if (Array.isArray(runs)) {
          plainText = runs.map((r: any) => String(r?.text || '')).join('').trim();
          if (plainText) break;
        }
      }
    }

    if (!plainText) {
      return emptyProviderResult('youtube_music', 'not_found');
    }

    const lineCount = plainText.split(/\r?\n/).filter((l) => l.trim()).length;
    return {
      providerId: 'youtube_music',
      providerName: LYRICS_PROVIDER_CATALOG.youtube_music.name,
      status: 'found',
      syncType: 'plain',
      lineCount,
      lines: [],
      plainLyrics: plainText,
      attribution: 'YouTube Music',
    };
  } catch (err) {
    return emptyProviderResult(
      'youtube_music',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 8. YouTube Captions (player captionTracks JSON3)
async function queryYouTubeCaptions(videoId: string | null): Promise<LyricsProviderResult> {
  if (!videoId) {
    return emptyProviderResult('youtube_captions', 'not_found');
  }
  try {
    const playerRes = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.09.37',
              androidSdkVersion: 30,
              hl: 'en',
              gl: 'US',
            },
          },
          videoId,
        }),
      },
      4500
    );
    if (!playerRes.ok) {
      return emptyProviderResult('youtube_captions', 'error', `HTTP ${playerRes.status}`);
    }
    const playerJson = (await playerRes.json()) as any;
    const tracks: any[] = playerJson?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return emptyProviderResult('youtube_captions', 'not_found');
    }

    // Prefer manual captions over auto-generated ASR, and English/default track
    const picked =
      tracks.find((t) => t.kind !== 'asr' && /^en/i.test(String(t.languageCode || ''))) ||
      tracks.find((t) => t.kind !== 'asr') ||
      tracks.find((t) => /^en/i.test(String(t.languageCode || ''))) ||
      tracks[0];

    if (!picked?.baseUrl) {
      return emptyProviderResult('youtube_captions', 'not_found');
    }

    const sep = String(picked.baseUrl).includes('?') ? '&' : '?';
    const capRes = await fetchWithTimeout(`${picked.baseUrl}${sep}fmt=json3`, {}, 4500);
    if (capRes.status === 429) {
      return emptyProviderResult('youtube_captions', 'error', "Couldn't reach it just now");
    }
    if (!capRes.ok) {
      return emptyProviderResult('youtube_captions', 'error', `HTTP ${capRes.status}`);
    }
    const capJson = (await capRes.json()) as any;
    const events: any[] = Array.isArray(capJson?.events) ? capJson.events : [];
    const lines: LyricLine[] = [];

    for (const ev of events) {
      const startMs = Number(ev?.tStartMs);
      if (Number.isNaN(startMs)) continue;
      const segs: any[] = Array.isArray(ev?.segs) ? ev.segs : [];
      const text = segs
        .map((s) => String(s?.utf8 || ''))
        .join('')
        .replace(/\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text || /^\[.*\]$/.test(text)) continue;

      const durMs = Number(ev?.dDurationMs || 0);
      lines.push({
        time: startMs / 1000,
        endTime: durMs > 0 ? (startMs + durMs) / 1000 : undefined,
        text,
      });
    }

    if (lines.length === 0) {
      return emptyProviderResult('youtube_captions', 'not_found');
    }
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].endTime === undefined && i + 1 < lines.length) {
        lines[i].endTime = lines[i + 1].time;
      }
    }

    return {
      providerId: 'youtube_captions',
      providerName: LYRICS_PROVIDER_CATALOG.youtube_captions.name,
      status: 'found',
      syncType: 'line',
      lineCount: lines.length,
      lines,
      attribution: `YouTube Captions (${picked.languageCode || 'auto'})`,
    };
  } catch (err) {
    return emptyProviderResult(
      'youtube_captions',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 9. Better Lyrics (requires BETTER_LYRICS_API_KEY via X-API-Key)
async function queryBetterLyrics(params: {
  cleanTitle: string;
  primaryArtist: string;
  album?: string;
  expectedDur: number;
}): Promise<LyricsProviderResult> {
  const apiKey = process.env.BETTER_LYRICS_API_KEY?.trim();
  if (!apiKey) {
    return emptyProviderResult('better_lyrics', 'auth_required', 'Server X-API-Key not configured');
  }
  try {
    const qs = new URLSearchParams({
      s: params.cleanTitle,
      a: params.primaryArtist,
    });
    if (params.album) qs.set('al', params.album);
    if (params.expectedDur > 0) qs.set('d', String(params.expectedDur));
    const res = await fetchWithTimeout(
      `https://lyrics-api.boidu.dev/ttml/getLyrics?${qs.toString()}`,
      { headers: { 'X-API-Key': apiKey, 'User-Agent': USER_AGENT } },
      5000
    );
    if (res.status === 404) return emptyProviderResult('better_lyrics', 'not_found');
    if (res.status === 401 || res.status === 403) {
      return emptyProviderResult('better_lyrics', 'auth_required', `HTTP ${res.status}`);
    }
    if (!res.ok) return emptyProviderResult('better_lyrics', 'error', `HTTP ${res.status}`);
    const data = (await res.json()) as any;
    const ttml = String(data?.ttml || '');
    if (!ttml) return emptyProviderResult('better_lyrics', 'not_found');
    const parsed = parseTtmlContent(ttml);
    if (parsed.lines.length === 0) return emptyProviderResult('better_lyrics', 'not_found');
    return {
      providerId: 'better_lyrics',
      providerName: LYRICS_PROVIDER_CATALOG.better_lyrics.name,
      status: 'found',
      syncType: parsed.hasWordTimestamps ? 'word' : 'line',
      lineCount: parsed.lines.length,
      lines: parsed.lines,
      attribution: 'Better Lyrics',
    };
  } catch (err) {
    return emptyProviderResult(
      'better_lyrics',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 10. Paxsenix (requires PAXSENIX_API_KEY Bearer token)
async function queryPaxsenix(params: {
  cleanTitle: string;
  primaryArtist: string;
}): Promise<LyricsProviderResult> {
  const apiKey = process.env.PAXSENIX_API_KEY?.trim();
  if (!apiKey) {
    return emptyProviderResult('paxsenix', 'auth_required', 'Server API key not configured');
  }
  try {
    const qs = new URLSearchParams({
      q: `${params.cleanTitle} ${params.primaryArtist}`,
    });
    const res = await fetchWithTimeout(
      `https://api.paxsenix.org/lyrics/applemusic?${qs.toString()}`,
      { headers: { Authorization: `Bearer ${apiKey}`, 'User-Agent': USER_AGENT } },
      5000
    );
    if (res.status === 404) return emptyProviderResult('paxsenix', 'not_found');
    if (res.status === 401 || res.status === 403) {
      return emptyProviderResult('paxsenix', 'auth_required', `HTTP ${res.status}`);
    }
    if (!res.ok) return emptyProviderResult('paxsenix', 'error', `HTTP ${res.status}`);
    const data = (await res.json()) as any;
    const rawTtml = String(data?.ttml || data?.lyrics || '');
    if (!rawTtml) return emptyProviderResult('paxsenix', 'not_found');
    const parsed = parseLrcContent(rawTtml);
    if (parsed.lines.length === 0) return emptyProviderResult('paxsenix', 'not_found');
    return {
      providerId: 'paxsenix',
      providerName: LYRICS_PROVIDER_CATALOG.paxsenix.name,
      status: 'found',
      syncType: parsed.hasWordTimestamps ? 'word' : 'line',
      lineCount: parsed.lines.length,
      lines: parsed.lines,
      attribution: 'Paxsenix',
    };
  } catch (err) {
    return emptyProviderResult(
      'paxsenix',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 11. SimpMusic (honest client-restriction reporting)
async function querySimpMusic(params: {
  cleanTitle: string;
  primaryArtist: string;
  videoId: string | null;
}): Promise<LyricsProviderResult> {
  try {
    const url = params.videoId
      ? `https://api-lyrics.simpmusic.org/v1/${encodeURIComponent(params.videoId)}`
      : `https://api-lyrics.simpmusic.org/v1/search?q=${encodeURIComponent(
          `${params.cleanTitle} ${params.primaryArtist}`
        )}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 4000);
    if (res.status === 401 || res.status === 403) {
      return emptyProviderResult('simpmusic', 'auth_required', 'Restricted to official SimpMusic clients');
    }
    if (res.status === 404) {
      return emptyProviderResult('simpmusic', 'not_found');
    }
    if (!res.ok) {
      return emptyProviderResult('simpmusic', 'error', `HTTP ${res.status}`);
    }
    const json = (await res.json()) as any;
    const first = Array.isArray(json?.data) ? json.data[0] : json?.data || json;
    const synced = String(first?.syncedLyrics || '');
    const plain = String(first?.plainLyrics || '');
    if (synced) {
      const parsed = parseLrcContent(synced);
      if (parsed.lines.length > 0) {
        return {
          providerId: 'simpmusic',
          providerName: LYRICS_PROVIDER_CATALOG.simpmusic.name,
          status: 'found',
          syncType: parsed.hasWordTimestamps ? 'word' : 'line',
          lineCount: parsed.lines.length,
          lines: parsed.lines,
          plainLyrics: plain || undefined,
          attribution: 'SimpMusic',
        };
      }
    }
    if (plain) {
      return {
        providerId: 'simpmusic',
        providerName: LYRICS_PROVIDER_CATALOG.simpmusic.name,
        status: 'found',
        syncType: 'plain',
        lineCount: plain.split(/\r?\n/).filter((l) => l.trim()).length,
        lines: [],
        plainLyrics: plain,
        attribution: 'SimpMusic',
      };
    }
    return emptyProviderResult('simpmusic', 'not_found');
  } catch (err) {
    return emptyProviderResult(
      'simpmusic',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

// 12. BiniLyrics (edge-protected TTML endpoint)
async function queryBiniLyrics(params: {
  cleanTitle: string;
  primaryArtist: string;
  expectedDur: number;
}): Promise<LyricsProviderResult> {
  try {
    const qs = new URLSearchParams({
      s: params.cleanTitle,
      a: params.primaryArtist,
    });
    if (params.expectedDur > 0) qs.set('d', String(params.expectedDur));
    const res = await fetchWithTimeout(
      `https://lyrics-api.binimum.org/ttml/getLyrics?${qs.toString()}`,
      { headers: { 'User-Agent': USER_AGENT } },
      4000
    );
    if (res.status === 404) {
      return emptyProviderResult('binilyrics', 'not_found');
    }
    if (res.status === 403 || res.status === 401) {
      return emptyProviderResult('binilyrics', 'error', 'Edge-protected endpoint');
    }
    if (!res.ok) {
      return emptyProviderResult('binilyrics', 'error', `HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('json') && !contentType.includes('xml')) {
      return emptyProviderResult('binilyrics', 'error', "Couldn't reach it just now");
    }
    const data = (await res.json()) as any;
    const ttml = String(data?.ttml || '');
    if (!ttml) return emptyProviderResult('binilyrics', 'not_found');
    const parsed = parseTtmlContent(ttml);
    if (parsed.lines.length === 0) return emptyProviderResult('binilyrics', 'not_found');
    return {
      providerId: 'binilyrics',
      providerName: LYRICS_PROVIDER_CATALOG.binilyrics.name,
      status: 'found',
      syncType: parsed.hasWordTimestamps ? 'word' : 'line',
      lineCount: parsed.lines.length,
      lines: parsed.lines,
      attribution: 'BiniLyrics',
    };
  } catch (err) {
    return emptyProviderResult(
      'binilyrics',
      'error',
      err instanceof Error ? err.message : "Couldn't reach it just now"
    );
  }
}

function selectBestProviderResult(
  results: LyricsProviderResult[],
  order: LyricsProviderId[],
  disabledSet: Set<LyricsProviderId>,
  selectedMode: 'auto' | LyricsProviderId,
  autoSelect: boolean,
  prioritizeSyllableLyrics: boolean = true
): LyricsProviderResult | null {
  const byId = new Map(results.map((r) => [r.providerId, r]));

  // Manual per-song override always honors chosen provider if it has lyrics
  if (selectedMode !== 'auto') {
    const manual = byId.get(selectedMode);
    if (manual && manual.status === 'found') {
      return manual;
    }
    return null;
  }

  const eligible = results.filter(
    (r) => !disabledSet.has(r.providerId) && r.status === 'found'
  );
  if (eligible.length === 0) return null;

  const orderIndex = new Map(order.map((id, idx) => [id, idx]));

  if (!autoSelect) {
    // Pure Settings order first-match
    eligible.sort(
      (a, b) => (orderIndex.get(a.providerId) ?? 999) - (orderIndex.get(b.providerId) ?? 999)
    );
    return eligible[0];
  }

  // Quality-first ranking: syllable > word > line > plain > none (or equalized sync tier if prioritizeSyllableLyrics is off), tie-broken by user priority order
  eligible.sort((a, b) => {
    if (prioritizeSyllableLyrics) {
      const rankDiff = SYNC_QUALITY_RANK[b.syncType] - SYNC_QUALITY_RANK[a.syncType];
      if (rankDiff !== 0) return rankDiff;
    } else {
      const aSynced = a.syncType === 'syllable' || a.syncType === 'word' || a.syncType === 'line' ? 2 : (a.syncType === 'plain' ? 1 : 0);
      const bSynced = b.syncType === 'syllable' || b.syncType === 'word' || b.syncType === 'line' ? 2 : (b.syncType === 'plain' ? 1 : 0);
      const diff = bSynced - aSynced;
      if (diff !== 0) return diff;
    }
    return (orderIndex.get(a.providerId) ?? 999) - (orderIndex.get(b.providerId) ?? 999);
  });

  return eligible[0];
}

export async function lookupMultiProviderLyrics(
  params: LyricsLookupParams
): Promise<LyricsPayload> {
  const { cleanTitle, cleanArtist, primaryArtist, variantTokens } = cleanTrackMetadata(
    params.title,
    params.artist
  );
  const expectedDur = params.duration && params.duration > 20 ? Math.round(params.duration) : 0;
  const order = normalizeLyricsProviderOrder(params.order || DEFAULT_LYRICS_PROVIDER_ORDER);
  const disabledSet = new Set<LyricsProviderId>(params.disabled || []);
  const selectedMode: 'auto' | LyricsProviderId = params.source || 'auto';
  const autoSelect = params.autoSelect !== false;
  const prioritizeSyllableLyrics = params.prioritizeSyllableLyrics !== false;

  const bundleCacheKey = `lyrics_bundle_v3:${cleanArtist.toLowerCase()}:${cleanTitle.toLowerCase()}:${expectedDur}:${
    params.videoId || ''
  }:${params.isrc || ''}`;

  let providerResults = apiCache.get<LyricsProviderResult[]>(bundleCacheKey);

  if (!providerResults) {
    // Pre-resolve ISRC (Deezer) & YouTube Music videoId in parallel with core queries
    const isrcPromise = params.isrc
      ? Promise.resolve(params.isrc)
      : resolveIsrcViaDeezer(cleanTitle, primaryArtist, expectedDur, variantTokens);

    const videoIdPromise =
      params.videoId && /^[a-zA-Z0-9_-]{11}$/.test(params.videoId)
        ? Promise.resolve(params.videoId)
        : resolveYouTubeMusicVideoId(cleanTitle, primaryArtist);

    // Run independent HTTP providers right away in parallel
    const lyricsPlusPromise = queryLyricsPlus({
      cleanTitle,
      primaryArtist,
      album: params.album,
      expectedDur,
    });
    const lrclibPromise = queryLrclib({
      cleanTitle,
      primaryArtist,
      album: params.album,
      expectedDur,
      variantTokens,
    });
    const neteasePromise = queryNetEase({
      cleanTitle,
      primaryArtist,
      expectedDur,
      variantTokens,
    });
    const kugouPromise = queryKuGou({
      cleanTitle,
      primaryArtist,
      expectedDur,
      variantTokens,
    });
    const betterLyricsPromise = queryBetterLyrics({
      cleanTitle,
      primaryArtist,
      album: params.album,
      expectedDur,
    });
    const paxsenixPromise = queryPaxsenix({
      cleanTitle,
      primaryArtist,
    });
    const biniLyricsPromise = queryBiniLyrics({
      cleanTitle,
      primaryArtist,
      expectedDur,
    });

    const [
      deezerIsrc,
      resolvedVideoId,
      lpBundle,
      lrclibRes,
      neteaseRes,
      kugouRes,
      betterRes,
      paxRes,
      biniRes,
    ] = await Promise.all([
      isrcPromise,
      videoIdPromise,
      lyricsPlusPromise,
      lrclibPromise,
      neteasePromise,
      kugouPromise,
      betterLyricsPromise,
      paxsenixPromise,
      biniLyricsPromise,
    ]);

    const effectiveIsrc = deezerIsrc || lpBundle.discoveredIsrc;

    const [lrcRedRes, unisonRes, ytmRes, ytCaptionsRes, simpRes] = await Promise.all([
      queryLrcRed(effectiveIsrc),
      queryUnison({
        cleanTitle,
        primaryArtist,
        expectedDur,
        videoId: resolvedVideoId,
      }),
      queryYouTubeMusic(resolvedVideoId),
      queryYouTubeCaptions(resolvedVideoId),
      querySimpMusic({
        cleanTitle,
        primaryArtist,
        videoId: resolvedVideoId,
      }),
    ]);

    providerResults = [
      lrcRedRes,
      lpBundle.result,
      unisonRes,
      lrclibRes,
      neteaseRes,
      kugouRes,
      ytmRes,
      ytCaptionsRes,
      betterRes,
      paxRes,
      simpRes,
      biniRes,
    ];

    apiCache.set(bundleCacheKey, providerResults, 20 * 60 * 1000);
  }

  // Order provider list strictly matching configured preference order
  const orderMap = new Map(order.map((id, i) => [id, i]));
  const orderedProviders = [...providerResults].sort(
    (a, b) => (orderMap.get(a.providerId) ?? 999) - (orderMap.get(b.providerId) ?? 999)
  );

  const chosen = selectBestProviderResult(
    orderedProviders,
    order,
    disabledSet,
    selectedMode,
    autoSelect,
    prioritizeSyllableLyrics
  );

  if (chosen) {
    const isSynced = chosen.syncType === 'syllable' || chosen.syncType === 'word' || chosen.syncType === 'line';
    return {
      status: isSynced ? 'synced' : 'plain',
      source: chosen.providerId,
      sourceLabel: chosen.providerName,
      selectedMode,
      syncType: chosen.syncType,
      attribution: chosen.attribution,
      lines: chosen.lines,
      plainLyrics: chosen.plainLyrics,
      hasWordTimestamps: chosen.syncType === 'syllable' || chosen.syncType === 'word',
      message: isSynced
        ? undefined
        : `Plain lyrics from ${chosen.providerName} (timestamps unavailable).`,
      providers: orderedProviders,
    };
  }

  return {
    status: 'unavailable',
    source: selectedMode === 'auto' ? 'none' : selectedMode,
    sourceLabel:
      selectedMode !== 'auto' ? LYRICS_PROVIDER_CATALOG[selectedMode]?.name : undefined,
    selectedMode,
    syncType: 'none',
    lines: [],
    message:
      selectedMode !== 'auto'
        ? `${LYRICS_PROVIDER_CATALOG[selectedMode]?.name || selectedMode} has no lyrics for this track. Switch back to Automatic or choose another source.`
        : 'No lyrics were found across available providers for this track. You can import a local .lrc or .ttml file.',
    providers: orderedProviders,
  };
}

// Keep backward-compatible signature
export async function lookupSyncedLyrics(params: {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
}): Promise<LyricsPayload> {
  return lookupMultiProviderLyrics(params);
}
