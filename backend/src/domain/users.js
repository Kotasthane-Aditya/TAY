// Builds the contract `User` (profile + membership + role + resolved permissions).
import { iso, json } from '../lib/ids.js';
import { mapOrganization, ORG_COLUMNS } from './mappers.js';

const DEFAULT_PREFS = { push: true, email: true, sms: false, dailyDigest: true };

/** Select users joined with their membership in `?` (org id). Extra WHERE appended by caller. */
export const USER_SELECT = `SELECT BIN_TO_UUID(u.id) id, u.email, u.display_name, u.phone, DATE_FORMAT(u.date_of_birth, '%Y-%m-%d') date_of_birth, u.status, u.preferred_timezone, u.language,
    u.avatar_color, u.onboarded, u.notification_prefs, u.job_role, u.reports_to, u.created_at,
    m.is_active member_active, BIN_TO_UUID(m.department_id) department_id, BIN_TO_UUID(m.manager_user_id) manager_id,
    BIN_TO_UUID(m.organization_id) org_id, o.account_type,
    BIN_TO_UUID(m.designation_id) designation_id, d.name designation_name, DATE_FORMAT(m.joined_on, '%Y-%m-%d') joined_on, m.approval_status, BIN_TO_UUID(r.id) role_id, r.base_role,
    (SELECT GROUP_CONCAT(DISTINCT p.code) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
       JOIN membership_roles mr2 ON mr2.role_id = rp.role_id
      WHERE mr2.organization_id = m.organization_id AND mr2.user_id = u.id) permission_codes
  FROM users u
  LEFT JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = UUID_TO_BIN(?)
  LEFT JOIN organizations o ON o.id = m.organization_id
  LEFT JOIN designations d ON d.id = m.designation_id
  LEFT JOIN membership_roles mr ON mr.organization_id = m.organization_id AND mr.user_id = u.id
  LEFT JOIN roles r ON r.id = mr.role_id`;

/** 'pending' / 'rejected' = join-link request awaiting or refused approval. */
export function membershipStatus(row) {
  if (row.approval_status === 'PENDING') return 'pending';
  if (row.approval_status === 'REJECTED') return 'rejected';
  if (row.member_active !== null && row.member_active !== undefined && !row.member_active) return 'deactivated';
  return 'active';
}

export function mapUser(row) {
  const business = row.account_type === 'BUSINESS';
  const permissions = row.permission_codes ? row.permission_codes.split(',').filter((c) => c.includes('.')) : [];
  return {
    id: row.id,
    name: row.display_name,
    email: row.email ?? '', // phone-only accounts have no email; clients always get a string
    phone: row.phone ?? undefined,
    accountType: business ? 'business' : 'individual',
    role: business ? row.base_role ?? 'employee' : 'individual',
    roleId: business ? row.role_id ?? undefined : undefined,
    permissions,
    orgId: business ? row.org_id : undefined,
    departmentId: row.department_id ?? undefined,
    managerId: row.manager_id ?? undefined,
    // Full date only for the user themself and employee.manage screens; /directory never includes it.
    dateOfBirth: row.date_of_birth ?? undefined,
    joinedOn: business ? row.joined_on ?? undefined : undefined,
    designationId: business ? row.designation_id ?? undefined : undefined,
    designationName: business ? row.designation_name ?? undefined : undefined,
    membershipStatus: business ? membershipStatus(row) : undefined,
    active: row.status === 'ACTIVE' && (row.member_active === null || row.member_active === undefined || !!row.member_active),
    onboarded: !!row.onboarded,
    language: row.language,
    timezone: row.preferred_timezone ?? 'UTC',
    avatarColor: row.avatar_color,
    jobRole: row.job_role ?? undefined,
    reportsTo: row.reports_to ?? undefined,
    notificationPrefs: { ...DEFAULT_PREFS, ...json(row.notification_prefs, {}) },
    createdAt: iso(row.created_at),
  };
}

/** Loads everything the request pipeline needs about the caller. */
export async function loadContext(db, userId, orgId) {
  const [rows] = await db.query(`${USER_SELECT} WHERE u.id = UUID_TO_BIN(?) LIMIT 1`, [orgId ?? null, userId]);
  const row = rows[0];
  if (!row) return null;
  const user = mapUser(row);
  let orgRow = null;
  if (orgId) {
    const [orgs] = await db.query(`SELECT ${ORG_COLUMNS} FROM organizations WHERE id = UUID_TO_BIN(?)`, [orgId]);
    orgRow = orgs[0] ?? null;
  }
  return {
    userId,
    orgId: orgRow ? orgId : null,
    accountType: orgRow?.account_type === 'BUSINESS' ? 'business' : 'individual',
    user,
    organization: mapOrganization(orgRow),
    orgRow,
    permissions: new Set(user.permissions),
    memberActive: row.member_active === null || row.member_active === undefined ? true : !!row.member_active,
    userActive: row.status === 'ACTIVE',
  };
}

/** Picks which organisation a login lands in: the remembered default, else a business membership, else personal. */
export async function defaultOrgFor(db, userId) {
  const [rows] = await db.query(
    `SELECT BIN_TO_UUID(m.organization_id) org_id, (m.organization_id = u.default_organization_id) is_default, o.account_type
       FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id JOIN users u ON u.id = m.user_id
      WHERE m.user_id = UUID_TO_BIN(?) AND m.is_active = 1 AND o.status = 'ACTIVE'
      ORDER BY is_default DESC, o.account_type = 'BUSINESS' DESC, m.created_at ASC LIMIT 1`,
    [userId],
  );
  return rows[0]?.org_id ?? null;
}

/**
 * Members of an organisation. Join-link requests (pending / rejected) are left out unless
 * `includeRequests`; people who joined via the link but never verified their email are always left out.
 */
export async function listOrgUsers(db, orgId, where = '', params = [], { includeRequests = false } = {}) {
  const requests = includeRequests ? '' : "AND m.approval_status = 'APPROVED'";
  const [rows] = await db.query(
    `${USER_SELECT} WHERE m.organization_id IS NOT NULL AND NOT (m.joined_via_invite = 1 AND u.status = 'INACTIVE') ${requests} ${where} ORDER BY u.display_name`,
    [orgId, ...params],
  );
  return rows.map(mapUser);
}

export async function userNames(db, ids) {
  if (!ids.length) return new Map();
  const [rows] = await db.query(`SELECT BIN_TO_UUID(id) id, display_name FROM users WHERE id IN (${ids.map(() => 'UUID_TO_BIN(?)').join(',')})`, ids);
  return new Map(rows.map((r) => [r.id, r.display_name]));
}
