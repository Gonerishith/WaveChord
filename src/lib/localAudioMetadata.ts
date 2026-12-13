import type { StoredAudioFile } from './db';
import type { Playlist, Track } from '../types/music';

export type LibraryTrackSortKey = 'recent' | 'title' | 'artist' | 'duration' | 'size';

export interface ParsedLocalAudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  artworkDataUrl?: string;
}

export interface LocalLibraryGroup {
  id: string;
  name: string;
  subtitle: string;
  artwork?: string;
  tracks: Track[];
  totalDurationSec: number;
}

function readSyncSafeInt(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function decodeId3Text(bytes: Uint8Array, encodingByte: number): string {
  if (bytes.length === 0) return '';
  let decoded = '';
  try {
    if (encodingByte === 0) {
      decoded = new TextDecoder('iso-8859-1').decode(bytes);
    } else if (encodingByte === 1 || encodingByte === 2) {
      const hasBomLE = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
      const hasBomBE = bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff;
      if (hasBomLE) {
        decoded = new TextDecoder('utf-16le').decode(bytes.subarray(2));
      } else if (hasBomBE) {
        decoded = new TextDecoder('utf-16be').decode(bytes.subarray(2));
      } else {
        decoded = new TextDecoder(encodingByte === 2 ? 'utf-16be' : 'utf-16le').decode(bytes);
      }
    } else {
      decoded = new TextDecoder('utf-8').decode(bytes);
    }
  } catch {
    decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return decoded.replace(/\u0000+$/g, '').replace(/\u0000/g, ' ').trim();
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function imageBytesToDataUrl(bytes: Uint8Array, mimeHint?: string): string | undefined {
  if (!bytes || bytes.length < 16 || bytes.length > 4 * 1024 * 1024) return undefined;
  let mime = (mimeHint || '').trim().toLowerCase();
  if (!mime.startsWith('image/')) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      mime = 'image/jpeg';
    } else if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      mime = 'image/png';
    } else if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46
    ) {
      mime = 'image/webp';
    } else {
      mime = 'image/jpeg';
    }
  }
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

function parseId3v2Metadata(bytes: Uint8Array): ParsedLocalAudioMetadata {
  if (
    bytes.length < 10 ||
    bytes[0] !== 0x49 ||
    bytes[1] !== 0x44 ||
    bytes[2] !== 0x33
  ) {
    return {};
  }
  const versionMajor = bytes[3];
  if (versionMajor < 3 || versionMajor > 4) return {};
  const flags = bytes[5];
  const tagSize = readSyncSafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  // Skip extended header if present
  if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize = versionMajor === 4 ? readSyncSafeInt(bytes, pos) : readUint32BE(bytes, pos);
    pos += versionMajor === 4 ? extSize : extSize + 4;
  }

  const out: ParsedLocalAudioMetadata = {};

  while (pos + 10 <= tagEnd) {
    const frameId = String.fromCharCode(
      bytes[pos],
      bytes[pos + 1],
      bytes[pos + 2],
      bytes[pos + 3]
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      versionMajor === 4 ? readSyncSafeInt(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
    pos += 10;
    if (frameSize <= 0 || pos + frameSize > tagEnd) break;

    const payload = bytes.subarray(pos, pos + frameSize);
    pos += frameSize;

    if (frameId === 'TIT2' && !out.title && payload.length > 1) {
      out.title = decodeId3Text(payload.subarray(1), payload[0]) || undefined;
    } else if (frameId === 'TPE1' && !out.artist && payload.length > 1) {
      out.artist = decodeId3Text(payload.subarray(1), payload[0]) || undefined;
    } else if (frameId === 'TALB' && !out.album && payload.length > 1) {
      out.album = decodeId3Text(payload.subarray(1), payload[0]) || undefined;
    } else if (frameId === 'APIC' && !out.artworkDataUrl && payload.length > 4) {
      const enc = payload[0];
      let p = 1;
      let mimeEnd = p;
      while (mimeEnd < payload.length && payload[mimeEnd] !== 0) mimeEnd++;
      const mime = new TextDecoder('ascii').decode(payload.subarray(p, mimeEnd));
      p = mimeEnd + 1; // skip NUL + 1 byte picture type
      if (p < payload.length) {
        p += 1; // picture type byte
        if (enc === 1 || enc === 2) {
          while (p + 1 < payload.length && !(payload[p] === 0 && payload[p + 1] === 0)) {
            p += 2;
          }
          p += 2;
        } else {
          while (p < payload.length && payload[p] !== 0) p++;
          p += 1;
        }
        if (p < payload.length) {
          out.artworkDataUrl = imageBytesToDataUrl(payload.subarray(p), mime);
        }
      }
    }
  }

  return out;
}

function parseFlacMetadata(bytes: Uint8Array): ParsedLocalAudioMetadata {
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return {};
  }

  const out: ParsedLocalAudioMetadata = {};
  let pos = 4;

  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const length =
      (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;
    if (length < 0 || pos + length > bytes.length) break;

    const block = bytes.subarray(pos, pos + length);
    pos += length;

    if (blockType === 4 && block.length >= 8) {
      // VORBIS_COMMENT (little-endian uint32 lengths)
      const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
      let p = 0;
      const vendorLen = view.getUint32(p, true);
      p += 4 + vendorLen;
      if (p + 4 <= block.length) {
        const count = view.getUint32(p, true);
        p += 4;
        for (let i = 0; i < count && p + 4 <= block.length; i++) {
          const itemLen = view.getUint32(p, true);
          p += 4;
          if (p + itemLen > block.length) break;
          const entry = new TextDecoder('utf-8', { fatal: false }).decode(
            block.subarray(p, p + itemLen)
          );
          p += itemLen;
          const eq = entry.indexOf('=');
          if (eq <= 0) continue;
          const key = entry.slice(0, eq).trim().toUpperCase();
          const val = entry.slice(eq + 1).trim();
          if (!val) continue;
          if (key === 'TITLE' && !out.title) out.title = val;
          else if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !out.artist) out.artist = val;
          else if (key === 'ALBUM' && !out.album) out.album = val;
        }
      }
    } else if (blockType === 6 && !out.artworkDataUrl && block.length >= 32) {
      // METADATA_BLOCK_PICTURE (big-endian)
      const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
      let p = 4; // picture type
      const mimeLen = view.getUint32(p, false);
      p += 4;
      if (p + mimeLen + 4 <= block.length) {
        const mime = new TextDecoder('ascii').decode(block.subarray(p, p + mimeLen));
        p += mimeLen;
        const descLen = view.getUint32(p, false);
        p += 4 + descLen + 16; // skip width, height, depth, colors (4*4)
        if (p + 4 <= block.length) {
          const dataLen = view.getUint32(p, false);
          p += 4;
          if (dataLen > 0 && p + dataLen <= block.length) {
            out.artworkDataUrl = imageBytesToDataUrl(block.subarray(p, p + dataLen), mime);
          }
        }
      }
    }

    if (isLast) break;
  }

  return out;
}

