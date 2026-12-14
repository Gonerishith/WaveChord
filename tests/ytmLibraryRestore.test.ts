import assert from 'node:assert/strict';
import { encryptSessionRecordToCookieValue, readSessionRecordFromCookie } from '../server/innertube.ts';
import type { Request } from 'express';

async function runLibraryRestoreTest() {
  console.log('Running YouTube Music Library & Playlist Session Cookie Restore Test...');

  process.env.WAVECHORD_CREDENTIALS_ENCRYPTION_KEY = 'test_encryption_secret_key_32bytes_minimum';
  const uid = 'firebase_library_user_777';

  const sessionRecord = {
    credentials: {
      access_token: 'ya29.library_mock_token_xyz',
      refresh_token: '1//library_mock_refresh_abc',
      expiry_date: String(Date.now() + 3600000),
    },
    savedAt: Date.now(),
  };

  const cookieVal = encryptSessionRecordToCookieValue(uid, sessionRecord);
  assert.ok(cookieVal);

  const mockReq = {
    headers: {
      cookie: `wc_innertube_session_${uid}=${encodeURIComponent(cookieVal!)}`,
    },
    get(name: string) {
      if (name.toLowerCase() === 'cookie') return this.headers.cookie;
      return undefined;
    },
  } as unknown as Request;

  const restored = readSessionRecordFromCookie(mockReq, uid);
  assert.ok(restored, 'Should restore session record from cookie for authenticated library request');
  assert.equal(restored?.credentials?.access_token, sessionRecord.credentials.access_token);

  console.log('All YouTube Music Library Session Cookie Restore Tests Passed Successfully!');
}

runLibraryRestoreTest().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
