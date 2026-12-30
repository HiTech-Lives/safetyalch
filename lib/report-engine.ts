import { q } from './db';
import { Session, can } from './session';
import { crewIds, canSessionViewFees, listEngagements, listWorkJobs } from './queries';
import { sanitizeCsvCell } from './security';
import { isEnterprisePlan } from './acl-catalog';
import { ensureQcSchema } from './qc';
import {
  REPORT_PRESETS,
  REPORT_SUBJECTS,
  ReportColumnDef,
  ReportFilterSpec,
  ReportQuerySpec,
  ReportSubjectKey,
  getVisibleColumnsForSubject,
} from './report-catalog';

export interface PivotSummaryRow {
  groupPrimary: string;
  groupSecondary: string | null;
  count: number;
  sum: number;
  avg: number;
  pctOfTotal: number;
}

export interface ExecutedReportResult {
  subject: ReportSubjectKey;
  subjectLabel: string;
  columns: ReportColumnDef[];
  rows: Record<string, unknown>[];
  summaryRows: PivotSummaryRow[];
  groupByPrimary: string;
  groupBySecondary: string;
  metricField: string;
  metricAgg: 'count' | 'sum' | 'avg';
  totals: {
    rowCount: number;
    metricSum: number;
    metricAvg: number;
  };
  meta: {
    canViewFees: boolean;
    canInternalNotes: boolean;
    canAdminAudit: boolean;
    generatedAt: string;
    redactedColumns: string[];
  };
}

function normalizeStringList(arr?: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr.map(v => String(v).trim()).filter(Boolean);
}

function passesCommonFilters(row: Record<string, unknown>, filters: ReportFilterSpec, dateKey: string | null): boolean {
  const members = normalizeStringList(filters.memberIds);
  if (members.length && !members.includes(String(row.member_id || ''))) return false;

  const groups = normalizeStringList(filters.groupIds);
  if (groups.length && !groups.includes(String(row.group_id || ''))) return false;

  const jurisdictions = normalizeStringList(filters.jurisdictions);
  if (jurisdictions.length && !jurisdictions.includes(String(row.jurisdiction || row.state_or_year || ''))) return false;

  const consultants = normalizeStringList(filters.consultantIds);
  if (consultants.length) {
    const cid = String(row.consultant_id || row.assigned_to || row.author_user_id || row.user_id || '');
    const teamIds = Array.isArray(row.team_user_ids) ? (row.team_user_ids as string[]) : [];
    if (!consultants.includes(cid) && !teamIds.some(id => consultants.includes(id))) return false;
  }

  const statuses = normalizeStringList(filters.statuses);
  if (statuses.length) {
    const st = String(row.status || row.record_type || row.aging_bucket || '');
    if (!statuses.includes(st)) return false;
  }

  const priorities = normalizeStringList(filters.priorities);
  if (priorities.length && !priorities.includes(String(row.priority || ''))) return false;

  const watchTiers = normalizeStringList(filters.watchTiers);
  if (watchTiers.length && !watchTiers.includes(String(row.watch_tier || 'none'))) return false;

  if (dateKey && (filters.dateFrom || filters.dateTo)) {
    const rawDate = String(row[dateKey] || '').slice(0, 10);
    if (filters.dateFrom && (!rawDate || rawDate < filters.dateFrom)) return false;
    if (filters.dateTo && (!rawDate || rawDate > filters.dateTo)) return false;
  }

  if (filters.search && filters.search.trim()) {
    const needle = filters.search.trim().toLowerCase();
    const hay = Object.values(row)
      .filter(v => typeof v === 'string' || typeof v === 'number')
      .join(' ')
      .toLowerCase();
    if (!hay.includes(needle)) return false;
  }

  return true;
}

