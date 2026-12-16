
import assert from 'node:assert/strict';
import { __resolveTestables, resolvePlaybackAcrossSources } from '../server/audioSources.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

await test('hashResolveKey includes identity/mode/quality/order/disabled (public-safe)', () => {
  const base: any = { title:'Song', artist:'Artist', duration:200, preferredQuality:'high', sourceOrder:['saavn'], disabledSources:[], mode:'playback' };
  const k1 = __resolveTestables.hashResolveKey(base);
  assert.equal(k1, __resolveTestables.hashResolveKey({ ...base }));
  assert.notEqual(k1, __resolveTestables.hashResolveKey({ ...base, preferredQuality:'lossless' }));
  assert.notEqual(k1, __resolveTestables.hashResolveKey({ ...base, sourceOrder:['jamendo','saavn'] }));
  assert.notEqual(k1, __resolveTestables.hashResolveKey({ ...base, mode:'youtube-fallback' }));
  assert.notEqual(k1, __resolveTestables.hashResolveKey({ ...base, disabledSources:['saavn'] }));
  assert.notEqual(k1, __resolveTestables.hashResolveKey({ ...base, title:'Other' }));
});

await test('isCacheableResolvePayload: allows definitive no-match, blocks transient failures and expiring full-audio URLs', () => {
  assert.equal(__resolveTestables.isCacheableResolvePayload({ resolved:false, sourceType:'unavailable', track:null, attempts:[], reason:'No enabled audio source has a verified recording for this track.' } as any), true);
  assert.equal(__resolveTestables.isCacheableResolvePayload({ resolved:false, sourceType:'unavailable', track:null, attempts:[], reason:'Service temporarily unavailable timeout' } as any), false);
  assert.equal(__resolveTestables.isCacheableResolvePayload({ resolved:false, sourceType:'unavailable', track:null, attempts:[], reason:'Network auth credential error' } as any), false);
  // Full-audio results may contain expiring stream URLs -> must not be cached.
  assert.equal(__resolveTestables.isCacheableResolvePayload({ resolved:true, sourceType:'full-audio', sourceId:'saavn', track:{id:'x'} as any, attempts:[] } as any), false);
  // Official YT metadata (videoId only) can be cached.
  assert.equal(__resolveTestables.isCacheableResolvePayload({ resolved:true, sourceType:'official-video', sourceId:'youtube_music', track:{id:'ytm_x'} as any, attempts:[] } as any), true);
});

await test('definitive no-match is cached (public builtin-only request)', async () => {
  __resolveTestables._clearResolveCacheForTests();
  const reqBody:any = {
    title:'No Match Song', artist:'Nobody', duration:200, preferredQuality:'high',
    sourceOrder:[], disabledSources:['saavn','audius','jamendo','youtube_music'],
    customAddons:[], webdavSources:[], smbSources:[],
  };
  const r1 = await resolvePlaybackAcrossSources(reqBody);
  assert.equal(r1.resolved, false);
  assert.equal(__resolveTestables._resolveCacheSize(), 1);
  const r2 = await resolvePlaybackAcrossSources(reqBody);
  assert.equal(r2.resolved, false);
  assert.equal(__resolveTestables._resolveCacheSize(), 1);
});

await test('different public request key does not reuse cache', async () => {
  __resolveTestables._clearResolveCacheForTests();
  const base:any = { title:'Song A', artist:'Artist A', duration:200, preferredQuality:'high', sourceOrder:[], disabledSources:['saavn','audius','jamendo','youtube_music'], customAddons:[] };
  await resolvePlaybackAcrossSources(base);
  await resolvePlaybackAcrossSources({ ...base, title:'Song B' });
  assert.equal(__resolveTestables._resolveCacheSize(), 2);
});

await test('private/credentialed requests bypass shared cache and dedupe', async () => {
  __resolveTestables._clearResolveCacheForTests();
  const reqBody:any = {
    title:'Private Song', artist:'Someone', duration:200, preferredQuality:'high',
    sourceOrder:[], disabledSources:['saavn','audius','jamendo','youtube_music'],
    customAddons:[{ id:'addon_secret', name:'Secret', type:'custom-api', baseUrl:'https://private.example.com', enabled:true, authToken:'SECRET_TOKEN' }],
  };
  const r1 = await resolvePlaybackAcrossSources(reqBody);
  assert.equal(r1.resolved, false);
  // Must not store in shared cache.
  assert.equal(__resolveTestables._resolveCacheSize(), 0);
  const r2 = await resolvePlaybackAcrossSources(reqBody);
  assert.equal(r2.resolved, false);
  assert.equal(__resolveTestables._resolveCacheSize(), 0);
});

await test('requests with sourceConfigs bypass shared cache (account-scoped settings)', async () => {
  __resolveTestables._clearResolveCacheForTests();
  const reqBody:any = {
    title:'Cfg Song', artist:'Someone', duration:200, preferredQuality:'high',
    sourceOrder:[], disabledSources:['saavn','audius','jamendo','youtube_music'],
    sourceConfigs: { saavn: { region: 'IN' } },
  };
  const r1 = await resolvePlaybackAcrossSources(reqBody);
  assert.equal(r1.resolved, false);
  assert.equal(__resolveTestables._resolveCacheSize(), 0);
});

console.log(`\nPassed: ${passed}`);
