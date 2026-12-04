// Accounts: the expenses "rough book" (docs/04-API-SERVICE-CONTRACTS.md §10b) plus income (§10c).
// Anyone can log what they spent or received; scope=team (business + expense.view_all) is a read-only view of every
// member's entries. Entries can only be edited or deleted by their owner.
//
// One table, two mirrored APIs: /expenses (entry_type 'expense', unchanged for existing clients) and /income
// (entry_type 'income'). Income lives on its own URL prefix on purpose: an older server answers 404 instead of
// silently saving an income entry as an expense.
import { z } from 'zod';
import { EXPENSE_CATEGORIES } from '../ai/heuristic.js';
import { AiIntakeService } from '../ai/service.js';
import { visibilitySql } from '../domain/tasks.js';
import { asArray } from '../domain/taskCommands.js';
import { fail, forbidden, notFound, parse } from '../http/errors.js';
import { addDaysYmd, isYmd, todayIn } from '../lib/dates.js';
import { iso, isUuid, newId } from '../lib/ids.js';
import { isValidTimezone } from '../lib/timezone.js';

export const INCOME_CATEGORIES = ['salary', 'business', 'freelance', 'investment', 'refund', 'gift', 'other'];
const SOURCES = ['text', 'voice', 'form'];
const MAX_AMOUNT = 10_000_000;
const AMOUNT_MSG = 'Enter an amount greater than 0';

/** `entryType` is the real column once migration 007 is applied, otherwise every row is an expense. */
const expenseColumns = (hasType, hasOwnership) => `BIN_TO_UUID(e.id) id, BIN_TO_UUID(e.organization_id) org_id, BIN_TO_UUID(e.user_id) user_id, u.display_name user_name,
  e.amount, e.currency, e.category, e.description, DATE_FORMAT(e.spent_on, '%Y-%m-%d') spent_on, e.payment_method, e.merchant, e.source,
  BIN_TO_UUID(e.task_id) task_id, e.created_at, e.updated_at, o.account_type, ${hasType ? 'e.entry_type' : "'expense'"} entry_type, ${hasOwnership ? 'e.ownership' : 'NULL'} ownership`;
const EXPENSE_FROM = 'expenses e JOIN users u ON u.id = e.user_id JOIN organizations o ON o.id = e.organization_id';

const cents = (v) => Math.round(Number(v) * 100);
const money = (c) => Math.round(c) / 100;

/** Personal or organizational: the stored choice, else decided by the workspace (business -> organizational). */
export const ownershipOf = (row) => (row.ownership ? row.ownership.toLowerCase() : row.account_type === 'BUSINESS' ? 'organizational' : 'personal');