async function fetchSubjectRows(
  s: Session,
  subject: ReportSubjectKey,
  canViewFees: boolean,
  canInternal: boolean,
  canAdminAudit: boolean,
  filters: ReportFilterSpec
): Promise<{ rawRows: Record<string, unknown>[]; dateKey: string | null }> {
  const crew = await crewIds(s);
  const groupScopes = s.groupScopes;

  if (subject === 'inspections') {
    await ensureQcSchema();
    const params: unknown[] = [s.tenantId];
    let where = 'i.tenant_id = ?';
    if (crew) {
      where += ` AND i.consultant_id IN (${crew.map(() => '?').join(',')})`;
      params.push(...crew);
    }
    if (groupScopes.length) {
      where += ` AND m.group_id IN (${groupScopes.map(() => '?').join(',')})`;
      params.push(...groupScopes);
    }
    const rows = await q<any>(
      `SELECT i.id, LEFT(i.started_at, 10) AS started_at, LEFT(i.submitted_at, 10) AS submitted_at,
              CASE
                WHEN i.submitted_at IS NOT NULL THEN 'Approved & Locked'
                WHEN i.qc_status = 'in_qc' THEN 'In QC'
                WHEN i.qc_status = 'sent_back' THEN 'Sent Back'
                ELSE 'Draft'
              END AS status,
              m.id AS member_id, m.name AS member_name, m.group_id, COALESCE(g.code, 'UNGROUPED') AS group_code,
              st.name AS site_name, st.jurisdiction,
              i.form_code, f.name AS form_name, f.scale, i.consultant_id, u.name AS consultant,
              (SELECT COUNT(*) FROM answers a WHERE a.inspection_id = i.id AND a.value IN ('unsafe','not_addressed','needs_improvement')) AS unsafe_count,
              (SELECT COUNT(*) FROM recommendations r WHERE r.inspection_id = i.id) AS rec_count
         FROM inspections i
         JOIN forms f ON f.code = i.form_code
         JOIN users u ON u.id = i.consultant_id
         JOIN sites st ON st.id = i.site_id
         JOIN members m ON m.id = st.member_id
         LEFT JOIN tenant_member_groups g ON g.id = m.group_id
        WHERE ${where}
        ORDER BY i.started_at DESC
        LIMIT 1000`,
      params
    );
    return {
      rawRows: rows.map(r => ({ ...r, unsafe_count: Number(r.unsafe_count || 0), rec_count: Number(r.rec_count || 0) })),
      dateKey: 'started_at',
    };
  }

  if (subject === 'recommendations') {
    const params: unknown[] = [s.tenantId];
    let where = 'r.tenant_id = ?';
    if (crew) {
      where += ` AND i.consultant_id IN (${crew.map(() => '?').join(',')})`;
      params.push(...crew);
    }
    if (groupScopes.length) {
      where += ` AND m.group_id IN (${groupScopes.map(() => '?').join(',')})`;
      params.push(...groupScopes);
    }
    const rows = await q<any>(
      `SELECT r.id, r.rec_number, r.title, r.priority, r.status, LEFT(r.due_on, 10) AS due_on,
              CASE WHEN r.status IN ('open','assumed') AND r.due_on < CURDATE()
                   THEN DATEDIFF(CURDATE(), r.due_on) ELSE 0 END AS days_overdue,
              r.is_repeat, r.is_loss_trend,
              m.id AS member_id, m.name AS member_name, m.group_id, COALESCE(g.code, 'UNGROUPED') AS group_code,
              st.name AS site_name, st.jurisdiction,
              COALESCE(reg.code, 'Unmapped') AS reg_code,
              i.consultant_id, u.name AS consultant, i.form_code
         FROM recommendations r
         JOIN inspections i ON i.id = r.inspection_id
         JOIN sites st ON st.id = i.site_id
         JOIN members m ON m.id = st.member_id
         JOIN users u ON u.id = i.consultant_id
         LEFT JOIN tenant_member_groups g ON g.id = m.group_id
         LEFT JOIN regulations reg ON reg.reg_id = r.reg_id
        WHERE ${where}
        ORDER BY days_overdue DESC, r.due_on ASC
        LIMIT 1200`,
      params
    );
    return {
      rawRows: rows.map(r => ({
        ...r,
        days_overdue: Number(r.days_overdue || 0),
        is_repeat: Number(r.is_repeat || 0),
        is_loss_trend: Number(r.is_loss_trend || 0),
      })),
      dateKey: 'due_on',
    };
  }

  if (subject === 'members_aging') {
    const rows = await q<any>(
      `SELECT m.id AS member_id, m.name, m.group_id, COALESCE(g.code, 'UNGROUPED') AS group_code, g.name AS group_name,
              m.industry, m.city, COALESCE(m.employee_count, 0) AS employee_count,
              COALESCE(m.watch_tier, 'none') AS watch_tier, COALESCE(m.broker_firm, 'Direct') AS broker_firm,
              (SELECT COUNT(*) FROM sites st WHERE st.member_id = m.id) AS site_count,
              (SELECT COUNT(*) FROM recommendations r JOIN inspections i ON i.id = r.inspection_id JOIN sites st ON st.id = i.site_id WHERE st.member_id = m.id AND r.status = 'open') AS open_recs,
              (SELECT GROUP_CONCAT(u.name ORDER BY u.name SEPARATOR ', ') FROM member_assignments ma JOIN users u ON u.id = ma.user_id WHERE ma.member_id = m.id) AS assigned_team,
              (SELECT GROUP_CONCAT(ma.user_id SEPARATOR ',') FROM member_assignments ma WHERE ma.member_id = m.id) AS team_csv,
              NULLIF(GREATEST(
                COALESCE((SELECT MAX(cn.activity_date) FROM crm_notes cn WHERE cn.member_id = m.id), '1970-01-01'),
                COALESCE((SELECT MAX(i.started_at) FROM inspections i JOIN sites st ON st.id = i.site_id WHERE st.member_id = m.id), '1970-01-01')
              ), '1970-01-01') AS last_touchpoint_at
         FROM members m
         LEFT JOIN tenant_member_groups g ON g.id = m.group_id
        WHERE m.tenant_id = ?
        ORDER BY m.name`,
      [s.tenantId]
    );
    const now = Date.now();
    const mapped = rows
      .map(r => {
        const teamIds = r.team_csv ? String(r.team_csv).split(',').filter(Boolean) : [];
        const touchStr = r.last_touchpoint_at ? String(r.last_touchpoint_at).slice(0, 10) : '';
        const daysSince = touchStr ? Math.max(0, Math.floor((now - new Date(touchStr).getTime()) / 86400000)) : 999;
        let agingBucket = '0-30 Days';
        if (!touchStr || daysSince > 120) agingBucket = '120+ Days / Never';
        else if (daysSince > 90) agingBucket = '91-120 Days';
        else if (daysSince > 60) agingBucket = '61-90 Days';
        else if (daysSince > 30) agingBucket = '31-60 Days';

        return {
          ...r,
          employee_count: Number(r.employee_count || 0),
          site_count: Number(r.site_count || 0),
          open_recs: Number(r.open_recs || 0),
          assigned_team: r.assigned_team || 'Unassigned',
          is_unassigned: teamIds.length ? 'Assigned' : 'Unassigned',
          team_user_ids: teamIds,
          last_touchpoint_at: touchStr || 'Never',
          days_since_touchpoint: touchStr ? daysSince : 999,
          aging_bucket: agingBucket,
        };
      })
      .filter(r => {
        if (groupScopes.length && (!r.group_id || !groupScopes.includes(r.group_id))) return false;
        if (crew && !r.team_user_ids.some((id: string) => crew.includes(id))) return false;
        return true;
      });
    return { rawRows: mapped, dateKey: null };
  }

  if (subject === 'crm_production') {
    const params: unknown[] = [s.tenantId];
    let where = 'cn.tenant_id = ?';
    if (!canInternal) where += " AND cn.visibility = 'field_and_office'";
    if (groupScopes.length) {
      where += ` AND m.group_id IN (${groupScopes.map(() => '?').join(',')})`;
      params.push(...groupScopes);
    }
    if (crew) {
      where += ` AND EXISTS (SELECT 1 FROM member_assignments ma WHERE ma.member_id = cn.member_id AND ma.user_id IN (${crew.map(() => '?').join(',')}))`;
      params.push(...crew);
    }
    const rows = await q<any>(
      `SELECT LEFT(cn.activity_date, 10) AS activity_date,
              m.id AS member_id, m.name AS member_name, m.group_id, COALESCE(g.code, 'UNGROUPED') AS group_code,
              COALESCE(st.name, 'Account-Wide') AS site_name, COALESCE(st.jurisdiction, 'ALL') AS jurisdiction,
              cn.category, cn.department, cn.visibility, cn.subject,
              cn.author_user_id, u.name AS author_name, cn.pin_for_next_visit,
              LEFT(cn.follow_up_due_on, 10) AS follow_up_due_on,
              CASE WHEN cn.follow_up_due_on IS NULL THEN 'No Follow-Up'
                   WHEN cn.follow_up_completed_at IS NOT NULL THEN 'Completed'
                   ELSE 'Open Follow-Up' END AS follow_up_status,
              (SELECT COUNT(*) FROM crm_note_attachments cna WHERE cna.crm_note_id = cn.id) AS attachment_count
         FROM crm_notes cn
         JOIN members m ON m.id = cn.member_id
         JOIN users u ON u.id = cn.author_user_id
         LEFT JOIN sites st ON st.id = cn.site_id
         LEFT JOIN tenant_member_groups g ON g.id = m.group_id
        WHERE ${where}
        ORDER BY cn.activity_date DESC
        LIMIT 1000`,
      params
    );
    return {
      rawRows: rows.map(r => ({
        ...r,
        status: r.follow_up_status,
        pin_for_next_visit: Number(r.pin_for_next_visit || 0),
        attachment_count: Number(r.attachment_count || 0),
      })),
      dateKey: 'activity_date',
    };
  }

  if (subject === 'work_queue_qc') {
    const jobs = await listWorkJobs(s);
    return {
      rawRows: jobs.map(j => ({
        ...j,
        received_date: j.received_date ? String(j.received_date).slice(0, 10) : '',
        due_date: j.due_date ? String(j.due_date).slice(0, 10) : '',
        billed_label: canViewFees && j.can_view_fees ? (j.billed ? 'Billed' : 'Unbilled') : null,
      })),
      dateKey: 'received_date',
    };
  }

  if (subject === 'engagements_utilization') {
    const engagements = await listEngagements(s);
    return {
      rawRows: engagements.map(e => ({
        ...e,
        start_date: e.start_date ? String(e.start_date).slice(0, 10) : '',
        end_date: e.end_date ? String(e.end_date).slice(0, 10) : '',
        hours_utilization_pct:
          e.annual_hours_budget > 0 ? Math.round((Number(e.logged_hours || 0) / Number(e.annual_hours_budget)) * 100) : 0,
      })),
      dateKey: 'start_date',
    };
  }

  if (subject === 'timesheets_expenses') {
    const params: unknown[] = [s.tenantId];
    const expParams: unknown[] = [s.tenantId];
    let tsFilter = '';
    let expFilter = '';
    if (crew) {
      tsFilter = ` AND t.user_id IN (${crew.map(() => '?').join(',')})`;
      expFilter = ` AND ex.user_id IN (${crew.map(() => '?').join(',')})`;
      params.push(...crew);
      expParams.push(...crew);
    }
    const [tsRows, expRows] = await Promise.all([
      q<any>(
        `SELECT 'Timesheet' AS record_type, LEFT(t.week_start, 10) AS date_period,
                t.user_id, u.name AS user_name, NULL AS member_id, 'Weekly Timecard' AS member_name,
                'Weekly Hours' AS category_or_status, t.status,
                t.total_hours AS regular_hours, t.overtime_hours, 0 AS miles, 0 AS expense_amount
           FROM timesheets t
           JOIN users u ON u.id = t.user_id
          WHERE t.tenant_id=?${tsFilter}
          ORDER BY t.week_start DESC LIMIT 500`,
        params
      ),
      q<any>(
        `SELECT 'Expense' AS record_type, LEFT(ex.expense_date, 10) AS date_period,
                ex.user_id, u.name AS user_name, ex.member_id, COALESCE(m.name, 'General Overhead') AS member_name,
                CONCAT(ex.category, ' · ', ex.merchant) AS category_or_status, ex.status,
                0 AS regular_hours, 0 AS overtime_hours, COALESCE(ex.miles, 0) AS miles, ex.amount AS expense_amount
           FROM expenses ex
           JOIN users u ON u.id = ex.user_id
           LEFT JOIN members m ON m.id = ex.member_id
          WHERE ex.tenant_id=?${expFilter}
          ORDER BY ex.expense_date DESC LIMIT 500`,
        expParams
      ),
    ]);

    const combined = [...tsRows, ...expRows].map(r => ({
      ...r,
      regular_hours: Number(r.regular_hours || 0),
      overtime_hours: Number(r.overtime_hours || 0),
      miles: Number(r.miles || 0),
      expense_amount: canViewFees ? Number(r.expense_amount || 0) : null,
    }));
    return { rawRows: combined, dateKey: 'date_period' };
  }

  // osha_compliance_audit
  const wantAclOnly = filters.subMode === 'acl_matrix';
  const [oshaInsps, itaSubs, teamUsers] = await Promise.all([
    wantAclOnly
      ? Promise.resolve([])
      : q<any>(
          `SELECT 'OSHA Enforcement' AS record_type, oi.member_id,
                  COALESCE(m.name, oi.estab_name) AS subject_name,
                  oi.activity_nr AS identifier,
                  oi.jurisdiction_source AS scope_or_role,
                  COALESCE(oi.site_state, 'US') AS state_or_year,
                  COALESCE(oi.case_status, oi.insp_type, 'Recorded') AS status,
                  oi.violations_count AS primary_metric,
                  CONCAT('$', FORMAT(oi.total_current_penalty, 0)) AS secondary_value
             FROM osha_establishment_inspections oi
             LEFT JOIN members m ON m.id = oi.member_id
            WHERE oi.tenant_id=?
            ORDER BY oi.open_date DESC LIMIT 300`,
          [s.tenantId]
        ),
    wantAclOnly
      ? Promise.resolve([])
      : q<any>(
          `SELECT 'OSHA Form 300A ITA' AS record_type, s300.member_id,
                  s300.establishment_name AS subject_name,
                  COALESCE(s300.ita_confirmation_id, s300.ita_establishment_id, s300.id) AS identifier,
                  s300.target_environment AS scope_or_role,
                  CAST(s300.calendar_year AS CHAR) AS state_or_year,
                  s300.status,
                  (s300.deaths + s300.days_away_cases + s300.job_transfer_restriction_cases + s300.other_recordable_cases) AS primary_metric,
                  CONCAT(FORMAT(s300.total_hours_worked, 0), ' hrs') AS secondary_value
             FROM osha_300a_submissions s300
            WHERE s300.tenant_id=?
            ORDER BY s300.calendar_year DESC LIMIT 300`,
          [s.tenantId]
        ),
    canAdminAudit
      ? q<any>(
          `SELECT u.id, u.name, u.email, u.role, u.status, u.is_complimentary_seat,
                  (SELECT upo.effect FROM user_permission_overrides upo
                    WHERE upo.tenant_id=u.tenant_id AND upo.user_id=u.id AND upo.permission_key='team:fees.view' LIMIT 1) AS fee_override
             FROM users u
            WHERE u.tenant_id=?
            ORDER BY u.role, u.name`,
          [s.tenantId]
        )
      : Promise.resolve([]),
  ]);

  const tenantPolicyRow = await q<{ fee_visibility_mode: string | null; plan: string | null }>(
    'SELECT fee_visibility_mode, plan FROM tenants WHERE id=?',
    [s.tenantId]
  );
  const feePolicy = tenantPolicyRow[0]?.fee_visibility_mode || 'acl_per_user';
  const tenantPlan = tenantPolicyRow[0]?.plan || 'professional';

  const aclMapped = teamUsers.map(u => {
    const defaultFee = u.role === 'owner' || u.role === 'admin';
    const hasFeeAccess =
      feePolicy === 'hours_only_non_owners'
        ? u.role === 'owner'
        : u.fee_override === 'allow'
        ? true
        : u.fee_override === 'deny'
        ? false
        : defaultFee;
    return {
      record_type: 'Team ACL',
      subject_name: u.name,
      identifier: u.email,
      scope_or_role: u.role,
      state_or_year: u.is_complimentary_seat
        ? 'Complimentary ($0)'
        : isEnterprisePlan(tenantPlan) && u.role === 'owner'
        ? 'Enterprise Free Owner ($0)'
        : u.role === 'admin' || u.role === 'viewer'
        ? 'Free Role ($0)'
        : 'Paid Seat',
      status: u.status,
      primary_metric: 1,
      secondary_value: hasFeeAccess ? 'Fee Access: Allowed' : 'Fee Access: Hours-Only',
    };
  });

  const allAudit = [
    ...oshaInsps.map(x => ({ ...x, primary_metric: Number(x.primary_metric || 0) })),
    ...itaSubs.map(x => ({ ...x, primary_metric: Number(x.primary_metric || 0) })),
    ...aclMapped,
  ];
  return { rawRows: allAudit, dateKey: null };
}

