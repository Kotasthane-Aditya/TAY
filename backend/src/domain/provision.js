// Creates an organisation (business or personal workspace) with its default roles,
// categories and notification rules. Used by onboarding and the seed script.
import { PRODUCT_NAME } from '../config.js';
import { todayIn } from '../lib/dates.js';
import { newId } from '../lib/ids.js';
import { DEFAULT_HIERARCHY, createHierarchy, createInvite } from './hierarchy.js';

export const ALL_PERMISSIONS = [
  'task.create', 'task.assign', 'task.bulk', 'task.delete_any', 'task.view_all', 'extension.approve', 'employee.manage', 'role.manage',
  'category.manage', 'org.manage', 'branding.manage', 'notification_rules.manage', 'report.view', 'report.export', 'expense.view_all',
];

export const DEFAULT_ROLES = {
  business: [
    { key: 'admin', name: 'Administrator', baseRole: 'admin', description: 'Full organisation access', permissions: ALL_PERMISSIONS },
    { key: 'manager', name: 'Manager', baseRole: 'manager', description: 'Assigns work and approves extensions', permissions: ['task.create', 'task.assign', 'task.bulk', 'task.view_all', 'extension.approve', 'report.view', 'report.export', 'expense.view_all'] },
    { key: 'employee', name: 'Employee', baseRole: 'employee', description: 'Works on assigned tasks', permissions: ['task.create'] },
  ],
  individual: [{ key: 'owner', name: 'Owner', baseRole: 'individual', description: 'Personal workspace owner', permissions: ['task.create', 'report.view'] }],
};

const DEFAULT_RULES = [
  { event: 'task_assigned', channels: ['push', 'email'], leadMinutes: 0, enabled: true },
  { event: 'deadline_approaching', channels: ['push', 'email'], leadMinutes: 240, enabled: true },
  { event: 'follow_up_due', channels: ['push'], leadMinutes: 60, enabled: true },
  { event: 'task_overdue', channels: ['push', 'email'], leadMinutes: 0, escalateAfterHours: 24, escalateTo: 'manager', enabled: true },
  { event: 'task_updated', channels: ['push'], leadMinutes: 0, enabled: false },
];

export function slugify(name) {
  return `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'org'}-${newId().slice(0, 6)}`;
}

async function permissionIds(q, codes) {
  if (!codes.length) return [];
  const [rows] = await q.query(`SELECT BIN_TO_UUID(id) id FROM permissions WHERE code IN (${codes.map(() => '?').join(',')})`, codes);
  return rows.map((r) => r.id);
}

export async function createRole(q, orgId, { code, name, description, baseRole, permissions, system }) {
  const id = newId();
  await q.query(
    `INSERT INTO roles (id, organization_id, code, name, description, base_role, is_system) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?)`,
    [id, orgId, code, name, description ?? null, baseRole, system ? 1 : 0],
  );
  await setRolePermissions(q, id, permissions);
  return id;
}

export async function setRolePermissions(q, roleId, codes) {
  await q.query('DELETE FROM role_permissions WHERE role_id = UUID_TO_BIN(?)', [roleId]);
  for (const pid of await permissionIds(q, codes)) {
    await q.query('INSERT INTO role_permissions (role_id, permission_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?))', [roleId, pid]);
  }
}

export async function addMember(
  q,
  { orgId, userId, roleId, memberType = 'EMPLOYEE', departmentId = null, managerId = null, designationId = null, active = true, approvalStatus = 'APPROVED', joinedViaInvite = false, joinedOn = null },
) {
  await q.query(
    `INSERT INTO organization_memberships (organization_id, user_id, manager_user_id, department_id, designation_id, member_type, is_active, approval_status, joined_via_invite, joined_on)
     VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?)`,
    [orgId, userId, managerId, departmentId, designationId, memberType, active ? 1 : 0, approvalStatus, joinedViaInvite ? 1 : 0, joinedOn],
  );
  await q.query('INSERT INTO membership_roles (organization_id, user_id, role_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?))', [orgId, userId, roleId]);
}

export async function createCategory(q, orgId, { name, type = 'department', prefix, color = '#4f46e5', nextSequence = 1, active = true }) {
  const id = newId();
  await q.query(
    `INSERT INTO task_categories (id, organization_id, name, category_type, code, color, next_sequence, is_active) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?)`,
    [id, orgId, name, type, prefix, color, nextSequence, active ? 1 : 0],
  );
  return id;
}

/**
 * Business organisations also get a default post hierarchy (`hierarchy`; pass [] to skip) and a join link
 * (needs `cipher`, which encrypts the link token so admins can view it again).
 * @returns {{ orgId: string, roleIds: Record<string,string>, designationIds: Record<string,string>, inviteToken?: string }}
 */
export async function provisionOrganization(q, { ownerId, accountType, name, industry, size, timezone, categories, hierarchy, cipher, id = newId() }) {
  const business = accountType === 'business';
  await q.query(
    `INSERT INTO organizations (id, name, slug, account_type, industry, size_band, timezone, branding, whitelist, carry_forward)
     VALUES (UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, name, slugify(name), business ? 'BUSINESS' : 'INDIVIDUAL', industry ?? null, size ?? null, timezone || 'UTC',
      JSON.stringify({ appName: business ? `${name} Tasks` : PRODUCT_NAME, primaryColor: '#4f46e5' }),
      JSON.stringify([]),
      JSON.stringify({ enabled: true, period: 'daily', agingThreshold: 3 }),
    ],
  );
  const roleIds = {};
  for (const r of DEFAULT_ROLES[business ? 'business' : 'individual']) {
    roleIds[r.key] = await createRole(q, id, { code: r.key, name: r.name, description: r.description, baseRole: r.baseRole, permissions: r.permissions, system: true });
  }
  const spec = business ? hierarchy ?? DEFAULT_HIERARCHY : [];
  const designationIds = spec.length ? await createHierarchy(q, id, spec, roleIds, null) : {};
  if (ownerId) {
    await addMember(q, {
      orgId: id,
      userId: ownerId,
      roleId: roleIds[business ? 'admin' : 'owner'],
      memberType: business ? 'ADMIN' : 'INDIVIDUAL',
      // The creator holds the top post of the hierarchy.
      designationId: spec.length ? designationIds[spec[0].key] : null,
      joinedOn: business ? todayIn(timezone || 'UTC') : null,
    });
  }
  const cats = categories ?? (business ? [{ name: 'General', prefix: 'GEN', type: 'department' }] : [{ name: 'Personal', prefix: 'PERS', type: 'project', color: '#d97706' }, { name: 'Work', prefix: 'WORK', type: 'project', color: '#0891b2' }]);
  for (const c of cats) await createCategory(q, id, c);
  if (business) {
    for (const r of DEFAULT_RULES) {
      await q.query(
        `INSERT INTO notification_rules (id, organization_id, event, channels, lead_minutes, escalate_after_hours, escalate_to, enabled) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?)`,
        [newId(), id, r.event, JSON.stringify(r.channels), r.leadMinutes, r.escalateAfterHours ?? null, r.escalateTo ?? null, r.enabled ? 1 : 0],
      );
    }
  }
  let inviteToken;
  if (business && cipher) {
    ({ token: inviteToken } = await createInvite(q, cipher, id, { createdBy: ownerId ?? null, defaultAccessRoleId: roleIds.employee, requiresApproval: true, allowNewDesignations: true }));
  }
  return { orgId: id, roleIds, designationIds, inviteToken };
}
