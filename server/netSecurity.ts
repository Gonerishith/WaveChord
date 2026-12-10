import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';

const MAX_REDIRECT_HOPS = 3;
const DEFAULT_MAX_JSON_BYTES = 262_144; // 256 KB
const STREAM_TICKET_TTL_MS = 45 * 60 * 1000; // 45 minutes
const MAX_STREAM_TICKETS = 400;

export interface EncryptedSecretEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
}

export function deriveAes256Key(rawSecret: string, salt = 'wavechord-vault-v1'): Buffer {
  const trimmed = rawSecret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return crypto.scryptSync(trimmed, salt, 32);
}

export function encryptSecretPayload(
  plaintext: string,
  key: Buffer,
  aad?: string
): EncryptedSecretEnvelope {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('AES-256-GCM encryption requires a 32-byte key.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptSecretPayload(
  envelope: EncryptedSecretEnvelope,
  key: Buffer,
  aad?: string
): string {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('AES-256-GCM decryption requires a 32-byte key.');
  }
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
    throw new Error('Unsupported encrypted payload format.');
  }
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) {
    decipher.setAAD(Buffer.from(aad, 'utf8'));
  }
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

interface StreamTicketEntry {
  targetUrl: string;
  headers: Record<string, string>;
  allowDownload: boolean;
  sourceId: string;
  expiresAt: number;
}

const streamTicketStore = new Map<string, StreamTicketEntry>();

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().trim();
  if (!lower) return true;
  if (lower === '::' || lower === '::1') return true;
  // IPv4-mapped IPv6 ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateOrReservedIPv4(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIPv4(v4);
    }
    return true;
  }
  // Unique local fc00::/7 (fc.. / fd..)
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  // Link-local fe80::/10 (fe80..febf)
  if (/^fe[89ab]/.test(lower)) return true;
  // Multicast ff00::/8
  if (lower.startsWith('ff')) return true;
  // Documentation 2001:db8::/32
  if (lower.startsWith('2001:db8:')) return true;
  return false;
}

export function isBlockedIpAddress(address: string): boolean {
  const ipVersion = net.isIP(address);
  if (ipVersion === 4) return isPrivateOrReservedIPv4(address);
  if (ipVersion === 6) return isPrivateOrReservedIPv6(address);
  return true;
}

export interface ValidatedUrlResult {
  ok: boolean;
  url?: URL;
  reason?: string;
}

export async function validateSafeExternalUrl(rawUrl: string): Promise<ValidatedUrlResult> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) {
    return { ok: false, reason: 'URL is empty or exceeds maximum length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only http:// and https:// URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'Do not embed credentials inside the URL. Use the dedicated authentication fields instead.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'URL must specify a valid hostname.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { ok: false, reason: 'Private or local network hostnames are blocked for security.' };
  }

  // Direct IP literal check
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, reason: 'Private, loopback, or metadata IP addresses are blocked.' };
    }
    return { ok: true, url: parsed };
  }

  // DNS resolution check to prevent DNS rebinding / internal host aliasing
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          ok: false,
          reason: 'Hostname resolves to a private, loopback, or reserved network address.',
        };
      }
    }
    return { ok: true, url: parsed };
  } catch {
    return { ok: false, reason: 'Unable to resolve hostname via DNS.' };
  }
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRedirects?: number;
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<Response> {
  const maxRedirects = Math.min(options.maxRedirects ?? MAX_REDIRECT_HOPS, MAX_REDIRECT_HOPS);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 8000, 1000), 25000);

  let currentUrl = rawUrl;
  let currentHeaders: Record<string, string> = {
    'User-Agent': 'WaveChord/1.0',
    ...(options.headers || {}),
  };

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validation = await validateSafeExternalUrl(currentUrl);
    if (!validation.ok || !validation.url) {
      throw new Error(validation.reason || 'Blocked unsafe URL.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(validation.url.toString(), {
        method: options.method || 'GET',
        headers: currentHeaders,
        body: hop === 0 ? options.body : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect =
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308;

      if (isRedirect) {
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) {
          throw new Error('Too many redirects or invalid redirect target.');
        }
        const nextUrl = new URL(location, validation.url);
        // Strip Authorization / Cookie headers on cross-origin redirect
        if (nextUrl.origin !== validation.url.origin) {
          const stripped: Record<string, string> = {};
          for (const [k, v] of Object.entries(currentHeaders)) {
            const lk = k.toLowerCase();
            if (lk !== 'authorization' && lk !== 'cookie' && lk !== 'x-api-key') {
              stripped[k] = v;
            }
          }
          currentHeaders = stripped;
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Exceeded redirect limit.');
}

export async function readBoundedText(
  response: Response,
  maxBytes = DEFAULT_MAX_JSON_BYTES
): Promise<string> {
  const declared = Number(response.headers.get('content-length') || '0');
  if (declared > maxBytes) {
    throw new Error('Remote response exceeds allowed size limit.');
  }
  if (!response.body) {
    return '';
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore
        }
        throw new Error('Remote response exceeds allowed size limit.');
      }
      chunks.push(value);
    }
  }

  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return merged.toString('utf8');
}

export async function readBoundedJson<T = unknown>(
  response: Response,
  maxBytes = DEFAULT_MAX_JSON_BYTES
): Promise<T> {
  const text = await readBoundedText(response, maxBytes);
  return JSON.parse(text) as T;
}

function pruneExpiredTickets(): void {
  const now = Date.now();
  for (const [token, entry] of streamTicketStore.entries()) {
    if (entry.expiresAt <= now) {
      streamTicketStore.delete(token);
    }
  }
  while (streamTicketStore.size > MAX_STREAM_TICKETS) {
    const oldestKey = streamTicketStore.keys().next().value;
    if (!oldestKey) break;
    streamTicketStore.delete(oldestKey);
  }
}

export function registerStreamTicket(entry: {
  targetUrl: string;
  headers?: Record<string, string>;
  allowDownload?: boolean;
  sourceId: string;
}): string {
  pruneExpiredTickets();
  const token = crypto.randomBytes(24).toString('base64url');
  streamTicketStore.set(token, {
    targetUrl: entry.targetUrl,
    headers: entry.headers || {},
    allowDownload: Boolean(entry.allowDownload),
    sourceId: entry.sourceId,
    expiresAt: Date.now() + STREAM_TICKET_TTL_MS,
  });
  return token;
}

export function resolveStreamTicket(token: string): StreamTicketEntry | null {
  if (!token || token.length > 128) return null;
  const entry = streamTicketStore.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    streamTicketStore.delete(token);
    return null;
  }
  return entry;
}
