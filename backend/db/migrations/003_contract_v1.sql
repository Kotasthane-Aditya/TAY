-- Contract v1: brings the schema in line with the web client's API contract
-- (docs/04-API-SERVICE-CONTRACTS.md). Additive only: no existing columns are dropped.

-- ---------- Users & organisations ----------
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

-- ---------- Categories ----------
ALTER TABLE task_categories
  ADD COLUMN category_type ENUM('department','project','client') NOT NULL DEFAULT 'department' AFTER name,
  ADD COLUMN color CHAR(7) NOT NULL DEFAULT '#4f46e5' AFTER code;

-- ---------- Tasks ----------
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

-- Files are uploaded first, then attached to a task (or used as completion proof).
ALTER TABLE attachments
  MODIFY COLUMN task_id BINARY(16) NULL,
  ADD COLUMN kind ENUM('attachment','proof','voice') NOT NULL DEFAULT 'attachment' AFTER byte_size;

-- ---------- Teams ----------
CREATE TABLE teams (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, name VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE team_members (
  team_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL, PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE, FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Notifications ----------
CREATE TABLE notification_rules (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL,
  event ENUM('task_assigned','task_updated','deadline_approaching','follow_up_due','task_overdue') NOT NULL,
  channels TEXT NOT NULL, lead_minutes INT NOT NULL DEFAULT 0, escalate_after_hours INT NULL,
  escalate_to ENUM('manager','admin') NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uq_rule_event (organization_id, event), FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- In-app notification feed (push/email/SMS deliveries stay in notification_deliveries).
CREATE TABLE notifications (
  id BINARY(16) PRIMARY KEY, organization_id BINARY(16) NOT NULL, user_id BINARY(16) NOT NULL,
  title VARCHAR(200) NOT NULL, body VARCHAR(1000) NOT NULL,
  type ENUM('task_assigned','task_updated','deadline_approaching','follow_up_due','task_overdue','extension','system') NOT NULL,
  link VARCHAR(500) NULL, read_at DATETIME NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_notifications_user (user_id, created_at), FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Auth ----------
CREATE TABLE password_reset_tokens (
  token_hash CHAR(64) PRIMARY KEY, user_id BINARY(16) NOT NULL, expires_at DATETIME NOT NULL, used_at DATETIME NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- AI feedback (correction tracking for accuracy KPIs) ----------
CREATE TABLE ai_feedback (
  id BINARY(16) PRIMARY KEY, intake_run_id BINARY(16) NOT NULL, candidate_id VARCHAR(64) NOT NULL,
  accepted BOOLEAN NOT NULL, corrections TEXT NOT NULL, user_id BINARY(16) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_feedback_run (intake_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Support ----------
CREATE TABLE support_tickets (
  id BINARY(16) PRIMARY KEY, reference VARCHAR(20) NOT NULL UNIQUE, name VARCHAR(160) NOT NULL, email VARCHAR(254) NOT NULL,
  subject VARCHAR(200) NOT NULL, message_encrypted TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------- Permission catalogue (contract v1 codes, matching the client) ----------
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

-- Users who have verified their email but not finished onboarding have no organisation yet.
ALTER TABLE refresh_tokens MODIFY COLUMN organization_id BINARY(16) NULL;
