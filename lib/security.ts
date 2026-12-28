import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { exec, one, nowSql } from './db';
import { storeBufferToBackend, type StorageBackend } from './storage';

// ---------- Cryptographic IDs & Tokens ----------

export function genId(prefix?: string): string {
  if (!prefix) return randomUUID();
  // Short collision-resistant IDs for VARCHAR(20) / VARCHAR(36) PKs (e.g., I-..., R-..., J-...)
  const ts = Date.now().toString(36).slice(-5).toUpperCase();
  const rnd = randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ts}${rnd}`;
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

// ---------- Versioned AES-256-GCM Secret Encryption & Key Rotation ----------

export function getActiveKeyId(): string {
  const raw = String(process.env.APP_ENCRYPTION_KEY_ID || 'k1').replace(/[^a-zA-Z0-9_-]/g, '');
  return raw || 'k1';
}

function getActiveSeed(): string {
  return process.env.APP_ENCRYPTION_KEY || process.env.DATABASE_URL || 'sa-dev-fallback-master-secret-v003';
}

function deriveKeyV2(seed: string, keyId: string): Buffer {
  return scryptSync(seed, `safety-alchemist-v004-aes-gcm:${keyId}`, 32);
}

function deriveKeyV1(seed: string): Buffer {
  return scryptSync(seed, 'safety-alchemist-v003-aes-gcm', 32);
}

function parsePreviousKeyEntries(): { keyId?: string; secret: string }[] {
  const raw = process.env.APP_ENCRYPTION_KEY_PREVIOUS;
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
    .map(item => {
      const eq = item.indexOf('=');
      if (eq > 0 && /^[a-zA-Z0-9_-]+$/.test(item.slice(0, eq))) {
        return { keyId: item.slice(0, eq), secret: item.slice(eq + 1) };
      }
      return { secret: item };
    });
}

export function getPayloadKeyVersion(payload: string | null | undefined): string | null {
  if (!payload) return null;
  if (payload.startsWith('v2:')) {
    const parts = payload.split(':');
    return parts.length === 5 ? `v2:${parts[1]}` : null;
  }
  if (payload.startsWith('v1:')) {
    return payload.split(':').length === 4 ? 'v1' : null;
  }
  return null;
}

export function encryptSecret(plainText: string): string {
  if (!plainText) return '';
  const keyId = getActiveKeyId();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKeyV2(getActiveSeed(), keyId), iv);
  const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2:${keyId}:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload) return '';
  const activeSeed = getActiveSeed();
  const prevEntries = parsePreviousKeyEntries();

  if (payload.startsWith('v2:')) {
    const parts = payload.split(':');
    if (parts.length !== 5) return '';
    const [, keyId, ivHex, tagHex, dataHex] = parts;
    const candidateKeys: Buffer[] = [
      deriveKeyV2(activeSeed, keyId),
      ...prevEntries
        .filter(e => !e.keyId || e.keyId === keyId)
        .map(e => deriveKeyV2(e.secret, keyId)),
      ...prevEntries.map(e => deriveKeyV2(e.secret, e.keyId || getActiveKeyId())),
    ];
    for (const key of candidateKeys) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
      } catch {
        // Try next key in ring
      }
    }
    return '';
  }

  if (payload.startsWith('v1:')) {
    const parts = payload.split(':');
    if (parts.length !== 4) return '';
    const candidateKeys: Buffer[] = [deriveKeyV1(activeSeed), ...prevEntries.map(e => deriveKeyV1(e.secret))];
    for (const key of candidateKeys) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex'));
        decipher.setAuthTag(Buffer.from(parts[2], 'hex'));
        return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8');
      } catch {
        // Try next key in ring
      }
    }
  }
  return '';
}

export function rewrapSecret(payload: string | null | undefined): { changed: boolean; value: string } {
  if (!payload) return { changed: false, value: '' };
  const targetVersion = `v2:${getActiveKeyId()}`;
  if (getPayloadKeyVersion(payload) === targetVersion) {
    return { changed: false, value: payload };
  }
  const plain = decryptSecret(payload);
  if (!plain) return { changed: false, value: payload };
  return { changed: true, value: encryptSecret(plain) };
}

export function encryptCredentialsMap(creds: Record<string, string>): string {
  return encryptSecret(JSON.stringify(creds));
}

export function decryptCredentialsMap(enc: string | null | undefined): Record<string, string> {
  const raw = decryptSecret(enc);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function maskSecret(secret: string | undefined | null): string {
  if (!secret || secret.length < 4) return '';
  return '••••••••••••' + secret.slice(-4);
}

export function validatePasswordStrength(pw: string): { ok: boolean; error?: string } {
  if (!pw || pw.length < 10) {
    return { ok: false, error: 'Password must be at least 10 characters long.' };
  }
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[\d\W_]/.test(pw)) {
    return {
      ok: false,
      error: 'Password must include uppercase letters, lowercase letters, and at least one number or symbol.',
    };
  }
  return { ok: true };
}

// ---------- SSRF & Private-IP Egress Protection ----------

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (normalized === 'localhost') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  const family = isIP(normalized);
  if (family === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // AWS/Azure/GCP IMDS link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (family === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true; // fe80::/10
    return false;
  }
  return true;
}

export const OFFICIAL_REGULATION_HOST_SUFFIXES = [
  '.gov',
  '.mil',
  'state.ct.us',
  'state.nv.us',
  'state.ak.us',
  'state.vt.us',
  'osha.gov',
  'ecfr.gov',
  'federalregister.gov',
];

export async function assertSafeOutboundUrl(
  urlStr: string,
  options: { allowedHostSuffixes?: string[]; allowLocalDev?: boolean } = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error('Invalid URL format.');
  }

  const allowLocal = Boolean(options.allowLocalDev && process.env.ALLOW_LOCAL_AI_ENDPOINTS === 'true');
  if (parsed.protocol !== 'https:' && !(allowLocal && parsed.protocol === 'http:')) {
    throw new Error('Only HTTPS URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URLs are not permitted.');
  }

  const host = parsed.hostname.toLowerCase();
  if (options.allowedHostSuffixes && options.allowedHostSuffixes.length > 0) {
    const matched = options.allowedHostSuffixes.some(sfx => {
      const clean = sfx.toLowerCase();
      return clean.startsWith('.') ? (host.endsWith(clean) || host === clean.slice(1)) : (host === clean || host.endsWith('.' + clean));
    });
    if (!matched) {
      throw new Error(`Host "${host}" is not in the approved regulatory domain allowlist.`);
    }
  }

  if (!allowLocal) {
    if (isIP(host) && isPrivateOrReservedIp(host)) {
      throw new Error('Connections to private, loopback, or metadata IP addresses are blocked.');
    }
    const records = await lookup(host, { all: true });
    if (!records.length) throw new Error('Unable to resolve target hostname.');
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('Target hostname resolved to a restricted private or loopback IP address.');
      }
    }
  }

  return parsed;
}

// ---------- CSRF Same-Origin Verification & Sliding-Window Rate Limiter ----------

const FIRST_PARTY_DOMAIN_ALIASES = [
  'safetyalchemist.com',
  'www.safetyalchemist.com',
  'thesafetyalchemist.com',
  'www.thesafetyalchemist.com',
];

function normalizeHostToken(raw: string): { host: string; hostname: string } | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    const hostname = u.hostname.toLowerCase();
    const port = u.port;
    const host = port && port !== '80' && port !== '443' ? `${hostname}:${port}` : hostname;
    return { host, hostname };
  } catch {
    const cleaned = trimmed.replace(/:(80|443)$/, '');
    const hostname = cleaned.replace(/:\d+$/, '');
    return hostname ? { host: cleaned, hostname } : null;
  }
}

export function verifySameOrigin(req: Request): { ok: true } | { ok: false; error: string } {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return { ok: true };

  const secFetchSite = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return { ok: false, error: 'Cross-site request blocked (Sec-Fetch-Site).' };
  }

  const origin = req.headers.get('origin');
  if (!origin) {
    // Same-origin non-CORS browser fetches on modern browsers always send Origin on POST/PUT/DELETE/PATCH;
    // allow server-to-server calls without Origin only when Sec-Fetch-Site is not cross-site.
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return { ok: false, error: 'Cross-site request blocked (Sec-Fetch-Site).' };
    }
    return { ok: true };
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return { ok: false, error: 'Malformed Origin header.' };
  }

  const originHost = normalizeHostToken(originUrl.host);
  if (!originHost) {
    return { ok: false, error: 'Malformed Origin header.' };
  }
  const originHasCustomPort = Boolean(originUrl.port && originUrl.port !== '80' && originUrl.port !== '443');

  const trustedHosts = new Set<string>();
  const trustedHostnames = new Set<string>();

  const addTrusted = (raw: string | null | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const norm = normalizeHostToken(part);
      if (norm) {
        trustedHosts.add(norm.host);
        trustedHostnames.add(norm.hostname);
      }
    }
  };

  addTrusted(req.headers.get('x-forwarded-host'));
  addTrusted(req.headers.get('host'));
  addTrusted(process.env.APP_URL);
  addTrusted(process.env.ALLOWED_ORIGINS);

  const hasFirstPartyAlias = FIRST_PARTY_DOMAIN_ALIASES.some(alias => trustedHostnames.has(alias));
  if (hasFirstPartyAlias) {
    for (const alias of FIRST_PARTY_DOMAIN_ALIASES) {
      trustedHosts.add(alias);
      trustedHostnames.add(alias);
    }
  }

  if (trustedHosts.has(originHost.host)) {
    return { ok: true };
  }

  // Handles Plesk internal Apache proxy ports (e.g. :7080 / :7081) or explicit :443 suffixes
  if (!originHasCustomPort && trustedHostnames.has(originHost.hostname)) {
    return { ok: true };
  }

  // Handles reverse proxies with ProxyPreserveHost Off (Host: 127.0.0.1:3000) and white-label custom domains,
  // guarded by browser-enforced Fetch Metadata guaranteeing exact same (scheme, host, port).
  if (secFetchSite === 'same-origin' && (originUrl.protocol === 'https:' || process.env.NODE_ENV !== 'production')) {
    return { ok: true };
  }

  if (
    process.env.NODE_ENV !== 'production' &&
    (originHost.host.startsWith('192.168.4.25') || originHost.hostname === 'localhost' || originHost.hostname === '127.0.0.1')
  ) {
    return { ok: true };
  }

  return { ok: false, error: 'Cross-origin state-changing request rejected.' };
}

type RateBucket = { timestamps: number[] };
const rateBuckets = (globalThis as unknown as { __saRateBuckets?: Map<string, RateBucket> }).__saRateBuckets ?? new Map<string, RateBucket>();
(globalThis as unknown as { __saRateBuckets?: Map<string, RateBucket> }).__saRateBuckets = rateBuckets;

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = rateBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter(t => t > cutoff);
  if (bucket.timestamps.length >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.timestamps[0] + windowMs - now) / 1000));
    rateBuckets.set(key, bucket);
    return { allowed: false, retryAfterSec };
  }
  bucket.timestamps.push(now);
  rateBuckets.set(key, bucket);
  return { allowed: true, retryAfterSec: 0 };
}

export async function isDbBucketLocked(bucketKey: string): Promise<{ locked: boolean; retryAfterSec: number }> {
  try {
    const row = await one<{ locked_until: string | null }>(
      'SELECT locked_until FROM auth_rate_limits WHERE bucket_key=?',
      [bucketKey.slice(0, 190)]
    );
    if (row?.locked_until) {
      const lockMs = new Date(row.locked_until.replace(' ', 'T') + 'Z').getTime();
      if (lockMs > Date.now()) {
        return { locked: true, retryAfterSec: Math.max(1, Math.ceil((lockMs - Date.now()) / 1000)) };
      }
    }
    return { locked: false, retryAfterSec: 0 };
  } catch {
    return { locked: false, retryAfterSec: 0 };
  }
}

export async function checkDbRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowSec: number,
  lockoutSec = 0
): Promise<{ allowed: boolean; retryAfterSec: number; locked: boolean }> {
  const cleanKey = bucketKey.slice(0, 190);
  try {
    const nowMs = Date.now();
    const nowStr = nowSql();
    const existing = await one<{ hit_count: number; window_started_at: string; locked_until: string | null }>(
      'SELECT hit_count, window_started_at, locked_until FROM auth_rate_limits WHERE bucket_key=?',
      [cleanKey]
    );

    if (existing?.locked_until) {
      const lockMs = new Date(existing.locked_until.replace(' ', 'T') + 'Z').getTime();
      if (lockMs > nowMs) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((lockMs - nowMs) / 1000)), locked: true };
      }
    }

    const winStartMs = existing?.window_started_at
      ? new Date(existing.window_started_at.replace(' ', 'T') + 'Z').getTime()
      : 0;
    const inWindow = existing && winStartMs + windowSec * 1000 > nowMs;

    if (!inWindow) {
      await exec(
        `INSERT INTO auth_rate_limits (bucket_key, hit_count, window_started_at, locked_until, updated_at)
         VALUES (?, 1, ?, NULL, ?)
         ON DUPLICATE KEY UPDATE hit_count=1, window_started_at=VALUES(window_started_at), locked_until=NULL, updated_at=VALUES(updated_at)`,
        [cleanKey, nowStr, nowStr]
      );
      return { allowed: true, retryAfterSec: 0, locked: false };
    }

    const nextCount = Number(existing.hit_count || 0) + 1;
    const hitLimit = nextCount > maxRequests || (lockoutSec > 0 && nextCount >= maxRequests);
    const lockUntilStr = lockoutSec > 0 && nextCount >= maxRequests ? nowSql(lockoutSec * 1000) : null;

    await exec(
      'UPDATE auth_rate_limits SET hit_count=?, locked_until=?, updated_at=? WHERE bucket_key=?',
      [nextCount, lockUntilStr, nowStr, cleanKey]
    );

    if (hitLimit) {
      const retrySec = lockoutSec > 0 ? lockoutSec : Math.max(1, Math.ceil((winStartMs + windowSec * 1000 - nowMs) / 1000));
      return { allowed: false, retryAfterSec: retrySec, locked: Boolean(lockUntilStr) };
    }
    return { allowed: true, retryAfterSec: 0, locked: false };
  } catch {
    const mem = checkRateLimit(cleanKey, maxRequests, windowSec * 1000);
    return { allowed: mem.allowed, retryAfterSec: mem.retryAfterSec, locked: false };
  }
}

export async function resetDbRateLimit(bucketKey: string): Promise<void> {
  try {
    await exec('DELETE FROM auth_rate_limits WHERE bucket_key=?', [bucketKey.slice(0, 190)]);
  } catch {
    // non-fatal
  }
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || '127.0.0.1';
}

// ---------- Magic-Byte Validated Private File Storage ----------

export type ValidatedFileResult = {
  fileId: string;
  mimeType: string;
  ext: string;
  byteSize: number;
  diskPath: string;
  storageBackend: StorageBackend;
};

export async function validateAndStoreUpload(
  file: File,
  tenantId: string,
  options: { maxBytes?: number; allowPdf?: boolean } = {}
): Promise<ValidatedFileResult> {
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024; // 8 MB default
  if (file.size <= 0) throw new Error('Uploaded file is empty.');
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length < 12) throw new Error('Invalid or truncated binary file.');

  // Detect magic bytes strictly — SVG / XML / HTML are NEVER accepted
  let mimeType = '';
  let ext = '';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    mimeType = 'image/png';
    ext = 'png';
  } else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    mimeType = 'image/jpeg';
    ext = 'jpg';
  } else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    mimeType = 'image/webp';
    ext = 'webp';
  } else if (options.allowPdf && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    mimeType = 'application/pdf';
    ext = 'pdf';
  } else {
    throw new Error('Unsupported file format. Only verified PNG, JPEG, WebP, or PDF files are permitted (SVG is blocked for security).');
  }

  const fileId = 'fil-' + randomBytes(12).toString('hex');
  const stored = await storeBufferToBackend(buf, tenantId, fileId, ext, mimeType);

  return {
    fileId,
    mimeType,
    ext,
    byteSize: buf.length,
    diskPath: stored.diskPath,
    storageBackend: stored.storageBackend,
  };
}

// ---------- CSV Formula Injection Neutralizer ----------

export function sanitizeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) {
    return `'${s}`;
  }
  return s;
}

