import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  decryptSecretPayload,
  deriveAes256Key,
  encryptSecretPayload,
  type EncryptedSecretEnvelope,
} from './netSecurity.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(__dirname, '../.data');
const DEFAULT_VAULT_FILE = path.join(DEFAULT_DATA_DIR, 'ytm-credentials.enc.json');
const VAULT_SALT = 'wavechord-ytm-credential-vault-v1';

const RESERVED_OWNER_KEYS = new Set([
  'default',
  'guest',
  'anonymous',
  'anon',
  'shared',
  'null',
  'undefined',
  'ytm_user',
]);
const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
/**
 * Namespaced owner key for non-primary Firebase projects.
 * Uses '.' separators which are intentionally outside VALID_UID_REGEX, making collisions with
 * legacy raw UID keys impossible (legacy keys can never contain '.').
 */
const VALID_NAMESPACED_OWNER_KEY_REGEX =
  /^wcpk\.v1\.[a-zA-Z0-9_-]{1,128}\.[a-zA-Z0-9_-]{4,128}$/;

interface VaultDiskFile {
  version: 2;
  records: Record<string, EncryptedSecretEnvelope>;
}

export interface CredentialVaultOptions {
  vaultFilePath?: string;
  encryptionSecret?: string | null;
  isProduction?: boolean;
}

export interface CredentialVault<T> {
  isPersistentEncryptionConfigured: () => boolean;
  readRecord: (uid: string) => T | null;
  writeRecord: (uid: string, record: T) => void;
  deleteRecord: (uid: string) => void;
  listUids: () => string[];
  getVaultFilePath: () => string;
}

function isLegacyRawUid(uid: string): boolean {
  return VALID_UID_REGEX.test(uid) && !RESERVED_OWNER_KEYS.has(uid.toLowerCase());
}

function isNamespacedOwnerKey(uid: string): boolean {
  if (!VALID_NAMESPACED_OWNER_KEY_REGEX.test(uid)) return false;
  const parts = uid.split('.');
  // wcpk . v1 . <projectId> . <uid>
  if (parts.length !== 4) return false;
  const projectId = parts[2];
  const rawUid = parts[3];
  if (!projectId || !rawUid) return false;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) return false;
  if (!isLegacyRawUid(rawUid)) return false;
  // Project IDs are expected to be Firebase project IDs; keep conservative charset.
  if (!/^[a-z0-9][a-z0-9-]{3,127}$/i.test(projectId)) return false;
  return true;
}

export function isValidOwnerKey(rawUid: unknown): rawUid is string {
  if (typeof rawUid !== 'string') return false;
  const uid = rawUid.trim();
  return isLegacyRawUid(uid) || isNamespacedOwnerKey(uid);
}

export function assertValidAccountUid(rawUid: unknown): string {
  const uid = typeof rawUid === 'string' ? rawUid.trim() : '';
  if (!isValidOwnerKey(uid)) {
    throw new Error('Invalid or unauthorized account UID.');
  }
  return uid;
}

export function isValidAccountUid(rawUid: unknown): rawUid is string {
  return isValidOwnerKey(rawUid);
}

function buildRecordAad(uid: string): string {
  return `wavechord:ytm-vault:v2:${uid}`;
}

