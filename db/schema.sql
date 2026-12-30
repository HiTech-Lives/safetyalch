-- The Safety Alchemist · MySQL 8 schema (v0.0.4)
-- Statements are separated by "-- @@" lines so scripts/apply-schema.mjs can run triggers without DELIMITER.

CREATE TABLE tenants (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  custom_domain VARCHAR(190) NULL UNIQUE,
  email_sender VARCHAR(190) NULL,
  email_sender_verified TINYINT(1) NOT NULL DEFAULT 0,
  accent CHAR(7) NOT NULL DEFAULT '#4b2454',
  logo_key VARCHAR(255) NULL,
  brand_scopes JSON NOT NULL,
  ai_config_json JSON NULL,
  ai_credentials_enc TEXT NULL,
  sso_config_json JSON NULL,
  group_label VARCHAR(60) NOT NULL DEFAULT 'Portfolio Groups',
  fee_visibility_mode ENUM('acl_per_user','hours_only_non_owners') NOT NULL DEFAULT 'acl_per_user',
  osha_config_json JSON NULL,
  osha_credentials_enc TEXT NULL,
  require_admin_mfa TINYINT(1) NOT NULL DEFAULT 0,
  session_idle_timeout_minutes INT NOT NULL DEFAULT 480,
  seats_purchased INT NOT NULL DEFAULT 1,
  plan VARCHAR(40) NOT NULL DEFAULT 'professional',
  status ENUM('active','trial','suspended') NOT NULL DEFAULT 'active',
  payment_provider VARCHAR(40) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE platform_users (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('platform_super_admin','platform_ops_admin','platform_compliance_editor','platform_support_viewer') NOT NULL,
  status ENUM('active','invited','suspended') NOT NULL DEFAULT 'active',
  mfa_enabled TINYINT(1) NOT NULL DEFAULT 0,
  mfa_totp_secret_enc TEXT NULL,
  mfa_recovery_hashes_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE platform_user_acl (
  platform_user_id VARCHAR(36) NOT NULL,
  permission_key VARCHAR(80) NOT NULL,
  effect ENUM('allow','deny') NOT NULL,
  updated_by VARCHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (platform_user_id, permission_key),
  FOREIGN KEY (platform_user_id) REFERENCES platform_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE platform_sessions (
  id VARCHAR(36) PRIMARY KEY,
  platform_user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (platform_user_id) REFERENCES platform_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE platform_audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_platform_user_id VARCHAR(36) NULL,
  action VARCHAR(80) NOT NULL,
  target_tenant_id VARCHAR(36) NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id VARCHAR(60) NOT NULL,
  detail JSON NULL,
  KEY idx_plat_audit (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER platform_audit_append_only_u BEFORE UPDATE ON platform_audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Platform audit log is append-only.';
-- @@
CREATE TRIGGER platform_audit_append_only_d BEFORE DELETE ON platform_audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Platform audit log is append-only.';
-- @@
CREATE TABLE users (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NULL,
  role ENUM('owner','admin','supervisor','consultant','underwriting','viewer') NOT NULL,
  status ENUM('active','invited','suspended') NOT NULL DEFAULT 'invited',
  supervisor_id VARCHAR(36) NULL,
  is_platform_admin TINYINT(1) NOT NULL DEFAULT 0,
  is_complimentary_seat TINYINT(1) NOT NULL DEFAULT 0,
  mfa_enabled TINYINT(1) NOT NULL DEFAULT 0,
  mfa_totp_secret_enc TEXT NULL,
  mfa_recovery_hashes_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_email (tenant_id, email),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (supervisor_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER users_max_two_owners BEFORE INSERT ON users FOR EACH ROW
BEGIN
  IF NEW.role = 'owner' AND NEW.status <> 'suspended' AND (SELECT COUNT(*) FROM users WHERE tenant_id = NEW.tenant_id AND role = 'owner' AND status <> 'suspended') >= 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An account can have at most two Owners.';
  END IF;
END
-- @@
CREATE TRIGGER users_max_two_owners_u BEFORE UPDATE ON users FOR EACH ROW
BEGIN
  IF NEW.role = 'owner' AND NEW.status <> 'suspended' AND (OLD.role <> 'owner' OR OLD.status = 'suspended')
     AND (SELECT COUNT(*) FROM users WHERE tenant_id = NEW.tenant_id AND role = 'owner' AND status <> 'suspended' AND id <> NEW.id) >= 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An account can have at most two Owners.';
  END IF;
END
-- @@
CREATE TABLE user_sessions (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE platform_impersonation_sessions (
  id VARCHAR(36) PRIMARY KEY,
  platform_user_id VARCHAR(36) NOT NULL,
  target_tenant_id VARCHAR(36) NOT NULL,
  target_user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  reason VARCHAR(500) NOT NULL,
  expires_at DATETIME NOT NULL,
  ended_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (platform_user_id) REFERENCES platform_users(id),
  FOREIGN KEY (target_tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (target_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE tenant_role_permissions (
  tenant_id VARCHAR(36) NOT NULL,
  role VARCHAR(32) NOT NULL,
  permission_key VARCHAR(80) NOT NULL,
  effect ENUM('allow','deny') NOT NULL,
  PRIMARY KEY (tenant_id, role, permission_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE user_permission_overrides (
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  permission_key VARCHAR(80) NOT NULL,
  effect ENUM('allow','deny') NOT NULL,
  updated_by VARCHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, permission_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE industry_lines (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  shield_brand VARCHAR(80) NULL,
  is_core_shield TINYINT(1) NOT NULL DEFAULT 0,
  federal_baseline VARCHAR(255) NULL,
  state_overlay_notes TEXT NULL,
  special_rule_alert TEXT NULL,
  default_topics_json JSON NULL,
  legacy_aliases_json JSON NULL,
  sort_order INT NOT NULL DEFAULT 100,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE industry_subsectors (
  id VARCHAR(36) PRIMARY KEY,
  industry_line_id VARCHAR(36) NOT NULL,
  tenant_id VARCHAR(36) NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT NULL,
  sort_order INT NOT NULL DEFAULT 10,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  FOREIGN KEY (industry_line_id) REFERENCES industry_lines(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE tenant_disabled_industries (
  tenant_id VARCHAR(36) NOT NULL,
  industry_line_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (tenant_id, industry_line_id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (industry_line_id) REFERENCES industry_lines(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE tenant_member_groups (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  group_type ENUM('sig_captive','retail_rsa','carrier_program','association','internal_division','custom') NOT NULL DEFAULT 'custom',
  accent_color CHAR(7) NOT NULL DEFAULT '#4b2454',
  billing_mode ENUM('included_captive','fee_for_service','scoro_invoiced','hourly','none') NOT NULL DEFAULT 'included_captive',
  sort_order INT NOT NULL DEFAULT 10,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_tmg_code (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE user_group_scopes (
  user_id VARCHAR(36) NOT NULL,
  group_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (user_id, group_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (group_id) REFERENCES tenant_member_groups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE tenant_relationship_types (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  code VARCHAR(32) NOT NULL,
  label VARCHAR(120) NOT NULL,
  rolls_up_analytics TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_trt_code (tenant_id, code),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE seat_requests (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  requested_by VARCHAR(36) NOT NULL,
  invite_email VARCHAR(190) NOT NULL,
  invite_role ENUM('admin','supervisor','consultant','underwriting','viewer') NOT NULL,
  reason VARCHAR(500) NULL,
  status ENUM('pending','approved','declined') NOT NULL DEFAULT 'pending',
  decided_by VARCHAR(36) NULL,
  decided_at DATETIME NULL,
  decline_reason VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (requested_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE members (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  name VARCHAR(190) NOT NULL,
  industry VARCHAR(80) NOT NULL,
  industry_line_id VARCHAR(36) NULL,
  subsector_code VARCHAR(40) NULL,
  group_id VARCHAR(36) NULL,
  watch_tier ENUM('none','green','yellow','orange','red') NOT NULL DEFAULT 'none',
  flags_json JSON NULL,
  broker_name VARCHAR(160) NULL,
  broker_email VARCHAR(190) NULL,
  broker_firm VARCHAR(190) NULL,
  employee_count INT NULL,
  description_of_operations TEXT NULL,
  city VARCHAR(120) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (industry_line_id) REFERENCES industry_lines(id),
  FOREIGN KEY (group_id) REFERENCES tenant_member_groups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE company_relationships (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  from_member_id VARCHAR(36) NOT NULL,
  to_member_id VARCHAR(36) NOT NULL,
  relationship_code VARCHAR(32) NOT NULL DEFAULT 'PARENT_CHILD',
  notes VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (from_member_id) REFERENCES members(id),
  FOREIGN KEY (to_member_id) REFERENCES members(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE member_contacts (
  id VARCHAR(36) PRIMARY KEY,
  member_id VARCHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL,
  phone VARCHAR(60) NULL,
  title VARCHAR(120) NULL,
  tags_json JSON NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES members(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE portal_sessions (
  id VARCHAR(36) PRIMARY KEY,
  contact_id VARCHAR(36) NOT NULL,
  member_id VARCHAR(36) NOT NULL,
  tenant_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (contact_id) REFERENCES member_contacts(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE member_assignments (
  member_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (member_id, user_id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE sites (
  id VARCHAR(36) PRIMARY KEY,
  member_id VARCHAR(36) NOT NULL,
  name VARCHAR(190) NOT NULL,
  address VARCHAR(255) NULL,
  jurisdiction VARCHAR(8) NOT NULL,
  employee_count INT NULL,
  description_of_operations TEXT NULL,
  FOREIGN KEY (member_id) REFERENCES members(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE jurisdiction_portals (
  code VARCHAR(24) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  plan_type ENUM('master_repo','federal_master','complete_state_plan','public_sector_state_plan','federal_osha') NOT NULL,
  agency_name VARCHAR(190) NOT NULL,
  admin_code_citation VARCHAR(255) NULL,
  portal_url VARCHAR(500) NOT NULL,
  standards_url VARCHAR(500) NULL,
  fed_region VARCHAR(40) NULL,
  big_four_divergence TINYINT(1) NOT NULL DEFAULT 0,
  key_divergences TEXT NULL,
  last_verified_at DATETIME NULL,
  last_http_status INT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE forms (
  code VARCHAR(16) PRIMARY KEY,
  tenant_id VARCHAR(36) NULL,
  name VARCHAR(190) NOT NULL,
  industry VARCHAR(80) NOT NULL,
  shield_code VARCHAR(32) NULL,
  subsector_code VARCHAR(40) NULL,
  category ENUM('field_inspection','maturity','policy_gap','lce_100','auto_sup_1_5','rca_percent') NOT NULL DEFAULT 'field_inspection',
  scale ENUM('safe_unsafe_na','maturity','policy_gap','lce_100','auto_sup_1_5','rca_percent') NOT NULL DEFAULT 'safe_unsafe_na',
  description TEXT NULL,
  allow_additional_findings TINYINT(1) NOT NULL DEFAULT 0,
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 1,
  published_at DATETIME NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE form_sections (
  form_code VARCHAR(16) NOT NULL,
  section_no INT NOT NULL,
  name VARCHAR(190) NOT NULL,
  max_points DECIMAL(8,2) NULL,
  PRIMARY KEY (form_code, section_no),
  FOREIGN KEY (form_code) REFERENCES forms(code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE questions (
  form_code VARCHAR(16) NOT NULL,
  question_id VARCHAR(10) NOT NULL,
  question_key VARCHAR(32) NOT NULL,
  section_no INT NOT NULL,
  sort_order INT NOT NULL,
  question_text TEXT NOT NULL,
  answer_type VARCHAR(20) NOT NULL,
  na_label VARCHAR(255) NULL,
  requires_rec TINYINT(1) NOT NULL DEFAULT 1,
  photo_required TINYINT(1) NOT NULL DEFAULT 0,
  priority ENUM('High','Med','Low') NOT NULL DEFAULT 'Med',
  topic VARCHAR(40) NOT NULL,
  measure_unit VARCHAR(20) NULL,
  comparison ENUM('min','max','exact','range') NULL,
  threshold DECIMAL(10,2) NULL,
  threshold_max DECIMAL(10,2) NULL,
  recommendation TEXT NULL,
  is_shared TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (form_code, question_id),
  KEY idx_q_key (question_key),
  KEY idx_q_topic (topic),
  FOREIGN KEY (form_code, section_no) REFERENCES form_sections(form_code, section_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE regulations (
  reg_id VARCHAR(40) PRIMARY KEY,
  tenant_id VARCHAR(36) NULL,
  jurisdiction VARCHAR(8) NOT NULL,
  agency VARCHAR(60) NOT NULL,
  code VARCHAR(60) NOT NULL,
  title VARCHAR(255) NOT NULL,
  topic VARCHAR(40) NOT NULL,
  summary TEXT NULL,
  verbatim_text MEDIUMTEXT NULL,
  source_url VARCHAR(500) NULL,
  verified_on DATE NULL,
  verified_by VARCHAR(120) NULL,
  status VARCHAR(60) NOT NULL,
  superseded_by VARCHAR(40) NULL,
  notes TEXT NULL,
  last_live_checked_at DATETIME NULL,
  live_http_status INT NULL,
  content_sha256 CHAR(64) NULL,
  pending_update_text MEDIUMTEXT NULL,
  pending_detected_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_reg_lookup (jurisdiction, topic),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER regulations_never_edit BEFORE UPDATE ON regulations FOR EACH ROW
BEGIN
  IF OLD.verified_on IS NOT NULL AND NOT (
    OLD.code <=> NEW.code AND OLD.title <=> NEW.title AND OLD.summary <=> NEW.summary AND
    OLD.verbatim_text <=> NEW.verbatim_text AND OLD.jurisdiction <=> NEW.jurisdiction AND OLD.topic <=> NEW.topic
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Verified regulation entries are never edited in place. Create a new entry and set superseded_by.';
  END IF;
END
-- @@
CREATE TRIGGER regulations_never_delete BEFORE DELETE ON regulations FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Regulation entries are never deleted. Mark them superseded.';
-- @@
CREATE TABLE book_recommendations (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NULL,
  title VARCHAR(220) NOT NULL,
  body TEXT NOT NULL,
  trigger_type ENUM('Regulatory','Best Practice','Program','Training','Maintenance','Record Keeping') NOT NULL DEFAULT 'Regulatory',
  priority ENUM('High','Med','Low') NOT NULL DEFAULT 'Med',
  scope ENUM('site_specific','corporate') NOT NULL DEFAULT 'site_specific',
  topic VARCHAR(40) NOT NULL DEFAULT 'general',
  reg_id VARCHAR(40) NULL,
  status ENUM('active','archived') NOT NULL DEFAULT 'active',
  created_by VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (reg_id) REFERENCES regulations(reg_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE question_regulations (
  question_key VARCHAR(32) NOT NULL,
  jurisdiction VARCHAR(8) NOT NULL,
  reg_id VARCHAR(40) NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 1,
  measure_unit VARCHAR(20) NULL,
  comparison ENUM('min','max','exact','range') NULL,
  threshold DECIMAL(10,2) NULL,
  notes TEXT NULL,
  PRIMARY KEY (question_key, jurisdiction, reg_id),
  KEY idx_qr_lookup (question_key, jurisdiction),
  FOREIGN KEY (reg_id) REFERENCES regulations(reg_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE visits (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  site_id VARCHAR(36) NOT NULL,
  form_code VARCHAR(16) NOT NULL,
  lead_user_id VARCHAR(36) NULL,
  scheduled_for DATE NOT NULL,
  start_time VARCHAR(16) NULL DEFAULT '09:00 AM',
  duration_minutes INT NOT NULL DEFAULT 90,
  origin ENUM('assigned','self') NOT NULL,
  site_contact_name VARCHAR(160) NULL,
  site_contact_phone VARCHAR(60) NULL,
  site_contact_email VARCHAR(190) NULL,
  confirm_token VARCHAR(64) NULL UNIQUE,
  confirm_status ENUM('unconfirmed','sent','confirmed','reschedule_requested') NOT NULL DEFAULT 'unconfirmed',
  confirmed_by_name VARCHAR(160) NULL,
  confirmed_by_phone VARCHAR(60) NULL,
  confirm_notes TEXT NULL,
  confirmed_at DATETIME NULL,
  required_certs VARCHAR(255) NULL,
  job_id VARCHAR(36) NULL,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (form_code) REFERENCES forms(code),
  FOREIGN KEY (lead_user_id) REFERENCES users(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE visit_attendees (
  visit_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (visit_id, user_id),
  FOREIGN KEY (visit_id) REFERENCES visits(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE inspections (
  id VARCHAR(20) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  visit_id VARCHAR(36) NULL,
  job_id VARCHAR(36) NULL,
  site_id VARCHAR(36) NOT NULL,
  form_code VARCHAR(16) NOT NULL,
  form_version INT NOT NULL DEFAULT 1,
  consultant_id VARCHAR(36) NOT NULL,
  device_id VARCHAR(80) NULL,
  meta_json JSON NULL,
  qc_status ENUM('draft','in_qc','sent_back','approved') NOT NULL DEFAULT 'draft',
  qc_submitted_at DATETIME NULL,
  qc_reviewed_by VARCHAR(36) NULL,
  qc_reviewed_at DATETIME NULL,
  qc_notes TEXT NULL,
  started_at DATETIME NOT NULL,
  submitted_at DATETIME NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (form_code) REFERENCES forms(code),
  FOREIGN KEY (consultant_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER inspections_immutable BEFORE UPDATE ON inspections FOR EACH ROW
BEGIN
  IF OLD.submitted_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Submitted inspections are immutable for 7 years.';
  END IF;
END
-- @@
CREATE TRIGGER inspections_no_delete BEFORE DELETE ON inspections FOR EACH ROW
BEGIN
  IF OLD.submitted_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Submitted inspections cannot be deleted.';
  END IF;
END
-- @@
CREATE TABLE answers (
  inspection_id VARCHAR(20) NOT NULL,
  question_id VARCHAR(10) NOT NULL,
  question_key VARCHAR(32) NOT NULL,
  value ENUM('safe','unsafe','na','absent','written','practiced','owned','addressed','partial','not_addressed','acceptable','needs_improvement','score_1','score_2','score_3','score_4','score_5','points') NOT NULL,
  measured_value DECIMAL(10,2) NULL,
  na_reason VARCHAR(255) NULL,
  note TEXT NULL,
  action_owner VARCHAR(160) NULL,
  target_date DATE NULL,
  answered_at DATETIME NOT NULL,
  PRIMARY KEY (inspection_id, question_id),
  KEY idx_ans_qkey (question_key),
  FOREIGN KEY (inspection_id) REFERENCES inspections(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER answers_locked_update BEFORE UPDATE ON answers FOR EACH ROW
BEGIN
  IF (SELECT submitted_at FROM inspections WHERE id = OLD.inspection_id) IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Answers on a submitted inspection are immutable.';
  END IF;
END
-- @@
CREATE TRIGGER answers_locked_delete BEFORE DELETE ON answers FOR EACH ROW
BEGIN
  IF (SELECT submitted_at FROM inspections WHERE id = OLD.inspection_id) IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Answers on a submitted inspection are immutable.';
  END IF;
END
-- @@
CREATE TABLE recommendations (
  id VARCHAR(20) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  inspection_id VARCHAR(20) NOT NULL,
  question_id VARCHAR(10) NULL,
  question_key VARCHAR(32) NULL,
  section_no INT NULL,
  rec_number VARCHAR(24) NULL,
  title VARCHAR(220) NULL,
  text TEXT NOT NULL,
  original_text TEXT NULL,
  revised_by VARCHAR(36) NULL,
  revised_at DATETIME NULL,
  trigger_type ENUM('Regulatory','Best Practice','Program','Training','Maintenance','Record Keeping') NOT NULL DEFAULT 'Regulatory',
  scope ENUM('site_specific','corporate') NOT NULL DEFAULT 'site_specific',
  is_loss_trend TINYINT(1) NOT NULL DEFAULT 0,
  cost_band ENUM('L','M','H') NULL,
  member_response ENUM('unanswered','agree','disagree') NOT NULL DEFAULT 'unanswered',
  member_response_note TEXT NULL,
  priority ENUM('High','Med','Low') NOT NULL,
  due_on DATE NOT NULL,
  status ENUM('open','pending','corrected','assumed') NOT NULL DEFAULT 'open',
  reg_id VARCHAR(40) NULL,
  is_repeat TINYINT(1) NOT NULL DEFAULT 0,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_rec_status (tenant_id, status, due_on),
  KEY idx_rec_qkey (question_key),
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (inspection_id) REFERENCES inspections(id),
  FOREIGN KEY (reg_id) REFERENCES regulations(reg_id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE rec_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  rec_id VARCHAR(20) NOT NULL,
  at DATETIME NOT NULL,
  actor_user_id VARCHAR(36) NULL,
  actor_contact_id VARCHAR(36) NULL,
  kind VARCHAR(40) NOT NULL,
  note TEXT NULL,
  KEY idx_ev_rec (rec_id, at),
  FOREIGN KEY (rec_id) REFERENCES recommendations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER rec_events_append_only_u BEFORE UPDATE ON rec_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Recommendation history is append-only.';
-- @@
CREATE TRIGGER rec_events_append_only_d BEFORE DELETE ON rec_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Recommendation history is append-only.';
-- @@
CREATE TABLE photos (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  inspection_id VARCHAR(20) NOT NULL,
  rec_id VARCHAR(20) NULL,
  kind ENUM('finding','correction') NOT NULL,
  storage_key VARCHAR(255) NOT NULL,
  annotated_key VARCHAR(255) NULL,
  captured_at DATETIME NOT NULL,
  uploaded_by_user VARCHAR(36) NULL,
  uploaded_by_contact VARCHAR(36) NULL,
  FOREIGN KEY (inspection_id) REFERENCES inspections(id),
  FOREIGN KEY (rec_id) REFERENCES recommendations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE stored_files (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  member_id VARCHAR(36) NULL,
  inspection_id VARCHAR(20) NULL,
  quick_report_id VARCHAR(36) NULL,
  crm_note_id VARCHAR(36) NULL,
  storage_backend ENUM('local','s3') NOT NULL DEFAULT 'local',
  mime_type VARCHAR(80) NOT NULL,
  byte_size INT NOT NULL,
  disk_path VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NULL,
  uploaded_by_user VARCHAR(36) NULL,
  uploaded_by_contact VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE report_share_links (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  entity_type ENUM('inspection','quick_report') NOT NULL,
  entity_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  recipient_label VARCHAR(190) NULL,
  report_mode VARCHAR(40) NOT NULL DEFAULT 'full',
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  access_count INT NOT NULL DEFAULT 0,
  last_accessed_at DATETIME NULL,
  created_by VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE magic_links (
  id VARCHAR(36) PRIMARY KEY,
  contact_id VARCHAR(36) NOT NULL,
  inspection_id VARCHAR(20) NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (contact_id) REFERENCES member_contacts(id),
  FOREIGN KEY (inspection_id) REFERENCES inspections(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE audit_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actor_user_id VARCHAR(36) NULL,
  impersonated_by_platform_user_id VARCHAR(36) NULL,
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id VARCHAR(40) NOT NULL,
  detail JSON NULL,
  KEY idx_audit (tenant_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER audit_log_append_only_u BEFORE UPDATE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Audit log is append-only.';
-- @@
CREATE TRIGGER audit_log_append_only_d BEFORE DELETE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Audit log is append-only.';
-- @@
CREATE TABLE sources (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  name VARCHAR(190) NOT NULL,
  source_type ENUM('carrier','captive','commercial') NOT NULL DEFAULT 'captive',
  contact_name VARCHAR(160) NULL,
  contact_email VARCHAR(190) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE referral_sources (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  source_id VARCHAR(36) NULL,
  name VARCHAR(190) NOT NULL,
  contact_name VARCHAR(160) NULL,
  contact_email VARCHAR(190) NULL,
  contact_phone VARCHAR(60) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (source_id) REFERENCES sources(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE engagements (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  source_id VARCHAR(36) NULL,
  referral_source_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NULL,
  title VARCHAR(220) NOT NULL,
  billing_model ENUM('drawdown','fixed_deliverable','hourly') NOT NULL DEFAULT 'drawdown',
  annual_budget DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  annual_hours_budget DECIMAL(10,2) NULL,
  display_mode ENUM('inherit','fees_and_hours','hours_only') NOT NULL DEFAULT 'inherit',
  spent_to_date DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  planned_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  billed_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  deliverables_total INT NOT NULL DEFAULT 0,
  deliverables_done INT NOT NULL DEFAULT 0,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status ENUM('on_pace','behind','gone_quiet','completed') NOT NULL DEFAULT 'on_pace',
  last_activity_at DATETIME NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (source_id) REFERENCES sources(id),
  FOREIGN KEY (referral_source_id) REFERENCES referral_sources(id),
  FOREIGN KEY (member_id) REFERENCES members(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE engagement_service_lines (
  id VARCHAR(36) PRIMARY KEY,
  engagement_id VARCHAR(36) NOT NULL,
  service_name VARCHAR(190) NOT NULL,
  unit_type ENUM('fixed_fee','hourly','expense','unplanned') NOT NULL DEFAULT 'fixed_fee',
  planned_count DECIMAL(8,2) NULL,
  done_count DECIMAL(8,2) NULL,
  budgeted_hours DECIMAL(8,2) NULL,
  rate_each DECIMAL(10,2) NULL,
  planned_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  spent_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  sort_order INT NOT NULL DEFAULT 0,
  FOREIGN KEY (engagement_id) REFERENCES engagements(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE work_jobs (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  engagement_id VARCHAR(36) NULL,
  source_id VARCHAR(36) NULL,
  referral_source_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NULL,
  site_id VARCHAR(36) NULL,
  title VARCHAR(220) NOT NULL,
  carrier_ref VARCHAR(80) NULL,
  service_type VARCHAR(120) NOT NULL,
  insured_name VARCHAR(190) NOT NULL,
  requested_by VARCHAR(190) NULL,
  site_address VARCHAR(255) NULL,
  site_contact VARCHAR(160) NULL,
  contact_phone VARCHAR(60) NULL,
  contact_email VARCHAR(190) NULL,
  fee DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  budgeted_hours DECIMAL(8,2) NULL,
  status ENUM('received','scheduled','visit_done','client_submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'received',
  qc_reviewed_by VARCHAR(36) NULL,
  qc_reviewed_at DATETIME NULL,
  qc_notes TEXT NULL,
  billed TINYINT(1) NOT NULL DEFAULT 0,
  billed_at DATETIME NULL,
  assigned_to VARCHAR(36) NULL,
  received_date DATE NOT NULL,
  due_date DATE NULL,
  visit_scheduled_date DATE NULL,
  notes TEXT NULL,
  raw_email_text MEDIUMTEXT NULL,
  visit_id VARCHAR(36) NULL,
  inspection_id VARCHAR(20) NULL,
  quick_report_id VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (engagement_id) REFERENCES engagements(id),
  FOREIGN KEY (source_id) REFERENCES sources(id),
  FOREIGN KEY (referral_source_id) REFERENCES referral_sources(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (assigned_to) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE user_certifications (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  issued_on DATE NOT NULL,
  expires_on DATE NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE user_time_away (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason VARCHAR(190) NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE observations (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  job_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NOT NULL,
  site_id VARCHAR(36) NULL,
  created_by VARCHAR(36) NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NOT NULL,
  corrective_action TEXT NOT NULL,
  specific_location VARCHAR(190) NULL,
  assigned_company VARCHAR(190) NULL,
  priority ENUM('Low','Med','High','Critical') NOT NULL DEFAULT 'High',
  status ENUM('open','in_progress','closed') NOT NULL DEFAULT 'open',
  federal_citation VARCHAR(190) NULL,
  state_citation VARCHAR(190) NULL,
  photo_url VARCHAR(255) NULL,
  photo_kind ENUM('hazard','positive','documentation') NOT NULL DEFAULT 'hazard',
  voice_transcript TEXT NULL,
  ai_generated TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE quick_reports (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  job_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NOT NULL,
  site_id VARCHAR(36) NULL,
  author_id VARCHAR(36) NOT NULL,
  template_type ENUM('post_incident','equipment_breakdown','followup_survey','commercial_supplement') NOT NULL DEFAULT 'post_incident',
  title VARCHAR(220) NOT NULL,
  incident_date DATE NULL,
  sections_json JSON NOT NULL,
  photos_json JSON NOT NULL,
  voice_transcript TEXT NULL,
  field_notes TEXT NULL,
  ai_generated TINYINT(1) NOT NULL DEFAULT 1,
  ai_model_used VARCHAR(120) NULL,
  consultant_verified TINYINT(1) NOT NULL DEFAULT 0,
  verified_by_name VARCHAR(160) NULL,
  verified_at DATETIME NULL,
  status ENUM('draft','submitted','in_qc','sent_back','delivered') NOT NULL DEFAULT 'draft',
  qc_submitted_at DATETIME NULL,
  qc_reviewed_by VARCHAR(36) NULL,
  qc_reviewed_at DATETIME NULL,
  qc_notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (site_id) REFERENCES sites(id),
  FOREIGN KEY (author_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE expenses (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  engagement_id VARCHAR(36) NULL,
  job_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NULL,
  expense_date DATE NOT NULL,
  merchant VARCHAR(190) NOT NULL,
  category ENUM('lodging','meals','mileage','airfare','supplies','other') NOT NULL DEFAULT 'other',
  amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  miles DECIMAL(8,1) NULL,
  billable TINYINT(1) NOT NULL DEFAULT 1,
  status ENUM('waiting','approved','sent_back') NOT NULL DEFAULT 'waiting',
  receipt_url VARCHAR(255) NULL,
  notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE timesheets (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  week_start DATE NOT NULL,
  status ENUM('draft','waiting','approved','sent_back') NOT NULL DEFAULT 'waiting',
  total_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  overtime_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  employee_signature_data MEDIUMTEXT NULL,
  employee_signed_at DATETIME NULL,
  policyholder_signed_by VARCHAR(160) NULL,
  policyholder_signed_at DATETIME NULL,
  policyholder_signature_method VARCHAR(60) NULL,
  reviewer_notes VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE timesheet_entries (
  id VARCHAR(36) PRIMARY KEY,
  timesheet_id VARCHAR(36) NOT NULL,
  job_id VARCHAR(36) NULL,
  member_id VARCHAR(36) NOT NULL,
  site_id VARCHAR(36) NULL,
  mon_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  tue_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  wed_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  thu_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  fri_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  sat_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  sun_hrs DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  client_sheet_hours DECIMAL(5,2) NULL,
  FOREIGN KEY (timesheet_id) REFERENCES timesheets(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (site_id) REFERENCES sites(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE crm_note_flags (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE crm_notes (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE crm_note_attachments (
  id VARCHAR(36) PRIMARY KEY,
  tenant_id VARCHAR(36) NOT NULL,
  crm_note_id VARCHAR(36) NOT NULL,
  stored_file_id VARCHAR(36) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id),
  FOREIGN KEY (crm_note_id) REFERENCES crm_notes(id),
  FOREIGN KEY (stored_file_id) REFERENCES stored_files(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE saved_reports (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE osha_sync_runs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE osha_establishment_inspections (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE osha_establishment_violations (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE osha_300a_submissions (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE auth_rate_limits (
  bucket_key VARCHAR(190) PRIMARY KEY,
  hit_count INT NOT NULL DEFAULT 1,
  window_started_at DATETIME NOT NULL,
  locked_until DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE mfa_login_challenges (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TABLE qc_events (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- @@
CREATE TRIGGER qc_events_append_only_u BEFORE UPDATE ON qc_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QC review history is append-only.';
-- @@
CREATE TRIGGER qc_events_append_only_d BEFORE DELETE ON qc_events FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QC review history is append-only.';
