-- =====================================================================================================
-- tay.co.in database export (schema + data) for MySQL 8.0 / 8.4 (Amazon RDS)
-- Generated 2026-10-17T08:14:03.761Z from `ai_task_manager` on MySQL 5.5.44-log
--
-- HOW TO IMPORT
--   1. RDS parameter group: set  log_bin_trust_function_creators = 1  (the schema creates triggers, and RDS
--      enables binary logging with automated backups; without it the import fails with ERROR 1419).
--   2. Create the database:
--        mysql -h <rds-endpoint> -u <admin> -p -e "CREATE DATABASE tay CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
--   3. Import (into the EMPTY database):
--        mysql -h <rds-endpoint> -u <admin> -p --default-character-set=utf8mb4 tay < tay_database.sql
--   4. Point the API at it (MYSQL_DATABASE=tay) and run  npm run db:migrate  — it reports "up to date"
--      because schema_migrations is included.
--
-- NOTES
--   * Password hashes (scrypt) are portable: users sign in with the same passwords.
--   * Columns named *_encrypted depend on FIELD_ENCRYPTION_KEY_BASE64. This export contains no encrypted values (verified),
--     so the production instance can use its own new key.
--   * Not exported (volatile or secret): refresh_tokens, otp_challenges, password_reset_tokens, organization_invites, ai_intake_runs, ai_feedback, notification_deliveries, support_tickets, notifications.
--     Users simply sign in again; each organisation's join link is recreated on first GET /org/invite.
--   * Uploaded files are not part of the database (local storage dir or the S3 bucket).
--   * Tables with data: designations (3), membership_roles (4), notification_rules (5), organizations (2), organization_memberships (4), permissions (15), roles (4), role_permissions (26), task_categories (3), users (4)
-- =====================================================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET @OLD_SQL_MODE = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION';
SET @OLD_FOREIGN_KEY_CHECKS = @@FOREIGN_KEY_CHECKS;
SET FOREIGN_KEY_CHECKS = 0;
SET @OLD_UNIQUE_CHECKS = @@UNIQUE_CHECKS;
SET UNIQUE_CHECKS = 0;