export async function executeCombinatorialReport(
  s: Session,
  rawSpec: Partial<ReportQuerySpec> & { presetId?: string }
): Promise<ExecutedReportResult> {
  if (!can.viewReports(s)) {
    throw new Error('Missing team:reports.view permission.');
  }

  let spec: ReportQuerySpec;
  if (rawSpec.presetId) {
    const preset = REPORT_PRESETS.find(p => p.id === rawSpec.presetId);
    if (!preset) throw new Error('Requested report preset not found.');
    spec = preset.spec;
  } else {
    if (rawSpec.isCustomBuilder && !can.useCustomReportBuilder(s)) {
      throw new Error('Custom report builder requires team:reports.custom_builder permission.');
    }
    const subjKey: ReportSubjectKey =
      rawSpec.subject && REPORT_SUBJECTS[rawSpec.subject] ? rawSpec.subject : 'members_aging';
    const meta = REPORT_SUBJECTS[subjKey];
    spec = {
      subject: subjKey,
      columns: Array.isArray(rawSpec.columns) && rawSpec.columns.length ? rawSpec.columns : meta.defaultColumns,
      filters: rawSpec.filters || {},
      groupByPrimary: rawSpec.groupByPrimary ?? meta.defaultGroupBy,
      groupBySecondary: rawSpec.groupBySecondary || '',
      metricField: rawSpec.metricField || meta.defaultMetricField,
      metricAgg: rawSpec.metricAgg || meta.defaultMetricAgg,
      chartMode: rawSpec.chartMode || 'bar',
      sortBy: rawSpec.sortBy,
      sortDir: rawSpec.sortDir,
    };
  }

  const [{ canViewFees }, canInternal] = await Promise.all([
    canSessionViewFees(s),
    Promise.resolve(can.viewInternalNotes(s)),
  ]);
  const canAdminAudit = Boolean(can.manageTeam(s) || can.manageAcl(s) || s.role === 'owner' || s.role === 'admin');

  const subjectMeta = REPORT_SUBJECTS[spec.subject];
  const allowedColumns = getVisibleColumnsForSubject(spec.subject, canViewFees, canAdminAudit);
  const allowedKeys = new Set(allowedColumns.map(c => c.key));
  const redactedColumns = subjectMeta.columns.filter(c => !allowedKeys.has(c.key)).map(c => c.key);

  const selectedColumns = allowedColumns.filter(c => spec.columns.includes(c.key));
  const effectiveColumns = selectedColumns.length ? selectedColumns : allowedColumns.slice(0, 6);

  const { rawRows, dateKey } = await fetchSubjectRows(
    s,
    spec.subject,
    canViewFees,
    canInternal,
    canAdminAudit,
    spec.filters || {}
  );

  // Apply cascading UI filters
  const filteredRows = rawRows.filter(r => passesCommonFilters(r, spec.filters || {}, dateKey));

  // Redact disallowed columns from emitted row objects cleanly
  const finalRows = filteredRows.map(r => {
    const clean: Record<string, unknown> = {};
    for (const col of effectiveColumns) {
      clean[col.key] = r[col.key] ?? '';
    }
    // Preserve groupable keys if not explicitly displayed so pivot grouping works seamlessly
    if (spec.groupByPrimary && allowedKeys.has(spec.groupByPrimary) && !(spec.groupByPrimary in clean)) {
      clean[spec.groupByPrimary] = r[spec.groupByPrimary] ?? 'N/A';
    }
    if (spec.groupBySecondary && allowedKeys.has(spec.groupBySecondary) && !(spec.groupBySecondary in clean)) {
      clean[spec.groupBySecondary] = r[spec.groupBySecondary] ?? 'N/A';
    }
    if (spec.metricField && allowedKeys.has(spec.metricField) && !(spec.metricField in clean)) {
      clean[spec.metricField] = r[spec.metricField] ?? 0;
    }
    return clean;
  });

  // Sort if requested
  if (spec.sortBy && allowedKeys.has(spec.sortBy)) {
    const dir = spec.sortDir === 'asc' ? 1 : -1;
    const key = spec.sortBy;
    finalRows.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
    });
  }

  // Compute 1-2D Pivot Summary
  const g1Key = spec.groupByPrimary && allowedKeys.has(spec.groupByPrimary) ? spec.groupByPrimary : '';
  const g2Key = spec.groupBySecondary && allowedKeys.has(spec.groupBySecondary) ? spec.groupBySecondary : '';
  const mKey = spec.metricField && allowedKeys.has(spec.metricField) ? spec.metricField : '';
  const mAgg = spec.metricAgg || 'count';

  const groupMap = new Map<string, { g1: string; g2: string | null; count: number; sum: number }>();
  let grandTotalMetric = 0;

  for (const r of finalRows) {
    const g1 = g1Key ? String(r[g1Key] || 'Unspecified') : 'All Matching Records';
    const g2 = g2Key ? String(r[g2Key] || 'Unspecified') : null;
    const mapKey = g2 !== null ? `${g1}\u0000${g2}` : g1;
    const metricVal = mKey ? Number(r[mKey] || 0) : 1;
    const safeMetric = Number.isFinite(metricVal) ? metricVal : 0;

    const existing = groupMap.get(mapKey) || { g1, g2, count: 0, sum: 0 };
    existing.count += 1;
    existing.sum += safeMetric;
    groupMap.set(mapKey, existing);
    grandTotalMetric += safeMetric;
  }

  const grandDenominator = mAgg === 'count' ? Math.max(1, finalRows.length) : Math.max(0.0001, grandTotalMetric);
  const summaryRows: PivotSummaryRow[] = Array.from(groupMap.values())
    .map(g => {
      const numerator = mAgg === 'count' ? g.count : g.sum;
      return {
        groupPrimary: g.g1,
        groupSecondary: g.g2,
        count: g.count,
        sum: Math.round(g.sum * 100) / 100,
        avg: g.count > 0 ? Math.round((g.sum / g.count) * 100) / 100 : 0,
        pctOfTotal: Math.round((numerator / grandDenominator) * 1000) / 10,
      };
    })
    .sort((a, b) => (mAgg === 'count' ? b.count - a.count : b.sum - a.sum));

  return {
    subject: spec.subject,
    subjectLabel: subjectMeta.label,
    columns: effectiveColumns,
    rows: finalRows,
    summaryRows,
    groupByPrimary: g1Key,
    groupBySecondary: g2Key,
    metricField: mKey,
    metricAgg: mAgg,
    totals: {
      rowCount: finalRows.length,
      metricSum: Math.round(grandTotalMetric * 100) / 100,
      metricAvg: finalRows.length ? Math.round((grandTotalMetric / finalRows.length) * 100) / 100 : 0,
    },
    meta: {
      canViewFees,
      canInternalNotes: canInternal,
      canAdminAudit,
      generatedAt: new Date().toISOString(),
      redactedColumns,
    },
  };
}

