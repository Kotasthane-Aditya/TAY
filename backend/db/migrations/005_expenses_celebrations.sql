-- Expenses "rough book", birthdays & work anniversaries, organisation currency, expense.view_all.
-- MySQL 5.5: one CURRENT_TIMESTAMP column per table, DECIMAL for money, DATE for calendar days.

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

-- Existing organisations: the system Administrator and Manager roles get the new permission.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'expense.view_all'
   WHERE r.is_system = 1 AND r.base_role IN ('admin', 'manager');
