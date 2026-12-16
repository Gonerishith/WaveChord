import type {
  AddonManifest,
  AddonSettingSchema,
  AudioCodec,
  AudioQualityPreference,
  AudioSourceCapabilities,
  AudioSourceDescriptor,
  AudioSourceType,
  AudioStreamInfo,
  CustomAddonConfig,
  OfficialVideoCandidate,
  ResolvedPlaybackPayload,
  ResolvedStreamCandidate,
  SmbSourceConfig,
  SourceHealthState,
  SourceResolutionAttempt,
  Track,
  WebDavSourceConfig,
} from '../src/types/music.ts';
import { apiCache } from './cache.ts';
import {
  readBoundedJson,
  readBoundedText,
  registerStreamTicket,
  safeFetch,
  validateSafeExternalUrl,
} from './netSecurity.ts';
import {
  analyzeTrackRecordingVersion,
  buildVersionAwareSearchQueries,
  evaluateStrictFallbackMatch,
  evaluateTrackMatch,
  extractCoreTrackTitle,
  extractRecordingVersions,
  type MatchTarget,
  normalizeMatchText,
  verifyRecordingWithMusicBrainz,
} from './trackMatcher.ts';
import {
  searchAudius,
  searchJamendo,
  searchSaavn,
  searchYouTubeMusic,
} from './providers.ts';
import { checkInnertubeHealth } from './innertube.ts';
import {
  searchSoundCloudTracks,
  resolveSoundCloudStreamUrl,
  validateAudioStreamUrl,
  recordProviderSuccess,
  recordProviderFailure,
} from './audioResolver.ts';

export const DEFAULT_BUILTIN_SOURCE_ORDER = ['local', 'audius', 'jamendo', 'saavn', 'youtube_music'];

export interface SourceHealthCheckResult {
  state: SourceHealthState;
  message: string;
  latencyMs?: number;
}

export interface AudioSourceResolveOptions {
  preferredQuality: AudioQualityPreference;
  sourceConfig?: Record<string, string | boolean>;
  maxDurationToleranceSec?: number;
  strictFallback?: boolean;
}

export interface AudioSourceResolveResult {
  status: SourceHealthState;
  message: string;
  candidate?: ResolvedStreamCandidate;
  latencyMs: number;
}

export interface AudioSource {
  readonly id: string;
  readonly name: string;
  readonly type: AudioSourceType;
  readonly description: string;
  readonly iconKey: string;
  readonly iconUrl?: string;
  readonly capabilities: AudioSourceCapabilities;
  readonly removable?: boolean;
  readonly configurable?: boolean;
  readonly baseUrl?: string;
  readonly version?: string;
  readonly settingsSchema?: AddonSettingSchema[];
  checkHealth(): Promise<SourceHealthCheckResult>;
  resolveTrack(target: MatchTarget, options: AudioSourceResolveOptions): Promise<AudioSourceResolveResult>;
}

function normalizeCodec(raw?: string, fallbackUrl?: string): AudioCodec {
  const s = `${raw || ''} ${fallbackUrl || ''}`.toLowerCase();
  if (s.includes('flac')) return 'FLAC';
  if (s.includes('alac')) return 'ALAC';
  if (s.includes('wav') || s.includes('pcm')) return 'WAV';
  if (s.includes('opus')) return 'OPUS';
  if (s.includes('ogg') || s.includes('vorbis')) return 'OGG';
  if (s.includes('aac') || s.includes('m4a') || s.includes('mp4')) return 'AAC';
  if (s.includes('mp3') || s.includes('mpeg')) return 'MP3';
  return 'UNKNOWN';
}

function isLosslessCodec(codec: AudioCodec): boolean {
  return codec === 'FLAC' || codec === 'ALAC' || codec === 'WAV';
}

function computeQualityScore(info: AudioStreamInfo, preferredQuality: AudioQualityPreference): number {
  let score = 0;
  if (info.isLossless) {
    score += preferredQuality === 'lossless' ? 120 : 85;
    if (info.bitDepth && info.bitDepth >= 24) score += 12;
    if (info.sampleRateHz && info.sampleRateHz >= 96000) score += 10;
  } else {
    const kbps = info.bitrateKbps || 160;
    if (preferredQuality === 'standard') {
      score += kbps <= 192 ? 60 : 55;
    } else {
      score += Math.min(80, Math.round(kbps / 4));
    }
    if (info.codec === 'AAC' || info.codec === 'OPUS') score += 6;
  }
  return score;
}

/**
 * Unambiguous audio quality rank for selecting the best passing fallback candidate.
 * Higher is strictly better (lossless > higher bitrate lossy > lower bitrate lossy).
 */
export function computeAudioQualityRank(info: AudioStreamInfo): number {
  if (info.isLossless || isLosslessCodec(info.codec)) {
    const bitDepthBonus = (info.bitDepth || 16) * 10;
    const sampleRateBonus = Math.round((info.sampleRateHz || 44100) / 1000);
    return 1000 + bitDepthBonus + sampleRateBonus;
  }
  const kbps = info.bitrateKbps || 128;
  const codecTie =
    info.codec === 'OPUS'
      ? 8
      : info.codec === 'AAC'
        ? 6
        : info.codec === 'OGG'
          ? 4
          : info.codec === 'MP3'
            ? 2
            : 0;
  return kbps * 2 + codecTie;
}

function formatQualityBadge(info: AudioStreamInfo): string {
  const parts: string[] = [];
  if (info.isLossless) {
    parts.push(`Lossless ${info.codec}`);
    if (info.bitDepth && info.sampleRateHz) {
      parts.push(`${info.bitDepth}-bit/${(info.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')}kHz`);
    } else if (info.bitrateKbps) {
      parts.push(`${info.bitrateKbps} kbps`);
    }
  } else {
    if (info.bitrateKbps) parts.push(`${info.bitrateKbps} kbps`);
    parts.push(info.codec !== 'UNKNOWN' ? info.codec : 'Audio');
  }
  return parts.join(' · ');
}

function parseBitrateFromSaavnUrl(url: string): number {
  if (/_320\./i.test(url)) return 320;
  if (/_160\./i.test(url)) return 160;
  if (/_96\./i.test(url)) return 96;
  return 320;
}

// ============================================================================
// Built-in Authorized Audio Sources
// ============================================================================