export function createCredentialVault<T>(options: CredentialVaultOptions = {}): CredentialVault<T> {
  const vaultFilePath = options.vaultFilePath || DEFAULT_VAULT_FILE;
  const dataDir = path.dirname(vaultFilePath);
  const isProd = options.isProduction ?? process.env.NODE_ENV === 'production';

  let ephemeralKey: Buffer | null = null;
  let warnedAboutEphemeralKey = false;

  const getConfiguredSecret = (): string => {
    if (options.encryptionSecret !== undefined) {
      return (options.encryptionSecret || '').trim();
    }
    return (
      process.env.WAVECHORD_CREDENTIALS_ENCRYPTION_KEY?.trim() ||
      process.env.YTM_CREDENTIALS_SECRET?.trim() ||
      ''
    );
  };

  const resolveEncryptionKey = (): Buffer => {
    const envSecret = getConfiguredSecret();
    if (envSecret) {
      if (envSecret.length < 16) {
        throw new Error(
          'WAVECHORD_CREDENTIALS_ENCRYPTION_KEY / YTM_CREDENTIALS_SECRET must be at least 16 characters.'
        );
      }
      return deriveAes256Key(envSecret, VAULT_SALT);
    }

    if (isProd) {
      throw new Error(
        'Server credential encryption key is missing. Configure WAVECHORD_CREDENTIALS_ENCRYPTION_KEY or YTM_CREDENTIALS_SECRET.'
      );
    }

    if (!ephemeralKey) {
      const devKeyPath = path.join(dataDir, '.dev-vault.key');
      try {
        if (fs.existsSync(devKeyPath)) {
          const hex = fs.readFileSync(devKeyPath, 'utf8').trim();
          if (/^[0-9a-f]{64}$/i.test(hex)) {
            ephemeralKey = Buffer.from(hex, 'hex');
          }
        }
        if (!ephemeralKey) {
          ephemeralKey = crypto.randomBytes(32);
          fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
          fs.writeFileSync(devKeyPath, ephemeralKey.toString('hex'), {
            encoding: 'utf8',
            mode: 0o600,
          });
        }
      } catch {
        ephemeralKey = crypto.randomBytes(32);
        if (!warnedAboutEphemeralKey) {
          warnedAboutEphemeralKey = true;
          console.warn(
            '[CredentialVault] WAVECHORD_CREDENTIALS_ENCRYPTION_KEY is not set; using an ephemeral in-memory AES-256-GCM key for this dev session.'
          );
        }
      }
    }
    return ephemeralKey;
  };

  const memoryFallbackRecords = new Map<string, EncryptedSecretEnvelope>();
  const isVercel = Boolean(process.env.VERCEL);

  const readDiskFile = (): VaultDiskFile => {
    const records: Record<string, EncryptedSecretEnvelope> = {};
    for (const [k, v] of memoryFallbackRecords.entries()) {
      records[k] = v;
    }
    if (isVercel) {
      return { version: 2, records };
    }
    try {
      if (fs.existsSync(vaultFilePath)) {
        const raw = fs.readFileSync(vaultFilePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<VaultDiskFile>;
        if (
          parsed &&
          parsed.version === 2 &&
          parsed.records &&
          typeof parsed.records === 'object' &&
          !Array.isArray(parsed.records)
        ) {
          for (const [k, v] of Object.entries(parsed.records)) {
            if (v) records[k] = v;
          }
        }
      }
    } catch {
      // Ignore disk read error
    }
    return { version: 2, records };
  };

  const writeDiskFile = (disk: VaultDiskFile): void => {
    for (const [k, v] of Object.entries(disk.records)) {
      if (v) memoryFallbackRecords.set(k, v);
    }
    if (isVercel) return;
    try {
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      }
      const tempFile = `${vaultFilePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(disk, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tempFile, vaultFilePath);
      try {
        fs.chmodSync(vaultFilePath, 0o600);
      } catch {
        // Ignore chmod error
      }
    } catch (err) {
      // Fall back silently on read-only filesystems
    }
  };

  return {
    isPersistentEncryptionConfigured: () => getConfiguredSecret().length >= 16,

    readRecord: (rawUid: string): T | null => {
      if (!isValidAccountUid(rawUid)) return null;
      const uid = rawUid.trim();
      const disk = readDiskFile();
      if (!Object.prototype.hasOwnProperty.call(disk.records, uid)) {
        return null;
      }
      const envelope = disk.records[uid];
      if (!envelope) return null;
      try {
        const key = resolveEncryptionKey();
        const decryptedJson = decryptSecretPayload(envelope, key, buildRecordAad(uid));
        return JSON.parse(decryptedJson) as T;
      } catch {
        // Decryption fails cleanly on key rotation, tampering, or AAD UID mismatch
        return null;
      }
    },

    writeRecord: (rawUid: string, record: T): void => {
      const uid = assertValidAccountUid(rawUid);
      const key = resolveEncryptionKey();
      const disk = readDiskFile();
      const serialized = JSON.stringify(record);
      disk.records[uid] = encryptSecretPayload(serialized, key, buildRecordAad(uid));
      writeDiskFile(disk);
    },

    deleteRecord: (rawUid: string): void => {
      if (!isValidAccountUid(rawUid)) return;
      const uid = rawUid.trim();
      const disk = readDiskFile();
      if (!Object.prototype.hasOwnProperty.call(disk.records, uid)) {
        return;
      }
      delete disk.records[uid];
      writeDiskFile(disk);
    },

    listUids: (): string[] => {
      const disk = readDiskFile();
      return Object.keys(disk.records).filter((uid) => isValidAccountUid(uid));
    },

    getVaultFilePath: () => vaultFilePath,
  };
}
