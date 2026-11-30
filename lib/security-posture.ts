import { cookies } from 'next/headers';
import { q, one, inspectDatabaseTlsStatus } from './db';
import {
  getActiveKeyId,
  getPayloadKeyVersion,
  sha256Hex,
} from './security';
import { resolveSmtpTlsOptions } from './email';
import {
  Session,
  PlatformSession,
  TEAM_SESSION_COOKIE,
  PLATFORM_SESSION_COOKIE,
} from './session';

export async function getSecurityCenterState({
  s,
  ps,
}: {
  s: Session | null;
  ps: PlatformSession | null;
}) {
  const jar = await cookies();
  const teamHash = jar.get(TEAM_SESSION_COOKIE)?.value
    ? sha256Hex(jar.get(TEAM_SESSION_COOKIE)!.value)
    : null;
  const platHash = jar.get(PLATFORM_SESSION_COOKIE)?.value
    ? sha256Hex(jar.get(PLATFORM_SESSION_COOKIE)!.value)
    : null;

  const [teamUserRow, platUserRow, teamSessions, platSessions] = await Promise.all([
    s
      ? one<any>('SELECT id, email, role, mfa_enabled, mfa_recovery_hashes_json FROM users WHERE id=?', [
          s.user.id,
        ])
      : Promise.resolve(null),
    ps
      ? one<any>(
          'SELECT id, email, role, mfa_enabled, mfa_recovery_hashes_json FROM platform_users WHERE id=?',
          [ps.platformUserId]
        )
      : Promise.resolve(null),
    s
      ? q<any>(
          `SELECT id, token_hash, ip_address, user_agent, expires_at, created_at
             FROM user_sessions
            WHERE user_id=? AND revoked_at IS NULL AND expires_at > NOW()
            ORDER BY created_at DESC LIMIT 20`,
          [s.user.id]
        )
      : Promise.resolve([]),
    ps
      ? q<any>(
          `SELECT id, token_hash, ip_address, user_agent, expires_at, created_at
             FROM platform_sessions
            WHERE platform_user_id=? AND revoked_at IS NULL AND expires_at > NOW()
            ORDER BY created_at DESC LIMIT 20`,
          [ps.platformUserId]
        )
      : Promise.resolve([]),
  ]);

  const activeUserRow = teamUserRow || platUserRow;
  let recoveryCount = 0;
  if (activeUserRow?.mfa_recovery_hashes_json) {
    try {
      const arr =
        typeof activeUserRow.mfa_recovery_hashes_json === 'string'
          ? JSON.parse(activeUserRow.mfa_recovery_hashes_json)
          : activeUserRow.mfa_recovery_hashes_json;
      if (Array.isArray(arr)) recoveryCount = arr.length;
    } catch {
      recoveryCount = 0;
    }
  }

  const sessions = [
    ...platSessions.map(row => ({
      id: row.id,
      plane: 'Platform Control Plane',
      ip_address: row.ip_address || 'Unknown',
      user_agent: row.user_agent || 'Browser',
      created_at: row.created_at,
      expires_at: row.expires_at,
      isCurrent: Boolean(platHash && row.token_hash === platHash),
    })),
    ...teamSessions.map(row => ({
      id: row.id,
      plane: 'Tenant Workspace',
      ip_address: row.ip_address || 'Unknown',
      user_agent: row.user_agent || 'Browser',
      created_at: row.created_at,
      expires_at: row.expires_at,
      isCurrent: Boolean(teamHash && row.token_hash === teamHash),
    })),
  ];

  const isAdmin = Boolean(
    (s && (s.role === 'owner' || s.role === 'admin' || s.permissions.has('team:acl.manage'))) ||
      (ps && (ps.role === 'platform_super_admin' || ps.permissions.has('platform:users.manage')))
  );

  let posture: any = null;
  if (isAdmin) {
    const activeKeyId = getActiveKeyId();
    const targetPrefix = `v2:${activeKeyId}`;
    const [dbTls, tenantPolicy, triggerRow, cipherRows, teamMfaRows] = await Promise.all([
      inspectDatabaseTlsStatus().catch(() => ({
        configuredMode: 'unknown',
        serverSupportsSsl: 'UNKNOWN',
        requireSecureTransport: 'UNKNOWN',
        serverTlsVersions: '',
        activeCipher: '',
        activeTlsVersion: '',
      })),
      s
        ? one<{ require_admin_mfa: number; session_idle_timeout_minutes: number }>(
            'SELECT require_admin_mfa, session_idle_timeout_minutes FROM tenants WHERE id=?',
            [s.tenantId]
          )
        : Promise.resolve(null),
      one<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()'
      ),
      s
        ? q<{ ai_credentials_enc: string | null; osha_credentials_enc: string | null }>(
            'SELECT ai_credentials_enc, osha_credentials_enc FROM tenants WHERE id=?',
            [s.tenantId]
          )
        : q<{ ai_credentials_enc: string | null; osha_credentials_enc: string | null }>(
            'SELECT ai_credentials_enc, osha_credentials_enc FROM tenants'
          ),
      s
        ? q<{ mfa_enabled: number }>(
            "SELECT mfa_enabled FROM users WHERE tenant_id=? AND status='active'",
            [s.tenantId]
          )
        : q<{ mfa_enabled: number }>("SELECT mfa_enabled FROM platform_users WHERE status='active'"),
    ]);

    let totalEncryptedFields = 0;
    let unrotatedFields = 0;
    for (const r of cipherRows) {
      for (const val of [r.ai_credentials_enc, r.osha_credentials_enc]) {
        if (val) {
          totalEncryptedFields++;
          if (getPayloadKeyVersion(val) !== targetPrefix) unrotatedFields++;
        }
      }
    }

    const smtpHost = process.env.SMTP_HOST || '127.0.0.1';
    const smtpTls = resolveSmtpTlsOptions(smtpHost);

    posture = {
      dbTls,
      smtpTls: {
        host: smtpHost,
        minVersion: smtpTls.minVersion,
        rejectUnauthorized: smtpTls.rejectUnauthorized,
      },
      activeKeyVersion: targetPrefix,
      totalEncryptedFields,
      unrotatedFields,
      triggerCount: Number(triggerRow?.cnt || 0),
      mfaTotalUsers: teamMfaRows.length,
      mfaEnabledUsers: teamMfaRows.filter(u => Boolean(u.mfa_enabled)).length,
      requireAdminMfa: Boolean(tenantPolicy?.require_admin_mfa),
      sessionIdleTimeoutMinutes: Number(tenantPolicy?.session_idle_timeout_minutes || 480),
    };
  }

  return {
    identity: {
      email: s?.user.email || ps?.user.email || '',
      name: s?.user.name || ps?.user.name || '',
      hasTeamSession: Boolean(s),
      hasPlatformSession: Boolean(ps),
      mfaEnabled: Boolean(teamUserRow?.mfa_enabled || platUserRow?.mfa_enabled),
      recoveryCodesRemaining: recoveryCount,
    },
    sessions,
    isAdmin,
    posture,
  };
}
