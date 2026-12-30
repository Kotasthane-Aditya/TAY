// Shared task write-side helpers used by the task, bulk and extension routes.
// Behaviour mirrors web/src/api/mock/server.ts (the executable contract).
import { fail, forbidden, notFound, validate } from '../http/errors.js';
import { iso, isUuid, newId, toDate } from '../lib/ids.js';
import { logActivity, notify } from './activity.js';
import { hydrate } from './tasks.js';
import { PRIORITY_IN, TASK_COLUMNS, TASK_FROM } from './mappers.js';
import { userNames } from './users.js';

export const PRIORITIES = ['high', 'medium', 'low'];
export const SOURCES = ['form', 'voice', 'bulk', 'integration'];

/** Query arrays arrive as repeated keys or comma-separated strings. */
export function asArray(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const list = (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
  return list.length ? list : undefined;
}

export const isDate = (v) => typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Date.parse(v));
/** Normalised ISO string (or undefined) for comparisons with mapped tasks. */
export const isoOrUndef = (v) => (v ? new Date(v).toISOString() : undefined);
export const inList = (n) => Array.from({ length: n }, () => 'UUID_TO_BIN(?)').join(',');
export const qMarks = (n) => Array.from({ length: n }, () => '?').join(',');

/** "Oct 10, 2026, 6:00 PM" (date-fns `PPp`) / "Oct 10, 2026" (`PP`) in the caller's timezone. */
export function fmtDate(value, tz, withTime = true) {
  const opts = withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' };
  try {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: tz || 'UTC' }).format(new Date(value));
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(value));
  }
}

export const callerTz = (auth) => auth.user?.timezone || auth.orgRow?.timezone || 'UTC';

/** Loads a task by id in the caller's org without visibility filtering (post-write reads). */
export async function fetchTask(deps, q, orgId, id) {
  const [rows] = await q.query(`SELECT ${TASK_COLUMNS} FROM ${TASK_FROM} WHERE t.organization_id = UUID_TO_BIN(?) AND t.id = UUID_TO_BIN(?)`, [orgId, id]);
  if (!rows[0]) notFound('Task');
  const [task] = await hydrate({ db: q, cipher: deps.cipher, storage: deps.storage }, rows);
  return task;
}

/** Row lock on the task (no join, so the organisation row is not locked). Returns raw status. */
export async function lockTask(q, orgId, id) {
  if (!isUuid(id)) notFound('Task');
  const [rows] = await q.query(
    `SELECT status, version FROM tasks WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND status <> 'CANCELLED' FOR UPDATE`,
    [id, orgId],
  );
  if (!rows[0]) notFound('Task');
  return rows[0];
}

export async function namesOf(q, ids) {
  const map = await userNames(q, [...new Set(ids)]);
  return ids.map((id) => map.get(id) ?? 'Unknown');
}

/** Assignees must be active members of the organisation. */
export async function assertCanAssign(q, auth, orgId, assigneeIds) {
  const others = assigneeIds.filter((id) => id !== auth.userId);
  if (!others.length || auth.can('task.assign')) return;
  const targets = [auth.user?.jobRole, auth.user?.designationName, auth.user?.name]
    .filter((s) => typeof s === 'string' && s.trim())
    .map((s) => s.trim().toLowerCase());
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(u.id) id, BIN_TO_UUID(m.manager_user_id) manager_id, u.reports_to
       FROM users u JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = UUID_TO_BIN(?)
      WHERE u.id IN (${others.map(() => 'UUID_TO_BIN(?)').join(',')}) AND m.is_active = 1 AND m.approval_status = 'APPROVED'`,
    [orgId, ...others],
  );
  if (rows.length !== others.length) forbidden('Missing permission: task.assign');
  const normPhone = (s) => (typeof s === 'string' ? s.replace(/\D/g, '').slice(-10) : '');
  const myName = typeof auth.user?.name === 'string' ? auth.user.name.trim().toLowerCase() : '';
  const myPhone = normPhone(auth.user?.phone);
  const allDirectReports = rows.every((r) => {
    if (r.manager_id === auth.userId) return true;
    const reportTargets = r.reports_to
      ? r.reports_to.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
      : [];
    return reportTargets.some((t) => {
      if (targets.includes(t)) return true;
      if (myPhone && normPhone(t) === myPhone && /\d{7,}/.test(t.replace(/\D/g, ''))) return true;
      const sep = t.indexOf(' — ');
      if (sep !== -1 && myName) {
        const rhs = t.slice(sep + 3).split('·')[0].trim();
        if (rhs === myName) return true;
      }
      return false;
    });
  });
  if (!allDirectReports) forbidden('Missing permission: task.assign');
}

export async function assertMembers(q, orgId, ids, field = 'assigneeIds') {
  if (!ids.every(isUuid)) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { [field]: 'Unknown person' } });
  const unique = [...new Set(ids)];
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(m.user_id) id FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = UUID_TO_BIN(?) AND m.is_active = 1 AND u.status = 'ACTIVE' AND m.user_id IN (${inList(unique.length)})`,
    [orgId, ...unique],
  );
  if (rows.length !== unique.length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { [field]: 'Pick active people from your organisation' } });
}

