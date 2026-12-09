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
import { checkInnertubeHealth, resolveInnertubeAudioStream } from './innertube.ts';
import {
  isSpotifyConfigured,
  searchSpotifyTracks,
  type SpotifySessionRecord,
} from './spotify.ts';

export const DEFAULT_BUILTIN_SOURCE_ORDER = ['local', 'spotify', 'audius', 'jamendo', 'saavn', 'youtube_music'];

export interface SourceHealthCheckResult {
  state: SourceHealthState;
  message: string;
  latencyMs?: number;
}

export interface AudioSourceResolveOptions {
  preferredQuality: AudioQualityPreference;
  sourceConfig?: Record<string, string | boolean>;
  spotifySession?: SpotifySessionRecord | null;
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
    supportsDownloads: false,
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
      const cleanTitle = extractCoreTrackTitle(target.title) || target.title;
      const artistParts = target.artist.split(/[,&]/).map((a) => a.trim()).filter(Boolean);
      const primaryArtist = artistParts[0] || target.artist;
      const secondArtist = artistParts[1] || '';
      const fromMatch = target.title.match(/\(from\s+["'“”]?([^"'“”)]+)["'“”]?\)/i);
      const soundtrackHint = fromMatch?.[1]?.trim() || target.album?.trim() || '';

      const queryVariants = Array.from(
        new Set(
          [
            `${cleanTitle} ${primaryArtist}`.trim(),
            secondArtist ? `${cleanTitle} ${secondArtist}`.trim() : '',
            soundtrackHint ? `${cleanTitle} ${soundtrackHint}`.trim() : '',
            cleanTitle.trim(),
          ].filter((q) => q.length >= 2)
        )
      );

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;

