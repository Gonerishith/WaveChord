import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';

/**
 * WaveChord App Authentication Service (Firebase Google Authentication)
 * ----------------------------------------------------------------------------
 * Strictly responsible for WaveChord user identity and verified Firebase ID
 * tokens. Kept completely separate from YouTube Music authorization,
 * Spotify OAuth, and external music catalog providers.
 */

export function isAppAuthConfigured(): boolean {
  return Boolean(isFirebaseConfigured && auth && googleProvider);
}

export function getCurrentAppUser(): User | null {
  return auth?.currentUser ?? null;
}

export function subscribeToAppAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (firebaseUser) => {
    callback(firebaseUser);
  });
}

export async function signInWithGoogleAccount(): Promise<User> {
  if (!auth || !googleProvider) {
    throw new Error(
      'Firebase Authentication is not configured. Check firebase-applet-config.json.'
    );
  }

  try {
    const credential = await signInWithPopup(auth, googleProvider);
    return credential.user;
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in was cancelled.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Sign-in popup was blocked by your browser. Please allow popups and try again.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'This domain is not yet authorized in Firebase Console (Authentication -> Settings -> Authorized domains).'
      );
    }
    throw new Error(err?.message || 'Unable to sign in with Google right now.');
  }
}

export async function signOutAppAccount(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

/**
 * Retrieves a verified Firebase ID token for authenticating requests to
 * WaveChord backend routes via `Authorization: Bearer <idToken>`.
 */
export async function getVerifiedFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return null;
  try {
    return await currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
