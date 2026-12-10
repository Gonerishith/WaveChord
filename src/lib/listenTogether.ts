import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
const SIX_CHAR_CODE_REGEX = /^[A-Z0-9]{6}$/;
const LEGACY_WC_CODE_REGEX = /^WC-[A-Z0-9]{6}$/;

export const MAX_PARTY_PARTICIPANTS = 25;
export const SESSION_EXPIRY_MS = 12 * 60 * 60 * 1000;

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

/**
 * Extracts a party code from either a raw code ("7K9P2M" / "WC-7K9P2M")
 * or a full invitation URL ("https://.../?join=7K9P2M").
 */
export function extractInviteCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('join=') || trimmed.includes('code=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://wavechord.invalid/${trimmed.replace(/^\/+/, '')}`);
      const param =
        parsed.searchParams.get('join') ||
        parsed.searchParams.get('code') ||
        parsed.searchParams.get('party') ||
        parsed.searchParams.get('invite') ||
        parsed.searchParams.get('session');
      if (param) {
        return normalizeSessionCode(param);
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (last) return normalizeSessionCode(last);
    } catch {
      // Fall back to direct normalization below
    }
  }
  return normalizeSessionCode(trimmed);
}

export function isValidInviteCode(code: string): boolean {
  const normalized = normalizeSessionCode(code);
  return SESSION_CODE_REGEX.test(normalized) && (SIX_CHAR_CODE_REGEX.test(normalized) || LEGACY_WC_CODE_REGEX.test(normalized) || normalized.length >= 6);
}

export function isSixCharInviteCode(code: string): boolean {
  const normalized = normalizeSessionCode(code);
  return SIX_CHAR_CODE_REGEX.test(normalized) || LEGACY_WC_CODE_REGEX.test(normalized);
}

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function isDisallowedInviteOrigin(rawOrigin: string): boolean {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.includes('bitchord')
    );
  } catch {
    return true;
  }
}

