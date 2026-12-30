import { q, one, exec, nowSql } from './db';

export type QcStatus = 'draft' | 'in_qc' | 'sent_back' | 'approved';
export type QcEntityType = 'inspection' | 'quick_report' | 'work_job';
export type QcAction = 'submitted_for_qc' | 'resubmitted_for_qc' | 'recalled_to_draft' | 'sent_back' | 'approved';

export interface QcEventRow {
  id: number;
  tenant_id: string;
  entity_type: QcEntityType;
  entity_id: string;
  job_id: string | null;
  actor_user_id: string;
  actor_name: string;
  actor_role: string;
  action: QcAction;
  note: string | null;
  created_at: string;
}

const g = globalThis as unknown as { __qcSchemaPromise?: Promise<void> };

/**
 * Ensures QC columns, 'sent_back' status enum values, and qc_events table exist.
 * Idempotent & cached once per server process. Never modifies rows with submitted_at IS NOT NULL.
 */
export async function ensureQcSchema(): Promise<void> {
  if (g.__qcSchemaPromise) return g.__qcSchemaPromise;

  g.__qcSchemaPromise = (async () => {
    try {
      const hasCol = async (table: string, column: string) => {
        const row = await one<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
          [table, column]
        );
        return Number(row?.cnt || 0) > 0;
      };

      const ensureCol = async (table: string, column: string, defSql: string) => {
        if (!(await hasCol(table, column))) {
          await exec(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${defSql}`);
        }
      };

      const ensureEnumHas = async (table: string, column: string, value: string, defSql: string) => {
        const row = await one<{ COLUMN_TYPE: string }>(
          'SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
          [table, column]
        );
        if (!String(row?.COLUMN_TYPE || '').includes(`'${value}'`)) {
          await exec(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${defSql}`);
        }
      };

      await ensureCol('inspections', 'job_id', 'VARCHAR(36) NULL AFTER visit_id');
      await ensureCol('inspections', 'qc_status', "ENUM('draft','in_qc','sent_back','approved') NOT NULL DEFAULT 'draft' AFTER meta_json");
      await ensureCol('inspections', 'qc_submitted_at', 'DATETIME NULL AFTER qc_status');
      await ensureCol('inspections', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER qc_submitted_at');
      await ensureCol('inspections', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
      await ensureCol('inspections', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

      await ensureEnumHas(
        'work_jobs',
        'status',
        'sent_back',
        "ENUM('received','scheduled','visit_done','client_submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'received'"
      );
      await ensureCol('work_jobs', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER status');
      await ensureCol('work_jobs', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
      await ensureCol('work_jobs', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

      await ensureEnumHas(
        'quick_reports',
        'status',
        'sent_back',
        "ENUM('draft','submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'draft'"
      );
      await ensureCol('quick_reports', 'qc_submitted_at', 'DATETIME NULL AFTER status');
      await ensureCol('quick_reports', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER qc_submitted_at');
      await ensureCol('quick_reports', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
      await ensureCol('quick_reports', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

      await exec(`
        CREATE TABLE IF NOT EXISTS qc_events (
          id BIGINT AUTO_INCREMENT PRIMARY KEY,
          tenant_id VARCHAR(36) NOT NULL,
          entity_type ENUM('inspection','quick_report','work_job') NOT NULL,
          entity_id VARCHAR(36) NOT NULL,
          job_id VARCHAR(36) NULL,
          actor_user_id VARCHAR(36) NOT NULL,
          action ENUM('submitted_for_qc','resubmitted_for_qc','recalled_to_draft','sent_back','approved') NOT NULL,
          note TEXT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          KEY idx_qc_entity (tenant_id, entity_type, entity_id, created_at),
          KEY idx_qc_job (tenant_id, job_id, created_at),
          FOREIGN KEY (tenant_id) REFERENCES tenants(id),
          FOREIGN KEY (actor_user_id) REFERENCES users(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    } catch (err) {
      g.__qcSchemaPromise = undefined;
      throw err;
    }
  })();

  return g.__qcSchemaPromise;
}

/**
 * Computes effective QC status for an inspection without ever modifying immutable submitted rows.
 */
export function effectiveInspectionQcStatus(insp: {
  submitted_at?: string | null;
  qc_status?: string | null;
}): QcStatus {
  if (insp.submitted_at) return 'approved';
  const raw = String(insp.qc_status || 'draft');
  if (raw === 'in_qc' || raw === 'sent_back' || raw === 'approved') return raw;
  return 'draft';
}

export async function recordQcEvent(opts: {
  tenantId: string;
  entityType: QcEntityType;
  entityId: string;
  jobId?: string | null;
  actorUserId: string;
  action: QcAction;
  note?: string | null;
}): Promise<void> {
  await ensureQcSchema();
  await exec(
    `INSERT INTO qc_events (tenant_id, entity_type, entity_id, job_id, actor_user_id, action, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.tenantId,
      opts.entityType,
      opts.entityId,
      opts.jobId || null,
      opts.actorUserId,
      opts.action,
      opts.note ? String(opts.note).trim() : null,
      nowSql(),
    ]
  );
}

export async function listQcEvents(
  tenantId: string,
  opts: {
    entityType?: QcEntityType;
    entityId?: string;
    jobId?: string | null;
    linkedInspectionId?: string | null;
    linkedQuickReportId?: string | null;
  }
): Promise<QcEventRow[]> {
  await ensureQcSchema();
  const clauses: string[] = [];
  const params: unknown[] = [tenantId];

  if (opts.entityType && opts.entityId) {
    clauses.push('(qe.entity_type = ? AND qe.entity_id = ?)');
    params.push(opts.entityType, opts.entityId);
  }
  if (opts.jobId) {
    clauses.push('qe.job_id = ?');
    params.push(opts.jobId);
  }
  if (opts.linkedInspectionId) {
    clauses.push("(qe.entity_type = 'inspection' AND qe.entity_id = ?)");
    params.push(opts.linkedInspectionId);
  }
  if (opts.linkedQuickReportId) {
    clauses.push("(qe.entity_type = 'quick_report' AND qe.entity_id = ?)");
    params.push(opts.linkedQuickReportId);
  }

  if (clauses.length === 0) return [];

  return q<QcEventRow>(
    `SELECT qe.*, u.name AS actor_name, u.role AS actor_role
       FROM qc_events qe
       JOIN users u ON u.id = qe.actor_user_id
      WHERE qe.tenant_id = ? AND (${clauses.join(' OR ')})
      ORDER BY qe.created_at DESC, qe.id DESC`,
    params
  );
}

export async function findLinkedJobForInspection(
  tenantId: string,
  inspectionId: string,
  visitId?: string | null,
  jobId?: string | null
): Promise<any | null> {
  await ensureQcSchema();
  if (jobId) {
    const j = await one<any>('SELECT * FROM work_jobs WHERE id = ? AND tenant_id = ?', [jobId, tenantId]);
    if (j) return j;
  }
  const byInsp = await one<any>('SELECT * FROM work_jobs WHERE inspection_id = ? AND tenant_id = ? LIMIT 1', [
    inspectionId,
    tenantId,
  ]);
  if (byInsp) return byInsp;

  if (visitId) {
    const v = await one<{ job_id: string | null }>('SELECT job_id FROM visits WHERE id = ? AND tenant_id = ?', [
      visitId,
      tenantId,
    ]);
    if (v?.job_id) {
      const byVisit = await one<any>('SELECT * FROM work_jobs WHERE id = ? AND tenant_id = ?', [v.job_id, tenantId]);
      if (byVisit) return byVisit;
    }
  }
  return null;
}

/**
 * Transitions a work_jobs row to 'delivered' and increments engagement deliverables_done ONLY on initial transition.
 */
export async function deliverWorkJob(
  tenantId: string,
  jobId: string,
  reviewerId: string,
  note: string | null
): Promise<void> {
  await ensureQcSchema();
  const job = await one<any>('SELECT id, status, engagement_id FROM work_jobs WHERE id = ? AND tenant_id = ?', [
    jobId,
    tenantId,
  ]);
  if (!job) return;
  const wasDelivered = job.status === 'delivered';
  await exec(
    `UPDATE work_jobs
        SET status = 'delivered', qc_reviewed_by = ?, qc_reviewed_at = ?, qc_notes = COALESCE(?, qc_notes)
      WHERE id = ? AND tenant_id = ?`,
    [reviewerId, nowSql(), note ? String(note).trim() : null, jobId, tenantId]
  );
  if (!wasDelivered && job.engagement_id) {
    await exec(
      'UPDATE engagements SET deliverables_done = LEAST(deliverables_total, deliverables_done + 1), last_activity_at = ? WHERE id = ? AND tenant_id = ?',
      [nowSql(), job.engagement_id, tenantId]
    );
  }
}