export function mapExpense(row) {
  const type = row.entry_type === 'income' ? 'income' : 'expense';
  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return {
    id: row.id,
    type,
    ownership: ownershipOf(row),
    orgId: row.account_type === 'BUSINESS' ? row.org_id : undefined,
    userId: row.user_id,
    userName: row.user_name ?? undefined,
    amount: Number(row.amount),
    currency: row.currency,
    category: categories.includes(row.category) ? row.category : 'other',
    description: row.description,
    spentOn: row.spent_on,
    paymentMethod: row.payment_method ?? undefined,
    merchant: row.merchant ?? undefined,
    source: row.source,
    taskId: row.task_id ?? undefined,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

const amountSchema = z
  .number({ required_error: AMOUNT_MSG, invalid_type_error: AMOUNT_MSG })
  .finite(AMOUNT_MSG)
  .gt(0, AMOUNT_MSG)
  .max(MAX_AMOUNT, 'Amount must be 1,00,00,000 or less')
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use at most 2 decimal places');
const currencySchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
  z.string({ invalid_type_error: 'Use a 3-letter currency code like INR' }).regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code like INR'),
);
const WORD = { expense: 'expense', income: 'income' };
const descriptionSchema = (type) =>
  z
    .string({ required_error: `Describe the ${WORD[type]}`, invalid_type_error: `Describe the ${WORD[type]}` })
    .trim()
    .min(1, `Describe the ${WORD[type]}`)
    .max(500, 'Use at most 500 characters');
const spentOnSchema = z.string({ required_error: 'Pick the date', invalid_type_error: 'Pick the date' }).trim().refine(isYmd, 'Use a valid date (YYYY-MM-DD)');
const ownershipSchema = z.enum(['personal', 'organizational'], { errorMap: () => ({ message: 'Choose personal or organizational' }) });
const optText = (max) => z.string().trim().max(max, `Use at most ${max} characters`).nullish().transform((v) => v || null);

export function schemasFor(type) {
  const categorySchema = z.enum(type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES, { errorMap: () => ({ message: 'Pick a category' }) });
  const base = {
    amount: amountSchema,
    currency: currencySchema.optional(),
    category: categorySchema,
    description: descriptionSchema(type),
    spentOn: spentOnSchema,
    paymentMethod: optText(40),
    merchant: optText(120),
  };
  const create = z.object({
    clientId: z.string({ required_error: 'clientId is required', invalid_type_error: 'clientId is required' }).trim().min(1, 'clientId is required').max(80, 'Use at most 80 characters'),
    ...base,
    ownership: ownershipSchema.optional(),
    source: z.enum(SOURCES, { errorMap: () => ({ message: 'Source must be text, voice or form' }) }).default('form'),
    taskId: z.string().trim().nullish().transform((v) => v || null),
    extraction: z
      .object({ extractionId: z.string(), candidateId: z.string().max(64), corrections: z.array(z.string().max(40)).max(20).default([]) })
      .nullish(),
  });
  const update = z.object({
    amount: base.amount.optional(),
    currency: base.currency,
    category: categorySchema.optional(),
    description: base.description.optional(),
    spentOn: base.spentOn.optional(),
    ownership: ownershipSchema.optional(),
    paymentMethod: base.paymentMethod.optional(),
    merchant: base.merchant.optional(),
    taskId: z.string().trim().nullish(),
  });
  return { create, update };
}

/** Does the expenses table have the entry_type column (migration 007)? Without it income is switched off, expenses keep working. */
async function hasEntryType(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'expenses' AND column_name = 'entry_type'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** Does the expenses table have the ownership column (migration 012)? Without it the workspace decides (business -> organizational). */
async function hasOwnershipColumn(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'expenses' AND column_name = 'ownership'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

export default async function expenseRoutes(app, deps) {
  const hasType = await hasEntryType(deps.db);
  const hasOwnership = await hasOwnershipColumn(deps.db);
  if (!hasType) app.log.warn('expenses.entry_type is missing: income is disabled until migration 007_accounts_income.sql is applied');
  if (!hasOwnership) app.log.warn('expenses.ownership is missing: entries stay personal/organizational by workspace until migration 012_entry_ownership.sql is applied');
  registerLedger(app, deps, { type: 'expense', prefix: '/expenses', hasType, hasOwnership });
  registerLedger(app, deps, { type: 'income', prefix: '/income', hasType, hasOwnership });
}

function registerLedger(app, deps, { type, prefix, hasType, hasOwnership }) {
  const { db } = deps;
  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const { create: createSchema, update: updateSchema } = schemasFor(type);
  const COLUMNS = expenseColumns(hasType, hasOwnership);
  /** SQL for an entry's ownership: the stored value, else decided by the workspace. */
  const OWNERSHIP_SQL = `${hasOwnership ? 'COALESCE(e.ownership, ' : '('}IF(o.account_type = 'BUSINESS', 'ORGANIZATIONAL', 'PERSONAL'))`;
  /** Income needs the migration; refuse cleanly (never save an income entry as an expense). */
  const ready = async () => {
    if (type === 'income' && !hasType) fail(503, 'FEATURE_UNAVAILABLE', 'Income tracking is not available on this server yet');
  };
  const typeWhere = () => (hasType ? { sql: 'e.entry_type = ?', params: [type] } : { sql: '1=1', params: [] });
  const auth = { preHandler: [app.authenticate, ready] };
  const ai = new AiIntakeService({ ...deps, provider: deps.aiProvider, log: app.log });

  const tzOf = (a) => [a.user?.timezone, a.orgRow?.timezone].find((tz) => tz && isValidTimezone(tz)) ?? 'UTC';
  const currencyOf = (a) => AiIntakeService.currencyOf(a);

  /** Not more than one day in the future (user's timezone). */
  function assertSpentOn(a, spentOn) {
    if (spentOn !== undefined && spentOn > addDaysYmd(todayIn(tzOf(a)), 1)) {
      fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { spentOn: 'The date cannot be in the future' } });
    }
  }

  async function assertVisibleTask(a, orgId, taskId) {
    if (!taskId) return;
    const vis = visibilitySql(a);
    const ok = isUuid(taskId)
      && (await db.query(
        `SELECT 1 FROM tasks t WHERE t.organization_id = UUID_TO_BIN(?) AND t.id = UUID_TO_BIN(?) AND t.status <> 'CANCELLED' AND ${vis.sql}`,
        [orgId, taskId, ...vis.params],
      ))[0].length > 0;
    if (!ok) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { taskId: 'Pick one of your tasks' } });
  }

  async function loadExpense(orgId, id) {
    if (!isUuid(id)) return undefined;
    const t = typeWhere();
    const [rows] = await db.query(`SELECT ${COLUMNS} FROM ${EXPENSE_FROM} WHERE e.organization_id = UUID_TO_BIN(?) AND e.id = UUID_TO_BIN(?) AND ${t.sql}`, [orgId, id, ...t.params]);
    return rows[0];
  }

  /** Owner-only writes. Admins with expense.view_all can see others' entries but get 403; everyone else 404. */
  async function ownExpense(req) {
    const a = req.auth;
    const orgId = a.requireOrg();
    const row = await loadExpense(orgId, req.params.id);
    if (!row) notFound('Expense');
    if (row.user_id !== a.userId) {
      if (a.accountType === 'business' && a.can('expense.view_all')) forbidden('Only the person who logged an expense can change it');
      notFound('Expense');
    }
    return { orgId, row };
  }

  /** WHERE clause for list + summary (ExpenseQuery). */
  function filters(req) {
    const a = req.auth;
    const orgId = a.requireOrg();
    const q = req.query ?? {};
    const scope = q.scope === 'team' ? 'team' : 'mine';
    if (q.scope && !['mine', 'team'].includes(q.scope)) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { scope: 'Scope must be mine or team' } });
    const t = typeWhere();
    const where = ['e.organization_id = UUID_TO_BIN(?)', t.sql];
    const params = [orgId, ...t.params];
    if (q.ownership !== undefined && q.ownership !== '' && !['personal', 'organizational'].includes(q.ownership)) {
      fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { ownership: 'Ownership must be personal or organizational' } });
    }
    if (scope === 'team') {
      // The team never sees a colleague's personal entries.
      where.push(`${OWNERSHIP_SQL} = 'ORGANIZATIONAL'`);
      if (a.accountType !== 'business') forbidden('Business account required');
      if (!a.can('expense.view_all')) forbidden('Missing permission: expense.view_all');
      const userIds = asArray(q.userId);
      if (userIds) {
        const ids = userIds.filter(isUuid);
        if (!ids.length) where.push('1=0');
        else {
          where.push(`e.user_id IN (${ids.map(() => 'UUID_TO_BIN(?)').join(',')})`);
          params.push(...ids);
        }
      }
    } else {
      where.push('e.user_id = UUID_TO_BIN(?)');
      params.push(a.userId);
      if (q.ownership) where.push(`${OWNERSHIP_SQL} = '${q.ownership.toUpperCase()}'`);
    }
    const fieldErrors = {};
    if (q.from !== undefined && q.from !== '') {
      if (!isYmd(q.from)) fieldErrors.from = 'Use a valid date (YYYY-MM-DD)';
      else where.push('e.spent_on >= ?') && params.push(q.from);
    }
    if (q.to !== undefined && q.to !== '') {
      if (!isYmd(q.to)) fieldErrors.to = 'Use a valid date (YYYY-MM-DD)';
      else where.push('e.spent_on <= ?') && params.push(q.to);
    }
    if (Object.keys(fieldErrors).length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: fieldErrors });
    const cats = asArray(q.category);
    if (cats) {
      const valid = cats.filter((c) => categories.includes(c));
      if (!valid.length) where.push('1=0');
      else where.push(`e.category IN (${valid.map(() => '?').join(',')})`) && params.push(...valid);
    }
    const text = typeof q.q === 'string' ? q.q.trim() : '';
    if (text) {
      const like = `%${text.replace(/[\\%_]/g, (m) => `\\${m}`).slice(0, 100)}%`;
      where.push('(e.description LIKE ? OR e.merchant LIKE ?)');
      params.push(like, like);
    }
    return { orgId, scope, where: where.join(' AND '), params };
  }

  // ---------------------------------------------------------------- list
  app.get(prefix, auth, async (req) => {
    const f = filters(req);
    const [rows] = await db.query(
      `SELECT ${COLUMNS} FROM ${EXPENSE_FROM} WHERE ${f.where} ORDER BY e.spent_on DESC, e.created_at DESC, e.id LIMIT 1000`,
      f.params,
    );
    return rows.map(mapExpense);
  });

  // ---------------------------------------------------------------- summary
  app.get(`${prefix}/summary`, auth, async (req) => {
    const f = filters(req);
    const currency = currencyOf(req.auth);
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(e.user_id) user_id, u.display_name user_name, e.amount, e.currency, e.category, DATE_FORMAT(e.spent_on, '%Y-%m-%d') spent_on
         FROM ${EXPENSE_FROM} WHERE ${f.where}`,
      f.params,
    );
    // Totals are in the workspace currency; entries in other currencies are reported separately.
    let total = 0;
    let count = 0;
    const byCategory = new Map();
    const byDay = new Map();
    const byUser = new Map();
    const other = new Map();
    for (const r of rows) {
      const c = cents(r.amount);
      if (r.currency !== currency) {
        const o = other.get(r.currency) ?? { currency: r.currency, total: 0, count: 0 };
        o.total += c;
        o.count++;
        other.set(r.currency, o);
        continue;
      }
      total += c;
      count++;
      const cat = categories.includes(r.category) ? r.category : 'other';
      const bc = byCategory.get(cat) ?? { category: cat, total: 0, count: 0 };
      bc.total += c;
      bc.count++;
      byCategory.set(cat, bc);
      byDay.set(r.spent_on, (byDay.get(r.spent_on) ?? 0) + c);
      const bu = byUser.get(r.user_id) ?? { userId: r.user_id, name: r.user_name, total: 0, count: 0 };
      bu.total += c;
      bu.count++;
      byUser.set(r.user_id, bu);
    }
    const out = {
      currency,
      total: money(total),
      count,
      byCategory: [...byCategory.values()].sort((a, b) => b.total - a.total).map((x) => ({ ...x, total: money(x.total) })),
      byDay: [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, t]) => ({ date, total: money(t) })),
    };
    if (f.scope === 'team') out.byUser = [...byUser.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).map((x) => ({ ...x, total: money(x.total) }));
    if (other.size) out.otherCurrencies = [...other.values()].map((x) => ({ ...x, total: money(x.total) }));
    return out;
  });

  // ---------------------------------------------------------------- create (idempotent on clientId)
  app.post(prefix, auth, async (req, reply) => {
    const a = req.auth;
    const orgId = a.requireOrg();
    const b = parse(createSchema, req.body);
    const replay = async () => {
      const t = typeWhere();
      const [rows] = await db.query(
        `SELECT ${COLUMNS} FROM ${EXPENSE_FROM} WHERE e.organization_id = UUID_TO_BIN(?) AND e.user_id = UUID_TO_BIN(?) AND e.client_id = ? AND ${t.sql}`,
        [orgId, a.userId, b.clientId, ...t.params],
      );
      return rows[0];
    };
    const existing = await replay();
    if (existing) return reply.code(200).send(mapExpense(existing));

    assertSpentOn(a, b.spentOn);
    await assertVisibleTask(a, orgId, b.taskId);
    let runId = null;
    if (b.extraction && isUuid(b.extraction.extractionId)) {
      const [runs] = await db.query('SELECT 1 FROM ai_intake_runs WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [b.extraction.extractionId, orgId]);
      if (runs.length) runId = b.extraction.extractionId;
    }
    const id = newId();
    try {
      await db.query(
        `INSERT INTO expenses (id, organization_id, user_id, ${hasType ? 'entry_type, ' : ''}${hasOwnership ? 'ownership, ' : ''}amount, currency, category, description, spent_on, payment_method, merchant, source, task_id, client_id, ai_intake_run_id)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ${hasType ? '?, ' : ''}${hasOwnership ? '?, ' : ''}?, ?, ?, ?, ?, ?, ?, ?, UUID_TO_BIN(?), ?, UUID_TO_BIN(?))`,
        [id, orgId, a.userId, ...(hasType ? [type] : []), ...(hasOwnership ? [(b.ownership ?? (a.accountType === 'business' ? 'organizational' : 'personal')).toUpperCase()] : []), b.amount.toFixed(2), b.currency ?? currencyOf(a), b.category, b.description, b.spentOn, b.paymentMethod, b.merchant, b.source, b.taskId, b.clientId, runId],
      );
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        const row = await replay();
        if (row) return reply.code(200).send(mapExpense(row));
      }
      throw error;
    }
    if (runId) {
      // Accuracy tracking: the user confirmed this AI candidate (with these corrections).
      await ai
        .feedback(a, { extractionId: runId, candidateId: b.extraction.candidateId, corrections: b.extraction.corrections, accepted: true })
        .catch((e) => req.log.warn({ err: e }, 'could not record expense feedback'));
    }
    return reply.code(201).send(mapExpense(await loadExpense(orgId, id)));
  });

  // ---------------------------------------------------------------- update / delete (owner only)
  app.patch(`${prefix}/:id`, auth, async (req) => {
    const { orgId, row } = await ownExpense(req);
    const b = parse(updateSchema, req.body);
    assertSpentOn(req.auth, b.spentOn);
    if (b.taskId) await assertVisibleTask(req.auth, orgId, b.taskId);
    const sets = [];
    const params = [];
    const set = (col, v) => sets.push(`${col} = ?`) && params.push(v);
    if (b.amount !== undefined) set('amount', b.amount.toFixed(2));
    if (b.currency !== undefined) set('currency', b.currency);
    if (b.category !== undefined) set('category', b.category);
    if (b.description !== undefined) set('description', b.description);
    if (b.spentOn !== undefined) set('spent_on', b.spentOn);
    if (b.paymentMethod !== undefined) set('payment_method', b.paymentMethod);
    if (b.merchant !== undefined) set('merchant', b.merchant);
    if (b.ownership !== undefined && hasOwnership) set('ownership', b.ownership.toUpperCase());
    if (b.taskId !== undefined) sets.push('task_id = UUID_TO_BIN(?)') && params.push(b.taskId || null);
    if (sets.length) {
      sets.push('updated_at = UTC_TIMESTAMP()');
      await db.query(`UPDATE expenses SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`, [...params, row.id, orgId]);
    }
    return mapExpense(await loadExpense(orgId, row.id));
  });

  app.delete(`${prefix}/:id`, auth, async (req) => {
    const { orgId, row } = await ownExpense(req);
    await db.query('DELETE FROM expenses WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [row.id, orgId, req.auth.userId]);
    return { ok: true };
  });
}
