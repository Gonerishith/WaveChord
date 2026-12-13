import assert from 'node:assert/strict';
import { Innertube } from 'youtubei.js';
import {
  resetServerInnertubeSessionInstance,
  resolveInnertubeAudioStream,
  sortAudioFormatsPreferMediumBitrate,
} from '../server/innertube.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

await test('sortAudioFormatsPreferMediumBitrate prefers ~128 kbps opus or m4a over higher or lower bitrates', () => {
  const formats = [
    { itag: 18, has_audio: true, has_video: true, bitrate: 350000, mime_type: 'video/mp4' },
    { itag: 141, has_audio: true, has_video: false, bitrate: 256000, mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
    { itag: 249, has_audio: true, has_video: false, bitrate: 52000, mime_type: 'audio/webm; codecs="opus"' },
    { itag: 251, has_audio: true, has_video: false, bitrate: 132000, mime_type: 'audio/webm; codecs="opus"' },
    { itag: 140, has_audio: true, has_video: false, bitrate: 129000, mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
  ];

  const sorted = sortAudioFormatsPreferMediumBitrate(formats);
  assert.equal(sorted.length, 4); // Excludes itag 18 (has_video: true)
  // itag 140 (129k) is closer to 128k than itag 251 (132k), and both precede 256k and 52k
  assert.equal(sorted[0].itag, 140);
  assert.equal(sorted[1].itag, 251);
  assert.equal(sorted[2].itag, 141);
  assert.equal(sorted[3].itag, 249);
});

await test('sortAudioFormatsPreferMediumBitrate prefers opus over m4a on equal distance to 128 kbps', () => {
  const formats = [
    { itag: 140, has_audio: true, has_video: false, bitrate: 128000, mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
    { itag: 251, has_audio: true, has_video: false, bitrate: 128000, mime_type: 'audio/webm; codecs="opus"' },
    { itag: 774, has_audio: true, has_video: false, bitrate: 256000, mime_type: 'audio/webm; codecs="opus"' },
  ];

  const sorted = sortAudioFormatsPreferMediumBitrate(formats);
  assert.equal(sorted[0].itag, 251);
  assert.equal(sorted[1].itag, 140);
  assert.equal(sorted[2].itag, 774);
});

await test('sortAudioFormatsPreferMediumBitrate falls back to lowest higher-bitrate then highest lower-bitrate when ~128 kbps is unavailable', () => {
  const highOnly = [
    { itag: 327, has_audio: true, has_video: false, bitrate: 512000, mime_type: 'audio/mp4; codecs="ec-3"' },
    { itag: 141, has_audio: true, has_video: false, bitrate: 256000, mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
    { itag: 250, has_audio: true, has_video: false, bitrate: 70000, mime_type: 'audio/webm; codecs="opus"' },
  ];
  const sortedHigh = sortAudioFormatsPreferMediumBitrate(highOnly);
  assert.equal(sortedHigh[0].itag, 141);
  assert.equal(sortedHigh[1].itag, 327);
  assert.equal(sortedHigh[2].itag, 250);

  const lowOnly = [
    { itag: 139, has_audio: true, has_video: false, bitrate: 48000, mime_type: 'audio/mp4; codecs="mp4a.40.5"' },
    { itag: 250, has_audio: true, has_video: false, bitrate: 70000, mime_type: 'audio/webm; codecs="opus"' },
  ];
  const sortedLow = sortAudioFormatsPreferMediumBitrate(lowOnly);
  assert.equal(sortedLow[0].itag, 250);
  assert.equal(sortedLow[1].itag, 139);
});

await test('resolveInnertubeAudioStream caches one Innertube per signed-in user, preserves per-user isolation, and recreates only on error or expiry', async () => {
  const originalCreate = Innertube.create;
  let createCalls = 0;
  let shouldThrowOnInstanceId: number | null = null;

  (Innertube as any).create = async () => {
    createCalls += 1;
    const instanceId = createCalls;
    const listeners = new Map<string, Array<(payload?: any) => void>>();
    return {
      __instanceId: instanceId,
      session: {
        logged_in: false,
        player: null,
        context: { user: {} },
        on(event: string, cb: (payload?: any) => void) {
          const list = listeners.get(event) || [];
          list.push(cb);
          listeners.set(event, list);
        },
        emit(event: string, payload?: any) {
          for (const cb of listeners.get(event) || []) cb(payload);
        },
      },
      async getBasicInfo(videoId: string) {
        if (shouldThrowOnInstanceId === instanceId) {
          throw new Error('401 Unauthorized player session expired');
        }
        return {
          playability_status: { status: 'OK' },
          streaming_data: {
            adaptive_formats: [
              {
                itag: 141,
                has_audio: true,
                has_video: false,
                bitrate: 256000,
                mime_type: 'audio/mp4; codecs="mp4a.40.2"',
                url: `https://example.com/${videoId}/inst_${instanceId}_256.m4a`,
              },
              {
                itag: 251,
                has_audio: true,
                has_video: false,
                bitrate: 128000,
                mime_type: 'audio/webm; codecs="opus"',
                url: `https://example.com/${videoId}/inst_${instanceId}_128.webm`,
              },
            ],
            formats: [],
          },
        };
      },
    };
  };

  try {
    const userA = 'test_user_alpha_faststart';
    const userB = 'test_user_beta_faststart';

    // First song for User A -> creates User A's Innertube instance
    const resA1 = await resolveInnertubeAudioStream('dQw4w9WgXcQ', userA);
    assert.equal(resA1.ok, true);
    assert.equal(createCalls, 1);
    assert.equal(resA1.timing?.sessionCacheStatus, 'created');
    assert.equal(resA1.bitrateKbps, 128);
    assert.equal(resA1.codec, 'OPUS');
    assert.ok(resA1.url?.includes('inst_1_128.webm'));

    // Second song for User A -> reuses User A's in-memory Innertube instance (no new Innertube.create)
    const resA2 = await resolveInnertubeAudioStream('9bZkp7q19f0', userA);
    assert.equal(resA2.ok, true);
    assert.equal(createCalls, 1);
    assert.equal(resA2.timing?.sessionCacheStatus, 'reused');
    assert.ok(resA2.url?.includes('inst_1_128.webm'));

    // First song for User B -> creates User B's separate Innertube instance
    const resB1 = await resolveInnertubeAudioStream('dQw4w9WgXcQ', userB);
    assert.equal(resB1.ok, true);
    assert.equal(createCalls, 2);
    assert.equal(resB1.timing?.sessionCacheStatus, 'created');
    assert.ok(resB1.url?.includes('inst_2_128.webm'));

    // Simulate failure on User A's instance #1 -> recreates User A's instance cleanly (#3), leaves User B intact
    shouldThrowOnInstanceId = 1;
    const resA3 = await resolveInnertubeAudioStream('kJQP7kiw5Fk', userA);
    assert.equal(resA3.ok, true);
    assert.equal(createCalls, 3);
    assert.equal(resA3.timing?.sessionCacheStatus, 'recreated');
    assert.ok(resA3.url?.includes('inst_3_128.webm'));

    // User A reuses recreated instance #3 on next song
    const resA4 = await resolveInnertubeAudioStream('fJ9rUzIMcZQ', userA);
    assert.equal(resA4.ok, true);
    assert.equal(createCalls, 3);
    assert.equal(resA4.timing?.sessionCacheStatus, 'reused');

    // User B still reuses instance #2
    const resB2 = await resolveInnertubeAudioStream('9bZkp7q19f0', userB);
    assert.equal(resB2.ok, true);
    assert.equal(createCalls, 3);
    assert.equal(resB2.timing?.sessionCacheStatus, 'reused');
    assert.ok(resB2.url?.includes('inst_2_128.webm'));

    // Simulate session expiration on User B -> recreates on next call (#4)
    resetServerInnertubeSessionInstance(userB, { markExpired: true });
    const resB3 = await resolveInnertubeAudioStream('kJQP7kiw5Fk', userB);
    assert.equal(resB3.ok, true);
    assert.equal(createCalls, 4);
    assert.equal(resB3.timing?.sessionCacheStatus, 'recreated');
    assert.ok(resB3.url?.includes('inst_4_128.webm'));
  } finally {
    (Innertube as any).create = originalCreate;
  }
});

console.log(`\nAll ${passed} tests passed!`);
