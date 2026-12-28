import { createHash, randomUUID } from 'node:crypto';
import { q, one, exec, audit, nowSql } from './db';
import {
  assertSafeOutboundUrl,
  OFFICIAL_REGULATION_HOST_SUFFIXES,
  decryptCredentialsMap,
  maskSecret,
} from './security';
import {
  DEFAULT_OSHA_CONFIG,
  FED_OSHA_PARTS,
  OshaConfig,
  OshaModuleKey,
  Form300AInput,
  formatCalOshaTitle8Url,
  validateForm300A,
} from './osha-catalog';

const USER_AGENT = 'SafetyAlchemist-OshaConnector/0.0.5 (+https://safetyalchemist.com)';

function parseEnvModules(): Partial<Record<OshaModuleKey, { enabled: boolean }>> {
  const raw = process.env.OSHA_ENABLED_MODULES;
  if (!raw || !raw.trim()) return {};
  const enabledSet = new Set(raw.split(',').map(x => x.trim()));
  return {
    fed_ecfr: { enabled: enabledSet.has('fed_ecfr') },
    fed_register: { enabled: enabledSet.has('fed_register') },
    calosha_title8: { enabled: enabledSet.has('calosha_title8') },
    dol_enforcement_v4: { enabled: enabledSet.has('dol_enforcement_v4') },
    osha_ita_300a: { enabled: enabledSet.has('osha_ita_300a') },
  };
}

export async function resolveOshaConfig(tenantId: string | null): Promise<{
  config: OshaConfig;
  secrets: { dolApiKey?: string; itaApiToken?: string };
}> {
  const envModOverrides = parseEnvModules();
  const baseConfig: OshaConfig = {
    modules: {
      ...DEFAULT_OSHA_CONFIG.modules,
      ...envModOverrides,
    },
    enabledParts: [...DEFAULT_OSHA_CONFIG.enabledParts],
    itaEnvironment:
      process.env.OSHA_ITA_ENV === 'production' ? 'production' : DEFAULT_OSHA_CONFIG.itaEnvironment,
  };

  let tenantSecrets: Record<string, string> = {};
  if (tenantId) {
    const row = await one<{ osha_config_json: any; osha_credentials_enc: string | null }>(
      'SELECT osha_config_json, osha_credentials_enc FROM tenants WHERE id=?',
      [tenantId]
    );
    if (row?.osha_config_json) {
      const parsed =
        typeof row.osha_config_json === 'string' ? JSON.parse(row.osha_config_json) : row.osha_config_json;
      if (parsed?.modules && typeof parsed.modules === 'object') {
        for (const k of Object.keys(DEFAULT_OSHA_CONFIG.modules) as OshaModuleKey[]) {
          if (parsed.modules[k] && typeof parsed.modules[k].enabled === 'boolean') {
            baseConfig.modules[k] = { enabled: parsed.modules[k].enabled };
          }
        }
      }
      if (Array.isArray(parsed?.enabledParts) && parsed.enabledParts.length) {
        baseConfig.enabledParts = parsed.enabledParts.map((x: unknown) => String(x));
      }
      if (parsed?.itaEnvironment === 'production' || parsed?.itaEnvironment === 'sandbox') {
        baseConfig.itaEnvironment = parsed.itaEnvironment;
      }
    }
    if (row?.osha_credentials_enc) {
      tenantSecrets = decryptCredentialsMap(row.osha_credentials_enc);
    }
  }

  return {
    config: baseConfig,
    secrets: {
      dolApiKey: tenantSecrets.dolApiKey || process.env.DOL_API_KEY || undefined,
      itaApiToken: tenantSecrets.itaApiToken || process.env.OSHA_ITA_API_TOKEN || undefined,
    },
  };
}

export async function getOshaClientState(tenantId: string | null) {
  const { config, secrets } = await resolveOshaConfig(tenantId);
  return {
    config,
    maskedSecrets: {
      dolApiKey: secrets.dolApiKey ? maskSecret(secrets.dolApiKey) : '',
      itaApiToken: secrets.itaApiToken ? maskSecret(secrets.itaApiToken) : '',
    },
    hasDolKey: Boolean(secrets.dolApiKey),
    hasItaToken: Boolean(secrets.itaApiToken),
  };
}

