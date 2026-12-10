import type { AudioCodec, AudioStreamInfo, Track } from '../types/music';
import { getAudioFile } from './db';

export const DEFAULT_AUDIO_SOURCE_ORDER = ['local', 'audius', 'jamendo', 'saavn', 'youtube_music'];

export interface BrowserAudioFormatSupport {
  flac: boolean;
  alac: boolean;
  wav: boolean;
  aac: boolean;
  mp3: boolean;
  opus: boolean;
  ogg: boolean;
}

export function detectBrowserAudioSupport(): BrowserAudioFormatSupport {
  if (typeof document === 'undefined') {
    return { flac: false, alac: false, wav: true, aac: true, mp3: true, opus: true, ogg: true };
  }
  const el = document.createElement('audio');
  const can = (mime: string) => Boolean(el.canPlayType && el.canPlayType(mime) !== '');
  return {
    flac: can('audio/flac') || can('audio/x-flac'),
    alac: can('audio/mp4; codecs="alac"'),
    wav: can('audio/wav; codecs="1"') || can('audio/wav'),
    aac: can('audio/mp4; codecs="mp4a.40.2"') || can('audio/aac'),
    mp3: can('audio/mpeg'),
    opus: can('audio/ogg; codecs="opus"') || can('audio/webm; codecs="opus"'),
    ogg: can('audio/ogg; codecs="vorbis"'),
  };
}

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Inspects genuine binary audio headers from local Blob/File bytes (FLAC STREAMINFO & WAV RIFF fmt)
 * so WaveChord reports real sample rate, bit depth, channels, and lossless status — never fabricated values.
 */
export async function inspectLocalAudioBlob(
  blob: Blob,
  filenameHint = '',
  durationSec = 0
): Promise<AudioStreamInfo> {
  const mime = (blob.type || '').toLowerCase();
  const ext = filenameHint.toLowerCase();
  const estimatedKbps =
    durationSec > 1 && blob.size > 0 ? Math.round((blob.size * 8) / (durationSec * 1000)) : undefined;

  let codec: AudioCodec = 'UNKNOWN';
  let container: string | undefined;
  let sampleRateHz: number | undefined;
  let bitDepth: number | undefined;
  let channels: number | undefined;
  let verifiedByHeader = false;

  try {
    const headerBuf = await blob.slice(0, 64).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);

    // FLAC magic: "fLaC" (0x66 0x4C 0x61 0x43) + STREAMINFO block (type 0)
    if (
      bytes.length >= 26 &&
      bytes[0] === 0x66 &&
      bytes[1] === 0x4c &&
      bytes[2] === 0x61 &&
      bytes[3] === 0x43
    ) {
      codec = 'FLAC';
      container = 'FLAC';
      // STREAMINFO begins at offset 8 (4 magic + 4 metadata block header)
      // Bytes 18..25 hold 20-bit sampleRate, 3-bit (channels-1), 5-bit (bitsPerSample-1), 36-bit totalSamples
      const b18 = bytes[18];
      const b19 = bytes[19];
      const b20 = bytes[20];
      const b21 = bytes[21];
      sampleRateHz = (b18 << 12) | (b19 << 4) | (b20 >> 4);
      channels = ((b20 >> 1) & 0x07) + 1;
      bitDepth = (((b20 & 0x01) << 4) | (b21 >> 4)) + 1;
      verifiedByHeader = true;
    }
    // WAV magic: "RIFF" ... "WAVE"
    else if (
      bytes.length >= 36 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x41 &&
      bytes[10] === 0x56 &&
      bytes[11] === 0x45
    ) {
      codec = 'WAV';
      container = 'RIFF/WAVE';
      const view = new DataView(headerBuf);
      channels = view.getUint16(22, true);
      sampleRateHz = view.getUint32(24, true);
      bitDepth = view.getUint16(34, true);
      verifiedByHeader = true;
    }
    // Ogg magic: "OggS"
    else if (bytes.length >= 36 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      const ascii = String.fromCharCode(...bytes.slice(28, 36));
      if (ascii.startsWith('OpusHead')) {
        codec = 'OPUS';
        container = 'OGG';
        verifiedByHeader = true;
      } else {
        codec = 'OGG';
        container = 'OGG';
        verifiedByHeader = true;
      }
    }
  } catch {
    // Fallback to MIME / extension below
  }

  if (codec === 'UNKNOWN') {
    if (mime.includes('flac') || ext.endsWith('.flac')) {
      codec = 'FLAC';
      container = 'FLAC';
    } else if (mime.includes('alac')) {
      codec = 'ALAC';
      container = 'MP4';
    } else if (mime.includes('wav') || ext.endsWith('.wav')) {
      codec = 'WAV';
      container = 'WAV';
    } else if (mime.includes('opus') || ext.endsWith('.opus')) {
      codec = 'OPUS';
      container = 'OGG/WEBM';
    } else if (mime.includes('ogg') || ext.endsWith('.ogg')) {
      codec = 'OGG';
      container = 'OGG';
    } else if (mime.includes('aac') || mime.includes('mp4') || ext.endsWith('.m4a') || ext.endsWith('.aac')) {
      codec = 'AAC';
      container = 'MP4/M4A';
    } else if (mime.includes('mpeg') || mime.includes('mp3') || ext.endsWith('.mp3')) {
      codec = 'MP3';
      container = 'MPEG';
    }
  }

  const isLossless = codec === 'FLAC' || codec === 'ALAC' || codec === 'WAV';
  return {
    codec,
    container,
    bitrateKbps: estimatedKbps,
    sampleRateHz,
    bitDepth,
    channels,
    isLossless,
    sourceId: 'local',
    sourceName: 'Local Device Library',
    verifiedByHeader,
  };
}

