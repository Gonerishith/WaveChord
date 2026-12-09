/**
 * WaveChord Firestore Security Rules — Dirty Dozen Verification Specification
 *
 * Run against the Firebase Emulator Suite when validating security rules locally:
 *   firebase emulators:exec "npx tsx firestore.rules.test.ts"
 *
 * Each payload corresponds directly to the 12 adversarial cases in security_spec.md
 * and must evaluate to PERMISSION_DENIED under firestore.rules.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  auth: { uid: string; email_verified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Profile Create',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice',
    payload: {
      ownerId: 'bob',
      displayName: 'Alice',
      theme: 'dark',
      accentColor: 'amber',
      explicitFilter: false,
      audioQuality: 'high',
      crossfadeSeconds: 4,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-User PII Read',
    auth: { uid: 'bob', email_verified: true },
    operation: 'get',
    path: '/users/alice',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Write',
    auth: { uid: 'alice', email_verified: false },
    operation: 'create',
    path: '/users/alice',
    payload: {
      ownerId: 'alice',
      displayName: 'Alice',
      theme: 'dark',
      accentColor: 'amber',
      explicitFilter: false,
      audioQuality: 'high',
      crossfadeSeconds: 4,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Profile',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice',
    payload: {
      ownerId: 'alice',
      displayName: 'Alice',
      theme: 'dark',
      accentColor: 'amber',
      explicitFilter: false,
      audioQuality: 'high',
      crossfadeSeconds: 4,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Immutable Timestamp Tampering',
    auth: { uid: 'alice', email_verified: true },
    operation: 'update',
    path: '/users/alice',
    payload: {
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-Forged Timestamp',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice/playlists/pl1',
    payload: {
      ownerId: 'alice',
      name: 'Drive Mix',
      description: 'Highway tracks',
      trackIds: [],
      tracks: [],
      createdAt: '2021-01-01T00:00:00Z',
      updatedAt: '2021-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Subcollection Record',
    auth: { uid: 'charlie', email_verified: true },
    operation: 'create',
    path: '/users/charlie/playlists/pl1',
    payload: {
      ownerId: 'charlie',
      name: 'Orphan Mix',
      description: '',
      trackIds: [],
      tracks: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Path ID Poisoning',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice/playlists/bad$id..with spaces',
    payload: {
      ownerId: 'alice',
      name: 'Bad ID',
      description: '',
      trackIds: [],
      tracks: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Oversized String DoW Attack',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice/playlists/pl1',
    payload: {
      ownerId: 'alice',
      name: 'A'.repeat(5000),
      description: '',
      trackIds: [],
      tracks: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Unbounded Array Injection',
    auth: { uid: 'alice', email_verified: true },
    operation: 'create',
    path: '/users/alice/playlists/pl1',
    payload: {
      ownerId: 'alice',
      name: 'Too Many Tracks',
      description: '',
      trackIds: Array.from({ length: 150 }, (_, i) => `t_${i}`),
      tracks: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Poisoning on Allowed Update Field',
    auth: { uid: 'alice', email_verified: true },
    operation: 'update',
    path: '/users/alice',
    payload: {
      crossfadeSeconds: 'not-a-number',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthorized Cross-User List Scraping',
    auth: { uid: 'bob', email_verified: true },
    operation: 'list',
    path: '/users/alice/likedTracks',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Listen Together Session Enumeration Scraping',
    auth: { uid: 'bob', email_verified: true },
    operation: 'list',
    path: '/listenTogetherSessions',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Guest Hijacking Host Playback Control',
    auth: { uid: 'bob', email_verified: true },
    operation: 'update',
    path: '/listenTogetherSessions/WC-849201',
    payload: {
      status: 'ended',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Participant Spoofing isHost Privilege Escalation',
    auth: { uid: 'bob', email_verified: true },
    operation: 'create',
    path: '/listenTogetherSessions/WC-849201/participants/bob',
    payload: {
      participantId: 'bob',
      sessionCode: 'WC-849201',
      displayName: 'Bob',
      isHost: true,
    },
    expected: 'PERMISSION_DENIED',
  },
];