-- ===================== SCHEMA (migrations 001+) =====================
-- ---------- 001_initial_schema.sql ----------
CREATE TABLE organizations (
  id BINARY(16) PRIMARY KEY, name VARCHAR(180) NOT NULL, slug VARCHAR(100) NOT NULL UNIQUE,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC', status ENUM('ACTIVE','SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at DATETIME NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TRIGGER trg_organizations_created BEFORE INSERT ON organizations FOR EACH ROW SET NEW.created_at = IFNULL(NEW.created_at, UTC_TIMESTAMP());
CREATE TABLE users (
  id BINARY(16) PRIMARY KEY, email VARCHAR(254) CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(160) NOT NULL, status ENUM('ACTIVE','INACTIVE','LOCKED') NOT NULL DEFAULT 'ACTIVE',
  preferred_timezone VARCHAR(64) NULL, created_at DATETIME NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TRIGGER trg_users_created BEFORE INSERT ON users FOR EACH ROW SET NEW.created_at = IFNULL(NEW.created_at, UTC_TIMESTAMP());
CREATE TABLE organization_memberships (
  organization_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, manager_user_id BINARY(16) NULL,
  member_type ENUM('INDIVIDUAL','EMPLOYEE','ADMIN') NOT NULL DEFAULT 'EMPLOYEE', is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (organization_id,user_id), FOREIGN KEY (organization_id) REFERENCES organizations(id), FOREIGN KEY (user_id) REFERENCES users(id), FOREIGN KEY (manager_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE roles (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NULL, code VARCHAR(80) NOT NULL, name VARCHAR(120) NOT NULL, is_system BOOLEAN NOT NULL DEFAULT FALSE, UNIQUE KEY uq_role_scope (organization_id,code), FOREIGN KEY (organization_id) REFERENCES organizations(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE permissions (id BINARY(16) PRIMARY KEY, code VARCHAR(120) NOT NULL UNIQUE, description VARCHAR(255) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE role_permissions (role_id BINARY(16) NOT NULL, permission_id BINARY(16) NOT NULL, PRIMARY KEY(role_id,permission_id), FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE, FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE membership_roles (organization_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, role_id BINARY(16) NOT NULL, PRIMARY KEY(organization_id,user_id,role_id), FOREIGN KEY(organization_id,user_id) REFERENCES organization_memberships(organization_id,user_id) ON DELETE CASCADE, FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE otp_challenges (id BINARY(16) PRIMARY KEY, user_id BINARY(16) NULL, destination VARCHAR(254) CHARACTER SET utf8 COLLATE utf8_general_ci NOT NULL, purpose ENUM('VERIFY_EMAIL','LOGIN','RESET_PASSWORD') NOT NULL, code_hash VARCHAR(255) NOT NULL, expires_at DATETIME NOT NULL, consumed_at DATETIME NULL, attempts TINYINT NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX ix_otp_destination(destination,purpose,expires_at), FOREIGN KEY(user_id) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE task_categories (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, name VARCHAR(100) NOT NULL, code VARCHAR(12) NOT NULL, next_sequence INT UNSIGNED NOT NULL DEFAULT 1, is_active BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE KEY uq_category_code(organization_id,code), FOREIGN KEY(organization_id) REFERENCES organizations(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE tasks (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, task_number VARCHAR(40) NOT NULL, category_id BINARY(16) NULL,
  title VARCHAR(500) NOT NULL, description_encrypted TEXT NULL, priority ENUM('LOW','MEDIUM','HIGH','URGENT') NOT NULL DEFAULT 'MEDIUM',
  status ENUM('PENDING','IN_PROGRESS','COMPLETED','OVERDUE','CANCELLED') NOT NULL DEFAULT 'PENDING', owner_user_id BINARY(16) NOT NULL, due_at DATETIME NULL, completed_at DATETIME NULL,
  carry_forward_count INT UNSIGNED NOT NULL DEFAULT 0, version INT UNSIGNED NOT NULL DEFAULT 1, ai_metadata TEXT NULL, created_at DATETIME NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_task_number(organization_id,task_number), INDEX ix_tasks_board(organization_id,status,due_at), INDEX ix_tasks_owner(organization_id,owner_user_id,status,due_at), FOREIGN KEY(organization_id) REFERENCES organizations(id), FOREIGN KEY(category_id) REFERENCES task_categories(id), FOREIGN KEY(owner_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TRIGGER trg_tasks_created BEFORE INSERT ON tasks FOR EACH ROW SET NEW.created_at = IFNULL(NEW.created_at, UTC_TIMESTAMP());
CREATE TABLE task_assignees (task_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, assigned_by BINARY(16) NOT NULL, assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(task_id,user_id), FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE, FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(assigned_by) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE task_follow_ups (id BINARY(16) PRIMARY KEY, task_id BINARY(16) NOT NULL, due_at DATETIME NOT NULL, status ENUM('PENDING','DONE','RESCHEDULED','CANCELLED') NOT NULL DEFAULT 'PENDING', source ENUM('MANUAL','AI') NOT NULL, completed_at DATETIME NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX ix_followups_due(status,due_at), FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE reminders (id BINARY(16) PRIMARY KEY, task_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, scheduled_for DATETIME NOT NULL, status ENUM('SCHEDULED','PROCESSING','SENT','FAILED','CANCELLED') NOT NULL DEFAULT 'SCHEDULED', channel ENUM('PUSH','EMAIL','SMS') NOT NULL, snoozed_until DATETIME NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX ix_reminders_dispatch(status,scheduled_for), FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE, FOREIGN KEY(user_id) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE task_extensions (id BINARY(16) PRIMARY KEY, task_id BINARY(16) NOT NULL, requested_by BINARY(16) NOT NULL, requested_due_at DATETIME NOT NULL, reason_encrypted TEXT NULL, status ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING', decided_by BINARY(16) NULL, decided_at DATETIME NULL, FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE, FOREIGN KEY(requested_by) REFERENCES users(id), FOREIGN KEY(decided_by) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE task_carry_forwards (id BINARY(16) PRIMARY KEY, task_id BINARY(16) NOT NULL, from_period DATE NOT NULL, to_period DATE NOT NULL, carry_count INT UNSIGNED NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_carry_period(task_id,to_period), FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE attachments (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, task_id BINARY(16) NOT NULL, storage_key VARCHAR(1024) NOT NULL, original_name VARCHAR(512) NOT NULL, content_type VARCHAR(255) NOT NULL, byte_size BIGINT UNSIGNED NOT NULL, uploaded_by BINARY(16) NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(organization_id) REFERENCES organizations(id), FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE, FOREIGN KEY(uploaded_by) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE audit_events (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, actor_user_id BINARY(16) NULL, entity_type VARCHAR(80) NOT NULL, entity_id BINARY(16) NOT NULL, action VARCHAR(100) NOT NULL, before_json TEXT NULL, after_json TEXT NULL, request_id VARCHAR(100) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX ix_audit_entity(organization_id,entity_type,entity_id,created_at), FOREIGN KEY(organization_id) REFERENCES organizations(id), FOREIGN KEY(actor_user_id) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE notification_deliveries (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, task_id BINARY(16) NULL, recipient_user_id BINARY(16) NOT NULL, channel ENUM('PUSH','EMAIL','SMS') NOT NULL, template_code VARCHAR(100) NOT NULL, payload TEXT NOT NULL, status ENUM('QUEUED','SENT','FAILED') NOT NULL DEFAULT 'QUEUED', provider_message_id VARCHAR(255) NULL, attempts TINYINT NOT NULL DEFAULT 0, next_attempt_at DATETIME NULL, sent_at DATETIME NULL, error_code VARCHAR(100) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX ix_delivery_retry(status,next_attempt_at), FOREIGN KEY(organization_id) REFERENCES organizations(id), FOREIGN KEY(task_id) REFERENCES tasks(id), FOREIGN KEY(recipient_user_id) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE ai_intake_runs (id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, requested_by BINARY(16) NOT NULL, input_type ENUM('TEXT','AUDIO') NOT NULL, source_text_encrypted TEXT NULL, transcript_encrypted TEXT NULL, result_json MEDIUMTEXT NULL, confidence DECIMAL(5,4) NULL, provider VARCHAR(100) NOT NULL, model_version VARCHAR(100) NOT NULL, prompt_version VARCHAR(100) NOT NULL, status ENUM('PENDING','COMPLETED','FAILED') NOT NULL, error_code VARCHAR(100) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(organization_id) REFERENCES organizations(id), FOREIGN KEY(requested_by) REFERENCES users(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- 002_auth_sessions.sql ----------
CREATE TABLE refresh_tokens (
  id BINARY(16) PRIMARY KEY, user_id BINARY(16) NOT NULL, organization_id BINARY(16) NOT NULL, token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL, revoked_at DATETIME NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_refresh_user(user_id,expires_at), FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- 003_contract_v1.sql ----------
ALTER TABLE users
  ADD COLUMN phone VARCHAR(40) NULL AFTER display_name,
  ADD COLUMN language VARCHAR(16) NOT NULL DEFAULT 'en-IN' AFTER preferred_timezone,
  ADD COLUMN avatar_color CHAR(7) NOT NULL DEFAULT '#4f46e5' AFTER language,
  ADD COLUMN onboarded BOOLEAN NOT NULL DEFAULT FALSE AFTER avatar_color,
  ADD COLUMN notification_prefs TEXT NULL AFTER onboarded,
  ADD COLUMN default_organization_id BINARY(16) NULL AFTER notification_prefs;
ALTER TABLE organizations
  ADD COLUMN account_type ENUM('INDIVIDUAL','BUSINESS') NOT NULL DEFAULT 'BUSINESS' AFTER slug,
  ADD COLUMN industry VARCHAR(120) NULL AFTER account_type,
  ADD COLUMN size_band VARCHAR(20) NULL AFTER industry,
  ADD COLUMN branding MEDIUMTEXT NULL AFTER timezone,
  ADD COLUMN whitelist TEXT NULL AFTER branding,
  ADD COLUMN carry_forward TEXT NULL AFTER whitelist;
ALTER TABLE organization_memberships
  ADD COLUMN department_id BINARY(16) NULL AFTER manager_user_id,
  ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE roles
  ADD COLUMN description VARCHAR(255) NULL AFTER name,
  ADD COLUMN base_role ENUM('individual','admin','manager','employee') NOT NULL DEFAULT 'employee' AFTER description;
ALTER TABLE task_categories
  ADD COLUMN category_type ENUM('department','project','client') NOT NULL DEFAULT 'department' AFTER name,
  ADD COLUMN color CHAR(7) NOT NULL DEFAULT '#4f46e5' AFTER code;
ALTER TABLE tasks
  MODIFY COLUMN task_number VARCHAR(40) NULL,
  ADD COLUMN tags TEXT NULL AFTER priority,
  ADD COLUMN reminder_at DATETIME NULL AFTER due_at,
  ADD COLUMN snoozed_until DATETIME NULL AFTER reminder_at,
  ADD COLUMN source ENUM('form','voice','bulk','integration') NOT NULL DEFAULT 'form' AFTER snoozed_until,
  ADD COLUMN completion_note_encrypted TEXT NULL AFTER completed_at,
  ADD COLUMN escalated BOOLEAN NOT NULL DEFAULT FALSE AFTER carry_forward_count,
  ADD COLUMN team_id BINARY(16) NULL AFTER owner_user_id,
  ADD COLUMN client_id VARCHAR(80) NULL AFTER ai_metadata,
  ADD UNIQUE KEY uq_task_client_id (organization_id, client_id);
ALTER TABLE task_follow_ups
  ADD COLUMN note VARCHAR(500) NOT NULL DEFAULT '' AFTER task_id,
  ADD COLUMN urgency ENUM('LOW','MEDIUM','HIGH') NOT NULL DEFAULT 'MEDIUM' AFTER due_at,
  ADD COLUMN history TEXT NULL AFTER completed_at,
  ADD UNIQUE KEY uq_followup_task (task_id);
ALTER TABLE task_extensions
  ADD COLUMN current_due_at DATETIME NULL AFTER requested_by,
  ADD COLUMN decision_note VARCHAR(1000) NULL AFTER decided_at,
  ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE attachments
  MODIFY COLUMN task_id BINARY(16) NULL,
  ADD COLUMN kind ENUM('attachment','proof','voice') NOT NULL DEFAULT 'attachment' AFTER byte_size;
CREATE TABLE teams (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE team_members (
  team_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE notification_rules (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL,
  event ENUM('task_assigned','task_updated','deadline_approaching','follow_up_due','task_overdue') NOT NULL,
  channels TEXT NOT NULL, lead_minutes INT NOT NULL DEFAULT 0, escalate_after_hours INT NULL,
  escalate_to ENUM('manager','admin') NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_rule_event (organization_id, event), FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE notifications (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL,
  title VARCHAR(200) NOT NULL, body VARCHAR(1000) NOT NULL,
  type ENUM('task_assigned','task_updated','deadline_approaching','follow_up_due','task_overdue','extension','system') NOT NULL,
  link VARCHAR(500) NULL, read_at DATETIME NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_notifications_user (user_id, created_at), FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE password_reset_tokens (
  token_hash CHAR(64) PRIMARY KEY, user_id BINARY(16) NOT NULL, expires_at DATETIME NOT NULL, used_at DATETIME NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE ai_feedback (
  id BINARY(16) PRIMARY KEY, intake_run_id BINARY(16) NOT NULL, candidate_id VARCHAR(64) NOT NULL,
  accepted BOOLEAN NOT NULL, corrections TEXT NOT NULL, user_id BINARY(16) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_feedback_run (intake_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE support_tickets (
  id BINARY(16) PRIMARY KEY, reference VARCHAR(20) NOT NULL UNIQUE, name VARCHAR(160) NOT NULL, email VARCHAR(254) NOT NULL,
  subject VARCHAR(200) NOT NULL, message_encrypted TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT IGNORE INTO permissions (id, code, description) VALUES
  (UUID_TO_BIN(UUID()), 'task.create', 'Create tasks'),
  (UUID_TO_BIN(UUID()), 'task.assign', 'Assign, reassign and escalate tasks'),
  (UUID_TO_BIN(UUID()), 'task.bulk', 'Bulk-create tasks from files'),
  (UUID_TO_BIN(UUID()), 'task.delete_any', 'Delete any task in the organisation'),
  (UUID_TO_BIN(UUID()), 'task.view_all', 'View every task in the organisation'),
  (UUID_TO_BIN(UUID()), 'extension.approve', 'Approve or reject extension requests'),
  (UUID_TO_BIN(UUID()), 'employee.manage', 'Add, update and deactivate employees and teams'),
  (UUID_TO_BIN(UUID()), 'role.manage', 'Create and edit roles and permissions'),
  (UUID_TO_BIN(UUID()), 'category.manage', 'Manage categories and numbering'),
  (UUID_TO_BIN(UUID()), 'org.manage', 'Edit organisation profile and settings'),
  (UUID_TO_BIN(UUID()), 'branding.manage', 'Edit branding and application whitelist'),
  (UUID_TO_BIN(UUID()), 'notification_rules.manage', 'Configure notification and escalation rules'),
  (UUID_TO_BIN(UUID()), 'report.view', 'View reports and analytics'),
  (UUID_TO_BIN(UUID()), 'report.export', 'Export reports to PDF and Excel');
ALTER TABLE refresh_tokens MODIFY COLUMN organization_id BINARY(16) NULL;

-- ---------- 004_hierarchy_join_link.sql ----------
CREATE TABLE designations (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL,
  name VARCHAR(80) NOT NULL,
  name_key VARCHAR(80) NOT NULL,
  parent_id BINARY(16) NULL, access_role_id BINARY(16) NULL,
  status ENUM('ACTIVE','PENDING_REVIEW') NOT NULL DEFAULT 'ACTIVE',
  sort_order INT NOT NULL DEFAULT 0, created_by BINARY(16) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_designation_name (organization_id, name_key),
  INDEX ix_designation_parent (parent_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (parent_id) REFERENCES designations(id) ON DELETE SET NULL,
  FOREIGN KEY (access_role_id) REFERENCES roles(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
ALTER TABLE organization_memberships
  ADD COLUMN designation_id BINARY(16) NULL AFTER department_id,
  ADD COLUMN approval_status ENUM('APPROVED','PENDING','REJECTED') NOT NULL DEFAULT 'APPROVED' AFTER is_active,
  ADD COLUMN joined_via_invite BOOLEAN NOT NULL DEFAULT FALSE AFTER approval_status,
  ADD COLUMN decided_by BINARY(16) NULL AFTER joined_via_invite,
  ADD COLUMN decided_at DATETIME NULL AFTER decided_by,
  ADD INDEX ix_membership_approval (organization_id, approval_status),
  ADD CONSTRAINT fk_membership_designation FOREIGN KEY (designation_id) REFERENCES designations(id) ON DELETE SET NULL;
CREATE TABLE organization_invites (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  token_encrypted TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
  allow_new_designations BOOLEAN NOT NULL DEFAULT TRUE,
  default_access_role_id BINARY(16) NULL,
  uses INT UNSIGNED NOT NULL DEFAULT 0,
  created_by BINARY(16) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  INDEX ix_invite_org (organization_id, revoked_at),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (default_access_role_id) REFERENCES roles(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- 005_expenses_celebrations.sql ----------
ALTER TABLE users
  ADD COLUMN date_of_birth DATE NULL AFTER phone;
ALTER TABLE organization_memberships
  ADD COLUMN joined_on DATE NULL AFTER designation_id;
ALTER TABLE organizations
  ADD COLUMN currency CHAR(3) NOT NULL DEFAULT 'INR' AFTER timezone;
CREATE TABLE expenses (
  id BINARY(16) PRIMARY KEY,
  organization_id BINARY(16) NOT NULL,
  user_id BINARY(16) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  category VARCHAR(20) NOT NULL,
  description VARCHAR(500) NOT NULL,
  spent_on DATE NOT NULL,
  payment_method VARCHAR(40) NULL,
  merchant VARCHAR(120) NULL,
  source ENUM('text','voice','form') NOT NULL DEFAULT 'form',
  task_id BINARY(16) NULL,
  client_id VARCHAR(80) NULL,
  ai_intake_run_id BINARY(16) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  UNIQUE KEY uq_expense_client (organization_id, user_id, client_id),
  INDEX ix_expense_user_day (organization_id, user_id, spent_on),
  INDEX ix_expense_org_day (organization_id, spent_on),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT IGNORE INTO permissions (id, code, description) VALUES
  (UUID_TO_BIN(UUID()), 'expense.view_all', 'See every member''s expense entries (team rough book)');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'expense.view_all'
   WHERE r.is_system = 1 AND r.base_role IN ('admin', 'manager');

-- ===================== MIGRATION BOOKKEEPING =====================
CREATE TABLE IF NOT EXISTS schema_migrations (filename VARCHAR(191) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB;
INSERT IGNORE INTO schema_migrations (filename) VALUES
  ('000_mysql55_compat.sql'),
  ('001_initial_schema.sql'),
  ('002_auth_sessions.sql'),
  ('003_contract_v1.sql'),
  ('004_hierarchy_join_link.sql'),
  ('005_expenses_celebrations.sql');

-- ===================== DATA =====================
-- The permission catalogue inserted by the schema above is replaced by the exported rows (same codes, original ids).
-- designations: 3 row(s)
DELETE FROM `designations`;
INSERT INTO `designations` (`id`, `organization_id`, `name`, `name_key`, `parent_id`, `access_role_id`, `status`, `sort_order`, `created_by`, `created_at`) VALUES
  (UNHEX('631F41E2DFCC496B9B1EEC8A3B1F6248'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'Director', 'director', NULL, UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), 'ACTIVE', 0, NULL, '2026-10-17 08:14:03'),
  (UNHEX('CE58D0E2C45E41C0A170755E6FDB7CD4'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'Manager', 'manager', UNHEX('631F41E2DFCC496B9B1EEC8A3B1F6248'), UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), 'ACTIVE', 1, NULL, '2026-10-17 08:14:03'),
  (UNHEX('D21F5CBC30C54C35A2B34C73FBBCCE70'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'Executive', 'executive', UNHEX('CE58D0E2C45E41C0A170755E6FDB7CD4'), UNHEX('5C5859C8FD10457289BC826507FC376D'), 'ACTIVE', 2, NULL, '2026-10-17 08:14:03');

-- membership_roles: 4 row(s)
DELETE FROM `membership_roles`;
INSERT INTO `membership_roles` (`organization_id`, `user_id`, `role_id`) VALUES
  (UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), UNHEX('2BE36662994C46B99F1482F6F099BF82'), UNHEX('3846839665EB4AE295E740E3FFBECA35')),
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('E0C08B5698DE42709220A893D159BA82'), UNHEX('5C5859C8FD10457289BC826507FC376D')),
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('24E7913988354BB0A91F4046D5E121F9'), UNHEX('6E074E91BB2B46D188C97EFE67BE89EB')),
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('C45921E4163C4217AC36BF767D334B60'), UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'));

-- notification_rules: 5 row(s)
DELETE FROM `notification_rules`;
INSERT INTO `notification_rules` (`id`, `organization_id`, `event`, `channels`, `lead_minutes`, `escalate_after_hours`, `escalate_to`, `enabled`) VALUES
  (UNHEX('3336BAD4164B4D77BE00ABA862C1BB06'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'deadline_approaching', '[\"push\",\"email\"]', 240, NULL, NULL, 1),
  (UNHEX('6C4DE08F57A04FF5802C44480046227B'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'follow_up_due', '[\"push\"]', 60, NULL, NULL, 1),
  (UNHEX('6EC35F270E54416EA825DF75EF7CBDB5'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'task_updated', '[\"push\"]', 0, NULL, NULL, 0),
  (UNHEX('8B99D0F3788C417ABC4912824FBEBEEE'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'task_overdue', '[\"push\",\"email\"]', 0, 24, 'manager', 1),
  (UNHEX('90B5E8A7E1C84BB29279AC87621D5397'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'task_assigned', '[\"push\",\"email\"]', 0, NULL, NULL, 1);

-- organizations: 2 row(s)
DELETE FROM `organizations`;
INSERT INTO `organizations` (`id`, `name`, `slug`, `account_type`, `industry`, `size_band`, `timezone`, `currency`, `branding`, `whitelist`, `carry_forward`, `status`, `created_at`, `updated_at`) VALUES
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'tay.co.in', 'tay-co-in-d07cc4', 'BUSINESS', NULL, NULL, 'Asia/Kolkata', 'INR', '{\"appName\":\"tay.co.in\",\"primaryColor\":\"#4f46e5\"}', '[]', '{\"enabled\":true,\"period\":\"daily\",\"agingThreshold\":3}', 'ACTIVE', '2026-10-17 08:14:03', '2026-10-17 08:14:03'),
  (UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), 'Tay Individual\'s workspace', 'tay-individual-s-workspace-c2d8c8', 'INDIVIDUAL', NULL, NULL, 'Asia/Kolkata', 'INR', '{\"appName\":\"tay.co.in\",\"primaryColor\":\"#4f46e5\"}', '[]', '{\"enabled\":true,\"period\":\"daily\",\"agingThreshold\":3}', 'ACTIVE', '2026-10-17 08:14:03', '2026-10-17 08:14:03');

-- organization_memberships: 4 row(s)
DELETE FROM `organization_memberships`;
INSERT INTO `organization_memberships` (`organization_id`, `user_id`, `manager_user_id`, `department_id`, `designation_id`, `joined_on`, `member_type`, `is_active`, `approval_status`, `joined_via_invite`, `decided_by`, `decided_at`, `created_at`) VALUES
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('24E7913988354BB0A91F4046D5E121F9'), NULL, NULL, UNHEX('631F41E2DFCC496B9B1EEC8A3B1F6248'), '2026-10-17', 'ADMIN', 1, 'APPROVED', 0, NULL, NULL, '2026-10-17 08:14:03'),
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('C45921E4163C4217AC36BF767D334B60'), NULL, NULL, UNHEX('CE58D0E2C45E41C0A170755E6FDB7CD4'), '2026-10-17', 'EMPLOYEE', 1, 'APPROVED', 0, NULL, NULL, '2026-10-17 08:14:03'),
  (UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), UNHEX('E0C08B5698DE42709220A893D159BA82'), UNHEX('C45921E4163C4217AC36BF767D334B60'), NULL, UNHEX('D21F5CBC30C54C35A2B34C73FBBCCE70'), '2026-10-17', 'EMPLOYEE', 1, 'APPROVED', 0, NULL, NULL, '2026-10-17 08:14:03'),
  (UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), UNHEX('2BE36662994C46B99F1482F6F099BF82'), NULL, NULL, NULL, NULL, 'INDIVIDUAL', 1, 'APPROVED', 0, NULL, NULL, '2026-10-17 08:14:03');

-- permissions: 15 row(s)
DELETE FROM `permissions`;
INSERT INTO `permissions` (`id`, `code`, `description`) VALUES
  (UNHEX('E770D8B8CA0211F183153C970EAFEEF0'), 'task.create', 'Create tasks'),
  (UNHEX('E770DCC1CA0211F183153C970EAFEEF0'), 'task.assign', 'Assign, reassign and escalate tasks'),
  (UNHEX('E770DE79CA0211F183153C970EAFEEF0'), 'task.bulk', 'Bulk-create tasks from files'),
  (UNHEX('E770DF74CA0211F183153C970EAFEEF0'), 'task.delete_any', 'Delete any task in the organisation'),
  (UNHEX('E770E05BCA0211F183153C970EAFEEF0'), 'task.view_all', 'View every task in the organisation'),
  (UNHEX('E770E138CA0211F183153C970EAFEEF0'), 'extension.approve', 'Approve or reject extension requests'),
  (UNHEX('E770E211CA0211F183153C970EAFEEF0'), 'employee.manage', 'Add, update and deactivate employees and teams'),
  (UNHEX('E770E2E7CA0211F183153C970EAFEEF0'), 'role.manage', 'Create and edit roles and permissions'),
  (UNHEX('E770E3C4CA0211F183153C970EAFEEF0'), 'category.manage', 'Manage categories and numbering'),
  (UNHEX('E770E496CA0211F183153C970EAFEEF0'), 'org.manage', 'Edit organisation profile and settings'),
  (UNHEX('E770E56ECA0211F183153C970EAFEEF0'), 'branding.manage', 'Edit branding and application whitelist'),
  (UNHEX('E770E63ACA0211F183153C970EAFEEF0'), 'notification_rules.manage', 'Configure notification and escalation rules'),
  (UNHEX('E770E718CA0211F183153C970EAFEEF0'), 'report.view', 'View reports and analytics'),
  (UNHEX('E770E7F5CA0211F183153C970EAFEEF0'), 'report.export', 'Export reports to PDF and Excel'),
  (UNHEX('E790921FCA0211F183153C970EAFEEF0'), 'expense.view_all', 'See every member\'s expense entries (team rough book)');

-- roles: 4 row(s)
DELETE FROM `roles`;
INSERT INTO `roles` (`id`, `organization_id`, `code`, `name`, `description`, `base_role`, `is_system`) VALUES
  (UNHEX('3846839665EB4AE295E740E3FFBECA35'), UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), 'owner', 'Owner', 'Personal workspace owner', 'individual', 1),
  (UNHEX('5C5859C8FD10457289BC826507FC376D'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'employee', 'Employee', 'Works on assigned tasks', 'employee', 1),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'admin', 'Administrator', 'Full organisation access', 'admin', 1),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'manager', 'Manager', 'Assigns work and approves extensions', 'manager', 1);

-- role_permissions: 26 row(s)
DELETE FROM `role_permissions`;
INSERT INTO `role_permissions` (`role_id`, `permission_id`) VALUES
  (UNHEX('3846839665EB4AE295E740E3FFBECA35'), UNHEX('E770D8B8CA0211F183153C970EAFEEF0')),
  (UNHEX('5C5859C8FD10457289BC826507FC376D'), UNHEX('E770D8B8CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770D8B8CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770D8B8CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770DCC1CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770DCC1CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770DE79CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770DE79CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770DF74CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E05BCA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770E05BCA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E138CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770E138CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E211CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E2E7CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E3C4CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E496CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E56ECA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E63ACA0211F183153C970EAFEEF0')),
  (UNHEX('3846839665EB4AE295E740E3FFBECA35'), UNHEX('E770E718CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E718CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770E718CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E770E7F5CA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E770E7F5CA0211F183153C970EAFEEF0')),
  (UNHEX('6E074E91BB2B46D188C97EFE67BE89EB'), UNHEX('E790921FCA0211F183153C970EAFEEF0')),
  (UNHEX('C7A620ECD5ED4BCC9CC5F04250557884'), UNHEX('E790921FCA0211F183153C970EAFEEF0'));

-- task_categories: 3 row(s)
DELETE FROM `task_categories`;
INSERT INTO `task_categories` (`id`, `organization_id`, `name`, `category_type`, `code`, `color`, `next_sequence`, `is_active`) VALUES
  (UNHEX('061C5D5BB83C4808B1FC36AC9685EBCC'), UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), 'General', 'department', 'GEN', '#4f46e5', 1, 1),
  (UNHEX('23B29EC3A39745B1B68497507914C721'), UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), 'Personal', 'project', 'PERS', '#d97706', 1, 1),
  (UNHEX('DE8C2BD2A4C4490FAEDA3E80449EE9D5'), UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), 'Work', 'project', 'WORK', '#0891b2', 1, 1);

-- users: 4 row(s)
DELETE FROM `users`;
INSERT INTO `users` (`id`, `email`, `password_hash`, `display_name`, `phone`, `date_of_birth`, `status`, `preferred_timezone`, `language`, `avatar_color`, `onboarded`, `notification_prefs`, `default_organization_id`, `created_at`, `updated_at`) VALUES
  (UNHEX('24E7913988354BB0A91F4046D5E121F9'), 'admin@tay.co.in', 'scrypt$cbf438a78db8a4f804c8a2f6555e2a15$104cc62fb4e7381dba97091b9ad6b6d6329e391721acd29a0b0ea03f89669ab0cab38857191d4ad2df253b33e6db04b5ee33c25601c1e41f193a402f7887d642', 'Tay Admin', NULL, NULL, 'ACTIVE', 'Asia/Kolkata', 'en-IN', '#4f46e5', 1, '{\"push\":true,\"email\":true,\"sms\":false,\"dailyDigest\":true}', UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), '2026-10-17 08:14:03', '2026-10-17 08:14:03'),
  (UNHEX('2BE36662994C46B99F1482F6F099BF82'), 'individual@tay.co.in', 'scrypt$2171264850776eab48fd7f549e387c99$8febc404e141144ab116044ef9fe87b8d56016cb73234c5f3fac6671ec203e75980acdc21e04b8d43cd2b119084168b919490a22991ec4c83ae1ecc9c5846f50', 'Tay Individual', NULL, NULL, 'ACTIVE', 'Asia/Kolkata', 'en-IN', '#d97706', 1, '{\"push\":true,\"email\":true,\"sms\":false,\"dailyDigest\":true}', UNHEX('C8DF0C7F61B24C9797A5C9A712AE6511'), '2026-10-17 08:14:03', '2026-10-17 08:14:03'),
  (UNHEX('C45921E4163C4217AC36BF767D334B60'), 'manager@tay.co.in', 'scrypt$70ff9989644f1508067bdb031e9a31a4$cb850bd804c47aa9efd864b87198421360d783385eb9904d3b319c360c1f3a749e5f69b1c9aa137eed7632dcb973b03829c336a25870277b411151f23b508dc8', 'Tay Manager', NULL, NULL, 'ACTIVE', 'Asia/Kolkata', 'en-IN', '#0891b2', 1, '{\"push\":true,\"email\":true,\"sms\":false,\"dailyDigest\":true}', UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), '2026-10-17 08:14:03', '2026-10-17 08:14:03'),
  (UNHEX('E0C08B5698DE42709220A893D159BA82'), 'employee@tay.co.in', 'scrypt$313dad0198d1c46817ce1b5313ec5877$1704ee94b8f5f34ff70fcd7ef05d778ad3111493b564111e355e7816d7faa247b004eb58f2b41ea6ea4338035d20207ae1ac0360d0a38a4dcb4e7bd662c938c1', 'Tay Employee', NULL, NULL, 'ACTIVE', 'Asia/Kolkata', 'en-IN', '#db2777', 1, '{\"push\":true,\"email\":true,\"sms\":false,\"dailyDigest\":true}', UNHEX('43A47A07C3064E2FB171947FAA3C8F85'), '2026-10-17 08:14:03', '2026-10-17 08:14:03');

SET FOREIGN_KEY_CHECKS = @OLD_FOREIGN_KEY_CHECKS;
SET UNIQUE_CHECKS = @OLD_UNIQUE_CHECKS;
SET SESSION sql_mode = @OLD_SQL_MODE;
-- end of export
