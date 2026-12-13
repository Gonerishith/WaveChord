export const MAX_IMPORT_SONGS = 500;

export interface ParsedImportSong {
  title: string;
  artist: string;
  artists: string[];
  album?: string;
  duration?: number; // integer seconds when provided
}

export interface DetectedCsvColumns {
  title?: string;
  artist?: string;
  album?: string;
  duration?: string;
}

export interface ImportParseResult {
  sourceType: 'csv' | 'list';
  songs: ParsedImportSong[];
  totalParsed: number;
  exceedsLimit: boolean;
  skippedRows: number;
  detectedColumns?: DetectedCsvColumns;
  error?: string;
}

function stripBom(input: string): string {
  return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
}

function cleanTextField(value: string, maxLen = 200): string {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * RFC 4180 CSV parser supporting UTF-8, quoted commas, escaped quotes (""),
 * embedded newlines inside quoted fields, and CRLF / LF / CR line endings.
 */
export function parseCsvRows(rawText: string): string[][] {
  const text = stripBom(String(rawText || ''));
  if (!text.trim()) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
      continue;
    }

    if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      continue;
    }

    currentField += ch;
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Splits multi-artist fields separated by semicolons or commas, deduplicating while
 * keeping display order intact. Semicolon separation takes priority so Exportify-style
 * lists ("Artist A; Artist B") preserve internal commas within a single artist name.
 */
export function parseArtistsField(rawArtist: string): { display: string; artists: string[] } {
  const cleaned = cleanTextField(rawArtist, 240);
  if (!cleaned) return { display: '', artists: [] };

  const rawParts = cleaned.includes(';')
    ? cleaned.split(';')
    : cleaned.split(',');

  const artists: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    const item = cleanTextField(part, 120);
    if (!item) continue;
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      artists.push(item);
    }
  }

  return {
    display: artists.join(', '),
    artists,
  };
}

/**
 * Parses CSV duration strings into integer seconds.
 * Supports:
 *  - Milliseconds when header mentions ms/milli or integer >= 10000
 *  - mm:ss and hh:mm:ss
 *  - Numeric seconds
 */
export function parseDurationToSeconds(
  rawValue: string,
  headerHint?: string
): number | undefined {
  const cleaned = cleanTextField(rawValue, 40);
  if (!cleaned) return undefined;

  // mm:ss or hh:mm:ss
  const clockMatch = cleaned.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (clockMatch) {
    const a = Number(clockMatch[1]);
    const b = Number(clockMatch[2]);
    const c = clockMatch[3] !== undefined ? Number(clockMatch[3]) : undefined;
    const total = c !== undefined ? a * 3600 + b * 60 + c : a * 60 + b;
    if (Number.isFinite(total) && total > 0 && total <= 7200) {
      return Math.round(total);
    }
    return undefined;
  }

  const numericStr = cleaned.replace(/,/g, '').replace(/\s*(ms|sec|secs|seconds|s)$/i, '');
  if (!/^\d+(?:\.\d+)?$/.test(numericStr)) return undefined;
  const num = Number(numericStr);
  if (!Number.isFinite(num) || num <= 0) return undefined;

  const hintLower = String(headerHint || '').toLowerCase();
  const valueHasMsSuffix = /\bms$/i.test(cleaned);
  const headerIsMs =
    /\bms\b/.test(hintLower) ||
    hintLower.includes('(ms)') ||
    hintLower.includes('_ms') ||
    hintLower.includes('millisecond');
  const headerIsSec =
    !headerIsMs &&
    (/\bsec/.test(hintLower) || hintLower.includes('(s)') || hintLower.includes('_s'));

  let seconds: number;
  if (valueHasMsSuffix || headerIsMs || (!headerIsSec && num >= 10000)) {
    seconds = Math.round(num / 1000);
  } else {
    seconds = Math.round(num);
  }

  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 7200) return undefined;
  return seconds;
}

