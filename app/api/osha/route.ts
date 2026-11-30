import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { q, one, exec, audit } from '@/lib/db';
import {
  getOptionalSession,
  getOptionalPlatformSession,
  requireApiSession,
  can,
  apiErrorResponse,
} from '@/lib/session';
import { assertMemberInTenant } from '@/lib/acl';
import { decryptCredentialsMap, encryptCredentialsMap, verifySameOrigin } from '@/lib/security';
import { DEFAULT_OSHA_CONFIG, OshaModuleKey, validateForm300A } from '@/lib/osha-catalog';
import {
  getOshaClientState,
  syncFedEcfrRegulations,
  searchEcfrTitle29,
  fetchFedRegisterOshaRules,
  syncCalOshaTitle8,
  pullDolOshaEnforcement,
  submitForm300AToIta,
} from '@/lib/osha-connectors';

async function resolveActorContext(req: Request, requireConfigEdit = false) {
  const s = await getOptionalSession();
  const ps = await getOptionalPlatformSession();
  if (!s && !ps) {
    throw new Error('Authentication required.');
  }
  const csrf = verifySameOrigin(req);
  if (!csrf.ok) return { csrf: NextResponse.json({ error: csrf.error }, { status: 403 }) };

  if (requireConfigEdit) {
    if (s && !can.manageOsha(s) && !ps?.permissions.has('platform:regulations.global_manage')) {
      throw new Error('Missing team:osha.manage permission.');
    }
  }
  return { s, ps };
}