export function assertModuleEnabled(config: OshaConfig, key: OshaModuleKey) {
  if (!config.modules[key]?.enabled) {
    throw new Error(
      `OSHA module "${key}" is currently disabled. Enable it in the Modular OSHA Connectors panel to execute this operation.`
    );
  }
}

async function govFetch(url: string, init: RequestInit = {}): Promise<{ status: number; text: string; finalUrl: string }> {
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const safeUrl = await assertSafeOutboundUrl(current, {
      allowedHostSuffixes: OFFICIAL_REGULATION_HOST_SUFFIXES,
    });
    const res = await fetch(safeUrl.toString(), {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': USER_AGENT,
        ...(init.headers || {}),
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error(`Redirect (${res.status}) missing Location.`);
      current = new URL(loc, safeUrl).toString();
      continue;
    }
    const text = await res.text();
    return { status: res.status, text: text.slice(0, 600000), finalUrl: safeUrl.toString() };
  }
  throw new Error('Too many redirects from government endpoint.');
}

async function recordSyncRun(params: {
  tenantId: string | null;
  connectorKey: OshaModuleKey;
  triggeredBy: string | null;
  status: 'ok' | 'error';
  itemsChecked: number;
  itemsUpdated: number;
  summaryText: string;
  detailJson?: unknown;
}) {
  await q(
    `INSERT INTO osha_sync_runs
      (id, tenant_id, connector_key, triggered_by, status, items_checked, items_updated, summary_text, detail_json, started_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      'osr-' + randomUUID().slice(0, 12),
      params.tenantId,
      params.connectorKey,
      params.triggeredBy,
      params.status,
      params.itemsChecked,
      params.itemsUpdated,
      params.summaryText.slice(0, 495),
      JSON.stringify(params.detailJson ?? null),
      nowSql(),
      nowSql(),
    ]
  );
}

export async function syncFedEcfrRegulations(opts: {
  tenantId: string | null;
  userId: string;
  parts?: string[];
}) {
  const { config } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'fed_ecfr');

  const requestedParts = (opts.parts?.length ? opts.parts : config.enabledParts).filter(p =>
    (FED_OSHA_PARTS as readonly string[]).includes(p)
  );
  if (!requestedParts.length) requestedParts.push('1910', '1926', '1904');

  // 1. Discover latest Title 29 issue date from eCFR Versioner API
  let latestIssueDate = new Date().toISOString().slice(0, 10);
  try {
    const titlesRes = await govFetch('https://www.ecfr.gov/api/versioner/v1/titles.json', {
      headers: { Accept: 'application/json' },
    });
    if (titlesRes.status === 200) {
      const parsed = JSON.parse(titlesRes.text);
      const title29 = Array.isArray(parsed?.titles)
        ? parsed.titles.find((t: any) => Number(t.number) === 29)
        : null;
      if (title29?.latest_issue_date) {
        latestIssueDate = String(title29.latest_issue_date).slice(0, 10);
      }
    }
  } catch {
    // Keep fallback date if titles endpoint temporarily throttles
  }

  // 2. Check existing FedOSHA / Title 29 rows and compute live checksums via eCFR API/web
  const existingRegs = await q<any>(
    `SELECT reg_id, code, jurisdiction, source_url, content_sha256, verified_on
       FROM regulations
      WHERE (tenant_id IS NULL OR tenant_id = ?)
        AND (jurisdiction = 'FED' OR code LIKE '29 CFR%')
      ORDER BY code`,
    [opts.tenantId || '__global__']
  );

  let checked = 0;
  let updated = 0;
  const partSummaries: any[] = [];

  for (const part of requestedParts) {
    checked++;
    const structureUrl = `https://www.ecfr.gov/api/versioner/v1/structure/${latestIssueDate}/title-29.json?part=${encodeURIComponent(part)}`;
    try {
      const res = await govFetch(structureUrl, { headers: { Accept: 'application/json' } });
      const hash = createHash('sha256').update(res.text).digest('hex');
      let label = `29 CFR Part ${part}`;
      let childCount = 0;
      if (res.status === 200) {
        try {
          const j = JSON.parse(res.text);
          label = j?.label_description || j?.label || label;
          childCount = Array.isArray(j?.children) ? j.children.length : 0;
        } catch {
          // ignore JSON parse errors
        }
      }
      partSummaries.push({ part, status: res.status, latestIssueDate, label, childCount, sha256: hash.slice(0, 12) });

      // Update live verification metadata ONLY on matching verified rows (respects regulations_never_edit trigger)
      for (const reg of existingRegs) {
        if (String(reg.code).includes(` ${part}.`) || String(reg.code).includes(` ${part}`)) {
          const changed = Boolean(reg.content_sha256 && reg.content_sha256 !== hash);
          await exec(
            `UPDATE regulations
                SET last_live_checked_at=?,
                    live_http_status=?,
                    content_sha256=?,
                    pending_update_text=IF(?, ?, pending_update_text),
                    pending_detected_at=IF(?, ?, pending_detected_at)
              WHERE reg_id=?`,
            [
              nowSql(),
              res.status,
              hash,
              changed ? 1 : 0,
              `eCFR Title 29 Part ${part} structure updated as of ${latestIssueDate}. Review section changes.`,
              changed ? 1 : 0,
              nowSql(),
              reg.reg_id,
            ]
          );
          updated++;
        }
      }
    } catch (e) {
      partSummaries.push({ part, status: 0, error: e instanceof Error ? e.message : 'Fetch error' });
    }
  }

  const summary = `eCFR Title 29 sync checked ${checked} FedOSHA parts (${requestedParts.join(', ')}) as of ${latestIssueDate}; updated live status on ${updated} citation(s).`;
  await recordSyncRun({
    tenantId: opts.tenantId,
    connectorKey: 'fed_ecfr',
    triggeredBy: opts.userId,
    status: 'ok',
    itemsChecked: checked,
    itemsUpdated: updated,
    summaryText: summary,
    detailJson: { latestIssueDate, partSummaries },
  });

  return { ok: true, latestIssueDate, checked, updated, partSummaries, summary };
}