      for (const q of queryVariants) {
        const { tracks } = await searchSaavn(q, 10, { languageHint: target.language });
        totalFound += tracks.length;
        for (const cand of tracks) {
          if (cand.capabilities.isPreviewOnly || !cand.playbackRef) continue;
          const evalRes = evaluateTrackMatch(target, {
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
            releaseYear: cand.releaseYear,
            isrc: cand.isrc,
          });
          if (!evalRes.accepted) continue;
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
          message: 'No verified original recording match',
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
      const cleanTitle = extractCoreTrackTitle(target.title) || target.title;
      const artistParts = target.artist.split(/[,&]/).map((a) => a.trim()).filter(Boolean);
      const primaryArtist = artistParts[0] || '';
      const secondArtist = artistParts[1] || '';
      const queryVariants = Array.from(
        new Set(
          [
            `${cleanTitle} ${primaryArtist}`.trim(),
            secondArtist ? `${cleanTitle} ${secondArtist}`.trim() : '',
            cleanTitle.trim(),
          ].filter((q) => q.length >= 2)
        )
      );

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      let totalFound = 0;

      for (const q of queryVariants) {
        const tracks = await searchAudius(q, 8);
        totalFound += tracks.length;
        for (const cand of tracks) {
          if (!cand.playbackRef) continue;
          const evalRes = evaluateTrackMatch(target, {
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
            releaseYear: cand.releaseYear,
            isrc: cand.isrc,
          });
          if (!evalRes.accepted) continue;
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
          message: 'No matching recording on Audius',
          latencyMs,
        };
      }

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
      const cleanTitle = extractCoreTrackTitle(target.title) || target.title;
      const primaryArtist = target.artist.split(/[,&]/)[0]?.trim() || '';
      const query = `${cleanTitle} ${primaryArtist}`.trim();
      const tracks = await searchJamendo(query, 8);
      const latencyMs = Date.now() - start;

      if (!tracks.length) {
        return { status: 'no_matching_track', message: 'No matching track found', latencyMs };
      }

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      for (const cand of tracks) {
        const evalRes = evaluateTrackMatch(target, {
          title: cand.title,
          artist: cand.artist,
          album: cand.album,
          duration: cand.duration,
          releaseYear: cand.releaseYear,
        });
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { track: cand, evalRes };
        }
      }

      if (!best) {
        return { status: 'no_matching_track', message: 'No matching Creative Commons track', latencyMs };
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
      const cleanTitle = extractCoreTrackTitle(target.title) || target.title;
      const primaryArtist = target.artist.split(/[,&]/)[0]?.trim() || target.artist;
      const query = `${cleanTitle} ${primaryArtist}`.trim();

      // Search YouTube Music for verified song recordings
      const songMatches = await searchYouTubeMusic(query, 6, { mode: 'songs' });
      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;

      for (const cand of songMatches) {
        const evalRes = evaluateTrackMatch(target, {
          title: cand.title,
          artist: cand.artist,
          album: cand.album,
          duration: cand.duration,
          releaseYear: cand.releaseYear,
        });
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { track: cand, evalRes };
        }
      }

      // If no song match was accepted, check video recordings
      if (!best) {
        const videoMatches = await searchYouTubeMusic(query, 5, { mode: 'videos' });
        for (const cand of videoMatches) {
          const evalRes = evaluateTrackMatch(target, {
            title: cand.title,
            artist: cand.artist,
            album: cand.album,
            duration: cand.duration,
            releaseYear: cand.releaseYear,
          });
          if (!evalRes.accepted) continue;
          if (!best || evalRes.score > best.evalRes.score) {
            best = { track: cand, evalRes };
          }
        }
      }

      const latencyMs = Date.now() - start;
      if (!best) {
        return {
          status: 'no_matching_track',
          message: 'No verified official recording found on YouTube Music',
          latencyMs,
        };
      }

      const videoId = best.track.videoId || best.track.playbackRef;

      // Attempt authenticated Innertube adaptive audio stream extraction when signed in to YouTube Music
      const directStream = await resolveInnertubeAudioStream(videoId);
      if (directStream) {
        const directAudioInfo: AudioStreamInfo = {
          codec: directStream.codec,
          container: directStream.container,
          bitrateKbps: directStream.bitrateKbps,
          sampleRateHz: directStream.sampleRateHz,
          channels: directStream.channels,
          isLossless: false,
          sourceId: this.id,
          sourceName: this.name,
          matchConfidence: best.evalRes.confidence,
          matchReason: best.evalRes.matchedBy.join(', '),
        };

        const ticket = registerStreamTicket({
          targetUrl: directStream.url,
          allowDownload: false,
          sourceId: this.id,
        });
        const proxiedStreamUrl = `/api/sources/stream-proxy?ticket=${encodeURIComponent(ticket)}`;

        const directTrack: Track = {
          ...best.track,
          videoId,
          playbackRef: proxiedStreamUrl,
          sourceId: this.id,
          sourceName: this.name,
          audioInfo: directAudioInfo,
          playbackStatus: 'full-audio',
          capabilities: {
            ...best.track.capabilities,
            audioOnly: true,
            requiresVisibleVideo: false,
            supportsEqualizer: true,
            supportsVisualizer: true,
            supportsCrossfade: true,
            supportsPlaybackSpeed: true,
            isPreviewOnly: false,
            qualityLabel: `${directStream.bitrateKbps} kbps · ${directStream.codec}`,
          },
        };

        return {
          status: 'connected',
          message: `Matched direct stream (${directStream.bitrateKbps} kbps ${directStream.codec})`,
          latencyMs: Date.now() - start,
          candidate: {
            sourceId: this.id,
            sourceName: this.name,
            provider: 'youtube',
            track: directTrack,
            audioInfo: directAudioInfo,
            confidence: best.evalRes.confidence,
            qualityScore: computeQualityScore(directAudioInfo, options.preferredQuality),
          },
        };
      }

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

class SpotifyAudioSource implements AudioSource {
  readonly id = 'spotify';
  readonly name = 'Spotify';
  readonly type: AudioSourceType = 'builtin';
  readonly description = 'Optional official Spotify OAuth catalog, playlists, and Premium Web Playback SDK.';
  readonly iconKey = 'spotify';
  readonly configurable = false;
  readonly capabilities: AudioSourceCapabilities = {
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsLossless: false,
    supportsDownloads: false,
    supportsRangeRequests: false,
    supportedFormats: ['AAC', 'OGG'],
    maxQualityLabel: 'Spotify Connect SDK (Premium)',
    requiresAuth: true,
  };

  async checkHealth(): Promise<SourceHealthCheckResult> {
    if (!isSpotifyConfigured()) {
      return {
        state: 'auth_required',
        message: 'Optional · Requires Spotify developer credentials (SPOTIFY_CLIENT_ID)',
      };
    }
    return {
      state: 'auth_required',
      message: 'Connect your Spotify account in Audio Sources',
    };
  }

  async resolveTrack(
    target: MatchTarget,
    options: AudioSourceResolveOptions
  ): Promise<AudioSourceResolveResult> {
    const start = Date.now();
    const session = options.spotifySession;
    if (!isSpotifyConfigured()) {
      return {
        status: 'auth_required',
        message: 'Spotify developer credentials not configured (optional)',
        latencyMs: Date.now() - start,
      };
    }
    if (!session) {
      return {
        status: 'auth_required',
        message: 'Spotify account not connected',
        latencyMs: Date.now() - start,
      };
    }
    if (!session.profile.isPremium) {
      return {
        status: 'auth_required',
        message: 'Spotify Premium required for official Spotify playback; using audio fallback',
        latencyMs: Date.now() - start,
      };
    }

    try {
      const cleanTitle = extractCoreTrackTitle(target.title) || target.title;
      const primaryArtist = target.artist.split(/[,&]/)[0]?.trim() || target.artist;
      const query = `${cleanTitle} ${primaryArtist}`.trim();
      const tracks = await searchSpotifyTracks(query, session.accessToken, true, 8);
      const latencyMs = Date.now() - start;

      if (!tracks.length) {
        return { status: 'no_matching_track', message: 'No matching track on Spotify', latencyMs };
      }

      let best: { track: Track; evalRes: ReturnType<typeof evaluateTrackMatch> } | null = null;
      for (const cand of tracks) {
        const evalRes = evaluateTrackMatch(target, {
          title: cand.title,
          artist: cand.artist,
          album: cand.album,
          duration: cand.duration,
          releaseYear: cand.releaseYear,
          isrc: cand.isrc,
        });
        if (!evalRes.accepted) continue;
        if (!best || evalRes.score > best.evalRes.score) {
          best = { track: cand, evalRes };
        }
      }

      if (!best) {
        return { status: 'no_matching_track', message: 'No matching original recording on Spotify', latencyMs };
      }

      const audioInfo: AudioStreamInfo = {
        codec: 'AAC',
        container: 'Spotify Web Playback SDK',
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
        sourceId: this.id,
        sourceName: this.name,
        audioInfo,
      };

      return {
        status: 'connected',
        message: `Matched on Spotify (${Math.round(best.evalRes.confidence * 100)}% confidence)`,
        latencyMs,
        candidate: {
          sourceId: this.id,
          sourceName: this.name,
          provider: 'spotify',
          track: resolvedTrack,
          audioInfo,
          confidence: best.evalRes.confidence,
          qualityScore: computeQualityScore(audioInfo, options.preferredQuality),
        },
      };
    } catch {
      return {
        status: 'unavailable',
        message: 'Spotify API temporarily unreachable',
        latencyMs: Date.now() - start,
      };
    }
  }
}

// ============================================================================
// Custom BitChord-Compatible Audio Addon Validation & Adapter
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
        message: 'Addon requires authentication. Provide a valid token or header.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        health: 'unavailable',
        message: `Addon manifest endpoint returned HTTP ${res.status}.`,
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
      config.description || `Custom BitChord-compatible audio addon (${new URL(config.baseUrl).hostname})`;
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

      const query = `${target.title} ${target.artist.split(/[,&]/)[0] || ''}`.trim();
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

        const evalRes = evaluateTrackMatch(target, {
          title,
          artist,
          album: typeof item.album === 'string' ? item.album : item.album?.name,
          duration: durationSec,
          releaseYear: item.releaseYear ? String(item.releaseYear).slice(0, 4) : undefined,
          isrc: typeof item.isrc === 'string' ? item.isrc : undefined,
        });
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
    } catch {
      return {
        status: 'unavailable',
        message: 'Addon server unreachable',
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
        const evalRes = evaluateTrackMatch(target, {
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
        });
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
// SourceRegistry & SourceResolver
// ============================================================================

const BUILTIN_BACKEND_SOURCES: AudioSource[] = [
  new SpotifyAudioSource(),
  new SaavnAudioSource(),
  new AudiusAudioSource(),
  new JamendoAudioSource(),
  new YouTubeMusicAudioSource(),
];

export interface RegistryRequestOptions {
  sourceOrder?: string[];
  disabledSources?: string[];
  customAddons?: CustomAddonConfig[];
  webdavSources?: WebDavSourceConfig[];
  refresh?: boolean;
  localTrackCount?: number;
  spotifySession?: SpotifySessionRecord | null;
}

function buildOrderedSourceIds(
  allIds: string[],
  customOrder?: string[]
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  if (Array.isArray(customOrder)) {
    for (const id of customOrder) {
      if (allIds.includes(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }
  for (const id of allIds) {
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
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

  const backendMap = new Map<string, AudioSource>();
  for (const s of [...BUILTIN_BACKEND_SOURCES, ...customSources, ...webdavSources]) {
    backendMap.set(s.id, s);
  }

  const allIds = [
    'local',
    ...customSources.map((s) => s.id),
    ...webdavSources.map((s) => s.id),
    'spotify',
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

      if (id === 'spotify') {
        const configured = isSpotifyConfigured();
        const session = options.spotifySession;
        const isConnected = Boolean(session);
        const isPremium = Boolean(session?.profile.isPremium);
        const health: SourceHealthState = isConnected ? 'connected' : 'auth_required';
        const healthMessage = !configured
          ? 'Optional · Developer credentials (SPOTIFY_CLIENT_ID) not set'
          : !session
          ? 'Optional · Click Connect Spotify to link your account'
          : isPremium
          ? `Connected as ${session.profile.displayName} (Premium)`
          : `Connected as ${session.profile.displayName} (Free · Playlists/Metadata; Premium needed for Spotify playback)`;

        return {
          id: 'spotify',
          name: 'Spotify',
          type: 'builtin',
          description:
            'Optional official Spotify OAuth for playlists, track ID, and Premium Web Playback SDK.',
          iconKey: 'spotify',
          enabled: enabled && isConnected,
          priority: index,
          health,
          healthMessage,
          lastCheckedAt: Date.now(),
          capabilities: {
            supportsSearch: true,
            supportsFullPlayback: isPremium,
            supportsLossless: false,
            supportsDownloads: false,
            supportsRangeRequests: false,
            supportedFormats: ['AAC', 'OGG'],
            maxQualityLabel: isPremium
              ? 'Spotify Connect SDK · 256 kbps AAC'
              : 'Catalog & Playlists (Premium for Playback)',
            requiresAuth: true,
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
          healthMessage: 'Lossy · Full catalogue · Radio (YouTube.js Innertube)',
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
      const healthCacheKey = `source_health_v1:${src.id}:${src.baseUrl || 'builtin'}`;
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
  preferredQuality?: AudioQualityPreference;
  sourceOrder?: string[];
  disabledSources?: string[];
  excludeSourceIds?: string[];
  customAddons?: CustomAddonConfig[];
  webdavSources?: WebDavSourceConfig[];
  sourceConfigs?: Record<string, Record<string, string | boolean>>;
  spotifySession?: SpotifySessionRecord | null;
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

        // Avoid picking a slowed or remix version when original was requested
        for (const badTag of ['slowed', 'remix', 'mashup', 'sped_up', 'live', 'acoustic', 'lofi'] as const) {
          if (!targetTags.has(badTag) && rTags.has(badTag)) {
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

export async function resolvePlaybackAcrossSources(
  req: MultiSourceResolveRequest
): Promise<ResolvedPlaybackPayload> {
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

  if (!target.duration || target.duration <= 35) {
    const cat = await enrichTargetWithCatalog(title, artist).catch(() => null);
    if (cat?.duration) {
      target = {
        ...target,
        duration: cat.duration,
        album: target.album || cat.album,
        releaseYear: target.releaseYear || cat.releaseYear,
      };
    } else {
      const mb = await verifyRecordingWithMusicBrainz(title, artist).catch(() => null);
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
  }

  const customSources = (req.customAddons || [])
    .slice(0, 12)
    .map((cfg) => new CustomAddonAudioSource(cfg));
  const webdavSources = (req.webdavSources || [])
    .slice(0, 6)
    .map((cfg) => new WebDavAudioSource(cfg));

  const backendMap = new Map<string, AudioSource>();
  for (const s of [...BUILTIN_BACKEND_SOURCES, ...customSources, ...webdavSources]) {
    backendMap.set(s.id, s);
  }

  const allBackendIds = [
    ...customSources.map((s) => s.id),
    ...webdavSources.map((s) => s.id),
    ...(req.spotifySession ? ['spotify'] : []),
    'saavn',
    'audius',
    'jamendo',
    'youtube_music',
  ];
  const orderedIds = buildOrderedSourceIds(allBackendIds, req.sourceOrder).filter(
    (id) => backendMap.has(id) && !disabledSet.has(id)
  );

  // Resolve in parallel across enabled sources while strictly preserving user priority order
  const results = await Promise.all(
    orderedIds.map(async (id, priorityIndex) => {
      const source = backendMap.get(id)!;
      const res = await source.resolveTrack(target, {
        preferredQuality,
        sourceConfig: req.sourceConfigs?.[id],
        spotifySession: req.spotifySession,
      });
      return { source, priorityIndex, res };
    })
  );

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

  const validCandidates = results
    .filter((r) => Boolean(r.res.candidate))
    .map((r) => ({
      priorityIndex: r.priorityIndex,
      candidate: r.res.candidate!,
    }));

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

  // Determine official video candidate (for unified playback or fallback)
  let officialVideoCandidate: OfficialVideoCandidate | null = null;
  if (req.videoId) {
    officialVideoCandidate = {
      videoId: req.videoId,
      title,
      artist,
      duration: target.duration || 0,
      artwork: '',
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
  } else {
    try {
      const cleanTitle = extractCoreTrackTitle(title) || title;
      const primaryArtist = artist.split(/[,&]/)[0]?.trim() || artist;
      const [songMatches, videoMatches] = await Promise.all([
        searchYouTubeMusic(`${cleanTitle} ${primaryArtist}`, 6, { mode: 'songs', gl: 'US' }).catch(() => []),
        searchYouTubeMusic(`${cleanTitle} ${primaryArtist}`, 6, { mode: 'videos', gl: 'US' }).catch(() => []),
      ]);

      const allMatches = [...songMatches, ...videoMatches];
      const targetTags = extractRecordingVersions(`${target.title} ${target.album || ''}`);
      const targetCoreTitle = extractCoreTrackTitle(target.title);
      const targetArtistNorm = normalizeMatchText(target.artist);

      // Score candidates to reject bad variants (extended, slowed, sped_up, etc.) and match duration
      const scoredCandidates = allMatches
        .map((cand) => {
          if (!cand.playbackRef) return { cand, score: -999 };
          const candTags = extractRecordingVersions(`${cand.title} ${cand.album || ''} ${cand.artist}`);
          const candTitleLower = cand.title.toLowerCase();

          // Reject unrequested variants
          const badVariants = ['slowed', 'sped_up', 'remix', 'mashup', 'lofi', 'karaoke', 'cover', 'instrumental'] as const;
          for (const b of badVariants) {
            if (!targetTags.has(b) && candTags.has(b)) {
              return { cand, score: -500 };
            }
          }
          if (
            !target.title.toLowerCase().includes('extended') &&
            (candTitleLower.includes('extended') ||
              candTitleLower.includes('1 hour') ||
              candTitleLower.includes('1h') ||
              candTitleLower.includes('loop') ||
              candTitleLower.includes('bass boosted'))
          ) {
            return { cand, score: -500 };
          }

          let score = 0;
          const candCoreTitle = extractCoreTrackTitle(cand.title);
          if (candCoreTitle && candCoreTitle === targetCoreTitle) {
            score += 55;
          } else if (targetCoreTitle && (candCoreTitle.includes(targetCoreTitle) || targetCoreTitle.includes(candCoreTitle))) {
            score += 35;
          }

          const candArtistNorm = normalizeMatchText(cand.artist);
          const candTitleNorm = normalizeMatchText(cand.title);
          if (targetArtistNorm && (candArtistNorm.includes(targetArtistNorm) || candTitleNorm.includes(targetArtistNorm))) {
            score += 30;
          }

          if (target.duration && target.duration > 35 && cand.duration && cand.duration > 35) {
            const diff = Math.abs(cand.duration - target.duration);
            if (diff <= 3) score += 40;
            else if (diff <= 8) score += 25;
            else if (diff <= 16) score += 10;
            else if (diff > 45) score -= 60;
          }

          return { cand, score };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score);

      const topMatch = scoredCandidates[0]?.cand || allMatches[0];
      if (topMatch?.playbackRef) {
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
}
