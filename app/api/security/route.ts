import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { q, one, exec, audit, platformAudit, nowSql } from '@/lib/db';
import {
  getOptionalSession,
  getOptionalPlatformSession,
  apiErrorResponse,
  TEAM_SESSION_COOKIE,
  PLATFORM_SESSION_COOKIE,
} from '@/lib/session';
import {
  verifySameOrigin,
  sha256Hex,
  encryptSecret,
  decryptSecret,
  rewrapSecret,
} from '@/lib/security';
import {
  generateTotpSecret,
  formatTotpSecretForDisplay,
  buildOtpAuthUri,
  verifyTotpToken,
  generateRecoveryCodes,
  consumeRecoveryCode,
} from '@/lib/mfa';
import { getSecurityCenterState } from '@/lib/security-posture';

export async function GET() {
  try {
    const [s, ps] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
    if (!s && !ps) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    const state = await getSecurityCenterState({ s, ps });
    return NextResponse.json({ ok: true, state });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const csrf = verifySameOrigin(req);
    if (!csrf.ok) return NextResponse.json({ error: csrf.error }, { status: 403 });

    const [s, ps] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
    if (!s && !ps) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const body = await req.json();
    const { action } = body as { action: string };
    const email = s?.user.email || ps!.user.email;

    if (action === 'begin_mfa_setup') {
      const secret = generateTotpSecret(20);
      return NextResponse.json({
        ok: true,
        secret,
        formattedSecret: formatTotpSecretForDisplay(secret),
        otpauthUri: buildOtpAuthUri({ secret, accountEmail: email }),
      });
    }

    if (action === 'confirm_mfa_setup') {
      const secret = String(body.secret || '').trim().toUpperCase();
      const code = String(body.code || '').trim();
      if (!secret || !verifyTotpToken(secret, code)) {
        return NextResponse.json(
          { error: 'Invalid 6-digit authenticator verification code. Confirm device clock sync and retry.' },
          { status: 400 }
        );
      }

      const encSecret = encryptSecret(secret);
      const { plainCodes, hashes } = generateRecoveryCodes(8);
      const hashesJson = JSON.stringify(hashes);

      if (s) {
        await exec(
          'UPDATE users SET mfa_enabled=1, mfa_totp_secret_enc=?, mfa_recovery_hashes_json=? WHERE id=?',
          [encSecret, hashesJson, s.user.id]
        );
        await audit(s.tenantId, s.user.id, 'security.mfa_enabled', 'user', s.user.id, { method: 'totp' });
      }
      if (ps) {
        await exec(
          'UPDATE platform_users SET mfa_enabled=1, mfa_totp_secret_enc=?, mfa_recovery_hashes_json=? WHERE id=?',
          [encSecret, hashesJson, ps.platformUserId]
        );
        await platformAudit(ps.platformUserId, 'security.mfa_enabled', null, 'platform_user', ps.platformUserId, {
          method: 'totp',
        });
      }

      return NextResponse.json({
        ok: true,
        recoveryCodes: plainCodes,
        message: 'Two-factor TOTP authenticator enabled. Store your backup recovery codes safely.',
      });
    }

    if (action === 'disable_mfa') {
      const code = String(body.code || '').trim();
      if (!code) {
        return NextResponse.json({ error: 'Current 6-digit code or recovery code is required to disable MFA.' }, { status: 400 });
      }

      const teamHolder = s
        ? await one<any>('SELECT id, mfa_totp_secret_enc, mfa_recovery_hashes_json FROM users WHERE id=?', [s.user.id])
        : null;
      const platHolder = ps
        ? await one<any>('SELECT id, mfa_totp_secret_enc, mfa_recovery_hashes_json FROM platform_users WHERE id=?', [
            ps.platformUserId,
          ])
        : null;

      let verified = false;
      for (const h of [teamHolder, platHolder]) {
        if (!h?.mfa_totp_secret_enc) continue;
        const sec = decryptSecret(h.mfa_totp_secret_enc);
        if (sec && verifyTotpToken(sec, code)) {
          verified = true;
          break;
        }
        const hashes =
          typeof h.mfa_recovery_hashes_json === 'string'
            ? JSON.parse(h.mfa_recovery_hashes_json || '[]')
            : h.mfa_recovery_hashes_json;
        if (consumeRecoveryCode(code, hashes).matched) {
          verified = true;
          break;
        }
      }

      if (!verified) {
        return NextResponse.json({ error: 'Invalid verification code.' }, { status: 403 });
      }

      if (s) {
        await exec('UPDATE users SET mfa_enabled=0, mfa_totp_secret_enc=NULL, mfa_recovery_hashes_json=NULL WHERE id=?', [
          s.user.id,
        ]);
        await audit(s.tenantId, s.user.id, 'security.mfa_disabled', 'user', s.user.id);
      }
      if (ps) {
        await exec(
          'UPDATE platform_users SET mfa_enabled=0, mfa_totp_secret_enc=NULL, mfa_recovery_hashes_json=NULL WHERE id=?',
          [ps.platformUserId]
        );
        await platformAudit(ps.platformUserId, 'security.mfa_disabled', null, 'platform_user', ps.platformUserId);
      }
      return NextResponse.json({ ok: true, message: 'Two-factor authentication disabled.' });
    }

    if (action === 'revoke_other_sessions') {
      const jar = await cookies();
      const now = nowSql();
      const curTeamHash = jar.get(TEAM_SESSION_COOKIE)?.value ? sha256Hex(jar.get(TEAM_SESSION_COOKIE)!.value) : '';
      const curPlatHash = jar.get(PLATFORM_SESSION_COOKIE)?.value
        ? sha256Hex(jar.get(PLATFORM_SESSION_COOKIE)!.value)
        : '';

      if (s) {
        await exec(
          'UPDATE user_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL AND token_hash <> ?',
          [now, s.user.id, curTeamHash]
        );
        await audit(s.tenantId, s.user.id, 'security.sessions_revoked', 'user', s.user.id);
      }
      if (ps) {
        await exec(
          'UPDATE platform_sessions SET revoked_at=? WHERE platform_user_id=? AND revoked_at IS NULL AND token_hash <> ?',
          [now, ps.platformUserId, curPlatHash]
        );
        await platformAudit(ps.platformUserId, 'security.sessions_revoked', null, 'platform_user', ps.platformUserId);
      }
      return NextResponse.json({ ok: true, message: 'All other active browser sessions have been signed out.' });
    }

    if (action === 'save_workspace_policy') {
      if (!s || (s.role !== 'owner' && s.role !== 'admin')) {
        return NextResponse.json({ error: 'Workspace Owner or Admin role required.' }, { status: 403 });
      }
      const requireAdminMfa = body.requireAdminMfa ? 1 : 0;
      const idleMins = Math.max(15, Math.min(10080, Number(body.sessionIdleTimeoutMinutes || 480)));
      await exec('UPDATE tenants SET require_admin_mfa=?, session_idle_timeout_minutes=? WHERE id=?', [
        requireAdminMfa,
        idleMins,
        s.tenantId,
      ]);
      await audit(s.tenantId, s.user.id, 'security.policy_updated', 'tenant', s.tenantId, {
        requireAdminMfa,
        idleMins,
      });
      return NextResponse.json({ ok: true, message: 'Workspace MFA & session policy saved.' });
    }

    if (action === 'rewrap_secrets') {
      const canRotate = Boolean(
        (s && s.role === 'owner') || (ps && ps.role === 'platform_super_admin')
      );
      if (!canRotate) {
        return NextResponse.json(
          { error: 'Workspace Owner or Platform Super-Admin required to rotate encrypted envelopes.' },
          { status: 403 }
        );
      }

      let rewrappedCount = 0;
      const tenantFilter = s && !ps ? 'WHERE id=?' : '';
      const tenantParams = s && !ps ? [s.tenantId] : [];
      const tenants = await q<{ id: string; ai_credentials_enc: string | null; osha_credentials_enc: string | null }>(
        `SELECT id, ai_credentials_enc, osha_credentials_enc FROM tenants ${tenantFilter}`,
        tenantParams
      );
      for (const t of tenants) {
        for (const col of ['ai_credentials_enc', 'osha_credentials_enc'] as const) {
          const res = rewrapSecret(t[col]);
          if (res.changed) {
            await exec(`UPDATE tenants SET \`${col}\`=? WHERE id=?`, [res.value, t.id]);
            rewrappedCount++;
          }
        }
      }

      const mfaRows = await q<{ id: string; mfa_totp_secret_enc: string | null }>(
        s && !ps
          ? 'SELECT id, mfa_totp_secret_enc FROM users WHERE tenant_id=? AND mfa_totp_secret_enc IS NOT NULL'
          : 'SELECT id, mfa_totp_secret_enc FROM users WHERE mfa_totp_secret_enc IS NOT NULL',
        s && !ps ? [s.tenantId] : []
      );
      for (const u of mfaRows) {
        const res = rewrapSecret(u.mfa_totp_secret_enc);
        if (res.changed) {
          await exec('UPDATE users SET mfa_totp_secret_enc=? WHERE id=?', [res.value, u.id]);
          rewrappedCount++;
        }
      }

      if (ps) {
        const platMfaRows = await q<{ id: string; mfa_totp_secret_enc: string | null }>(
          'SELECT id, mfa_totp_secret_enc FROM platform_users WHERE mfa_totp_secret_enc IS NOT NULL'
        );
        for (const pu of platMfaRows) {
          const res = rewrapSecret(pu.mfa_totp_secret_enc);
          if (res.changed) {
            await exec('UPDATE platform_users SET mfa_totp_secret_enc=? WHERE id=?', [res.value, pu.id]);
            rewrappedCount++;
          }
        }
        await platformAudit(ps.platformUserId, 'security.keys_rewrapped', s?.tenantId ?? null, 'keyring', 'active', {
          rewrappedCount,
        });
      } else if (s) {
        await audit(s.tenantId, s.user.id, 'security.keys_rewrapped', 'keyring', 'active', { rewrappedCount });
      }

      return NextResponse.json({
        ok: true,
        rewrappedCount,
        message: `Key rotation check completed: re-wrapped ${rewrappedCount} encrypted credential envelope(s) onto active key.`,
      });
    }

    return NextResponse.json({ error: 'Unknown security action.' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