function escapeCsvField(val: unknown): string {
  const safe = sanitizeCsvCell(val);
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatReportCsv(result: ExecutedReportResult): string {
  const header = result.columns.map(c => escapeCsvField(c.label)).join(',');
  const body = result.rows.map(r => result.columns.map(c => escapeCsvField(r[c.key])).join(','));
  return [header, ...body].join('\r\n');
}

function escapeXml(val: unknown): string {
  const safe = sanitizeCsvCell(val);
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatReportExcelXml(result: ExecutedReportResult, title: string): string {
  const summaryHeaders = ['Group', ...(result.groupBySecondary ? ['Sub-Group'] : []), 'Count', 'Metric Sum', 'Metric Avg', '% of Total'];
  const summaryXmlRows = [
    `<Row>${summaryHeaders.map(h => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('')}</Row>`,
    ...result.summaryRows.map(sr => {
      const cells = [
        `<Cell><Data ss:Type="String">${escapeXml(sr.groupPrimary)}</Data></Cell>`,
        ...(result.groupBySecondary ? [`<Cell><Data ss:Type="String">${escapeXml(sr.groupSecondary || '')}</Data></Cell>`] : []),
        `<Cell><Data ss:Type="Number">${sr.count}</Data></Cell>`,
        `<Cell><Data ss:Type="Number">${sr.sum}</Data></Cell>`,
        `<Cell><Data ss:Type="Number">${sr.avg}</Data></Cell>`,
        `<Cell><Data ss:Type="Number">${sr.pctOfTotal}</Data></Cell>`,
      ];
      return `<Row>${cells.join('')}</Row>`;
    }),
  ].join('');

  const dataHeaderXml = `<Row>${result.columns
    .map(c => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${escapeXml(c.label)}</Data></Cell>`)
    .join('')}</Row>`;

  const dataRowsXml = result.rows
    .map(r => {
      const cells = result.columns.map(c => {
        const raw = r[c.key];
        const isNum =
          (c.type === 'number' || c.type === 'hours' || c.type === 'currency_dollars') &&
          raw !== '' &&
          raw !== null &&
          raw !== undefined &&
          Number.isFinite(Number(raw));
        return isNum
          ? `<Cell><Data ss:Type="Number">${Number(raw)}</Data></Cell>`
          : `<Cell><Data ss:Type="String">${escapeXml(raw ?? '')}</Data></Cell>`;
      });
      return `<Row>${cells.join('')}</Row>`;
    })
    .join('');

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:Size="10"/></Style>
  <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#4B2454" ss:Pattern="Solid"/></Style>
 </Styles>
 <Worksheet ss:Name="Summary Pivot">
  <Table>
   <Row><Cell><Data ss:Type="String">${escapeXml(title + ' — ' + result.subjectLabel)}</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Generated: ${escapeXml(result.meta.generatedAt)} | Total Rows: ${result.totals.rowCount}</Data></Cell></Row>
   ${summaryXmlRows}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Underlying Data">
  <Table>
   ${dataHeaderXml}
   ${dataRowsXml}
  </Table>
 </Worksheet>
</Workbook>`;
}
