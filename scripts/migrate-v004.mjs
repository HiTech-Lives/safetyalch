// Idempotent, non-destructive v0.0.4 schema & catalog upgrader.
// Safe to run against an existing v0.0.1 / v0.0.2 / v0.0.3 database OR right after scripts/seed.mjs.
import 'dotenv/config';
import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';
import { runMigrateV003 } from './migrate-v003.mjs';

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

export async function runMigrateV004(existingConn = null) {
  const ownConn = !existingConn;
  const conn = existingConn || (await mysql.createConnection(parseDbConfig(process.env.DATABASE_URL)));
  const dbName = conn.config.database;

  await runMigrateV003(conn);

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

  console.log('\nRunning v0.0.4 non-destructive schema & catalog migration...');

  // 1. Add v0.0.4 columns to existing tables
  await ensureColumn('tenants', 'fee_visibility_mode', "ENUM('acl_per_user','hours_only_non_owners') NOT NULL DEFAULT 'acl_per_user'");
  await ensureColumn('tenants', 'osha_config_json', 'JSON NULL');
  await ensureColumn('tenants', 'osha_credentials_enc', 'TEXT NULL');
  await ensureColumn('tenants', 'require_admin_mfa', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn('tenants', 'session_idle_timeout_minutes', 'INT NOT NULL DEFAULT 480');

  await ensureColumn('platform_users', 'mfa_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn('platform_users', 'mfa_totp_secret_enc', 'TEXT NULL');
  await ensureColumn('platform_users', 'mfa_recovery_hashes_json', 'JSON NULL');

  await ensureColumn('users', 'mfa_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn('users', 'mfa_totp_secret_enc', 'TEXT NULL');
  await ensureColumn('users', 'mfa_recovery_hashes_json', 'JSON NULL');

  await ensureColumn('member_contacts', 'phone', 'VARCHAR(60) NULL');
  await ensureColumn('member_contacts', 'title', 'VARCHAR(120) NULL');
  await ensureColumn('member_contacts', 'tags_json', 'JSON NULL');

  await ensureColumn('work_jobs', 'budgeted_hours', 'DECIMAL(8,2) NULL');
  await ensureColumn('engagements', 'annual_hours_budget', 'DECIMAL(10,2) NULL');
  await ensureColumn('engagements', 'display_mode', "ENUM('inherit','fees_and_hours','hours_only') NOT NULL DEFAULT 'inherit'");
  await ensureColumn('engagement_service_lines', 'budgeted_hours', 'DECIMAL(8,2) NULL');

  await ensureColumn('stored_files', 'crm_note_id', 'VARCHAR(36) NULL');
  await ensureColumn('stored_files', 'storage_backend', "ENUM('local','s3') NOT NULL DEFAULT 'local'");

  await ensureColumn('regulations', 'content_sha256', 'CHAR(64) NULL');
  await ensureColumn('regulations', 'pending_update_text', 'MEDIUMTEXT NULL');
  await ensureColumn('regulations', 'pending_detected_at', 'DATETIME NULL');

  // 2. Create v0.0.4 tables
  const createStatements = [
    `CREATE TABLE IF NOT EXISTS crm_note_flags (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      code VARCHAR(40) NOT NULL,
      label VARCHAR(120) NOT NULL,
      color CHAR(7) NOT NULL DEFAULT '#4b2454',
      is_pre_visit_alert TINYINT(1) NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      sort_order INT NOT NULL DEFAULT 10,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_cnf_code (tenant_id, code),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS crm_notes (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      member_id VARCHAR(36) NOT NULL,
      site_id VARCHAR(36) NULL,
      visit_id VARCHAR(36) NULL,
      job_id VARCHAR(36) NULL,
      inspection_id VARCHAR(20) NULL,
      parent_note_id VARCHAR(36) NULL,
      author_user_id VARCHAR(36) NOT NULL,
      department VARCHAR(80) NOT NULL DEFAULT 'Risk Management',
      category ENUM('pre_visit_brief','site_access_gate','phone_call','email','physical_visit','virtual_meeting','qc_coaching','risk_alert','underwriting','broker_touchpoint','historical_log') NOT NULL DEFAULT 'pre_visit_brief',
      visibility ENUM('field_and_office','internal_admin_qc') NOT NULL DEFAULT 'field_and_office',
      subject VARCHAR(220) NOT NULL,
      body TEXT NOT NULL,
      flags_json JSON NULL,
      pin_for_next_visit TINYINT(1) NOT NULL DEFAULT 0,
      activity_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      follow_up_due_on DATE NULL,
      follow_up_completed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_crm_member_date (tenant_id, member_id, activity_date),
      KEY idx_crm_site (tenant_id, site_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (site_id) REFERENCES sites(id),
      FOREIGN KEY (author_user_id) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS crm_note_attachments (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      crm_note_id VARCHAR(36) NOT NULL,
      stored_file_id VARCHAR(36) NOT NULL,
      display_name VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (crm_note_id) REFERENCES crm_notes(id),
      FOREIGN KEY (stored_file_id) REFERENCES stored_files(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS saved_reports (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      created_by VARCHAR(36) NOT NULL,
      name VARCHAR(190) NOT NULL,
      description VARCHAR(400) NULL,
      subject_area VARCHAR(60) NOT NULL,
      config_json JSON NOT NULL,
      is_shared TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS osha_sync_runs (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NULL,
      connector_key VARCHAR(40) NOT NULL,
      triggered_by VARCHAR(36) NULL,
      status ENUM('running','ok','error') NOT NULL DEFAULT 'ok',
      items_checked INT NOT NULL DEFAULT 0,
      items_updated INT NOT NULL DEFAULT 0,
      summary_text VARCHAR(500) NULL,
      detail_json JSON NULL,
      started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS osha_establishment_inspections (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      member_id VARCHAR(36) NULL,
      site_id VARCHAR(36) NULL,
      activity_nr VARCHAR(40) NOT NULL,
      reporting_id VARCHAR(40) NULL,
      jurisdiction_source ENUM('fed_osha','cal_osha','state_plan') NOT NULL DEFAULT 'fed_osha',
      estab_name VARCHAR(220) NOT NULL,
      site_address VARCHAR(255) NULL,
      site_city VARCHAR(120) NULL,
      site_state VARCHAR(16) NULL,
      site_zip VARCHAR(20) NULL,
      naics_code VARCHAR(20) NULL,
      insp_type VARCHAR(60) NULL,
      open_date DATE NULL,
      close_case_date DATE NULL,
      case_status VARCHAR(60) NULL,
      violations_count INT NOT NULL DEFAULT 0,
      serious_willful_repeat_count INT NOT NULL DEFAULT 0,
      total_initial_penalty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      total_current_penalty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      raw_json JSON NULL,
      pulled_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_osha_insp_act (tenant_id, activity_nr),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (site_id) REFERENCES sites(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS osha_establishment_violations (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      inspection_row_id VARCHAR(36) NOT NULL,
      activity_nr VARCHAR(40) NOT NULL,
      citation_id VARCHAR(40) NOT NULL,
      standard_cited VARCHAR(80) NOT NULL,
      viol_type VARCHAR(40) NULL,
      issuance_date DATE NULL,
      abate_date DATE NULL,
      initial_penalty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      current_penalty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      nr_instances INT NULL,
      nr_exposed INT NULL,
      gravity VARCHAR(20) NULL,
      description TEXT NULL,
      UNIQUE KEY uq_osha_viol_cit (tenant_id, activity_nr, citation_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (inspection_row_id) REFERENCES osha_establishment_inspections(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS osha_300a_submissions (
      id VARCHAR(36) PRIMARY KEY,
      tenant_id VARCHAR(36) NOT NULL,
      member_id VARCHAR(36) NOT NULL,
      site_id VARCHAR(36) NULL,
      ita_establishment_id VARCHAR(60) NULL,
      establishment_name VARCHAR(220) NOT NULL,
      ein VARCHAR(20) NULL,
      naics_code VARCHAR(16) NULL,
      calendar_year INT NOT NULL,
      annual_average_employees INT NOT NULL DEFAULT 0,
      total_hours_worked INT NOT NULL DEFAULT 0,
      no_injuries_illnesses TINYINT(1) NOT NULL DEFAULT 0,
      deaths INT NOT NULL DEFAULT 0,
      days_away_cases INT NOT NULL DEFAULT 0,
      job_transfer_restriction_cases INT NOT NULL DEFAULT 0,
      other_recordable_cases INT NOT NULL DEFAULT 0,
      total_days_away INT NOT NULL DEFAULT 0,
      total_days_restricted INT NOT NULL DEFAULT 0,
      total_injuries INT NOT NULL DEFAULT 0,
      total_skin_disorders INT NOT NULL DEFAULT 0,
      total_respiratory_conditions INT NOT NULL DEFAULT 0,
      total_poisonings INT NOT NULL DEFAULT 0,
      total_hearing_loss INT NOT NULL DEFAULT 0,
      total_other_illnesses INT NOT NULL DEFAULT 0,
      certifier_name VARCHAR(160) NULL,
      certifier_title VARCHAR(160) NULL,
      certifier_phone VARCHAR(60) NULL,
      certified_at DATE NULL,
      target_environment ENUM('sandbox','production') NOT NULL DEFAULT 'sandbox',
      status ENUM('draft','validated','submitted_sandbox','submitted_production','submission_error') NOT NULL DEFAULT 'draft',
      ita_confirmation_id VARCHAR(120) NULL,
      ita_response_json JSON NULL,
      submitted_by VARCHAR(36) NULL,
      submitted_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (site_id) REFERENCES sites(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS auth_rate_limits (
      bucket_key VARCHAR(190) PRIMARY KEY,
      hit_count INT NOT NULL DEFAULT 1,
      window_started_at DATETIME NOT NULL,
      locked_until DATETIME NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS mfa_login_challenges (
      id VARCHAR(36) PRIMARY KEY,
      challenge_token_hash CHAR(64) NOT NULL UNIQUE,
      email VARCHAR(190) NOT NULL,
      platform_user_id VARCHAR(36) NULL,
      requested_tenant_id VARCHAR(36) NULL,
      prefer_platform TINYINT(1) NOT NULL DEFAULT 0,
      next_path VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      user_agent VARCHAR(255) NULL,
      attempts INT NOT NULL DEFAULT 0,
      expires_at DATETIME NOT NULL,
      consumed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_mfa_chal_exp (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ];

  for (const stmt of createStatements) {
    await conn.query(stmt);
  }
  console.log('  ✓ v0.0.4 tables verified.');

  // 3. Backfill budgeted hours where missing so Hours-Only mode has clean figures immediately
  await conn.query('UPDATE work_jobs SET budgeted_hours = ROUND(GREATEST(2, fee / 185), 1) WHERE budgeted_hours IS NULL');
  await conn.query('UPDATE engagements SET annual_hours_budget = ROUND(GREATEST(10, annual_budget / 185), 1) WHERE annual_hours_budget IS NULL');
  await conn.query(
    `UPDATE engagement_service_lines
        SET budgeted_hours = CASE WHEN unit_type = 'hourly' THEN COALESCE(planned_count, 0) ELSE ROUND(GREATEST(2, planned_total / 185), 1) END
      WHERE budgeted_hours IS NULL`
  );

  // 4. Seed default CRM Note Flags for every tenant
  const defaultFlags = [
    ['GATE-PPE', 'Gate / PPE Access Alert', '#c92a2a', 1, 10],
    ['PRIOR-OSHA', 'Prior OSHA Inspection', '#d9480f', 1, 20],
    ['SPANISH', 'Bilingual Spanish Required', '#4b2454', 1, 30],
    ['FRM-WATCH', 'Focus Risk / Watch-List', '#e67700', 1, 40],
    ['UW-ALERT', 'Underwriting Coordination', '#1f4f6e', 0, 50],
    ['QC-COACH', 'QC Reviewer Coaching', '#2b8a3e', 0, 60],
    ['VIP-EXEC', 'Executive / Broker Brief', '#241f1c', 0, 70],
  ];
  const [tenants] = await conn.query('SELECT id FROM tenants');
  for (const t of tenants) {
    for (const [code, label, color, isPre, sortOrder] of defaultFlags) {
      await conn.query(
        `INSERT IGNORE INTO crm_note_flags (id, tenant_id, code, label, color, is_pre_visit_alert, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [`cnf-${t.id}-${code.toLowerCase()}`, t.id, code, label, color, isPre, sortOrder]
      );
    }
  }

  // 5. Seed Expanded Core FedOSHA (29 CFR) & Cal/OSHA Title 8 Regulations (trigger-safe INSERT IGNORE)
  const expandedRegs = [
    [
      'FED-1904-41',
      'FED',
      'Fed OSHA',
      '29 CFR 1904.41',
      'Electronic submission of Employer Identification Number (EIN) and injury and illness records to OSHA (ITA)',
      'recordkeeping',
      'Establishments with 250+ employees, or 20–249 employees in designated high-hazard NAICS, must submit Form 300A annually by March 2 via the OSHA Injury Tracking Application (ITA); establishments with 100+ employees in Appendix B industries also submit Forms 300/301 case data.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1904/section-1904.41',
      'Mandatory annual ITA electronic filing threshold rule.',
    ],
    [
      'FED-1910-147',
      'FED',
      'Fed OSHA',
      '29 CFR 1910.147',
      'The control of hazardous energy (lockout/tagout)',
      'lockout_tagout',
      'Requires written energy control procedures, authorized/affected employee training, periodic annual inspections, and energy-isolating lock/tag devices during servicing and maintenance.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-J/section-1910.147',
      'Applies when unexpected energization or startup could cause injury.',
    ],
    [
      'FED-1910-134',
      'FED',
      'Fed OSHA',
      '29 CFR 1910.134',
      'Respiratory protection',
      'respiratory',
      'Mandates a written worksite-specific respiratory protection program, medical evaluations, annual fit testing, and cleaning/storage procedures whenever respirators are required.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-I/section-1910.134',
      'Also incorporated by reference into Construction (1926.103).',
    ],
    [
      'FED-1926-501',
      'FED',
      'Fed OSHA',
      '29 CFR 1926.501',
      'Duty to have fall protection (Construction 6-Foot Rule)',
      'fall',
      'Requires fall protection systems (guardrails, safety nets, or personal fall arrest systems) for construction employees working on surfaces with unprotected sides/edges 6 feet or more above a lower level.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1926/subpart-M/section-1926.501',
      'Fed OSHA #1 most frequently cited construction standard.',
    ],
    [
      'FED-1926-1053',
      'FED',
      'Fed OSHA',
      '29 CFR 1926.1053',
      'Ladders (Construction — 36-Inch Landing Extension & Tie-Off)',
      'ladders',
      'Portable ladders used for access to an upper landing surface must have side rails extending at least 3 feet (36 inches) above the landing or be secured at the top with a grasping device.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1926/subpart-X/section-1926.1053',
      'Primary FedOSHA citation for roofing and framing ladder access.',
    ],
    [
      'FED-1928-57',
      'FED',
      'Fed OSHA',
      '29 CFR 1928.57',
      'Guarding of farm field equipment, farmstead equipment, and cotton gins',
      'machine_guarding',
      'Requires guarding of all power take-off (PTO) shafts, nip points, belts, chains, and rotating components on agricultural tractors, field equipment, and packing/farmstead machinery.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1928/subpart-C/section-1928.57',
      'Core AgriShield PTO and farm equipment guarding baseline.',
    ],
    [
      'FED-1915-14',
      'FED',
      'Fed OSHA',
      '29 CFR 1915.14',
      'Hot work (Shipyard Employment)',
      'hot_work',
      'Prohibits hot work in or on spaces containing flammable liquids, gases, or residues until a Marine Chemist or Shipyard Competent Person tests and issues a safe-for-hot-work certificate.',
      'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1915/subpart-B/section-1915.14',
      'Retained under exclusive Federal OSHA maritime jurisdiction even in State Plan states.',
    ],
    [
      'CA-1509',
      'CA',
      'Cal/OSHA',
      '8 CCR 1509',
      'Injury and Illness Prevention Program (Construction) & Code of Safe Practices',
      'iipp',
      'Every California construction employer must maintain an IIPP per §3203, adopt and post a written Code of Safe Practices at each jobsite, and conduct supervisor toolbox/tailgate safety meetings at least every 10 working days.',
      'https://www.dir.ca.gov/title8/1509.html',
      'Construction-specific IIPP overlay requiring 10-working-day tailgate meetings.',
    ],
    [
      'CA-1541-1',
      'CA',
      'Cal/OSHA',
      '8 CCR 1541.1',
      'Requirements for Protective Systems (Excavations & Trenches >= 5 ft)',
      'trenching',
      'Trenches 5 feet or deeper (or shallower where cave-in potential exists) require sloping, benching, shoring, or shielding designed by a Competent Person, plus an annual/project Cal/OSHA excavation permit prior to digging.',
      'https://www.dir.ca.gov/title8/1541_1.html',
      'Note Cal/OSHA permit requirement at >=5 ft depth in 8 CCR 341.',
    ],
    [
      'CA-3668',
      'CA',
      'Cal/OSHA',
      '8 CCR 3668',
      'Powered Industrial Truck Operator Training',
      'forklift',
      'Mandates formal instruction, practical hands-on training, site-specific evaluation, and 3-year refresher evaluation for all forklift and powered industrial truck operators.',
      'https://www.dir.ca.gov/title8/3668.html',
      'California equivalent of 29 CFR 1910.178(l).',
    ],
  ];

  for (const [regId, jur, agency, code, title, topic, summary, sourceUrl, notes] of expandedRegs) {
    await conn.query(
      `INSERT IGNORE INTO regulations (reg_id, tenant_id, jurisdiction, agency, code, title, topic, summary, verbatim_text, source_url, verified_on, verified_by, status, notes, content_sha256)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, 'UNVERIFIED - ready for live sync', ?, ?)`,
      [
        regId,
        jur,
        agency,
        code,
        title,
        topic,
        summary,
        sourceUrl,
        notes,
        createHash('sha256').update(`${code}|${summary}`).digest('hex'),
      ]
    );
  }

  // 6. Seed Sample CRM Pre-Visit Briefings, Threaded Replies, Internal QC Note & OSHA Records on t1
  const [m8Row] = await conn.query("SELECT id FROM members WHERE id='m8' AND tenant_id='t1'");
  const [u1Row] = await conn.query("SELECT id FROM users WHERE id='u1' AND tenant_id='t1'");
  const [u2Row] = await conn.query("SELECT id FROM users WHERE id='u2' AND tenant_id='t1'");

  if (m8Row.length && u1Row.length) {
    const dMinus2 = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const dMinus1 = new Date(Date.now() - 1 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const dPlus5 = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

    await conn.query(
      `INSERT IGNORE INTO crm_notes
        (id, tenant_id, member_id, site_id, visit_id, job_id, author_user_id, department, category, visibility, subject, body, flags_json, pin_for_next_visit, activity_date, follow_up_due_on)
       VALUES (?, 't1', 'm8', 's13', 'v1', 'J-1001', 'u1', 'Risk Management', 'pre_visit_brief', 'field_and_office', ?, ?, ?, 1, ?, ?)`,
      [
        'crm-t1-m8-1',
        'Gate Check-In, Subcontractor Escort & Ladder Tie-Off Focus',
        'Report to West Loading Dock security trailer to sign visitor log and collect hard-hat visitor sticker. Ask for Superintendent Jorge Medina (916-555-0148). Prior visit identified Delta Sheet Metal portable ladder below 36-inch landing extension — verify full correction before signing off.',
        JSON.stringify(['GATE-PPE', 'PRIOR-OSHA']),
        dMinus2,
        dPlus5,
      ]
    );

    if (u2Row.length) {
      await conn.query(
        `INSERT IGNORE INTO crm_notes
          (id, tenant_id, member_id, site_id, parent_note_id, author_user_id, department, category, visibility, subject, body, flags_json, pin_for_next_visit, activity_date)
         VALUES (?, 't1', 'm8', 's13', 'crm-t1-m8-1', 'u2', 'QC / Admin', 'phone_call', 'field_and_office', ?, ?, ?, 1, ?)`,
        [
          'crm-t1-m8-2',
          'Re: Confirmed Morning Gate Access with Jorge Medina',
          'Spoke with Jorge Medina at 4:15 PM — West gate opens at 07:30 AM and Delta Sheet Metal foreman will meet you at Bay 4.',
          JSON.stringify(['GATE-PPE']),
          dMinus1,
        ]
      );
      await conn.query(
        `INSERT IGNORE INTO crm_notes
          (id, tenant_id, member_id, site_id, job_id, author_user_id, department, category, visibility, subject, body, flags_json, pin_for_next_visit, activity_date)
         VALUES (?, 't1', 'm8', 's13', 'J-1001', 'u2', 'QC / Admin', 'underwriting', 'internal_admin_qc', ?, ?, ?, 0, ?)`,
        [
          'crm-t1-m8-3',
          '[Internal Admin/QC] Captive Fee Cap & Carrier SLA Reminder',
          'Golden State Contractors Captive caps post-incident reviews at $1,850 fixed fee (10.0 budgeted hrs max without PM addendum). Do not share fee schedule with subcontractor contacts on site.',
          JSON.stringify(['UW-ALERT', 'QC-COACH']),
          dMinus1,
        ]
      );
    }

    // Additional member pre-visit brief for Valley Crest Farms (m2)
    const [m2Row] = await conn.query("SELECT id FROM members WHERE id='m2' AND tenant_id='t1'");
    if (m2Row.length) {
      await conn.query(
        `INSERT IGNORE INTO crm_notes
          (id, tenant_id, member_id, site_id, visit_id, job_id, author_user_id, department, category, visibility, subject, body, flags_json, pin_for_next_visit, activity_date)
         VALUES (?, 't1', 'm2', 's4', 'v2', 'J-1002', 'u1', 'Risk Management', 'pre_visit_brief', 'field_and_office', ?, ?, ?, 1, ?)`,
        [
          'crm-t1-m2-1',
          'Bilingual Spanish Crew Briefing & High-Heat Shade Verification',
          'North Ranch harvest crews are primarily Spanish-speaking. Bring bilingual 8 CCR 3395 shade/water pocket cards and verify 10-minute cool-down rest log compliance when ambient temperatures exceed 95°F.',
          JSON.stringify(['SPANISH', 'FRM-WATCH']),
          dMinus2,
        ]
      );
    }

    // Seed sample OSHA Enforcement Inspection + Violations for Cal Plains Roofing (m8) & Ridgeline (m1)
    await conn.query(
      `INSERT IGNORE INTO osha_establishment_inspections
        (id, tenant_id, member_id, site_id, activity_nr, reporting_id, jurisdiction_source, estab_name, site_address, site_city, site_state, site_zip, naics_code, insp_type, open_date, close_case_date, case_status, violations_count, serious_willful_repeat_count, total_initial_penalty, total_current_penalty)
       VALUES (?, 't1', 'm8', 's13', '174829104', '0950621', 'cal_osha', 'Cal Plains Roofing, Inc.', '1420 Industrial Pkwy', 'West Sacramento', 'CA', '95691', '238160', 'Complaint', '2025-08-14', '2025-11-03', 'Closed', 2, 1, 6750.00, 4500.00)`,
      ['oinsp-t1-ca1']
    );
    await conn.query(
      `INSERT IGNORE INTO osha_establishment_violations
        (id, tenant_id, inspection_row_id, activity_nr, citation_id, standard_cited, viol_type, issuance_date, abate_date, initial_penalty, current_penalty, nr_instances, nr_exposed, gravity, description)
       VALUES (?, 't1', 'oinsp-t1-ca1', '174829104', '01001A', 'T8 CCR 1675(i)', 'Serious', '2025-09-18', '2025-10-02', 5400.00, 3600.00, 1, 4, 'High', 'Portable extension ladder at loading bay parapet extended less than 36 inches above upper landing and lacked tie-off.')`,
      ['oviol-t1-ca1']
    );
    await conn.query(
      `INSERT IGNORE INTO osha_establishment_violations
        (id, tenant_id, inspection_row_id, activity_nr, citation_id, standard_cited, viol_type, issuance_date, abate_date, initial_penalty, current_penalty, nr_instances, nr_exposed, gravity, description)
       VALUES (?, 't1', 'oinsp-t1-ca1', '174829104', '01002', 'T8 CCR 1509(a)', 'General', '2025-09-18', '2025-10-15', 1350.00, 900.00, 1, 8, 'Low', 'Jobsite tailgate safety meeting documentation missing 10-working-day signature log.')`,
      ['oviol-t1-ca2']
    );

    const [m1Row] = await conn.query("SELECT id FROM members WHERE id='m1' AND tenant_id='t1'");
    if (m1Row.length) {
      await conn.query(
        `INSERT IGNORE INTO osha_establishment_inspections
          (id, tenant_id, member_id, site_id, activity_nr, reporting_id, jurisdiction_source, estab_name, site_address, site_city, site_state, site_zip, naics_code, insp_type, open_date, close_case_date, case_status, violations_count, serious_willful_repeat_count, total_initial_penalty, total_current_penalty)
         VALUES (?, 't1', 'm1', 's1', '178204512', '0950615', 'fed_osha', 'Ridgeline Distribution LLC', '2840 E Jensen Ave', 'Fresno', 'CA', '93706', '493110', 'Planned', '2025-05-20', '2025-07-12', 'Closed', 1, 1, 4200.00, 2950.00)`,
        ['oinsp-t1-fed1']
      );
      await conn.query(
        `INSERT IGNORE INTO osha_establishment_violations
          (id, tenant_id, inspection_row_id, activity_nr, citation_id, standard_cited, viol_type, issuance_date, abate_date, initial_penalty, current_penalty, nr_instances, nr_exposed, gravity, description)
         VALUES (?, 't1', 'oinsp-t1-fed1', '178204512', '01001', '29 CFR 1910.178(l)(4)', 'Serious', '2025-06-11', '2025-06-28', 4200.00, 2950.00, 2, 6, 'Moderate', 'Powered industrial truck refresher evaluation overdue for warehouse reach-truck operators.')`,
        ['oviol-t1-fed1']
      );

      // Seed 1 sample validated OSHA Form 300A submission draft ready for ITA preview/sandbox
      await conn.query(
        `INSERT IGNORE INTO osha_300a_submissions
          (id, tenant_id, member_id, site_id, ita_establishment_id, establishment_name, ein, naics_code, calendar_year,
           annual_average_employees, total_hours_worked, no_injuries_illnesses, deaths, days_away_cases, job_transfer_restriction_cases,
           other_recordable_cases, total_days_away, total_days_restricted, total_injuries, total_skin_disorders,
           total_respiratory_conditions, total_poisonings, total_hearing_loss, total_other_illnesses,
           certifier_name, certifier_title, certifier_phone, certified_at, target_environment, status)
         VALUES (?, 't1', 'm1', 's1', 'EST-994210', 'Ridgeline Distribution — Fresno DC', '94-3829104', '493110', 2025,
                 142, 289400, 0, 0, 2, 1,
                 3, 18, 12, 6, 0,
                 0, 0, 0, 0,
                 'M. Ruiz', 'VP of Logistics & Safety', '(559) 555-0122', '2026-02-01', 'sandbox', 'validated')`,
        ['ita300a-t1-m1-2025']
      );
    }
  }

  console.log('v0.0.4 schema & catalog migration completed cleanly.');
  if (ownConn) await conn.end();
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('migrate-v004.mjs')) {
  await runMigrateV004();
}
