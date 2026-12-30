// Tasks, follow-ups and bulk creation (contract v1 §5–§7).
// Behaviour ported from web/src/api/mock/server.ts.
import { requirePermission } from '../http/auth.js';
import { ApiError, fail, forbidden, notFound, validate } from '../http/errors.js';
import { isUuid, json, newId, toDate } from '../lib/ids.js';
import { listActivity, logActivity, notify } from '../domain/activity.js';
import { canEdit, checkVersion, countTasks, getTask, loadTasks, visibilitySql } from '../domain/tasks.js';
import { FU_STATUS_IN, mapFollowUp, PRIORITY_IN, STATUS_IN } from '../domain/mappers.js';
import {
  asArray, assertCanAssign, assertMembers, assertTeam, attachUploads, bulkDueAt, callerTz, createTask, enqueueReminders, EXT_COLUMNS,
  fetchTask, fmtDate, inList, isDate, isoOrUndef, lockTask, mapExtension, namesOf, PRIORITIES, qMarks, replaceAssignees,
} from '../domain/taskCommands.js';

const SORTS = {
  dueAt: 't.due_at IS NULL, t.due_at ASC, t.created_at DESC, t.id',
  '-dueAt': 't.due_at IS NULL, t.due_at DESC, t.created_at DESC, t.id',
  priority: "FIELD(t.priority, 'URGENT', 'HIGH', 'MEDIUM', 'LOW'), t.due_at IS NULL, t.due_at ASC, t.id",
  '-updatedAt': 't.updated_at DESC, t.id',
  createdAt: 't.created_at ASC, t.id',
  '-createdAt': 't.created_at DESC, t.id',
};
const CLIENT_STATUSES = ['pending', 'in_progress', 'completed', 'overdue'];
const FU_STATUSES = ['pending', 'done', 'rescheduled'];
/** Derived status in SQL (mirrors effectiveStatus); `?` = now. */
const EFFECTIVE_STATUS_SQL = "(CASE WHEN t.status IN ('PENDING','IN_PROGRESS') AND t.due_at IS NOT NULL AND t.due_at < ? THEN 'OVERDUE' WHEN t.status = 'CANCELLED' THEN 'COMPLETED' ELSE t.status END)";
const MINE_SQL = '(t.owner_user_id = UUID_TO_BIN(?) OR EXISTS (SELECT 1 FROM task_assignees ma WHERE ma.task_id = t.id AND ma.user_id = UUID_TO_BIN(?)))';
/** "Individual" task: created by me and assigned to nobody but me (a personal to-do). Everything else I can see is "organizational". */
const INDIVIDUAL_SQL = '(t.owner_user_id = UUID_TO_BIN(?) AND NOT EXISTS (SELECT 1 FROM task_assignees xa WHERE xa.task_id = t.id AND xa.user_id <> UUID_TO_BIN(?)))';
const KINDS = ['individual', 'organizational'];
const fieldError = (fields) => fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields });

