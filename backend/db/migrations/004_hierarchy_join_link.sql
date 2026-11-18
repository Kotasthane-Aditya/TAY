-- Organisation hierarchy (posts / designations) and the company join link.
-- Posts are separate from RBAC access roles: a post may map to an access role (access_role_id),
-- which is applied only when an admin approves or edits a member.
-- MySQL 5.5: one CURRENT_TIMESTAMP column per table, indexed VARCHARs within 767 bytes.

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

-- One non-revoked invite per organisation (enforced by the application: creating one revokes the others).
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