export async function searchEcfrTitle29(opts: { tenantId: string | null; query: string; part?: string }) {
  const { config } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'fed_ecfr');

  const qStr = opts.query.trim();
  if (!qStr) throw new Error('Search query is required.');
  const searchUrl = new URL('https://www.ecfr.gov/api/search/v1/results');
  searchUrl.searchParams.set('query', opts.part ? `${qStr} ${opts.part}` : qStr);
  searchUrl.searchParams.set('per_page', '12');

  const res = await govFetch(searchUrl.toString(), { headers: { Accept: 'application/json' } });
  if (res.status !== 200) {
    throw new Error(`eCFR search returned HTTP ${res.status}.`);
  }
  const parsed = JSON.parse(res.text);
  const results = Array.isArray(parsed?.results) ? parsed.results : [];
  return {
    total: parsed?.meta?.total_count ?? results.length,
    results: results
      .filter((r: any) => !opts.part || String(r?.hierarchy?.part || '') === opts.part || String(r?.full_text_excerpt || '').includes(opts.part))
      .slice(0, 12)
      .map((r: any) => ({
        title: r?.headings?.section || r?.headings?.part || r?.structure_index || '29 CFR Match',
        citation: `29 CFR ${r?.hierarchy?.part || ''}${r?.hierarchy?.section ? '.' + r.hierarchy.section : ''}`.trim(),
        excerpt: String(r?.full_text_excerpt || '').replace(/<[^>]+>/g, ''),
        startsOn: r?.starts_on || null,
        url: r?.hierarchy?.part && r?.hierarchy?.section
          ? `https://www.ecfr.gov/current/title-29/section-${r.hierarchy.section}`
          : 'https://www.ecfr.gov/current/title-29',
      })),
  };
}

export async function fetchFedRegisterOshaRules(opts: { tenantId: string | null; userId: string; term?: string }) {
  const { config } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'fed_register');

  const url = new URL('https://www.federalregister.gov/api/v1/documents.json');
  url.searchParams.set('per_page', '12');
  url.searchParams.append('conditions[agencies][]', 'occupational-safety-and-health-administration');
  if (opts.term && opts.term.trim()) {
    url.searchParams.set('conditions[term]', opts.term.trim());
  }

  const res = await govFetch(url.toString(), { headers: { Accept: 'application/json' } });
  if (res.status !== 200) {
    throw new Error(`Federal Register API returned HTTP ${res.status}.`);
  }
  const parsed = JSON.parse(res.text);
  const docs = Array.isArray(parsed?.results) ? parsed.results : [];

  await recordSyncRun({
    tenantId: opts.tenantId,
    connectorKey: 'fed_register',
    triggeredBy: opts.userId,
    status: 'ok',
    itemsChecked: docs.length,
    itemsUpdated: 0,
    summaryText: `Pulled ${docs.length} recent OSHA Federal Register documents${opts.term ? ` matching "${opts.term}"` : ''}.`,
    detailJson: { count: docs.length, term: opts.term || null },
  });

  return {
    count: parsed?.count ?? docs.length,
    documents: docs.map((d: any) => ({
      document_number: d.document_number,
      title: d.title,
      type: d.type,
      publication_date: d.publication_date,
      abstract: d.abstract,
      html_url: d.html_url,
      cfr_references: d.cfr_references || [],
    })),
  };
}

