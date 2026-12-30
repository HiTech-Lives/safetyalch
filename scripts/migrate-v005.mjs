// Idempotent, non-destructive v0.0.5 schema upgrader (Multi-Round QC Workflow).
// Safe to run against any existing database; NEVER updates submitted inspections (respects 7-year immutability triggers).
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { runMigrateV004 } from './migrate-v004.mjs';

function parseDbConfig(rawUrl) {
  if (!rawUrl) throw new Error('DATABASE_URL is not set in .env');
  const u = new URL(rawUrl);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    connectTimeout: 10000,
    dateStrings: true,
  };
}

export async function runMigrateV005(existingConn = null) {
  const ownConn = !existingConn;
  const conn = existingConn || (await mysql.createConnection(parseDbConfig(process.env.DATABASE_URL)));
  const dbName = conn.config.database;

  await runMigrateV004(conn);

  async function hasColumn(table, column) {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?',
      [dbName, table, column]
    );
    return Number(rows[0]?.cnt || 0) > 0;
  }

  async function ensureColumn(table, column, defSql) {
    if (!(await hasColumn(table, column))) {
      await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${defSql}`);
      console.log(`  + Added column ${table}.${column}`);
    }
  }

  async function ensureEnumContains(table, column, value, fullDefSql) {
    const [rows] = await conn.query(
      'SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?',
      [dbName, table, column]
    );
    const colType = String(rows[0]?.COLUMN_TYPE || '');
    if (!colType.includes(`'${value}'`)) {
      await conn.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${fullDefSql}`);
      console.log(`  ~ Expanded enum ${table}.${column} to include '${value}'`);
    }
  }

  console.log('\nRunning v0.0.5 non-destructive QC workflow migration...');

  // 1. Add QC columns to inspections (never UPDATE rows with submitted_at IS NOT NULL)
  await ensureColumn('inspections', 'job_id', 'VARCHAR(36) NULL AFTER visit_id');
  await ensureColumn('inspections', 'qc_status', "ENUM('draft','in_qc','sent_back','approved') NOT NULL DEFAULT 'draft' AFTER meta_json");
  await ensureColumn('inspections', 'qc_submitted_at', 'DATETIME NULL AFTER qc_status');
  await ensureColumn('inspections', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER qc_submitted_at');
  await ensureColumn('inspections', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
  await ensureColumn('inspections', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

  // 2. Expand work_jobs.status & add QC review metadata
  await ensureEnumContains(
    'work_jobs',
    'status',
    'sent_back',
    "ENUM('received','scheduled','visit_done','client_submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'received'"
  );
  await ensureColumn('work_jobs', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER status');
  await ensureColumn('work_jobs', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
  await ensureColumn('work_jobs', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

  // 3. Expand quick_reports.status & add QC review metadata
  await ensureEnumContains(
    'quick_reports',
    'status',
    'sent_back',
    "ENUM('draft','submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'draft'"
  );
  await ensureColumn('quick_reports', 'qc_submitted_at', 'DATETIME NULL AFTER status');
  await ensureColumn('quick_reports', 'qc_reviewed_by', 'VARCHAR(36) NULL AFTER qc_submitted_at');
  await ensureColumn('quick_reports', 'qc_reviewed_at', 'DATETIME NULL AFTER qc_reviewed_by');
  await ensureColumn('quick_reports', 'qc_notes', 'TEXT NULL AFTER qc_reviewed_at');

  // 4. Create append-only qc_events table
  await conn.query(`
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

  // 5. Append-only triggers for qc_events (skip gracefully if binlog blocks trigger creation)
  const triggerDefs = [
    [
      'qc_events_append_only_u',
      `CREATE TRIGGER qc_events_append_only_u BEFORE UPDATE ON qc_events FOR EACH ROW
         SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QC review history is append-only.'`,
    ],
    [
      'qc_events_append_only_d',
      `CREATE TRIGGER qc_events_append_only_d BEFORE DELETE ON qc_events FOR EACH ROW
         SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QC review history is append-only.'`,
    ],
  ];
  for (const [name, sql] of triggerDefs) {
    const [exists] = await conn.query(
      'SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA=? AND TRIGGER_NAME=?',
      [dbName, name]
    );
    if (Number(exists[0]?.cnt || 0) === 0) {
      try {
        await conn.query(sql);
        console.log(`  + Created trigger ${name}`);
      } catch (err) {
        if (err?.errno === 1419 || err?.code === 'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER') {
          console.warn(`  ! Warning: MySQL binary logging blocked trigger ${name} creation without SUPER privilege.`);
        } else {
          throw err;
        }
      }
    }
  }

  console.log('v0.0.5 QC workflow migration completed cleanly.');
  if (ownConn) await conn.end();
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('migrate-v005.mjs')) {
  await runMigrateV005();
}