export async function assertTeam(q, orgId, teamId) {
  if (!teamId) return null;
  if (!isUuid(teamId)) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { teamId: 'Unknown team' } });
  const [rows] = await q.query('SELECT 1 ok FROM teams WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [teamId, orgId]);
  if (!rows[0]) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { teamId: 'Unknown team' } });
  return teamId;
}

export async function replaceAssignees(q, taskId, ids, actorId) {
  await q.query('DELETE FROM task_assignees WHERE task_id = UUID_TO_BIN(?)', [taskId]);
  for (const userId of [...new Set(ids)]) {
    await q.query('INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?))', [taskId, userId, actorId]);
  }
}

/**
 * Links uploaded files (owned by the caller, not yet attached) to a task.
 * @returns names of the files that were attached
 */
export async function attachUploads(q, { orgId, taskId, userId, ids, kind }) {
  const valid = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))];
  if (!valid.length) return [];
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(id) id, original_name FROM attachments
      WHERE organization_id = UUID_TO_BIN(?) AND uploaded_by = UUID_TO_BIN(?) AND task_id IS NULL AND id IN (${inList(valid.length)}) FOR UPDATE`,
    [orgId, userId, ...valid],
  );
  if (!rows.length) return [];
  await q.query(`UPDATE attachments SET task_id = UUID_TO_BIN(?), kind = ? WHERE id IN (${inList(rows.length)})`, [taskId, kind, ...rows.map((r) => r.id)]);
  return rows.map((r) => r.original_name);
}

export function enqueueReminders(deps, task) {
  try {
    const p = deps.queues?.reminders?.add('schedule-task-reminders', { taskId: task.id, organizationId: task.orgId ?? null }, { jobId: `reminders:${task.id}:${task.version}` });
    p?.catch?.(() => {});
  } catch {
    /* best effort */
  }
}

// ---------- Extensions ----------

export const EXT_COLUMNS = `BIN_TO_UUID(e.id) id, BIN_TO_UUID(e.task_id) task_id, BIN_TO_UUID(e.requested_by) requested_by, e.current_due_at,
  e.requested_due_at, e.reason_encrypted, e.status, BIN_TO_UUID(e.decided_by) decided_by, e.decided_at, e.decision_note, e.created_at`;

export function mapExtension(row, cipher) {
  let reason = '';
  try {
    reason = cipher.decrypt(row.reason_encrypted) ?? '';
  } catch {
    reason = '';
  }
  return {
    id: row.id,
    taskId: row.task_id,
    requestedBy: row.requested_by,
    currentDueAt: iso(row.current_due_at),
    requestedDueAt: iso(row.requested_due_at),
    reason,
    status: String(row.status).toLowerCase(),
    decidedBy: row.decided_by ?? undefined,
    decidedAt: iso(row.decided_at),
    decisionNote: row.decision_note ?? undefined,
    createdAt: iso(row.created_at),
  };
}

// ---------- Create ----------

/**
 * Creates a task exactly like the mock's createTask(). Opens its own transaction.
 * @returns {{ task, created: boolean }}
 */
export async function createTask(deps, auth, body, { requestId } = {}) {
  const { db, cipher } = deps;
  const b = body ?? {};
  const orgId = auth.requireOrg();
  const me = auth.userId;
  validate({
    title: (typeof b.title !== 'string' || !b.title.trim()) ? 'Title is required' : b.title.trim().length > 500 ? 'Keep the title under 500 characters' : undefined,
    priority: !PRIORITIES.includes(b.priority) && 'Choose a priority',
    kind: b.kind != null && b.kind !== '' && !['individual', 'organizational'].includes(b.kind) && 'Kind must be individual or organizational',
    dueAt: b.dueAt != null && b.dueAt !== '' && !isDate(b.dueAt) && 'Invalid date',
    reminderAt: b.reminderAt != null && b.reminderAt !== '' && !isDate(b.reminderAt) && 'Invalid date',
    'followUp.note': b.followUp && typeof b.followUp.note !== 'string' && 'Describe the follow-up',
    'followUp.dueAt': b.followUp && !isDate(b.followUp.dueAt) && 'Pick a date',
  });
  const clientId = typeof b.clientId === 'string' && b.clientId.trim() ? b.clientId.trim().slice(0, 80) : null;

  const existingFor = async (q) => {
    if (!clientId) return null;
    const [rows] = await q.query('SELECT BIN_TO_UUID(id) id FROM tasks WHERE organization_id = UUID_TO_BIN(?) AND client_id = ?', [orgId, clientId]);
    return rows[0] ? fetchTask(deps, q, orgId, rows[0].id) : null;
  };
  // Idempotency: offline retries with the same clientId return the original task.
  const prior = await existingFor(db);
  if (prior) return { task: prior, created: false };

  const assignees = Array.isArray(b.assigneeIds) && b.assigneeIds.length ? [...new Set(b.assigneeIds.map(String))] : [me];
  const othersAssigned = assignees.some((a) => a !== me);
  if (othersAssigned) await assertCanAssign(db, auth, orgId, assignees);
  const override = typeof b.numberOverride === 'string' && b.numberOverride.trim() ? b.numberOverride.trim() : null;
  if (override && !auth.can('task.assign')) forbidden('Missing permission: task.assign');
  if (override && override.length > 40) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { numberOverride: 'Keep the number under 40 characters' } });
  const source = SOURCES.includes(b.source) ? b.source : 'form';
  const tags = Array.isArray(b.tags) ? [...new Set(b.tags.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean))] : [];
  const extraction = b.extraction && typeof b.extraction === 'object' ? b.extraction : null;
  // Respect explicit kind (individual/organizational) for all accounts; otherwise individual accounts default to INDIVIDUAL and business accounts derive it from assignees.
  const kindColumn = othersAssigned
    ? 'ORGANIZATIONAL'
    : b.kind === 'organizational'
      ? 'ORGANIZATIONAL'
      : b.kind === 'individual'
        ? 'INDIVIDUAL'
        : auth.accountType === 'business'
          ? null
          : 'INDIVIDUAL';
  const id = newId();

  let task;
  try {
    task = await db.transaction(async (tx) => {
      if (othersAssigned) await assertMembers(tx, orgId, assignees);
      const teamId = await assertTeam(tx, orgId, b.teamId || null);

      // Category: unknown / invisible ids are ignored (task stays uncategorised).
      let category = null;
      if (isUuid(b.categoryId)) {
        const [cats] = await tx.query(
          'SELECT BIN_TO_UUID(id) id, code, next_sequence FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) FOR UPDATE',
          [b.categoryId, orgId],
        );
        category = cats[0] ?? null;
      }
      let number = null;
      if (override) {
        const [dup] = await tx.query('SELECT 1 ok FROM tasks WHERE organization_id = UUID_TO_BIN(?) AND task_number = ?', [orgId, override]);
        if (dup[0]) fail(409, 'DUPLICATE', `Task number ${override} already exists`, { fields: { numberOverride: 'Already in use' } });
        number = override;
      } else if (category) {
        number = `${category.code}-${String(category.next_sequence).padStart(4, '0')}`;
        await tx.query('UPDATE task_categories SET next_sequence = next_sequence + 1 WHERE id = UUID_TO_BIN(?)', [category.id]);
      }

      const description = typeof b.description === 'string' && b.description !== '' ? cipher.encrypt(b.description) : null;
      await tx.query(
        `INSERT INTO tasks (id, organization_id, task_number, category_id, title, description_encrypted, priority, tags, status,
                            owner_user_id, team_id, due_at, reminder_at, source, ai_metadata, client_id, kind, version)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, UUID_TO_BIN(?), ?, ?, ?, ?, 'PENDING', UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, 1)`,
        [
          id, orgId, number, category?.id ?? null, b.title.trim(), description, PRIORITY_IN[b.priority], JSON.stringify(tags),
          me, teamId, toDate(b.dueAt || null), toDate(b.reminderAt || null), source,
          extraction ? JSON.stringify({ extraction }) : null, clientId, kindColumn,
        ],
      );
      await replaceAssignees(tx, id, assignees, me);

      if (b.followUp) {
        const urgency = PRIORITY_IN[b.followUp.urgency] ?? 'MEDIUM';
        await tx.query(
          `INSERT INTO task_follow_ups (id, task_id, note, due_at, urgency, status, source, history)
           VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, 'PENDING', ?, ?)`,
          [newId(), id, String(b.followUp.note ?? '').slice(0, 500), toDate(b.followUp.dueAt), urgency, b.followUp.aiGenerated ? 'AI' : 'MANUAL', '[]'],
        );
      }
      await attachUploads(tx, { orgId, taskId: id, userId: me, ids: b.attachmentIds, kind: 'attachment' });

      const corrections = Array.isArray(extraction?.corrections) ? extraction.corrections.length : 0;
      await logActivity(tx, { orgId, taskId: id, type: 'created', actorId: me, requestId, message: `Task created via ${source}${extraction ? ` (AI, ${corrections} correction(s))` : ''}` });
      if (othersAssigned) {
        const names = await namesOf(tx, assignees);
        await logActivity(tx, { orgId, taskId: id, type: 'assigned', actorId: me, requestId, message: `Assigned to ${names.join(', ')}` });
        await notify(tx, {
          orgId, userIds: assignees.filter((a) => a !== me), actorId: me, title: 'New task assigned',
          body: `${number ?? ''} ${b.title.trim()}`.trim(), type: 'task_assigned', link: `/app/tasks/${id}`,
        });
      }
      return fetchTask(deps, tx, orgId, id);
    });
  } catch (e) {
    // Concurrent retry with the same clientId lost the race: return the winner.
    if (e?.code === 'ER_DUP_ENTRY' && String(e.message).includes('uq_task_client_id')) {
      const winner = await existingFor(db);
      if (winner) return { task: winner, created: false };
    }
    if (e?.code === 'ER_DUP_ENTRY' && String(e.message).includes('uq_task_number')) {
      fail(409, 'DUPLICATE', override ? `Task number ${override} already exists` : 'Task number already exists', { fields: { numberOverride: 'Already in use' } });
    }
    throw e;
  }
  enqueueReminders(deps, task);
  return { task, created: true };
}

// ---------- Bulk helpers ----------

/** Minutes east of UTC for `tz` at instant `ms`. */
function tzOffsetMinutes(ms, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - ms) / 60000);
}

/** Wall-clock time in `tz` → UTC Date. */
export function zonedTime(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m, d, hh, mm);
  try {
    let ms = guess - tzOffsetMinutes(guess, tz) * 60000;
    ms = guess - tzOffsetMinutes(ms, tz) * 60000;
    return new Date(ms);
  } catch {
    return new Date(guess);
  }
}

/** Bulk `dueDate`: date-only values (≤10 chars) mean 18:00 local in the org timezone. */
export function bulkDueAt(raw, tz) {
  const s = String(raw).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) return zonedTime(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 18, 0, tz).toISOString();
  const d = new Date(s);
  if (s.length <= 10) return zonedTime(d.getFullYear(), d.getMonth(), d.getDate(), 18, 0, tz).toISOString();
  return d.toISOString();
}
