import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let googleProviderInstance: GoogleAuthProvider | null = null;
let dbInstance: Firestore | null = null;

try {
  if (
    firebaseConfig?.apiKey &&
    firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id'
  ) {
    app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    authInstance = getAuth(app);
    googleProviderInstance = new GoogleAuthProvider();
    googleProviderInstance.setCustomParameters({ prompt: 'select_account' });

    const firestoreDatabaseId = firebaseConfig.firestoreDatabaseId || undefined;
    try {
      dbInstance =
        typeof window !== 'undefined'
          ? initializeFirestore(
              app,
              {
                experimentalForceLongPolling: true,
                experimentalLongPollingOptions: {
                  timeoutSeconds: 20,
                },
              },
              firestoreDatabaseId
            )
          : firestoreDatabaseId
            ? getFirestore(app, firestoreDatabaseId)
            : getFirestore(app);
    } catch {
      dbInstance = firestoreDatabaseId
        ? getFirestore(app, firestoreDatabaseId)
        : getFirestore(app);
    }
  }
} catch (err) {
  console.warn('Firebase initialization skipped:', err);
}

export const auth = authInstance;
export const googleProvider = googleProviderInstance;
export const db = dbInstance;
export const isFirebaseConfigured = Boolean(app && authInstance && dbInstance);

async function testFirestoreConnection(): Promise<void> {
  if (!dbInstance) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
  } catch (error) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && dbInstance) {
  void testFirestoreConnection();
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  const errMessage = error instanceof Error ? error.message : String(error);
  if (
    errMessage.includes('offline') ||
    errMessage.includes('unavailable') ||
    errMessage.includes('network')
  ) {
    return;
  }
  const currentUser = authInstance?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
  };
  console.warn('Firestore Notice:', JSON.stringify(errInfo));
}