export async function GET() {
  try {
    const s = await getOptionalSession();
    const ps = await getOptionalPlatformSession();
    if (!s && !ps) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    const tenantId = s?.tenantId ?? null;
    const [state, runs, inspections, submissions] = await Promise.all([
      getOshaClientState(tenantId),
      q<any>(
        tenantId
          ? 'SELECT * FROM osha_sync_runs WHERE tenant_id = ? OR tenant_id IS NULL ORDER BY started_at DESC LIMIT 25'
          : 'SELECT * FROM osha_sync_runs WHERE tenant_id IS NULL ORDER BY started_at DESC LIMIT 25',
        tenantId ? [tenantId] : []
      ),
      tenantId
        ? q<any>(
            `SELECT oi.*, m.name AS member_name
               FROM osha_establishment_inspections oi
               LEFT JOIN members m ON m.id = oi.member_id
              WHERE oi.tenant_id=?
              ORDER BY oi.open_date DESC, oi.pulled_at DESC LIMIT 50`,
            [tenantId]
          )
        : Promise.resolve([]),
      tenantId
        ? q<any>(
            `SELECT s300.*, m.name AS member_name
               FROM osha_300a_submissions s300
               JOIN members m ON m.id = s300.member_id
              WHERE s300.tenant_id=?
              ORDER BY s300.calendar_year DESC, s300.created_at DESC LIMIT 50`,
            [tenantId]
          )
        : Promise.resolve([]),
    ]);
    return NextResponse.json({ state, runs, inspections, submissions });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await resolveActorContext(req, true);
    if ('csrf' in ctx && ctx.csrf) return ctx.csrf;
    const { s, ps } = ctx;
    const actorId = s?.user.id || ps!.user.id;
    const tenantId = s?.tenantId ?? null;
    const body = await req.json();
    const { action } = body as { action: string };

    if (action === 'save_config') {
      if (!s || !can.manageOsha(s)) {
        return NextResponse.json({ error: 'Workspace team:osha.manage permission required to save connector settings.' }, { status: 403 });
      }
      const nextModules: Record<OshaModuleKey, { enabled: boolean }> = { ...DEFAULT_OSHA_CONFIG.modules };
      for (const k of Object.keys(DEFAULT_OSHA_CONFIG.modules) as OshaModuleKey[]) {
        if (body.modules?.[k] && typeof body.modules[k].enabled === 'boolean') {
          nextModules[k] = { enabled: body.modules[k].enabled };
        }
      }
      const nextConfig = {
        modules: nextModules,
        enabledParts: Array.isArray(body.enabledParts) && body.enabledParts.length ? body.enabledParts : DEFAULT_OSHA_CONFIG.enabledParts,
        itaEnvironment: body.itaEnvironment === 'production' ? 'production' : 'sandbox',
      };

      const row = await one<{ osha_credentials_enc: string | null }>(
        'SELECT osha_credentials_enc FROM tenants WHERE id=?',
        [s.tenantId]
      );
      const existingCreds = decryptCredentialsMap(row?.osha_credentials_enc);
      const nextCreds = { ...existingCreds };
      if (typeof body.dolApiKey === 'string' && body.dolApiKey.trim()) {
        nextCreds.dolApiKey = body.dolApiKey.trim();
      } else if (body.clearDolKey) {
        delete nextCreds.dolApiKey;
      }
      if (typeof body.itaApiToken === 'string' && body.itaApiToken.trim()) {
        nextCreds.itaApiToken = body.itaApiToken.trim();
      } else if (body.clearItaToken) {
        delete nextCreds.itaApiToken;
      }

      const enc = Object.keys(nextCreds).length ? encryptCredentialsMap(nextCreds) : null;
      await exec('UPDATE tenants SET osha_config_json=?, osha_credentials_enc=? WHERE id=?', [
        JSON.stringify(nextConfig),
        enc,
        s.tenantId,
      ]);
      await audit(s.tenantId, s.user.id, 'osha.config_updated', 'tenant', s.tenantId, {
        modules: nextModules,
        itaEnvironment: nextConfig.itaEnvironment,
      });
      return NextResponse.json({ ok: true, state: await getOshaClientState(s.tenantId), message: 'Modular OSHA configuration saved.' });
    }

    if (action === 'sync_standards') {
      const target = String(body.connector || 'both');
      const results: any = {};
      if (target === 'fed_ecfr' || target === 'both') {
        results.fed_ecfr = await syncFedEcfrRegulations({
          tenantId,
          userId: actorId,
          parts: Array.isArray(body.parts) ? body.parts : undefined,
        });
      }
      if (target === 'calosha_title8' || target === 'both') {
        results.calosha_title8 = await syncCalOshaTitle8({
          tenantId,
          userId: actorId,
          section: body.section ? String(body.section) : undefined,
        });
      }
      return NextResponse.json({
        ok: true,
        results,
        message: results.fed_ecfr?.summary || results.calosha_title8?.summary || 'Live OSHA standards sync completed.',
      });
    }

    if (action === 'search_ecfr') {
      const data = await searchEcfrTitle29({
        tenantId,
        query: String(body.query || ''),
        part: body.part ? String(body.part) : undefined,
      });
      return NextResponse.json({ ok: true, ...data });
    }

    if (action === 'fetch_rulemaking') {
      const data = await fetchFedRegisterOshaRules({
        tenantId,
        userId: actorId,
        term: body.term ? String(body.term) : undefined,
      });
      return NextResponse.json({ ok: true, ...data });
    }

    if (action === 'pull_enforcement') {
      const ws = await requireApiSession(req, 'team:osha.manage');
      const memberId = body.memberId ? String(body.memberId) : null;
      if (memberId) await assertMemberInTenant(ws.tenantId, memberId);
      const data = await pullDolOshaEnforcement({
        tenantId: ws.tenantId,
        userId: ws.user.id,
        memberId,
        siteId: body.siteId ? String(body.siteId) : null,
        establishmentName: String(body.establishmentName || ''),
        state: body.state ? String(body.state) : null,
      });
      return NextResponse.json(data);
    }

    if (action === 'save_300a') {
      const ws = await requireApiSession(req, 'team:osha.manage');
      const memberId = String(body.memberId || '').trim();
      await assertMemberInTenant(ws.tenantId, memberId);

      const input = {
        establishment_name: String(body.establishment_name || '').trim(),
        ita_establishment_id: body.ita_establishment_id ? String(body.ita_establishment_id).trim() : null,
        ein: body.ein ? String(body.ein).trim() : null,
        naics_code: body.naics_code ? String(body.naics_code).trim() : null,
        calendar_year: Number(body.calendar_year),
        annual_average_employees: Number(body.annual_average_employees || 0),
        total_hours_worked: Number(body.total_hours_worked || 0),
        no_injuries_illnesses: Boolean(body.no_injuries_illnesses),
        deaths: Number(body.deaths || 0),
        days_away_cases: Number(body.days_away_cases || 0),
        job_transfer_restriction_cases: Number(body.job_transfer_restriction_cases || 0),
        other_recordable_cases: Number(body.other_recordable_cases || 0),
        total_days_away: Number(body.total_days_away || 0),
        total_days_restricted: Number(body.total_days_restricted || 0),
        total_injuries: Number(body.total_injuries || 0),
        total_skin_disorders: Number(body.total_skin_disorders || 0),
        total_respiratory_conditions: Number(body.total_respiratory_conditions || 0),
        total_poisonings: Number(body.total_poisonings || 0),
        total_hearing_loss: Number(body.total_hearing_loss || 0),
        total_other_illnesses: Number(body.total_other_illnesses || 0),
        certifier_name: body.certifier_name ? String(body.certifier_name).trim() : null,
        certifier_title: body.certifier_title ? String(body.certifier_title).trim() : null,
        certifier_phone: body.certifier_phone ? String(body.certifier_phone).trim() : null,
      };
      const val = validateForm300A(input);
      const status = val.ok ? 'validated' : 'draft';
      const id = body.id ? String(body.id) : 'ita-' + randomUUID().slice(0, 12);

      if (body.id) {
        await exec(
          `UPDATE osha_300a_submissions
              SET member_id=?, site_id=?, ita_establishment_id=?, establishment_name=?, ein=?, naics_code=?,
                  calendar_year=?, annual_average_employees=?, total_hours_worked=?, no_injuries_illnesses=?,
                  deaths=?, days_away_cases=?, job_transfer_restriction_cases=?, other_recordable_cases=?,
                  total_days_away=?, total_days_restricted=?, total_injuries=?, total_skin_disorders=?,
                  total_respiratory_conditions=?, total_poisonings=?, total_hearing_loss=?, total_other_illnesses=?,
                  certifier_name=?, certifier_title=?, certifier_phone=?, target_environment=?, status=?
            WHERE id=? AND tenant_id=?`,
          [
            memberId,
            body.siteId || null,
            input.ita_establishment_id,
            input.establishment_name,
            input.ein,
            input.naics_code,
            input.calendar_year,
            input.annual_average_employees,
            input.total_hours_worked,
            input.no_injuries_illnesses ? 1 : 0,
            input.deaths,
            input.days_away_cases,
            input.job_transfer_restriction_cases,
            input.other_recordable_cases,
            input.total_days_away,
            input.total_days_restricted,
            input.total_injuries,
            input.total_skin_disorders,
            input.total_respiratory_conditions,
            input.total_poisonings,
            input.total_hearing_loss,
            input.total_other_illnesses,
            input.certifier_name,
            input.certifier_title,
            input.certifier_phone,
            body.target_environment === 'production' ? 'production' : 'sandbox',
            status,
            id,
            ws.tenantId,
          ]
        );
      } else {
        await exec(
          `INSERT INTO osha_300a_submissions
            (id, tenant_id, member_id, site_id, ita_establishment_id, establishment_name, ein, naics_code,
             calendar_year, annual_average_employees, total_hours_worked, no_injuries_illnesses,
             deaths, days_away_cases, job_transfer_restriction_cases, other_recordable_cases,
             total_days_away, total_days_restricted, total_injuries, total_skin_disorders,
             total_respiratory_conditions, total_poisonings, total_hearing_loss, total_other_illnesses,
             certifier_name, certifier_title, certifier_phone, target_environment, status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            id,
            ws.tenantId,
            memberId,
            body.siteId || null,
            input.ita_establishment_id,
            input.establishment_name,
            input.ein,
            input.naics_code,
            input.calendar_year,
            input.annual_average_employees,
            input.total_hours_worked,
            input.no_injuries_illnesses ? 1 : 0,
            input.deaths,
            input.days_away_cases,
            input.job_transfer_restriction_cases,
            input.other_recordable_cases,
            input.total_days_away,
            input.total_days_restricted,
            input.total_injuries,
            input.total_skin_disorders,
            input.total_respiratory_conditions,
            input.total_poisonings,
            input.total_hearing_loss,
            input.total_other_illnesses,
            input.certifier_name,
            input.certifier_title,
            input.certifier_phone,
            body.target_environment === 'production' ? 'production' : 'sandbox',
            status,
          ]
        );
      }
      return NextResponse.json({
        ok: true,
        id,
        status,
        validation: val,
        message: val.ok
          ? `Form 300A validated & ready for ITA submit (TRIR ${val.trir}, DART ${val.dart}).`
          : `Saved as draft. Validation notes: ${val.errors.join(' ')}`,
      });
    }

    if (action === 'submit_300a') {
      const ws = await requireApiSession(req, 'team:osha.manage');
      const result = await submitForm300AToIta({
        tenantId: ws.tenantId,
        userId: ws.user.id,
        submissionId: String(body.submissionId || ''),
        targetEnvironment: body.targetEnvironment === 'production' ? 'production' : 'sandbox',
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: 'Unknown OSHA connector action.' }, { status: 400 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
