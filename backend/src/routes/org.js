// Organisation profile/branding (doc 04 §13) and task categories (§14).
import { z } from 'zod';
import { CATEGORY_COLUMNS, mapCategory, mapOrganization, ORG_COLUMNS } from '../domain/mappers.js';
import { fail, forbidden, notFound, parse } from '../http/errors.js';
import { isUuid, json, newId } from '../lib/ids.js';

const HEX = /^#[0-9a-f]{6}$/i;
const HEX_MSG = 'Use a hex colour like #4f46e5';
const LOGO_MAX = 300 * 1024;
const BRANDING_KEYS = ['branding', 'whitelist'];
const ORG_KEYS = ['name', 'industry', 'timezone', 'carryForward', 'currency'];
const CATEGORY_KEYS = ['name', 'type', 'prefix', 'color', 'active'];
const CATEGORY_FROM = 'task_categories c JOIN organizations o ON o.id = c.organization_id';

const isTimezone = (tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const orgSchema = z.object({
  name: z.string({ invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(180, 'Use at most 180 characters').optional(),
  industry: z.string().trim().max(120, 'Use at most 120 characters').nullish(),
  timezone: z.string().trim().refine(isTimezone, 'Unknown timezone').optional(),
  // ISO 4217 code used as the default for expenses.
  currency: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.string({ invalid_type_error: 'Use a 3-letter currency code like INR' }).regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code like INR'),
  ).optional(),
  branding: z
    .object({
      appName: z.string().trim().min(1, 'App name is required').max(80, 'Use at most 80 characters').optional(),
      primaryColor: z.string().trim().regex(HEX, HEX_MSG).optional(),
      // Empty string (or null) removes the logo.
      logoDataUrl: z
        .string()
        .max(LOGO_MAX, 'Logo must be 300 KB or smaller')
        .refine((v) => v === '' || v.startsWith('data:image/'), 'Logo must be an image')
        .nullish(),
    })
    .optional(),
  whitelist: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(64).optional(),
        name: z.string({ required_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Use at most 120 characters'),
        identifier: z.string({ required_error: 'Identifier is required' }).trim().min(1, 'Identifier is required').max(255, 'Use at most 255 characters'),
        enabled: z.boolean().default(true),
      }),
    )
    .max(200, 'Too many entries')
    .optional(),
  carryForward: z
    .object({
      enabled: z.boolean().optional(),
      period: z.enum(['daily', 'weekly'], { errorMap: () => ({ message: 'Period must be daily or weekly' }) }).optional(),
      agingThreshold: z.number({ invalid_type_error: 'Enter a number from 1 to 10' }).int('Enter a whole number').min(1, 'Enter a number from 1 to 10').max(10, 'Enter a number from 1 to 10').optional(),
    })
    .optional(),
});

const categorySchema = z.object({
  name: z.string({ required_error: 'Name is required', invalid_type_error: 'Name is required' }).trim().min(1, 'Name is required').max(100, 'Use at most 100 characters'),
  type: z.enum(['department', 'project', 'client'], { errorMap: () => ({ message: 'Type must be department, project or client' }) }).default('department'),
  prefix: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.string({ required_error: 'Prefix must be 2–5 letters', invalid_type_error: 'Prefix must be 2–5 letters' }).regex(/^[A-Z]{2,5}$/, 'Prefix must be 2–5 letters'),
  ),
  color: z.string({ invalid_type_error: HEX_MSG }).trim().regex(HEX, HEX_MSG).default('#4f46e5'),
  active: z.boolean({ invalid_type_error: 'Must be true or false' }).default(true),
  nextSequence: z.number({ invalid_type_error: 'Enter a number' }).int('Enter a whole number').min(1, 'Must be 1 or more').max(99999999, 'Too large').nullish(),
});

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj && Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined).map((k) => [k, obj[k]]));

