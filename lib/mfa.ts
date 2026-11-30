import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sha256Hex } from './security';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(str: string): Buffer {
  const cleaned = String(str || '')
    .toUpperCase()
    .replace(/=+$/g, '')
    .replace(/[\s-]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid Base32 TOTP secret.');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(byteLen = 20): string {
  return base32Encode(randomBytes(byteLen));
}

export function formatTotpSecretForDisplay(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

export function buildOtpAuthUri({
  secret,
  accountEmail,
  issuer = 'The Safety Alchemist',
}: {
  secret: string;
  accountEmail: string;
  issuer?: string;
}): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountEmail)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpToken(
  secret: string,
  timestampMs = Date.now(),
  stepSec = 30,
  digits = 6
): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function verifyTotpToken(
  secret: string,
  token: string,
  windowSteps = 1,
  timestampMs = Date.now()
): boolean {
  const normalized = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const tokenBuf = Buffer.from(normalized, 'utf8');

  let matched = false;
  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const candidate = computeTotpToken(secret, timestampMs + offset * 30_000);
    const candBuf = Buffer.from(candidate, 'utf8');
    if (candBuf.length === tokenBuf.length && timingSafeEqual(candBuf, tokenBuf)) {
      matched = true;
    }
  }
  return matched;
}

export function generateRecoveryCodes(count = 8): { plainCodes: string[]; hashes: string[] } {
  const plainCodes: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plainCodes.push(formatted);
    hashes.push(sha256Hex(raw));
  }
  return { plainCodes, hashes };
}

export function consumeRecoveryCode(
  code: string,
  storedHashes: unknown
): { matched: boolean; remainingHashes: string[] } {
  const list = Array.isArray(storedHashes) ? storedHashes.map(String) : [];
  const normalized = String(code || '').toUpperCase().replace(/[^A-F0-9]/g, '');
  if (normalized.length < 8) return { matched: false, remainingHashes: list };
  const targetHash = sha256Hex(normalized);
  const idx = list.indexOf(targetHash);
  if (idx === -1) return { matched: false, remainingHashes: list };
  return {
    matched: true,
    remainingHashes: [...list.slice(0, idx), ...list.slice(idx + 1)],
  };
}
