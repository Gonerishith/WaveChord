import assert from 'node:assert/strict';
import { assertValidAccountUid, isValidAccountUid } from '../server/credentialVault.ts';
import { deriveAes256Key, encryptSecretPayload, decryptSecretPayload } from '../server/netSecurity.ts';

async function runTests() {
  console.log('Running YouTube Music Authentication Lifecycle & Isolation Tests...');

  // 1. UID Validation & Isolation
  const uidA = 'user_firebase_uid_abc123';
  const uidB = 'user_firebase_uid_xyz789';

  assert.equal(isValidAccountUid(uidA), true);
  assert.equal(isValidAccountUid('default'), false); // Reserved key rejected
  assert.equal(isValidAccountUid(''), false);

  assert.throws(() => assertValidAccountUid('malicious_uid!@#'), /Invalid or unauthorized account UID/);

  // 2. Cryptographic Envelope & User-Bound AAD Isolation
  const secretKey = deriveAes256Key('test_encryption_secret_key_32bytes_minimum', 'wavechord-vault-v1');
  const credentialPayload = JSON.stringify({
    access_token: 'ya29.mock_access_token_12345',
    refresh_token: '1//mock_refresh_token_67890',
    expiry_date: String(Date.now() + 3600000),
  });

  const aadA = `wavechord:ytm-vault:v2:${uidA}`;
  const aadB = `wavechord:ytm-vault:v2:${uidB}`;

  const envelopeA = encryptSecretPayload(credentialPayload, secretKey, aadA);

  // Decrypting with correct UID AAD succeeds
  const decryptedA = decryptSecretPayload(envelopeA, secretKey, aadA);
  assert.equal(decryptedA, credentialPayload);

  // Decrypting with incorrect UID B AAD fails (Cross-user isolation security test)
  assert.throws(() => {
    decryptSecretPayload(envelopeA, secretKey, aadB);
  });

  console.log('All YouTube Music Authentication Lifecycle & Isolation Tests Passed Successfully!');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
