// Task read model shared by task routes, dashboards and reports.
// Visibility: creator or assignee always; whole organisation with `task.view_all`.
import { fail, notFound } from '../http/errors.js';
import { mapAttachment, mapFollowUp, mapTask, TASK_COLUMNS, TASK_FROM } from './mappers.js';

export function visibilitySql(auth) {
  if (auth.can('task.view_all')) return { sql: '1=1', params: [] };
  return {
    sql: '(t.owner_user_id = UUID_TO_BIN(?) OR EXISTS (SELECT 1 FROM task_assignees va WHERE va.task_id = t.id AND va.user_id = UUID_TO_BIN(?)))',
    params: [auth.userId, auth.userId],
  };
}

/**
 * Loads tasks for the caller's organisation.
 * @param where extra SQL predicates (AND-ed), using `t.` alias
 */
export async function loadTasks(deps, auth, { where = [], params = [], orderBy = 't.due_at IS NULL, t.due_at, t.created_at DESC', limit, offset, ignoreVisibility = false } = {}) {
  const { db, cipher, storage } = deps;
  const orgId = auth.requireOrg();
  const vis = ignoreVisibility ? { sql: '1=1', params: [] } : visibilitySql(auth);
  const clauses = ['t.organization_id = UUID_TO_BIN(?)', "t.status <> 'CANCELLED'", vis.sql, ...where];
  const sql = `SELECT ${TASK_COLUMNS} FROM ${TASK_FROM} WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy}${limit ? ` LIMIT ${Number(limit)} OFFSET ${Number(offset ?? 0)}` : ''}`;
  const [rows] = await db.query(sql, [orgId, ...vis.params, ...params]);
  return hydrate({ db, cipher, storage }, rows);
}

export async function countTasks({ db }, auth, { where = [], params = [] } = {}) {
  const orgId = auth.requireOrg();
  const vis = visibilitySql(auth);
  const [rows] = await db.query(`SELECT COUNT(*) n FROM tasks t WHERE t.organization_id = UUID_TO_BIN(?) AND t.status <> 'CANCELLED' AND ${vis.sql} ${where.map((w) => `AND ${w}`).join(' ')}`, [orgId, ...vis.params, ...params]);
  return Number(rows[0].n);
}

/** Attaches follow-ups and attachments in two batched queries. */
export async function hydrate({ db, cipher, storage }, rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const inList = ids.map(() => 'UUID_TO_BIN(?)').join(',');
  const [fus] = await db.query(
    `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(task_id) task_id, note, due_at, urgency, status, source, history FROM task_follow_ups WHERE task_id IN (${inList})`,
    ids,
  );
  const [atts] = await db.query(
    `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(task_id) task_id, original_name, byte_size, content_type, kind, created_at FROM attachments WHERE task_id IN (${inList}) ORDER BY created_at`,
    ids,
  );
  const fuBy = new Map(fus.map((f) => [f.task_id, mapFollowUp(f)]));
  const attBy = new Map();
  // Signed URLs can be async (S3 presigning), so sign them all up front.
  const urls = await Promise.all(atts.map((a) => storage.signedUrl(a.id, { name: a.original_name, contentType: a.content_type })));
  atts.forEach((a, i) => {
    if (!attBy.has(a.task_id)) attBy.set(a.task_id, []);
    attBy.get(a.task_id).push(mapAttachment(a, () => urls[i]));
  });
  return rows.map((r) => mapTask(r, { cipher, followUp: fuBy.get(r.id), attachments: attBy.get(r.id) ?? [] }));
}

export async function getTask(deps, auth, id, { forUpdate = false, q } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? '')) notFound('Task');
  const runner = q ?? deps.db;
  const orgId = auth.requireOrg();
  const vis = visibilitySql(auth);
  const [rows] = await runner.query(
    `SELECT ${TASK_COLUMNS} FROM ${TASK_FROM} WHERE t.organization_id = UUID_TO_BIN(?) AND t.id = UUID_TO_BIN(?) AND t.status <> 'CANCELLED' AND ${vis.sql}${forUpdate ? ' FOR UPDATE' : ''}`,
    [orgId, id, ...vis.params],
  );
  if (!rows[0]) notFound('Task');
  const [task] = await hydrate({ ...deps, db: runner }, rows);
  return task;
}

/** Owner or anyone with task.assign may edit everything; assignees may only change status. */
export function canEdit(auth, task) {
  return task.createdBy === auth.userId || auth.can('task.assign');
}

export function checkVersion(task, version) {
  if (version !== undefined && version !== null && Number(version) !== task.version) {
    fail(409, 'VERSION_CONFLICT', 'This task was changed on another device', { current: task });
  }
}
