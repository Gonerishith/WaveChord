import assert from 'node:assert/strict';
import { apiCache } from '../server/cache.ts';
import {
  buildHomeFeedCacheKey,
  buildPlaylistDetailCacheKey,
  extractAlbumsFromTvResponse,
  extractArtistsFromTvResponse,
  invalidateUserInnertubeCaches,
  isValidYoutubePageId,
  paginateTvBrowseCollection,
  validateContinuationToken,
} from '../server/innertube.ts';
import {
  buildLibraryArtistsList,
  buildRecentlyPlayedTracks,
  formatRealTrackPlayMetric,
  mergeListeningHistory,
  mergeUniqueTracks,
} from '../src/lib/libraryHelpers.ts';
import { buildYtmPlaylistCacheKvKey } from '../src/lib/db.ts';
import type { ArtistSummary, HistoryEntry, Track } from '../src/types/music.ts';

function makeTrack(id: string, title: string, artist: string, videoId?: string): Track {
  return {
    id,
    provider: 'youtube',
    videoId: videoId || id.replace(/^yt_/, ''),
    title,
    artist,
    album: 'Test Album',
    duration: 210,
    artwork: 'https://example.com/art.jpg',
    playbackRef: videoId || id.replace(/^yt_/, ''),
    capabilities: {
      audioOnly: true,
      requiresVisibleVideo: false,
      supportsEqualizer: true,
      supportsVisualizer: true,
      supportsCrossfade: true,
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: false,
      isPreviewOnly: false,
      qualityLabel: 'High Quality',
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
  // 1. Cache isolation & synthetic profile ID rejection
  await test('Profile-specific home feed & playlist cache keys isolate UID and profile ID', () => {
    const kUser1ProfA = buildHomeFeedCacheKey('uid_alpha_123456', '109876543210987654321', true);
    const kUser1ProfB = buildHomeFeedCacheKey('uid_alpha_123456', '109876543210987654999', true);
    const kUser2ProfA = buildHomeFeedCacheKey('uid_beta_987654', '109876543210987654321', true);
    const kPublic = buildHomeFeedCacheKey(null, null, false);
    assert.notEqual(kUser1ProfA, kUser1ProfB);
    assert.notEqual(kUser1ProfA, kUser2ProfA);
    assert.notEqual(kUser1ProfA, kPublic);

    const p1 = buildPlaylistDetailCacheKey('uid_alpha_123456', '109876543210987654321', 'PLabc123', 150, null);
    const p2 = buildPlaylistDetailCacheKey('uid_alpha_123456', '109876543210987654999', 'PLabc123', 150, null);
    const p3 = buildPlaylistDetailCacheKey('uid_alpha_123456', '109876543210987654321', 'PLabc123', 150, 'cont_token_2');
    assert.notEqual(p1, p2);
    assert.notEqual(p1, p3);
  });

  await test('invalidateUserInnertubeCaches clears only target UID caches', () => {
    const uidA = 'uid_cache_a_001';
    const uidB = 'uid_cache_b_002';
    const keyAHome = buildHomeFeedCacheKey(uidA, '111111111111', true);
    const keyAPl = buildPlaylistDetailCacheKey(uidA, '111111111111', 'PL1', 150, null);
    const keyBHome = buildHomeFeedCacheKey(uidB, '222222222222', true);

    apiCache.set(keyAHome, { owner: uidA }, 60_000);
    apiCache.set(keyAPl, { owner: uidA }, 60_000);
    apiCache.set(keyBHome, { owner: uidB }, 60_000);

    const removed = invalidateUserInnertubeCaches(uidA);
    assert.ok(removed >= 2);
    assert.equal(apiCache.get(keyAHome), null);
    assert.equal(apiCache.get(keyAPl), null);
    assert.deepEqual(apiCache.get(keyBHome), { owner: uidB });

    apiCache.delete(keyBHome);
  });

  await test('isValidYoutubePageId rejects synthetic profile IDs and accepts numeric Gaia IDs', () => {
    assert.equal(isValidYoutubePageId('109876543210987654321'), true);
    assert.equal(isValidYoutubePageId('1234567890'), true);
    assert.equal(isValidYoutubePageId('ytm_prof_0'), false);
    assert.equal(isValidYoutubePageId('ytm_personal_default'), false);
    assert.equal(isValidYoutubePageId('@artistHandle'), false);
    assert.equal(isValidYoutubePageId('default'), false);
    assert.equal(isValidYoutubePageId('none'), false);
    assert.equal(isValidYoutubePageId(''), false);
    assert.equal(isValidYoutubePageId(null), false);
  });

  await test('validateContinuationToken accepts valid opaque tokens and rejects malformed inputs', () => {
    assert.equal(validateContinuationToken('4qmFsgI2EghWRUxMTQ=='), '4qmFsgI2EghWRUxMTQ==');
    assert.equal(validateContinuationToken('   '), null);
    assert.equal(validateContinuationToken('has spaces inside'), null);
    assert.equal(validateContinuationToken('bad\nnewline'), null);
    assert.equal(validateContinuationToken('x'.repeat(2500)), null);
  });

  // 2. Pagination, deduplication, and continuation loop detection
  await test('paginateTvBrowseCollection paginates across continuations, deduplicates, and preserves cursor', async () => {
    const pages: Record<string, { items: string[]; next?: string }> = {
      BROWSE_ROOT: { items: ['a', 'b', 'c'], next: 'TOK_2' },
      TOK_2: { items: ['c', 'd', 'e'], next: 'TOK_3' },
      TOK_3: { items: ['f', 'g'], next: 'TOK_4' },
      TOK_4: { items: ['h', 'i'] },
    };

    const page1 = await paginateTvBrowseCollection<string>({
      initialBrowseId: 'BROWSE_ROOT',
      maxPages: 2,
      maxItems: 50,
      fetchPage: async ({ browseId, continuation }) => pages[continuation || browseId || ''],
      extractItems: (raw) => raw.items,
      getItemKey: (x) => x,
      extractContinuations: (raw) => (raw.next ? [raw.next] : []),
    });

    assert.deepEqual(page1.items, ['a', 'b', 'c', 'd', 'e']);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextContinuation, 'TOK_3');
    assert.equal(page1.stoppedByLoopDetection, false);

    // Resume from nextContinuation
    const page2 = await paginateTvBrowseCollection<string>({
      initialContinuation: page1.nextContinuation,
      initialSeenIds: page1.items,
      maxPages: 5,
      maxItems: 50,
      fetchPage: async ({ continuation }) => pages[continuation || ''],
      extractItems: (raw) => raw.items,
      getItemKey: (x) => x,
      extractContinuations: (raw) => (raw.next ? [raw.next] : []),
    });

    assert.deepEqual(page2.items, ['f', 'g', 'h', 'i']);
    assert.equal(page2.hasMore, false);
    assert.equal(page2.nextContinuation, null);
  });

  await test('paginateTvBrowseCollection detects cyclic continuation tokens and zero-yield repeating pages', async () => {
    const cyclicPages: Record<string, { items: string[]; next: string }> = {
      ROOT: { items: ['t1', 't2'], next: 'TOK_LOOP' },
      TOK_LOOP: { items: ['t1', 't2'], next: 'TOK_LOOP' },
    };

    const res = await paginateTvBrowseCollection<string>({
      initialBrowseId: 'ROOT',
      maxPages: 6,
      maxItems: 100,
      fetchPage: async ({ browseId, continuation }) => cyclicPages[continuation || browseId || ''],
      extractItems: (raw) => raw.items,
      getItemKey: (x) => x,
      extractContinuations: (raw) => [raw.next],
    });

    assert.deepEqual(res.items, ['t1', 't2']);
    assert.equal(res.hasMore, false);
    assert.equal(res.stoppedByLoopDetection, true);
    assert.ok(res.incompleteReason && res.incompleteReason.length > 0);
  });

  // 3. Raw TV album & artist extractors
  await test('extractAlbumsFromTvResponse extracts albums and ignores regular playlists', () => {
    const raw = {
      contents: [
        {
          musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'Midnight Echoes' }] },
            subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: 'Aria Vance' }, { text: ' • ' }, { text: '2024' }] },
            navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1234567890' } },
            thumbnailRenderer: {
              musicThumbnailRenderer: {
                thumbnail: { thumbnails: [{ url: 'https://example.com/alb.jpg' }] },
              },
            },
          },
        },
        {
          musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'Workout Playlist' }] },
            subtitle: { runs: [{ text: 'Playlist' }, { text: ' • ' }, { text: 'User' }] },
            navigationEndpoint: { browseEndpoint: { browseId: 'VLPLregularplaylist123' } },
          },
        },
      ],
    };

    const albums = extractAlbumsFromTvResponse(raw);
    assert.equal(albums.length, 1);
    assert.equal(albums[0].id, 'ytm_alb_MPREb_1234567890');
    assert.equal(albums[0].title, 'Midnight Echoes');
    assert.equal(albums[0].artist, 'Aria Vance');
    assert.equal(albums[0].releaseYear, '2024');
  });

  await test('extractArtistsFromTvResponse extracts channels without fabricating follower counts', () => {
    const raw = {
      items: [
        {
          gridChannelRenderer: {
            channelId: 'UC1234567890abcdefghij',
            title: { simpleText: 'Solar Waves' },
            subscriberCountText: { simpleText: '125K subscribers' },
            thumbnail: { thumbnails: [{ url: 'https://example.com/art1.jpg' }] },
          },
        },
        {
          gridChannelRenderer: {
            channelId: 'UC9999999999abcdefghij',
            title: { simpleText: 'Indie Drift' },
          },
        },
      ],
    };

    const artists = extractArtistsFromTvResponse(raw);
    assert.equal(artists.length, 2);
    assert.equal(artists[0].name, 'Solar Waves');
    assert.equal(artists[0].followerCount, 125_000);
    assert.equal(artists[1].name, 'Indie Drift');
    assert.equal(artists[1].followerCount, undefined);
  });

  // 4. Listening history merging & Home Recently Played
  await test('mergeListeningHistory preserves repeated local plays, source flags, and null remote timestamps', () => {
    const t1 = makeTrack('yt_aaaaaaaaaaa', 'Song One', 'Artist A', 'aaaaaaaaaaa');
    const t2 = makeTrack('yt_bbbbbbbbbbb', 'Song Two', 'Artist B', 'bbbbbbbbbbb');
    const t3 = makeTrack('yt_ccccccccccc', 'Song Three', 'Artist C', 'ccccccccccc');

    const local: HistoryEntry[] = [
      { eventId: 'loc_1', track: t1, playedAt: 2000, source: 'local' },
      { eventId: 'loc_2', track: t1, playedAt: 1000, source: 'local' },
    ];
    // Remote includes t1 (duplicate of recent local) and t2, t3 (remote-only)
    const merged = mergeListeningHistory(local, [t1, t2, t3], 'prof_1');

    assert.equal(merged.length, 4);
    assert.equal(merged[0].source, 'local');
    assert.equal(merged[0].playedAt, 2000);
    assert.equal(merged[1].source, 'local');
    assert.equal(merged[1].playedAt, 1000);
    // Remote entries remain distinct with null timestamps (never fabricated)
    assert.equal(merged[2].source, 'youtube_music');
    assert.equal(merged[2].track.id, t2.id);
    assert.equal(merged[2].playedAt, null);
    assert.equal(merged[3].source, 'youtube_music');
    assert.equal(merged[3].track.id, t3.id);
    assert.equal(merged[3].playedAt, null);
  });

  await test('buildRecentlyPlayedTracks preserves remote YTM history even when >= 3 local plays exist', () => {
    const localEntries: HistoryEntry[] = [1, 2, 3, 4, 5].map((n) => ({
      eventId: `ev_${n}`,
      track: makeTrack(`yt_loc0000000${n}`, `Local ${n}`, 'Local Artist', `loc0000000${n}`),
      playedAt: 1000 * n,
      source: 'local',
    }));
    const remoteTracks: Track[] = [1, 2, 3].map((n) =>
      makeTrack(`yt_rem0000000${n}`, `Remote ${n}`, 'Remote Artist', `rem0000000${n}`)
    );

    const recent = buildRecentlyPlayedTracks(localEntries, remoteTracks, [], 12);
    assert.equal(recent.length, 8);
    assert.ok(recent.some((t) => t.id === 'yt_loc00000001'));
    assert.ok(recent.some((t) => t.id === 'yt_rem00000001'));
  });

  // 5. Uncapped Artists list, mergeUniqueTracks, and real-only play metrics
  await test('buildLibraryArtistsList does not truncate at 12 artists and prioritizes favorited artists', () => {
    const favorites: ArtistSummary[] = [
      { id: 'UCfav001', provider: 'youtube', name: 'Pinned Artist', artwork: '' },
    ];
    const liked: Track[] = Array.from({ length: 20 }, (_, i) =>
      makeTrack(`yt_art${String(i).padStart(8, '0')}`, `Track ${i}`, `Artist ${i + 1}`)
    );

    const artists = buildLibraryArtistsList(favorites, liked, [], []);
    assert.equal(artists.length, 21);
    assert.equal(artists[0].name, 'Pinned Artist');
    assert.equal(artists[0].isFavorited, true);
  });

  await test('formatRealTrackPlayMetric hides unavailable metrics and formats verified local counts', () => {
    assert.equal(formatRealTrackPlayMetric(0), null);
    assert.equal(formatRealTrackPlayMetric(-2), null);
    assert.equal(formatRealTrackPlayMetric(1), '1 play');
    assert.equal(formatRealTrackPlayMetric(2), '2 plays');
    assert.equal(formatRealTrackPlayMetric(5), '5 plays · In rotation');
  });

  await test('mergeUniqueTracks appends new pages without duplicating existing tracks', () => {
    const t1 = makeTrack('yt_11111111111', 'One', 'A');
    const t2 = makeTrack('yt_22222222222', 'Two', 'B');
    const t3 = makeTrack('yt_33333333333', 'Three', 'C');
    const merged = mergeUniqueTracks([t1, t2], [t2, t3]);
    assert.deepEqual(
      merged.map((t) => t.id),
      [t1.id, t2.id, t3.id]
    );
  });

  // 6. Account-specific IndexedDB key scoping for cached playlist details
  await test('buildYtmPlaylistCacheKvKey namespaces by verified UID, active profile, and playlist ID', () => {
    const keyA = buildYtmPlaylistCacheKvKey('uid_user_1', '109876543210987654321', 'PLxyz');
    const keyB = buildYtmPlaylistCacheKvKey('uid_user_1', '109876543210987654999', 'PLxyz');
    const keyC = buildYtmPlaylistCacheKvKey('uid_user_2', '109876543210987654321', 'PLxyz');
    assert.ok(keyA && keyB && keyC);
    assert.notEqual(keyA, keyB);
    assert.notEqual(keyA, keyC);
    assert.equal(buildYtmPlaylistCacheKvKey('guest', 'default', 'PLxyz'), null);
    assert.equal(buildYtmPlaylistCacheKvKey('', 'default', 'PLxyz'), null);
  });

  console.log(`\nAll ${passed} Phase 4B regression tests passed.`);
}

run().catch((err) => {
  console.error('Phase 4B test suite failed:', err);
  process.exit(1);
});
