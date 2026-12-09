import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapYouTubeVideoResults, searchYouTubeVideos } from './youtubeVideoSearch.ts';
import { youtubeVideoIdFromUrl, youtubeWatchUrl } from '../src/lib/youtubeVideoLinks.ts';

const item = (id: string, title: string, channel = 'Uploader') => ({
  id: { videoId: id }, snippet: { title, channelTitle: channel },
});

test('preserves distinct uploads and channel attribution; collapses only identical video IDs', () => {
  const videos = mapYouTubeVideoResults({ items: [
    item('0SjxTiZKW5o', 'Round 2'),
    item('abcdefghijk', 'Round 2 Telugu Dub'),
    item('lmnopqrstuv', 'Round 2 Telugu Dub'),
    item('abcdefghijk', 'Duplicate'),
    item('invalid', 'Invalid ID'),
  ] });
  assert.deepEqual(videos.map(({ videoId }) => videoId), ['0SjxTiZKW5o', 'abcdefghijk', 'lmnopqrstuv']);
  assert.equal(videos[1].channel, 'Uploader');
  assert.deepEqual(mapYouTubeVideoResults(null), []);
});

test('exact links are canonicalized and untrusted hosts rejected', () => {
  assert.equal(youtubeVideoIdFromUrl('https://youtu.be/0SjxTiZKW5o?t=1'), '0SjxTiZKW5o');
  assert.equal(youtubeVideoIdFromUrl('https://music.youtube.com/watch?v=0SjxTiZKW5o'), '0SjxTiZKW5o');
  assert.equal(youtubeVideoIdFromUrl('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(youtubeVideoIdFromUrl('https://www.youtube.com.evil.example/watch?v=0SjxTiZKW5o'), null);
  assert.equal(youtubeVideoIdFromUrl('https://youtu.be/invalid'), null);
  assert.equal(youtubeWatchUrl('0SjxTiZKW5o'), 'https://www.youtube.com/watch?v=0SjxTiZKW5o');
});

test('uses a server key, sends exact query, omits the music-category filter and reuses results', async (t) => {
  const originalKey = process.env.YOUTUBE_API_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = originalKey;
  });
  delete process.env.YOUTUBE_API_KEY;
  await assert.rejects(searchYouTubeVideos('Round 2 Telugu Dub', true), { code: 'not-configured' });
  process.env.YOUTUBE_API_KEY = 'fixture-key';
  const fetchMock = t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(url.searchParams.get('q'), 'Round 2 Telugu Dub');
    assert.equal(url.searchParams.get('safeSearch'), 'strict');
    assert.equal(url.searchParams.has('videoCategoryId'), false);
    assert.equal(url.searchParams.has('key'), false);
    assert.equal(new Headers(init?.headers).get('X-Goog-Api-Key'), 'fixture-key');
    return Response.json({ items: [item('abcdefghijk', 'Round 2 Telugu Dub')] });
  });
  const [a, b] = await Promise.all([
    searchYouTubeVideos('Round 2 Telugu Dub', true),
    searchYouTubeVideos('Round 2 Telugu Dub', true),
  ]);
  assert.equal(a[0].videoId, 'abcdefghijk');
  assert.deepEqual(a, b);
  assert.deepEqual(await searchYouTubeVideos('Round 2 Telugu Dub', true), a);
  assert.equal(fetchMock.mock.callCount(), 1);
});
