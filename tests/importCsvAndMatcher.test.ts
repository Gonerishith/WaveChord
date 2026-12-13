import assert from 'node:assert/strict';
import {
  MAX_IMPORT_SONGS,
  derivePlaylistNameFromFilename,
  limitImportSongsToMax,
  parseArtistsField,
  parseCsvRows,
  parseCsvTracks,
  parseDurationToSeconds,
  parseTextTrackList,
} from '../src/lib/importListParser.ts';
import {
  evaluateImportTrackMatch,
  matchImportedTrackOnYouTubeMusic,
} from '../server/importTrackMatcher.ts';
import { buildImportedTrack } from '../src/lib/importJobManager.ts';
import {
  ensureTrackPreservesVideoId,
  extractValidTrackYoutubeVideoId,
} from '../src/lib/audioMetadataExport.ts';
import type { Track } from '../src/types/music.ts';

function makeCandidateTrack(overrides: Partial<Track> & { videoId: string; title: string; artist: string }): Track {
  return {
    id: `ytm_${overrides.videoId}`,
    provider: 'youtube',
    title: overrides.title,
    artist: overrides.artist,
    album: overrides.album || 'Album',
    artwork: overrides.artwork || `https://i.ytimg.com/vi/${overrides.videoId}/hqdefault.jpg`,
    duration: overrides.duration ?? 200,
    playbackRef: overrides.videoId,
    videoId: overrides.videoId,
    musicVideoType: overrides.musicVideoType || 'ATV',
    capabilities: {
      audioOnly: false,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: false,
      isPreviewOnly: false,
      qualityLabel: 'YouTube Music',
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function run() {
  await test('parseCsvTracks handles UTF-8 BOM, quoted commas, escaped quotes, semicolons, and ms durations', () => {
    const csv = [
      '\uFEFFTrack Name,Artist Name(s),Album Name,Duration (ms)',
      '"Hello, World","The Weeknd; Daft Punk","After Hours, ""Deluxe""",200040',
      '"Señorita","Shawn Mendes, Camila Cabello","Romance",191000',
      '"तुम ही हो","Arijit Singh","Aashiqui 2",262000',
    ].join('\r\n');

    const res = parseCsvTracks(csv);
    assert.equal(res.error, undefined);
    assert.equal(res.totalParsed, 3);
    assert.equal(res.exceedsLimit, false);
    assert.equal(res.songs[0].title, 'Hello, World');
    assert.equal(res.songs[0].artist, 'The Weeknd, Daft Punk');
    assert.deepEqual(res.songs[0].artists, ['The Weeknd', 'Daft Punk']);
    assert.equal(res.songs[0].album, 'After Hours, "Deluxe"');
    assert.equal(res.songs[0].duration, 200);
    assert.equal(res.songs[1].title, 'Señorita');
    assert.equal(res.songs[1].duration, 191);
    assert.equal(res.songs[2].title, 'तुम ही हो');
  });

  await test('parseCsvTracks detects flexible case-insensitive headers and mm:ss durations', () => {
    const csv = [
      'song,ARTIST,album,duration',
      'Blinding Lights,The Weeknd,After Hours,3:20',
      'Midnight City,M83,Hurry Up We\'re Dreaming,4:03',
    ].join('\n');

    const res = parseCsvTracks(csv);
    assert.equal(res.error, undefined);
    assert.equal(res.totalParsed, 2);
    assert.equal(res.songs[0].duration, 200);
    assert.equal(res.songs[1].duration, 243);
    assert.equal(res.detectedColumns?.title, 'song');
    assert.equal(res.detectedColumns?.artist, 'ARTIST');
  });

  await test('parseTextTrackList parses "Title - Artist" lines including hyphenated and versioned titles', () => {
    const text = [
      'Blinding Lights - The Weeknd',
      'Semi-Charmed Life - Third Eye Blind',
      'Blinding Lights - Live - The Weeknd',
      'Starboy – The Weeknd, Daft Punk',
      '',
      'MalformedLineWithoutDash',
    ].join('\n');

    const res = parseTextTrackList(text);
    assert.equal(res.error, undefined);
    assert.equal(res.totalParsed, 4);
    assert.equal(res.skippedRows, 1);
    assert.equal(res.songs[0].title, 'Blinding Lights');
    assert.equal(res.songs[0].artist, 'The Weeknd');
    assert.equal(res.songs[1].title, 'Semi-Charmed Life');
    assert.equal(res.songs[1].artist, 'Third Eye Blind');
    assert.equal(res.songs[2].title, 'Blinding Lights - Live');
    assert.equal(res.songs[2].artist, 'The Weeknd');
    assert.equal(res.songs[3].title, 'Starboy');
    assert.equal(res.songs[3].artist, 'The Weeknd, Daft Punk');
  });

  await test('500-song limit flags oversized lists and offers first 500 cleanly', () => {
    const lines = ['Title,Artist'];
    for (let i = 1; i <= 505; i += 1) {
      lines.push(`Song ${i},Artist ${i}`);
    }
    const res = parseCsvTracks(lines.join('\n'));
    assert.equal(res.totalParsed, 505);
    assert.equal(res.exceedsLimit, true);
    const capped = limitImportSongsToMax(res.songs);
    assert.equal(capped.length, MAX_IMPORT_SONGS);
    assert.equal(capped[0].title, 'Song 1');
    assert.equal(capped[499].title, 'Song 500');
  });

  await test('derivePlaylistNameFromFilename and helper parsers work cleanly', () => {
    assert.equal(derivePlaylistNameFromFilename('My_Late_Night_Vibes.csv'), 'My Late Night Vibes');
    assert.equal(parseDurationToSeconds('214000', 'Duration (ms)'), 214);
    assert.equal(parseDurationToSeconds('01:02:05', 'Duration'), 3725);
    assert.deepEqual(parseArtistsField('Arijit Singh; Pritam').artists, ['Arijit Singh', 'Pritam']);
    assert.equal(parseCsvRows('"a,b",c').length, 1);
  });

  await test('strict matcher rejects "contains" title and artist lookalikes', () => {
    const titleContains = evaluateImportTrackMatch(
      { title: 'Stay', artist: 'Rihanna', duration: 240 },
      makeCandidateTrack({ videoId: 'aaaaaaaaaaa', title: 'Stay With Me', artist: 'Rihanna', duration: 240 })
    );
    assert.equal(titleContains.accepted, false);

    const artistContains = evaluateImportTrackMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      makeCandidateTrack({ videoId: 'bbbbbbbbbbb', title: 'Blinding Lights', artist: 'The Weeknd Tribute Band', duration: 200 })
    );
    assert.equal(artistContains.accepted, false);

    const artistPrefixMismatch = evaluateImportTrackMatch(
      { title: 'Hotline Bling', artist: 'Drake', duration: 267 },
      makeCandidateTrack({ videoId: 'ccccccccccc', title: 'Hotline Bling', artist: 'Drakeo the Ruler', duration: 267 })
    );
    assert.equal(artistPrefixMismatch.accepted, false);
  });

  await test('strict matcher enforces exact version tag parity (original stays original; variants match)', () => {
    const origVsSlowed = evaluateImportTrackMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      makeCandidateTrack({ videoId: 'ddddddddddd', title: 'Blinding Lights (Slowed + Reverb)', artist: 'The Weeknd', duration: 200 })
    );
    assert.equal(origVsSlowed.accepted, false);

    const origVsRemix = evaluateImportTrackMatch(
      { title: 'Save Your Tears', artist: 'The Weeknd', duration: 215 },
      makeCandidateTrack({ videoId: 'eeeeeeeeeee', title: 'Save Your Tears (Remix)', artist: 'The Weeknd', duration: 215 })
    );
    assert.equal(origVsRemix.accepted, false);

    const origVsLive = evaluateImportTrackMatch(
      { title: 'Hotel California', artist: 'Eagles', duration: 391 },
      makeCandidateTrack({ videoId: 'fffffffffff', title: 'Hotel California (Live)', artist: 'Eagles', duration: 391 })
    );
    assert.equal(origVsLive.accepted, false);

    const slowedVsSlowed = evaluateImportTrackMatch(
      { title: 'Blinding Lights (Slowed + Reverb)', artist: 'The Weeknd', duration: 235 },
      makeCandidateTrack({ videoId: 'ggggggggggg', title: 'Blinding Lights (Slowed & Reverb)', artist: 'The Weeknd', duration: 236 })
    );
    assert.equal(slowedVsSlowed.accepted, true);

    const liveVsLive = evaluateImportTrackMatch(
      { title: 'Hotel California (Live)', artist: 'Eagles', duration: 432 },
      makeCandidateTrack({ videoId: 'hhhhhhhhhhh', title: 'Hotel California (Live)', artist: 'Eagles', duration: 430 })
    );
    assert.equal(liveVsLive.accepted, true);
  });

  await test('strict matcher enforces <= 3 seconds duration tolerance when duration is given', () => {
    const within3 = evaluateImportTrackMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      makeCandidateTrack({ videoId: 'iiiiiiiiiii', title: 'Blinding Lights', artist: 'The Weeknd', duration: 203 })
    );
    assert.equal(within3.accepted, true);

    const over3 = evaluateImportTrackMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      makeCandidateTrack({ videoId: 'jjjjjjjjjjj', title: 'Blinding Lights', artist: 'The Weeknd', duration: 204 })
    );
    assert.equal(over3.accepted, false);

    const missingDur = evaluateImportTrackMatch(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      makeCandidateTrack({ videoId: 'kkkkkkkkkkk', title: 'Blinding Lights', artist: 'The Weeknd', duration: 0 })
    );
    assert.equal(missingDur.accepted, false);
  });

  await test('matchImportedTrackOnYouTubeMusic prefers official ATV upload and never substitutes lookalikes', async () => {
    const ugc = makeCandidateTrack({
      videoId: 'ugcVideo123',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'Single',
      duration: 201,
      musicVideoType: 'UGC',
    });
    const officialAtv = makeCandidateTrack({
      videoId: 'atvOfficial',
      title: 'Blinding Lights',
      artist: 'The Weeknd - Topic',
      album: 'After Hours',
      duration: 200,
      musicVideoType: 'ATV',
    });

    const matched = await matchImportedTrackOnYouTubeMusic(
      { title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200 },
      async () => [ugc, officialAtv]
    );
    assert.equal(matched.matched, true);
    assert.equal(matched.matchedVideoId, 'atvOfficial');

    const noLookalike = await matchImportedTrackOnYouTubeMusic(
      { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 },
      async () => [
        makeCandidateTrack({
          videoId: 'lookalike11',
          title: 'Blinding Lights (Acoustic Cover)',
          artist: 'The Weeknd',
          duration: 200,
          musicVideoType: 'ATV',
        }),
      ]
    );
    assert.equal(noLookalike.matched, false);
    assert.equal(noLookalike.matchedVideoId, undefined);
  });

  await test('buildImportedTrack keeps imported identity, stores matchedVideoId separately, and uses neutral placeholder when unmatched', () => {
    const matchedTrack = buildImportedTrack(
      { title: 'Blinding Lights', artist: 'The Weeknd', artists: ['The Weeknd'], album: 'After Hours', duration: 200 },
      {
        matched: true,
        matchedVideoId: '4NRXx6U8ABQ',
        artwork: 'https://lh3.googleusercontent.com/sample=w544-h544-l90-rj',
        matchedDuration: 200,
        musicVideoType: 'ATV',
      },
      'imp_job1_0'
    );
    assert.equal(matchedTrack.id, 'imp_job1_0');
    assert.equal(matchedTrack.title, 'Blinding Lights');
    assert.equal(matchedTrack.artist, 'The Weeknd');
    assert.equal(matchedTrack.album, 'After Hours');
    assert.equal(matchedTrack.matchedVideoId, '4NRXx6U8ABQ');
    assert.equal(matchedTrack.videoId, undefined);
    assert.equal(extractValidTrackYoutubeVideoId(matchedTrack), '4NRXx6U8ABQ');
    const preserved = ensureTrackPreservesVideoId(matchedTrack);
    assert.equal(preserved.videoId, undefined);
    assert.equal(preserved.matchedVideoId, '4NRXx6U8ABQ');

    const unmatchedTrack = buildImportedTrack(
      { title: 'Rare Demo', artist: 'Unknown Artist', artists: ['Unknown Artist'], duration: 180 },
      { matched: false, reason: 'no_candidates' },
      'imp_job1_1'
    );
    assert.equal(unmatchedTrack.importStatus, 'not_found');
    assert.equal(unmatchedTrack.matchedVideoId, undefined);
    assert.equal(unmatchedTrack.artwork, '');
    assert.equal(extractValidTrackYoutubeVideoId(unmatchedTrack), '');
  });

  console.log(`\nAll ${passed} CSV/list import & strict matcher tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