/**
 * Extracts genuine embedded metadata (ID3v2 / FLAC Vorbis + Cover Art) from a local audio Blob/File.
 * Bounded to the first 1.5 MB so large lossless files parse instantaneously on main thread.
 */
export async function parseLocalAudioMetadata(blob: Blob): Promise<ParsedLocalAudioMetadata> {
  try {
    const sliceLen = Math.min(blob.size, 1536 * 1024);
    if (sliceLen < 16) return {};
    const buf = await blob.slice(0, sliceLen).arrayBuffer();
    const bytes = new Uint8Array(buf);

    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
      return parseId3v2Metadata(bytes);
    }
    if (
      bytes[0] === 0x66 &&
      bytes[1] === 0x4c &&
      bytes[2] === 0x61 &&
      bytes[3] === 0x43
    ) {
      return parseFlacMetadata(bytes);
    }
    return {};
  } catch {
    return {};
  }
}

export function extractLocalFolderInfo(relativePath?: string | null): {
  folderPath: string;
  folderName: string;
} {
  const clean = String(relativePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();
  if (!clean || !clean.includes('/')) {
    return {
      folderPath: 'Device Imports',
      folderName: 'Device Imports',
    };
  }
  const parts = clean.split('/').filter(Boolean);
  if (parts.length <= 1) {
    return {
      folderPath: 'Device Imports',
      folderName: 'Device Imports',
    };
  }
  const dirParts = parts.slice(0, -1);
  return {
    folderPath: dirParts.join('/'),
    folderName: dirParts[dirParts.length - 1] || 'Device Imports',
  };
}

export function formatMinutesLabel(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.round(safe / 60);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
  }
  return `${mins} min`;
}

