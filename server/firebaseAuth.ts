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
  projectId: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedFirebaseUser;
      /** Storage-safe owner key (namespaced by project for non-primary trusted projects). */
      verifiedUid?: string;
      verifiedFirebaseUid?: string;
      verifiedFirebaseProjectId?: string;
    }
  }
}

export type FirebaseTokenVerifier = (token: string) => Promise<VerifiedFirebaseUser>;

let cachedAdminApp: FirebaseAdminApp | null = null;
let cachedAdminAuth: FirebaseAdminAuth | null = null;
let cachedProjectId: string | null = null;
let cachedProjectIds: string[] | null = null;
const cachedAdminAuthByProject = new Map<string, FirebaseAdminAuth>();

export function __resetFirebaseAuthCachesForTests(): void {
  cachedAdminApp = null;
  cachedAdminAuth = null;
  cachedProjectId = null;
  cachedProjectIds = null;
  cachedAdminAuthByProject.clear();
}

function normalizeProjectId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'remixed-project-id') return null;
  return trimmed;
}

function resolveFirebaseProjectId(): string | null {
  return resolveFirebaseProjectIds()[0] ?? null;
}

function resolveFirebaseProjectIds(): string[] {
  if (cachedProjectIds) return cachedProjectIds;

  const ids: string[] = [];
  const add = (value: unknown) => {
    const normalized = normalizeProjectId(value);
    if (normalized && !ids.includes(normalized)) ids.push(normalized);
  };

  // Primary project (existing behavior): explicit env, then website config.
  add(process.env.FIREBASE_PROJECT_ID);

  try {
    if (fs.existsSync(FIREBASE_APPLET_CONFIG_PATH)) {
      const raw = fs.readFileSync(FIREBASE_APPLET_CONFIG_PATH, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string };
      add(parsed?.projectId);
    }
  } catch (err) {
    console.warn('[FirebaseAuth] Could not read firebase-applet-config.json:', err);
  }

  // Optional explicit allowlist for additional trusted Firebase projects (e.g. Android app project
  // during migration). This does NOT disable verification; tokens must still verify against one of
  // these configured project IDs.
  const extra = process.env.FIREBASE_ADDITIONAL_PROJECT_IDS || process.env.FIREBASE_PROJECT_IDS || '';
  for (const part of extra.split(',')) add(part);

  cachedProjectIds = ids;
  cachedProjectId = ids[0] ?? null;
  return ids;
}

function getFirebaseAdminAuthForProject(projectId: string): FirebaseAdminAuth {
  const existing = cachedAdminAuthByProject.get(projectId);
  if (existing) return existing;

  // Per Firebase Admin SDK guidance: verifyIdToken(token) verifies RS256 signatures
  // against Google public certificates and requires only projectId (no service account key or IAM).
  const appName = `wc-auth-${projectId}`;
  const app = getApps().find((candidate) => candidate.name === appName) ?? initializeApp({ projectId }, appName);
  const adminAuth = getAuth(app);
  cachedAdminAuthByProject.set(projectId, adminAuth);

  // Preserve legacy single-project cache for the primary project.
  if (!cachedAdminApp) cachedAdminApp = app;
  if (!cachedAdminAuth && projectId === resolveFirebaseProjectId()) cachedAdminAuth = adminAuth;
  return adminAuth;
}

function getFirebaseAdminAuth(): FirebaseAdminAuth {
  if (cachedAdminAuth) return cachedAdminAuth;
  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    throw new Error(
      'Firebase project ID is not configured. Set FIREBASE_PROJECT_ID or configure firebase-applet-config.json.'
    );
  }
  return getFirebaseAdminAuthForProject(projectId);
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

export function buildOwnerKey(projectId: string, uid: string): string {
  const primaryProjectId = resolveFirebaseProjectId();
  const normalizedProjectId = normalizeProjectId(projectId);
  if (!normalizedProjectId) {
    throw new Error('Invalid Firebase project ID.');
  }
  const normalizedUid = assertValidAccountUid(uid);
  // Raw UID format only (legacy key) is allowed here; namespaced keys are internal.
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(normalizedUid)) {
    throw new Error('Invalid or unauthorized account UID.');
  }

  // Preserve existing website-user storage keys (legacy UID-only) for the primary project.
  if (!primaryProjectId || normalizedProjectId === primaryProjectId) {
    return normalizedUid;
  }

  // Deterministic, collision-safe namespace for non-primary trusted projects.
  // The '.' delimiter is outside the legacy UID charset, so a legacy raw UID can never equal
  // this key, and projectId separation prevents cross-project collisions for the same UID.
  return assertValidAccountUid(`wcpk.v1.${normalizedProjectId}.${normalizedUid}`);
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
    const err = new Error('Malformed Firebase ID token.') as Error & { code?: string };
    err.code = 'auth/argument-error';
    throw err;
  }

  const projectIds = resolveFirebaseProjectIds();
  const primaryProjectId = projectIds[0];
  if (!primaryProjectId) {
    const err = new Error('Firebase project ID is not configured.') as Error & { code?: string };
    err.code = 'auth/project-not-found';
    throw err;
  }

  // Verify signature + standard claims via Firebase Admin. Tokens are accepted only when they verify
  // against an explicitly configured project ID (default: website project). No security checks disabled.
  let decoded: Awaited<ReturnType<FirebaseAdminAuth['verifyIdToken']>> | null = null;
  let verifiedProjectId: string | null = null;
  let lastError: unknown = null;
  for (const projectId of projectIds) {
    try {
      const adminAuth = getFirebaseAdminAuthForProject(projectId);
      decoded = await adminAuth.verifyIdToken(token, false);
      verifiedProjectId = projectId;
      break;
    } catch (err) {
      lastError = err;
      decoded = null;
      verifiedProjectId = null;
    }
  }

  if (!decoded || !verifiedProjectId) {
    if (lastError) throw lastError;
    const err = new Error('Firebase ID token could not be verified.') as Error & { code?: string };
    err.code = 'auth/invalid-id-token';
    throw err;
  }

  const verifiedUid = assertValidAccountUid(decoded.uid);

  return {
    uid: verifiedUid,
    projectId: verifiedProjectId,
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
      req.verifiedFirebaseUid = verified.uid;
      req.verifiedFirebaseProjectId = verified.projectId;
      req.verifiedUid = buildOwnerKey(verified.projectId, verified.uid);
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
      req.verifiedFirebaseUid = undefined;
      req.verifiedFirebaseProjectId = undefined;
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
      req.verifiedFirebaseUid = verified.uid;
      req.verifiedFirebaseProjectId = verified.projectId;
      req.verifiedUid = buildOwnerKey(verified.projectId, verified.uid);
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
 * Returns the verified storage-safe owner key attached by auth middleware.
 * For the primary website Firebase project this is the raw UID (preserving existing users).
 * For additional explicitly trusted projects it is namespaced (`wcpk.v1.<projectId>.<uid>`) to prevent
 * cross-project UID collisions.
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

export function getVerifiedProjectIdFromRequest(req?: Request): string | null {
  const projectId = req?.verifiedFirebaseProjectId;
  if (!projectId || typeof projectId !== 'string') return null;
  return normalizeProjectId(projectId);
}
