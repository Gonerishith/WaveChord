import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  ListenTogetherParticipantData,
  ListenTogetherPlaybackState,
  ListenTogetherSessionData,
  Track,
} from '../types/music';
import { db, handleFirestoreError, isFirebaseConfigured, OperationType } from './firebase';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_CODE_REGEX = /^[A-Z0-9-]{4,16}$/;
const ALLOWED_SYNC_PROVIDERS = new Set([
  'audius',
  'itunes',
  'jamendo',
  'youtube',
  'saavn',
  'spotify',
  'local',
  'webdav',
  'custom',
]);

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

export function normalizeSessionCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 16);
}

export function isValidInviteCode(code: string): boolean {
  return SESSION_CODE_REGEX.test(code);
}

export function generateInviteCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return `WC-${suffix}`;
}

function assertSyncEligible(user: User | null): asserts user is User {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Cloud session sync is not configured in this build.');
  }
  if (!user) {
    throw new Error('Sign in with your account to host or join a Listen Together session.');
  }
  if (!user.emailVerified) {
    throw new Error(
      'Verify your email address (or sign in with Google) to host or join live Listen Together sessions.'
    );
  }
}

function toEpochMs(val: unknown): number | undefined {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return undefined;
}

export function buildSyncPlaybackPayload(
  track: Track | null,
  isPlaying: boolean,
  positionSeconds: number
): ListenTogetherPlaybackState | null {
  if (!track) return null;
  const provider = ALLOWED_SYNC_PROVIDERS.has(track.provider) ? track.provider : 'youtube';
  const payload: ListenTogetherPlaybackState = {
    trackId: String(track.id || `track_${Date.now()}`).slice(0, 160),
    provider,
    title: (track.title || 'Untitled Track').slice(0, 240),
    artist: (track.artist || 'Unknown Artist').slice(0, 200),
    duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
    playbackRef: String(track.playbackRef || track.id || 'catalog').slice(0, 1200),
    isPlaying: Boolean(isPlaying),
    positionSeconds: Math.max(0, Math.min(86400, Number(positionSeconds) || 0)),
    updatedAtMs: Date.now(),
  };
  if (track.album) {
    payload.album = track.album.slice(0, 200);
  }
  if (track.artwork) {
    payload.artwork = track.artwork.slice(0, 1000);
  }
  if (track.videoId) {
    payload.videoId = track.videoId.slice(0, 64);
  }
  return payload;
}

export function isRemotePlaybackCompatible(playback: ListenTogetherPlaybackState | null): boolean {
  if (!playback) return true;
  return playback.provider !== 'local' && playback.provider !== 'webdav';
}

export function playbackStateToTrack(playback: ListenTogetherPlaybackState): Track {
  return {
    id: playback.trackId,
    provider: playback.provider as Track['provider'],
    title: playback.title,
    artist: playback.artist,
    album: playback.album || '',
    artwork: playback.artwork || '',
    duration: playback.duration,
    playbackRef: playback.playbackRef,
    videoId: playback.videoId,
    isDownloadable: false,
    capabilities: {
      audioOnly: playback.provider !== 'youtube',
      requiresVisibleVideo: playback.provider === 'youtube',
      supportsEqualizer: playback.provider !== 'youtube',
      supportsVisualizer: playback.provider !== 'youtube',
      supportsCrossfade: playback.provider !== 'youtube',
      supportsPlaybackSpeed: true,
      supportsOfflineDownload: false,
      isPreviewOnly: playback.provider === 'itunes',
      qualityLabel: playback.provider === 'spotify' ? 'Spotify Sync' : 'Session Sync',
    },
  };
}