function normalizeHeader(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findColumnIndex(headers: string[], exactCandidates: string[], fallbackMatcher?: (norm: string) => boolean): number {
  const normalized = headers.map(normalizeHeader);
  for (const candidate of exactCandidates) {
    const idx = normalized.findIndex((h) => h === candidate);
    if (idx !== -1) return idx;
  }
  if (fallbackMatcher) {
    const idx = normalized.findIndex((h) => fallbackMatcher(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Parses a CSV file on the client device using flexible, case-insensitive header detection.
 */
export function parseCsvTracks(csvText: string): ImportParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      sourceType: 'csv',
      songs: [],
      totalParsed: 0,
      exceedsLimit: false,
      skippedRows: 0,
      error: 'The CSV file must include a header row and at least one song row.',
    };
  }

  const headers = rows[0].map((h) => cleanTextField(h, 80));

  const titleIdx = findColumnIndex(
    headers,
    ['track name', 'title', 'song', 'song name', 'track title', 'track', 'name'],
    (h) =>
      (h.includes('track') || h.includes('song') || h.includes('title')) &&
      !h.includes('uri') &&
      !h.includes('url') &&
      !h.includes('id') &&
      !h.includes('number') &&
      !h.includes('duration') &&
      !h.includes('album') &&
      !h.includes('artist')
  );

  const artistIdx = findColumnIndex(
    headers,
    ['artist name(s)', 'artist names', 'artist name', 'artist', 'artists', 'performer', 'creator'],
    (h) =>
      h.includes('artist') &&
      !h.includes('album') &&
      !h.includes('uri') &&
      !h.includes('url') &&
      !h.includes('id')
  );

  const albumIdx = findColumnIndex(
    headers,
    ['album name', 'album', 'album title', 'release'],
    (h) =>
      h.includes('album') &&
      !h.includes('artist') &&
      !h.includes('uri') &&
      !h.includes('url') &&
      !h.includes('id') &&
      !h.includes('image') &&
      !h.includes('date')
  );

  const durationIdx = findColumnIndex(
    headers,
    [
      'duration (ms)',
      'duration ms',
      'track duration (ms)',
      'duration',
      'duration (s)',
      'duration (sec)',
      'length',
      'time',
      'track duration',
    ],
    (h) => h.includes('duration') || h === 'length'
  );

  if (titleIdx === -1) {
    return {
      sourceType: 'csv',
      songs: [],
      totalParsed: 0,
      exceedsLimit: false,
      skippedRows: rows.length - 1,
      error:
        'Could not detect a song title column. Expected a header like "Track Name", "Title", or "Song".',
    };
  }

  if (artistIdx === -1) {
    return {
      sourceType: 'csv',
      songs: [],
      totalParsed: 0,
      exceedsLimit: false,
      skippedRows: rows.length - 1,
      error:
        'Could not detect an artist column. Expected a header like "Artist Name(s)" or "Artist".',
    };
  }

  const durationHeader = durationIdx !== -1 ? headers[durationIdx] : undefined;
  const songs: ParsedImportSong[] = [];
  let skippedRows = 0;

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const title = cleanTextField(row[titleIdx] || '', 180);
    const { display: artist, artists } = parseArtistsField(row[artistIdx] || '');
    if (!title || !artist) {
      skippedRows += 1;
      continue;
    }

    const album = albumIdx !== -1 ? cleanTextField(row[albumIdx] || '', 180) || undefined : undefined;
    const duration =
      durationIdx !== -1 ? parseDurationToSeconds(row[durationIdx] || '', durationHeader) : undefined;

    songs.push({
      title,
      artist,
      artists,
      album,
      duration,
    });
  }

  if (songs.length === 0) {
    return {
      sourceType: 'csv',
      songs: [],
      totalParsed: 0,
      exceedsLimit: false,
      skippedRows,
      detectedColumns: {
        title: headers[titleIdx],
        artist: headers[artistIdx],
        album: albumIdx !== -1 ? headers[albumIdx] : undefined,
        duration: durationHeader,
      },
      error: 'No valid songs with both title and artist were found in this CSV file.',
    };
  }

  return {
    sourceType: 'csv',
    songs,
    totalParsed: songs.length,
    exceedsLimit: songs.length > MAX_IMPORT_SONGS,
    skippedRows,
    detectedColumns: {
      title: headers[titleIdx],
      artist: headers[artistIdx],
      album: albumIdx !== -1 ? headers[albumIdx] : undefined,
      duration: durationHeader,
    },
  };
}

/**
 * Parses pasted text containing one song per line in the format "Title - Artist".
 */
export function parseTextTrackList(rawText: string): ImportParseResult {
  const text = stripBom(String(rawText || ''));
  const lines = text.split(/\r?\n/);
  const songs: ParsedImportSong[] = [];
  let skippedRows = 0;

  for (const rawLine of lines) {
    const line = cleanTextField(rawLine, 360);
    if (!line) continue;

    // Prefer spaced dash separators (" - ", " – ", " — ") from the right so hyphenated
    // titles or version suffixes ("Song - Slowed - Artist") preserve the title intact.
    let splitIdx = -1;
    let sepLen = 0;
    const spacedSeparators = [' - ', ' – ', ' — '];
    for (const sep of spacedSeparators) {
      const idx = line.lastIndexOf(sep);
      if (idx > 0 && idx > splitIdx) {
        splitIdx = idx;
        sepLen = sep.length;
      }
    }

    // Fallback to unspaced en/em dash if no spaced dash was found
    if (splitIdx === -1) {
      const unspacedDash = line.search(/[–—]/);
      if (unspacedDash > 0) {
        splitIdx = unspacedDash;
        sepLen = 1;
      }
    }

    if (splitIdx <= 0) {
      skippedRows += 1;
      continue;
    }

    const title = cleanTextField(line.slice(0, splitIdx), 180);
    const { display: artist, artists } = parseArtistsField(line.slice(splitIdx + sepLen));
    if (!title || !artist) {
      skippedRows += 1;
      continue;
    }

    songs.push({
      title,
      artist,
      artists,
    });
  }

  if (songs.length === 0) {
    return {
      sourceType: 'list',
      songs: [],
      totalParsed: 0,
      exceedsLimit: false,
      skippedRows,
      error: 'Enter one song per line in the format "Title - Artist".',
    };
  }

  return {
    sourceType: 'list',
    songs,
    totalParsed: songs.length,
    exceedsLimit: songs.length > MAX_IMPORT_SONGS,
    skippedRows,
  };
}

/**
 * Derives a clean editable playlist name from an uploaded CSV or text filename.
 */
export function derivePlaylistNameFromFilename(filename: string): string {
  const base = String(filename || '')
    .split(/[\\/]/)
    .pop() || '';
  const withoutExt = base.replace(/\.(csv|txt)$/i, '');
  const cleaned = cleanTextField(withoutExt.replace(/[_]+/g, ' '), 120);
  return cleaned || 'Imported Playlist';
}

export function limitImportSongsToMax(songs: readonly ParsedImportSong[]): ParsedImportSong[] {
  return songs.slice(0, MAX_IMPORT_SONGS);
}
