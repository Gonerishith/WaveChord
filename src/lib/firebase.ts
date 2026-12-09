import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AlbumSummary,
  ArtistSummary,
  Playlist,
  Track,
  UserPreferences,
} from '../types/music';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

try {
  if (firebaseConfig?.apiKey && firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id') {
    app = initializeApp(firebaseConfig);
    dbInstance = firebaseConfig.firestoreDatabaseId
      ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
    authInstance = getAuth(app);
  }
} catch (err) {
  console.warn('Firebase initialization skipped (running in offline/guest mode):', err);
}

export const db = dbInstance;
export const auth = authInstance;
export const isFirebaseConfigured = Boolean(app && dbInstance && authInstance);

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errMessage = error instanceof Error ? error.message : String(error);
  if (errMessage.includes('offline') || errMessage.includes('unavailable') || errMessage.includes('network')) {
    console.warn('Firestore cloud sync deferred (offline or network unavailable):', errMessage);
    return;
  }
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn('Firestore Sync Notice: ', JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

const FIRESTORE_ALLOWED_PROVIDERS = new Set(['audius', 'itunes', 'jamendo', 'youtube', 'saavn', 'local']);

function isFirestoreCompatibleProvider(provider: string | undefined): boolean {
  return Boolean(provider && FIRESTORE_ALLOWED_PROVIDERS.has(provider));
}

export async function signInWithGooglePopup(): Promise<User> {
  if (!auth) throw new Error('Firebase Auth is not configured.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

let ytMusicSecondaryAuth: Auth | null = null;

function getYouTubeMusicAuthInstance(): Auth | null {
  if (ytMusicSecondaryAuth) return ytMusicSecondaryAuth;
  try {
    if (firebaseConfig?.apiKey && firebaseConfig?.projectId && firebaseConfig.projectId !== 'remixed-project-id') {
      const secondaryApp = initializeApp(firebaseConfig, 'wavechord-ytmusic-oauth');
      ytMusicSecondaryAuth = getAuth(secondaryApp);
    }
  } catch {
    ytMusicSecondaryAuth = auth;
  }
  return ytMusicSecondaryAuth;
}

export async function signInYouTubeMusicWithGooglePopup(): Promise<{
  accessToken: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
}> {
  const ytAuth = getYouTubeMusicAuthInstance();
  if (!ytAuth) {
    throw new Error('Google authorization is not configured in this build.');
  }
  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/youtube.readonly');
  provider.setCustomParameters({
    prompt: 'select_account consent',
    include_granted_scopes: 'true',
  });
  const result = await signInWithPopup(ytAuth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google did not grant an OAuth access token for YouTube.');
  }
  return {
    accessToken,
    displayName: result.user.displayName || undefined,
    email: result.user.email || undefined,
    photoURL: result.user.photoURL || undefined,
  };
}

export async function signOutYouTubeMusicGoogle(): Promise<void> {
  if (!ytMusicSecondaryAuth) return;
  try {
    await signOut(ytMusicSecondaryAuth);
  } catch {
    // Ignore secondary sign-out failures
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!auth) throw new Error('Firebase Auth is not configured.');
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function signUpWithEmail(email: string, password: string, displayName: string): Promise<User> {
  if (!auth) throw new Error('Firebase Auth is not configured.');
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(result.user, { displayName: displayName.trim().slice(0, 120) });
  }
  try {
    await sendEmailVerification(result.user);
  } catch {
    // Verification email optional if project restricts SMTP
  }
  return result.user;
}

export async function logoutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

// Defensive sync helpers aligned strictly with firebase-blueprint.json & firestore.rules
export async function ensureUserProfileDoc(user: User, prefs: UserPreferences): Promise<void> {
  if (!db || !user.emailVerified) return;
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Listener').slice(0, 120),
        email: (user.email || '').slice(0, 254),
        photoURL: (user.photoURL || '').slice(0, 1000),
        theme: prefs.theme === 'light' ? 'light' : 'dark',
        accentColor: prefs.accentColor,
        preferredLanguages: prefs.preferredLanguages.slice(0, 12),
        explicitFilter: Boolean(prefs.explicitFilter),
        audioQuality: prefs.audioQuality,
        crossfadeSeconds: Math.min(12, Math.max(0, Number(prefs.crossfadeSeconds) || 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncPreferencesToCloud(user: User, prefs: UserPreferences): Promise<void> {
  if (!db || !user.emailVerified) return;
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    await updateDoc(doc(db, 'users', uid), {
      theme: prefs.theme === 'light' ? 'light' : 'dark',
      accentColor: prefs.accentColor,
      preferredLanguages: prefs.preferredLanguages.slice(0, 12),
      explicitFilter: Boolean(prefs.explicitFilter),
      audioQuality: prefs.audioQuality,
      crossfadeSeconds: Math.min(12, Math.max(0, Number(prefs.crossfadeSeconds) || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPlaylistToCloud(user: User, playlist: Playlist, prefs: UserPreferences): Promise<void> {
  if (!db || !user.emailVerified) return;
  const uid = sanitizeFirestoreId(user.uid);
  const pid = sanitizeFirestoreId(playlist.id);
  const path = `users/${uid}/playlists/${pid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    const boundedTracks = playlist.tracks.slice(0, 100).map((t) => ({
      id: sanitizeFirestoreId(t.id),
      provider: isFirestoreCompatibleProvider(t.provider) ? t.provider : 'itunes',
      title: t.title.slice(0, 240),
      artist: t.artist.slice(0, 200),
      album: (t.album || '').slice(0, 200),
      artwork: (t.artwork || '').slice(0, 1000),
      duration: Math.max(0, Math.min(86400, Number(t.duration) || 0)),
      playbackRef: (t.playbackRef || t.id || 'catalog').slice(0, 1200),
      language: (t.language || '').slice(0, 60),
      isExplicit: Boolean(t.isExplicit),
      isDownloadable: Boolean(t.isDownloadable),
      capabilities: t.capabilities,
    }));
    const ref = doc(db, 'users', uid, 'playlists', pid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: playlist.name.slice(0, 120) || 'Untitled Playlist',
        description: (playlist.description || '').slice(0, 500),
        artwork: (playlist.artwork || '').slice(0, 1000),
        trackIds: boundedTracks.map((t) => t.id),
        tracks: boundedTracks,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        name: playlist.name.slice(0, 120) || 'Untitled Playlist',
        description: (playlist.description || '').slice(0, 500),
        artwork: (playlist.artwork || '').slice(0, 1000),
        trackIds: boundedTracks.map((t) => t.id),
        tracks: boundedTracks,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlaylistFromCloud(user: User, playlistId: string): Promise<void> {
  if (!db || !user.emailVerified) return;
  const uid = sanitizeFirestoreId(user.uid);
  const pid = sanitizeFirestoreId(playlistId);
  const path = `users/${uid}/playlists/${pid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'playlists', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncLikedTrackToCloud(
  user: User,
  track: Track,
  liked: boolean,
  prefs: UserPreferences
): Promise<void> {
  if (
    !db ||
    !user.emailVerified ||
    track.provider === 'local' ||
    !isFirestoreCompatibleProvider(track.provider) ||
    !track.playbackRef
  ) {
    return;
  }
  const uid = sanitizeFirestoreId(user.uid);
  const tid = sanitizeFirestoreId(track.id);
  const path = `users/${uid}/likedTracks/${tid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    const ref = doc(db, 'users', uid, 'likedTracks', tid);
    if (liked) {
      await setDoc(ref, {
        ownerId: uid,
        trackId: tid,
        provider: track.provider,
        title: track.title.slice(0, 240),
        artist: track.artist.slice(0, 200),
        album: (track.album || '').slice(0, 200),
        artwork: (track.artwork || '').slice(0, 1000),
        duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
        playbackRef: track.playbackRef.slice(0, 1200),
        language: (track.language || '').slice(0, 60),
        isExplicit: Boolean(track.isExplicit),
        isDownloadable: Boolean(track.isDownloadable),
        addedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, liked ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function syncHistoryToCloud(user: User, track: Track, prefs: UserPreferences): Promise<void> {
  if (
    !db ||
    !user.emailVerified ||
    track.provider === 'local' ||
    !isFirestoreCompatibleProvider(track.provider) ||
    !track.playbackRef
  ) {
    return;
  }
  const uid = sanitizeFirestoreId(user.uid);
  const hid = sanitizeFirestoreId(`h_${track.id}`);
  const path = `users/${uid}/history/${hid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    const ref = doc(db, 'users', uid, 'history', hid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { playedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        trackId: sanitizeFirestoreId(track.id),
        provider: track.provider,
        title: track.title.slice(0, 240),
        artist: track.artist.slice(0, 200),
        album: (track.album || '').slice(0, 200),
        artwork: (track.artwork || '').slice(0, 1000),
        duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
        playbackRef: track.playbackRef.slice(0, 1200),
        playedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncSavedAlbumToCloud(
  user: User,
  album: AlbumSummary,
  saved: boolean,
  prefs: UserPreferences
): Promise<void> {
  if (!db || !user.emailVerified || !isFirestoreCompatibleProvider(album.provider)) return;
  const uid = sanitizeFirestoreId(user.uid);
  const aid = sanitizeFirestoreId(album.id);
  const path = `users/${uid}/savedAlbums/${aid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    const ref = doc(db, 'users', uid, 'savedAlbums', aid);
    if (saved) {
      await setDoc(ref, {
        ownerId: uid,
        albumId: aid,
        provider: album.provider,
        title: album.title.slice(0, 240),
        artist: album.artist.slice(0, 200),
        artwork: (album.artwork || '').slice(0, 1000),
        language: (album.language || '').slice(0, 60),
        savedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, saved ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function syncFavoriteArtistToCloud(
  user: User,
  artist: ArtistSummary,
  saved: boolean,
  prefs: UserPreferences
): Promise<void> {
  if (!db || !user.emailVerified || !isFirestoreCompatibleProvider(artist.provider)) return;
  const uid = sanitizeFirestoreId(user.uid);
  const aid = sanitizeFirestoreId(artist.id);
  const path = `users/${uid}/favoriteArtists/${aid}`;
  try {
    await ensureUserProfileDoc(user, prefs);
    const ref = doc(db, 'users', uid, 'favoriteArtists', aid);
    if (saved) {
      await setDoc(ref, {
        ownerId: uid,
        artistId: aid,
        provider: artist.provider,
        name: artist.name.slice(0, 200),
        artwork: (artist.artwork || '').slice(0, 1000),
        genre: (artist.genre || '').slice(0, 80),
        savedAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, saved ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function pullCloudLibrary(user: User): Promise<{
  playlists: Playlist[];
  likedTracks: Track[];
  savedAlbums: AlbumSummary[];
  favoriteArtists: ArtistSummary[];
} | null> {
  if (!db) return null;
  const uid = sanitizeFirestoreId(user.uid);
  try {
    const [plSnap, likedSnap, albumsSnap, artistsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'playlists'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'likedTracks'), where('ownerId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'savedAlbums'), where('ownerId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'users', uid, 'favoriteArtists'), where('ownerId', '==', uid), limit(50))),
    ]);

    const playlists: Playlist[] = plSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || 'Playlist'),
        description: String(data.description || ''),
        artwork: data.artwork ? String(data.artwork) : undefined,
        tracks: Array.isArray(data.tracks) ? (data.tracks as Track[]) : [],
        createdAt: data.createdAt?.toMillis?.() || Date.now(),
        updatedAt: data.updatedAt?.toMillis?.() || Date.now(),
      };
    });

    const likedTracks: Track[] = likedSnap.docs.map((d) => {
      const data = d.data();
      const provider = data.provider as Track['provider'];
      return {
        id: String(data.trackId || d.id),
        provider,
        title: String(data.title || 'Untitled'),
        artist: String(data.artist || 'Unknown'),
        album: String(data.album || 'Single'),
        artwork: String(data.artwork || ''),
        duration: Number(data.duration) || 0,
        playbackRef: String(data.playbackRef || ''),
        language: data.language ? String(data.language) : undefined,
        isExplicit: Boolean(data.isExplicit),
        isDownloadable: Boolean(data.isDownloadable),
        capabilities: {
          audioOnly: provider !== 'youtube',
          requiresVisibleVideo: provider === 'youtube',
          supportsEqualizer: provider !== 'youtube',
          supportsVisualizer: provider !== 'youtube',
          supportsCrossfade: provider !== 'youtube',
          supportsPlaybackSpeed: true,
          supportsOfflineDownload: Boolean(data.isDownloadable),
          isPreviewOnly: provider === 'itunes',
          qualityLabel:
            provider === 'itunes'
              ? '256 kbps AAC · 30s Preview'
              : provider === 'youtube'
              ? 'Official YouTube IFrame Video'
              : '320 kbps Stream',
        },
      };
    });

    const savedAlbums: AlbumSummary[] = albumsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.albumId || d.id),
        provider: data.provider,
        title: String(data.title || ''),
        artist: String(data.artist || ''),
        artwork: String(data.artwork || ''),
        language: data.language ? String(data.language) : undefined,
      };
    });

    const favoriteArtists: ArtistSummary[] = artistsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.artistId || d.id),
        provider: data.provider,
        name: String(data.name || ''),
        artwork: String(data.artwork || ''),
        genre: data.genre ? String(data.genre) : undefined,
      };
    });

    return { playlists, likedTracks, savedAlbums, favoriteArtists };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
    return null;
  }
}

export async function clearCloudHistory(user: User): Promise<void> {
  if (!db || !user.emailVerified) return;
  const uid = sanitizeFirestoreId(user.uid);
  const path = `users/${uid}/history`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'history'), where('ownerId', '==', uid), orderBy('playedAt', 'desc'), limit(100))
    );
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