export async function syncCalOshaTitle8(opts: { tenantId: string | null; userId: string; section?: string }) {
  const { config } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'calosha_title8');

  const caRegs = await q<any>(
    `SELECT reg_id, code, source_url, content_sha256, verified_on
       FROM regulations
      WHERE (tenant_id IS NULL OR tenant_id = ?) AND jurisdiction = 'CA'`,
    [opts.tenantId || '__global__']
  );

  const sectionsToCheck = new Map<string, { code: string; url: string; regId?: string; prevSha?: string | null }>();
  if (opts.section && opts.section.trim()) {
    const cleanSec = opts.section.trim();
    sectionsToCheck.set(cleanSec, { code: `T8 CCR §${cleanSec}`, url: formatCalOshaTitle8Url(cleanSec) });
  } else {
    for (const r of caRegs) {
      const match = String(r.code).match(/§\s*([0-9]+(?:\.[0-9]+)?)/);
      const url = r.source_url || (match ? formatCalOshaTitle8Url(match[1]) : 'https://www.dir.ca.gov/title8/3203.html');
      sectionsToCheck.set(r.code, { code: r.code, url, regId: r.reg_id, prevSha: r.content_sha256 });
    }
  }

  let checked = 0;
  let updated = 0;
  const results: any[] = [];

  for (const item of sectionsToCheck.values()) {
    checked++;
    try {
      const res = await govFetch(item.url);
      const titleMatch = res.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const plain = res.text
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const sha = createHash('sha256').update(plain.slice(0, 40000)).digest('hex');

      if (item.regId) {
        const changed = Boolean(item.prevSha && item.prevSha !== sha);
        await exec(
          `UPDATE regulations
              SET last_live_checked_at=?, live_http_status=?, content_sha256=?,
                  pending_update_text=IF(?, ?, pending_update_text),
                  pending_detected_at=IF(?, ?, pending_detected_at)
            WHERE reg_id=?`,
          [
            nowSql(),
            res.status,
            sha,
            changed ? 1 : 0,
            `Cal/OSHA Title 8 page hash changed (${item.code}). Verify text at ${item.url}.`,
            changed ? 1 : 0,
            nowSql(),
            item.regId,
          ]
        );
        updated++;
      }

      results.push({
        code: item.code,
        url: item.url,
        status: res.status,
        pageTitle: titleMatch ? titleMatch[1].trim() : item.code,
        excerpt: plain.slice(0, 450),
        sha256: sha.slice(0, 12),
      });
    } catch (e) {
      results.push({ code: item.code, url: item.url, status: 0, error: e instanceof Error ? e.message : 'Error' });
    }
  }

  // Also query Data.ca.gov CKAN for CA occupational safety datasets
  let ckanDatasets: any[] = [];
  try {
    const ckan = await govFetch(
      'https://data.ca.gov/api/3/action/package_search?q=occupational+safety+OR+CalOSHA&rows=5',
      { headers: { Accept: 'application/json' } }
    );
    if (ckan.status === 200) {
      const parsed = JSON.parse(ckan.text);
      ckanDatasets = (parsed?.result?.results || []).map((ds: any) => ({
        title: ds.title,
        organization: ds.organization?.title || 'State of California',
        metadata_modified: ds.metadata_modified,
        url: `https://data.ca.gov/dataset/${ds.name}`,
      }));
    }
  } catch {
    // optional secondary metadata
  }

  const summary = `Cal/OSHA Title 8 sync checked ${checked} section(s) on dir.ca.gov & ${ckanDatasets.length} Data.ca.gov datasets; updated ${updated} live records.`;
  await recordSyncRun({
    tenantId: opts.tenantId,
    connectorKey: 'calosha_title8',
    triggeredBy: opts.userId,
    status: 'ok',
    itemsChecked: checked,
    itemsUpdated: updated,
    summaryText: summary,
    detailJson: { results, ckanDatasets },
  });

  return { ok: true, checked, updated, results, ckanDatasets, summary };
}