export async function createListenTogetherSession(
  user: User | null,
  initialPlayback: ListenTogetherPlaybackState | null
): Promise<ListenTogetherSessionData> {
  assertSyncEligible(user);
  const database = db!;
  const uid = sanitizeFirestoreId(user.uid);
  const hostName = (user.displayName || user.email?.split('@')[0] || 'Host').slice(0, 120);

  let chosenCode = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = generateInviteCode();
    const snap = await getDoc(doc(database, 'listenTogetherSessions', candidate));
    if (!snap.exists()) {
      chosenCode = candidate;
      break;
    }
  }
  if (!chosenCode) {
    chosenCode = generateInviteCode();
  }

  const sessionPath = `listenTogetherSessions/${chosenCode}`;
  const sessionRef = doc(database, 'listenTogetherSessions', chosenCode);

  try {
    await setDoc(sessionRef, {
      sessionCode: chosenCode,
      hostId: uid,
      hostName,
      status: 'active',
      playback: initialPlayback,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const participantRef = doc(database, 'listenTogetherSessions', chosenCode, 'participants', uid);
    await setDoc(participantRef, {
      participantId: uid,
      sessionCode: chosenCode,
      displayName: hostName,
      photoURL: (user.photoURL || '').slice(0, 1000),
      isHost: true,
      joinedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });

    return {
      sessionCode: chosenCode,
      hostId: uid,
      hostName,
      status: 'active',
      playback: initialPlayback,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sessionPath);
    throw new Error(
      error instanceof Error && error.message.includes('permission')
        ? 'Permission denied starting session. Ensure your account email is verified.'
        : 'Unable to create Listen Together session right now.'
    );
  }
}

export async function joinListenTogetherSession(
  user: User | null,
  rawCode: string
): Promise<ListenTogetherSessionData> {
  assertSyncEligible(user);
  const database = db!;
  const code = normalizeSessionCode(rawCode);
  if (!isValidInviteCode(code)) {
    throw new Error('Enter a valid invitation code (for example WC-7K9P2M).');
  }

  const sessionPath = `listenTogetherSessions/${code}`;
  const sessionRef = doc(database, 'listenTogetherSessions', code);

  let snap;
  try {
    snap = await getDoc(sessionRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sessionPath);
    throw new Error('Unable to reach session server. Check your connection.');
  }

  if (!snap.exists()) {
    throw new Error(`No session found for code "${code}".`);
  }

  const raw = snap.data();
  if (raw.status !== 'active') {
    throw new Error('This Listen Together session has already ended.');
  }

  const uid = sanitizeFirestoreId(user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Listener').slice(0, 120);
  const participantPath = `${sessionPath}/participants/${uid}`;
  const participantRef = doc(database, 'listenTogetherSessions', code, 'participants', uid);
  const isHost = raw.hostId === uid;

  try {
    const existingPart = await getDoc(participantRef);
    if (existingPart.exists()) {
      await updateDoc(participantRef, {
        displayName,
        photoURL: (user.photoURL || '').slice(0, 1000),
        lastActiveAt: serverTimestamp(),
      });
    } else {
      await setDoc(participantRef, {
        participantId: uid,
        sessionCode: code,
        displayName,
        photoURL: (user.photoURL || '').slice(0, 1000),
        isHost,
        joinedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, participantPath);
    throw new Error('Unable to join session participants list.');
  }

  return {
    sessionCode: String(raw.sessionCode || code),
    hostId: String(raw.hostId),
    hostName: String(raw.hostName || 'Host'),
    status: raw.status === 'ended' ? 'ended' : 'active',
    playback: (raw.playback as ListenTogetherPlaybackState | null) || null,
    createdAtMs: toEpochMs(raw.createdAt),
    updatedAtMs: toEpochMs(raw.updatedAt),
  };
}

export async function updateSessionPlayback(
  user: User | null,
  sessionCode: string,
  playback: ListenTogetherPlaybackState | null
): Promise<void> {
  if (!db || !user || !user.emailVerified) return;
  const code = normalizeSessionCode(sessionCode);
  if (!isValidInviteCode(code)) return;
  const sessionPath = `listenTogetherSessions/${code}`;
  try {
    await updateDoc(doc(db, 'listenTogetherSessions', code), {
      playback,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
  }
}

export async function leaveListenTogetherSession(user: User | null, sessionCode: string): Promise<void> {
  if (!db || !user) return;
  const code = normalizeSessionCode(sessionCode);
  if (!isValidInviteCode(code)) return;
  const uid = sanitizeFirestoreId(user.uid);
  const participantPath = `listenTogetherSessions/${code}/participants/${uid}`;
  try {
    await deleteDoc(doc(db, 'listenTogetherSessions', code, 'participants', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, participantPath);
  }
}

export async function endListenTogetherSession(user: User | null, sessionCode: string): Promise<void> {
  if (!db || !user || !user.emailVerified) return;
  const code = normalizeSessionCode(sessionCode);
  if (!isValidInviteCode(code)) return;
  const sessionPath = `listenTogetherSessions/${code}`;
  try {
    await updateDoc(doc(db, 'listenTogetherSessions', code), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, sessionPath);
    throw new Error('Unable to end Listen Together session.');
  }
}

export function subscribeListenTogetherSession(
  sessionCode: string,
  callbacks: {
    onSession: (session: ListenTogetherSessionData | null) => void;
    onParticipants: (participants: ListenTogetherParticipantData[]) => void;
    onError: (message: string) => void;
  }
): () => void {
  if (!db) {
    callbacks.onError('Cloud session sync is not configured.');
    return () => {};
  }
  const code = normalizeSessionCode(sessionCode);
  if (!isValidInviteCode(code)) {
    return () => {};
  }

  const sessionPath = `listenTogetherSessions/${code}`;
  const sessionRef = doc(db, 'listenTogetherSessions', code);
  const participantsQuery = query(
    collection(db, 'listenTogetherSessions', code, 'participants'),
    where('sessionCode', '==', code),
    limit(25)
  );

  const unsubSession = onSnapshot(
    sessionRef,
    (snap) => {
      if (!snap.exists()) {
        callbacks.onSession(null);
        return;
      }
      const raw = snap.data();
      callbacks.onSession({
        sessionCode: String(raw.sessionCode || code),
        hostId: String(raw.hostId),
        hostName: String(raw.hostName || 'Host'),
        status: raw.status === 'ended' ? 'ended' : 'active',
        playback: (raw.playback as ListenTogetherPlaybackState | null) || null,
        createdAtMs: toEpochMs(raw.createdAt),
        updatedAtMs: toEpochMs(raw.updatedAt),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, sessionPath);
      callbacks.onError('Lost live connection to session.');
    }
  );

  const unsubParticipants = onSnapshot(
    participantsQuery,
    (snap) => {
      const list: ListenTogetherParticipantData[] = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            participantId: String(raw.participantId || d.id),
            sessionCode: String(raw.sessionCode || code),
            displayName: String(raw.displayName || 'Listener'),
            photoURL: typeof raw.photoURL === 'string' && raw.photoURL ? raw.photoURL : undefined,
            isHost: Boolean(raw.isHost),
            joinedAtMs: toEpochMs(raw.joinedAt),
            lastActiveAtMs: toEpochMs(raw.lastActiveAt),
          };
        })
        .sort((a, b) => {
          if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
          return (a.joinedAtMs || 0) - (b.joinedAtMs || 0);
        });
      callbacks.onParticipants(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `${sessionPath}/participants`);
    }
  );

  return () => {
    unsubSession();
    unsubParticipants();
  };
}
