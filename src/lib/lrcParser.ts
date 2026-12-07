import type { LyricLine, LyricWord } from '../types/music';

function parseTtmlTimestamp(val: string): number | null {
  const s = val.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?s$/i.test(s)) {
    return Number(s.slice(0, -1));
  }
  if (/^\d+(\.\d+)?ms$/i.test(s)) {
    return Number(s.slice(0, -2)) / 1000;
  }
  const parts = s.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

function parseTtmlContent(ttmlText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  const lines: LyricLine[] = [];
  let hasWordTimestamps = false;
  const pRegex = /<p\b[^>]*\bbegin=["']([^"']+)["'][^>]*>([\s\S]*?)<\/p>/gi;
  const pEndRegex = /\bend=["']([^"']+)["']/i;
  const spanRegex = /<span\b[^>]*\bbegin=["']([^"']+)["'][^>]*>([\s\S]*?)<\/span>/gi;

  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(ttmlText)) !== null) {
    const pOpenTag = pMatch[0].slice(0, pMatch[0].indexOf('>') + 1);
    const pStart = parseTtmlTimestamp(pMatch[1]);
    if (pStart === null) continue;
    const endMatch = pEndRegex.exec(pOpenTag);
    const pEnd = endMatch ? parseTtmlTimestamp(endMatch[1]) ?? undefined : undefined;
    const inner = pMatch[2];

    const words: LyricWord[] = [];
    spanRegex.lastIndex = 0;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = spanRegex.exec(inner)) !== null) {
      const sOpenTag = sMatch[0].slice(0, sMatch[0].indexOf('>') + 1);
      const wStart = parseTtmlTimestamp(sMatch[1]);
      if (wStart === null) continue;
      const sEndMatch = pEndRegex.exec(sOpenTag);
      const wEnd = sEndMatch ? parseTtmlTimestamp(sEndMatch[1]) ?? undefined : undefined;
      const wText = sMatch[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (wText) {
        words.push({ time: wStart, endTime: wEnd, text: wText });
      }
    }

    const plainText = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!plainText) continue;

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
  return { lines, hasWordTimestamps };
}

export function parseClientLrc(lrcText: string): { lines: LyricLine[]; hasWordTimestamps: boolean } {
  if (/<tt\b|<p\b[^>]*\bbegin=/i.test(lrcText)) {
    const ttml = parseTtmlContent(lrcText);
    if (ttml.lines.length > 0) return ttml;
  }

  const rawLines = lrcText.split(/\r?\n/);
  const lines: LyricLine[] = [];
  let hasWordTimestamps = false;

  const lineRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const wordRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]*)/g;

  for (const rawLine of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    lineRegex.lastIndex = 0;

    while ((match = lineRegex.exec(rawLine)) !== null) {
      const m = Number(match[1]);
      const s = Number(match[2]);
      const frac = Number((match[3] || '0').padEnd(3, '0')) / 1000;
      timestamps.push(m * 60 + s + frac);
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
        : stripped.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '').trim();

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
