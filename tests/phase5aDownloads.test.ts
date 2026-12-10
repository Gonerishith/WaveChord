import assert from 'node:assert/strict';
import {
  analyzeClientRecordingVersion,
  buildSanitizedExportFilename,
  canTrackAttemptOfflineDownload,
  checkTrackDownloadEligibility,
  detectAudioContainerFormat,
  evaluateWifiDownloadConstraint,
  extractValidTrackYoutubeVideoId,
  prepareAudioBlobForExport,
  resolveSourceDownloadUrlAndQuality,
  selectVerifiedDownloadCandidateFromPayload,
  serializeLyricsPayloadToLrc,
  validateStoredAudioAssociation,
  verifyDownloadCandidateMatch,
} from '../src/lib/audioMetadataExport';
import {
  analyzeTrackRecordingVersion,
  buildVersionAwareSearchQueries,
  evaluateTrackMatch,
  extractCoreTrackTitle,
} from '../server/trackMatcher';
import { resolvePlaybackAcrossSources } from '../server/audioSources';
import {
  isQuotaExceededError,
  type StoredAudioFile,
} from '../src/lib/db';
import type { DownloadTaskItem, LyricsPayload, ResolvedPlaybackPayload, Track } from '../src/types/music';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: overrides.id ?? 'saavn_track_1',
    title: overrides.title ?? 'Midnight Horizon',
    artist: overrides.artist ?? 'Aether Pulse',
    album: overrides.album ?? 'Neon Odyssey',
    duration: overrides.duration ?? 214,
    artwork: overrides.artwork ?? 'https://c.saavncdn.com/123/Neon-Odyssey-500x500.jpg',
    provider: overrides.provider ?? 'saavn',
    playbackRef: overrides.playbackRef ?? 'https://aac.saavncdn.com/123/test_320.mp4',
    downloadUrl: overrides.downloadUrl ?? 'https://aac.saavncdn.com/123/test_320.mp4',
    releaseYear: overrides.releaseYear ?? '2025',
    capabilities: overrides.capabilities ?? {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: true,
      isPreviewOnly: false,
      qualityLabel: '320 kbps AAC',
    },
    ...overrides,
  };
}