export default async function taskRoutes(app, deps) {
  const { db, cipher } = deps;
  const auth = [app.authenticate];

  /** Runs a write against a locked, visible task; returns the fresh task. */
  async function mutate(req, id, fn) {
    const orgId = req.auth.requireOrg();
    return db.transaction(async (tx) => {
      const raw = await lockTask(tx, orgId, id);
      const task = await getTask(deps, req.auth, id, { q: tx });
      const out = await fn(tx, task, raw, orgId);
      return out ?? fetchTask(deps, tx, orgId, id);
    });
  }

  const bump = (tx, id, sets = [], params = []) =>
    tx.query(`UPDATE tasks SET ${[...sets, 'version = version + 1', 'updated_at = CURRENT_TIMESTAMP'].join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, id]);

  // ---------------------------------------------------------------- list
  app.get('/tasks', { preHandler: auth }, async (req) => {
    const q = req.query ?? {};
    const a = req.auth;
    a.requireOrg();
    const where = [];
    const params = [];
    const scope = q.scope ?? 'mine';
    if (q.kind !== undefined && q.kind !== '' && !KINDS.includes(q.kind)) fieldError({ kind: 'Kind must be individual or organizational' });
    if (q.kind && a.accountType !== 'business') {
      // Individual accounts store the kind on the task (NULL = individual: personal to-dos made before the column existed).
      where.push(q.kind === 'individual' ? "(t.kind IS NULL OR t.kind = 'INDIVIDUAL')" : "t.kind = 'ORGANIZATIONAL'");
    } else if (q.kind === 'individual') {
      // `kind` replaces `scope` (clients still send a legacy scope so older servers keep working). Visibility is applied by loadTasks.
      where.push(`(${INDIVIDUAL_SQL} AND (t.kind IS NULL OR t.kind = 'INDIVIDUAL'))`);
      params.push(a.userId, a.userId);
    } else if (q.kind === 'organizational') {
      where.push(`((t.kind = 'ORGANIZATIONAL' OR NOT ${INDIVIDUAL_SQL}) AND EXISTS (SELECT 1 FROM task_assignees oa WHERE oa.task_id = t.id AND oa.user_id = UUID_TO_BIN(?)))`);
      params.push(a.userId, a.userId, a.userId);
    } else if (scope === 'assigned') {
      where.push('EXISTS (SELECT 1 FROM task_assignees sa WHERE sa.task_id = t.id AND sa.user_id = UUID_TO_BIN(?))');
      params.push(a.userId);
    } else if (scope === 'org') {
      if (!a.can('task.view_all')) forbidden('Missing permission: task.view_all');
    } else {
      where.push(MINE_SQL);
      params.push(a.userId, a.userId);
    }

    const status = asArray(q.status);
    if (status) {
      const codes = status.filter((s) => CLIENT_STATUSES.includes(s)).map((s) => STATUS_IN[s]);
      if (!codes.length) where.push('1=0');
      else {
        where.push(`${EFFECTIVE_STATUS_SQL} IN (${qMarks(codes.length)})`);
        params.push(new Date(), ...codes);
      }
    }
    const priority = asArray(q.priority);
    if (priority) {
      const codes = priority.filter((p) => PRIORITIES.includes(p)).flatMap((p) => (p === 'high' ? ['HIGH', 'URGENT'] : [PRIORITY_IN[p]]));
      if (!codes.length) where.push('1=0');
      else {
        where.push(`t.priority IN (${qMarks(codes.length)})`);
        params.push(...codes);
      }
    }
    const cats = asArray(q.categoryId)?.filter(isUuid);
    if (asArray(q.categoryId)) {
      if (!cats.length) where.push('1=0');
      else {
        where.push(`t.category_id IN (${inList(cats.length)})`);
        params.push(...cats);
      }
    }
    const assignees = asArray(q.assigneeId)?.filter(isUuid);
    if (asArray(q.assigneeId)) {
      if (!assignees.length) where.push('1=0');
      else {
        where.push(`EXISTS (SELECT 1 FROM task_assignees fa WHERE fa.task_id = t.id AND fa.user_id IN (${inList(assignees.length)}))`);
        params.push(...assignees);
      }
    }
    if (q.tag) {
      // tags is a JSON array stored as TEXT (MySQL 5.5 has no JSON type): match the quoted element.
      where.push("t.tags LIKE ? ESCAPE '!'");
      params.push(`%${JSON.stringify(String(q.tag)).replace(/[!%_]/g, (c) => `!${c}`)}%`);
    }
    if (isDate(q.dueFrom)) {
      where.push('t.due_at IS NOT NULL AND t.due_at >= ?');
      params.push(new Date(q.dueFrom));
    }
    if (isDate(q.dueTo)) {
      where.push('t.due_at IS NOT NULL AND t.due_at <= ?');
      params.push(new Date(q.dueTo));
    }

    const page = Math.max(1, Math.floor(Number(q.page) || 1));
    const pageSize = Math.min(500, Math.max(1, Math.floor(Number(q.pageSize) || 200)));
    const orderBy = SORTS[q.sort] ?? SORTS.dueAt;

    if (q.q) {
      // Descriptions are encrypted at rest, so free-text search runs after decryption.
      const s = String(q.q).toLowerCase();
      const all = await loadTasks(deps, a, { where, params, orderBy });
      const hits = all.filter(
        (t) => t.title.toLowerCase().includes(s) || t.number?.toLowerCase().includes(s) || t.description?.toLowerCase().includes(s) || t.tags.some((x) => String(x).toLowerCase().includes(s)),
      );
      return { items: hits.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: hits.length };
    }
    const [items, total] = await Promise.all([
      loadTasks(deps, a, { where, params, orderBy, limit: pageSize, offset: (page - 1) * pageSize }),
      countTasks(deps, a, { where, params }),
    ]);
    return { items, page, pageSize, total };
  });

  // ---------------------------------------------------------------- create
  app.post('/tasks', { preHandler: auth }, async (req, reply) => {
    const { task, created } = await createTask(deps, req.auth, req.body, { requestId: req.id });
    reply.code(created ? 201 : 200);
    return task;
  });

  // ---------------------------------------------------------------- detail
  app.get('/tasks/:id', { preHandler: auth }, async (req) => {
    const task = await getTask(deps, req.auth, req.params.id);
    const orgId = req.auth.orgId;
    const [activity, [exts]] = await Promise.all([
      listActivity(db, orgId, task.id),
      db.query(`SELECT ${EXT_COLUMNS} FROM task_extensions e WHERE e.task_id = UUID_TO_BIN(?) ORDER BY e.created_at DESC`, [task.id]),
    ]);
    return { task, activity, extensions: exts.map((r) => mapExtension(r, cipher)) };
  });

  // ---------------------------------------------------------------- update
  app.patch('/tasks/:id', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    const me = a.userId;
    let reschedule = false;
    const result = await mutate(req, req.params.id, async (tx, t, raw, orgId) => {
      const editor = canEdit(a, t);
      const isAssigneeOnly = !editor && t.assigneeIds.includes(me);
      if (!editor && !isAssigneeOnly) forbidden('You cannot edit this task');
      // Assignees may only move status; everything else needs edit rights.
      if (isAssigneeOnly && Object.keys(b).some((k) => b[k] !== undefined && !['version', 'status'].includes(k))) {
        forbidden('Only the task owner can change these fields. Request an extension to change the deadline.');
      }
      checkVersion(t, b.version);
      validate({
        title: b.title !== undefined && (typeof b.title !== 'string' || !b.title.trim()) && 'Title is required',
        priority: b.priority !== undefined && !PRIORITIES.includes(b.priority) && 'Choose a priority',
        status: b.status !== undefined && !(CLIENT_STATUSES.includes(b.status) && (b.status !== 'overdue' || t.status === 'overdue')) && 'Choose a valid status',
        dueAt: b.dueAt !== undefined && b.dueAt !== null && !isDate(b.dueAt) && 'Invalid date',
        reminderAt: b.reminderAt !== undefined && b.reminderAt !== null && !isDate(b.reminderAt) && 'Invalid date',
        tags: b.tags !== undefined && (!Array.isArray(b.tags) || b.tags.some((x) => typeof x !== 'string')) && 'Tags must be a list of words',
        description: b.description !== undefined && b.description !== null && typeof b.description !== 'string' && 'Invalid description',
      });

      const sets = [];
      const params = [];
      let status = t.status;
      let rawStatus = raw.status;

      const newDue = b.dueAt === undefined ? undefined : isoOrUndef(b.dueAt);
      if (b.dueAt !== undefined && newDue !== t.dueAt) {
        const othersAssigned = t.assigneeIds.some((x) => x !== me);
        if (othersAssigned && !(typeof b.changeReason === 'string' && b.changeReason.trim())) {
          fieldError({ changeReason: 'Explain why the deadline is changing' });
        }
        await logActivity(tx, { orgId, taskId: t.id, type: 'deadline_changed', actorId: me, requestId: req.id, message: 'Deadline changed', meta: { from: t.dueAt, to: newDue, reason: b.changeReason || undefined } });
        sets.push('due_at = ?');
        params.push(toDate(newDue));
        if (status === 'overdue' && newDue && new Date(newDue) > new Date()) {
          status = 'pending';
          rawStatus = 'PENDING';
        }
        reschedule = true;
      }
      // `overdue` is derived; clients may echo it back but never set it.
      if (b.status && b.status !== 'overdue' && b.status !== status) {
        await logActivity(tx, {
          orgId, taskId: t.id, type: b.status === 'completed' ? 'completed' : 'status_changed', actorId: me, requestId: req.id,
          message: `Status: ${status} → ${b.status}`, meta: { from: status, to: b.status },
        });
        status = b.status;
        rawStatus = STATUS_IN[b.status];
        sets.push('completed_at = ?');
        params.push(b.status === 'completed' ? new Date() : null);
      }
      if (rawStatus !== raw.status) {
        sets.push('status = ?');
        params.push(rawStatus);
      }

      if (Array.isArray(b.assigneeIds) && b.assigneeIds.join() !== t.assigneeIds.join()) {
        const next = [...new Set(b.assigneeIds.map(String))];
        if (!next.length) fieldError({ assigneeIds: 'Pick at least one person' });
        await assertCanAssign(tx, a, orgId, next);
        await assertMembers(tx, orgId, next);
        const names = await namesOf(tx, next);
        await logActivity(tx, { orgId, taskId: t.id, type: 'assigned', actorId: me, requestId: req.id, message: `Assignees: ${names.join(', ')}` });
        await notify(tx, { orgId, userIds: next.filter((x) => !t.assigneeIds.includes(x)), actorId: me, title: 'New task assigned', body: t.title, type: 'task_assigned', link: `/app/tasks/${t.id}` });
        await replaceAssignees(tx, t.id, next, me);
        t.assigneeIds = next;
        reschedule = true;
      }

      const changed = [];
      if (b.title !== undefined && b.title !== t.title) {
        changed.push('title');
        sets.push('title = ?');
        params.push(b.title.trim().slice(0, 500));
      }
      if (b.description !== undefined && (b.description ?? undefined) !== t.description) {
        changed.push('description');
        sets.push('description_encrypted = ?');
        params.push(b.description ? cipher.encrypt(b.description) : null);
      }
      if (b.tags !== undefined && JSON.stringify(b.tags) !== JSON.stringify(t.tags)) {
        changed.push('tags');
        sets.push('tags = ?');
        params.push(JSON.stringify(b.tags));
      }
      if (b.priority !== undefined && b.priority !== t.priority) {
        changed.push('priority');
        sets.push('priority = ?');
        params.push(PRIORITY_IN[b.priority]);
      }
      if (b.reminderAt !== undefined && isoOrUndef(b.reminderAt) !== t.reminderAt) {
        changed.push('reminderAt');
        sets.push('reminder_at = ?');
        params.push(toDate(b.reminderAt));
        reschedule = true;
      }
      if (b.categoryId !== undefined && (b.categoryId ?? undefined) !== t.categoryId) {
        let categoryId = null;
        if (b.categoryId) {
          const [cats] = isUuid(b.categoryId)
            ? await tx.query('SELECT 1 ok FROM task_categories WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)', [b.categoryId, orgId])
            : [[]];
          if (!cats[0]) fieldError({ categoryId: 'Unknown category' });
          categoryId = b.categoryId;
        }
        changed.push('categoryId');
        sets.push('category_id = UUID_TO_BIN(?)');
        params.push(categoryId);
      }
      if (b.kind !== undefined) {
        if (!KINDS.includes(b.kind)) fieldError({ kind: 'Kind must be individual or organizational' });
        // Only individual accounts store a kind; business accounts derive it from the assignees, so the field is ignored there.
        if (a.accountType !== 'business' && b.kind !== t.kind) {
          changed.push('kind');
          sets.push('kind = ?');
          params.push(b.kind === 'organizational' ? 'ORGANIZATIONAL' : 'INDIVIDUAL');
        }
      }
      if (changed.length) await logActivity(tx, { orgId, taskId: t.id, type: 'updated', actorId: me, requestId: req.id, message: `Updated ${changed.join(', ')}` });

      await bump(tx, t.id, sets, params);
      // Only when something actually changed (a save that changes nothing must not ping everyone), and with the NEW title.
      if (changed.length) {
        const shownTitle = b.title !== undefined && typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 500) : t.title;
        await notify(tx, { orgId, userIds: t.assigneeIds.filter((x) => x !== me), actorId: me, title: 'Task updated', body: shownTitle, type: 'task_updated', link: `/app/tasks/${t.id}` });
      }
    });
    if (reschedule) enqueueReminders(deps, result);
    return result;
  });

  // ---------------------------------------------------------------- delete (soft)
  app.delete('/tasks/:id', { preHandler: auth }, async (req) => {
    await mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      if (t.createdBy !== req.auth.userId && !req.auth.can('task.delete_any')) forbidden('You cannot delete this task');
      await bump(tx, t.id, ["status = 'CANCELLED'"]);
      await logActivity(tx, { orgId, taskId: t.id, type: 'deleted', actorId: req.auth.userId, requestId: req.id, message: 'Task deleted' });
      return true;
    });
    return { ok: true };
  });

  // ---------------------------------------------------------------- snooze
  app.post('/tasks/:id/snooze', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    const task = await mutate(req, req.params.id, async (tx, t, raw, orgId) => {
      checkVersion(t, b.version);
      validate({
        until: (!isDate(b.until) || new Date(b.until) <= new Date()) && 'Pick a time in the future',
        target: !['reminder', 'deadline'].includes(b.target) && 'Choose what to snooze',
      });
      const until = new Date(b.until).toISOString();
      const reason = typeof b.reason === 'string' && b.reason.trim() ? b.reason.trim() : undefined;
      const sets = [];
      const params = [];
      if (b.target === 'deadline') {
        // Assigned business tasks cannot have their deadline moved by the assignee: use extension requests.
        if (t.orgId && t.createdBy !== a.userId && !a.can('task.assign')) forbidden('Deadline is set by your manager. Request an extension instead.');
        await logActivity(tx, { orgId, taskId: t.id, type: 'deadline_changed', actorId: a.userId, requestId: req.id, message: 'Deadline snoozed', meta: { from: t.dueAt, to: until, reason } });
        sets.push('due_at = ?');
        params.push(new Date(until));
        if (t.status === 'overdue') sets.push("status = 'PENDING'");
      } else {
        sets.push('snoozed_until = ?', 'reminder_at = ?');
        params.push(new Date(until), new Date(until));
      }
      await logActivity(tx, { orgId, taskId: t.id, type: 'snoozed', actorId: a.userId, requestId: req.id, message: `Snoozed ${b.target} until ${fmtDate(until, callerTz(a))}`, meta: { reason, to: until } });
      await bump(tx, t.id, sets, params);
    });
    enqueueReminders(deps, task);
    return task;
  });

  // ---------------------------------------------------------------- complete
  app.post('/tasks/:id/complete', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    return mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      checkVersion(t, b.version);
      const note = typeof b.note === 'string' && b.note.trim() ? b.note : undefined;
      const proofs = await attachUploads(tx, { orgId, taskId: t.id, userId: a.userId, ids: b.proofAttachmentIds, kind: 'proof' });
      await tx.query("UPDATE task_follow_ups SET status = 'DONE', completed_at = CURRENT_TIMESTAMP WHERE task_id = UUID_TO_BIN(?) AND status = 'PENDING'", [t.id]);
      await logActivity(tx, {
        orgId, taskId: t.id, type: 'completed', actorId: a.userId, requestId: req.id,
        message: `Marked complete${proofs.length ? ` with ${proofs.length} proof file(s)` : ''}`, meta: { reason: note },
      });
      await bump(tx, t.id, ["status = 'COMPLETED'", 'completed_at = ?', 'completion_note_encrypted = ?'], [new Date(), note ? cipher.encrypt(note) : null]);
      if (t.createdBy !== a.userId) {
        await notify(tx, { orgId, userIds: [t.createdBy], actorId: a.userId, title: 'Task completed', body: `${a.user?.name ?? 'Someone'} completed ${t.number ?? t.title}`, type: 'task_updated', link: `/app/tasks/${t.id}` });
      }
    });
  });

  // ---------------------------------------------------------------- assign / reassign / escalate
  app.post('/tasks/:id/assign', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    return mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      validate({
        assigneeIds: (!Array.isArray(b.assigneeIds) || !b.assigneeIds.length) && 'Pick at least one person',
        mode: !['assign', 'reassign', 'escalate'].includes(b.mode) && 'Choose assign, reassign or escalate',
      });
      const ids = [...new Set(b.assigneeIds.map(String))];
      await assertCanAssign(tx, a, orgId, ids);
      await assertMembers(tx, orgId, ids);
      const teamId = await assertTeam(tx, orgId, b.teamId || null);
      const verb = b.mode === 'escalate' ? 'Escalated' : b.mode === 'reassign' ? 'Reassigned' : 'Assigned';
      await replaceAssignees(tx, t.id, ids, a.userId);
      const names = await namesOf(tx, ids);
      const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : undefined;
      await logActivity(tx, { orgId, taskId: t.id, type: b.mode === 'escalate' ? 'escalated' : 'assigned', actorId: a.userId, requestId: req.id, message: `${verb} to ${names.join(', ')}`, meta: { reason: note } });
      await notify(tx, { orgId, userIds: ids, actorId: a.userId, title: `Task ${verb.toLowerCase()}`, body: t.title, type: 'task_assigned', link: `/app/tasks/${t.id}` });
      const sets = ['team_id = UUID_TO_BIN(?)'];
      if (b.mode === 'escalate') sets.push('escalated = 1');
      await bump(tx, t.id, sets, [teamId]);
    });
  });

  // ---------------------------------------------------------------- comments
  app.post('/tasks/:id/comments', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const t = await getTask(deps, req.auth, req.params.id);
    validate({ message: (typeof b.message !== 'string' || !b.message.trim()) && 'Write a comment' });
    validate({ message: b.message.trim().length > 4000 && 'Keep comments under 4000 characters' });
    await logActivity(db, { orgId: req.auth.orgId, taskId: t.id, type: 'comment', actorId: req.auth.userId, requestId: req.id, message: b.message.trim() });
    return { ok: true };
  });

  // ---------------------------------------------------------------- attachments
  app.post('/tasks/:id/attachments', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    return mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      const names = await attachUploads(tx, { orgId, taskId: t.id, userId: req.auth.userId, ids: b.attachmentIds, kind: 'attachment' });
      await logActivity(tx, { orgId, taskId: t.id, type: 'attachment', actorId: req.auth.userId, requestId: req.id, message: `Attached ${names.join(', ')}` });
      await bump(tx, t.id);
    });
  });

  // ---------------------------------------------------------------- follow-ups
  const followUpRow = async (tx, taskId) => {
    const [rows] = await tx.query(
      `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(task_id) task_id, note, due_at, urgency, status, source, history
         FROM task_follow_ups WHERE task_id = UUID_TO_BIN(?) FOR UPDATE`,
      [taskId],
    );
    return rows[0] ?? null;
  };

  app.put('/tasks/:id/follow-up', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const me = req.auth.userId;
    return mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      validate({
        note: (typeof b.note !== 'string' || !b.note.trim()) && 'Describe the follow-up',
        dueAt: !b.dueAt ? 'Pick a date' : !isDate(b.dueAt) && 'Invalid date',
        urgency: b.urgency !== undefined && b.urgency !== null && !PRIORITIES.includes(b.urgency) && 'Choose an urgency',
      });
      const dueAt = new Date(b.dueAt).toISOString();
      const row = await followUpRow(tx, t.id);
      if (row) {
        const current = mapFollowUp(row);
        const history = [...json(row.history, []), { at: new Date().toISOString(), from: current.dueAt, to: dueAt, status: 'rescheduled', by: me }];
        await tx.query(
          "UPDATE task_follow_ups SET note = ?, due_at = ?, urgency = ?, status = 'PENDING', completed_at = NULL, history = ? WHERE id = UUID_TO_BIN(?)",
          [b.note.slice(0, 500), new Date(dueAt), b.urgency ? PRIORITY_IN[b.urgency] : row.urgency, JSON.stringify(history), row.id],
        );
      } else {
        await tx.query(
          `INSERT INTO task_follow_ups (id, task_id, note, due_at, urgency, status, source, history)
           VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, 'PENDING', 'MANUAL', ?)`,
          [newId(), t.id, b.note.slice(0, 500), new Date(dueAt), PRIORITY_IN[b.urgency] ?? 'MEDIUM', '[]'],
        );
      }
      await logActivity(tx, { orgId, taskId: t.id, type: 'follow_up', actorId: me, requestId: req.id, message: `Follow-up set for ${fmtDate(dueAt, callerTz(req.auth))}` });
      await bump(tx, t.id);
    });
  });

  app.patch('/tasks/:id/follow-up', { preHandler: auth }, async (req) => {
    const b = req.body ?? {};
    const me = req.auth.userId;
    return mutate(req, req.params.id, async (tx, t, _raw, orgId) => {
      const row = await followUpRow(tx, t.id);
      if (!row) notFound('Follow-up');
      validate({
        status: b.status !== undefined && !FU_STATUSES.includes(b.status) && 'Choose a valid status',
        dueAt: b.dueAt !== undefined && !isDate(b.dueAt) && 'Invalid date',
        note: b.note !== undefined && (typeof b.note !== 'string' || !b.note.trim()) && 'Describe the follow-up',
      });
      const current = mapFollowUp(row);
      const dueAt = b.dueAt ? new Date(b.dueAt).toISOString() : undefined;
      const status = dueAt && dueAt !== current.dueAt ? 'rescheduled' : b.status ?? current.status;
      const history = [...json(row.history, []), { at: new Date().toISOString(), from: current.dueAt, to: dueAt, status, by: me }];
      await tx.query(
        `UPDATE task_follow_ups SET note = ?, due_at = ?, status = ?, completed_at = ?, history = ? WHERE id = UUID_TO_BIN(?)`,
        [b.note !== undefined ? b.note.slice(0, 500) : row.note, dueAt ? new Date(dueAt) : row.due_at, FU_STATUS_IN[status], status === 'done' ? new Date() : null, JSON.stringify(history), row.id],
      );
      await logActivity(tx, { orgId, taskId: t.id, type: 'follow_up', actorId: me, requestId: req.id, message: `Follow-up ${status}` });
      await bump(tx, t.id);
    });
  });

  app.get('/follow-ups', { preHandler: auth }, async (req) => {
    const q = req.query ?? {};
    const a = req.auth;
    const orgId = a.requireOrg();
    const vis = visibilitySql(a);
    const where = ['t.organization_id = UUID_TO_BIN(?)', "t.status <> 'CANCELLED'", vis.sql];
    const params = [orgId, ...vis.params];
    if (q.scope !== 'org') {
      where.push(MINE_SQL);
      params.push(a.userId, a.userId);
    }
    const status = asArray(q.status);
    if (status) {
      const codes = status.filter((s) => FU_STATUSES.includes(s)).flatMap((s) => (s === 'done' ? ['DONE', 'CANCELLED'] : [FU_STATUS_IN[s]]));
      if (!codes.length) where.push('1=0');
      else {
        where.push(`fu.status IN (${qMarks(codes.length)})`);
        params.push(...codes);
      }
    }
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(fu.id) id, BIN_TO_UUID(fu.task_id) task_id, fu.note, fu.due_at, fu.urgency, fu.status, fu.source, fu.history,
              t.title task_title, t.task_number
         FROM task_follow_ups fu JOIN tasks t ON t.id = fu.task_id
        WHERE ${where.join(' AND ')}
        ORDER BY fu.due_at ASC`,
      params,
    );
    return rows.map((r) => ({ ...mapFollowUp(r), taskTitle: r.task_title, taskNumber: r.task_number ?? undefined }));
  });

  // ---------------------------------------------------------------- bulk
  app.post('/tasks/bulk', { preHandler: [app.authenticate, requirePermission('task.bulk')] }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    const orgId = a.requireOrg();
    validate({ rows: !Array.isArray(b.rows) ? 'Add at least one row' : b.rows.length > 1000 && 'Upload at most 1000 rows at a time' });
    const dryRun = b.dryRun === true || b.dryRun === 'true';
    const [dir] = await db.query(
      `SELECT BIN_TO_UUID(u.id) id, u.email, u.status, m.is_active FROM organization_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = UUID_TO_BIN(?)`,
      [orgId],
    );
    const [cats] = await db.query('SELECT BIN_TO_UUID(id) id, code, name FROM task_categories WHERE organization_id = UUID_TO_BIN(?)', [orgId]);
    const tz = a.orgRow?.timezone || a.user?.timezone || 'UTC';
    const str = (v) => (v === undefined || v === null ? undefined : String(v));

    const results = [];
    for (const r of b.rows) {
      const rowNumber = r?.rowNumber;
      const title = str(r?.title);
      const category = str(r?.category);
      const dueDate = str(r?.dueDate);
      const errors = [];
      if (!title?.trim()) errors.push('Title is required');
      const cat = category ? cats.find((c) => c.code.toLowerCase() === category.toLowerCase() || c.name.toLowerCase() === category.toLowerCase()) : undefined;
      if (category && !cat) errors.push(`Unknown category "${category}"`);
      const priority = (str(r?.priority) ?? 'medium').toLowerCase();
      if (!PRIORITIES.includes(priority)) errors.push('Priority must be High, Medium or Low');
      if (dueDate && Number.isNaN(new Date(dueDate).getTime())) errors.push(`Invalid due date "${dueDate}"`);
      const emails = (str(r?.assigneeEmails) ?? '').split(/[;,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      const people = emails.map((e) => dir.find((u) => (u.email ?? '').toLowerCase() === e));
      emails.forEach((e, i) => {
        if (!people[i]) errors.push(`No employee with email ${e}`);
        else if (people[i].status !== 'ACTIVE' || !people[i].is_active) errors.push(`${e} is deactivated`);
      });
      if (errors.length) {
        results.push({ rowNumber, ok: false, errors });
        continue;
      }
      if (dryRun) {
        results.push({ rowNumber, ok: true });
        continue;
      }
      try {
        const { task } = await createTask(
          deps,
          a,
          {
            clientId: null,
            title,
            description: str(r.description),
            categoryId: cat?.id,
            priority,
            dueAt: dueDate ? bulkDueAt(dueDate, tz) : undefined,
            assigneeIds: people.length ? [...new Set(people.map((p) => p.id))] : [a.userId],
            tags: str(r.tags)?.split(/[;,]/).map((s) => s.trim()).filter(Boolean),
            source: 'bulk',
          },
          { requestId: req.id },
        );
        results.push({ rowNumber, ok: true, taskId: task.id, number: task.number });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        results.push({ rowNumber, ok: false, errors: e.fields ? Object.values(e.fields) : [e.message] });
      }
    }
    return { created: dryRun ? 0 : results.filter((x) => x.ok).length, failed: results.filter((x) => !x.ok).length, results };
  });
}
