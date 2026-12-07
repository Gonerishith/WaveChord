# WaveChord Firestore Security Specification

## 1. Data Invariants

1. **Strict Owner Isolation (PII Protection):** Every document under `/users/{userId}` and its subcollections (`playlists`, `likedTracks`, `savedAlbums`, `favoriteArtists`, `history`) contains private user data or PII (`email`) and may only be read, listed, created, updated, or deleted by the authenticated owner (`request.auth.uid == userId`).
2. **Verified Identity Enforcement:** All Firestore write operations require an authenticated user whose email is verified (`request.auth.token.email_verified == true`).
3. **Master Gate Relational Integrity:** Subcollection writes under `/users/{userId}/{subcollection}/{docId}` verify that the parent `/users/{userId}` document exists (`exists(/databases/$(database)/documents/users/$(userId))`).
4. **Immutable Ownership & Temporal Integrity:** `ownerId` and `createdAt` (or `addedAt`/`savedAt`/`playedAt`) cannot be forged or mutated after creation. Creation timestamps must equal `request.time`, and update timestamps (`updatedAt`) must equal `request.time`.
5. **Path Variable Hardening & Strict Keys:** Every single-document ID (`userId`, `playlistId`, `trackId`, `albumId`, `artistId`, `historyId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters. All create/update payloads enforce strict key allowlists (`hasAll`/`hasOnly` and `affectedKeys().hasOnly(...)`) plus bounded string and array sizes.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)

1. **Identity Spoofing on Profile Create:** User `alice` creates `/users/alice` with `ownerId: "bob"`.
2. **Cross-User PII Read:** User `bob` attempts `get` on `/users/alice`.
3. **Unverified Email Write:** User `alice` with `email_verified: false` attempts to create `/users/alice`.
4. **Shadow Field Injection on Profile:** User `alice` creates `/users/alice` with extra ghost field `isAdmin: true`.
5. **Immutable Timestamp Tampering:** User `alice` updates `/users/alice` attempting to alter `createdAt`.
6. **Client-Forged Timestamp:** User `alice` creates `/users/alice/playlists/pl1` with a backdated `createdAt` not equal to `request.time`.
7. **Orphaned Subcollection Record:** User `charlie` (with no `/users/charlie` doc) creates `/users/charlie/playlists/pl1`.
8. **Path ID Poisoning:** User `alice` creates `/users/alice/playlists/invalid$id..with..spaces`.
9. **Oversized String DoW Attack:** User `alice` creates `/users/alice/playlists/pl1` with a 5,000-character `name`.
10. **Unbounded Array Injection:** User `alice` creates `/users/alice/playlists/pl1` with 150 entries in `trackIds` (exceeds max 100).
11. **Value Poisoning on Allowed Update Field:** User `alice` updates `/users/alice` setting `crossfadeSeconds: "not-a-number"`.
12. **Unauthorized Cross-User List Scraping:** User `bob` lists `/users/alice/likedTracks`.
