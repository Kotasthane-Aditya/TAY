// Organisation hierarchy (posts / "designations") and the company join link (organization_invites).
// Posts are not access roles: a post may map to an access role, applied only when an admin approves
// or edits a member. Joiners admitted without approval always get the invite's default access role.
import { iso, newId, randomToken, sha256 } from '../lib/ids.js';
import { notify, usersWithPermission } from './activity.js';

/** Trim and collapse internal whitespace. */
export const normalizeName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Case-insensitive uniqueness key (unique per organisation). */
export const nameKey = (s) => normalizeName(s).toLowerCase();
export const MAX_DESIGNATION_NAME = 80;

/** Permissions a joiner's default access role must never carry. */
export const ADMIN_PERMISSIONS = ['employee.manage', 'role.manage', 'org.manage'];

/** Default hierarchy for new business organisations. `role` is a system role code. */
export const DEFAULT_HIERARCHY = [
  { key: 'director', name: 'Director', role: 'admin' },
  { key: 'manager', name: 'Manager', parent: 'director', role: 'manager' },
  { key: 'executive', name: 'Executive', parent: 'manager', role: 'employee' },
];

export const DESIGNATION_SELECT = `SELECT BIN_TO_UUID(d.id) id, BIN_TO_UUID(d.organization_id) org_id, d.name, BIN_TO_UUID(d.parent_id) parent_id,
    BIN_TO_UUID(d.access_role_id) access_role_id, d.status, d.sort_order, BIN_TO_UUID(d.created_by) created_by,
    (SELECT COUNT(*) FROM organization_memberships m WHERE m.designation_id = d.id AND m.is_active = 1 AND m.approval_status = 'APPROVED') member_count
  FROM designations d`;

export async function systemRoleId(q, orgId, code) {
  const [rows] = await q.query('SELECT BIN_TO_UUID(id) id FROM roles WHERE organization_id = UUID_TO_BIN(?) AND code = ?', [orgId, code]);
  return rows[0]?.id ?? null;
}

export async function createDesignation(q, orgId, { name, parentId = null, accessRoleId = null, status = 'ACTIVE', sortOrder, createdBy = null }) {
  const id = newId();
  let order = sortOrder;
  if (order === undefined || order === null) {
    // New posts go to the end of their siblings.
    const [[r]] = await q.query(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 n FROM designations WHERE organization_id = UUID_TO_BIN(?) AND parent_id <=> UUID_TO_BIN(?)',
      [orgId, parentId],
    );
    order = Number(r.n);
  }
  const clean = normalizeName(name);
  await q.query(
    `INSERT INTO designations (id, organization_id, name, name_key, parent_id, access_role_id, status, sort_order, created_by)
     VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, UUID_TO_BIN(?))`,
    [id, orgId, clean, clean.toLowerCase(), parentId, accessRoleId, status, order, createdBy],
  );
  return id;
}

/** Creates a hierarchy from a spec ([{ key, name, parent?, role? }]); `roleIds` maps role code -> id. Returns key -> id. */
export async function createHierarchy(q, orgId, spec, roleIds = {}, createdBy = null) {
  const ids = {};
  for (const [i, d] of spec.entries()) {
    ids[d.key] = await createDesignation(q, orgId, {
      name: d.name,
      parentId: d.parent ? ids[d.parent] : null,
      accessRoleId: d.roleId ?? (d.role ? roleIds[d.role] ?? null : null),
      status: d.status ?? 'ACTIVE',
      sortOrder: d.sortOrder ?? i,
      createdBy: d.createdBy ?? createdBy,
    });
  }
  return ids;
}

/** Orders rows as a tree (siblings by sort_order, then name) and computes each node's level. */
export function orderTree(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kids = new Map();
  for (const r of rows) {
    const p = r.parent_id && byId.has(r.parent_id) ? r.parent_id : null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(r);
  }
  for (const list of kids.values()) list.sort((a, b) => Number(a.sort_order) - Number(b.sort_order) || a.name.localeCompare(b.name));
  const out = [];
  const seen = new Set();
  const walk = (pid, level) => {
    for (const r of kids.get(pid) ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ row: r, level, parentId: pid });
      walk(r.id, level + 1);
    }
  };
  walk(null, 0);
  // Defensive: nodes caught in a cycle (should not happen — writes prevent it) are shown as roots.
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ row: r, level: 0, parentId: null });
    walk(r.id, 1);
  }
  return out;
}

/** Ids of every post below `id`. */
export function descendantsOf(rows, id) {
  const kids = new Map();
  for (const r of rows) {
    if (!r.parent_id) continue;
    if (!kids.has(r.parent_id)) kids.set(r.parent_id, []);
    kids.get(r.parent_id).push(r.id);
  }
  const out = new Set();
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop();
    if (out.has(next)) continue;
    out.add(next);
    stack.push(...(kids.get(next) ?? []));
  }
  return out;
}