export default async function orgRoutes(app, { db }) {
  const auth = { preHandler: app.authenticate };
  const need = (req, perm) => {
    if (!req.auth.can(perm)) forbidden(`Missing permission: ${perm}`);
  };

  async function loadOrg(q, orgId) {
    const [rows] = await q.query(`SELECT ${ORG_COLUMNS} FROM organizations WHERE id = UUID_TO_BIN(?)`, [orgId]);
    return rows[0];
  }

  // ---------- organisation ----------
  app.get('/org', auth, async (req) => {
    const orgId = req.auth.requireBusiness();
    return mapOrganization(await loadOrg(db, orgId));
  });

  app.patch('/org', auth, async (req) => {
    const orgId = req.auth.requireBusiness();
    const raw = req.body && typeof req.body === 'object' ? req.body : {};
    const touchesBranding = BRANDING_KEYS.some((k) => raw[k] !== undefined);
    const touchesOrg = ORG_KEYS.some((k) => raw[k] !== undefined);
    // Branding/whitelist need branding.manage, profile fields need org.manage; a mixed body needs both.
    if (touchesBranding) need(req, 'branding.manage');
    if (touchesOrg || !touchesBranding) need(req, 'org.manage');
    const b = parse(orgSchema, raw);

    await db.transaction(async (tx) => {
      const [rows] = await tx.query('SELECT branding, carry_forward FROM organizations WHERE id = UUID_TO_BIN(?) FOR UPDATE', [orgId]);
      if (!rows[0]) notFound('Organisation');
      const sets = [];
      const params = [];
      const set = (col, value) => {
        sets.push(`${col} = ?`);
        params.push(value);
      };
      if (b.name !== undefined) set('name', b.name);
      if (b.industry !== undefined) set('industry', b.industry || null);
      if (b.timezone !== undefined) set('timezone', b.timezone);
      if (b.currency !== undefined) set('currency', b.currency);
      if (b.branding) {
        const branding = { ...json(rows[0].branding, {}) };
        if (b.branding.appName !== undefined) branding.appName = b.branding.appName;
        if (b.branding.primaryColor !== undefined) branding.primaryColor = b.branding.primaryColor.toLowerCase();
        if (b.branding.logoDataUrl !== undefined) {
          if (b.branding.logoDataUrl) branding.logoDataUrl = b.branding.logoDataUrl;
          else delete branding.logoDataUrl;
        }
        set('branding', JSON.stringify(branding));
      }
      if (b.whitelist) {
        set('whitelist', JSON.stringify(b.whitelist.map((w) => ({ id: w.id || `wl_${newId().slice(0, 8)}`, name: w.name, identifier: w.identifier, enabled: w.enabled }))));
      }
      if (b.carryForward) {
        const current = json(rows[0].carry_forward, { enabled: true, period: 'daily', agingThreshold: 3 });
        const next = { enabled: current.enabled ?? true, period: current.period ?? 'daily', agingThreshold: current.agingThreshold ?? 3 };
        for (const k of ['enabled', 'period', 'agingThreshold']) if (b.carryForward[k] !== undefined) next[k] = b.carryForward[k];
        set('carry_forward', JSON.stringify(next));
      }
      if (sets.length) await tx.query(`UPDATE organizations SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, orgId]);
    });
    return mapOrganization(await loadOrg(db, orgId));
  });

  // ---------- categories ----------
  /** Business accounts need category.manage; individuals manage their own workspace freely. */
  const requireCategoryManage = (req) => {
    const orgId = req.auth.requireOrg();
    if (req.auth.accountType === 'business') need(req, 'category.manage');
    return orgId;
  };

  async function loadCategory(q, orgId, id, lock = false) {
    if (!isUuid(id)) return undefined;
    const [rows] = await q.query(
      `SELECT ${CATEGORY_COLUMNS} FROM ${CATEGORY_FROM} WHERE c.id = UUID_TO_BIN(?) AND c.organization_id = UUID_TO_BIN(?)${lock ? ' FOR UPDATE' : ''}`,
      [id, orgId],
    );
    return rows[0];
  }

  async function assertPrefixFree(q, orgId, prefix, excludeId) {
    const [rows] = await q.query(
      'SELECT 1 FROM task_categories WHERE organization_id = UUID_TO_BIN(?) AND code = ? AND id <> UUID_TO_BIN(?) LIMIT 1',
      [orgId, prefix, excludeId ?? '00000000-0000-0000-0000-000000000000'],
    );
    if (rows.length) fail(409, 'DUPLICATE', `Prefix ${prefix} is already used`, { fields: { prefix: 'Already used' } });
  }

  /** Refuses a sequence that would hand out a task number already in use (existing numbers are never renumbered). */
  async function assertSequenceFree(q, orgId, prefix, from) {
    const [rows] = await q.query(
      `SELECT task_number FROM tasks WHERE organization_id = UUID_TO_BIN(?) AND task_number LIKE CONCAT(?, '-%')
          AND CAST(SUBSTRING(task_number, ?) AS UNSIGNED) >= ? LIMIT 1`,
      [orgId, prefix, prefix.length + 2, from],
    );
    if (rows.length) fail(409, 'DUPLICATE', `Task number ${rows[0].task_number} already exists; pick a higher starting number`, { fields: { nextSequence: 'Already used' } });
  }

  const dupPrefix = (error, prefix) => {
    if (error?.code === 'ER_DUP_ENTRY') fail(409, 'DUPLICATE', `Prefix ${prefix} is already used`, { fields: { prefix: 'Already used' } });
    throw error;
  };

  app.get('/categories', auth, async (req) => {
    const orgId = req.auth.requireOrg();
    const [rows] = await db.query(`SELECT ${CATEGORY_COLUMNS} FROM ${CATEGORY_FROM} WHERE c.organization_id = UUID_TO_BIN(?) ORDER BY c.name`, [orgId]);
    return rows.map(mapCategory);
  });

  app.post('/categories', auth, async (req) => {
    const orgId = requireCategoryManage(req);
    const b = parse(categorySchema, pick(req.body, [...CATEGORY_KEYS, 'nextSequence']));
    const id = newId();
    const nextSequence = b.nextSequence ?? 1;
    await db
      .transaction(async (tx) => {
        await assertPrefixFree(tx, orgId, b.prefix);
        await assertSequenceFree(tx, orgId, b.prefix, nextSequence);
        await tx.query(
          `INSERT INTO task_categories (id, organization_id, name, category_type, code, color, next_sequence, is_active)
           VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?)`,
          [id, orgId, b.name, b.type, b.prefix, b.color.toLowerCase(), nextSequence, b.active ? 1 : 0],
        );
      })
      .catch((e) => dupPrefix(e, b.prefix));
    return mapCategory(await loadCategory(db, orgId, id));
  });

  app.patch('/categories/:id', auth, async (req) => {
    const orgId = requireCategoryManage(req);
    const { id } = req.params;
    let prefix;
    await db
      .transaction(async (tx) => {
        const row = await loadCategory(tx, orgId, id, true);
        if (!row) notFound('Category');
        const existing = mapCategory(row);
        // Partial body merged over the stored category, then fully re-validated (whitelisted keys only).
        const merged = { name: existing.name, type: existing.type, prefix: existing.prefix, color: existing.color, active: existing.active, ...pick(req.body, [...CATEGORY_KEYS, 'nextSequence']) };
        const b = parse(categorySchema, merged);
        prefix = b.prefix;
        if (b.prefix !== existing.prefix) await assertPrefixFree(tx, orgId, b.prefix, id);
        const resetSequence = b.nextSequence != null && b.nextSequence !== existing.nextSequence;
        if (resetSequence || b.prefix !== existing.prefix) await assertSequenceFree(tx, orgId, b.prefix, b.nextSequence ?? existing.nextSequence);
        await tx.query(
          `UPDATE task_categories SET name = ?, category_type = ?, code = ?, color = ?, is_active = ?, next_sequence = ?
            WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`,
          [b.name, b.type, b.prefix, b.color.toLowerCase(), b.active ? 1 : 0, resetSequence ? b.nextSequence : existing.nextSequence, id, orgId],
        );
      })
      .catch((e) => dupPrefix(e, prefix));
    return mapCategory(await loadCategory(db, orgId, id));
  });

  app.delete('/categories/:id', auth, async (req) => {
    const orgId = requireCategoryManage(req);
    const { id } = req.params;
    await db.transaction(async (tx) => {
      if (!(await loadCategory(tx, orgId, id, true))) notFound('Category');
      const [used] = await tx.query('SELECT 1 FROM tasks WHERE category_id = UUID_TO_BIN(?) LIMIT 1', [id]);
      if (used.length) fail(409, 'DUPLICATE', 'Category has tasks. Deactivate it instead.');
      // Department assignments have no FK; clear them so members don't point at a deleted category.
      await tx.query('UPDATE organization_memberships SET department_id = NULL WHERE organization_id = UUID_TO_BIN(?) AND department_id = UUID_TO_BIN(?)', [orgId, id]);
      await tx.query('DELETE FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [id, orgId]);
    });
    return { ok: true };
  });
}