export async function pullDolOshaEnforcement(opts: {
  tenantId: string;
  userId: string;
  memberId?: string | null;
  siteId?: string | null;
  establishmentName: string;
  state?: string | null;
}) {
  const { config, secrets } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'dol_enforcement_v4');

  if (!secrets.dolApiKey) {
    throw new Error(
      'DOL Open Data v4 API Key is required (configure DOL_API_KEY in Modular OSHA Connectors or .env).'
    );
  }
  const cleanName = opts.establishmentName.trim();
  if (!cleanName) throw new Error('Establishment name is required to query DOL Enforcement v4.');

  // Build DOL Open Data v4 OSHA inspection request
  const filterObj: Record<string, unknown> = {
    field: 'estab_name',
    operator: 'like',
    value: `%${cleanName.toUpperCase()}%`,
  };
  const filterPayload = opts.state
    ? { and: [filterObj, { field: 'site_state', operator: 'eq', value: opts.state.toUpperCase() }] }
    : filterObj;

  const inspUrl = new URL('https://apiprod.dol.gov/v4/get/OSHA/inspection/json');
  inspUrl.searchParams.set('limit', '20');
  inspUrl.searchParams.set('filter_object', JSON.stringify(filterPayload));

  const res = await govFetch(inspUrl.toString(), {
    headers: {
      Accept: 'application/json',
      'X-API-KEY': secrets.dolApiKey,
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error(`DOL Open Data API v4 rejected key (HTTP ${res.status}). Check DOL_API_KEY.`);
  }
  if (res.status !== 200) {
    throw new Error(`DOL Open Data API v4 returned HTTP ${res.status}.`);
  }

  const parsed = JSON.parse(res.text);
  const rows: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.data) ? parsed.data : [];

  let upsertedInspections = 0;
  let upsertedViolations = 0;

  for (const r of rows) {
    const actNr = String(r.activity_nr || '').trim();
    if (!actNr) continue;
    const siteState = String(r.site_state || '').toUpperCase();
    const jurisSource = siteState === 'CA' ? 'cal_osha' : 'fed_osha';
    const rowId = 'oi-' + createHash('sha256').update(`${opts.tenantId}:${actNr}`).digest('hex').slice(0, 14);

    await exec(
      `INSERT INTO osha_establishment_inspections
        (id, tenant_id, member_id, site_id, activity_nr, reporting_id, jurisdiction_source,
         estab_name, site_address, site_city, site_state, site_zip, naics_code, insp_type,
         open_date, close_case_date, case_status, raw_json, pulled_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         member_id = COALESCE(VALUES(member_id), member_id),
         estab_name = VALUES(estab_name),
         insp_type = VALUES(insp_type),
         close_case_date = VALUES(close_case_date),
         case_status = VALUES(case_status),
         raw_json = VALUES(raw_json),
         pulled_at = VALUES(pulled_at)`,
      [
        rowId,
        opts.tenantId,
        opts.memberId || null,
        opts.siteId || null,
        actNr,
        r.reporting_id || null,
        jurisSource,
        String(r.estab_name || cleanName).slice(0, 220),
        r.site_address || null,
        r.site_city || null,
        siteState || null,
        r.site_zip || null,
        r.naics_code || null,
        r.insp_type || null,
        r.open_date ? String(r.open_date).slice(0, 10) : null,
        r.close_case_date ? String(r.close_case_date).slice(0, 10) : null,
        r.case_mod_date ? 'Closed/Modified' : 'Open',
        JSON.stringify(r),
        nowSql(),
      ]
    );
    upsertedInspections++;

    // Pull violations for this inspection activity_nr
    try {
      const vUrl = new URL('https://apiprod.dol.gov/v4/get/OSHA/violation/json');
      vUrl.searchParams.set('limit', '50');
      vUrl.searchParams.set('filter_object', JSON.stringify({ field: 'activity_nr', operator: 'eq', value: actNr }));
      const vRes = await govFetch(vUrl.toString(), {
        headers: { Accept: 'application/json', 'X-API-KEY': secrets.dolApiKey },
      });
      if (vRes.status === 200) {
        const vParsed = JSON.parse(vRes.text);
        const vRows: any[] = Array.isArray(vParsed) ? vParsed : Array.isArray(vParsed?.data) ? vParsed.data : [];
        let swrCount = 0;
        let totalInit = 0;
        let totalCurr = 0;
        for (const v of vRows) {
          const citId = String(v.citation_id || '01001A');
          const vType = String(v.viol_type || '');
          if (['S', 'W', 'R', 'Serious', 'Willful', 'Repeat'].includes(vType)) swrCount++;
          const initPen = Number(v.initial_penalty || 0);
          const currPen = Number(v.current_penalty || 0);
          totalInit += initPen;
          totalCurr += currPen;

          await exec(
            `INSERT INTO osha_establishment_violations
              (id, tenant_id, inspection_row_id, activity_nr, citation_id, standard_cited,
               viol_type, issuance_date, abate_date, initial_penalty, current_penalty, nr_instances, nr_exposed, gravity)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON DUPLICATE KEY UPDATE
               standard_cited = VALUES(standard_cited),
               viol_type = VALUES(viol_type),
               current_penalty = VALUES(current_penalty)`,
            [
              'ov-' + createHash('sha256').update(`${opts.tenantId}:${actNr}:${citId}`).digest('hex').slice(0, 14),
              opts.tenantId,
              rowId,
              actNr,
              citId,
              String(v.standard || 'Unknown'),
              vType === 'S' ? 'Serious' : vType === 'W' ? 'Willful' : vType === 'R' ? 'Repeat' : vType || 'Other',
              v.issuance_date ? String(v.issuance_date).slice(0, 10) : null,
              v.abate_date ? String(v.abate_date).slice(0, 10) : null,
              initPen,
              currPen,
              v.nr_instances ? Number(v.nr_instances) : null,
              v.nr_exposed ? Number(v.nr_exposed) : null,
              v.gravity || null,
            ]
          );
          upsertedViolations++;
        }
        await exec(
          `UPDATE osha_establishment_inspections
              SET violations_count=?, serious_willful_repeat_count=?, total_initial_penalty=?, total_current_penalty=?
            WHERE id=?`,
          [vRows.length, swrCount, totalInit, totalCurr, rowId]
        );
      }
    } catch {
      // keep inspection row even if violations call fails
    }
  }

  const summary = `DOL v4 Enforcement pull for "${cleanName}"${opts.state ? ` (${opts.state})` : ''}: synced ${upsertedInspections} inspection(s) and ${upsertedViolations} citation(s).`;
  await recordSyncRun({
    tenantId: opts.tenantId,
    connectorKey: 'dol_enforcement_v4',
    triggeredBy: opts.userId,
    status: 'ok',
    itemsChecked: rows.length,
    itemsUpdated: upsertedInspections + upsertedViolations,
    summaryText: summary,
  });

  if (opts.memberId) {
    await audit(opts.tenantId, opts.userId, 'osha.enforcement_pulled', 'member', opts.memberId, {
      establishmentName: cleanName,
      upsertedInspections,
      upsertedViolations,
    });
  }

  return { ok: true, upsertedInspections, upsertedViolations, summary };
}