export function formatTrackDurationCompact(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function filterCompletedOfflineRecords(records: StoredAudioFile[]): StoredAudioFile[] {
  return records.filter((rec) => {
    if (!rec || rec.kind !== 'offline') return false;
    if (!rec.blob || rec.blob.size <= 0) return false;
    if (!rec.track || !rec.track.id || !rec.track.title) return false;
    return true;
  });
}

export function sortStoredRecords(
  records: StoredAudioFile[],
  sortBy: LibraryTrackSortKey
): StoredAudioFile[] {
  const copy = [...records];
  switch (sortBy) {
    case 'title':
      return copy.sort((a, b) => (a.track.title || '').localeCompare(b.track.title || ''));
    case 'artist':
      return copy.sort((a, b) => (a.track.artist || '').localeCompare(b.track.artist || ''));
    case 'duration':
      return copy.sort((a, b) => (b.track.duration || 0) - (a.track.duration || 0));
    case 'size':
      return copy.sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
    case 'recent':
    default:
      return copy.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }
}

export function sortLocalTracks(
  tracks: Track[],
  sortBy: LibraryTrackSortKey,
  addedAtById?: Map<string, number>,
  sizeById?: Map<string, number>
): Track[] {
  const copy = [...tracks];
  switch (sortBy) {
    case 'title':
      return copy.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    case 'artist':
      return copy.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
    case 'duration':
      return copy.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    case 'size':
      return copy.sort((a, b) => (sizeById?.get(b.id) || 0) - (sizeById?.get(a.id) || 0));
    case 'recent':
    default:
      return copy.sort((a, b) => (addedAtById?.get(b.id) || 0) - (addedAtById?.get(a.id) || 0));
  }
}

export function groupLocalTracksByArtist(tracks: Track[]): LocalLibraryGroup[] {
  const map = new Map<string, LocalLibraryGroup>();
  for (const t of tracks) {
    const artistName = (t.artist || 'Unknown Artist').trim() || 'Unknown Artist';
    const key = artistName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(t);
      existing.totalDurationSec += Math.max(0, t.duration || 0);
      if (!existing.artwork && t.artwork) existing.artwork = t.artwork;
    } else {
      map.set(key, {
        id: `artist:${key}`,
        name: artistName,
        subtitle: '',
        artwork: t.artwork || undefined,
        tracks: [t],
        totalDurationSec: Math.max(0, t.duration || 0),
      });
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      subtitle: `${g.tracks.length} ${g.tracks.length === 1 ? 'track' : 'tracks'}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function groupLocalTracksByAlbum(tracks: Track[]): LocalLibraryGroup[] {
  const map = new Map<string, LocalLibraryGroup>();
  for (const t of tracks) {
    const albumName = (t.album || 'Local Files').trim() || 'Local Files';
    const artistName = (t.artist || 'Unknown Artist').trim() || 'Unknown Artist';
    const key = `${albumName.toLowerCase()}::${artistName.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(t);
      existing.totalDurationSec += Math.max(0, t.duration || 0);
      if (!existing.artwork && t.artwork) existing.artwork = t.artwork;
    } else {
      map.set(key, {
        id: `album:${key}`,
        name: albumName,
        subtitle: artistName,
        artwork: t.artwork || undefined,
        tracks: [t],
        totalDurationSec: Math.max(0, t.duration || 0),
      });
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      subtitle: `${g.subtitle} · ${g.tracks.length} ${g.tracks.length === 1 ? 'track' : 'tracks'}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function groupLocalTracksByFolder(tracks: Track[]): LocalLibraryGroup[] {
  const map = new Map<string, LocalLibraryGroup>();
  for (const t of tracks) {
    const folderPath = (t.folderPath || t.folderName || 'Device Imports').trim() || 'Device Imports';
    const folderName = (t.folderName || folderPath.split('/').pop() || 'Device Imports').trim();
    const key = folderPath.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.tracks.push(t);
      existing.totalDurationSec += Math.max(0, t.duration || 0);
      if (!existing.artwork && t.artwork) existing.artwork = t.artwork;
    } else {
      map.set(key, {
        id: `folder:${key}`,
        name: folderName,
        subtitle: folderPath,
        artwork: t.artwork || undefined,
        tracks: [t],
        totalDurationSec: Math.max(0, t.duration || 0),
      });
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      subtitle: `${g.tracks.length} ${g.tracks.length === 1 ? 'track' : 'tracks'} · ${g.subtitle}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildLocalPlaylistsGroups(
  playlists: Playlist[],
  localTracks: Track[]
): LocalLibraryGroup[] {
  const localIdSet = new Set(localTracks.map((t) => t.id));
  const groups: LocalLibraryGroup[] = [];
  for (const pl of playlists) {
    const matched = pl.tracks.filter((t) => t.provider === 'local' || localIdSet.has(t.id));
    if (matched.length === 0) continue;
    const totalDur = matched.reduce((sum, t) => sum + Math.max(0, t.duration || 0), 0);
    groups.push({
      id: `playlist:${pl.id}`,
      name: pl.name,
      subtitle: `${matched.length} local ${matched.length === 1 ? 'track' : 'tracks'}`,
      artwork: pl.artwork || matched.find((t) => t.artwork)?.artwork,
      tracks: matched,
      totalDurationSec: totalDur,
    });
  }
  return groups;
}