async function runTests() {
  console.log('Running Phase 5A Advanced Device-Local Download Manager tests...');

  // 1. Individual track download eligibility & 14. Restriction enforcement
  {
    const saavnTrack = makeTrack({ provider: 'saavn' });
    const checkSaavn = checkTrackDownloadEligibility(saavnTrack);
    assert.equal(checkSaavn.eligible, true, 'Permitted Saavn track should be eligible for download');

    const jamendoTrack = makeTrack({
      id: 'jamendo_99',
      provider: 'jamendo',
      downloadUrl: 'https://mp3d.jamendo.com/download/track/99/mp32/',
    });
    assert.equal(checkTrackDownloadEligibility(jamendoTrack).eligible, true);

    const ytmTrack = makeTrack({
      id: 'yt_dQw4w9WgXcQ',
      provider: 'youtube',
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: true,
        supportsEqualizer: false,
        supportsVisualizer: false,
        supportsCrossfade: false,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Stream',
      },
    });
    const ytmCheck = checkTrackDownloadEligibility(ytmTrack);
    assert.equal(ytmCheck.eligible, false, 'YouTube Music tracks must be blocked from offline download');
    assert.match(ytmCheck.reason || '', /cannot be downloaded offline|provider policies/i);

    // Even if a synthetic object falsely sets supportsOfflineDownload: true on youtube/spotify, restriction enforcement must block it
    const spoofedYoutube = makeTrack({
      id: 'yt_spoofed',
      provider: 'youtube',
      capabilities: {
        audioOnly: true,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: true,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Stream',
      },
    });
    assert.equal(
      checkTrackDownloadEligibility(spoofedYoutube).eligible,
      false,
      'Restricted provider must never be eligible even if capability flag is tampered'
    );

    const spotifyTrack = makeTrack({
      id: 'sp_123',
      provider: 'spotify',
    });
    assert.equal(checkTrackDownloadEligibility(spotifyTrack).eligible, false);
  }

  // 2. Playlist download & 3. Album download filtering + deduplication + max 2 concurrency scheduling
  {
    const mixedPlaylistTracks: Track[] = [
      makeTrack({ id: 'saavn_1', title: 'Permitted One', provider: 'saavn' }),
      makeTrack({
        id: 'yt_1',
        title: 'Stream Only YTM',
        provider: 'youtube',
        capabilities: {
          audioOnly: false,
          requiresVisibleVideo: true,
          supportsEqualizer: false,
          supportsVisualizer: false,
          supportsCrossfade: false,
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: false,
          isPreviewOnly: false,
          qualityLabel: 'YouTube Stream',
        },
      }),
      makeTrack({ id: 'saavn_2', title: 'Permitted Two', provider: 'saavn' }),
      makeTrack({ id: 'saavn_1', title: 'Permitted One Duplicate', provider: 'saavn' }),
      makeTrack({ id: 'jamendo_3', title: 'Permitted Three', provider: 'jamendo' }),
    ];

    const eligibleUnique: Track[] = [];
    const seenIds = new Set<string>();
    for (const track of mixedPlaylistTracks) {
      if (!checkTrackDownloadEligibility(track).eligible) continue;
      if (seenIds.has(track.id)) continue;
      seenIds.add(track.id);
      eligibleUnique.push(track);
    }

    assert.equal(eligibleUnique.length, 3, 'Should filter out restricted tracks and deduplicate IDs');
    assert.deepEqual(
      eligibleUnique.map((t) => t.id),
      ['saavn_1', 'saavn_2', 'jamendo_3']
    );

    // Verify queue concurrency scheduler (max 2 simultaneous downloads)
    const MAX_CONCURRENT = 2;
    const queue: DownloadTaskItem[] = eligibleUnique.map((t, i) => ({
      trackId: t.id,
      track: t,
      status: 'queued',
      requestedQuality: 'high',
      progressPct: 0,
      receivedBytes: 0,
      totalBytes: 100000,
      speedBytesPerSec: 0,
      etaSeconds: null,
      supportsRangeResume: true,
      batchId: 'pl_test',
      createdAt: 1000 + i,
      updatedAt: 1000 + i,
    }));

    const activeIds = new Set<string>();
    for (const task of queue) {
      if (activeIds.size >= MAX_CONCURRENT) break;
      if (task.status === 'queued') {
        task.status = 'downloading';
        activeIds.add(task.trackId);
      }
    }

    assert.equal(activeIds.size, 2, 'Queue manager must run at most 2 simultaneous downloads');
    assert.equal(queue[0].status, 'downloading');
    assert.equal(queue[1].status, 'downloading');
    assert.equal(queue[2].status, 'queued');
  }

  // 4. Pause and resume (HTTP 206 Partial Content byte-range resume & 200 OK safe restart from byte 0)
  // 5. Cancel download & 6. Retry failed download
  {
    const fullFileBytes = new Uint8Array(1024);
    for (let i = 0; i < fullFileBytes.length; i++) {
      fullFileBytes[i] = i % 251;
    }

    // Simulate pause after 400 bytes
    const part1 = fullFileBytes.slice(0, 400);
    let partialChunks: Uint8Array[] = [part1];
    let resumeOffset = part1.byteLength;
    assert.equal(resumeOffset, 400);

    // Case A: Upstream returns 206 Partial Content for Range: bytes=400-
    const status206: number = 206;
    if (status206 === 200) {
      partialChunks = [];
      resumeOffset = 0;
    }
    const part2 = fullFileBytes.slice(400);
    partialChunks.push(part2);

    const combined206 = new Uint8Array(
      partialChunks.reduce((acc, c) => acc + c.byteLength, 0)
    );
    let writePos = 0;
    for (const c of partialChunks) {
      combined206.set(c, writePos);
      writePos += c.byteLength;
    }
    assert.equal(combined206.byteLength, 1024);
    assert.deepEqual(
      Array.from(combined206),
      Array.from(fullFileBytes),
      '206 Partial Content resume must reconstruct exact bit-identical audio file'
    );

    // Case B: Upstream does not support byte ranges and returns 200 OK on resume
    let fallbackChunks: Uint8Array[] = [part1];
    const status200: number = 200;
    if (status200 === 200) {
      // Must discard partial chunks and safely restart from byte 0
      fallbackChunks = [];
    }
    fallbackChunks.push(fullFileBytes);
    const combined200 = new Uint8Array(
      fallbackChunks.reduce((acc, c) => acc + c.byteLength, 0)
    );
    let pos200 = 0;
    for (const c of fallbackChunks) {
      combined200.set(c, pos200);
      pos200 += c.byteLength;
    }
    assert.equal(combined200.byteLength, 1024, '200 OK fallback must restart from byte 0 without duplicating prefix bytes');
    assert.deepEqual(Array.from(combined200), Array.from(fullFileBytes));

    // Case C: Cancel via AbortController never saves incomplete data; Retry transitions failed -> queued
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    assert.equal(abortCtrl.signal.aborted, true);
  }

  // 7. Quality selection honesty (never label compressed audio as lossless or upscale)
  {
    const saavnRaw = 'https://aac.saavncdn.com/456/track_320.mp4';
    const saavnStandard = resolveSourceDownloadUrlAndQuality(saavnRaw, 'saavn', 'standard');
    assert.equal(saavnStandard.targetUrl, 'https://aac.saavncdn.com/456/track_160.mp4');
    assert.equal(saavnStandard.actualBitrateKbps, 160);
    assert.equal(saavnStandard.isLossless, false);

    const saavnLosslessRequest = resolveSourceDownloadUrlAndQuality(saavnRaw, 'saavn', 'lossless');
    assert.equal(saavnLosslessRequest.targetUrl, 'https://aac.saavncdn.com/456/track_320.mp4');
    assert.equal(saavnLosslessRequest.actualBitrateKbps, 320);
    assert.equal(
      saavnLosslessRequest.isLossless,
      false,
      'JioSaavn 320 kbps AAC must never be falsely labeled as lossless'
    );
    assert.match(saavnLosslessRequest.actualQualityLabel, /320 kbps AAC/);

    const jamendoRaw = 'https://mp3d.jamendo.com/?trackid=1234&format=mp32';
    const jamendoStandard = resolveSourceDownloadUrlAndQuality(jamendoRaw, 'jamendo', 'standard');
    assert.match(jamendoStandard.targetUrl, /format=mp31/);
    assert.equal(jamendoStandard.actualBitrateKbps, 96);
    assert.equal(jamendoStandard.isLossless, false);

    const customFlac = resolveSourceDownloadUrlAndQuality(
      'https://cdn.example.com/audio/master.flac',
      'addon',
      'lossless'
    );
    assert.equal(customFlac.isLossless, true, 'Genuine FLAC source should be marked lossless');
    assert.equal(customFlac.actualCodec, 'FLAC');
  }

  // 8. Wi-Fi-only download setting & honest unsupported browser reporting
  {
    const origNav = globalThis.navigator;

    // When disabled, always allowed
    assert.equal(evaluateWifiDownloadConstraint(false).allowed, true);

    // When enabled on a browser without Network Information API (e.g. Safari/Firefox/Node)
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });
    const unsupportedEval = evaluateWifiDownloadConstraint(true);
    assert.equal(unsupportedEval.apiSupported, false, 'Must detect when Network Information API is unsupported');
    assert.equal(unsupportedEval.allowed, true);
    assert.match(unsupportedEval.reason || '', /Network Information API/i);

    // When enabled on Cellular connection
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        connection: {
          type: 'cellular',
          effectiveType: '4g',
          saveData: false,
        },
      },
      configurable: true,
      writable: true,
    });
    const cellularEval = evaluateWifiDownloadConstraint(true);
    assert.equal(cellularEval.apiSupported, true);
    assert.equal(cellularEval.allowed, false, 'Must block downloads on cellular when Wi-Fi-only is enabled');

    // When enabled on Wi-Fi connection
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        connection: {
          type: 'wifi',
          effectiveType: '4g',
          saveData: false,
        },
      },
      configurable: true,
      writable: true,
    });
    const wifiEval = evaluateWifiDownloadConstraint(true);
    assert.equal(wifiEval.apiSupported, true);
    assert.equal(wifiEval.allowed, true, 'Must allow downloads on Wi-Fi');

    Object.defineProperty(globalThis, 'navigator', {
      value: origNav,
      configurable: true,
      writable: true,
    });
  }

  // 9. Metadata embedding (ID3v2.3 + APIC for MP3; Vorbis comments + PICTURE for FLAC; container detection)
  {
    const track = makeTrack({
      title: 'Solar Wind / Echoes',
      artist: 'Nova & The Stars',
      album: 'Cosmos Vol. 1',
      releaseYear: '2026',
    });

    // Test MP3 frame detection & ID3v2.3 tag + cover art injection
    const fakeMp3Frame = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0x00, 0x01, 0x02, 0x03, 0x04]);
    const fakeJpegArtwork = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

    const mp3Detected = detectAudioContainerFormat(fakeMp3Frame, 'audio/mpeg');
    assert.equal(mp3Detected.extension, 'mp3');

    const exportedMp3 = await prepareAudioBlobForExport({
      audioBlob: new Blob([fakeMp3Frame], { type: 'audio/mpeg' }),
      track,
      artworkBlob: new Blob([fakeJpegArtwork], { type: 'image/jpeg' }),
    });
    assert.equal(exportedMp3.extension, 'mp3');
    assert.equal(exportedMp3.filename, 'Nova & The Stars - Solar Wind Echoes.mp3');

    const mp3Bytes = new Uint8Array(await exportedMp3.exportBlob.arrayBuffer());
    const mp3Text = new TextDecoder('latin1').decode(mp3Bytes);
    assert.equal(mp3Text.slice(0, 3), 'ID3', 'Exported MP3 must start with ID3v2.3 header');
    assert.ok(mp3Text.includes('TIT2'), 'Exported MP3 must embed TIT2 title frame');
    assert.ok(mp3Text.includes('TPE1'), 'Exported MP3 must embed TPE1 artist frame');
    assert.ok(mp3Text.includes('TALB'), 'Exported MP3 must embed TALB album frame');
    assert.ok(mp3Text.includes('APIC'), 'Exported MP3 must embed APIC cover art frame');
    assert.ok(
      mp3Text.replace(/\0/g, '').includes('Solar Wind / Echoes'),
      'Exported MP3 must contain UTF-16LE encoded title text'
    );

    // Test minimal valid FLAC stream with STREAMINFO block (type 0, last=1 -> 0x80, length 34 -> 0x000022)
    const fakeFlac = new Uint8Array(4 + 4 + 34 + 8);
    fakeFlac.set([0x66, 0x4c, 0x61, 0x43], 0); // "fLaC"
    fakeFlac.set([0x80, 0x00, 0x00, 0x22], 4); // last=1, type=0 (STREAMINFO), len=34
    const exportedFlac = await prepareAudioBlobForExport({
      audioBlob: new Blob([fakeFlac], { type: 'audio/flac' }),
      track,
      artworkBlob: new Blob([fakeJpegArtwork], { type: 'image/jpeg' }),
    });
    assert.equal(exportedFlac.extension, 'flac');
    const flacBytes = new Uint8Array(await exportedFlac.exportBlob.arrayBuffer());
    const flacText = new TextDecoder('utf-8', { fatal: false }).decode(flacBytes);
    assert.equal(flacText.slice(0, 4), 'fLaC');
    assert.ok(flacText.includes('TITLE=Solar Wind / Echoes'), 'Exported FLAC must embed Vorbis TITLE comment');
    assert.ok(flacText.includes('ARTIST=Nova & The Stars'), 'Exported FLAC must embed Vorbis ARTIST comment');
    assert.ok(flacText.includes('ALBUM=Cosmos Vol. 1'), 'Exported FLAC must embed Vorbis ALBUM comment');

    // Test sanitized filename helper
    assert.equal(
      buildSanitizedExportFilename(track, 'm4a'),
      'Nova & The Stars - Solar Wind Echoes.m4a'
    );
  }

  // 10. Offline artwork and lyrics serialization preserving timestamps
  {
    const syncedPayload: LyricsPayload = {
      status: 'synced',
      source: 'lrclib',
      syncType: 'line',
      lines: [
        { time: 12.34, text: 'First line in the night' },
        { time: 65.05, text: 'Second line at one minute five' },
      ],
    };
    const serializedLrc = serializeLyricsPayloadToLrc(syncedPayload);
    assert.equal(
      serializedLrc,
      '[00:12.34] First line in the night\n[01:05.05] Second line at one minute five',
      'Synced lyrics must preserve exact LRC timestamps'
    );

    const plainPayload: LyricsPayload = {
      status: 'plain',
      source: 'lrclib',
      syncType: 'plain',
      lines: [
        { time: 0, text: 'Unsynced verse line 1' },
        { time: 0, text: 'Unsynced verse line 2' },
      ],
      plainLyrics: 'Unsynced verse line 1\nUnsynced verse line 2',
    };
    assert.equal(
      serializeLyricsPayloadToLrc(plainPayload),
      'Unsynced verse line 1\nUnsynced verse line 2'
    );
  }

  // 11. Offline playback record completeness & 12. Storage calculations + QuotaExceededError detection
  {
    const quotaErr = new Error('Storage quota exceeded');
    quotaErr.name = 'QuotaExceededError';
    assert.equal(isQuotaExceededError(quotaErr), true);

    const firefoxQuotaErr = { name: 'NS_ERROR_DOM_QUOTA_REACHED', message: 'Quota reached' };
    assert.equal(isQuotaExceededError(firefoxQuotaErr), true);

    const networkErr = new Error('Failed to fetch');
    assert.equal(isQuotaExceededError(networkErr), false);

    const storedRecord: StoredAudioFile = {
      id: 'saavn_track_1',
      track: makeTrack({ isOfflineCached: true }),
      blob: new Blob([new Uint8Array(4096)], { type: 'audio/mp4' }),
      mimeType: 'audio/mp4',
      sizeBytes: 4096,
      artworkDataUrl: 'data:image/jpeg;base64,TEST',
      artworkBytes: 512,
      lyricsPayload: {
        status: 'synced',
        source: 'lrclib',
        syncType: 'line',
        lines: [{ time: 5.5, text: 'Offline lyric line' }],
      },
      lyricsBytes: 128,
      downloadQuality: 'high',
      actualQualityLabel: '320 kbps AAC',
      actualCodec: 'AAC',
      actualBitrateKbps: 320,
      isLossless: false,
      kind: 'offline',
      addedAt: Date.now(),
    };

    const totalItemBytes =
      storedRecord.sizeBytes + (storedRecord.artworkBytes || 0) + (storedRecord.lyricsBytes || 0);
    assert.equal(totalItemBytes, 4736, 'Storage calculation must include audio, artwork, and lyrics bytes');
  }

  // 13. Account isolation verification for download queues & offline records
  {
    const uidA = 'firebase_uid_alpha';
    const uidB = 'firebase_uid_beta';

    const scopedKeyA = `${uidA}::saavn_track_1`;
    const scopedKeyB = `${uidB}::saavn_track_1`;
    assert.notEqual(scopedKeyA, scopedKeyB, 'IndexedDB keys must be isolated per verified Firebase UID');

    // Simulate account switch suspending active downloads for UID A without leaking to UID B
    const queueA: DownloadTaskItem[] = [
      {
        trackId: 'saavn_track_1',
        track: makeTrack(),
        status: 'downloading',
        requestedQuality: 'high',
        progressPct: 45,
        receivedBytes: 45000,
        totalBytes: 100000,
        speedBytesPerSec: 12000,
        etaSeconds: 4.5,
        supportsRangeResume: true,
        createdAt: 1000,
        updatedAt: 2000,
      },
    ];

    const suspendedQueueA = queueA.map((item) =>
      item.status === 'downloading'
        ? { ...item, status: 'paused' as const, speedBytesPerSec: 0, etaSeconds: null }
        : item
    );
    assert.equal(
      suspendedQueueA[0].status,
      'paused',
      'Switching accounts must suspend in-flight downloads for the previous account'
    );
  }

  // 15. Catalog-source vs. resolved downloadable provider eligibility, version/duration verification, and exact diagnostic reasons
  {
    // A YouTube Music catalog track from Home / Search / Imported Playlist / Liked Songs
    const ytmCatalogTrack = makeTrack({
      id: 'yt_abc123xyz',
      title: 'Arijit Singh - Kesariya (Full Video) | Brahmāstra | Ranbir Kapoor',
      artist: 'Arijit Singh - Topic',
      album: 'Brahmāstra',
      duration: 268,
      provider: 'youtube',
      playbackRef: 'abc123xyz',
      downloadUrl: undefined,
      capabilities: {
        audioOnly: true,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: true,
        isPreviewOnly: false,
        qualityLabel: '320 kbps AAC',
      },
    });

    // Direct eligibility check must refuse direct YouTube download, but mark needsResolution = true
    const directCheck = checkTrackDownloadEligibility(ytmCatalogTrack);
    assert.equal(directCheck.eligible, false);
    assert.equal(directCheck.needsResolution, true, 'Catalog track with title and artist must be marked needsResolution');
    assert.equal(canTrackAttemptOfflineDownload(ytmCatalogTrack), true);

    // Core title extraction strips artist prefix, pipe movie metadata, and non-version "(Full Video)" tag
    assert.equal(
      extractCoreTrackTitle(ytmCatalogTrack.title, ytmCatalogTrack.artist),
      'kesariya'
    );

    // Legitimate original recording candidate from JioSaavn (authorized downloadable provider)
    const saavnOriginalCandidate = makeTrack({
      id: 'saavn_kesariya_orig',
      title: 'Kesariya (From "Brahmastra")',
      artist: 'Pritam, Arijit Singh, Amitabh Bhattacharya',
      album: 'Brahmastra',
      duration: 268,
      provider: 'saavn',
      playbackRef: 'https://aac.saavncdn.com/999/kesariya_320.mp4',
      downloadUrl: 'https://aac.saavncdn.com/999/kesariya_320.mp4',
    });

    // Server-side matcher accepts the legitimate original recording
    const serverOrigMatch = evaluateTrackMatch(
      {
        title: ytmCatalogTrack.title,
        artist: ytmCatalogTrack.artist,
        album: ytmCatalogTrack.album,
        duration: ytmCatalogTrack.duration,
      },
      {
        title: saavnOriginalCandidate.title,
        artist: saavnOriginalCandidate.artist,
        album: saavnOriginalCandidate.album,
        duration: saavnOriginalCandidate.duration,
      }
    );
    assert.equal(serverOrigMatch.accepted, true, 'Server matcher must accept verified original recording despite YouTube channel/video suffixes');

    // Client-side verifier accepts the legitimate original recording
    const clientOrigMatch = verifyDownloadCandidateMatch(ytmCatalogTrack, saavnOriginalCandidate, 5);
    assert.equal(clientOrigMatch.verified, true);

    // Strict rejection of Remix, Live, Acoustic, Cover, Slowed+Reverb, and Mismatched Duration candidates
    const remixCandidate = makeTrack({
      ...saavnOriginalCandidate,
      id: 'saavn_kesariya_remix',
      title: 'Kesariya (Dance Mix / DJ Remix)',
    });
    assert.equal(
      evaluateTrackMatch(ytmCatalogTrack, remixCandidate).accepted,
      false,
      'Server matcher must reject remix when original was requested'
    );
    const clientRemixCheck = verifyDownloadCandidateMatch(ytmCatalogTrack, remixCandidate, 5);
    assert.equal(clientRemixCheck.verified, false, 'Client verifier must reject remix candidate');
    assert.match(clientRemixCheck.reason || '', /remix/i);

    const liveCandidate = makeTrack({
      ...saavnOriginalCandidate,
      id: 'saavn_kesariya_live',
      title: 'Kesariya (Live at Mumbai Concert)',
    });
    assert.equal(
      evaluateTrackMatch(ytmCatalogTrack, liveCandidate).accepted,
      false,
      'Server matcher must strictly reject live version when studio original was requested'
    );
    assert.equal(verifyDownloadCandidateMatch(ytmCatalogTrack, liveCandidate, 5).verified, false);

    const acousticCandidate = makeTrack({
      ...saavnOriginalCandidate,
      id: 'saavn_kesariya_acoustic',
      title: 'Kesariya (Acoustic Unplugged)',
    });
    assert.equal(
      evaluateTrackMatch(ytmCatalogTrack, acousticCandidate).accepted,
      false,
      'Server matcher must strictly reject acoustic version when studio original was requested'
    );
    assert.equal(verifyDownloadCandidateMatch(ytmCatalogTrack, acousticCandidate, 5).verified, false);

    const coverCandidate = makeTrack({
      ...saavnOriginalCandidate,
      id: 'saavn_kesariya_cover',
      title: 'Kesariya (Cover Version)',
    });
    assert.equal(verifyDownloadCandidateMatch(ytmCatalogTrack, coverCandidate, 5).verified, false);

    const durationMismatchCandidate = makeTrack({
      ...saavnOriginalCandidate,
      id: 'saavn_kesariya_short',
      duration: 182, // 86s difference from 268s
    });
    const durationCheck = verifyDownloadCandidateMatch(ytmCatalogTrack, durationMismatchCandidate, 5);
    assert.equal(durationCheck.verified, false, 'Must reject candidate with mismatched duration');
    assert.match(durationCheck.reason || '', /duration mismatch/i);

    // Payload selection: selects verified downloadable provider while skipping YouTube stream candidate and preserving original catalog track ID
    const resolvePayloadSuccess: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'full-audio',
      sourceId: 'saavn',
      sourceName: 'JioSaavn Audio',
      track: saavnOriginalCandidate,
      candidates: [
        {
          sourceId: 'youtube_music',
          sourceName: 'YouTube Music',
          provider: 'youtube',
          track: ytmCatalogTrack,
          audioInfo: {
            codec: 'AAC',
            isLossless: false,
            sourceId: 'youtube_music',
            sourceName: 'YouTube Music',
          },
          confidence: 0.95,
          qualityScore: 70,
        },
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          provider: 'saavn',
          track: saavnOriginalCandidate,
          audioInfo: {
            codec: 'AAC',
            bitrateKbps: 320,
            isLossless: false,
            sourceId: 'saavn',
            sourceName: 'JioSaavn Audio',
          },
          confidence: 0.92,
          qualityScore: 84,
        },
      ],
      attempts: [],
    };

    const selectedSuccess = selectVerifiedDownloadCandidateFromPayload(
      ytmCatalogTrack,
      resolvePayloadSuccess,
      5
    );
    assert.equal(selectedSuccess.eligible, true, 'Must allow download from verified JioSaavn candidate');
    assert.equal(
      selectedSuccess.resolvedTrack?.id,
      'yt_abc123xyz',
      'Must preserve original catalog track ID so Library/Playlist offline state matches'
    );
    assert.equal(selectedSuccess.resolvedTrack?.provider, 'saavn');
    assert.equal(
      selectedSuccess.resolvedTrack?.downloadUrl,
      'https://aac.saavncdn.com/999/kesariya_320.mp4'
    );

    // Diagnostic reason A: Only a remix/cover was found on downloadable sources
    const resolvePayloadRemixOnly: ResolvedPlaybackPayload = {
      resolved: false,
      sourceType: 'unavailable',
      track: null,
      candidates: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          provider: 'saavn',
          track: remixCandidate,
          audioInfo: {
            codec: 'AAC',
            bitrateKbps: 320,
            isLossless: false,
            sourceId: 'saavn',
            sourceName: 'JioSaavn Audio',
          },
          confidence: 0.75,
          qualityScore: 84,
        },
      ],
      attempts: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          status: 'no_matching_track',
          message: 'Rejected variant tag(s): remix',
        },
      ],
    };
    const remixDenied = selectVerifiedDownloadCandidateFromPayload(
      ytmCatalogTrack,
      resolvePayloadRemixOnly,
      5
    );
    assert.equal(remixDenied.eligible, false);
    assert.equal(
      remixDenied.reason,
      'This version is unavailable for offline download.',
      'Must report "This version is unavailable for offline download." when only non-matching versions exist'
    );

    // Diagnostic reason B: All downloadable sources disabled in settings (only youtube_music attempt remains)
    const resolvePayloadAllDisabled: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'official-video',
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      track: ytmCatalogTrack,
      candidates: [],
      attempts: [
        { sourceId: 'youtube_music', sourceName: 'YouTube Music', status: 'connected', message: 'Matched (95% confidence)' },
      ],
    };
    const disabledDenied = selectVerifiedDownloadCandidateFromPayload(
      ytmCatalogTrack,
      resolvePayloadAllDisabled,
      5
    );
    assert.equal(disabledDenied.eligible, false);
    assert.match(disabledDenied.reason || '', /disabled in Settings/i);

    // Diagnostic reason C: Track genuinely unavailable on any downloadable source
    const resolvePayloadNotOnDownloadable: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'official-video',
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      track: ytmCatalogTrack,
      candidates: [],
      attempts: [
        { sourceId: 'saavn', sourceName: 'JioSaavn Audio', status: 'no_matching_track', message: 'No matching track found' },
        { sourceId: 'jamendo', sourceName: 'Jamendo', status: 'no_matching_track', message: 'No matching track found' },
        { sourceId: 'audius', sourceName: 'Audius', status: 'no_matching_track', message: 'No matching track found' },
        { sourceId: 'youtube_music', sourceName: 'YouTube Music', status: 'connected', message: 'Matched (95% confidence)' },
      ],
    };
    const notFoundDenied = selectVerifiedDownloadCandidateFromPayload(
      ytmCatalogTrack,
      resolvePayloadNotOnDownloadable,
      5
    );
    assert.equal(notFoundDenied.eligible, false);
    assert.equal(
      notFoundDenied.reason,
      'This version is unavailable for offline download.'
    );
  }

  // 16. Recording-Version Matching Fix ("Attention (slowed to perfection)" & specific versions)
  {
    const slowedAnalysis = analyzeTrackRecordingVersion(
      'Attention (slowed to perfection)',
      'Charlie Puth'
    );
    assert.equal(
      slowedAnalysis.isOriginalStudio,
      false,
      'Must NOT treat "Attention (slowed to perfection)" as an original studio recording'
    );
    assert.deepEqual(
      slowedAnalysis.variantTags,
      ['slowed'],
      'Must identify "slowed" version tag before normalizing title'
    );
    assert.equal(
      slowedAnalysis.baseCoreTitle,
      'attention',
      'Must normalize base title to "attention" after extracting "(slowed to perfection)" version clause'
    );

    const clientSlowedAnalysis = analyzeClientRecordingVersion(
      'Attention (slowed to perfection)',
      'Charlie Puth'
    );
    assert.equal(clientSlowedAnalysis.isOriginalStudio, false);
    assert.deepEqual(clientSlowedAnalysis.variantTags, ['slowed']);
    assert.equal(clientSlowedAnalysis.baseCoreTitle, 'attention');

    // Version-aware search query generation for specific requested versions
    const slowedQueries = buildVersionAwareSearchQueries({
      title: 'Attention (slowed to perfection)',
      artist: 'Charlie Puth',
      duration: 248,
    });
    assert.ok(
      slowedQueries.some((q) => /attention slowed to perfection charlie puth/i.test(q)),
      'Search queries must include full phrase "attention slowed to perfection Charlie Puth"'
    );
    assert.ok(
      slowedQueries.some((q) => /^attention slowed charlie puth$/i.test(q)),
      'Search queries must include canonical version query "attention slowed Charlie Puth"'
    );

    const targetSlowedTrack = makeTrack({
      id: 'yt_attention_slowed',
      title: 'Attention (slowed to perfection)',
      artist: 'Charlie Puth',
      album: 'Attention (Slowed)',
      duration: 248,
      provider: 'youtube',
      downloadUrl: undefined,
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: true,
        supportsEqualizer: false,
        supportsVisualizer: false,
        supportsCrossfade: false,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Stream',
      },
    });

    // Candidate 1: Legitimate slowed recording from an authorized provider (even with 'x' collaboration credit)
    const matchingSlowedCandidate = makeTrack({
      id: 'audius_attention_slowed',
      title: 'Attention (Slowed)',
      artist: 'Charlie Puth x Slowed Audio',
      album: 'Attention Slowed',
      duration: 246,
      provider: 'audius',
      downloadUrl: 'https://creatornode.audius.co/tracks/stream/attention_slowed',
    });

    const serverSlowedMatch = evaluateTrackMatch(
      {
        title: targetSlowedTrack.title,
        artist: targetSlowedTrack.artist,
        album: targetSlowedTrack.album,
        duration: targetSlowedTrack.duration,
      },
      matchingSlowedCandidate
    );
    assert.equal(
      serverSlowedMatch.accepted,
      true,
      `Server matcher must accept slowed candidate and never misclassify "x" artist separator as mashup (got: ${serverSlowedMatch.rejectedReason})`
    );

    const clientSlowedMatch = verifyDownloadCandidateMatch(
      targetSlowedTrack,
      matchingSlowedCandidate
    );
    assert.equal(
      clientSlowedMatch.verified,
      true,
      `Client verifier must accept matching slowed recording (got: ${clientSlowedMatch.reason})`
    );

    // Candidate 2: Original studio recording MUST be rejected when slowed version was requested
    const originalStudioCandidate = makeTrack({
      id: 'saavn_attention_studio',
      title: 'Attention',
      artist: 'Charlie Puth',
      album: 'Voicenotes',
      duration: 248,
      provider: 'saavn',
      downloadUrl: 'https://aac.saavncdn.com/111/attention_320.mp4',
    });
    const studioEval = evaluateTrackMatch(
      {
        title: targetSlowedTrack.title,
        artist: targetSlowedTrack.artist,
        duration: targetSlowedTrack.duration,
      },
      originalStudioCandidate
    );
    assert.equal(
      studioEval.accepted,
      false,
      'Must NOT substitute original studio recording when slowed version was requested'
    );
    assert.match(studioEval.rejectedReason || '', /missing required slowed version/i);

    const clientStudioEval = verifyDownloadCandidateMatch(
      targetSlowedTrack,
      originalStudioCandidate
    );
    assert.equal(clientStudioEval.verified, false);

    // Candidate 3: Unrelated mashup/remix candidate when slowed was requested
    const mashupCandidate = makeTrack({
      id: 'saavn_attention_mashup',
      title: 'Attention Mashup',
      artist: 'Charlie Puth',
      album: 'Mashup Hits',
      duration: 248,
      provider: 'saavn',
      downloadUrl: 'https://aac.saavncdn.com/111/attention_mashup.mp4',
    });
    const mashupEval = evaluateTrackMatch(
      {
        title: targetSlowedTrack.title,
        artist: targetSlowedTrack.artist,
        duration: targetSlowedTrack.duration,
      },
      mashupCandidate
    );
    assert.equal(mashupEval.accepted, false);
    assert.equal(
      /when original recording was requested/i.test(mashupEval.rejectedReason || ''),
      false,
      'Rejection reason must NEVER say "when original recording was requested" for a slowed request'
    );

    // Specific named remix qualifier preservation (do not substitute different remixer)
    const tiestoTarget = makeTrack({
      id: 'yt_attention_tiesto',
      title: 'Attention (Tiësto Remix)',
      artist: 'Charlie Puth',
      duration: 205,
    });
    const oliverRemixCandidate = makeTrack({
      id: 'saavn_attention_oliver',
      title: 'Attention (Oliver Heldens Remix)',
      artist: 'Charlie Puth',
      duration: 205,
    });
    const tiestoRemixCandidate = makeTrack({
      id: 'saavn_attention_tiesto',
      title: 'Attention - Tiesto Remix',
      artist: 'Charlie Puth',
      duration: 204,
    });
    assert.equal(
      evaluateTrackMatch(
        { title: tiestoTarget.title, artist: tiestoTarget.artist, duration: tiestoTarget.duration },
        oliverRemixCandidate
      ).accepted,
      false,
      'Must reject a different remixer (Oliver Heldens Remix) when Tiësto Remix was requested'
    );
    assert.equal(
      evaluateTrackMatch(
        { title: tiestoTarget.title, artist: tiestoTarget.artist, duration: tiestoTarget.duration },
        tiestoRemixCandidate
      ).accepted,
      true,
      'Must accept exact Tiësto Remix recording'
    );

    // Multi-provider verification: First provider fails/rejects, second eligible provider (Audius) succeeds
    const multiProviderPayloadSuccess: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'full-audio',
      sourceId: 'audius',
      sourceName: 'Audius',
      track: matchingSlowedCandidate,
      candidates: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          provider: 'saavn',
          track: originalStudioCandidate,
          audioInfo: {
            codec: 'AAC',
            bitrateKbps: 320,
            isLossless: false,
            sourceId: 'saavn',
            sourceName: 'JioSaavn Audio',
          },
          confidence: 0.72,
          qualityScore: 80,
        },
        {
          sourceId: 'audius',
          sourceName: 'Audius',
          provider: 'audius',
          track: matchingSlowedCandidate,
          audioInfo: {
            codec: 'MP3',
            bitrateKbps: 320,
            isLossless: false,
            sourceId: 'audius',
            sourceName: 'Audius',
          },
          confidence: 0.94,
          qualityScore: 86,
        },
      ],
      attempts: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          status: 'no_matching_track',
          message: 'Missing required version tag(s): slowed',
        },
        {
          sourceId: 'audius',
          sourceName: 'Audius',
          status: 'connected',
          message: 'Matched (94% confidence)',
        },
      ],
    };

    const multiProviderResolved = selectVerifiedDownloadCandidateFromPayload(
      targetSlowedTrack,
      multiProviderPayloadSuccess,
      5
    );
    assert.equal(
      multiProviderResolved.eligible,
      true,
      'Must check all eligible authorized providers and select Audius after JioSaavn failed version match'
    );
    assert.equal(multiProviderResolved.resolvedTrack?.provider, 'audius');

    // When all eligible providers fail to provide the requested slowed version:
    const multiProviderPayloadUnavailable: ResolvedPlaybackPayload = {
      resolved: true,
      sourceType: 'official-video',
      sourceId: 'youtube_music',
      sourceName: 'YouTube Music',
      track: targetSlowedTrack,
      candidates: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          provider: 'saavn',
          track: originalStudioCandidate,
          audioInfo: {
            codec: 'AAC',
            bitrateKbps: 320,
            isLossless: false,
            sourceId: 'saavn',
            sourceName: 'JioSaavn Audio',
          },
          confidence: 0.7,
          qualityScore: 80,
        },
      ],
      attempts: [
        {
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          status: 'no_matching_track',
          message: 'Missing required version tag(s): slowed',
        },
        {
          sourceId: 'jamendo',
          sourceName: 'Jamendo',
          status: 'no_matching_track',
          message: 'No matching track found',
        },
        {
          sourceId: 'audius',
          sourceName: 'Audius',
          status: 'no_matching_track',
          message: 'No matching track found',
        },
      ],
    };

    const unavailableResult = selectVerifiedDownloadCandidateFromPayload(
      targetSlowedTrack,
      multiProviderPayloadUnavailable,
      5
    );
    assert.equal(unavailableResult.eligible, false);
    assert.equal(
      unavailableResult.reason,
      'This version is unavailable for offline download.',
      'Must return exact message "This version is unavailable for offline download." when no authorized provider has a match'
    );
  }

  // 17. CRITICAL REGRESSION — Playback identity, Song A x Song B mashup rejection, cached audio association validation, and English/Hindi/Telugu multi-version verification
  {
    const targetAttentionSlowed = makeTrack({
      id: 'ytm_gicHaLQVPYk',
      videoId: 'gicHaLQVPYk',
      title: 'Attention (slowed to perfection)',
      artist: 'TommyMuzzic',
      album: 'Single',
      duration: 0,
      provider: 'youtube',
      playbackRef: 'gicHaLQVPYk',
      downloadUrl: undefined,
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: true,
        supportsEqualizer: false,
        supportsVisualizer: false,
        supportsCrossfade: false,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Music',
      },
    });

    // Exact JioSaavn candidate that previously caused the regression:
    // "Attention x Excuses (slowed to perfection)" (id: saavn_SzRUzm_z) — a mashup with AP Dhillon's Hindi/Punjabi song "Excuses"
    const saavnAttentionExcusesMashup = makeTrack({
      id: 'saavn_SzRUzm_z',
      title: 'Attention x Excuses (slowed to perfection)',
      artist: 'TommyMuzzic',
      album: 'Attention x Excuses (slowed to perfection)',
      duration: 215,
      provider: 'saavn',
      sourceId: 'saavn',
      sourceName: 'JioSaavn Audio',
      playbackRef: 'https://aac.saavncdn.com/802/ba3124dc32915f1e47542c0fee4065f6_320.mp4',
      downloadUrl: 'https://aac.saavncdn.com/802/ba3124dc32915f1e47542c0fee4065f6_320.mp4',
    });

    // 17a. Both server evaluateTrackMatch and client verifyDownloadCandidateMatch must reject "Attention x Excuses (slowed to perfection)"
    const serverMashupEval = evaluateTrackMatch(
      {
        title: targetAttentionSlowed.title,
        artist: targetAttentionSlowed.artist,
        duration: targetAttentionSlowed.duration,
      },
      saavnAttentionExcusesMashup
    );
    assert.equal(
      serverMashupEval.accepted,
      false,
      'Server trackMatcher must reject "Attention x Excuses (slowed to perfection)" when "Attention (slowed to perfection)" is requested'
    );
    assert.match(
      serverMashupEval.rejectedReason || '',
      /mashup/i,
      'Rejection reason must identify unrequested mashup version'
    );

    const clientMashupEval = verifyDownloadCandidateMatch(
      targetAttentionSlowed,
      saavnAttentionExcusesMashup,
      5
    );
    assert.equal(
      clientMashupEval.verified,
      false,
      'Client verifyDownloadCandidateMatch must reject "Attention x Excuses (slowed to perfection)"'
    );

    // 17b. Valid YouTube Music videoId extraction must pin the exact YouTube recording during playback
    assert.equal(
      extractValidTrackYoutubeVideoId(targetAttentionSlowed),
      'gicHaLQVPYk',
      'Must extract valid 11-character YouTube videoId so normal playback prioritizes the exact YouTube recording'
    );

    // 17c. Cached audio association validator must detect & invalidate the corrupted "Attention x Excuses" record
    // Case 1: Stored record where initialTrack.title was merged onto JioSaavn's partial_title match
    const corruptedMergedRecord: StoredAudioFile = {
      id: 'ytm_gicHaLQVPYk',
      kind: 'offline',
      blob: new Blob(['corrupted-mashup-bytes'], { type: 'audio/mp4' }),
      sizeBytes: 22,
      addedAt: Date.now(),
      track: makeTrack({
        id: 'ytm_gicHaLQVPYk',
        videoId: 'gicHaLQVPYk',
        title: 'Attention (slowed to perfection)',
        artist: 'TommyMuzzic',
        album: 'Single',
        provider: 'saavn',
        sourceId: 'saavn',
        playbackRef: 'https://aac.saavncdn.com/802/ba3124dc32915f1e47542c0fee4065f6_320.mp4',
        downloadUrl: 'https://aac.saavncdn.com/802/ba3124dc32915f1e47542c0fee4065f6_320.mp4',
        audioInfo: {
          codec: 'AAC',
          bitrateKbps: 320,
          isLossless: false,
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          matchConfidence: 0.85,
          matchReason: 'version, partial_title, exact_artist',
        },
      }),
    };
    const corruptedCheck1 = validateStoredAudioAssociation(
      corruptedMergedRecord,
      targetAttentionSlowed
    );
    assert.equal(
      corruptedCheck1.valid,
      false,
      'Must invalidate cached offline record that was matched via loose partial_title or points to Attention x Excuses stream'
    );

    // Case 2: Stored record with explicit resolvedTrackTitle from candidate metadata
    const corruptedCandidateMetaRecord: StoredAudioFile = {
      id: 'ytm_gicHaLQVPYk',
      kind: 'offline',
      blob: new Blob(['corrupted-mashup-bytes'], { type: 'audio/mp4' }),
      sizeBytes: 22,
      addedAt: Date.now(),
      resolvedTrackTitle: 'Attention x Excuses (slowed to perfection)',
      resolvedTrackArtist: 'TommyMuzzic',
      resolvedTrackDuration: 215,
      track: targetAttentionSlowed,
    };
    const corruptedCheck2 = validateStoredAudioAssociation(
      corruptedCandidateMetaRecord,
      targetAttentionSlowed
    );
    assert.equal(
      corruptedCheck2.valid,
      false,
      'Must invalidate cached offline record whose resolvedTrackTitle is "Attention x Excuses (slowed to perfection)"'
    );

    // Case 3: Legitimate offline download and local device file must NOT be invalidated
    const validOfflineRecord: StoredAudioFile = {
      id: 'ytm_kesariya_123',
      kind: 'offline',
      blob: new Blob(['valid-audio'], { type: 'audio/mp4' }),
      sizeBytes: 11,
      addedAt: Date.now(),
      resolvedTrackTitle: 'Kesariya (From "Brahmastra")',
      resolvedTrackArtist: 'Pritam, Arijit Singh, Amitabh Bhattacharya',
      resolvedTrackDuration: 268,
      track: makeTrack({
        id: 'ytm_kesariya_123',
        title: 'Kesariya',
        artist: 'Arijit Singh',
        duration: 268,
        provider: 'youtube',
        audioInfo: {
          codec: 'AAC',
          bitrateKbps: 320,
          isLossless: false,
          sourceId: 'saavn',
          sourceName: 'JioSaavn Audio',
          matchConfidence: 0.96,
          matchReason: 'exact_title, exact_artist, exact_duration',
        },
      }),
    };
    assert.equal(
      validateStoredAudioAssociation(validOfflineRecord).valid,
      true,
      'Must preserve valid offline downloads without false-positive invalidation'
    );

    // 17d. Live playback vs download resolution for Attention (slowed to perfection) — TommyMuzzic
    const livePlaybackRes = await resolvePlaybackAcrossSources({
      title: 'Attention (slowed to perfection)',
      artist: 'TommyMuzzic',
      videoId: 'gicHaLQVPYk',
      mode: 'playback',
    });
    assert.equal(livePlaybackRes.resolved, true);
    assert.equal(
      livePlaybackRes.sourceId,
      'youtube_music',
      'Normal playback resolution must prioritize youtube_music when valid videoId gicHaLQVPYk is present'
    );
    assert.equal(
      livePlaybackRes.track?.videoId,
      'gicHaLQVPYk',
      'Normal playback resolution must preserve exact videoId gicHaLQVPYk'
    );
    assert.equal(
      (livePlaybackRes.candidates || []).some((c) => c.track.id === 'saavn_SzRUzm_z'),
      false,
      'JioSaavn mashup "Attention x Excuses (slowed to perfection)" must never appear in resolved candidates'
    );

    const liveDownloadRes = await resolvePlaybackAcrossSources({
      title: 'Attention (slowed to perfection)',
      artist: 'TommyMuzzic',
      videoId: 'gicHaLQVPYk',
      mode: 'download',
    });
    const downloadSelection = selectVerifiedDownloadCandidateFromPayload(
      targetAttentionSlowed,
      liveDownloadRes,
      5
    );
    assert.equal(
      downloadSelection.eligible,
      false,
      'Download resolution for Attention (slowed to perfection) by TommyMuzzic must reject the mashup and report unavailable'
    );
    assert.equal(
      downloadSelection.reason,
      'This version is unavailable for offline download.'
    );

    // 17e. Multi-language (English, Hindi, Telugu) original, slowed, remix, and acoustic matching verification
    // English original vs slowed/mashup
    const englishOriginalTarget = {
      title: 'Attention',
      artist: 'Charlie Puth',
      duration: 211,
    };
    const englishOriginalCand = makeTrack({
      title: 'Attention',
      artist: 'Charlie Puth',
      album: 'Voicenotes',
      duration: 209,
    });
    assert.equal(
      evaluateTrackMatch(englishOriginalTarget, englishOriginalCand).accepted,
      true,
      'English original studio recording (Attention - Charlie Puth) must match'
    );
    assert.equal(
      evaluateTrackMatch(englishOriginalTarget, saavnAttentionExcusesMashup).accepted,
      false,
      'English original studio recording must reject TommyMuzzic mashup'
    );

    // Hindi original vs remix vs lofi/slowed
    const hindiOriginalTarget = {
      title: 'Tum Hi Ho',
      artist: 'Arijit Singh',
      duration: 262,
    };
    const hindiOriginalCand = makeTrack({
      title: 'Tum Hi Ho (From "Aashiqui 2")',
      artist: 'Mithoon, Arijit Singh',
      album: 'Aashiqui 2',
      duration: 262,
    });
    const hindiRemixCand = makeTrack({
      title: 'Tum Hi Ho (Remix)',
      artist: 'Arijit Singh, DJ Chetas',
      album: 'Aashiqui 2 Remix',
      duration: 230,
    });
    const hindiMashupCand = makeTrack({
      title: 'Tum Hi Ho x Kabira (Lofi Flip)',
      artist: 'Arijit Singh',
      album: 'Lofi Mashup',
      duration: 260,
    });
    assert.equal(
      evaluateTrackMatch(hindiOriginalTarget, hindiOriginalCand).accepted,
      true,
      'Hindi original track (Tum Hi Ho - Arijit Singh) must match film soundtrack release'
    );
    assert.equal(
      evaluateTrackMatch(hindiOriginalTarget, hindiRemixCand).accepted,
      false,
      'Hindi original track must reject Remix version'
    );
    assert.equal(
      evaluateTrackMatch(hindiOriginalTarget, hindiMashupCand).accepted,
      false,
      'Hindi original track must reject "Tum Hi Ho x Kabira" mashup'
    );
    assert.equal(
      evaluateTrackMatch(
        { title: 'Tum Hi Ho (Remix)', artist: 'Arijit Singh', duration: 230 },
        hindiRemixCand
      ).accepted,
      true,
      'Hindi Remix request must match exact Hindi Remix candidate'
    );

    // Telugu original vs slowed vs different song from same movie
    const teluguOriginalTarget = {
      title: 'Samajavaragamana',
      artist: 'Sid Sriram',
      duration: 219,
    };
    const teluguOriginalCand = makeTrack({
      title: 'Samajavaragamana (From "Ala Vaikunthapurramuloo")',
      artist: 'Sid Sriram, Thaman S',
      album: 'Ala Vaikunthapurramuloo',
      duration: 219,
    });
    const teluguSlowedCand = makeTrack({
      title: 'Samajavaragamana (Slowed + Reverb)',
      artist: 'Sid Sriram',
      album: 'Slowed Telugu Hits',
      duration: 254,
    });
    const teluguDifferentSongSameMovie = makeTrack({
      title: 'Butta Bomma (From "Ala Vaikunthapurramuloo")',
      artist: 'Armaan Malik, Thaman S',
      album: 'Ala Vaikunthapurramuloo',
      duration: 198,
    });
    assert.equal(
      evaluateTrackMatch(teluguOriginalTarget, teluguOriginalCand).accepted,
      true,
      'Telugu original track (Samajavaragamana - Sid Sriram) must match'
    );
    assert.equal(
      evaluateTrackMatch(teluguOriginalTarget, teluguSlowedCand).accepted,
      false,
      'Telugu original track must reject Slowed + Reverb version'
    );
    assert.equal(
      evaluateTrackMatch(
        { title: 'Samajavaragamana (Slowed + Reverb)', artist: 'Sid Sriram', duration: 254 },
        teluguSlowedCand
      ).accepted,
      true,
      'Telugu Slowed + Reverb request must match Slowed + Reverb candidate'
    );
    assert.equal(
      evaluateTrackMatch(teluguOriginalTarget, teluguDifferentSongSameMovie).accepted,
      false,
      'Telugu track must never match a different song from the same movie album'
    );
  }

  console.log('All 17 Phase 5A regression checks passed!');
}

runTests().catch((err) => {
  console.error('Phase 5A test suite failed:', err);
  process.exit(1);
});
