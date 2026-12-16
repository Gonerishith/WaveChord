import assert from 'node:assert/strict';

async function runTests() {
  console.log('Running Firebase auth owner-key isolation tests...');

  const originalProjectId = process.env.FIREBASE_PROJECT_ID;
  const originalAdditional = process.env.FIREBASE_ADDITIONAL_PROJECT_IDS;
  const originalProjectIds = process.env.FIREBASE_PROJECT_IDS;

  try {
    process.env.FIREBASE_PROJECT_ID = 'tuned-passkey-kmbw7';
    process.env.FIREBASE_ADDITIONAL_PROJECT_IDS = 'wavechord-2ae8a';
    delete process.env.FIREBASE_PROJECT_IDS;

    const auth = await import('../server/firebaseAuth.ts');
    auth.__resetFirebaseAuthCachesForTests();

    const vault = await import('../server/credentialVault.ts');

    // Existing website owner-key compatibility (primary project stays legacy raw UID)
    const legacyUid = 'firebase_uid_abc123';
    assert.equal(auth.buildOwnerKey('tuned-passkey-kmbw7', legacyUid), legacyUid);

    // Same UID from two trusted Firebase projects must map to different storage keys.
    const sameUid = 'same_firebase_uid_12345';
    const primaryKey = auth.buildOwnerKey('tuned-passkey-kmbw7', sameUid);
    const androidKey = auth.buildOwnerKey('wavechord-2ae8a', sameUid);
    assert.equal(primaryKey, sameUid);
    assert.notEqual(primaryKey, androidKey);
    assert.equal(androidKey, 'wcpk.v1.wavechord-2ae8a.same_firebase_uid_12345');
    assert.equal(vault.isValidAccountUid(primaryKey), true);
    assert.equal(vault.isValidAccountUid(androidKey), true);
    assert.equal(auth.buildOwnerKey('wavechord-2ae8a', sameUid), androidKey);

    // Different project IDs never collide for the same UID.
    const otherProjectKey = auth.buildOwnerKey('other-project-123', sameUid);
    assert.notEqual(otherProjectKey, androidKey);
    assert.notEqual(otherProjectKey, primaryKey);

    // Legacy raw UID matching an additional project's namespaced key shape is collision-safe by design:
    // namespaced keys contain '.' which is outside legacy UID charset, so a real legacy raw UID cannot
    // equal a namespaced key, and buildOwnerKey rejects namespaced-shaped input as a raw UID.
    const namespacedShape = 'wcpk.v1.wavechord-2ae8a.same_firebase_uid_12345';
    assert.equal(vault.isValidAccountUid(namespacedShape), true); // valid namespaced owner key format
    assert.equal(vault.isValidAccountUid('same_firebase_uid_12345'), true);
    assert.throws(() => auth.buildOwnerKey('tuned-passkey-kmbw7', namespacedShape), /Invalid or unauthorized account UID/);
    assert.throws(() => auth.buildOwnerKey('wavechord-2ae8a', namespacedShape), /Invalid or unauthorized account UID/);

    // Primary project never emits namespaced keys.
    assert.equal(auth.buildOwnerKey('tuned-passkey-kmbw7', 'same_firebase_uid_12345'), 'same_firebase_uid_12345');

    // Invalid owner keys / UIDs are rejected.
    assert.equal(vault.isValidAccountUid(''), false);
    assert.equal(vault.isValidAccountUid('default'), false);
    assert.equal(vault.isValidAccountUid('bad/uid'), false);
    assert.equal(vault.isValidAccountUid('wcpk.v1.wavechord-2ae8a.bad/uid'), false);
    assert.equal(vault.isValidAccountUid('wcpk.v1.wavechord-2ae8a.'), false);
    assert.equal(vault.isValidAccountUid('wcpk.v1..same_firebase_uid_12345'), false);
    assert.throws(() => auth.buildOwnerKey('wavechord-2ae8a', 'bad/uid'), /Invalid or unauthorized account UID/);
    assert.throws(() => auth.buildOwnerKey('', 'same_firebase_uid_12345'), /Invalid Firebase project ID/);

    // Middleware should attach project-aware owner key for additional project tokens.
    const { requireFirebaseAuth } = auth.createFirebaseAuthMiddleware(async () => ({
      uid: sameUid,
      projectId: 'wavechord-2ae8a',
      email: null,
      emailVerified: false,
      name: null,
      picture: null,
    }));
    const req = { get: (name: string) => (name.toLowerCase() === 'authorization' ? 'Bearer test-token-1234567890' : undefined) } as any;
    const res = { setHeader() {}, status() { return this; }, json() {} } as any;
    let nextCalled = false;
    await requireFirebaseAuth(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(req.verifiedFirebaseUid, sameUid);
    assert.equal(req.verifiedFirebaseProjectId, 'wavechord-2ae8a');
    assert.equal(req.verifiedUid, androidKey);

    // Primary-project middleware mapping preserves legacy raw UID.
    const { requireFirebaseAuth: requirePrimary } = auth.createFirebaseAuthMiddleware(async () => ({
      uid: sameUid,
      projectId: 'tuned-passkey-kmbw7',
      email: null,
      emailVerified: false,
      name: null,
      picture: null,
    }));
    const req2 = { get: (name: string) => (name.toLowerCase() === 'authorization' ? 'Bearer test-token-1234567890' : undefined) } as any;
    const res2 = { setHeader() {}, status() { return this; }, json() {} } as any;
    let next2 = false;
    await requirePrimary(req2, res2, () => { next2 = true; });
    assert.equal(next2, true);
    assert.equal(req2.verifiedUid, sameUid);

    // Invalid and untrusted tokens are rejected by verifier.
    await assert.rejects(() => auth.verifyFirebaseIdToken(''), /Malformed Firebase ID token|auth\/argument-error/);
    await assert.rejects(() => auth.verifyFirebaseIdToken('not-a-jwt'), /Malformed Firebase ID token|auth\/argument-error/);
    await assert.rejects(
      () => auth.verifyFirebaseIdToken('eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJmYWtlIiwiYXVkIjoidW50cnVzdGVkIn0.sig'),
      /Firebase ID token|auth\/argument-error|Decoding Firebase ID token failed/
    );

    // Middleware rejects missing / malformed / untrusted tokens.
    const { requireFirebaseAuth: strictAuth } = auth.createFirebaseAuthMiddleware(async () => {
      const err = new Error('Firebase ID token is not from an allowed project.') as Error & { code?: string };
      err.code = 'auth/invalid-id-token';
      throw err;
    });
    const mkRes = () => {
      const r: any = { headers: {}, statusCode: 0, body: null };
      r.setHeader = (k: string, v: string) => { r.headers[k] = v; };
      r.status = (c: number) => { r.statusCode = c; return r; };
      r.json = (b: unknown) => { r.body = b; return r; };
      return r;
    };
    const noAuthReq = { get: (_name: string) => undefined } as any;
    const noAuthRes = mkRes();
    let noAuthNext = false;
    await strictAuth(noAuthReq, noAuthRes, () => { noAuthNext = true; });
    assert.equal(noAuthNext, false);
    assert.equal(noAuthRes.statusCode, 401);

    const badReq = { get: (name: string) => (name.toLowerCase() === 'authorization' ? 'Bearer bad-token-1234567890' : undefined) } as any;
    const badRes = mkRes();
    let badNext = false;
    await strictAuth(badReq, badRes, () => { badNext = true; });
    assert.equal(badNext, false);
    assert.equal(badRes.statusCode, 401);

    console.log('Firebase auth owner-key isolation tests passed.');
  } finally {
    if (originalProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = originalProjectId;
    if (originalAdditional === undefined) delete process.env.FIREBASE_ADDITIONAL_PROJECT_IDS;
    else process.env.FIREBASE_ADDITIONAL_PROJECT_IDS = originalAdditional;
    if (originalProjectIds === undefined) delete process.env.FIREBASE_PROJECT_IDS;
    else process.env.FIREBASE_PROJECT_IDS = originalProjectIds;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
