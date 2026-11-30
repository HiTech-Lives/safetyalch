// Zero-dependency AES-256-GCM Secret Key Rotation & Re-Wrap Script
import 'dotenv/config';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import mysql from 'mysql2/promise';

const KEY_ID = (process.env.APP_ENCRYPTION_KEY_ID || 'k1').replace(/[^a-zA-Z0-9_-]/g, '') || 'k1';
const ACTIVE_SEED = process.env.APP_ENCRYPTION_KEY || process.env.DATABASE_URL || 'sa-dev-fallback-master-secret-v003';

function parsePrevEntries() {
  const raw = process.env.APP_ENCRYPTION_KEY_PREVIOUS;
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => {
      const eq = x.indexOf('=');
      return eq > 0 && /^[a-zA-Z0-9_-]+$/.test(x.slice(0, eq))
        ? { keyId: x.slice(0, eq), secret: x.slice(eq + 1) }
        : { secret: x };
    });
}

const deriveV2 = (seed, kid) => scryptSync(seed, `safety-alchemist-v004-aes-gcm:${kid}`, 32);
const deriveV1 = seed => scryptSync(seed, 'safety-alchemist-v003-aes-gcm', 32);

function decryptAny(payload) {
  if (!payload) return '';
  const prev = parsePrevEntries();
  if (payload.startsWith('v2:')) {
    const parts = payload.split(':');
    if (parts.length !== 5) return '';
    const [, kid, ivHex, tagHex, dataHex] = parts;
    const keys = [
      deriveV2(ACTIVE_SEED, kid),
      ...prev.filter(e => !e.keyId || e.keyId === kid).map(e => deriveV2(e.secret, kid)),
      ...prev.map(e => deriveV2(e.secret, e.keyId || KEY_ID)),
    ];
    for (const k of keys) {
      try {
        const d = createDecipheriv('aes-256-gcm', k, Buffer.from(ivHex, 'hex'));
        d.setAuthTag(Buffer.from(tagHex, 'hex'));
        return Buffer.concat([d.update(Buffer.from(dataHex, 'hex')), d.final()]).toString('utf8');
      } catch {}
    }
    return '';
  }
  if (payload.startsWith('v1:')) {
    const parts = payload.split(':');
    if (parts.length !== 4) return '';
    const keys = [deriveV1(ACTIVE_SEED), ...prev.map(e => deriveV1(e.secret))];
    for (const k of keys) {
      try {
        const d = createDecipheriv('aes-256-gcm', k, Buffer.from(parts[1], 'hex'));
        d.setAuthTag(Buffer.from(parts[2], 'hex'));
        return Buffer.concat([d.update(Buffer.from(parts[3], 'hex')), d.final()]).toString('utf8');
      } catch {}
    }
  }
  return '';
}

function encryptV2(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', deriveV2(ACTIVE_SEED, KEY_ID), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v2:${KEY_ID}:${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

function parseDbConfig(rawUrl) {
  if (!rawUrl) throw new Error('DATABASE_URL is not set');
  const u = new URL(rawUrl);
  const mode = String(process.env.DATABASE_SSL_MODE || '').toLowerCase();
  const ssl =
    mode === 'encrypt_only'
      ? { minVersion: 'TLSv1.2', rejectUnauthorized: false }
      : mode === 'verify_ca'
      ? {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
          ...(process.env.DATABASE_SSL_CA_PATH ? { ca: fs.readFileSync(process.env.DATABASE_SSL_CA_PATH, 'utf8') } : {}),
        }
      : undefined;
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    ...(ssl ? { ssl } : {}),
  };
}

async function main() {
  const conn = await mysql.createConnection(parseDbConfig(process.env.DATABASE_URL));
  let updated = 0;
  try {
    const targetPrefix = `v2:${KEY_ID}:`;
    const [tenants] = await conn.query('SELECT id, ai_credentials_enc, osha_credentials_enc FROM tenants');
    for (const t of tenants) {
      for (const col of ['ai_credentials_enc', 'osha_credentials_enc']) {
        if (t[col] && !t[col].startsWith(targetPrefix)) {
          const plain = decryptAny(t[col]);
          if (plain) {
            await conn.query(`UPDATE tenants SET \`${col}\`=? WHERE id=?`, [encryptV2(plain), t.id]);
            updated++;
          }
        }
      }
    }
    for (const tbl of ['users', 'platform_users']) {
      const [rows] = await conn.query(`SELECT id, mfa_totp_secret_enc FROM \`${tbl}\` WHERE mfa_totp_secret_enc IS NOT NULL`);
      for (const r of rows) {
        if (!r.mfa_totp_secret_enc.startsWith(targetPrefix)) {
          const plain = decryptAny(r.mfa_totp_secret_enc);
          if (plain) {
            await conn.query(`UPDATE \`${tbl}\` SET mfa_totp_secret_enc=? WHERE id=?`, [encryptV2(plain), r.id]);
            updated++;
          }
        }
      }
    }
    console.log(`Key rotation check complete on active key v2:${KEY_ID}. Re-wrapped ${updated} ciphertext field(s).`);
  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error('Key rotation failed:', err);
  process.exit(1);
});
