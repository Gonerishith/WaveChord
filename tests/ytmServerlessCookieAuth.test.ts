import assert from 'node:assert/strict';
import { encryptSessionRecordToCookieValue, readSessionRecordFromCookie } from '../server/innertube.ts';
import type { Request } from 'express';

async function runServerlessCookieAuthTest() {
  console.log('Running Vercel Multi-Instance Serverless Cookie Auth Tests...');

  process.env.WAVECHORD_CREDENTIALS_ENCRYPTION_KEY = 'test_encryption_secret_key_32bytes_minimum';
  const uid = 'firebase_user_uid_serverless_999';

  const sampleRecord = {
    credentials: {
      access_token: 'ya29.serverless_token_abc',
      refresh_token: '1//serverless_refresh_token_xyz',
      expiry_date: String(Date.now() + 3600000),
    },
    savedAt: Date.now(),
  };

  // 1. Simulate Server Instance A: encrypts record into cookie value
  const cookieVal = encryptSessionRecordToCookieValue(uid, sampleRecord);
  assert.ok(cookieVal, 'Cookie value should be successfully generated');

  // Simulate incoming HTTP request object for Server Instance B (zero shared memory)
  const mockReqB = {
    headers: {
      cookie: `wc_innertube_session_${uid}=${encodeURIComponent(cookieVal!)}`,
    },
    get(name: string) {
      if (name.toLowerCase() === 'cookie') return this.headers.cookie;
      return undefined;
    },
  } as unknown as Request;

  // 2. Simulate Server Instance B: restores credentials from cookie without any local disk or shared memory
  const restoredRecord = readSessionRecordFromCookie(mockReqB, uid);
  assert.ok(restoredRecord, 'Server Instance B should restore session record from cookie');
  assert.equal(restoredRecord?.credentials?.access_token, sampleRecord.credentials.access_token);
  assert.equal(restoredRecord?.credentials?.refresh_token, sampleRecord.credentials.refresh_token);

  // 3. Cross-user isolation check: wrong UID cookie should fail
  const mockReqWrongUid = {
    headers: {
      cookie: `wc_innertube_session_other_user=${encodeURIComponent(cookieVal!)}`,
    },
    get(name: string) {
      if (name.toLowerCase() === 'cookie') return this.headers.cookie;
      return undefined;
    },
  } as unknown as Request;

  const failedRestoration = readSessionRecordFromCookie(mockReqWrongUid, uid);
  assert.equal(failedRestoration, null, 'Cross-user decryption attempt must return null');

  console.log('All Vercel Multi-Instance Serverless Cookie Auth Tests Passed Successfully!');
}

runServerlessCookieAuthTest().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
