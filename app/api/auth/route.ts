import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { randomUUID, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { q, one, audit, platformAudit, nowSql } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth';
import { sendMail } from '@/lib/email';
import {
  generateOpaqueToken,
  sha256Hex,
  verifySameOrigin,
  checkDbRateLimit,
  isDbBucketLocked,
  resetDbRateLimit,
  decryptSecret,
  validatePasswordStrength,
  getClientIp,
} from '@/lib/security';
import { verifyTotpToken, consumeRecoveryCode } from '@/lib/mfa';
import {
  TEAM_SESSION_COOKIE,
  PLATFORM_SESSION_COOKIE,
  IMPERSONATION_COOKIE,
  PORTAL_SESSION_COOKIE,
  getOptionalSession,
  getOptionalPlatformSession,
  isDemoModeEnabled,
  sessionCookieOptions,
} from '@/lib/session';
import { listUserWorkspaces } from '@/lib/queries';

const TEAM_MAX_AGE = 7 * 86400; // 7 days
const PLAT_MAX_AGE = 7 * 86400; // 7 days (matches TEAM_MAX_AGE for dual-plane SSO parity)

async function applyGroupPreset(tenantId: string, presetKey: string) {
  try {
    const raw = await fs.readFile(path.join(process.cwd(), 'data', 'v003_industries.json'), 'utf8');
    const data = JSON.parse(raw);
    const preset = data.groupPresets?.[presetKey];
    if (!preset) return;
    await q('UPDATE tenants SET group_label=? WHERE id=?', [preset.label || 'Portfolio Groups', tenantId]);
    for (const g of preset.groups || []) {
      await q(
        `INSERT IGNORE INTO tenant_member_groups (id, tenant_id, code, name, group_type, accent_color, billing_mode, sort_order, is_active)
         VALUES (?,?,?,?,?,?,?,?,1)`,
        [randomUUID(), tenantId, g.code, g.name, g.group_type, g.accent_color, g.billing_mode, g.sort_order]
      );
    }
    for (const rt of preset.relationshipTypes || []) {
      await q(
        `INSERT IGNORE INTO tenant_relationship_types (id, tenant_id, code, label, rolls_up_analytics)
         VALUES (?,?,?,?,?)`,
        [randomUUID(), tenantId, rt.code, rt.label, rt.rolls_up_analytics ? 1 : 0]
      );
    }
  } catch {
    // Non-fatal if preset file unavailable
  }
}

export async function POST(req: Request) {
  const csrf = verifySameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.error }, { status: 403 });
  }

  const ip = getClientIp(req);
  const body = await req.json();
  const { action } = body as { action: string };
  const jar = await cookies();
  const ua = (req.headers.get('user-agent') || '').slice(0, 250);

  // Clear legacy v0.0.2 unsigned cookies on any auth action
  const clearLegacyCookies = () => {
    jar.delete('sa_user_id');
    jar.delete('demo_tenant');
    jar.delete('demo_role');
  };

  async function issueSessionAndRespond(opts: {
    platRow: any | null;
    platVerified: boolean;
    verifiedTenantUsers: any[];
    requestedTenantId: string | null;
    preferPlatform: boolean;
    nextRaw: unknown;
  }) {
    clearLegacyCookies();
    jar.delete(IMPERSONATION_COOKIE);

    if (opts.platVerified && opts.platRow) {
      const rawPlat = generateOpaqueToken();
      await q(
        `INSERT INTO platform_sessions (id, platform_user_id, token_hash, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?)`,
        [randomUUID(), opts.platRow.id, sha256Hex(rawPlat), ip, ua, nowSql(PLAT_MAX_AGE * 1000)]
      );
      jar.set(PLATFORM_SESSION_COOKIE, rawPlat, sessionCookieOptions(PLAT_MAX_AGE));
      await platformAudit(opts.platRow.id, 'platform.login', null, 'platform_user', opts.platRow.id, {
        email: opts.platRow.email,
      });
    } else {
      jar.delete(PLATFORM_SESSION_COOKIE);
    }

    const safeNext =
      typeof opts.nextRaw === 'string' && opts.nextRaw.startsWith('/') && !opts.nextRaw.startsWith('//')
        ? opts.nextRaw
        : null;

    const enterPlatformDirectly =
      opts.platVerified && (opts.preferPlatform || safeNext === '/platform' || opts.verifiedTenantUsers.length === 0);

    let chosenUser: any = null;
    if (opts.verifiedTenantUsers.length > 0 && !enterPlatformDirectly) {
      chosenUser =
        (opts.requestedTenantId && opts.verifiedTenantUsers.find(u => u.tenant_id === opts.requestedTenantId)) ||
        opts.verifiedTenantUsers[0];
      const rawTeam = generateOpaqueToken();
      await q(
        `INSERT INTO user_sessions (id, tenant_id, user_id, token_hash, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?,?)`,
        [randomUUID(), chosenUser.tenant_id, chosenUser.id, sha256Hex(rawTeam), ip, ua, nowSql(TEAM_MAX_AGE * 1000)]
      );
      jar.set(TEAM_SESSION_COOKIE, rawTeam, sessionCookieOptions(TEAM_MAX_AGE));
      await audit(chosenUser.tenant_id, chosenUser.id, 'user.login', 'user', chosenUser.id, { email: chosenUser.email });
    } else {
      jar.delete(TEAM_SESSION_COOKIE);
    }

    let redirectTo = '/today';
    if (enterPlatformDirectly) {
      redirectTo = '/platform';
    } else if (safeNext) {
      redirectTo = safeNext;
    }

    return NextResponse.json({
      ok: true,
      redirectTo,
      workspaces: {
        platform: opts.platVerified && opts.platRow
          ? { id: opts.platRow.id, name: opts.platRow.name, role: opts.platRow.role }
          : null,
        tenants: opts.verifiedTenantUsers.map(u => ({
          tenantId: u.tenant_id,
          tenantName: u.tenant_name,
          role: u.role,
          accent: u.tenant_accent,
        })),
      },
      user: chosenUser
        ? { id: chosenUser.id, name: chosenUser.name, role: chosenUser.role, tenantId: chosenUser.tenant_id }
        : { id: opts.platRow.id, name: opts.platRow.name, role: opts.platRow.role, tenantId: null },
    });
  }

  if (action === 'sso_lookup') {
    const rl = await checkDbRateLimit(`sso:${ip}`, 30, 5 * 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: `Too many requests. Retry in ${rl.retryAfterSec}s.` }, { status: 429 });
    }
    const emailOrDomain = String(body.email || body.domain || '').trim().toLowerCase();
    const domain = emailOrDomain.includes('@') ? emailOrDomain.split('@')[1] : emailOrDomain;
    if (!domain) return NextResponse.json({ ssoAvailable: false });

    const tenant = await one<any>(
      "SELECT id, name, custom_domain, sso_config_json FROM tenants WHERE status <> 'suspended' AND custom_domain = ? LIMIT 1",
      [domain]
    );
    if (!tenant) return NextResponse.json({ ssoAvailable: false });
    let ssoCfg: any = null;
    if (typeof tenant.sso_config_json === 'string' && tenant.sso_config_json.trim()) {
      try { ssoCfg = JSON.parse(tenant.sso_config_json); } catch { ssoCfg = null; }
    } else if (tenant.sso_config_json && typeof tenant.sso_config_json === 'object') {
      ssoCfg = tenant.sso_config_json;
    }
    if (!ssoCfg?.enabled) return NextResponse.json({ ssoAvailable: false, tenantName: tenant.name });
    return NextResponse.json({
      ssoAvailable: true,
      tenantId: tenant.id,
      tenantName: tenant.name,
      providerName: ssoCfg.providerName || 'Enterprise OIDC / SAML SSO',
      authorizationUrl: ssoCfg.authorizationUrl || null,
    });
  }

  if (action === 'login') {
    const rl = await checkDbRateLimit(`login:ip:${ip}`, 20, 5 * 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many sign-in attempts. Please wait ${rl.retryAfterSec} seconds.` },
        { status: 429 }
      );
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const requestedTenantId = body.tenantId ? String(body.tenantId) : null;
    const preferPlatform = Boolean(body.preferPlatform);

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const acctLock = await isDbBucketLocked(`login:acct:${email}`);
    if (acctLock.locked) {
      return NextResponse.json(
        { error: `Account temporarily locked after repeated failures. Retry in ${acctLock.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const [platRow, tenantUsers] = await Promise.all([
      one<any>("SELECT * FROM platform_users WHERE LOWER(email)=? AND status='active' LIMIT 1", [email]),
      q<any>(
        `SELECT u.*, t.name AS tenant_name, t.accent AS tenant_accent
           FROM users u
           JOIN tenants t ON t.id = u.tenant_id
          WHERE LOWER(u.email)=? AND u.status='active' AND t.status <> 'suspended'
          ORDER BY t.name`,
        [email]
      ),
    ]);

    const platVerified = Boolean(platRow && verifyPassword(password, platRow.password_hash));
    const verifiedTenantUsers = tenantUsers.filter(u => verifyPassword(password, u.password_hash));

    if (!platVerified && verifiedTenantUsers.length === 0) {
      const failState = await checkDbRateLimit(`login:acct:${email}`, 8, 15 * 60, 15 * 60);
      if (failState.locked) {
        return NextResponse.json(
          { error: `Account temporarily locked after too many failed attempts. Retry in ${failState.retryAfterSec}s.` },
          { status: 429 }
        );
      }
      const hint = isDemoModeEnabled() ? ' (Demo password: safetyalchemist)' : '';
      return NextResponse.json({ error: `Invalid email or password.${hint}` }, { status: 401 });
    }

    await resetDbRateLimit(`login:acct:${email}`);

    const mfaEnabled =
      Boolean(platVerified && platRow?.mfa_enabled && platRow?.mfa_totp_secret_enc) ||
      verifiedTenantUsers.some(u => u.mfa_enabled && u.mfa_totp_secret_enc);

    if (mfaEnabled) {
      const rawChallenge = generateOpaqueToken();
      await q(
        `INSERT INTO mfa_login_challenges
          (id, challenge_token_hash, email, platform_user_id, requested_tenant_id, prefer_platform, next_path, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          randomUUID(),
          sha256Hex(rawChallenge),
          email,
          platVerified && platRow ? platRow.id : null,
          requestedTenantId,
          preferPlatform ? 1 : 0,
          typeof body.next === 'string' && body.next.startsWith('/') && !body.next.startsWith('//') ? body.next : null,
          ip,
          ua,
          nowSql(5 * 60 * 1000),
        ]
      );
      return NextResponse.json({
        ok: true,
        mfaRequired: true,
        challengeToken: rawChallenge,
        email,
      });
    }

    return issueSessionAndRespond({
      platRow,
      platVerified,
      verifiedTenantUsers,
      requestedTenantId,
      preferPlatform,
      nextRaw: body.next,
    });
  }

  if (action === 'verify_mfa_login') {
    const rl = await checkDbRateLimit(`mfa:ip:${ip}`, 15, 5 * 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: `Too many MFA attempts. Wait ${rl.retryAfterSec}s.` }, { status: 429 });
    }

    const challengeToken = String(body.challengeToken || '');
    const code = String(body.code || '').trim();
    if (!challengeToken || !code) {
      return NextResponse.json({ error: 'MFA challenge token and verification code are required.' }, { status: 400 });
    }

    const tokenHash = sha256Hex(challengeToken);
    const challenge = await one<any>(
      'SELECT * FROM mfa_login_challenges WHERE challenge_token_hash=? AND consumed_at IS NULL AND expires_at > ? LIMIT 1',
      [tokenHash, nowSql()]
    );
    if (!challenge || Number(challenge.attempts || 0) >= 5) {
      return NextResponse.json({ error: 'MFA challenge expired or locked. Please sign in again.' }, { status: 401 });
    }

    await q('UPDATE mfa_login_challenges SET attempts = attempts + 1 WHERE id=?', [challenge.id]);

    const [platRow, tenantUsers] = await Promise.all([
      challenge.platform_user_id
        ? one<any>("SELECT * FROM platform_users WHERE id=? AND status='active' LIMIT 1", [challenge.platform_user_id])
        : Promise.resolve(null),
      q<any>(
        `SELECT u.*, t.name AS tenant_name, t.accent AS tenant_accent
           FROM users u
           JOIN tenants t ON t.id = u.tenant_id
          WHERE LOWER(u.email)=? AND u.status='active' AND t.status <> 'suspended'
          ORDER BY t.name`,
        [challenge.email]
      ),
    ]);

    const mfaHolders: { table: 'platform_users' | 'users'; row: any }[] = [];
    if (platRow?.mfa_enabled && platRow?.mfa_totp_secret_enc) {
      mfaHolders.push({ table: 'platform_users', row: platRow });
    }
    for (const u of tenantUsers) {
      if (u.mfa_enabled && u.mfa_totp_secret_enc) {
        mfaHolders.push({ table: 'users', row: u });
      }
    }

    let validMfa = false;
    for (const holder of mfaHolders) {
      const secret = decryptSecret(holder.row.mfa_totp_secret_enc);
      if (secret && verifyTotpToken(secret, code)) {
        validMfa = true;
        break;
      }
      const parsedHashes =
        typeof holder.row.mfa_recovery_hashes_json === 'string'
          ? JSON.parse(holder.row.mfa_recovery_hashes_json || '[]')
          : holder.row.mfa_recovery_hashes_json;
      const recRes = consumeRecoveryCode(code, parsedHashes);
      if (recRes.matched) {
        validMfa = true;
        await q(`UPDATE \`${holder.table}\` SET mfa_recovery_hashes_json=? WHERE id=?`, [
          JSON.stringify(recRes.remainingHashes),
          holder.row.id,
        ]);
        break;
      }
    }

    if (!validMfa) {
      return NextResponse.json({ error: 'Invalid authenticator or recovery code.' }, { status: 401 });
    }

    await q('UPDATE mfa_login_challenges SET consumed_at=? WHERE id=?', [nowSql(), challenge.id]);

    return issueSessionAndRespond({
      platRow,
      platVerified: Boolean(platRow),
      verifiedTenantUsers: tenantUsers,
      requestedTenantId: challenge.requested_tenant_id,
      preferPlatform: Boolean(challenge.prefer_platform),
      nextRaw: challenge.next_path,
    });
  }

  if (action === 'switch_workspace') {
    const [teamSess, platSess] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
    const verifiedEmail = platSess?.user.email || teamSess?.user.email;
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required to switch workspaces.' }, { status: 401 });
    }

    // End any active support impersonation when switching workspaces explicitly
    const rawImp = jar.get(IMPERSONATION_COOKIE)?.value;
    if (rawImp) {
      await q('UPDATE platform_impersonation_sessions SET ended_at=? WHERE token_hash=? AND ended_at IS NULL', [
        nowSql(),
        sha256Hex(rawImp),
      ]);
      jar.delete(IMPERSONATION_COOKIE);
    }

    if (body.target === 'platform') {
      let activePlatId = platSess?.platformUserId ?? null;
      let activePlatEmail = platSess?.user.email ?? null;

      if (!platSess) {
        if (!teamSess || teamSess.impersonation) {
          return NextResponse.json(
            { error: 'Platform Operator sign-in required.', redirectTo: '/login?next=/platform' },
            { status: 401 }
          );
        }

        const [platOp, teamUserRow] = await Promise.all([
          one<any>("SELECT * FROM platform_users WHERE LOWER(email)=LOWER(?) AND status='active' LIMIT 1", [
            teamSess.user.email,
          ]),
          one<any>("SELECT id, email, mfa_enabled, is_platform_admin FROM users WHERE id=? AND status='active' LIMIT 1", [
            teamSess.user.id,
          ]),
        ]);

        if (!platOp) {
          return NextResponse.json({ error: 'No active Platform Operator account exists for this identity.' }, { status: 403 });
        }

        if (Boolean(platOp.mfa_enabled && platOp.mfa_totp_secret_enc) && !Boolean(teamUserRow?.mfa_enabled)) {
          return NextResponse.json(
            {
              error: 'Two-factor authentication is required for the Platform Control Plane.',
              redirectTo: '/login?next=/platform',
            },
            { status: 401 }
          );
        }

        const rawPlat = generateOpaqueToken();
        await q(
          `INSERT INTO platform_sessions (id, platform_user_id, token_hash, ip_address, user_agent, expires_at)
           VALUES (?,?,?,?,?,?)`,
          [randomUUID(), platOp.id, sha256Hex(rawPlat), ip, ua, nowSql(PLAT_MAX_AGE * 1000)]
        );
        jar.set(PLATFORM_SESSION_COOKIE, rawPlat, sessionCookieOptions(PLAT_MAX_AGE));
        await q('UPDATE users SET is_platform_admin=1 WHERE LOWER(email)=LOWER(?)', [platOp.email]);
        await platformAudit(platOp.id, 'platform.workspace_switched', teamSess.tenantId, 'platform_user', platOp.id, {
          email: platOp.email,
          fromTenantId: teamSess.tenantId,
        });
        activePlatId = platOp.id;
        activePlatEmail = platOp.email;
      }

      const oldTeamRaw = jar.get(TEAM_SESSION_COOKIE)?.value;
      if (oldTeamRaw) {
        await q('UPDATE user_sessions SET revoked_at=? WHERE token_hash=?', [nowSql(), sha256Hex(oldTeamRaw)]);
        jar.delete(TEAM_SESSION_COOKIE);
      }
      return NextResponse.json({
        ok: true,
        redirectTo: '/platform',
        workspaces: await listUserWorkspaces(activePlatEmail || verifiedEmail),
        platformUserId: activePlatId,
      });
    }

    const targetTenantId = String(body.tenantId || '');
    const targetUser = await one<any>(
      `SELECT u.*
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
        WHERE u.tenant_id=? AND LOWER(u.email)=LOWER(?) AND u.status='active' AND t.status <> 'suspended'
        LIMIT 1`,
      [targetTenantId, verifiedEmail]
    );
    if (!targetUser) {
      return NextResponse.json({ error: 'You do not have an active membership in that workspace.' }, { status: 403 });
    }

    const oldRaw = jar.get(TEAM_SESSION_COOKIE)?.value;
    if (oldRaw) {
      await q('UPDATE user_sessions SET revoked_at=? WHERE token_hash=?', [nowSql(), sha256Hex(oldRaw)]);
    }

    const rawTeam = generateOpaqueToken();
    await q(
      `INSERT INTO user_sessions (id, tenant_id, user_id, token_hash, ip_address, user_agent, expires_at)
       VALUES (?,?,?,?,?,?,?)`,
      [randomUUID(), targetUser.tenant_id, targetUser.id, sha256Hex(rawTeam), ip, ua, nowSql(TEAM_MAX_AGE * 1000)]
    );
    jar.set(TEAM_SESSION_COOKIE, rawTeam, sessionCookieOptions(TEAM_MAX_AGE));
    await audit(targetUser.tenant_id, targetUser.id, 'user.workspace_switched', 'user', targetUser.id, { tenantId: targetTenantId });
    return NextResponse.json({ ok: true, redirectTo: '/today', workspaces: await listUserWorkspaces(verifiedEmail) });
  }

  if (action === 'exit_impersonation') {
    const platSess = await getOptionalPlatformSession();
    const rawImp = jar.get(IMPERSONATION_COOKIE)?.value;
    if (rawImp) {
      const impRow = await one<any>('SELECT * FROM platform_impersonation_sessions WHERE token_hash=?', [sha256Hex(rawImp)]);
      await q('UPDATE platform_impersonation_sessions SET ended_at=? WHERE token_hash=? AND ended_at IS NULL', [
        nowSql(),
        sha256Hex(rawImp),
      ]);
      if (impRow) {
        await platformAudit(
          platSess?.platformUserId ?? impRow.platform_user_id,
          'impersonation.ended',
          impRow.target_tenant_id,
          'impersonation',
          impRow.id
        );
      }
      jar.delete(IMPERSONATION_COOKIE);
    }
    return NextResponse.json({ ok: true, redirectTo: '/platform' });
  }

  if (action === 'demo_login') {
    if (!isDemoModeEnabled()) {
      return NextResponse.json({ error: 'Demo quick-login is disabled in this environment.' }, { status: 403 });
    }
    clearLegacyCookies();
    jar.delete(IMPERSONATION_COOKIE);

    if (body.platformEmail) {
      const pu = await one<any>("SELECT * FROM platform_users WHERE LOWER(email)=LOWER(?) AND status='active'", [
        String(body.platformEmail),
      ]);
      if (!pu) return NextResponse.json({ error: 'Demo platform operator not found.' }, { status: 404 });
      const oldTeamRaw = jar.get(TEAM_SESSION_COOKIE)?.value;
      if (oldTeamRaw) {
        await q('UPDATE user_sessions SET revoked_at=? WHERE token_hash=?', [nowSql(), sha256Hex(oldTeamRaw)]);
      }
      jar.delete(TEAM_SESSION_COOKIE);
      const rawPlat = generateOpaqueToken();
      await q(
        `INSERT INTO platform_sessions (id, platform_user_id, token_hash, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?)`,
        [randomUUID(), pu.id, sha256Hex(rawPlat), ip, ua, nowSql(PLAT_MAX_AGE * 1000)]
      );
      jar.set(PLATFORM_SESSION_COOKIE, rawPlat, sessionCookieOptions(PLAT_MAX_AGE));
      return NextResponse.json({ ok: true, redirectTo: '/platform' });
    }

    const userId = String(body.userId || '');
    let u = userId
      ? await one<any>(
          "SELECT u.* FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id=? AND u.status='active' AND t.status <> 'suspended'",
          [userId]
        )
      : null;
    if (!u && body.email) {
      u = await one<any>(
        "SELECT u.* FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE LOWER(u.email)=LOWER(?) AND u.status='active' AND t.status <> 'suspended' ORDER BY u.created_at LIMIT 1",
        [String(body.email)]
      );
    }
    if (!u) return NextResponse.json({ error: 'Demo user not found.' }, { status: 404 });

    const oldPlatRaw = jar.get(PLATFORM_SESSION_COOKIE)?.value;
    if (oldPlatRaw) {
      await q('UPDATE platform_sessions SET revoked_at=? WHERE token_hash=?', [nowSql(), sha256Hex(oldPlatRaw)]);
    }
    jar.delete(PLATFORM_SESSION_COOKIE);

    const linkedPlat = await one<any>(
      "SELECT * FROM platform_users WHERE LOWER(email)=LOWER(?) AND status='active' LIMIT 1",
      [u.email]
    );
    if (linkedPlat) {
      const rawPlat = generateOpaqueToken();
      await q(
        `INSERT INTO platform_sessions (id, platform_user_id, token_hash, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?)`,
        [randomUUID(), linkedPlat.id, sha256Hex(rawPlat), ip, ua, nowSql(PLAT_MAX_AGE * 1000)]
      );
      jar.set(PLATFORM_SESSION_COOKIE, rawPlat, sessionCookieOptions(PLAT_MAX_AGE));
    }

    const rawTeam = generateOpaqueToken();
    await q(
      `INSERT INTO user_sessions (id, tenant_id, user_id, token_hash, ip_address, user_agent, expires_at)
       VALUES (?,?,?,?,?,?,?)`,
      [randomUUID(), u.tenant_id, u.id, sha256Hex(rawTeam), ip, ua, nowSql(TEAM_MAX_AGE * 1000)]
    );
    jar.set(TEAM_SESSION_COOKIE, rawTeam, sessionCookieOptions(TEAM_MAX_AGE));
    return NextResponse.json({ ok: true, redirectTo: '/today' });
  }

  if (action === 'signup') {
    const rl = await checkDbRateLimit(`signup:${ip}`, 5, 15 * 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: `Too many signup attempts. Retry in ${rl.retryAfterSec}s.` }, { status: 429 });
    }

    const orgName = String(body.orgName || '').trim();
    const ownerName = String(body.ownerName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const customDomain = String(body.customDomain || '').trim().toLowerCase() || null;
    const emailSender = String(body.emailSender || '').trim().toLowerCase() || null;
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(body.accent || '')) ? String(body.accent) : '#12322a';
    const seats = Math.max(1, Math.min(100, Number(body.seats) || 1));
    const plan = ['solo', 'professional', 'enterprise'].includes(body.plan) ? body.plan : 'professional';
    const groupPreset = ['breckpoint_sig_rsa', 'standard_consultancy', 'blank'].includes(body.groupPreset)
      ? body.groupPreset
      : 'standard_consultancy';
    const firstMemberName = String(body.firstMemberName || '').trim();
    const firstMemberIndustry = String(body.firstMemberIndustry || 'General').trim();
    const firstMemberCity = String(body.firstMemberCity || '').trim() || null;
    const firstSiteName = String(body.firstSiteName || 'Main Facility').trim();
    const firstSiteJur = String(body.firstSiteJur || 'CA').toUpperCase().slice(0, 8);
    const firstContactName = String(body.firstContactName || '').trim();
    const firstContactEmail = String(body.firstContactEmail || '').trim().toLowerCase();

    const pwCheck = validatePasswordStrength(password);
    if (!orgName || !ownerName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !pwCheck.ok) {
      return NextResponse.json(
        {
          error: !pwCheck.ok
            ? pwCheck.error
            : 'Organization name, owner name, and valid email are required.',
        },
        { status: 400 }
      );
    }

    if (customDomain && (await one('SELECT id FROM tenants WHERE custom_domain=?', [customDomain]))) {
      return NextResponse.json({ error: 'That custom domain is already registered.' }, { status: 409 });
    }

    const [existingPlat, existingUsers] = await Promise.all([
      one<any>('SELECT id, password_hash, status FROM platform_users WHERE LOWER(email)=? LIMIT 1', [email]),
      q<any>('SELECT id, password_hash FROM users WHERE LOWER(email)=? AND password_hash IS NOT NULL', [email]),
    ]);
    let curPlatForSignup: Awaited<ReturnType<typeof getOptionalPlatformSession>> = null;
    if (existingPlat || existingUsers.length > 0) {
      const [curTeam, curPlat] = await Promise.all([getOptionalSession(), getOptionalPlatformSession()]);
      curPlatForSignup = curPlat;
      const ownsViaSession =
        curPlat?.user.email.toLowerCase() === email ||
        (!curTeam?.impersonation && curTeam?.user.email.toLowerCase() === email);
      const ownsViaPassword = Boolean(
        (existingPlat && verifyPassword(password, existingPlat.password_hash)) ||
          existingUsers.some(u => verifyPassword(password, u.password_hash))
      );
      if (!ownsViaSession && !ownsViaPassword) {
        return NextResponse.json(
          {
            error:
              'An account with this email already exists. Please sign in first or use your existing account password to create an additional workspace.',
          },
          { status: 409 }
        );
      }
    }

    const isActivePlatIdentity = existingPlat?.status === 'active';
    const tenantId = 't_' + randomBytes(6).toString('hex');
    const userId = 'u_' + randomBytes(6).toString('hex');
    const scopes = JSON.stringify({ app: true, reports: true, email: true, portal: true, signin: true });

    await q(
      `INSERT INTO tenants (id, name, custom_domain, email_sender, email_sender_verified, accent, brand_scopes, group_label, seats_purchased, plan, status)
       VALUES (?,?,?,?,0,?,?,'Client Portfolios',?,?,'active')`,
      [tenantId, orgName, customDomain, emailSender || `reports@${customDomain || 'safetyalchemist.com'}`, accent, scopes, seats, plan]
    );

    await q(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, status, is_platform_admin)
       VALUES (?,?,?,?,?,'owner','active',?)`,
      [userId, tenantId, ownerName, email, hashPassword(password), isActivePlatIdentity ? 1 : 0]
    );

    if (groupPreset !== 'blank') {
      await applyGroupPreset(tenantId, groupPreset);
    }

    if (firstMemberName) {
      const mId = randomUUID();
      const sId = randomUUID();
      const cId = randomUUID();
      await q('INSERT INTO members (id, tenant_id, name, industry, city) VALUES (?,?,?,?,?)', [
        mId,
        tenantId,
        firstMemberName,
        firstMemberIndustry,
        firstMemberCity,
      ]);
      await q('INSERT INTO sites (id, member_id, name, jurisdiction) VALUES (?,?,?,?)', [
        sId,
        mId,
        firstSiteName,
        firstSiteJur,
      ]);
      await q('INSERT INTO member_contacts (id, member_id, name, email, is_primary) VALUES (?,?,?,?,1)', [
        cId,
        mId,
        firstContactName || ownerName,
        firstContactEmail || email,
      ]);
      await q('INSERT INTO member_assignments (member_id, user_id) VALUES (?,?)', [mId, userId]);
    }

    await audit(tenantId, userId, 'tenant.signup', 'tenant', tenantId, { orgName, plan, seats, groupPreset });

    clearLegacyCookies();
    if (isActivePlatIdentity && existingPlat && !curPlatForSignup) {
      const rawPlat = generateOpaqueToken();
      await q(
        `INSERT INTO platform_sessions (id, platform_user_id, token_hash, ip_address, user_agent, expires_at)
         VALUES (?,?,?,?,?,?)`,
        [randomUUID(), existingPlat.id, sha256Hex(rawPlat), ip, ua, nowSql(PLAT_MAX_AGE * 1000)]
      );
      jar.set(PLATFORM_SESSION_COOKIE, rawPlat, sessionCookieOptions(PLAT_MAX_AGE));
    }
    const rawTeam = generateOpaqueToken();
    await q(
      `INSERT INTO user_sessions (id, tenant_id, user_id, token_hash, ip_address, user_agent, expires_at)
       VALUES (?,?,?,?,?,?,?)`,
      [randomUUID(), tenantId, userId, sha256Hex(rawTeam), ip, ua, nowSql(TEAM_MAX_AGE * 1000)]
    );
    jar.set(TEAM_SESSION_COOKIE, rawTeam, sessionCookieOptions(TEAM_MAX_AGE));

    return NextResponse.json({ ok: true, tenantId, redirectTo: '/today' });
  }

  if (action === 'logout') {
    const now = nowSql();
    const teamRaw = jar.get(TEAM_SESSION_COOKIE)?.value;
    const platRaw = jar.get(PLATFORM_SESSION_COOKIE)?.value;
    const impRaw = jar.get(IMPERSONATION_COOKIE)?.value;
    const portRaw = jar.get(PORTAL_SESSION_COOKIE)?.value;

    await Promise.all([
      teamRaw ? q('UPDATE user_sessions SET revoked_at=? WHERE token_hash=?', [now, sha256Hex(teamRaw)]) : Promise.resolve(),
      platRaw ? q('UPDATE platform_sessions SET revoked_at=? WHERE token_hash=?', [now, sha256Hex(platRaw)]) : Promise.resolve(),
      impRaw ? q('UPDATE platform_impersonation_sessions SET ended_at=? WHERE token_hash=?', [now, sha256Hex(impRaw)]) : Promise.resolve(),
      portRaw ? q('UPDATE portal_sessions SET revoked_at=? WHERE token_hash=?', [now, sha256Hex(portRaw)]) : Promise.resolve(),
    ]);

    jar.delete(TEAM_SESSION_COOKIE);
    jar.delete(PLATFORM_SESSION_COOKIE);
    jar.delete(IMPERSONATION_COOKIE);
    jar.delete(PORTAL_SESSION_COOKIE);
    clearLegacyCookies();
    return NextResponse.json({ ok: true, redirectTo: '/login' });
  }

  if (action === 'request_magic_link') {
    const rl = await checkDbRateLimit(`magic:${ip}`, 6, 10 * 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: `Too many requests. Please wait ${rl.retryAfterSec}s.` }, { status: 429 });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const contactId = String(body.contactId || '').trim();
    const teamSess = await getOptionalSession();

    let contact: any = null;
    if (contactId && teamSess) {
      contact = await one<any>(
        'SELECT c.*, m.name AS member_name, m.tenant_id FROM member_contacts c JOIN members m ON m.id = c.member_id WHERE c.id=? AND m.tenant_id=?',
        [contactId, teamSess.tenantId]
      );
    } else if (email) {
      contact = await one<any>(
        'SELECT c.*, m.name AS member_name, m.tenant_id FROM member_contacts c JOIN members m ON m.id = c.member_id WHERE LOWER(c.email)=? LIMIT 1',
        [email]
      );
    }

    // Prevent account enumeration for unauthenticated callers
    if (!contact) {
      return NextResponse.json({
        ok: true,
        message: 'If a Member Portal contact matches that email address, a one-time sign-in link has been sent.',
      });
    }

    const rawToken = generateOpaqueToken();
    const tokenHash = sha256Hex(rawToken);
    const expStr = nowSql(30 * 86400 * 1000); // 30-day magic link

    await q('INSERT INTO magic_links (id, contact_id, token_hash, expires_at) VALUES (?,?,?,?)', [
      randomUUID(),
      contact.id,
      tokenHash,
      expStr,
    ]);

    const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const linkUrl = `${appUrl}/portal/${rawToken}`;
    await sendMail({
      to: contact.email,
      subject: `Your sign-in link for ${contact.member_name} Safety Portal`,
      text: `Hello ${contact.name},\n\nOpen your Member Safety Portal using this secure sign-in link:\n${linkUrl}\n\nThis link expires in 30 days.`,
    });

    await audit(contact.tenant_id, teamSess?.user.id ?? null, 'portal.magic_link_requested', 'member_contact', contact.id, {
      email: contact.email,
    });

    return NextResponse.json({
      ok: true,
      message: `If a Member Portal contact matches ${contact.email}, a secure sign-in link has been sent.`,
      ...(isDemoModeEnabled() ? { demoPortalUrl: `/portal/${rawToken}` } : {}),
    });
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