export function resolveInviteBaseUrl(configuredOrigin?: string | null): string | null {
  const candidates: (string | undefined | null)[] = [
    configuredOrigin,
    import.meta.env.VITE_PUBLIC_APP_URL as string | undefined,
    import.meta.env.VITE_APP_URL as string | undefined,
    typeof window !== 'undefined' ? window.location.origin : undefined,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate.trim());
      if (!isDisallowedInviteOrigin(parsed.origin)) {
        return parsed.origin.replace(/\/+$/, '');
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function buildListenTogetherInviteUrl(
  sessionCode: string,
  configuredOrigin?: string | null
): string | null {
  const cleanCode = normalizeSessionCode(sessionCode);
  if (!cleanCode) return null;
  const baseUrl = resolveInviteBaseUrl(configuredOrigin);
  if (!baseUrl) return null;
  return `${baseUrl}/?join=${encodeURIComponent(cleanCode)}`;
}

export function buildListenTogetherShareMessage(sessionCode: string, inviteUrl: string): string {
  return `Join my listening party on WaveChord!\nParty code: ${sessionCode}\n${inviteUrl}`;
}

export interface ParsedLocationInvite {
  openListenTogether: boolean;
  code: string | null;
}

export function parseListenTogetherInviteFromLocation(href?: string): ParsedLocationInvite {
  if (typeof window === 'undefined' && !href) {
    return { openListenTogether: false, code: null };
  }
  try {
    const url = new URL(href || window.location.href);
    const rawCode =
      url.searchParams.get('join') ||
      url.searchParams.get('code') ||
      url.searchParams.get('party') ||
      url.searchParams.get('invite') ||
      url.searchParams.get('session') ||
      '';
    const pathLower = url.pathname.toLowerCase();
    const pathSegments = url.pathname.split('/').filter(Boolean);

    let extracted = rawCode ? normalizeSessionCode(rawCode) : '';
    let isPartyRoute =
      Boolean(rawCode) ||
      url.searchParams.get('listenTogether') === 'join' ||
      pathLower.startsWith('/listen-together') ||
      pathLower.startsWith('/party') ||
      pathLower.startsWith('/join');

    if (!extracted && pathSegments.length >= 2) {
      const head = pathSegments[0].toLowerCase();
      if (head === 'party' || head === 'join' || head === 'listen-together') {
        extracted = normalizeSessionCode(pathSegments[1]);
        isPartyRoute = true;
      }
    }

    return {
      openListenTogether: isPartyRoute,
      code: extracted || null,
    };
  } catch {
    return { openListenTogether: false, code: null };
  }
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

async function fetchSessionDocWithFallback(rawCode: string) {
  const database = db!;
  const normalized = normalizeSessionCode(rawCode);
  const candidates = [normalized];
  if (SIX_CHAR_CODE_REGEX.test(normalized)) {
    candidates.push(`WC-${normalized}`);
  } else if (LEGACY_WC_CODE_REGEX.test(normalized)) {
    candidates.push(normalized.slice(3));
  }

  for (const candidate of candidates) {
    if (!SESSION_CODE_REGEX.test(candidate)) continue;
    const ref = doc(database, 'listenTogetherSessions', candidate);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { code: candidate, snap };
    }
  }
  return { code: normalized, snap: null };
}

export interface ListenTogetherInspectionResult {
  valid: boolean;
  sessionCode: string;
  hostName?: string;
  participantCount?: number;
  maxParticipants: number;
  alreadyJoined?: boolean;
  requiresAuth?: boolean;
  error?: string;
}

export async function inspectListenTogetherSession(
  user: User | null,
  rawCode: string
): Promise<ListenTogetherInspectionResult> {
  const code = extractInviteCodeFromInput(rawCode);
  if (!isSixCharInviteCode(code)) {
    return {
      valid: false,
      sessionCode: code,
      maxParticipants: MAX_PARTY_PARTICIPANTS,
      error: 'Enter a valid 6-character party code (for example 7K9P2M).',
    };
  }

  if (!isFirebaseConfigured || !db) {
    return {
      valid: false,
      sessionCode: code,
      maxParticipants: MAX_PARTY_PARTICIPANTS,
      error: 'Cloud session sync is not configured in this build.',
    };
  }

  if (!user || !user.emailVerified) {
    return {
      valid: false,
      sessionCode: code,
      maxParticipants: MAX_PARTY_PARTICIPANTS,
      requiresAuth: true,
    };
  }

  const database = db;
  try {
    const resolved = await fetchSessionDocWithFallback(code);
    if (!resolved.snap) {
      return {
        valid: false,
        sessionCode: code,
        maxParticipants: MAX_PARTY_PARTICIPANTS,
        error: `No listening party found for code "${code}".`,
      };
    }

    const raw = resolved.snap.data();
    const resolvedCode = resolved.code;

    if (raw.status !== 'active') {
      return {
        valid: false,
        sessionCode: resolvedCode,
        hostName: String(raw.hostName || 'Host'),
        maxParticipants: MAX_PARTY_PARTICIPANTS,
        error: 'This listening party has already ended.',
      };
    }

    const updatedMs = toEpochMs(raw.updatedAt) ?? toEpochMs(raw.createdAt);
    if (updatedMs && Date.now() - updatedMs > SESSION_EXPIRY_MS) {
      return {
        valid: false,
        sessionCode: resolvedCode,
        hostName: String(raw.hostName || 'Host'),
        maxParticipants: MAX_PARTY_PARTICIPANTS,
        error: 'This invitation has expired.',
      };
    }

    const uid = sanitizeFirestoreId(user.uid);
    const participantsSnap = await getDocs(
      query(
        collection(database, 'listenTogetherSessions', resolvedCode, 'participants'),
        where('sessionCode', '==', resolvedCode),
        limit(MAX_PARTY_PARTICIPANTS + 1)
      )
    );
    const participantCount = participantsSnap.size;
    const alreadyJoined =
      raw.hostId === uid || participantsSnap.docs.some((d) => d.id === uid);

    if (!alreadyJoined && participantCount >= MAX_PARTY_PARTICIPANTS) {
      return {
        valid: false,
        sessionCode: resolvedCode,
        hostName: String(raw.hostName || 'Host'),
        participantCount,
        maxParticipants: MAX_PARTY_PARTICIPANTS,
        error: `This listening party is full (max ${MAX_PARTY_PARTICIPANTS} listeners).`,
      };
    }

    return {
      valid: true,
      sessionCode: resolvedCode,
      hostName: String(raw.hostName || 'Host'),
      participantCount,
      maxParticipants: MAX_PARTY_PARTICIPANTS,
      alreadyJoined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `listenTogetherSessions/${code}`);
    return {
      valid: false,
      sessionCode: code,
      maxParticipants: MAX_PARTY_PARTICIPANTS,
      error: 'Unable to validate invitation right now. Check your connection.',
    };
  }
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
  for (let attempt = 0; attempt < 5; attempt++) {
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
  const inputCode = extractInviteCodeFromInput(rawCode);
  if (!isSixCharInviteCode(inputCode)) {
    throw new Error('Enter a valid 6-character party code (for example 7K9P2M).');
  }

  let resolved;
  try {
    resolved = await fetchSessionDocWithFallback(inputCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `listenTogetherSessions/${inputCode}`);
    throw new Error('Unable to reach session server. Check your connection.');
  }

  if (!resolved.snap) {
    throw new Error(`No listening party found for code "${inputCode}".`);
  }

  const code = resolved.code;
  const sessionPath = `listenTogetherSessions/${code}`;
  const raw = resolved.snap.data();

  if (raw.status !== 'active') {
    throw new Error('This listening party has already ended.');
  }

  const updatedMs = toEpochMs(raw.updatedAt) ?? toEpochMs(raw.createdAt);
  if (updatedMs && Date.now() - updatedMs > SESSION_EXPIRY_MS) {
    throw new Error('This invitation has expired.');
  }

  const uid = sanitizeFirestoreId(user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Listener').slice(0, 120);
  const participantPath = `${sessionPath}/participants/${uid}`;
  const participantRef = doc(database, 'listenTogetherSessions', code, 'participants', uid);
  const isHost = raw.hostId === uid;

  try {
    const existingPart = await getDoc(participantRef);
    if (!existingPart.exists() && !isHost) {
      const participantsSnap = await getDocs(
        query(
          collection(database, 'listenTogetherSessions', code, 'participants'),
          where('sessionCode', '==', code),
          limit(MAX_PARTY_PARTICIPANTS + 1)
        )
      );
      if (participantsSnap.size >= MAX_PARTY_PARTICIPANTS) {
        throw new Error(`This listening party is full (max ${MAX_PARTY_PARTICIPANTS} listeners).`);
      }
    }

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
    if (error instanceof Error && error.message.includes('is full')) {
      throw error;
    }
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
    limit(MAX_PARTY_PARTICIPANTS)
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
