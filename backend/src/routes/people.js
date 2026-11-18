// Employees (doc 04 §15), roles (§16) and teams (§17). Business accounts only; everything is
// scoped to the caller's organisation, so ids from another org behave as unknown (404 / 422).
import { z } from 'zod';
import { hashSecret } from '../auth/service.js';
import { ALL_PERMISSIONS, addMember, createRole, setRolePermissions } from '../domain/provision.js';
import { computeCelebrations, loadCelebrationRows } from '../domain/celebrations.js';
import { listOrgUsers } from '../domain/users.js';
import { fail, forbidden, notFound, parse } from '../http/errors.js';
import { dateOfBirthIssue, joinedOnIssue, todayIn } from '../lib/dates.js';
import { isUuid, newId, randomToken } from '../lib/ids.js';

const AVATAR_COLORS = ['#db2777', '#059669', '#2563eb', '#ea580c', '#7c3aed', '#0891b2', '#d97706', '#4f46e5'];
const BASE_ROLES = ['admin', 'manager', 'employee'];
const MEMBER_TYPE = { admin: 'ADMIN', manager: 'EMPLOYEE', employee: 'EMPLOYEE' };
const DEV_PASSWORD = 'Demo@1234';

const optionalId = z.string().trim().nullish().transform((v) => v || null);
const permissionsSchema = z
  .array(z.string(), { required_error: 'Grant at least one permission', invalid_type_error: 'Grant at least one permission' })
  .min(1, 'Grant at least one permission')
  .refine((list) => list.every((p) => ALL_PERMISSIONS.includes(p)), 'Unknown permission')
  .transform((list) => [...new Set(list)]);
const baseRoleSchema = z.enum(BASE_ROLES, { errorMap: () => ({ message: 'Base role must be admin, manager or employee' }) });