/**
 * Matches a catalog track against the user's imported local IndexedDB tracks
 * when the Local Device Library source is enabled.
 */
export async function matchLocalLibraryTrack(
  target: Track,
  localTracks: Track[],
  ownerUid?: string | null
): Promise<{ track: Track; blob: Blob; audioInfo: AudioStreamInfo } | null> {
  if (!ownerUid) return null;
  const direct = await getAudioFile(target.id, ownerUid);
  if (direct?.blob) {
    const info = await inspectLocalAudioBlob(direct.blob, target.title, target.duration);
    return { track: target, blob: direct.blob, audioInfo: info };
  }

  if (!localTracks.length) return null;
  const targetTitle = normalizeText(target.title);
  const targetArtist = normalizeText(target.artist.split(/[,&]/)[0] || target.artist);
  if (!targetTitle) return null;

  for (const local of localTracks) {
    const lt = normalizeText(local.title);
    const la = normalizeText(local.artist);
    const titleMatches = lt === targetTitle || (targetTitle.length >= 4 && lt.includes(targetTitle));
    const artistMatches =
      !targetArtist ||
      la.includes(targetArtist) ||
      targetArtist.includes(la) ||
      lt.includes(targetArtist);
    if (!titleMatches || !artistMatches) continue;

    const stored = await getAudioFile(local.id, ownerUid);
    if (stored?.blob) {
      const info = await inspectLocalAudioBlob(stored.blob, local.title, local.duration || target.duration);
      return {
        track: {
          ...local,
          artwork: local.artwork || target.artwork,
          audioInfo: info,
          sourceId: 'local',
          sourceName: 'Local Device Library',
        },
        blob: stored.blob,
        audioInfo: info,
      };
    }
  }

  return null;
}

export function formatAudioInfoSummary(info?: AudioStreamInfo | null): string {
  if (!info) return '';
  const parts: string[] = [];
  if (info.isLossless) {
    parts.push(`Lossless ${info.codec}`);
  } else if (info.codec !== 'UNKNOWN') {
    parts.push(info.codec);
  }
  if (info.bitrateKbps) {
    parts.push(`${info.bitrateKbps} kbps`);
  }
  if (info.sampleRateHz) {
    const khz = (info.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '');
    parts.push(info.bitDepth ? `${khz} kHz / ${info.bitDepth}-bit` : `${khz} kHz`);
  }
  if (info.channels) {
    parts.push(info.channels === 1 ? 'Mono' : info.channels === 2 ? 'Stereo' : `${info.channels}ch`);
  }
  return parts.join(' · ');
}
