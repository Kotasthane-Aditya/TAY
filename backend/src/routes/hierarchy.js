// Organisation hierarchy (posts), the company join link and the join-request approval queue.
// Public: GET/POST /join/:token. Everything else is business-only and scoped to the caller's organisation.
import { z } from 'zod';
import { verifySecret } from '../auth/service.js';
import {
  ADMIN_PERMISSIONS,
  MAX_DESIGNATION_NAME,
  createDesignation,
  createInvite,
  currentInvite,
  descendantsOf,
  designationRows,
  ensureInvite,
  inviteByToken,
  inviteDefaultRole,
  listDesignations,
  mapInvite,
  nameKey,
  normalizeName,
  notifyJoin,
  systemRoleId,
} from '../domain/hierarchy.js';
import { addMember } from '../domain/provision.js';
import { notify } from '../domain/activity.js';
import { listOrgUsers } from '../domain/users.js';
import { fail, forbidden, notFound, parse, validate } from '../http/errors.js';
import { sessionTools } from '../http/session.js';
import { routeLimits } from '../http/rateLimit.js';
import { dateOfBirthIssue, joinedOnIssue, todayIn } from '../lib/dates.js';
import { isUuid, iso, json } from '../lib/ids.js';
import { passwordIssue, saveUnverifiedUser } from './auth.js';

const INVALID_LINK = 'This join link is invalid or has been disabled';
const MEMBER_TYPE = { admin: 'ADMIN', manager: 'EMPLOYEE', employee: 'EMPLOYEE' };
const CYCLE = 'A post cannot report to itself or one of its own sub-posts';

const optionalId = z.string().trim().nullish().transform((v) => v || null);
const postName = z
  .string({ required_error: 'Name is required', invalid_type_error: 'Name is required' })
  .transform(normalizeName)
  .pipe(z.string().min(1, 'Name is required').max(MAX_DESIGNATION_NAME, `Use at most ${MAX_DESIGNATION_NAME} characters`));
const sortOrder = z.number({ invalid_type_error: 'Must be a number' }).int('Must be a whole number').min(0).max(1_000_000);

const joinSchema = z.object({
  name: z.string().trim().max(160, 'Use at most 160 characters').optional(),
  email: z.string().trim().toLowerCase().max(254, 'Enter a valid email').optional(),
  phone: z.string().trim().max(40, 'Use at most 40 characters').nullish().transform((v) => v || null),
  password: z.string().max(200).optional(),
  designationId: optionalId,
  newDesignation: z
    .object({
      name: z
        .string({ required_error: 'Enter the post name', invalid_type_error: 'Enter the post name' })
        .transform(normalizeName)
        .pipe(z.string().min(1, 'Enter the post name').max(MAX_DESIGNATION_NAME, `Use at most ${MAX_DESIGNATION_NAME} characters`)),
      parentId: optionalId,
    })
    .nullish(),
  departmentId: optionalId,
  dateOfBirth: optionalId,
  joinedOn: optionalId,
});

const createSchema = z.object({ name: postName, parentId: optionalId, accessRoleId: optionalId, sortOrder: sortOrder.optional() });
const patchSchema = z.object({
  name: postName.optional(),
  parentId: z.string().trim().nullish(),
  accessRoleId: z.string().trim().nullish(),
  sortOrder: sortOrder.optional(),
  status: z.literal('active', { errorMap: () => ({ message: "Status can only be set to 'active'" }) }).optional(),
});
const inviteSchema = z.object({
  enabled: z.boolean({ invalid_type_error: 'Must be true or false' }).optional(),
  requiresApproval: z.boolean({ invalid_type_error: 'Must be true or false' }).optional(),
  allowNewDesignations: z.boolean({ invalid_type_error: 'Must be true or false' }).optional(),
  defaultAccessRoleId: z.string().trim().min(1, 'Pick a role').optional(),
});
const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject'], { errorMap: () => ({ message: 'Decision must be approve or reject' }) }),
  accessRoleId: optionalId,
  designationId: optionalId,
  managerId: optionalId,
  departmentId: optionalId,
  note: z.string().trim().max(500, 'Use at most 500 characters').nullish(),
});