class SaavnAudioSource implements AudioSource {
  readonly id = 'saavn';
  readonly name = 'JioSaavn';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'May match the wrong version of a song. Enable at your own risk.';
  readonly iconKey = 'waveform';
  readonly configurable = true;
  readonly settingsSchema: AddonSettingSchema[] = [
    {
      key: 'bitrate',
      label: 'Preferred AAC Bitrate',
      type: 'select',
      defaultValue: '320',
      options: [
        { value: '320', label: '320 kbps AAC (High)' },
        { value: '160', label: '160 kbps AAC (Standard)' },
      ],
    },
  ];
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: true,
    supportsRangeRequests: true,
    supportedFormats: ['AAC'],
    maxQualityLabel: '320 kbps AAC',
    requiresAuth: false,
  };

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    try {
      const res = await safeFetch(
        'https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=1&p=1&q=test',
        { timeoutMs: 4500 }
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return { state: 'connected', message: `Connected (${latencyMs} ms)`, latencyMs };
      }
      return { state: 'unavailable', message: `Service responded with HTTP ${res.status}`, latencyMs };
    } catch {
      return { state: 'unavailable', message: 'Service temporarily unreachable' };
    }
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const queryVariants = buildVersionAwareSearchQueries(target);

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;
      let lastRejectedReason = '';

      for (const q of queryVariants) {
        const { tracks } = await searchSaavn(q, 10, { languageHint: target.language });
        totalFound += tracks.length;
        for (const cand of tracks) {
          if (cand.capabilities.isPreviewOnly || !cand.playbackRef) continue;
          const evalRes = options.strictFallback
            ? evaluateStrictFallbackMatch(target, {
                title: cand.title,
                artist: cand.artist,
                album: cand.album,
                duration: cand.duration,
                releaseYear: cand.releaseYear,
                isrc: cand.isrc,
              })
            : evaluateTrackMatch(
                target,
                {
                  title: cand.title,
                  artist: cand.artist,
                  album: cand.album,
                  duration: cand.duration,
                  releaseYear: cand.releaseYear,
                  isrc: cand.isrc,
                },
                { maxDurationToleranceSec: options.maxDurationToleranceSec }
              );
          if (!evalRes.accepted) {
            if (evalRes.rejectedReason && !lastRejectedReason) {
              lastRejectedReason = evalRes.rejectedReason;
            }
            continue;
          }
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
        if (best && best.evalRes.confidence >= 0.85) break;
      }

      const latencyMs = Date.now() - start;

      if (!totalFound) {
        return { status: 'no_matching_track', message: 'No matching track found', latencyMs };
      }

      if (!best) {
        return {
          status: 'no_matching_track',
          message: lastRejectedReason || 'No verified original recording match',
          latencyMs,
        };
      }

      let playbackRef = best.track.playbackRef;
      const configuredBitrate = String(options.sourceConfig?.bitrate || '');
      if (
        (options.preferredQuality === 'standard' || configuredBitrate === '160') &&
        playbackRef.includes('_320.')
      ) {
        playbackRef = playbackRef.replace('_320.', '_160.');
      }

      const bitrateKbps = parseBitrateFromSaavnUrl(playbackRef);
      const audioInfo: AudioStreamInfo = {
        codec: 'AAC',
        container: 'M4A/MP4',
        bitrateKbps,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const resolvedTrack: Track = {
        ...best.track,
        playbackRef,
        downloadUrl: best.track.downloadUrl ? playbackRef : undefined,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        playbackStatus: 'full-audio',
        capabilities: {
          ...best.track.capabilities,
          isPreviewOnly: false,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'saavn',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'Service temporarily unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

class SoundCloudAudioSource implements AudioSource {
  readonly id = 'soundcloud';
  readonly name = 'SoundCloud';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'Official SoundCloud catalog with full tracks, remixes, and artist uploads.';
  readonly iconKey = 'cloud';
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: true,
    supportsRangeRequests: true,
    supportedFormats: ['MP3', 'AAC'],
    maxQualityLabel: '128 kbps MP3',
    requiresAuth: false,
  };

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    const clientId = process.env.SOUNDCLOUD_CLIENT_ID?.trim();
    const clientSecret = process.env.SOUNDCLOUD_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return {
        state: 'auth_required',
        message: 'Configure SOUNDCLOUD_CLIENT_ID and SOUNDCLOUD_CLIENT_SECRET on server to enable SoundCloud',
      };
    }
    try {
      const tracks = await searchSoundCloudTracks('popular', 1);
      const latencyMs = Date.now() - start;
      if (tracks.length > 0) {
        return { state: 'connected', message: `Connected (${latencyMs} ms)`, latencyMs };
      }
      return { state: 'unavailable', message: 'SoundCloud API returned no tracks', latencyMs };
    } catch {
      return { state: 'unavailable', message: 'SoundCloud service temporarily unreachable' };
    }
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    const clientId = process.env.SOUNDCLOUD_CLIENT_ID?.trim();
    const clientSecret = process.env.SOUNDCLOUD_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      return {
        status: 'auth_required',
        message: 'SoundCloud credentials unconfigured',
        latencyMs: Date.now() - start,
      };
    }

    try {
      const queryVariants = buildVersionAwareSearchQueries(target).slice(0, 3);
      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;
      let lastRejectedReason = '';

      for (const q of queryVariants) {
        const tracks = await searchSoundCloudTracks(q, 8);
        totalFound += tracks.length;
        for (const cand of tracks) {
          if (!cand.playbackRef) continue;
          const evalRes = options.strictFallback
            ? evaluateStrictFallbackMatch(target, {
                title: cand.title,
                artist: cand.artist,
                album: cand.album,
                duration: cand.duration,
                releaseYear: cand.releaseYear,
                isrc: cand.isrc,
                originalTrackId: cand.originalTrackId,
                isPreviewOnly: cand.isPreviewOnly,
              }, { maxDurationToleranceSec: options.maxDurationToleranceSec })
            : evaluateTrackMatch(
                target,
                {
                  title: cand.title,
                  artist: cand.artist,
                  album: cand.album,
                  duration: cand.duration,
                  releaseYear: cand.releaseYear,
                  isrc: cand.isrc,
                },
                { maxDurationToleranceSec: options.maxDurationToleranceSec }
              );
          if (!evalRes.accepted) {
            if (evalRes.rejectedReason && !lastRejectedReason) {
              lastRejectedReason = evalRes.rejectedReason;
            }
            continue;
          }
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
        if (best && best.evalRes.confidence >= 0.85) break;
      }

      const latencyMs = Date.now() - start;

      if (!totalFound) {
        return { status: 'no_matching_track', message: 'No matching track found on SoundCloud', latencyMs };
      }

      if (!best) {
        return {
          status: 'no_matching_track',
          message: lastRejectedReason || 'No matching recording on SoundCloud',
          latencyMs,
        };
      }

      // Resolve progressive stream URL from stream endpoint
      const directStreamUrl = await resolveSoundCloudStreamUrl(best.track.playbackRef);
      if (!directStreamUrl) {
        return { status: 'unavailable', message: 'SoundCloud stream URL extraction failed', latencyMs };
      }

      // Validate stream availability via HEAD/GET probe
      const val = await validateAudioStreamUrl(directStreamUrl);
      if (!val.ok) {
        recordProviderFailure(this.id, val.status, val.error);
        return { status: 'unavailable', message: val.error || 'SoundCloud stream probe failed', latencyMs };
      }

      recordProviderSuccess(this.id, latencyMs);

      const audioInfo: AudioStreamInfo = {
        codec: 'MP3',
        container: 'MPEG',
        bitrateKbps: 128,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const streamTicket = registerStreamTicket({
        targetUrl: directStreamUrl,
        allowDownload: Boolean(best.track.downloadUrl),
        sourceId: this.id,
      });
      const proxiedPlaybackRef = `/api/sources/stream-proxy?ticket=${encodeURIComponent(streamTicket)}`;

      const resolvedTrack: Track = {
        ...best.track,
        playbackRef: proxiedPlaybackRef,
        downloadUrl: best.track.downloadUrl ? proxiedPlaybackRef : undefined,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        playbackStatus: 'full-audio',
        capabilities: {
          ...best.track.capabilities,
          isPreviewOnly: false,
          qualityLabel: 'SoundCloud · Full Audio',
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'soundcloud',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: 65,
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'SoundCloud service temporarily unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

class AudiusAudioSource implements AudioSource {
  readonly id = 'audius';
  readonly name = 'Audius Open Audio';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'Open decentralized full-length streaming catalog for independent artists, remixes, and electronic tracks.';
  readonly iconKey = 'waves';
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: true,
    supportsRangeRequests: true,
    supportedFormats: ['MP3', 'AAC'],
    maxQualityLabel: '320 kbps MP3',
    requiresAuth: false,
  };

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    try {
      const res = await safeFetch('https://api.audius.co/v1/tracks/trending?limit=1&app_name=WaveChord', {
        timeoutMs: 4500,
      });
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return { state: 'connected', message: `Connected (${latencyMs} ms)`, latencyMs };
      }
      return { state: 'unavailable', message: `Service responded with HTTP ${res.status}`, latencyMs };
    } catch {
      return { state: 'unavailable', message: 'Service temporarily unreachable' };
    }
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const queryVariants = buildVersionAwareSearchQueries(target);

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;
      let lastRejectedReason = '';

      for (const q of queryVariants) {
        const tracks = await searchAudius(q, 8);
        totalFound += tracks.length;
        for (const cand of tracks) {
          if (!cand.playbackRef) continue;
          const evalRes = options.strictFallback
            ? evaluateStrictFallbackMatch(target, {
                title: cand.title,
                artist: cand.artist,
                album: cand.album,
                duration: cand.duration,
                releaseYear: cand.releaseYear,
                isrc: cand.isrc,
              })
            : evaluateTrackMatch(
                target,
                {
                  title: cand.title,
                  artist: cand.artist,
                  album: cand.album,
                  duration: cand.duration,
                  releaseYear: cand.releaseYear,
                  isrc: cand.isrc,
                },
                { maxDurationToleranceSec: options.maxDurationToleranceSec }
              );
          if (!evalRes.accepted) {
            if (evalRes.rejectedReason && !lastRejectedReason) {
              lastRejectedReason = evalRes.rejectedReason;
            }
            continue;
          }
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
        if (best && best.evalRes.confidence >= 0.85) break;
      }

      const latencyMs = Date.now() - start;

      if (!totalFound) {
        return { status: 'no_matching_track', message: 'No matching track found', latencyMs };
      }

      if (!best) {
        return {
          status: 'no_matching_track',
          message: lastRejectedReason || 'No matching recording on Audius',
          latencyMs,
        };
      }

      const val = await validateAudioStreamUrl(best.track.playbackRef);
      if (!val.ok) {
        recordProviderFailure(this.id, val.status, val.error);
        return { status: 'unavailable', message: val.error || 'Audius stream probe failed', latencyMs };
      }
      recordProviderSuccess(this.id, latencyMs);

      const audioInfo: AudioStreamInfo = {
        codec: 'MP3',
        container: 'MPEG',
        bitrateKbps: 320,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const streamTicket = registerStreamTicket({
        targetUrl: best.track.playbackRef,
        allowDownload: Boolean(best.track.downloadUrl),
        sourceId: this.id,
      });
      const proxiedPlaybackRef = `/api/sources/stream-proxy?ticket=${encodeURIComponent(streamTicket)}`;

      const resolvedTrack: Track = {
        ...best.track,
        playbackRef: proxiedPlaybackRef,
        downloadUrl: best.track.downloadUrl ? proxiedPlaybackRef : undefined,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        playbackStatus: 'full-audio',
        capabilities: {
          ...best.track.capabilities,
          isPreviewOnly: false,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'audius',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'Service temporarily unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

class JamendoAudioSource implements AudioSource {
  readonly id = 'jamendo';
  readonly name = 'Jamendo Creative Commons';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'Licensed Creative Commons full-length catalog with optional FLAC and MP3 downloads.';
  readonly iconKey = 'disc';
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: true,
    supportsRangeRequests: true,
    supportedFormats: ['MP3', 'OGG'],
    maxQualityLabel: '320 kbps MP3',
    requiresAuth: false,
  };

  private get clientId(): string {
    return process.env.JAMENDO_CLIENT_ID?.trim() || '56d30c95';
  }

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    try {
      const res = await safeFetch(
        `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(this.clientId)}&format=json&limit=1`,
        { timeoutMs: 4500 }
      );
      const latencyMs = Date.now() - start;
      if (res.ok) {
        return { state: 'connected', message: `Connected (${latencyMs} ms)`, latencyMs };
      }
      return { state: 'unavailable', message: `Service responded with HTTP ${res.status}`, latencyMs };
    } catch {
      return { state: 'unavailable', message: 'Service temporarily unreachable' };
    }
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const queryVariants = buildVersionAwareSearchQueries(target).slice(0, 3);
      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;
      let lastRejectedReason = '';

      for (const query of queryVariants) {
        const tracks = await searchJamendo(query, 8);
        totalFound += tracks.length;
        for (const cand of tracks) {
          const evalRes = options.strictFallback
            ? evaluateStrictFallbackMatch(target, {
                title: cand.title,
                artist: cand.artist,
                album: cand.album,
                duration: cand.duration,
                releaseYear: cand.releaseYear,
              })
            : evaluateTrackMatch(
                target,
                {
                  title: cand.title,
                  artist: cand.artist,
                  album: cand.album,
                  duration: cand.duration,
                  releaseYear: cand.releaseYear,
                },
                { maxDurationToleranceSec: options.maxDurationToleranceSec }
              );
          if (!evalRes.accepted) {
            if (evalRes.rejectedReason && !lastRejectedReason) {
              lastRejectedReason = evalRes.rejectedReason;
            }
            continue;
          }
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
        if (best && best.evalRes.confidence >= 0.85) break;
      }

      const latencyMs = Date.now() - start;

      if (!totalFound) {
        return { status: 'no_matching_track', message: 'No matching track found', latencyMs };
      }

      if (!best) {
        return {
          status: 'no_matching_track',
          message: lastRejectedReason || 'No matching Creative Commons track',
          latencyMs,
        };
      }

      const audioInfo: AudioStreamInfo = {
        codec: 'MP3',
        container: 'MPEG',
        bitrateKbps: 192,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const resolvedTrack: Track = {
        ...best.track,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        playbackStatus: 'full-audio',
        capabilities: {
          ...best.track.capabilities,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'jamendo',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'Service temporarily unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

class YouTubeMusicAudioSource implements AudioSource {
  readonly id = 'youtube_music';
  readonly name = 'YouTube Music';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'Lossy · Full catalogue · Official music videos & audio';
  readonly iconKey = 'play-circle';
  readonly configurable = false;
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: false,
    supportsRangeRequests: false,
    supportedFormats: ['AAC', 'OPUS'],
    maxQualityLabel: 'Lossy · Full catalogue · Official Video',
    requiresAuth: false,
  };

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const res = await checkInnertubeHealth();
    return {
      state: res.ok ? 'connected' : 'unavailable',
      message: res.message,
      latencyMs: res.latencyMs,
    };
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const query =
        buildVersionAwareSearchQueries(target)[0] ||
        `${target.title} ${target.artist.split(/[,&]/)[0]?.trim() || target.artist}`.trim();

      // Search YouTube Music for verified song recordings
      const songMatches = await searchYouTubeMusic(query, 6, { mode: 'songs' });
      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let lastRejectedReason = '';

      for (const cand of songMatches) {
        const evalRes = evaluateTrackMatch(
          target,
          {
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
            releaseYear: cand.releaseYear,
          },
          { maxDurationToleranceSec: options.maxDurationToleranceSec }
        );
        if (!evalRes.accepted) {
          if (evalRes.rejectedReason && !lastRejectedReason) {
            lastRejectedReason = evalRes.rejectedReason;
          }
          continue;
        }
        if (!best || evalRes.score > best.evalRes.score) {
          best = { track: cand, evalRes };
        }
      }

      // If no song match was accepted, check video recordings
      if (!best) {
        const videoMatches = await searchYouTubeMusic(query, 5, { mode: 'videos' });
        for (const cand of videoMatches) {
          const evalRes = evaluateTrackMatch(
            target,
            {
              title: cand.title,
              artist: cand.artist,
              album: cand.album,
              duration: cand.duration,
              releaseYear: cand.releaseYear,
            },
            { maxDurationToleranceSec: options.maxDurationToleranceSec }
          );
          if (!evalRes.accepted) {
            if (evalRes.rejectedReason && !lastRejectedReason) {
              lastRejectedReason = evalRes.rejectedReason;
            }
            continue;
          }
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
      }

      const latencyMs = Date.now() - start;
      if (!best) {
        return {
          status: 'no_matching_track',
          message: lastRejectedReason || 'No verified official recording found on YouTube Music',
          latencyMs,
        };
      }

      const videoId = best.track.videoId || best.track.playbackRef;

      const audioInfo: AudioStreamInfo = {
        codec: 'AAC',
        container: 'MP4',
        bitrateKbps: 256,
        sampleRateHz: 44100,
        channels: 2,
        isLossless: false,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const resolvedTrack: Track = {
        ...best.track,
        videoId,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        playbackStatus: 'official-video',
        capabilities: {
          ...best.track.capabilities,
          audioOnly: false,
          requiresVisibleVideo: true,
          qualityLabel: 'YouTube Official · High',
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'youtube',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: 70,
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'YouTube Music temporarily unreachable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

// ============================================================================
// Custom Compatible Audio Addon Validation & Adapter
// ============================================================================

export interface AddonValidationResponse {
  ok: boolean;
  health: SourceHealthState;
  message: string;
  addon?: CustomAddonConfig;
  manifest?: AddonManifest;
}

function buildAuthHeaders(token?: string, headerName?: string): Record<string, string> {
  const clean = token?.trim();
  if (!clean) return {};
  const name = headerName?.trim() || 'Authorization';
  if (name.toLowerCase() === 'authorization' && !/^(bearer|basic)\s+/i.test(clean)) {
    return { Authorization: `Bearer ${clean}` };
  }
  return { [name]: clean };
}

function parseFlexibleBool(raw: unknown, defaultValue: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw > 0;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
  }
  return defaultValue;
}

function parseAddonFormats(rawFormats: unknown, settings?: AddonSettingSchema[]): AudioCodec[] {
  if (Array.isArray(rawFormats) && rawFormats.length > 0) {
    const parsed = rawFormats
      .map((f) => normalizeCodec(String(f)))
      .filter((c): c is AudioCodec => c !== 'UNKNOWN');
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  // Infer lossless / standard formats from BitChord manifest quality options when formats array is omitted
  const qualitySetting = settings?.find((s) => s.key.toLowerCase() === 'quality');
  if (qualitySetting?.options && qualitySetting.options.length > 0) {
    const joined = qualitySetting.options.map((o) => `${o.value} ${o.label}`).join(' ').toLowerCase();
    const inferred: AudioCodec[] = [];
    if (joined.includes('lossless') || joined.includes('flac') || joined.includes('hi_res') || joined.includes('hires')) {
      inferred.push('FLAC');
    }
    if (joined.includes('aac') || joined.includes('m4a') || joined.includes('high')) {
      inferred.push('AAC');
    }
    if (joined.includes('mp3')) {
      inferred.push('MP3');
    }
    if (inferred.length > 0) return inferred;
  }
  return ['AAC', 'MP3'];
}

function parseAddonSettingsSchema(raw: unknown): AddonSettingSchema[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const result: AddonSettingSchema[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === 'string' ? obj.key.trim().slice(0, 48) : '';
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : key;
    if (!key) continue;
    const rawType = String(obj.type || 'text').toLowerCase();
    const type: AddonSettingSchema['type'] =
      rawType === 'select' || rawType === 'boolean' ? rawType : 'text';
    const options = Array.isArray(obj.options)
      ? obj.options
          .map((o) => {
            if (typeof o === 'string') return { value: o, label: o };
            if (o && typeof o === 'object') {
              const oo = o as Record<string, unknown>;
              return {
                value: String(oo.value ?? ''),
                label: String(oo.label ?? oo.value ?? ''),
              };
            }
            return null;
          })
          .filter((o): o is { value: string; label: string } => Boolean(o && o.value))
      : undefined;
    // BitChord spec uses "default" (and falls back to first option for select); also honor "defaultValue"
    const rawDefault = obj.defaultValue !== undefined ? obj.defaultValue : obj.default;
    const resolvedDefault =
      typeof rawDefault === 'boolean' || typeof rawDefault === 'string'
        ? rawDefault
        : type === 'select' && options && options.length > 0
        ? options[0].value
        : undefined;
    result.push({
      key,
      label,
      type,
      options,
      defaultValue: resolvedDefault,
      description: typeof obj.description === 'string' ? obj.description.slice(0, 160) : undefined,
    });
  }
  return result.length > 0 ? result : undefined;
}

export async function validateAddonManifest(params: {
  url: string;
  authToken?: string;
  authHeaderName?: string;
}): Promise<AddonValidationResponse> {
  const rawInput = params.url.trim();
  if (!rawInput) {
    return { ok: false, health: 'invalid_manifest', message: 'Enter an addon server or manifest URL.' };
  }

  let normalizedManifestUrl = rawInput;
  let normalizedBaseUrl = rawInput.replace(/\/+$/, '');
  try {
    const u = new URL(rawInput);
    if (!u.pathname.endsWith('.json')) {
      normalizedBaseUrl = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
      normalizedManifestUrl = `${normalizedBaseUrl}/manifest.json`;
    } else {
      normalizedManifestUrl = u.toString();
      normalizedBaseUrl = normalizedManifestUrl.replace(/\/[^/]+\.json$/i, '');
    }
  } catch {
    return { ok: false, health: 'invalid_manifest', message: 'Invalid URL format. Include https://.' };
  }

  const safety = await validateSafeExternalUrl(normalizedManifestUrl);
  if (!safety.ok) {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: safety.reason || 'Blocked unsafe addon URL.',
    };
  }

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...buildAuthHeaders(params.authToken, params.authHeaderName),
    };
    const res = await safeFetch(normalizedManifestUrl, { headers, timeoutMs: 7000 });
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        health: 'auth_required',
        message: 'Auth required · Provide a valid token',
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        health: 'invalid_manifest',
        message: 'No manifest at that URL',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        health: 'unavailable',
        message: `Can't reach it right now · HTTP ${res.status}`,
      };
    }

    let rawJson: unknown;
    try {
      rawJson = await readBoundedJson(res, 131_072);
    } catch {
      return {
        ok: false,
        health: 'invalid_manifest',
        message: 'Manifest response is not valid JSON or exceeds size limit.',
      };
    }

    if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
      return {
        ok: false,
        health: 'invalid_manifest',
        message: 'Manifest must be a JSON object.',
      };
    }

    const obj = rawJson as Record<string, unknown>;
    const manifestId = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
    const hostnameFallback = new URL(normalizedBaseUrl).hostname;
    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim().slice(0, 80)
        : manifestId || hostnameFallback;
    const version = typeof obj.version === 'string' ? obj.version.trim().slice(0, 32) : '1.0.0';
    const resources = Array.isArray(obj.resources)
      ? obj.resources.map((r) => String(r).toLowerCase())
      : [];

    if (!manifestId) {
      return {
        ok: false,
        health: 'invalid_manifest',
        message: 'Manifest is missing the required "id" field.',
      };
    }

    const supportsAudio =
      resources.includes('search') ||
      resources.includes('stream') ||
      resources.includes('audio') ||
      resources.includes('tracks');
    if (resources.length > 0 && !supportsAudio) {
      return {
        ok: false,
        health: 'unsupported_format',
        message: 'Addon manifest does not declare audio search or streaming resources.',
      };
    }

    const bitchordAuth = parseFlexibleBool(obj.bitchordAuth, false);
    const explicitRequiresAuth = parseFlexibleBool(obj.requiresAuth ?? obj.authRequired, false);
    const requiresAuth = bitchordAuth || explicitRequiresAuth;

    const searchPath =
      typeof obj.searchPath === 'string' && obj.searchPath.startsWith('/')
        ? obj.searchPath.slice(0, 120)
        : '/search';

    // Probe search endpoint cleanly (never impersonate BitChord attestation headers) to check live auth/status
    if ((bitchordAuth || explicitRequiresAuth) && !params.authToken?.trim()) {
      try {
        const probeRes = await safeFetch(`${normalizedBaseUrl}${searchPath}?q=test`, {
          headers,
          timeoutMs: 5000,
        });
        if (probeRes.status === 401 || probeRes.status === 403) {
          const wwwAuth = probeRes.headers.get('www-authenticate') || '';
          const msg =
            bitchordAuth || /bitchord/i.test(wwwAuth)
              ? 'This addon requires BitChord app authentication (or an access token) to access /search and /stream.'
              : 'This addon requires an authorization token to connect.';
          return {
            ok: false,
            health: 'auth_required',
            message: msg,
          };
        }
      } catch {
        return {
          ok: false,
          health: 'auth_required',
          message: bitchordAuth
            ? 'This addon enforces BitChord authentication and could not be queried anonymously.'
            : 'This addon requires an authorization token to connect.',
        };
      }
    }

    // BitChord manifest defaults allowDownloads to true unless explicitly false/0
    const allowDownloads = parseFlexibleBool(obj.allowDownloads, true);
    const checkValidLossless = parseFlexibleBool(obj.checkValidLossless, false);
    const settingsSchema = parseAddonSettingsSchema(obj.settings);
    const supportedFormats = parseAddonFormats(obj.formats || obj.codecs, settingsSchema);
    const hasLossless = supportedFormats.some(isLosslessCodec);

    const maxQualityLabel =
      typeof obj.quality === 'string' && obj.quality.trim()
        ? obj.quality.trim().slice(0, 48)
        : hasLossless
        ? `Lossless (${supportedFormats.join(' / ')})`
        : supportedFormats.join(' / ');

    const streamPathTemplate =
      typeof obj.streamPathTemplate === 'string' && obj.streamPathTemplate.startsWith('/')
        ? obj.streamPathTemplate.slice(0, 160)
        : undefined;

    let validatedIcon: string | undefined;
    if (typeof obj.icon === 'string' && obj.icon.trim()) {
      try {
        const absIcon = new URL(obj.icon.trim(), `${normalizedBaseUrl}/`).toString();
        const iconCheck = await validateSafeExternalUrl(absIcon);
        if (iconCheck.ok) validatedIcon = absIcon.slice(0, 400);
      } catch {
        // Ignore invalid icon URL
      }
    }

    const safeId = `addon_${manifestId.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48)}`;

    const manifest: AddonManifest = {
      id: manifestId,
      name,
      version,
      description: typeof obj.description === 'string' ? obj.description.slice(0, 220) : undefined,
      icon: validatedIcon,
      resources: resources.length > 0 ? resources : ['search', 'stream'],
      formats: supportedFormats,
      quality: maxQualityLabel,
      allowDownloads,
      requiresAuth,
      bitchordAuth,
      checkValidLossless,
      authHeaderName: params.authHeaderName?.trim() || undefined,
      searchPath,
      streamPathTemplate,
      settings: settingsSchema,
    };

    const addon: CustomAddonConfig = {
      id: safeId,
      baseUrl: normalizedBaseUrl,
      manifestUrl: normalizedManifestUrl,
      name,
      version,
      description: manifest.description,
      icon: validatedIcon,
      authToken: params.authToken?.trim() || undefined,
      authHeaderName: params.authHeaderName?.trim() || undefined,
      allowDownloads,
      supportedFormats,
      maxQualityLabel,
      requiresAuth,
      bitchordAuth,
      checkValidLossless,
      searchPath,
      streamPathTemplate,
      settingsSchema,
      addedAt: Date.now(),
    };

    return {
      ok: true,
      health: 'connected',
      message: `Manifest verified (${name} v${version})`,
      addon,
      manifest,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach addon server.';
    return {
      ok: false,
      health: 'unavailable',
      message: msg,
    };
  }
}

class CustomAddonAudioSource implements AudioSource {
  readonly id: string;
  readonly name: string;
  readonly type: AudioSourceType = 'addon';
  readonly description: string;
  readonly iconKey = 'puzzle';
  readonly iconUrl?: string;
  readonly removable = true;
  readonly configurable = true;
  readonly baseUrl: string;
  readonly version: string;
  readonly settingsSchema?: AddonSettingSchema[];
  readonly capabilities: AudioSourceCapabilities;
  private readonly config: CustomAddonConfig;

  constructor(config: CustomAddonConfig) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
    this.description =
      config.description || `Custom audio addon (${new URL(config.baseUrl).hostname})`;
    this.iconUrl = config.icon;
    this.baseUrl = config.baseUrl;
    this.version = config.version;
    this.settingsSchema = config.settingsSchema;
    const formats = config.supportedFormats?.length ? config.supportedFormats : (['AAC', 'MP3'] as AudioCodec[]);
    this.capabilities = {
      supportsSearch: true,
      supportsFullPlayback: true,
      supportsLossless: formats.some(isLosslessCodec),
      supportsDownloads: Boolean(config.allowDownloads),
      supportsRangeRequests: true,
      supportedFormats: formats,
      maxQualityLabel: config.maxQualityLabel || formats.join(' / '),
      requiresAuth: Boolean(config.requiresAuth),
    };
  }

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    const result = await validateAddonManifest({
      url: this.config.manifestUrl,
      authToken: this.config.authToken,
      authHeaderName: this.config.authHeaderName,
    });
    return {
      state: result.health,
      message: result.message,
      latencyMs: Date.now() - start,
    };
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...buildAuthHeaders(this.config.authToken, this.config.authHeaderName),
      };

      const query =
        buildVersionAwareSearchQueries(target)[0] ||
        `${target.title} ${target.artist.split(/[,&]/)[0] || ''}`.trim();
      const searchUrl = new URL(`${this.config.baseUrl}${this.config.searchPath || '/search'}`);
      searchUrl.searchParams.set('q', query);
      searchUrl.searchParams.set('limit', '10');
      if (target.isrc) searchUrl.searchParams.set('isrc', target.isrc);

      // Determine BitChord quality query parameter from sourceConfig, manifest select schema, or preferredQuality
      const qualitySetting = this.config.settingsSchema?.find((s) => s.key.toLowerCase() === 'quality');
      let effectiveQuality =
        typeof options.sourceConfig?.quality === 'string' && options.sourceConfig.quality
          ? options.sourceConfig.quality
          : '';
      if (!effectiveQuality && qualitySetting?.options && qualitySetting.options.length > 0) {
        const opts = qualitySetting.options;
        if (options.preferredQuality === 'lossless') {
          effectiveQuality =
            opts.find((o) => /hi_?res|lossless|flac/i.test(`${o.value} ${o.label}`))?.value ||
            String(qualitySetting.defaultValue || opts[0].value);
        } else if (options.preferredQuality === 'standard') {
          effectiveQuality =
            opts.find((o) => /low|standard|160|128|96/i.test(`${o.value} ${o.label}`))?.value ||
            String(qualitySetting.defaultValue || opts[0].value);
        } else {
          effectiveQuality = String(qualitySetting.defaultValue || opts[0].value);
        }
      }
      if (!effectiveQuality && options.preferredQuality) {
        effectiveQuality = options.preferredQuality;
      }
      if (effectiveQuality) {
        searchUrl.searchParams.set('quality', effectiveQuality);
      }

      if (options.sourceConfig) {
        for (const [k, v] of Object.entries(options.sourceConfig)) {
          if (k === 'quality') continue;
          if (typeof v === 'string' || typeof v === 'boolean') {
            searchUrl.searchParams.set(k, String(v));
          }
        }
      }

      const res = await safeFetch(searchUrl.toString(), { headers, timeoutMs: 7500 });
      const latencyMs = Date.now() - start;

      if (res.status === 401 || res.status === 403) {
        return { status: 'auth_required', message: 'Authentication required by addon', latencyMs };
      }
      if (!res.ok) {
        return { status: 'unavailable', message: `Addon returned HTTP ${res.status}`, latencyMs };
      }

      const json = await readBoundedJson<any>(res, 262_144);
      const rawItems: any[] = Array.isArray(json)
        ? json
        : Array.isArray(json?.tracks)
        ? json.tracks
        : Array.isArray(json?.results)
        ? json.results
        : Array.isArray(json?.items)
        ? json.items
        : [];

      if (rawItems.length === 0) {
        return { status: 'no_matching_track', message: 'No matching track returned', latencyMs };
      }

      let best: { item: any; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      for (const item of rawItems) {
        if (!item || typeof item !== 'object') continue;
        if (item.playable === false) continue;
        const title = String(item.title || item.name || '').trim();
        const artist = Array.isArray(item.artistNames)
          ? item.artistNames.join(', ')
          : Array.isArray(item.artists)
          ? item.artists.map((a: any) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join(', ')
          : String(item.artist || item.artistName || '').trim();
        if (!title || !artist) continue;

        const durationSec =
          typeof item.durationMs === 'number'
            ? Math.round(item.durationMs / 1000)
            : typeof item.duration === 'number'
            ? Math.round(item.duration > 3600 ? item.duration / 1000 : item.duration)
            : 0;

        const evalRes = options.strictFallback
          ? evaluateStrictFallbackMatch(target, {
              title,
              artist,
              album: typeof item.album === 'string' ? item.album : item.album?.name,
              duration: durationSec,
              releaseYear: item.releaseYear ? String(item.releaseYear).slice(0, 4) : undefined,
              isrc: typeof item.isrc === 'string' ? item.isrc : undefined,
            })
          : evaluateTrackMatch(
              target,
              {
                title,
                artist,
                album: typeof item.album === 'string' ? item.album : item.album?.name,
                duration: durationSec,
                releaseYear: item.releaseYear ? String(item.releaseYear).slice(0, 4) : undefined,
                isrc: typeof item.isrc === 'string' ? item.isrc : undefined,
              },
              { maxDurationToleranceSec: options.maxDurationToleranceSec }
            );
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { item, evalRes };
        }
      }

      if (!best) {
        return { status: 'no_matching_track', message: 'No matching recording found', latencyMs };
      }

      const item = best.item;
      // Check BitChord search result inline streamURL first; otherwise resolve GET /stream/{id} per BitChord docs
      let rawStreamUrl =
        typeof item.streamURL === 'string' && item.streamURL.trim()
          ? item.streamURL.trim()
          : typeof item.streamUrl === 'string' && item.streamUrl.trim()
          ? item.streamUrl.trim()
          : typeof item.url === 'string' && item.url.trim()
          ? item.url.trim()
          : '';

      let streamMeta: Record<string, any> = {};

      if (!rawStreamUrl && item.id) {
        const template = this.config.streamPathTemplate || '/stream/{id}';
        const resolvedPath = template.replace('{id}', encodeURIComponent(String(item.id)));
        const streamEndpointUrl = new URL(`${this.config.baseUrl}${resolvedPath}`);
        if (effectiveQuality && !streamEndpointUrl.searchParams.has('quality')) {
          streamEndpointUrl.searchParams.set('quality', effectiveQuality);
        }

        const streamRes = await safeFetch(streamEndpointUrl.toString(), { headers, timeoutMs: 8500 });
        if (streamRes.status === 401 || streamRes.status === 403) {
          return { status: 'auth_required', message: 'Addon stream endpoint requires authentication', latencyMs };
        }
        if (streamRes.status === 404) {
          return { status: 'no_matching_track', message: 'Track stream unavailable on addon (404)', latencyMs };
        }
        if (!streamRes.ok) {
          return {
            status: 'unavailable',
            message: `Addon stream endpoint returned HTTP ${streamRes.status}`,
            latencyMs,
          };
        }

        const ct = (streamRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json') || ct.includes('text/json')) {
          streamMeta = await readBoundedJson<Record<string, any>>(streamRes, 131_072);
          if (streamMeta?.error) {
            return {
              status: 'no_matching_track',
              message: String(streamMeta.error).slice(0, 120),
              latencyMs,
            };
          }
          if (streamMeta?.encrypted === true) {
            return {
              status: 'unsupported_format',
              message: 'DRM-encrypted streams from external addons are not supported',
              latencyMs,
            };
          }
          if (String(streamMeta?.manifest || '').toLowerCase() === 'dash') {
            return {
              status: 'unsupported_format',
              message: 'DASH manifests require specialized decryption and are skipped in browser fallback',
              latencyMs,
            };
          }
          rawStreamUrl = String(
            streamMeta?.url || streamMeta?.streamURL || streamMeta?.streamUrl || ''
          ).trim();
        } else if (ct.startsWith('audio/') || ct.includes('application/octet-stream') || ct.includes('video/mp4')) {
          rawStreamUrl = streamEndpointUrl.toString();
        }
      }

      if (!rawStreamUrl) {
        return { status: 'unavailable', message: 'Addon did not provide a playable stream URL', latencyMs };
      }

      // Resolve relative stream paths against addon baseUrl
      const absoluteStreamUrl = new URL(rawStreamUrl, `${this.config.baseUrl}/`).toString();
      const streamSafe = await validateSafeExternalUrl(absoluteStreamUrl);
      if (!streamSafe.ok) {
        return {
          status: 'unavailable',
          message: streamSafe.reason || 'Blocked unsafe stream URL from addon',
          latencyMs,
        };
      }

      const rawManifest = String(streamMeta.manifest || item.manifest || 'none').toLowerCase();
      const manifestType: AudioStreamInfo['manifestType'] =
        rawManifest === 'hls' ? 'hls' : rawManifest === 'dash' ? 'dash' : 'none';
      const rawAudioMode = String(streamMeta.audioMode || item.audioMode || '').toLowerCase();
      const audioMode: AudioStreamInfo['audioMode'] =
        rawAudioMode === 'atmos' || item.atmos === true ? 'atmos' : 'stereo';

      const codec = normalizeCodec(
        String(
          streamMeta.codec ||
            streamMeta.container ||
            item.codec ||
            item.format ||
            item.mimeType ||
            ''
        ),
        absoluteStreamUrl
      );
      const isLossless =
        isLosslessCodec(codec) ||
        String(item.audioQuality || streamMeta.audioQuality || '').toUpperCase().includes('LOSSLESS');
      const rawBitrate = streamMeta.bitrate ?? streamMeta.bitrateKbps ?? item.bitrateKbps ?? item.bitrate;
      const bitrateKbps =
        typeof rawBitrate === 'number' && Number.isFinite(rawBitrate)
          ? Math.round(rawBitrate > 10000 ? rawBitrate / 1000 : rawBitrate)
          : undefined;
      const sampleRateHz =
        typeof (streamMeta.sampleRate ?? item.sampleRateHz ?? item.sampleRate) === 'number'
          ? Number(streamMeta.sampleRate ?? item.sampleRateHz ?? item.sampleRate)
          : undefined;
      const bitDepth =
        typeof (streamMeta.bitDepth ?? item.bitDepth) === 'number'
          ? Number(streamMeta.bitDepth ?? item.bitDepth)
          : undefined;
      const channels = typeof item.channels === 'number' ? item.channels : 2;

      const audioInfo: AudioStreamInfo = {
        codec,
        container:
          typeof (streamMeta.container ?? item.container) === 'string'
            ? String(streamMeta.container ?? item.container)
            : undefined,
        bitrateKbps,
        sampleRateHz,
        bitDepth,
        channels,
        isLossless,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
        manifestType,
        audioMode,
      };

      const ticket = registerStreamTicket({
        targetUrl: absoluteStreamUrl,
        headers: buildAuthHeaders(this.config.authToken, this.config.authHeaderName),
        allowDownload: this.config.allowDownloads,
        sourceId: this.id,
      });
      const proxiedUrl = `/api/sources/stream-proxy?ticket=${encodeURIComponent(ticket)}`;

      const durationSec =
        typeof item.durationMs === 'number'
          ? Math.round(item.durationMs / 1000)
          : typeof item.duration === 'number'
          ? Math.round(item.duration > 3600 ? item.duration / 1000 : item.duration)
          : target.duration || 0;

      const artistStr = Array.isArray(item.artistNames)
        ? item.artistNames.join(', ')
        : String(item.artist || item.artistName || target.artist);

      const resolvedArtwork =
        typeof item.artworkURL === 'string' && item.artworkURL
          ? item.artworkURL
          : typeof item.albumArtworkURL === 'string' && item.albumArtworkURL
          ? item.albumArtworkURL
          : typeof item.artwork === 'string' && item.artwork
          ? item.artwork
          : typeof item.cover === 'string'
          ? item.cover
          : '';

      const resolvedTrack: Track = {
        id: `${this.id}_${String(item.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`,
        provider: 'addon',
        title: String(item.title || item.name || target.title),
        artist: artistStr,
        album: typeof item.album === 'string' ? item.album : item.album?.name || target.album || 'Single',
        artwork: resolvedArtwork,
        duration: durationSec,
        playbackRef: proxiedUrl,
        downloadUrl: this.config.allowDownloads ? proxiedUrl : undefined,
        isrc: typeof item.isrc === 'string' ? item.isrc : target.isrc,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        isDownloadable: this.config.allowDownloads,
        playbackStatus: 'full-audio',
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: this.config.allowDownloads,
          isPreviewOnly: false,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'addon',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'unavailable',
        message: `Addon server unreachable: ${msg.slice(0,120)}`,
        latencyMs: Date.now() - start,
      };
    }
  }
}

// ============================================================================
// Personal WebDAV Music Collection Source
// ============================================================================

const AUDIO_FILE_EXT_RE = /\.(flac|m4a|mp3|wav|ogg|opus|aac)$/i;

interface WebDavFileEntry {
  url: string;
  filename: string;
  folderName: string;
  parentFolderName: string;
  codec: AudioCodec;
}

function buildWebDavAuthHeaders(config: WebDavSourceConfig): Record<string, string> {
  if (config.username || config.password) {
    const raw = `${config.username || ''}:${config.password || ''}`;
    return { Authorization: `Basic ${Buffer.from(raw, 'utf8').toString('base64')}` };
  }
  return {};
}

function parseWebDavPropfindHrefs(xml: string, baseUrl: string): { href: string; isCollection: boolean }[] {
  const entries: { href: string; isCollection: boolean }[] = [];
  const responseBlocks = xml.match(/<(?:[a-zA-Z0-9_-]+:)?response\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?response>/gi) || [];
  for (const block of responseBlocks) {
    const hrefMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?href[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
    if (!hrefMatch?.[1]) continue;
    const rawHref = hrefMatch[1].trim();
    const isCollection = /<(?:[a-zA-Z0-9_-]+:)?collection\b/i.test(block);
    try {
      const resolved = new URL(rawHref, baseUrl).toString();
      entries.push({ href: resolved, isCollection });
    } catch {
      // Skip invalid href
    }
  }
  return entries;
}

function parseMetadataFromWebDavEntry(entry: WebDavFileEntry): { title: string; artist: string; album: string } {
  const stem = decodeURIComponent(entry.filename)
    .replace(AUDIO_FILE_EXT_RE, '')
    .replace(/^\d{1,3}[\s._-]+/, '')
    .trim();

  if (stem.includes(' - ')) {
    const [left, ...rest] = stem.split(' - ');
    return {
      artist: left.trim() || entry.parentFolderName || entry.folderName || 'Personal Library',
      title: rest.join(' - ').trim() || stem,
      album: entry.folderName || 'WebDAV Collection',
    };
  }
  return {
    title: stem,
    artist: entry.parentFolderName || entry.folderName || 'Personal Library',
    album: entry.folderName || 'WebDAV Collection',
  };
}

export async function testWebDavConnection(config: WebDavSourceConfig): Promise<{
  ok: boolean;
  health: SourceHealthState;
  message: string;
  trackCount?: number;
}> {
  const targetUrl = `${config.baseUrl.replace(/\/+$/, '')}/${(config.musicPath || '').replace(/^\/+/, '')}`;
  const safety = await validateSafeExternalUrl(targetUrl);
  if (!safety.ok) {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: safety.reason || 'Blocked unsafe WebDAV URL.',
    };
  }

  try {
    const res = await safeFetch(targetUrl, {
      method: 'PROPFIND',
      headers: {
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
        ...buildWebDavAuthHeaders(config),
      },
      timeoutMs: 7000,
    });
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        health: 'auth_required',
        message: 'WebDAV authentication failed. Check username and password.',
      };
    }
    if (res.status !== 207 && !res.ok) {
      return {
        ok: false,
        health: 'unavailable',
        message: `WebDAV server returned HTTP ${res.status}.`,
      };
    }
    const xml = await readBoundedText(res, 524_288);
    const items = parseWebDavPropfindHrefs(xml, targetUrl);
    const audioFiles = items.filter((i) => !i.isCollection && AUDIO_FILE_EXT_RE.test(i.href));
    return {
      ok: true,
      health: 'connected',
      message: `Connected · ${audioFiles.length} audio file(s) in root folder`,
      trackCount: audioFiles.length,
    };
  } catch (err) {
    return {
      ok: false,
      health: 'unavailable',
      message: err instanceof Error ? err.message : 'Unable to connect to WebDAV server.',
    };
  }
}

class WebDavAudioSource implements AudioSource {
  readonly id: string;
  readonly name: string;
  readonly type: AudioSourceType = 'webdav';
  readonly description: string;
  readonly iconKey = 'server';
  readonly removable = true;
  readonly configurable = true;
  readonly baseUrl: string;
  readonly capabilities: AudioSourceCapabilities;
  private readonly config: WebDavSourceConfig;

  constructor(config: WebDavSourceConfig) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
    this.baseUrl = config.baseUrl;
    this.description = `Personal WebDAV audio collection (${new URL(config.baseUrl).hostname})`;
    this.capabilities = {
      supportsSearch: true,
      supportsFullPlayback: true,
      supportsLossless: true,
      supportsDownloads: Boolean(config.allowDownloads),
      supportsRangeRequests: true,
      supportedFormats: ['FLAC', 'ALAC', 'WAV', 'AAC', 'MP3', 'OPUS', 'OGG'],
      maxQualityLabel: 'Lossless (FLAC / WAV / ALAC)',
      requiresAuth: Boolean(config.username),
    };
  }

  private get rootUrl(): string {
    const base = this.config.baseUrl.replace(/\/+$/, '');
    const sub = (this.config.musicPath || '').replace(/^\/+/, '');
    return sub ? `${base}/${sub}` : `${base}/`;
  }

  private async indexFiles(): Promise<WebDavFileEntry[]> {
    const cacheKey = `webdav_idx_v1:${this.id}:${this.rootUrl}`;
    const cached = apiCache.get<WebDavFileEntry[]>(cacheKey);
    if (cached) return cached;

    const headers = {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
      ...buildWebDavAuthHeaders(this.config),
    };

    const res = await safeFetch(this.rootUrl, { method: 'PROPFIND', headers, timeoutMs: 7000 });
    if (res.status === 401 || res.status === 403) {
      throw new Error('AUTH_REQUIRED');
    }
    if (res.status !== 207 && !res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }

    const xml = await readBoundedText(res, 524_288);
    const rootItems = parseWebDavPropfindHrefs(xml, this.rootUrl);
    const files: WebDavFileEntry[] = [];
    const subDirs: string[] = [];

    const normalizedRoot = this.rootUrl.replace(/\/+$/, '');
    for (const item of rootItems) {
      const cleanHref = item.href.replace(/\/+$/, '');
      if (cleanHref === normalizedRoot) continue;
      if (item.isCollection) {
        if (subDirs.length < 10) subDirs.push(item.href);
      } else if (AUDIO_FILE_EXT_RE.test(item.href)) {
        const u = new URL(item.href);
        const segs = u.pathname.split('/').filter(Boolean);
        const filename = segs[segs.length - 1] || '';
        files.push({
          url: item.href,
          filename,
          folderName: decodeURIComponent(segs[segs.length - 2] || ''),
          parentFolderName: decodeURIComponent(segs[segs.length - 3] || ''),
          codec: normalizeCodec('', filename),
        });
      }
    }

    // Index up to 8 first-level subfolders in parallel
    await Promise.allSettled(
      subDirs.slice(0, 8).map(async (dirUrl) => {
        const subRes = await safeFetch(dirUrl, { method: 'PROPFIND', headers, timeoutMs: 4500 });
        if (subRes.status !== 207 && !subRes.ok) return;
        const subXml = await readBoundedText(subRes, 262_144);
        const subItems = parseWebDavPropfindHrefs(subXml, dirUrl);
        for (const item of subItems) {
          if (item.isCollection || !AUDIO_FILE_EXT_RE.test(item.href)) continue;
          const u = new URL(item.href);
          const segs = u.pathname.split('/').filter(Boolean);
          const filename = segs[segs.length - 1] || '';
          files.push({
            url: item.href,
            filename,
            folderName: decodeURIComponent(segs[segs.length - 2] || ''),
            parentFolderName: decodeURIComponent(segs[segs.length - 3] || ''),
            codec: normalizeCodec('', filename),
          });
        }
      })
    );

    apiCache.set(cacheKey, files, 5 * 60 * 1000);
    return files;
  }

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    const res = await testWebDavConnection(this.config);
    return {
      state: res.health,
      message: res.message,
      latencyMs: Date.now() - start,
    };
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    try {
      const files = await this.indexFiles();
      const latencyMs = Date.now() - start;
      if (files.length === 0) {
        return { status: 'no_matching_track', message: 'No audio files found on WebDAV server', latencyMs };
      }

      let best: {
        entry: WebDavFileEntry;
        meta: ReturnType<typeof parseMetadataFromWebDavEntry>;
        evalRes: ReturnType<typeof evaluateTrackMatch>;
      } | null = null;

      for (const entry of files) {
        const meta = parseMetadataFromWebDavEntry(entry);
        const evalRes = options.strictFallback
          ? evaluateStrictFallbackMatch(target, {
              title: meta.title,
              artist: meta.artist,
              album: meta.album,
            })
          : evaluateTrackMatch(
              target,
              {
                title: meta.title,
                artist: meta.artist,
                album: meta.album,
              },
              { maxDurationToleranceSec: options.maxDurationToleranceSec }
            );
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { entry, meta, evalRes };
        }
      }

      if (!best) {
        return { status: 'no_matching_track', message: 'Track not in WebDAV collection', latencyMs };
      }

      const codec = best.entry.codec;
      const lossless = isLosslessCodec(codec);
      const audioInfo: AudioStreamInfo = {
        codec,
        isLossless: lossless,
        channels: 2,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const ticket = registerStreamTicket({
        targetUrl: best.entry.url,
        headers: buildWebDavAuthHeaders(this.config),
        allowDownload: this.config.allowDownloads,
        sourceId: this.id,
      });
      const proxiedUrl = `/api/sources/stream-proxy?ticket=${encodeURIComponent(ticket)}`;

      const resolvedTrack: Track = {
        id: `${this.id}_${Buffer.from(best.entry.filename).toString('base64url').slice(0, 40)}`,
        provider: 'webdav',
        title: best.meta.title || target.title,
        artist: best.meta.artist || target.artist,
        album: best.meta.album || target.album || 'WebDAV Collection',
        artwork: '',
        duration: target.duration || 0,
        playbackRef: proxiedUrl,
        downloadUrl: this.config.allowDownloads ? proxiedUrl : undefined,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        isDownloadable: this.config.allowDownloads,
        playbackStatus: 'full-audio',
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: this.config.allowDownloads,
          isPreviewOnly: false,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched file (${best.entry.filename})`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'webdav',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'AUTH_REQUIRED') {
        return {
          status: 'auth_required',
          message: 'WebDAV authentication required',
          latencyMs: Date.now() - start,
        };
      }
      return {
        status: 'unavailable',
        message: 'WebDAV server unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

// ============================================================================
// Personal SMB Share Source (via User-Controlled HTTPS Gateway)
// ============================================================================

function resolveSmbGatewayEndpoint(config: SmbSourceConfig): string {
  const custom = (config.gatewayUrl || '').trim().replace(/\/+$/, '');
  if (custom) return custom;
  return (process.env.SMB_GATEWAY_URL || '').trim().replace(/\/+$/, '');
}

function buildSmbGatewayPayload(config: SmbSourceConfig) {
  return {
    host: config.host.trim(),
    port: typeof config.port === 'number' && Number.isFinite(config.port) ? config.port : 445,
    shareName: config.shareName.trim(),
    folderPath: (config.folderPath || '').trim(),
    username: config.username?.trim() || undefined,
    password: config.password || undefined,
  };
}

export const __resolveTestables = {
  hashResolveKey,
  isCacheableResolvePayload,
  _clearResolveCacheForTests() {
    resolveResultCache.clear();
    resolveInflight.clear();
  },
  _resolveCacheSize() {
    return resolveResultCache.size;
  },
  _resolveInflightSize() {
    return resolveInflight.size;
  },
};

export async function testSmbGatewayConnection(config: SmbSourceConfig): Promise<{
  ok: boolean;
  health: SourceHealthState;
  message: string;
  unsupported?: boolean;
  trackCount?: number;
}> {
  if (!config.host?.trim() || !config.shareName?.trim()) {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: 'Hostname and share name are required.',
    };
  }

  const gatewayUrl = resolveSmbGatewayEndpoint(config);
  if (!gatewayUrl) {
    return {
      ok: false,
      health: 'unavailable',
      unsupported: true,
      message: 'Browsers cannot connect directly to SMB. Configure an HTTPS SMB gateway URL.',
    };
  }

  let parsedGateway: URL;
  try {
    parsedGateway = new URL(gatewayUrl);
  } catch {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: 'Invalid HTTPS SMB gateway URL format.',
    };
  }

  if (parsedGateway.protocol !== 'https:') {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: 'SMB gateway URL must use HTTPS.',
    };
  }

  const safety = await validateSafeExternalUrl(`${gatewayUrl}/test`);
  if (!safety.ok) {
    return {
      ok: false,
      health: 'invalid_manifest',
      message: safety.reason || 'Blocked unsafe SMB gateway URL.',
    };
  }

  try {
    const res = await safeFetch(`${gatewayUrl}/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(buildSmbGatewayPayload(config)),
      timeoutMs: 7000,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        health: 'auth_required',
        message: 'SMB authentication failed. Check username and password.',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        health: 'unavailable',
        message: `SMB gateway returned HTTP ${res.status}`,
      };
    }

    const json = await readBoundedJson<Record<string, unknown>>(res, 65_536).catch(
      (): Record<string, unknown> => ({})
    );
    if (json && json.ok === false) {
      return {
        ok: false,
        health: 'unavailable',
        message: typeof json.message === 'string' ? json.message : 'SMB share check failed.',
      };
    }

    const trackCount = typeof json?.trackCount === 'number' ? json.trackCount : undefined;
    return {
      ok: true,
      health: 'connected',
      trackCount,
      message:
        typeof json?.message === 'string' && json.message
          ? json.message
          : typeof trackCount === 'number'
          ? `Connected · ${trackCount} audio file(s)`
          : 'Connected via HTTPS SMB gateway',
    };
  } catch (err) {
    return {
      ok: false,
      health: 'unavailable',
      message: err instanceof Error ? err.message : 'Unable to reach SMB gateway.',
    };
  }
}

class SmbGatewayAudioSource implements AudioSource {
  readonly id: string;
  readonly name: string;
  readonly type: AudioSourceType = 'smb';
  readonly description: string;
  readonly iconKey = 'hard-drive';
  readonly removable = true;
  readonly configurable = true;
  readonly baseUrl: string;
  readonly capabilities: AudioSourceCapabilities;
  private readonly config: SmbSourceConfig;

  constructor(config: SmbSourceConfig) {
    this.config = config;
    this.id = config.id;
    this.name = config.name || `${config.host}/${config.shareName}`;
    this.baseUrl = `${config.host}${config.port && config.port !== 445 ? `:${config.port}` : ''}/${config.shareName}`;
    this.description = `SMB share (${this.baseUrl})`;
    this.capabilities = {
      supportsSearch: true,
      supportsFullPlayback: true,
      supportsLossless: true,
      supportsDownloads: Boolean(config.allowDownloads),
      supportsRangeRequests: true,
      supportedFormats: ['FLAC', 'ALAC', 'WAV', 'AAC', 'MP3', 'OPUS', 'OGG'],
      maxQualityLabel: 'Lossless (FLAC / WAV / ALAC)',
      requiresAuth: Boolean(config.username),
    };
  }

  async checkHealth(): Promise<SourceHealthCheckResult> {
    const start = Date.now();
    const res = await testSmbGatewayConnection(this.config);
    return {
      state: res.health,
      message: res.message,
      latencyMs: Date.now() - start,
    };
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    const gatewayUrl = resolveSmbGatewayEndpoint(this.config);
    if (!gatewayUrl) {
      return {
        status: 'unavailable',
        message: 'Requires HTTPS SMB gateway URL',
        latencyMs: Date.now() - start,
      };
    }

    try {
      const parsed = new URL(gatewayUrl);
      if (parsed.protocol !== 'https:') {
        return {
          status: 'invalid_manifest',
          message: 'SMB gateway URL must use HTTPS',
          latencyMs: Date.now() - start,
        };
      }
      const safety = await validateSafeExternalUrl(`${gatewayUrl}/search`);
      if (!safety.ok) {
        return {
          status: 'unavailable',
          message: safety.reason || 'Blocked unsafe SMB gateway URL',
          latencyMs: Date.now() - start,
        };
      }

      const query = `${target.title} ${target.artist.split(/[,&]/)[0] || ''}`.trim();
      const res = await safeFetch(`${gatewayUrl}/search`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          ...buildSmbGatewayPayload(this.config),
          query,
          title: target.title,
          artist: target.artist,
        }),
        timeoutMs: 7500,
      });
      const latencyMs = Date.now() - start;

      if (res.status === 401 || res.status === 403) {
        return { status: 'auth_required', message: 'SMB authentication required', latencyMs };
      }
      if (!res.ok) {
        return { status: 'unavailable', message: `SMB gateway returned HTTP ${res.status}`, latencyMs };
      }

      const json = await readBoundedJson<any>(res, 262_144);
      const rawItems: any[] = Array.isArray(json)
        ? json
        : Array.isArray(json?.tracks)
        ? json.tracks
        : Array.isArray(json?.results)
        ? json.results
        : Array.isArray(json?.items)
        ? json.items
        : [];

      if (!rawItems.length) {
        return { status: 'no_matching_track', message: 'Track not found in SMB share', latencyMs };
      }

      let best: { item: any; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      for (const item of rawItems) {
        if (!item || typeof item !== 'object') continue;
        const itemTitle = String(item.title || item.name || '').trim();
        const itemArtist = options.strictFallback
          ? String(item.artist || item.artistName || '').trim()
          : String(item.artist || item.artistName || target.artist).trim();
        if (!itemTitle) continue;
        const durationSec = typeof item.duration === 'number' ? Math.round(item.duration) : undefined;
        const evalRes = options.strictFallback
          ? evaluateStrictFallbackMatch(target, {
              title: itemTitle,
              artist: itemArtist,
              album: typeof item.album === 'string' ? item.album : undefined,
              duration: durationSec,
            })
          : evaluateTrackMatch(
              target,
              {
                title: itemTitle,
                artist: itemArtist,
                album: typeof item.album === 'string' ? item.album : undefined,
                duration: durationSec,
              },
              { maxDurationToleranceSec: options.maxDurationToleranceSec }
            );
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { item, evalRes };
        }
      }

      if (!best) {
        return { status: 'no_matching_track', message: 'No matching track in SMB share', latencyMs };
      }

      const rawStreamUrl = String(best.item.streamURL || best.item.streamUrl || best.item.url || '').trim();
      if (!rawStreamUrl) {
        return { status: 'unavailable', message: 'SMB gateway returned no stream URL', latencyMs };
      }
      const absStream = new URL(rawStreamUrl, `${gatewayUrl}/`).toString();
      const streamSafety = await validateSafeExternalUrl(absStream);
      if (!streamSafety.ok) {
        return {
          status: 'unavailable',
          message: streamSafety.reason || 'Blocked unsafe SMB stream URL',
          latencyMs,
        };
      }

      const codec = normalizeCodec(String(best.item.codec || best.item.format || ''), absStream);
      const lossless = isLosslessCodec(codec);
      const audioInfo: AudioStreamInfo = {
        codec,
        isLossless: lossless,
        channels: 2,
        sourceId: this.id,
        sourceName: this.name,
        matchConfidence: best.evalRes.confidence,
        matchReason: best.evalRes.matchedBy.join(', '),
      };

      const ticket = registerStreamTicket({
        targetUrl: absStream,
        allowDownload: this.config.allowDownloads,
        sourceId: this.id,
      });
      const proxiedUrl = `/api/sources/stream-proxy?ticket=${encodeURIComponent(ticket)}`;

      const resolvedTrack: Track = {
        id: `${this.id}_${String(best.item.id || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`,
        provider: 'smb',
        title: String(best.item.title || best.item.name || target.title),
        artist: String(best.item.artist || target.artist),
        album: String(best.item.album || target.album || this.config.shareName),
        artwork: '',
        duration: typeof best.item.duration === 'number' ? Math.round(best.item.duration) : target.duration || 0,
        playbackRef: proxiedUrl,
        downloadUrl: this.config.allowDownloads ? proxiedUrl : undefined,
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
        isDownloadable: this.config.allowDownloads,
        playbackStatus: 'full-audio',
        capabilities: {
          audioOnly: true,
          requiresVisibleVideo: false,
          supportsEqualizer: true,
          supportsVisualizer: true,
          supportsCrossfade: true,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: this.config.allowDownloads,
          isPreviewOnly: false,
          qualityLabel: formatQualityBadge(audioInfo),
        },
      };

      return {
        status: 'connected',
        message: `Matched (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'smb',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'SMB gateway unavailable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

// ============================================================================
// SourceRegistry & SourceResolver
// ============================================================================

const BUILTIN_BACKEND_SOURCES: AudioSource[] = [
  new SaavnAudioSource(),
  new SoundCloudAudioSource(),
  new AudiusAudioSource(),
  new JamendoAudioSource(),
  new YouTubeMusicAudioSource(),
];

export interface RegistryRequestOptions {
  sourceOrder?: string[];
  disabledSources?: string[];
  customAddons?: CustomAddonConfig[];
  webdavSources?: WebDavSourceConfig[];
  smbSources?: SmbSourceConfig[];
  refresh?: boolean;
  localTrackCount?: number;
}

function buildOrderedSourceIds(
  allIds: string[],
  customOrder?: string[]
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  if (Array.isArray(customOrder)) {
    for (const id of customOrder) {
      if (id === 'youtube_music') continue;
      if (allIds.includes(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }
  for (const id of allIds) {
    if (id === 'youtube_music') continue;
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }
  if (allIds.includes('youtube_music')) {
    ordered.push('youtube_music');
  }
  return ordered;
}

export async function getSourceRegistryDescriptors(
  options: RegistryRequestOptions = {}
): Promise<AudioSourceDescriptor[]> {
  const disabledSet = new Set(options.disabledSources || []);
  const customSources = (options.customAddons || [])
    .slice(0, 12)
    .map((cfg) => new CustomAddonAudioSource(cfg));
  const webdavSources = (options.webdavSources || [])
    .slice(0, 6)
    .map((cfg) => new WebDavAudioSource(cfg));
  const smbSources = (options.smbSources || [])
    .slice(0, 6)
    .map((cfg) => new SmbGatewayAudioSource(cfg));

  const backendMap = new Map<string, AudioSource>();
  for (const s of [...BUILTIN_BACKEND_SOURCES, ...customSources, ...webdavSources, ...smbSources]) {
    backendMap.set(s.id, s);
  }

  const allIds = [
    'local',
    ...customSources.map((s) => s.id),
    ...webdavSources.map((s) => s.id),
    ...smbSources.map((s) => s.id),
    'audius',
    'jamendo',
    'saavn',
    'youtube_music',
  ];
  const orderedIds = buildOrderedSourceIds(allIds, options.sourceOrder);

  const descriptors = await Promise.all(
    orderedIds.map(async (id, index): Promise<AudioSourceDescriptor> => {
      const enabled = id === 'youtube_music' ? true : !disabledSet.has(id);

      if (id === 'local') {
        const count = options.localTrackCount ?? 0;
        return {
          id: 'local',
          name: 'Local Device Library',
          type: 'local',
          description: count > 0 ? `Ready · ${count} local file(s) in IndexedDB` : 'Lossless · Local FLAC, ALAC, WAV, AAC & MP3 files',
          iconKey: 'hard-drive',
          enabled,
          priority: index,
          health: 'connected',
          healthMessage: count > 0 ? `Ready · ${count} local file(s)` : 'Ready · Import local files in Library',
          lastCheckedAt: Date.now(),
          capabilities: {
            supportsSearch: true,
            supportsFullPlayback: true,
            supportsLossless: true,
            supportsDownloads: true,
            supportsRangeRequests: true,
            supportedFormats: ['FLAC', 'ALAC', 'WAV', 'AAC', 'MP3', 'OPUS', 'OGG'],
            maxQualityLabel: 'Lossless (FLAC / WAV / ALAC)',
            requiresAuth: false,
          },
          removable: false,
          configurable: false,
        };
      }

      if (id === 'youtube_music') {
        return {
          id: 'youtube_music',
          name: 'YouTube Music',
          type: 'builtin',
          description: 'Lossy · Full catalogue · Radio',
          iconKey: 'play-circle',
          enabled: true,
          priority: index,
          health: 'connected',
          healthMessage: 'Lossy · Full catalogue · Radio',
          lastCheckedAt: Date.now(),
          capabilities: {
            supportsSearch: true,
            supportsFullPlayback: true,
            supportsLossless: false,
            supportsDownloads: false,
            supportsRangeRequests: false,
            supportedFormats: ['AAC', 'OPUS'],
            maxQualityLabel: 'Lossy · Full catalogue · Radio',
            requiresAuth: false,
          },
          removable: false,
          configurable: false,
        };
      }

      const src = backendMap.get(id)!;
      const healthCacheKey = `source_health_v2:${src.id}:${src.baseUrl || 'builtin'}`;
      let healthResult = options.refresh
        ? undefined
        : apiCache.get<SourceHealthCheckResult>(healthCacheKey);

      if (!healthResult) {
        healthResult = await src.checkHealth();
        apiCache.set(healthCacheKey, healthResult, 60 * 1000);
      }

      return {
        id: src.id,
        name: src.name,
        type: src.type,
        description: src.description,
        iconKey: src.iconKey,
        iconUrl: src.iconUrl,
        enabled,
        priority: index,
        health: healthResult.state,
        healthMessage: healthResult.message,
        lastCheckedAt: Date.now(),
        capabilities: src.capabilities,
        removable: src.removable,
        configurable: src.configurable,
        baseUrl: src.baseUrl,
        version: src.version,
        settingsSchema: src.settingsSchema,
      };
    })
  );

  return descriptors;
}

export interface MultiSourceResolveRequest {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  releaseYear?: string;
  isrc?: string;
  language?: string;
  videoId?: string;
  mode?: 'playback' | 'download' | 'youtube-fallback';
  preferredQuality?: AudioQualityPreference;
  trackLengthToleranceSec?: number;
  sourceOrder?: string[];
  disabledSources?: string[];
  excludeSourceIds?: string[];
  customAddons?: CustomAddonConfig[];
  webdavSources?: WebDavSourceConfig[];
  smbSources?: SmbSourceConfig[];
  sourceConfigs?: Record<string, Record<string, string | boolean>>;
}

async function enrichTargetWithCatalog(title: string, artist: string): Promise<{
  duration?: number;
  album?: string;
  releaseYear?: string;
} | null> {
  const cacheKey = `cat_enrich_v3:${title.toLowerCase()}:${artist.toLowerCase()}`;
  const cached = apiCache.get<{ duration?: number; album?: string; releaseYear?: string } | null>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
      `${title} ${artist}`
    )}&entity=song&limit=5`;
    const res = await safeFetch(itunesUrl, { timeoutMs: 3200 });
    if (res.ok) {
      const json = await readBoundedJson<any>(res, 262_144);
      const results = Array.isArray(json?.results) ? json.results : [];
      const cleanTargetTitle = extractCoreTrackTitle(title);
      const targetArtistNorm = normalizeMatchText(artist);
      const targetTags = extractRecordingVersions(title);

      const exact = results.find((r: any) => {
        const rTitle = extractCoreTrackTitle(String(r.trackName || ''));
        const rArtistNorm = normalizeMatchText(String(r.artistName || ''));
        const rTags = extractRecordingVersions(String(r.trackName || ''));

        // Require exact version tag parity so a studio recording's duration never overwrites a slowed/remix/live version
        for (const vTag of ['slowed', 'reverb', 'remix', 'mashup', 'sped_up', 'live', 'acoustic', 'lofi', 'instrumental'] as const) {
          if (targetTags.has(vTag) !== rTags.has(vTag)) {
            return false;
          }
        }

        const titleMatches =
          rTitle === cleanTargetTitle ||
          (cleanTargetTitle.length >= 4 && rTitle.includes(cleanTargetTitle));
        const artistMatches =
          !targetArtistNorm ||
          rArtistNorm.includes(targetArtistNorm) ||
          targetArtistNorm.includes(rArtistNorm);
        return titleMatches && artistMatches;
      });

      if (exact && exact.trackTimeMillis) {
        const enriched = {
          duration: Math.round(exact.trackTimeMillis / 1000),
          album: exact.collectionName ? String(exact.collectionName) : undefined,
          releaseYear: exact.releaseDate ? String(exact.releaseDate).slice(0, 4) : undefined,
        };
        apiCache.set(cacheKey, enriched, 60 * 60 * 1000);
        return enriched;
      }
    }
  } catch {
    // Continue without catalog enrichment
  }

  apiCache.set(cacheKey, null, 10 * 60 * 1000);
  return null;
}

const RESOLVE_CACHE_TTL_MS = 90_000;
const RESOLVE_CACHE_MAX = 300;
const RESOLVE_NEGATIVE_TTL_MS = 20_000;
const SOURCE_TIMEOUT_MS_DEFAULT = 7000;
const SOURCE_TIMEOUT_MS_YT = 6500;
const resolveResultCache = new Map<string, { at: number; payload: ResolvedPlaybackPayload; negative: boolean }>();
const resolveInflight = new Map<string, Promise<ResolvedPlaybackPayload>>();

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(obj[k])).join(',') + '}';
}

function hasPrivateSourceConfig(req: MultiSourceResolveRequest): boolean {
  if ((req.customAddons || []).length > 0) return true;
  if ((req.webdavSources || []).length > 0) return true;
  if ((req.smbSources || []).length > 0) return true;
  const cfgs = req.sourceConfigs || {};
  for (const v of Object.values(cfgs)) {
    if (v && typeof v === 'object' && Object.keys(v as any).length > 0) return true;
  }
  return false;
}

function hashResolveKey(req: MultiSourceResolveRequest): string {
  // Only used for public/builtin-only requests. Never includes secrets.
  const keyObj = {
    v: 2,
    title: req.title?.trim().toLowerCase(),
    artist: req.artist?.trim().toLowerCase(),
    album: req.album?.trim().toLowerCase() || '',
    duration: req.duration || 0,
    releaseYear: req.releaseYear || '',
    isrc: req.isrc || '',
    language: req.language || '',
    videoId: req.videoId || '',
    mode: req.mode || 'playback',
    preferredQuality: req.preferredQuality || 'high',
    trackLengthToleranceSec: req.trackLengthToleranceSec ?? 5,
    sourceOrder: (req.sourceOrder || []).filter((id) => ['saavn','audius','jamendo','youtube_music'].includes(String(id))),
    disabledSources: (req.disabledSources || []).filter((id) => ['saavn','audius','jamendo','youtube_music'].includes(String(id))),
    excludeSourceIds: (req.excludeSourceIds || []).filter((id) => ['saavn','audius','jamendo','youtube_music'].includes(String(id))),
  };
  return stableJson(keyObj);
}

function pruneResolveCache(now: number) {
  if (resolveResultCache.size <= RESOLVE_CACHE_MAX) return;
  for (const [k, v] of resolveResultCache) {
    if (now - v.at > (v.negative ? RESOLVE_NEGATIVE_TTL_MS : RESOLVE_CACHE_TTL_MS)) resolveResultCache.delete(k);
  }
  while (resolveResultCache.size > RESOLVE_CACHE_MAX) {
    const first = resolveResultCache.keys().next().value;
    if (!first) break;
    resolveResultCache.delete(first);
  }
}

function isCacheableResolvePayload(payload: ResolvedPlaybackPayload, _req?: MultiSourceResolveRequest): boolean {
  if (!payload.resolved) {
    const reason = String(payload.reason || '').toLowerCase();
    if (reason.includes('temporarily unavailable') || reason.includes('timeout') || reason.includes('network') || reason.includes('auth') || reason.includes('credential')) return false;
    // definitive no-match/unavailable only
    return true;
  }
  // Never cache direct/expiring stream URLs from full-audio providers.
  // Allow only YouTube official-video metadata results (videoId-based, no signed stream URL in payload).
  if (payload.sourceType === 'official-video' && payload.sourceId === 'youtube_music') return true;
  return false;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => T): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(onTimeout()), ms); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolvePlaybackAcrossSources(
  req: MultiSourceResolveRequest
): Promise<ResolvedPlaybackPayload> {
  const totalStart = Date.now();
  const privateRequest = hasPrivateSourceConfig(req);
  const cacheKey = privateRequest ? '' : hashResolveKey(req);
  const now0 = Date.now();
  if (!privateRequest) {
    pruneResolveCache(now0);
    const cached = resolveResultCache.get(cacheKey);
    if (cached && (now0 - cached.at) <= (cached.negative ? RESOLVE_NEGATIVE_TTL_MS : RESOLVE_CACHE_TTL_MS)) {
      console.log('[PlaybackTiming] resolve cache hit', { ageMs: now0 - cached.at, negative: cached.negative, totalMs: Date.now() - totalStart });
      return cached.payload;
    }
    const inflight = resolveInflight.get(cacheKey);
    if (inflight) {
      console.log('[PlaybackTiming] resolve dedupe hit', { totalMs: Date.now() - totalStart });
      return inflight;
    }
  } else {
    console.log('[PlaybackTiming] resolve cache bypass', { reason: 'private-or-account-scoped-request' });
  }

  const run = async (): Promise<ResolvedPlaybackPayload> => {
  const title = req.title.trim();
  const artist = req.artist.trim();
  if (!title || !artist) {
    return {
      resolved: false,
      sourceType: 'unavailable',
      track: null,
      attempts: [],
      reason: 'Track title and artist are required.',
    };
  }

  const preferredQuality: AudioQualityPreference = req.preferredQuality || 'high';
  const disabledSet = new Set([...(req.disabledSources || []), ...(req.excludeSourceIds || [])]);

  // Canonical catalog verification when duration or album is missing
  let target: MatchTarget = {
    title,
    artist,
    album: req.album,
    duration: req.duration,
    releaseYear: req.releaseYear,
    isrc: req.isrc,
    language: req.language,
  };

  const isYoutubeFallback = req.mode === 'youtube-fallback';
  const targetVersionInfo = analyzeTrackRecordingVersion(title, artist, req.album);
  const hasTrustedDuration = !!(target.duration && target.duration > 35);
  const hasTrustedIdentity = !!(target.isrc || (target.album && hasTrustedDuration));
  if (!isYoutubeFallback && !hasTrustedDuration && !hasTrustedIdentity) {
    const enrichStart = Date.now();
    const cat = await withTimeout(enrichTargetWithCatalog(title, artist).catch(() => null), 1800, () => null);
    console.log('[PlaybackTiming] catalog enrichment', { ms: Date.now() - enrichStart, hit: !!cat?.duration });
    if (cat?.duration) {
      target = {
        ...target,
        duration: cat.duration,
        album: target.album || cat.album,
        releaseYear: target.releaseYear || cat.releaseYear,
      };
    } else if (targetVersionInfo.isOriginalStudio) {
      const mbStart = Date.now();
      const mb = await withTimeout(verifyRecordingWithMusicBrainz(title, artist).catch(() => null), 1800, () => null);
      console.log('[PlaybackTiming] musicbrainz enrichment', { ms: Date.now() - mbStart, hit: !!mb?.duration });
      if (mb?.duration) {
        target = {
          ...target,
          isrc: target.isrc || mb.isrc,
          duration: mb.duration,
          releaseYear: target.releaseYear || mb.releaseYear,
          album: target.album || mb.album,
        };
      }
    }
  } else {
    console.log('[PlaybackTiming] catalog enrichment skipped', { hasTrustedDuration, hasTrustedIdentity, isYoutubeFallback });
  }

  const customSources = (req.customAddons || [])
    .slice(0, 12)
    .map((cfg) => new CustomAddonAudioSource(cfg));
  const webdavSources = (req.webdavSources || [])
    .slice(0, 6)
    .map((cfg) => new WebDavAudioSource(cfg));
  const smbSources = (req.smbSources || [])
    .slice(0, 6)
    .map((cfg) => new SmbGatewayAudioSource(cfg));

  const backendMap = new Map<string, AudioSource>();
  for (const s of [...BUILTIN_BACKEND_SOURCES, ...customSources, ...webdavSources, ...smbSources]) {
    backendMap.set(s.id, s);
  }

  const allBackendIds = [
    ...customSources.map((s) => s.id),
    ...webdavSources.map((s) => s.id),
    ...smbSources.map((s) => s.id),
    'saavn',
    'audius',
    'jamendo',
    ...(isYoutubeFallback ? [] : ['youtube_music']),
  ];
  const orderedIds = buildOrderedSourceIds(allBackendIds, req.sourceOrder).filter(
    (id) =>
      backendMap.has(id) &&
      !disabledSet.has(id) &&
      (!isYoutubeFallback || id !== 'youtube_music')
  );

  const rawTol = Number(req.trackLengthToleranceSec);
  const maxDurationToleranceSec = isYoutubeFallback
    ? 3
    : Number.isFinite(rawTol) && rawTol >= 1 && rawTol <= 15
      ? Math.round(rawTol)
      : 5;

  // Resolve with bounded per-source timeouts. Do not let a slow low-priority source block an eligible result.
  const perSource = orderedIds.map((id, priorityIndex) => {
    const source = backendMap.get(id)!;
    const timeoutMs = id === 'youtube_music' ? SOURCE_TIMEOUT_MS_YT : SOURCE_TIMEOUT_MS_DEFAULT;
    const started = Date.now();
    const p = withTimeout(
      source.resolveTrack(target, {
        preferredQuality,
        sourceConfig: req.sourceConfigs?.[id],
        maxDurationToleranceSec,
        strictFallback: isYoutubeFallback,
      }).catch((err) => ({
        status: 'unavailable' as const,
        message: err instanceof Error ? err.message.slice(0, 160) : 'Source failed',
        latencyMs: Date.now() - started,
      })),
      timeoutMs,
      () => ({ status: 'timeout' as const, message: `Timed out after ${timeoutMs}ms`, latencyMs: Date.now() - started } as AudioSourceResolveResult)
    ).then((res) => ({ source, priorityIndex, res }));
    return { source, priorityIndex, p, timeoutMs };
  });

  // Stage: wait for non-youtube sources first (bounded by their own timeouts), then youtube if needed.
  const ytEntries = perSource.filter((x) => x.source.id === 'youtube_music');
  const otherEntries = perSource.filter((x) => x.source.id !== 'youtube_music');
  const results: Array<{ source: AudioSource; priorityIndex: number; res: AudioSourceResolveResult }> = [];

  // Collect others in priority order but allow early exit when top-priority acceptable full-audio found.
  // We still launch all requests (above) so we don't lose in-flight work; we just don't wait unnecessarily.
  const otherPromises = otherEntries.map((e) => e.p.then((r) => ({ kind: 'other' as const, r })));
  // Simple bounded gather: await all others (they already have timeouts). This avoids wrong-priority picks.
  const otherResults = await Promise.all(otherPromises.map((p) => p.then((x) => x.r)));
  results.push(...otherResults);

  const hasAcceptedNonYt = results.some((r) => r.res.candidate && r.source.type !== 'official-video' && r.res.candidate.provider !== 'youtube');
  if (!(hasAcceptedNonYt && !isYoutubeFallback && req.mode !== 'youtube-fallback')) {
    // Need YT (either no acceptable audio candidate, or explicit/strict youtube fallback context)
    const ytResults = await Promise.all(ytEntries.map((e) => e.p));
    results.push(...ytResults);
  } else if (ytEntries.length > 0) {
    // Don't block response on YT; attach it only if it already settled quickly.
    const ytRace = await Promise.race([
      Promise.all(ytEntries.map((e) => e.p)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 250)),
    ]);
    if (ytRace) results.push(...ytRace);
    else console.log('[PlaybackTiming] skipping slow youtube_music after eligible audio candidate', { waitedMs: Date.now() - totalStart });
  }

  const attempts: SourceResolutionAttempt[] = results.map(({ source, res }) => ({
    sourceId: source.id,
    sourceName: source.name,
    status: res.status,
    message: res.message,
    confidence: res.candidate?.confidence,
    latencyMs: res.latencyMs,
    codec: res.candidate?.audioInfo.codec,
    bitrateKbps: res.candidate?.audioInfo.bitrateKbps,
    isLossless: res.candidate?.audioInfo.isLossless,
  }));
  console.log('[PlaybackTiming] resolve sources', { totalMs: Date.now() - totalStart, attempts: attempts.map(a=>({id:a.sourceId,status:a.status,latencyMs:a.latencyMs})) });

  const validCandidates = results
    .filter((r) => Boolean(r.res.candidate))
    .map((r) => ({
      priorityIndex: r.priorityIndex,
      latencyMs: r.res.latencyMs,
      candidate: {
        ...r.res.candidate!,
        latencyMs: r.res.latencyMs,
      },
    }));

  // Strict YouTube fallback mode:
  // Double-check every candidate against all 4 strict criteria, discard all failures,
  // then rank passing candidates by best audio quality with fastest response as tie-breaker.
  if (isYoutubeFallback) {
    const strictPassing = validCandidates
      .filter((item) => {
        const cand = item.candidate;
        if (cand.provider === 'youtube' || cand.track.capabilities?.audioOnly === false) {
          return false;
        }
        const check = evaluateStrictFallbackMatch(target, {
          title: cand.track.title,
          artist: cand.track.artist,
          album: cand.track.album,
          duration: cand.track.duration,
          releaseYear: cand.track.releaseYear,
          isrc: cand.track.isrc,
        });
        return check.accepted;
      })
      .sort((a, b) => {
        const qualityDiff =
          computeAudioQualityRank(b.candidate.audioInfo) -
          computeAudioQualityRank(a.candidate.audioInfo);
        if (qualityDiff !== 0) return qualityDiff;
        const aLatency = typeof a.latencyMs === 'number' ? a.latencyMs : Number.POSITIVE_INFINITY;
        const bLatency = typeof b.latencyMs === 'number' ? b.latencyMs : Number.POSITIVE_INFINITY;
        return aLatency - bLatency;
      })
      .map((item) => item.candidate);

    if (strictPassing.length > 0) {
      const winner = strictPassing[0];
      return {
        resolved: true,
        sourceType: 'full-audio',
        track: winner.track,
        audioInfo: winner.audioInfo,
        sourceId: winner.sourceId,
        sourceName: winner.sourceName,
        candidates: strictPassing,
        attempts,
        officialVideoCandidate: null,
        qualityUpgradeAvailable: false,
      };
    }

    return {
      resolved: false,
      sourceType: 'unavailable',
      track: null,
      audioInfo: null,
      candidates: [],
      attempts,
      officialVideoCandidate: null,
      reason: 'No fallback candidate passed strict matching.',
    };
  }

  // Separate direct full-audio sources from official video sources
  const audioCandidates = validCandidates
    .filter((item) => item.candidate.provider !== 'youtube' && item.candidate.track.capabilities?.audioOnly !== false)
    .sort((a, b) => a.priorityIndex - b.priorityIndex)
    .map((item) => item.candidate);

  const videoCandidates = validCandidates
    .filter((item) => item.candidate.provider === 'youtube' || item.candidate.track.capabilities?.requiresVisibleVideo === true)
    .sort((a, b) => a.priorityIndex - b.priorityIndex)
    .map((item) => item.candidate);

  if (preferredQuality === 'lossless') {
    const losslessIdx = audioCandidates.findIndex((c) => c.audioInfo.isLossless);
    if (losslessIdx > 0) {
      const [losslessCand] = audioCandidates.splice(losslessIdx, 1);
      audioCandidates.unshift(losslessCand);
    }
  }

  const cleanReqVideoId = (req.videoId || '').replace(/^ytm_/, '').trim();
  const hasValidReqVideoId = /^[a-zA-Z0-9_-]{11}$/.test(cleanReqVideoId);
  const isDownloadMode = req.mode === 'download';

  // Determine official video candidate (for unified playback or fallback)
  let officialVideoCandidate: OfficialVideoCandidate | null = null;
  if (hasValidReqVideoId) {
    const matchedVid = videoCandidates.find(
      (v) => (v.track.videoId || v.track.playbackRef || '').replace(/^ytm_/, '') === cleanReqVideoId
    );
    officialVideoCandidate = {
      videoId: cleanReqVideoId,
      title: matchedVid?.track.title || title,
      artist: matchedVid?.track.artist || artist,
      duration: matchedVid?.track.duration || target.duration || 0,
      artwork: matchedVid?.track.artwork || '',
    };
  } else if (videoCandidates.length > 0) {
    const topVid = videoCandidates[0];
    officialVideoCandidate = {
      videoId: topVid.track.videoId || topVid.track.playbackRef,
      title: topVid.track.title,
      artist: topVid.track.artist,
      duration: topVid.track.duration,
      artwork: topVid.track.artwork,
    };
  } else if (!disabledSet.has('youtube_music')) {
    try {
      const fallbackQuery =
        buildVersionAwareSearchQueries(target)[0] ||
        `${extractCoreTrackTitle(title) || title} ${artist.split(/[,&]/)[0]?.trim() || artist}`.trim();
      const [songMatches, videoMatches] = await Promise.all([
        searchYouTubeMusic(fallbackQuery, 6, { mode: 'songs', gl: 'US' }).catch(() => []),
        searchYouTubeMusic(fallbackQuery, 6, { mode: 'videos', gl: 'US' }).catch(() => []),
      ]);

      const allMatches = [...songMatches, ...videoMatches];
      let bestVerifiedVideo: { cand: Track; score: number } | null = null;
      for (const cand of allMatches) {
        if (!cand.playbackRef) continue;
        const evalRes = evaluateTrackMatch(
          target,
          {
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
            releaseYear: cand.releaseYear,
          },
          { maxDurationToleranceSec }
        );
        if (!evalRes.accepted) continue;
        if (!bestVerifiedVideo || evalRes.score > bestVerifiedVideo.score) {
          bestVerifiedVideo = { cand, score: evalRes.score };
        }
      }

      if (bestVerifiedVideo?.cand.playbackRef) {
        const topMatch = bestVerifiedVideo.cand;
        officialVideoCandidate = {
          videoId: topMatch.playbackRef,
          title: topMatch.title,
          artist: topMatch.artist,
          duration: topMatch.duration,
          artwork: topMatch.artwork,
        };
      }
    } catch {
      // Ignore
    }
  }

  // 0. When resolving for normal playback (not download) and the selected track has a valid YouTube Music videoId,
  // prioritize that exact YouTube Music recording so third-party search results never replace the selected song.
  if (!isDownloadMode && hasValidReqVideoId && !disabledSet.has('youtube_music')) {
    const exactVideoCand = videoCandidates.find(
      (v) => (v.track.videoId || v.track.playbackRef || '').replace(/^ytm_/, '') === cleanReqVideoId
    );
    const exactYtAudioInfo: AudioStreamInfo = exactVideoCand?.audioInfo || {
      codec: 'AAC',
      container: 'MP4',
      bitrateKbps: 256,
      sampleRateHz: 44100,
      channels: 2,
      isLossless: false,
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      matchConfidence: 1,
      matchReason: 'exact_video_id',
    };
    const exactYtTrack: Track = exactVideoCand?.track
      ? {
          ...exactVideoCand.track,
          videoId: cleanReqVideoId,
          playbackRef: cleanReqVideoId,
        }
      : {
          id: `ytm_${cleanReqVideoId}`,
          title,
          artist,
          album: target.album || '',
          artwork: officialVideoCandidate?.artwork || '',
          duration: target.duration || officialVideoCandidate?.duration || 0,
          provider: 'youtube',
          playbackRef: cleanReqVideoId,
          videoId: cleanReqVideoId,
          sourceId: 'youtube_music',
          sourceName: 'YouTube Music',
          audioInfo: exactYtAudioInfo,
          playbackStatus: 'official-video',
          capabilities: {
            audioOnly: false,
            requiresVisibleVideo: true,
            supportsEqualizer: false,
            supportsVisualizer: false,
            supportsCrossfade: false,
            supportsPlaybackSpeed: true,
            supportsOfflineDownload: false,
            isPreviewOnly: false,
            qualityLabel: 'YouTube Official · High',
          },
        };

    return {
      resolved: true,
      sourceType: 'official-video',
      track: exactYtTrack,
      audioInfo: exactYtAudioInfo,
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      candidates: [...audioCandidates, ...videoCandidates],
      attempts,
      officialVideoCandidate,
      qualityUpgradeAvailable: audioCandidates.length > 0,
    };
  }

  // 1. Direct audio stream is available on enabled providers (Saavn, Audius, Jamendo, Addons, WebDAV)
  if (audioCandidates.length > 0) {
    const primary = audioCandidates[0];
    const hasHigherQualityAlt = audioCandidates.some(
      (c, idx) => idx > 0 && c.qualityScore > primary.qualityScore + 15
    );
    return {
      resolved: true,
      sourceType: 'full-audio',
      track: {
        ...primary.track,
        videoId: req.videoId || officialVideoCandidate?.videoId || primary.track.videoId,
        language: req.language || primary.track.language,
      },
      audioInfo: primary.audioInfo,
      sourceId: primary.sourceId,
      sourceName: primary.sourceName,
      candidates: [...audioCandidates, ...videoCandidates],
      attempts,
      officialVideoCandidate,
      qualityUpgradeAvailable: hasHigherQualityAlt,
    };
  }

  // 2. No direct audio-only stream, but verified official recording is available on YouTube Music
  if (videoCandidates.length > 0) {
    const primaryVideo = videoCandidates[0];
    return {
      resolved: true,
      sourceType: 'official-video',
      track: {
        ...primaryVideo.track,
        videoId: officialVideoCandidate?.videoId || primaryVideo.track.videoId,
      },
      audioInfo: primaryVideo.audioInfo,
      sourceId: primaryVideo.sourceId,
      sourceName: primaryVideo.sourceName,
      candidates: videoCandidates,
      attempts,
      officialVideoCandidate,
      qualityUpgradeAvailable: false,
    };
  }

  // 3. Official YouTube recording found via fallback matching
  if (officialVideoCandidate) {
    const fallbackTrack: Track = {
      id: `yt-${officialVideoCandidate.videoId}`,
      title: officialVideoCandidate.title || title,
      artist: officialVideoCandidate.artist || artist,
      album: target.album || '',
      artwork: officialVideoCandidate.artwork || '',
      duration: officialVideoCandidate.duration || target.duration || 0,
      provider: 'youtube',
      playbackRef: officialVideoCandidate.videoId,
      videoId: officialVideoCandidate.videoId,
      playbackStatus: 'official-video',
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: true,
        supportsEqualizer: false,
        supportsVisualizer: false,
        supportsCrossfade: false,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Official · High',
      },
    };

    const fallbackAudioInfo: AudioStreamInfo = {
      codec: 'AAC',
      container: 'YouTube IFrame',
      bitrateKbps: 256,
      sampleRateHz: 48000,
      channels: 2,
      isLossless: false,
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
    };

    return {
      resolved: true,
      sourceType: 'official-video',
      track: fallbackTrack,
      audioInfo: fallbackAudioInfo,
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      candidates: [],
      attempts,
      officialVideoCandidate,
      qualityUpgradeAvailable: false,
    };
  }

  return {
    resolved: false,
    sourceType: 'unavailable',
    track: null,
    audioInfo: null,
    candidates: [],
    attempts,
    officialVideoCandidate: null,
    reason: 'No enabled audio source has a verified recording for this track.',
  };
  }; // end run

  if (privateRequest) {
    const payload = await run();
    const totalMs = Date.now() - totalStart;
    console.log('[PlaybackTiming] resolve total', {
      totalMs,
      resolved: payload.resolved,
      sourceId: payload.sourceId || null,
      sourceType: payload.sourceType,
      cached: false,
      cacheStored: false,
      cacheBypassed: 'private-or-account-scoped-request',
      attempts: (payload.attempts || []).map((a) => ({ id: a.sourceId, status: a.status, ms: a.latencyMs })),
    });
    return payload;
  }

  resolveInflight.set(cacheKey, run());
  try {
    const payload = await resolveInflight.get(cacheKey)!;
    const totalMs = Date.now() - totalStart;
    const cacheable = isCacheableResolvePayload(payload, req);
    if (cacheable) {
      pruneResolveCache(Date.now());
      resolveResultCache.set(cacheKey, { at: Date.now(), payload, negative: !payload.resolved });
    }
    console.log('[PlaybackTiming] resolve total', {
      totalMs,
      resolved: payload.resolved,
      sourceId: payload.sourceId || null,
      sourceType: payload.sourceType,
      cached: false,
      cacheStored: cacheable,
      attempts: (payload.attempts || []).map((a) => ({ id: a.sourceId, status: a.status, ms: a.latencyMs })),
    });
    return payload;
  } finally {
    resolveInflight.delete(cacheKey);
  }
}
