import fs from 'node:fs';
import mysql, { type PoolOptions } from 'mysql2/promise';

export type DbSslMode = 'disabled' | 'encrypt_only' | 'verify_ca';

export function resolveConfiguredDbSslMode(env: Record<string, string | undefined> = process.env): DbSslMode {
  const raw = String(env.DATABASE_SSL_MODE || '').trim().toLowerCase();
  if (raw === 'verify_ca' || raw === 'encrypt_only' || raw === 'disabled') {
    return raw;
  }
  if (env.DATABASE_SSL_CA || env.DATABASE_SSL_CA_PATH) {
    return 'verify_ca';
  }
  return 'disabled';
}

export function resolveDbSslOptions(env: Record<string, string | undefined> = process.env): PoolOptions['ssl'] | undefined {
  const mode = resolveConfiguredDbSslMode(env);
  if (mode === 'disabled') return undefined;
  if (mode === 'encrypt_only') {
    return {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: false,
    };
  }
  let ca: string | undefined;
  if (env.DATABASE_SSL_CA && env.DATABASE_SSL_CA.trim()) {
    ca = env.DATABASE_SSL_CA.replace(/\\n/g, '\n');
  } else if (env.DATABASE_SSL_CA_PATH && env.DATABASE_SSL_CA_PATH.trim()) {
    ca = fs.readFileSync(env.DATABASE_SSL_CA_PATH.trim(), 'utf8');
  }
  return {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
  };
}

const g = globalThis as unknown as { __pool?: mysql.Pool };

export function parseDbConfig(rawUrl?: string): PoolOptions {
  if (!rawUrl) {
    throw new Error('DATABASE_URL environment variable is not set.');
  }
  const u = new URL(rawUrl);
  const ssl = resolveDbSslOptions(process.env);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    connectionLimit: 10,
    connectTimeout: 8000,
    dateStrings: true,
    namedPlaceholders: false,
    ...(ssl ? { ssl } : {}),
  };
}

export function getPool(): mysql.Pool {
  if (!g.__pool) {
    g.__pool = mysql.createPool(parseDbConfig(process.env.DATABASE_URL));
  }
  return g.__pool;
}

export async function q<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await getPool().query(sql, params);
  return rows as T[];
}

export async function one<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(sql, params);
  return rows[0] ?? null;
}

export async function exec(sql: string, params: unknown[] = []) {
  const [res] = await getPool().query(sql, params);
  return res;
}

export async function inspectDatabaseTlsStatus() {
  const configuredMode = resolveConfiguredDbSslMode(process.env);
  const [vars, status] = await Promise.all([
    q<{ Variable_name: string; Value: string }>(
      "SHOW VARIABLES WHERE Variable_name IN ('have_ssl','require_secure_transport','tls_version')"
    ),
    q<{ Variable_name: string; Value: string }>(
      "SHOW STATUS WHERE Variable_name IN ('Ssl_cipher','Ssl_version')"
    ),
  ]);
  const vMap = Object.fromEntries(vars.map(r => [r.Variable_name, r.Value]));
  const sMap = Object.fromEntries(status.map(r => [r.Variable_name, r.Value]));
  return {
    configuredMode,
    serverSupportsSsl: vMap.have_ssl || 'UNKNOWN',
    requireSecureTransport: vMap.require_secure_transport || 'OFF',
    serverTlsVersions: vMap.tls_version || '',
    activeCipher: sMap.Ssl_cipher || '',
    activeTlsVersion: sMap.Ssl_version || '',
  };
}

export function nowSql(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace('T', ' ');
}

export async function audit(
  tenantId: string,
  actor: string | null,
  action: string,
  entity: string,
  entityId: string,
  detail?: unknown,
  impersonatedByPlatformUserId?: string | null
) {
  await q(
    'INSERT INTO audit_log (tenant_id, actor_user_id, impersonated_by_platform_user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?,?)',
    [
      tenantId,
      actor,
      impersonatedByPlatformUserId ?? null,
      action,
      entity,
      entityId,
      detail ? JSON.stringify(detail) : null,
    ]
  );
}

export async function platformAudit(
  actorPlatformUserId: string | null,
  action: string,
  targetTenantId: string | null,
  entity: string,
  entityId: string,
  detail?: unknown
) {
  await q(
    'INSERT INTO platform_audit_log (actor_platform_user_id, action, target_tenant_id, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
    [
      actorPlatformUserId,
      action,
      targetTenantId,
      entity,
      entityId,
      detail ? JSON.stringify(detail) : null,
    ]
  );
}