export default async function hierarchyRoutes(app, { db, config, cipher, mailer }) {
  const { issueSession, createOtp, assertEmailDelivery } = sessionTools(app, { db, config, mailer });
  const limits = routeLimits(config);
  const auth = { preHandler: app.authenticate };
  /** Business account first, then any-of the permissions. */
  const business = (req, ...perms) => {
    const orgId = req.auth.requireBusiness();
    if (perms.length && !perms.some((p) => req.auth.can(p))) forbidden(`Missing permission: ${perms.join(' or ')}`);
    return orgId;
  };

  // ---------- shared lookups ----------
  async function findDesignation(q, orgId, id, { activeOnly = false } = {}) {
    if (!isUuid(id)) return undefined;
    const [rows] = await q.query(
      `SELECT BIN_TO_UUID(id) id, name, BIN_TO_UUID(parent_id) parent_id, BIN_TO_UUID(access_role_id) access_role_id, status
         FROM designations WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) ${activeOnly ? "AND status = 'ACTIVE'" : ''}`,
      [id, orgId],
    );
    return rows[0];
  }
  async function findRole(q, orgId, id) {
    if (!isUuid(id)) return undefined;
    const [rows] = await q.query(
      `SELECT BIN_TO_UUID(r.id) id, r.base_role,
         (SELECT GROUP_CONCAT(p.code) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = r.id) permission_codes
         FROM roles r WHERE r.id = UUID_TO_BIN(?) AND r.organization_id = UUID_TO_BIN(?)`,
      [id, orgId],
    );
    return rows[0];
  }
  async function isDepartment(q, orgId, id) {
    if (!isUuid(id)) return false;
    const [rows] = await q.query("SELECT 1 FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND category_type = 'department'", [id, orgId]);
    return rows.length > 0;
  }
  async function isOrgCategory(q, orgId, id) {
    if (!isUuid(id)) return false;
    const [rows] = await q.query('SELECT 1 FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    return rows.length > 0;
  }
  async function isActiveMember(q, orgId, userId) {
    if (!isUuid(userId)) return false;
    const [rows] = await q.query('SELECT 1 FROM organization_memberships WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?) AND is_active = 1', [orgId, userId]);
    return rows.length > 0;
  }
  async function assertUniqueName(q, orgId, name, exceptId = null) {
    const [rows] = await q.query('SELECT BIN_TO_UUID(id) id FROM designations WHERE organization_id = UUID_TO_BIN(?) AND name_key = ?', [orgId, nameKey(name)]);
    if (rows[0] && rows[0].id !== exceptId) fail(409, 'DUPLICATE', 'A post with this name already exists', { fields: { name: 'A post with this name already exists' } });
  }
  async function designationById(orgId, id) {
    return (await listDesignations(db, orgId)).find((d) => d.id === id);
  }
  async function setMembershipRole(q, orgId, userId, roleId) {
    await q.query('DELETE FROM membership_roles WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [orgId, userId]);
    await q.query('INSERT INTO membership_roles (organization_id, user_id, role_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?))', [orgId, userId, roleId]);
  }

  // ---------- public join link ----------
  app.get('/join/:token', async (req) => {
    const invite = await inviteByToken(db, req.params.token);
    if (!invite) fail(404, 'NOT_FOUND', INVALID_LINK);
    const branding = json(invite.branding, {});
    const designations = (await listDesignations(db, invite.org_id, { activeOnly: true })).map((d) => ({ id: d.id, name: d.name, parentId: d.parentId, level: d.level }));
    const [departments] = await db.query(
      "SELECT BIN_TO_UUID(id) id, name FROM task_categories WHERE organization_id = UUID_TO_BIN(?) AND category_type = 'department' AND is_active = 1 ORDER BY name",
      [invite.org_id],
    );
    return {
      organization: {
        name: invite.org_name,
        appName: branding.appName || invite.org_name,
        primaryColor: branding.primaryColor || '#4f46e5',
        ...(branding.logoDataUrl ? { logoDataUrl: branding.logoDataUrl } : {}),
      },
      designations,
      departments: departments.map((d) => ({ id: d.id, name: d.name })),
      requiresApproval: !!invite.requires_approval,
      allowNewDesignations: !!invite.allow_new_designations,
    };
  });

  /** Existing post (must be ACTIVE) or a new one: reuses a same-named post, else creates it PENDING_REVIEW. */
  async function resolveJoinDesignation(tx, invite, b, userId) {
    const orgId = invite.org_id;
    if (b.designationId) {
      const d = await findDesignation(tx, orgId, b.designationId, { activeOnly: true });
      if (!d) fail(422, 'VALIDATION_FAILED', 'Pick a post from the list', { fields: { designationId: 'Pick a post from the list' } });
      return d;
    }
    const name = b.newDesignation.name;
    const lookup = async () => (await tx.query('SELECT BIN_TO_UUID(id) id, name, status FROM designations WHERE organization_id = UUID_TO_BIN(?) AND name_key = ?', [orgId, nameKey(name)]))[0][0];
    const existing = await lookup();
    if (existing) return existing;
    if (!invite.allow_new_designations) {
      fail(422, 'VALIDATION_FAILED', 'This company does not allow adding new posts', { fields: { 'newDesignation.name': 'Pick your post from the list' } });
    }
    const parentId = b.newDesignation.parentId;
    if (parentId && !(await findDesignation(tx, orgId, parentId, { activeOnly: true }))) {
      fail(422, 'VALIDATION_FAILED', 'Pick who this post reports to from the list', { fields: { 'newDesignation.parentId': 'Pick a post from the list' } });
    }
    try {
      const id = await createDesignation(tx, orgId, { name, parentId, status: 'PENDING_REVIEW', createdBy: userId });
      return { id, name, status: 'PENDING_REVIEW' };
    } catch (error) {
      // Someone added the same post a moment ago.
      if (error?.code === 'ER_DUP_ENTRY') return lookup();
      throw error;
    }
  }

  app.post('/join/:token', limits.sensitive, async (req) => {
    const invite = await inviteByToken(db, req.params.token);
    if (!invite) fail(404, 'NOT_FOUND', INVALID_LINK);
    const orgId = invite.org_id;
    const b = parse(joinSchema, req.body);
    if (!b.designationId && !b.newDesignation) validate({ designationId: 'Pick your post or add a new one' });
    if (b.designationId && b.newDesignation) validate({ designationId: 'Pick an existing post or add a new one, not both' });
    const orgToday = todayIn(invite.org_timezone || config.defaultTimezone || 'UTC');
    validate({
      dateOfBirth: b.dateOfBirth && dateOfBirthIssue(b.dateOfBirth, orgToday),
      joinedOn: b.joinedOn && joinedOnIssue(b.joinedOn, orgToday),
    });

    // Who is joining: the signed-in caller, an existing account (password), or a new account (OTP).
    let mode = null;
    let user = null;
    if (req.headers.authorization) {
      try {
        const claims = await req.jwtVerify();
        const [rows] = await db.query("SELECT BIN_TO_UUID(id) id, display_name, email FROM users WHERE id = UUID_TO_BIN(?) AND status = 'ACTIVE'", [claims.sub]);
        if (rows[0]) [mode, user] = ['caller', rows[0]];
      } catch {
        // Invalid or expired token: treat as an anonymous join.
      }
    }
    if (!mode) {
      const emailOk = z.string().email().safeParse(b.email ?? '').success;
      validate({ email: !emailOk && 'Enter a valid email', password: !b.password && 'Password is required' });
      const [rows] = await db.query('SELECT BIN_TO_UUID(id) id, display_name, email, password_hash, status FROM users WHERE email = ?', [b.email]);
      const existing = rows[0];
      if (existing?.status === 'ACTIVE') {
        if (!(await verifySecret(existing.password_hash, b.password))) {
          fail(401, 'UNAUTHENTICATED', 'Incorrect password for this account', { fields: { password: 'Incorrect password for this account' } });
        }
        [mode, user] = ['existing', existing];
      } else if (existing?.status === 'LOCKED') {
        fail(403, 'FORBIDDEN', 'This account is locked. Contact support.');
      } else {
        // New email, or an unverified sign-up being retried.
        validate({ name: !b.name && 'Name is required', password: passwordIssue(b.password) });
        [mode, user] = ['new', existing ? { id: existing.id } : null];
      }
    }
    // New accounts must verify their email: fail before writing anything when no email can be sent.
    if (mode === 'new') assertEmailDelivery();

    const requiresApproval = !!invite.requires_approval;
    const outcome = await db.transaction(async (tx) => {
      // Lock the invite row: serialises concurrent joins and catches a link revoked meanwhile.
      const [locked] = await tx.query('SELECT uses FROM organization_invites WHERE id = UUID_TO_BIN(?) AND revoked_at IS NULL AND enabled = 1 FOR UPDATE', [invite.id]);
      if (!locked[0]) fail(404, 'NOT_FOUND', INVALID_LINK);

      let userId = user?.id ?? null;
      if (mode === 'new') {
        userId = await saveUnverifiedUser(tx, config, { existingId: userId, name: b.name, email: b.email, phone: b.phone, password: b.password, defaultOrgId: orgId });
      }
      const name = mode === 'new' ? b.name : user.display_name;

      const [existingMembership] = await tx.query(
        'SELECT approval_status, joined_via_invite FROM organization_memberships WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?) FOR UPDATE',
        [orgId, userId],
      );
      const prior = existingMembership[0];
      // An unverified joiner retrying, or someone declined earlier asking again, replaces their request.
      const replace = prior && ((mode === 'new' && prior.joined_via_invite) || prior.approval_status === 'REJECTED');
      if (prior && !replace) {
        fail(409, 'DUPLICATE', prior.approval_status === 'PENDING' ? `Your request to join ${invite.org_name} is already waiting for approval` : `You are already a member of ${invite.org_name}`);
      }

      const designation = await resolveJoinDesignation(tx, invite, b, userId);
      if (b.departmentId && !(await isDepartment(tx, orgId, b.departmentId))) {
        fail(422, 'VALIDATION_FAILED', 'Pick a department from the list', { fields: { departmentId: 'Pick a department from the list' } });
      }

      // Never the post's mapped role: joiners pick their own post, so it is not trusted for access.
      const roleId = await inviteDefaultRole(tx, invite);
      const role = await findRole(tx, orgId, roleId);
      const memberType = MEMBER_TYPE[role?.base_role] ?? 'EMPLOYEE';
      const admitted = !requiresApproval;
      // New accounts stay inactive until the email is verified (POST /auth/otp/verify activates).
      const active = admitted && mode !== 'new';
      const approval = requiresApproval ? 'PENDING' : 'APPROVED';
      // Joining date: as given, else today when admitted straight away (approval sets it otherwise).
      const joinedOn = b.joinedOn ?? (admitted ? orgToday : null);
      if (b.dateOfBirth) await tx.query('UPDATE users SET date_of_birth = ? WHERE id = UUID_TO_BIN(?)', [b.dateOfBirth, userId]);
      if (replace) {
        await tx.query(
          `UPDATE organization_memberships SET designation_id = UUID_TO_BIN(?), department_id = UUID_TO_BIN(?), manager_user_id = NULL, member_type = ?, is_active = ?,
                  approval_status = ?, joined_via_invite = 1, decided_by = NULL, decided_at = NULL, joined_on = ?
            WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`,
          [designation.id, b.departmentId, memberType, active ? 1 : 0, approval, joinedOn, orgId, userId],
        );
        await setMembershipRole(tx, orgId, userId, roleId);
      } else {
        await addMember(tx, { orgId, userId, roleId, memberType, departmentId: b.departmentId, designationId: designation.id, active, approvalStatus: approval, joinedViaInvite: true, joinedOn });
      }
      await tx.query('UPDATE organization_invites SET uses = uses + 1 WHERE id = UUID_TO_BIN(?)', [invite.id]);

      if (mode !== 'new') {
        // Verified accounts: the request is real now. (New accounts notify admins after OTP verification.)
        await tx.query(
          `UPDATE users SET onboarded = 1 ${admitted ? ', default_organization_id = UUID_TO_BIN(?)' : ''} WHERE id = UUID_TO_BIN(?)`,
          admitted ? [orgId, userId] : [userId],
        );
        await notifyJoin(tx, { orgId, userId, name, postName: designation.name, admitted });
      }
      return { userId, admitted };
    });

    if (mode === 'new') return { kind: 'otp', ...(await createOtp(outcome.userId, b.email, 'VERIFY_EMAIL')) };
    if (outcome.admitted) return { kind: 'session', session: await issueSession(outcome.userId, orgId) };
    mailer?.notify('joinPending', user.email, { name: user.display_name, organizationName: invite.org_name });
    return { kind: 'pending', organizationName: invite.org_name };
  });

  // ---------- designations ----------
  app.get('/designations', auth, async (req) => listDesignations(db, business(req)));

  app.post('/designations', auth, async (req) => {
    const orgId = business(req, 'role.manage', 'employee.manage');
    const b = parse(createSchema, req.body);
    const id = await db.transaction(async (tx) => {
      if (b.parentId && !(await findDesignation(tx, orgId, b.parentId))) fail(422, 'VALIDATION_FAILED', 'Unknown parent post', { fields: { parentId: 'Unknown post' } });
      if (b.accessRoleId && !(await findRole(tx, orgId, b.accessRoleId))) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { accessRoleId: 'Unknown role' } });
      await assertUniqueName(tx, orgId, b.name);
      return createDesignation(tx, orgId, { name: b.name, parentId: b.parentId, accessRoleId: b.accessRoleId, sortOrder: b.sortOrder, createdBy: req.auth.userId });
    });
    return designationById(orgId, id);
  });

  app.patch('/designations/:id', auth, async (req) => {
    const orgId = business(req, 'role.manage', 'employee.manage');
    const { id } = req.params;
    if (!(await findDesignation(db, orgId, id))) notFound('Post');
    const b = parse(patchSchema, req.body);
    await db.transaction(async (tx) => {
      const sets = [];
      const params = [];
      if (b.name !== undefined) {
        await assertUniqueName(tx, orgId, b.name, id);
        sets.push('name = ?', 'name_key = ?');
        params.push(b.name, b.name.toLowerCase());
      }
      if (b.parentId !== undefined) {
        const parentId = b.parentId || null;
        if (parentId) {
          if (!(await findDesignation(tx, orgId, parentId))) fail(422, 'VALIDATION_FAILED', 'Unknown parent post', { fields: { parentId: 'Unknown post' } });
          const rows = await designationRows(tx, orgId);
          if (parentId === id || descendantsOf(rows, id).has(parentId)) fail(422, 'VALIDATION_FAILED', CYCLE, { fields: { parentId: CYCLE } });
        }
        sets.push('parent_id = UUID_TO_BIN(?)');
        params.push(parentId);
      }
      if (b.accessRoleId !== undefined) {
        const roleId = b.accessRoleId || null;
        if (roleId && !(await findRole(tx, orgId, roleId))) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { accessRoleId: 'Unknown role' } });
        sets.push('access_role_id = UUID_TO_BIN(?)');
        params.push(roleId);
      }
      if (b.sortOrder !== undefined) sets.push('sort_order = ?') && params.push(b.sortOrder);
      if (b.status === 'active') sets.push("status = 'ACTIVE'");
      if (sets.length) await tx.query(`UPDATE designations SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`, [...params, id, orgId]);
    });
    return designationById(orgId, id);
  });

  app.delete('/designations/:id', auth, async (req) => {
    const orgId = business(req, 'role.manage', 'employee.manage');
    const { id } = req.params;
    await db.transaction(async (tx) => {
      const d = await findDesignation(tx, orgId, id);
      if (!d) notFound('Post');
      const [[m]] = await tx.query("SELECT COUNT(*) n FROM organization_memberships WHERE designation_id = UUID_TO_BIN(?) AND approval_status <> 'REJECTED'", [id]);
      if (Number(m.n) > 0) fail(409, 'DUPLICATE', `${m.n} ${Number(m.n) === 1 ? 'person holds' : 'people hold'} this post. Merge it into another post instead.`);
      // Declined requests keep no post (FK sets NULL); sub-posts move up to the deleted post's parent.
      await tx.query('UPDATE designations SET parent_id = UUID_TO_BIN(?) WHERE parent_id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [d.parent_id, id, orgId]);
      await tx.query('DELETE FROM designations WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    });
    return { ok: true };
  });

  app.post('/designations/:id/merge', auth, async (req) => {
    const orgId = business(req, 'role.manage', 'employee.manage');
    const { id } = req.params;
    const b = parse(z.object({ targetId: z.string({ required_error: 'Pick the post to merge into', invalid_type_error: 'Pick the post to merge into' }).trim().min(1, 'Pick the post to merge into') }), req.body);
    await db.transaction(async (tx) => {
      const source = await findDesignation(tx, orgId, id);
      if (!source) notFound('Post');
      if (b.targetId === id) fail(422, 'VALIDATION_FAILED', 'Pick a different post to merge into', { fields: { targetId: 'Pick a different post' } });
      const target = await findDesignation(tx, orgId, b.targetId);
      if (!target) fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { targetId: 'Unknown post' } });
      // A target below the source first moves up to the source's place, so re-parenting cannot create a cycle.
      if (descendantsOf(await designationRows(tx, orgId), id).has(target.id)) {
        await tx.query('UPDATE designations SET parent_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [source.parent_id, target.id]);
      }
      await tx.query('UPDATE designations SET parent_id = UUID_TO_BIN(?) WHERE parent_id = UUID_TO_BIN(?) AND id <> UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [target.id, id, target.id, orgId]);
      await tx.query('UPDATE organization_memberships SET designation_id = UUID_TO_BIN(?) WHERE organization_id = UUID_TO_BIN(?) AND designation_id = UUID_TO_BIN(?)', [target.id, orgId, id]);
      await tx.query('DELETE FROM designations WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    });
    return designationById(orgId, b.targetId);
  });

  // ---------- join link settings ----------
  /**
   * The current link as the client sees it. The token is stored encrypted with FIELD_ENCRYPTION_KEY_BASE64; if it
   * can't be decrypted (e.g. the database was copied from an instance with another key) a fresh link with the same
   * settings is issued instead of failing. Orgs without a link (e.g. a SQL import, which skips invites) get one here.
   */
  async function inviteView(req, orgId) {
    const row = await ensureInvite(db, cipher, orgId, req.auth.userId);
    try {
      return await mapInvite(db, cipher, row);
    } catch {
      req.log.warn({ orgId }, 'join link token could not be decrypted (encryption key changed?); issuing a new link');
      await createInvite(db, cipher, orgId, {
        createdBy: req.auth.userId,
        defaultAccessRoleId: await inviteDefaultRole(db, row),
        requiresApproval: !!row.requires_approval,
        allowNewDesignations: !!row.allow_new_designations,
        enabled: !!row.enabled,
      });
      return mapInvite(db, cipher, await currentInvite(db, orgId));
    }
  }

  app.get('/org/invite', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    return inviteView(req, orgId);
  });

  app.patch('/org/invite', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const b = parse(inviteSchema, req.body);
    const invite = await ensureInvite(db, cipher, orgId, req.auth.userId);
    const sets = [];
    const params = [];
    if (b.defaultAccessRoleId !== undefined) {
      const role = await findRole(db, orgId, b.defaultAccessRoleId);
      if (!role) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { defaultAccessRoleId: 'Unknown role' } });
      const perms = (role.permission_codes ?? '').split(',');
      if (perms.some((p) => ADMIN_PERMISSIONS.includes(p))) {
        const message = 'Default access for joiners cannot include admin permissions';
        fail(422, 'VALIDATION_FAILED', message, { fields: { defaultAccessRoleId: message } });
      }
      sets.push('default_access_role_id = UUID_TO_BIN(?)') && params.push(role.id);
    }
    for (const [key, column] of [['enabled', 'enabled'], ['requiresApproval', 'requires_approval'], ['allowNewDesignations', 'allow_new_designations']]) {
      if (b[key] !== undefined) sets.push(`${column} = ?`) && params.push(b[key] ? 1 : 0);
    }
    if (sets.length) await db.query(`UPDATE organization_invites SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, invite.id]);
    return inviteView(req, orgId);
  });

  app.post('/org/invite/regenerate', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    await db.transaction(async (tx) => {
      const old = await ensureInvite(tx, cipher, orgId, req.auth.userId);
      // Same settings, new token; the old link stops working immediately and the use count restarts.
      await createInvite(tx, cipher, orgId, {
        createdBy: req.auth.userId,
        defaultAccessRoleId: await inviteDefaultRole(tx, old),
        requiresApproval: !!old.requires_approval,
        allowNewDesignations: !!old.allow_new_designations,
        enabled: !!old.enabled,
      });
    });
    return inviteView(req, orgId);
  });

  // ---------- join requests ----------
  app.get('/join-requests', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(u.id) user_id, u.display_name, u.email, u.phone, BIN_TO_UUID(m.designation_id) designation_id, d.name designation_name,
              d.status designation_status, BIN_TO_UUID(m.department_id) department_id, m.created_at
         FROM organization_memberships m JOIN users u ON u.id = m.user_id LEFT JOIN designations d ON d.id = m.designation_id
        WHERE m.organization_id = UUID_TO_BIN(?) AND m.approval_status = 'PENDING' AND u.status = 'ACTIVE'
        ORDER BY m.created_at DESC, u.display_name`,
      [orgId],
    );
    return rows.map((r) => ({
      userId: r.user_id,
      name: r.display_name,
      email: r.email,
      phone: r.phone ?? undefined,
      designationId: r.designation_id ?? undefined,
      designationName: r.designation_name ?? undefined,
      designationPending: r.designation_status === 'PENDING_REVIEW',
      departmentId: r.department_id ?? undefined,
      requestedAt: iso(r.created_at),
    }));
  });

  app.post('/join-requests/:userId/decision', auth, async (req) => {
    const orgId = business(req, 'employee.manage');
    const { userId } = req.params;
    if (!isUuid(userId)) notFound('Join request');
    const b = parse(decisionSchema, req.body);
    const orgName = req.auth.organization?.name ?? 'the organisation';
    const decided = await db.transaction(async (tx) => {
      const [rows] = await tx.query(
        `SELECT m.approval_status, BIN_TO_UUID(m.designation_id) designation_id FROM organization_memberships m JOIN users u ON u.id = m.user_id
          WHERE m.organization_id = UUID_TO_BIN(?) AND m.user_id = UUID_TO_BIN(?) AND u.status = 'ACTIVE' FOR UPDATE`,
        [orgId, userId],
      );
      const m = rows[0];
      if (!m) notFound('Join request');
      if (m.approval_status !== 'PENDING') fail(409, 'DUPLICATE', 'This request has already been decided');

      if (b.decision === 'reject') {
        await tx.query(
          `UPDATE organization_memberships SET approval_status = 'REJECTED', is_active = 0, decided_by = UUID_TO_BIN(?), decided_at = UTC_TIMESTAMP()
            WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`,
          [req.auth.userId, orgId, userId],
        );
        await notify(tx, {
          orgId, userIds: [userId], actorId: req.auth.userId, type: 'system', title: 'Join request declined',
          body: b.note ? `Your request to join ${orgName} was declined: ${b.note}` : `Your request to join ${orgName} was declined.`,
        });
        return 'rejected';
      }

      const designationId = b.designationId ?? m.designation_id;
      const designation = designationId ? await findDesignation(tx, orgId, designationId) : undefined;
      if (b.designationId && !designation) fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { designationId: 'Unknown post' } });
      if (b.departmentId && !(await isOrgCategory(tx, orgId, b.departmentId))) fail(422, 'VALIDATION_FAILED', 'Unknown department', { fields: { departmentId: 'Unknown department' } });
      if (b.managerId && (b.managerId === userId || !(await isActiveMember(tx, orgId, b.managerId)))) {
        fail(422, 'VALIDATION_FAILED', 'Unknown manager', { fields: { managerId: 'Pick an active member' } });
      }
      // Access: explicit choice, else the post's mapped role, else the link's default, else Employee.
      let roleId = b.accessRoleId;
      if (roleId && !(await findRole(tx, orgId, roleId))) fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { accessRoleId: 'Unknown role' } });
      roleId ??= designation?.access_role_id ?? null;
      if (!roleId) {
        const invite = await currentInvite(tx, orgId);
        roleId = invite ? await inviteDefaultRole(tx, invite) : await systemRoleId(tx, orgId, 'employee');
      }
      const role = await findRole(tx, orgId, roleId);

      const sets = ['is_active = 1', "approval_status = 'APPROVED'", 'member_type = ?', 'designation_id = UUID_TO_BIN(?)', 'decided_by = UUID_TO_BIN(?)', 'decided_at = UTC_TIMESTAMP()', 'joined_on = IFNULL(joined_on, ?)'];
      const params = [MEMBER_TYPE[role?.base_role] ?? 'EMPLOYEE', designation?.id ?? null, req.auth.userId, todayIn(req.auth.orgRow?.timezone || 'UTC')];
      if (b.departmentId) sets.push('department_id = UUID_TO_BIN(?)') && params.push(b.departmentId);
      if (b.managerId) sets.push('manager_user_id = UUID_TO_BIN(?)') && params.push(b.managerId);
      await tx.query(`UPDATE organization_memberships SET ${sets.join(', ')} WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`, [...params, orgId, userId]);
      await setMembershipRole(tx, orgId, userId, roleId);
      // Approving someone into a post they proposed endorses that post (the approval dialog says so).
      if (designation?.id) {
        await tx.query("UPDATE designations SET status = 'ACTIVE' WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND status = 'PENDING_REVIEW'", [designation.id, orgId]);
      }
      await tx.query('UPDATE users SET onboarded = 1, default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [orgId, userId]);
      await notify(tx, {
        orgId, userIds: [userId], actorId: req.auth.userId, type: 'system', link: '/app',
        title: `Welcome to ${orgName}`,
        body: b.note ? `Your request to join was approved: ${b.note}` : 'Your request to join was approved. You can now sign in.',
      });
      return 'approved';
    });
    const [[joiner]] = await db.query('SELECT display_name, email FROM users WHERE id = UUID_TO_BIN(?)', [userId]);
    if (joiner) {
      mailer?.notify(decided === 'approved' ? 'joinApproved' : 'joinDeclined', joiner.email, { name: joiner.display_name, organizationName: orgName, note: b.note || undefined });
    }
    return (await listOrgUsers(db, orgId, 'AND u.id = UUID_TO_BIN(?)', [userId], { includeRequests: true }))[0];
  });
}