export async function submitForm300AToIta(opts: {
  tenantId: string;
  userId: string;
  submissionId: string;
  targetEnvironment?: 'sandbox' | 'production';
}) {
  const { config, secrets } = await resolveOshaConfig(opts.tenantId);
  assertModuleEnabled(config, 'osha_ita_300a');

  if (!secrets.itaApiToken) {
    throw new Error(
      'OSHA ITA API Bearer Token is required (configure OSHA_ITA_API_TOKEN in Modular OSHA Connectors or .env).'
    );
  }

  const sub = await one<any>('SELECT * FROM osha_300a_submissions WHERE id=? AND tenant_id=?', [
    opts.submissionId,
    opts.tenantId,
  ]);
  if (!sub) throw new Error('Form 300A submission record not found.');

  const env = opts.targetEnvironment || sub.target_environment || config.itaEnvironment || 'sandbox';
  const validation = validateForm300A({
    ...sub,
    no_injuries_illnesses: Boolean(sub.no_injuries_illnesses),
  } as Form300AInput);
  if (!validation.ok) {
    throw new Error(`Form 300A validation failed: ${validation.errors.join(' ')}`);
  }

  const endpoint =
    env === 'production'
      ? 'https://www.osha.gov/oshaApi/v1/forms/form300A'
      : 'https://preview.osha.gov/oshaApi/v1/forms/form300A';

  // Build official OSHA ITA JSON Array payload (Zero-PII)
  const payload = [
    {
      establishment_name: sub.establishment_name,
      establishment_id: sub.ita_establishment_id || undefined,
      ein: sub.ein || undefined,
      naics_code: sub.naics_code || undefined,
      year_filing_for: Number(sub.calendar_year),
      annual_average_employees: Number(sub.annual_average_employees),
      total_hours_worked: Number(sub.total_hours_worked),
      no_injuries_illnesses: sub.no_injuries_illnesses ? 1 : 2,
      deaths: Number(sub.deaths),
      dafw_num_away_from_work: Number(sub.days_away_cases),
      djtr_num_job_transfer_restriction: Number(sub.job_transfer_restriction_cases),
      other_num_other_recordable_cases: Number(sub.other_recordable_cases),
      dafw_num_days_away: Number(sub.total_days_away),
      djtr_num_days_transfer: Number(sub.total_days_restricted),
      injuries: Number(sub.total_injuries),
      skin_disorders: Number(sub.total_skin_disorders),
      respiratory_conditions: Number(sub.total_respiratory_conditions),
      poisonings: Number(sub.total_poisonings),
      hearing_loss: Number(sub.total_hearing_loss),
      all_other_illnesses: Number(sub.total_other_illnesses),
    },
  ];

  const safeUrl = await assertSafeOutboundUrl(endpoint, {
    allowedHostSuffixes: OFFICIAL_REGULATION_HOST_SUFFIXES,
  });

  const res = await fetch(safeUrl.toString(), {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${secrets.itaApiToken}`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let responseJson: any = { raw: text.slice(0, 4000) };
  try {
    responseJson = JSON.parse(text);
  } catch {
    // non-JSON response
  }

  if (!res.ok) {
    await exec(
      `UPDATE osha_300a_submissions SET status='submission_error', ita_response_json=? WHERE id=? AND tenant_id=?`,
      [JSON.stringify({ httpStatus: res.status, ...responseJson }), sub.id, opts.tenantId]
    );
    await recordSyncRun({
      tenantId: opts.tenantId,
      connectorKey: 'osha_ita_300a',
      triggeredBy: opts.userId,
      status: 'error',
      itemsChecked: 1,
      itemsUpdated: 0,
      summaryText: `OSHA ITA (${env}) returned HTTP ${res.status} for ${sub.establishment_name} (${sub.calendar_year}).`,
      detailJson: responseJson,
    });
    throw new Error(`OSHA ITA (${env}) rejected submission with HTTP ${res.status}.`);
  }

  const confirmationId =
    responseJson?.confirmation_id ||
    responseJson?.[0]?.submission_id ||
    responseJson?.id ||
    `ITA-${env.toUpperCase()}-${Date.now()}`;
  const nextStatus = env === 'production' ? 'submitted_production' : 'submitted_sandbox';

  await exec(
    `UPDATE osha_300a_submissions
        SET target_environment=?, status=?, ita_confirmation_id=?, ita_response_json=?, submitted_by=?, submitted_at=?
      WHERE id=? AND tenant_id=?`,
    [env, nextStatus, String(confirmationId), JSON.stringify(responseJson), opts.userId, nowSql(), sub.id, opts.tenantId]
  );

  await recordSyncRun({
    tenantId: opts.tenantId,
    connectorKey: 'osha_ita_300a',
    triggeredBy: opts.userId,
    status: 'ok',
    itemsChecked: 1,
    itemsUpdated: 1,
    summaryText: `Submitted Form 300A (${sub.calendar_year}) for ${sub.establishment_name} to OSHA ITA ${env} (Conf: ${confirmationId}).`,
    detailJson: responseJson,
  });

  await audit(opts.tenantId, opts.userId, 'osha.300a_submitted', 'osha_300a_submission', sub.id, {
    environment: env,
    confirmationId,
    calendarYear: sub.calendar_year,
  });

  return { ok: true, status: nextStatus, confirmationId, response: responseJson };
}