const inviteSchema = z.object({
  name: z.string({ required_error: 'Name is required', invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(160, 'Use at most 160 characters'),
  email: z.string({ required_error: 'Enter a valid email', invalid_type_error: 'Enter a valid email' }).trim().toLowerCase().email('Enter a valid email').max(254, 'Enter a valid email'),
  phone: z.string().trim().max(40, 'Use at most 40 characters').nullish().transform((v) => v || null),
  roleId: z.string({ required_error: 'Pick a role', invalid_type_error: 'Pick a role' }).trim().min(1, 'Pick a role'),
  designationId: optionalId,
  departmentId: optionalId,
  managerId: optionalId,
  dateOfBirth: optionalId,
  joinedOn: optionalId,
});

const updateEmployeeSchema = z.object({
  dateOfBirth: z.string({ invalid_type_error: 'Use a valid date (YYYY-MM-DD)' }).trim().nullish(),
  joinedOn: z.string({ invalid_type_error: 'Use a valid date (YYYY-MM-DD)' }).trim().nullish(),
  name: z.string({ invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(160, 'Use at most 160 characters').optional(),
  phone: z.string().trim().max(40, 'Use at most 40 characters').nullish(),
  roleId: z.string().trim().min(1, 'Pick a role').optional(),
  designationId: z.string().trim().nullish(),
  departmentId: z.string().trim().nullish(),
  managerId: z.string().trim().nullish(),
  active: z.boolean({ invalid_type_error: 'Must be true or false' }).optional(),
});

const roleSchema = z.object({
  name: z.string({ required_error: 'Name is required', invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Use at most 120 characters'),
  description: z.string().trim().max(255, 'Use at most 255 characters').nullish().transform((v) => v || null),
  baseRole: baseRoleSchema.default('employee'),
  permissions: permissionsSchema,
});
const rolePatchSchema = z.object({
  name: z.string({ invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Use at most 120 characters').optional(),
  description: z.string().trim().max(255, 'Use at most 255 characters').nullish(),
  baseRole: baseRoleSchema.optional(),
  permissions: permissionsSchema.optional(),
});

const teamSchema = z.object({
  name: z.string({ required_error: 'Name is required', invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Use at most 120 characters'),
  memberIds: z.array(z.string(), { invalid_type_error: 'Pick members from your organisation' }).max(1000).default([]),
});
const teamPatchSchema = z.object({
  name: z.string({ invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Use at most 120 characters').optional(),
  memberIds: z.array(z.string(), { invalid_type_error: 'Pick members from your organisation' }).max(1000).optional(),
});

const ROLE_SELECT = `SELECT BIN_TO_UUID(r.id) id, BIN_TO_UUID(r.organization_id) org_id, r.name, r.description, r.base_role, r.is_system,
    (SELECT GROUP_CONCAT(p.code ORDER BY p.code) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id) permission_codes
  FROM roles r`;

function mapRole(row) {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    description: row.description ?? undefined,
    baseRole: row.base_role,
    permissions: row.permission_codes ? row.permission_codes.split(',').filter((p) => ALL_PERMISSIONS.includes(p)) : [],
    system: !!row.is_system,
  };
}

const TEAM_SELECT = `SELECT BIN_TO_UUID(t.id) id, BIN_TO_UUID(t.organization_id) org_id, t.name,
    (SELECT GROUP_CONCAT(BIN_TO_UUID(tm.user_id)) FROM team_members tm WHERE tm.team_id = t.id) member_ids
  FROM teams t`;

const mapTeam = (row) => ({ id: row.id, orgId: row.org_id, name: row.name, memberIds: row.member_ids ? row.member_ids.split(',') : [] });

const placeholders = (n) => Array.from({ length: n }, () => 'UUID_TO_BIN(?)').join(',');

/** 422 for an invalid date of birth / joining date (dates are checked against today in the org timezone). */
function assertPersonDates(b, today) {
  const fields = {};
  if (b.dateOfBirth) fields.dateOfBirth = dateOfBirthIssue(b.dateOfBirth, today);
  if (b.joinedOn) fields.joinedOn = joinedOnIssue(b.joinedOn, today);
  const errs = Object.fromEntries(Object.entries(fields).filter(([, v]) => v));
  if (Object.keys(errs).length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: errs });
}

export default async function peopleRoutes(app, { db, config, mailer }) {
  const orgToday = (req) => todayIn(req.auth.orgRow?.timezone || 'UTC');
  const auth = { preHandler: app.authenticate };
  /** Business account first (403 "Business account required"), then the permission. */
  const business = (req, perm) => {
    const orgId = req.auth.requireBusiness();
    if (perm && !req.auth.can(perm)) forbidden(`Missing permission: ${perm}`);
    return orgId;
  };

  // Employees screens also show join-link requests (membershipStatus 'pending' / 'rejected'); the client filters.
  const loadEmployee = async (orgId, userId) => (await listOrgUsers(db, orgId, 'AND u.id = UUID_TO_BIN(?)', [userId], { includeRequests: true }))[0];

  async function findRole(q, orgId, roleId) {
    if (!isUuid(roleId)) return undefined;
    const [rows] = await q.query(`${ROLE_SELECT} WHERE r.id = UUID_TO_BIN(?) AND r.organization_id = UUID_TO_BIN(?)`, [roleId, orgId]);
    return rows[0];
  }
  async function isOrgCategory(q, orgId, id) {
    if (!isUuid(id)) return false;
    const [rows] = await q.query('SELECT 1 FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    return rows.length > 0;
  }
  async function isOrgDesignation(q, orgId, id) {
    if (!isUuid(id)) return false;
    const [rows] = await q.query('SELECT 1 FROM designations WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    return rows.length > 0;
  }
  async function isOrgMember(q, orgId, userId) {
    if (!isUuid(userId)) return false;
    const [rows] = await q.query('SELECT 1 FROM organization_memberships WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [orgId, userId]);
    return rows.length > 0;
  }
  /** Returns the de-duplicated ids, or 422 when any of them is not a member of the org. */
  async function assertMembers(q, orgId, ids) {
    const unique = [...new Set(ids.map((s) => s.trim().toLowerCase()))];
    if (!unique.length) return unique;
    if (!unique.every(isUuid)) fail(422, 'VALIDATION_FAILED', 'Team members must belong to your organisation', { fields: { memberIds: 'Unknown member' } });
    const [rows] = await q.query(
      `SELECT COUNT(*) n FROM organization_memberships WHERE organization_id = UUID_TO_BIN(?) AND user_id IN (${placeholders(unique.length)})`,
      [orgId, ...unique],
    );
    if (Number(rows[0].n) !== unique.length) fail(422, 'VALIDATION_FAILED', 'Team members must belong to your organisation', { fields: { memberIds: 'Unknown member' } });
    return unique;
  }

  // ---------- employees ----------
  app.get('/employees', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    return listOrgUsers(db, orgId, '', [], { includeRequests: true });
  });

  app.post('/employees', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const b = parse(inviteSchema, req.body);
    assertPersonDates(b, orgToday(req));
    let userId;
    let created = false;
    try {
      userId = await db.transaction(async (tx) => {
        const role = await findRole(tx, orgId, b.roleId);
        if (!role) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { roleId: 'Unknown role' } });
        if (b.departmentId && !(await isOrgCategory(tx, orgId, b.departmentId))) fail(422, 'VALIDATION_FAILED', 'Unknown department', { fields: { departmentId: 'Unknown department' } });
        if (b.managerId && !(await isOrgMember(tx, orgId, b.managerId))) fail(422, 'VALIDATION_FAILED', 'Unknown manager', { fields: { managerId: 'Unknown manager' } });
        if (b.designationId && !(await isOrgDesignation(tx, orgId, b.designationId))) fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { designationId: 'Unknown post' } });

        const [existing] = await tx.query(
          `SELECT BIN_TO_UUID(u.id) id, m.user_id IS NOT NULL is_member FROM users u
             LEFT JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = UUID_TO_BIN(?)
            WHERE u.email = ? FOR UPDATE`,
          [orgId, b.email],
        );
        let id = existing[0]?.id;
        if (existing[0] && Number(existing[0].is_member)) fail(409, 'DUPLICATE', 'A user with this email already exists', { fields: { email: 'Already exists' } });
        if (!id) {
          id = newId();
          created = true;
          // The real flow emails an invite link so the employee sets their own password; until then the
          // account has an unguessable random password. In non-production (exposeDevOtp) we instead use the
          // well-known demo password so testers can sign in as invited employees, mirroring the mock backend.
          const password = config.exposeDevOtp ? DEV_PASSWORD : randomToken();
          await tx.query(
            `INSERT INTO users (id, email, password_hash, display_name, phone, status, preferred_timezone, avatar_color, onboarded, default_organization_id)
             VALUES (UUID_TO_BIN(?), ?, ?, ?, ?, 'ACTIVE', ?, ?, 1, UUID_TO_BIN(?))`,
            [id, b.email, await hashSecret(password), b.name, b.phone, req.auth.orgRow?.timezone ?? 'UTC', AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)], orgId],
          );
        }
        // Existing users (e.g. individuals) keep their profile and password; they just join this org.
        if (b.dateOfBirth) await tx.query('UPDATE users SET date_of_birth = ? WHERE id = UUID_TO_BIN(?)', [b.dateOfBirth, id]);
        await addMember(tx, {
          orgId, userId: id, roleId: role.id, memberType: MEMBER_TYPE[role.base_role] ?? 'EMPLOYEE', departmentId: b.departmentId, managerId: b.managerId, designationId: b.designationId,
          joinedOn: b.joinedOn ?? orgToday(req),
        });
        return id;
      });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') fail(409, 'DUPLICATE', 'A user with this email already exists', { fields: { email: 'Already exists' } });
      throw error;
    }
    if (created) {
      // Admins never set passwords: the welcome email tells the employee to set one via "Forgot password"
      // (outside production the account uses the demo password instead, and the email says so).
      mailer?.notify('welcomeEmployee', b.email, {
        name: b.name,
        email: b.email,
        organizationName: req.auth.organization?.name,
        invitedBy: req.auth.user?.name,
        temporaryPassword: config.exposeDevOtp ? DEV_PASSWORD : undefined,
      });
    }
    return loadEmployee(orgId, userId);
  });

  app.patch('/employees/:id', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const { id } = req.params;
    if (!isUuid(id) || !(await isOrgMember(db, orgId, id))) notFound('Employee');
    const b = parse(updateEmployeeSchema, req.body);
    assertPersonDates(b, orgToday(req));
    if (id === req.auth.userId && b.active === false) fail(422, 'VALIDATION_FAILED', 'You cannot deactivate yourself');

    await db.transaction(async (tx) => {
      let role;
      if (b.roleId) {
        role = await findRole(tx, orgId, b.roleId);
        if (!role) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { roleId: 'Unknown role' } });
      }
      if (b.departmentId && !(await isOrgCategory(tx, orgId, b.departmentId))) fail(422, 'VALIDATION_FAILED', 'Unknown department', { fields: { departmentId: 'Unknown department' } });
      if (b.designationId && !(await isOrgDesignation(tx, orgId, b.designationId))) fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { designationId: 'Unknown post' } });
      if (b.managerId) {
        if (b.managerId === id) fail(422, 'VALIDATION_FAILED', 'An employee cannot be their own manager', { fields: { managerId: 'Pick someone else' } });
        if (!(await isOrgMember(tx, orgId, b.managerId))) fail(422, 'VALIDATION_FAILED', 'Unknown manager', { fields: { managerId: 'Unknown manager' } });
      }

      const userSets = [];
      const userParams = [];
      if (b.name !== undefined) userSets.push('display_name = ?') && userParams.push(b.name);
      if (b.phone !== undefined) userSets.push('phone = ?') && userParams.push(b.phone || null);
      if (b.dateOfBirth !== undefined) userSets.push('date_of_birth = ?') && userParams.push(b.dateOfBirth || null);
      if (userSets.length) await tx.query(`UPDATE users SET ${userSets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...userParams, id]);

      const memberSets = [];
      const memberParams = [];
      if (b.departmentId !== undefined) memberSets.push('department_id = UUID_TO_BIN(?)') && memberParams.push(b.departmentId || null);
      if (b.managerId !== undefined) memberSets.push('manager_user_id = UUID_TO_BIN(?)') && memberParams.push(b.managerId || null);
      if (b.designationId !== undefined) memberSets.push('designation_id = UUID_TO_BIN(?)') && memberParams.push(b.designationId || null);
      if (b.active !== undefined) memberSets.push('is_active = ?') && memberParams.push(b.active ? 1 : 0);
      if (b.joinedOn !== undefined) memberSets.push('joined_on = ?') && memberParams.push(b.joinedOn || null);
      // Activating someone whose join request is pending or declined admits them (the admin chose to).
      if (b.active === true) memberSets.push("approval_status = 'APPROVED'");
      if (role) memberSets.push('member_type = ?') && memberParams.push(MEMBER_TYPE[role.base_role] ?? 'EMPLOYEE');
      if (memberSets.length) {
        await tx.query(`UPDATE organization_memberships SET ${memberSets.join(', ')} WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`, [...memberParams, orgId, id]);
      }
      if (role) {
        // One role per membership; permissions are resolved per request, so the change applies immediately.
        await tx.query('DELETE FROM membership_roles WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [orgId, id]);
        await tx.query('INSERT INTO membership_roles (organization_id, user_id, role_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?))', [orgId, id, role.id]);
      }
      if (b.active === false) {
        // Deactivation invalidates sessions: refresh tokens are revoked; access tokens fail loadContext (memberActive).
        await tx.query('UPDATE refresh_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND revoked_at IS NULL', [id, orgId]);
      }
    });
    return loadEmployee(orgId, id);
  });

  // ---------- birthdays & work anniversaries ----------
  app.get('/people/celebrations', auth, async (req) => {
    const orgId = req.auth.requireBusiness();
    if (!req.auth.can('employee.manage') && !req.auth.can('task.view_all')) forbidden('Missing permission: employee.manage or task.view_all');
    const raw = req.query?.days;
    const days = raw === undefined || raw === '' ? 30 : Number(raw);
    if (!Number.isInteger(days) || days < 1 || days > 366) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { days: 'Pick 1 to 366 days' } });
    return computeCelebrations(await loadCelebrationRows(db, orgId), orgToday(req), days);
  });

  // ---------- roles ----------
  app.get('/roles', auth, async (req) => {
    const orgId = business(req);
    const [rows] = await db.query(`${ROLE_SELECT} WHERE r.organization_id = UUID_TO_BIN(?) ORDER BY r.is_system DESC, FIELD(r.base_role, 'admin', 'manager', 'employee'), r.name`, [orgId]);
    return rows.map(mapRole);
  });

  app.post('/roles', auth, async (req) => {
    const orgId = business(req, 'role.manage');
    const b = parse(roleSchema, req.body);
    const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'role';
    const id = await db.transaction((tx) =>
      createRole(tx, orgId, { code: `${slug}-${newId().slice(0, 8)}`, name: b.name, description: b.description, baseRole: b.baseRole, permissions: b.permissions, system: false }),
    );
    return mapRole(await findRole(db, orgId, id));
  });

  app.patch('/roles/:id', auth, async (req) => {
    const orgId = business(req, 'role.manage');
    const { id } = req.params;
    const role = await findRole(db, orgId, id);
    if (!role) notFound('Role');
    if (role.is_system && role.base_role === 'admin') fail(422, 'VALIDATION_FAILED', 'The Administrator role cannot be edited');
    const b = parse(rolePatchSchema, req.body);
    await db.transaction(async (tx) => {
      const sets = [];
      const params = [];
      if (b.name !== undefined) sets.push('name = ?') && params.push(b.name);
      if (b.description !== undefined) sets.push('description = ?') && params.push(b.description || null);
      if (b.baseRole !== undefined) sets.push('base_role = ?') && params.push(b.baseRole);
      if (sets.length) await tx.query(`UPDATE roles SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`, [...params, id, orgId]);
      // Members pick up the new permissions on their next request (permissions are resolved per request).
      if (b.permissions) await setRolePermissions(tx, id, b.permissions);
    });
    return mapRole(await findRole(db, orgId, id));
  });

  app.delete('/roles/:id', auth, async (req) => {
    const orgId = business(req, 'role.manage');
    const { id } = req.params;
    await db.transaction(async (tx) => {
      const role = await findRole(tx, orgId, id);
      if (!role) notFound('Role');
      if (role.is_system) fail(422, 'VALIDATION_FAILED', 'System roles cannot be deleted');
      const [members] = await tx.query('SELECT 1 FROM membership_roles WHERE role_id = UUID_TO_BIN(?) LIMIT 1', [id]);
      if (members.length) fail(409, 'DUPLICATE', 'Reassign members before deleting this role');
      await tx.query('DELETE FROM roles WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    });
    return { ok: true };
  });

  // ---------- teams ----------
  async function loadTeam(q, orgId, id) {
    if (!isUuid(id)) return undefined;
    const [rows] = await q.query(`${TEAM_SELECT} WHERE t.id = UUID_TO_BIN(?) AND t.organization_id = UUID_TO_BIN(?)`, [id, orgId]);
    return rows[0] ? mapTeam(rows[0]) : undefined;
  }
  async function replaceMembers(tx, teamId, memberIds) {
    await tx.query('DELETE FROM team_members WHERE team_id = UUID_TO_BIN(?)', [teamId]);
    for (const userId of memberIds) await tx.query('INSERT INTO team_members (team_id, user_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?))', [teamId, userId]);
  }

  app.get('/teams', auth, async (req) => {
    const orgId = business(req);
    const [rows] = await db.query(`${TEAM_SELECT} WHERE t.organization_id = UUID_TO_BIN(?) ORDER BY t.name`, [orgId]);
    return rows.map(mapTeam);
  });

  app.post('/teams', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const b = parse(teamSchema, req.body);
    const id = newId();
    await db.transaction(async (tx) => {
      const members = await assertMembers(tx, orgId, b.memberIds);
      await tx.query('INSERT INTO teams (id, organization_id, name) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?)', [id, orgId, b.name]);
      await replaceMembers(tx, id, members);
    });
    return loadTeam(db, orgId, id);
  });

  app.patch('/teams/:id', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const { id } = req.params;
    if (!(await loadTeam(db, orgId, id))) notFound('Team');
    const b = parse(teamPatchSchema, req.body);
    await db.transaction(async (tx) => {
      if (b.name !== undefined) await tx.query('UPDATE teams SET name = ? WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [b.name, id, orgId]);
      if (b.memberIds) await replaceMembers(tx, id, await assertMembers(tx, orgId, b.memberIds));
    });
    return loadTeam(db, orgId, id);
  });

  app.delete('/teams/:id', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const { id } = req.params;
    if (!(await loadTeam(db, orgId, id))) notFound('Team');
    // team_members rows cascade. tasks.team_id has no FK and is left as-is (same as the mock).
    await db.query('DELETE FROM teams WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    return { ok: true };
  });
}