export function mapDesignation({ row, level, parentId }) {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    parentId: parentId ?? undefined,
    level,
    accessRoleId: row.access_role_id ?? undefined,
    status: row.status === 'PENDING_REVIEW' ? 'pending_review' : 'active',
    createdBy: row.created_by ?? undefined,
    memberCount: Number(row.member_count ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export async function designationRows(q, orgId, { activeOnly = false } = {}) {
  const [rows] = await q.query(`${DESIGNATION_SELECT} WHERE d.organization_id = UUID_TO_BIN(?) ${activeOnly ? "AND d.status = 'ACTIVE'" : ''}`, [orgId]);
  return rows;
}

export async function listDesignations(q, orgId, opts) {
  return orderTree(await designationRows(q, orgId, opts)).map(mapDesignation);
}

// ---------- invite (join link) ----------

const INVITE_SELECT = `SELECT BIN_TO_UUID(i.id) id, BIN_TO_UUID(i.organization_id) org_id, i.token_encrypted, i.enabled, i.requires_approval,
    i.allow_new_designations, BIN_TO_UUID(i.default_access_role_id) default_role_id, i.uses, BIN_TO_UUID(i.created_by) created_by, i.created_at
  FROM organization_invites i`;

/** Creates a new join link for the organisation, revoking any previous one. Returns { id, token }. */
export async function createInvite(q, cipher, orgId, { createdBy = null, defaultAccessRoleId = null, requiresApproval = true, allowNewDesignations = true, enabled = true } = {}) {
  await q.query('UPDATE organization_invites SET revoked_at = UTC_TIMESTAMP() WHERE organization_id = UUID_TO_BIN(?) AND revoked_at IS NULL', [orgId]);
  const id = newId();
  const token = randomToken(24);
  const roleId = defaultAccessRoleId ?? (await systemRoleId(q, orgId, 'employee'));
  await q.query(
    `INSERT INTO organization_invites (id, organization_id, token_hash, token_encrypted, enabled, requires_approval, allow_new_designations, default_access_role_id, created_by)
     VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, UUID_TO_BIN(?), UUID_TO_BIN(?))`,
    [id, orgId, sha256(token), cipher.encrypt(token), enabled ? 1 : 0, requiresApproval ? 1 : 0, allowNewDesignations ? 1 : 0, roleId, createdBy],
  );
  return { id, token };
}

export async function currentInvite(q, orgId) {
  const [rows] = await q.query(`${INVITE_SELECT} WHERE i.organization_id = UUID_TO_BIN(?) AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 1`, [orgId]);
  return rows[0] ?? null;
}

/** The organisation's current invite; creates one on first use (orgs created before the feature). */
export async function ensureInvite(q, cipher, orgId, createdBy = null) {
  const row = await currentInvite(q, orgId);
  if (row) return row;
  await createInvite(q, cipher, orgId, { createdBy });
  return currentInvite(q, orgId);
}

/** Looks up an enabled, non-revoked invite of an active business organisation by its raw token. */
export async function inviteByToken(q, token) {
  if (typeof token !== 'string' || token.length < 16 || token.length > 128) return null;
  const [rows] = await q.query(
    `${INVITE_SELECT.replace('FROM organization_invites i', ', o.name org_name, o.timezone org_timezone, o.branding FROM organization_invites i JOIN organizations o ON o.id = i.organization_id')}
      WHERE i.token_hash = ? AND i.revoked_at IS NULL AND i.enabled = 1 AND o.status = 'ACTIVE' AND o.account_type = 'BUSINESS'`,
    [sha256(token)],
  );
  return rows[0] ?? null;
}

/** Access role for joiners: the invite's default, else the org's system Employee role. */
export async function inviteDefaultRole(q, inviteRow) {
  return inviteRow?.default_role_id ?? (await systemRoleId(q, inviteRow.org_id, 'employee'));
}

export async function mapInvite(q, cipher, row) {
  return {
    token: cipher.decrypt(row.token_encrypted),
    enabled: !!row.enabled,
    requiresApproval: !!row.requires_approval,
    allowNewDesignations: !!row.allow_new_designations,
    defaultAccessRoleId: await inviteDefaultRole(q, row),
    uses: Number(row.uses ?? 0),
    createdAt: iso(row.created_at),
    createdBy: row.created_by ?? undefined,
  };
}

/** In-app notice to everyone who can manage employees. */
export async function notifyJoin(q, { orgId, userId, name, postName, admitted }) {
  const admins = await usersWithPermission(q, orgId, 'employee.manage');
  const post = postName || 'a new member';
  await notify(q, {
    orgId,
    userIds: admins,
    actorId: userId,
    title: admitted ? 'New member joined' : 'New join request',
    body: admitted ? `${name} joined as ${post}` : `${name} wants to join as ${post}`,
    type: 'system',
    link: `/admin/hierarchy?tab=${admitted ? 'joined' : 'requests'}`,
  });
}

/**
 * Gives a business organisation its default hierarchy and join link when missing (idempotent).
 * Used by the backfill script for organisations created before the feature.
 */
export async function backfillOrganization(q, cipher, orgId) {
  const done = { designations: false, invite: false };
  const [[d]] = await q.query('SELECT COUNT(*) n FROM designations WHERE organization_id = UUID_TO_BIN(?)', [orgId]);
  if (Number(d.n) === 0) {
    const roleIds = {};
    for (const code of ['admin', 'manager', 'employee']) roleIds[code] = await systemRoleId(q, orgId, code);
    const ids = await createHierarchy(q, orgId, DEFAULT_HIERARCHY, roleIds);
    // Existing members get the default post matching their access role's base role.
    const byBase = { admin: ids.director, manager: ids.manager, employee: ids.executive };
    for (const [base, designationId] of Object.entries(byBase)) {
      await q.query(
        `UPDATE organization_memberships m JOIN membership_roles mr ON mr.organization_id = m.organization_id AND mr.user_id = m.user_id
           JOIN roles r ON r.id = mr.role_id
            SET m.designation_id = UUID_TO_BIN(?)
          WHERE m.organization_id = UUID_TO_BIN(?) AND m.designation_id IS NULL AND r.base_role = ?`,
        [designationId, orgId, base],
      );
    }
    done.designations = true;
  }
  if (!(await currentInvite(q, orgId))) {
    await createInvite(q, cipher, orgId);
    done.invite = true;
  }
  return done;
}
