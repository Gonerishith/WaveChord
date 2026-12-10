import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth, type Auth as FirebaseAdminAuth } from 'firebase-admin/auth';
import { assertValidAccountUid } from './credentialVault.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIREBASE_APPLET_CONFIG_PATH = path.resolve(__dirname, '../firebase-applet-config.json');

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedFirebaseUser;
      verifiedUid?: string;
    }
  }
}

export type FirebaseTokenVerifier = (token: string) => Promise<VerifiedFirebaseUser>;

let cachedAdminApp: FirebaseAdminApp | null = null;
let cachedAdminAuth: FirebaseAdminAuth | null = null;
let cachedProjectId: string | null = null;

function resolveFirebaseProjectId(): string | null {
  if (cachedProjectId) return cachedProjectId;

  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    cachedProjectId = envProjectId;
    return cachedProjectId;
  }

  try {
    if (fs.existsSync(FIREBASE_APPLET_CONFIG_PATH)) {
      const raw = fs.readFileSync(FIREBASE_APPLET_CONFIG_PATH, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string };
      const cfgProjectId = typeof parsed?.projectId === 'string' ? parsed.projectId.trim() : '';
      if (cfgProjectId && cfgProjectId !== 'remixed-project-id') {
        cachedProjectId = cfgProjectId;
        return cachedProjectId;
      }
    }
  } catch (err) {
    console.warn('[FirebaseAuth] Could not read firebase-applet-config.json:', err);
  }

  return null;
}

function getFirebaseAdminAuth(): FirebaseAdminAuth {
  if (cachedAdminAuth) return cachedAdminAuth;

  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    throw new Error(
      'Firebase project ID is not configured. Set FIREBASE_PROJECT_ID or configure firebase-applet-config.json.'
    );
  }

  // Per Firebase Admin SDK guidance: verifyIdToken(token) verifies RS256 signatures
  // against Google public certificates and requires only projectId (no service account key or IAM).
  cachedAdminApp = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  cachedAdminAuth = getAuth(cachedAdminApp);
  return cachedAdminAuth;
}

export function isFirebaseAdminAuthConfigured(): boolean {
  return Boolean(resolveFirebaseProjectId());
}

export function getConfiguredFirebaseProjectId(): string | null {
  return resolveFirebaseProjectId();
}

export function extractBearerToken(req: Request): string | null {
  const rawHeader = req.get('authorization');
  if (!rawHeader) return null;
  const trimmed = rawHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  if (!token || token.length < 20 || token.length > 8192) return null;
  return token;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
    const err = new Error('Malformed Firebase ID token.') as Error & { code?: string };
    err.code = 'auth/argument-error';
    throw err;
  }

  const adminAuth = getFirebaseAdminAuth();
  const decoded = await adminAuth.verifyIdToken(token);
  const verifiedUid = assertValidAccountUid(decoded.uid);

  return {
    uid: verifiedUid,
    email: typeof decoded.email === 'string' ? decoded.email : null,
    emailVerified: Boolean(decoded.email_verified),
    name: typeof decoded.name === 'string' ? decoded.name : null,
    picture: typeof decoded.picture === 'string' ? decoded.picture : null,
  };
}

function mapAuthError(err: unknown): { code: string; message: string } {
  const rawCode = String((err as { code?: string })?.code || '');
  const rawMessage = String((err as { message?: string })?.message || '').toLowerCase();

  if (rawCode === 'auth/id-token-expired' || rawMessage.includes('expired')) {
    return {
      code: 'TOKEN_EXPIRED',
      message: 'Your session token has expired. Please refresh or sign in again.',
    };
  }
  if (rawCode === 'auth/id-token-revoked') {
    return {
      code: 'TOKEN_REVOKED',
      message: 'Your session has been revoked. Please sign in again.',
    };
  }
  return {
    code: 'INVALID_TOKEN',
    message: 'Invalid authentication token. Please sign in with your WaveChord account.',
  };
}

export function createFirebaseAuthMiddleware(
  verifier: FirebaseTokenVerifier = verifyFirebaseIdToken
): {
  requireFirebaseAuth: RequestHandler;
  optionalFirebaseAuth: RequestHandler;
} {
  const requireFirebaseAuth: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(401).json({
        error: 'Authentication required. Sign in with your WaveChord account.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    try {
      const verified = await verifier(token);
      req.authUser = verified;
      req.verifiedUid = verified.uid;
      next();
    } catch (err) {
      const mapped = mapAuthError(err);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(401).json({
        error: mapped.message,
        code: mapped.code,
      });
    }
  };

  const optionalFirebaseAuth: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const rawHeader = req.get('authorization');
    if (!rawHeader || !rawHeader.trim()) {
      req.authUser = undefined;
      req.verifiedUid = undefined;
      next();
      return;
    }

    const token = extractBearerToken(req);
    if (!token) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(401).json({
        error: 'Malformed Authorization header.',
        code: 'INVALID_TOKEN',
      });
      return;
    }

    try {
      const verified = await verifier(token);
      req.authUser = verified;
      req.verifiedUid = verified.uid;
      next();
    } catch (err) {
      const mapped = mapAuthError(err);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(401).json({
        error: mapped.message,
        code: mapped.code,
      });
    }
  };

  return { requireFirebaseAuth, optionalFirebaseAuth };
}

const defaultMiddlewares = createFirebaseAuthMiddleware(verifyFirebaseIdToken);

export const requireFirebaseAuth: RequestHandler = defaultMiddlewares.requireFirebaseAuth;
export const optionalFirebaseAuth: RequestHandler = defaultMiddlewares.optionalFirebaseAuth;

/**
 * Returns the verified Firebase UID attached by `requireFirebaseAuth` / `optionalFirebaseAuth`.
 * Never reads client-supplied headers (`x-wc-account`), query params, or fallback `'default'`.
 */
export function getVerifiedUidFromRequest(req?: Request): string | null {
  const uid = req?.verifiedUid;
  if (!uid || typeof uid !== 'string') return null;
  try {
    return assertValidAccountUid(uid);
  } catch {
    return null;
  }
}
