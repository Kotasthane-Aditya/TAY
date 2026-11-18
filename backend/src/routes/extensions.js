// Deadline extension requests (contract v1 §9). Behaviour ported from the mock server.
import { requirePermission } from '../http/auth.js';
import { fail, forbidden, validate } from '../http/errors.js';
import { iso, isUuid, newId } from '../lib/ids.js';
import { logActivity, notify, usersWithPermission } from '../domain/activity.js';
import { getTask } from '../domain/tasks.js';
import { effectiveStatus, PRIORITY_OUT, STATUS_OUT } from '../domain/mappers.js';
import { asArray, callerTz, enqueueReminders, EXT_COLUMNS, fetchTask, fmtDate, isDate, lockTask, mapExtension, qMarks } from '../domain/taskCommands.js';

const EXT_STATUSES = ['pending', 'approved', 'rejected'];

export default async function extensionRoutes(app, deps) {
  const { db, cipher } = deps;

  app.get('/extensions', { preHandler: [app.authenticate] }, async (req) => {
    const q = req.query ?? {};
    const a = req.auth;
    const orgId = a.requireOrg();
    const mine = q.mine === 'true' || q.mine === true;
    // Without `mine` the list is the approver queue; non-approvers get an empty list (not 403).
    if (!mine && !a.can('extension.approve')) return [];
    const where = ['t.organization_id = UUID_TO_BIN(?)', "t.status <> 'CANCELLED'"];
    const params = [orgId];
    if (mine) {
      where.push('e.requested_by = UUID_TO_BIN(?)');
      params.push(a.userId);
    }
    const status = asArray(q.status);
    if (status) {
      const codes = status.filter((s) => EXT_STATUSES.includes(s)).map((s) => s.toUpperCase());
      if (!codes.length) where.push('1=0');
      else {
        where.push(`e.status IN (${qMarks(codes.length)})`);
        params.push(...codes);
      }
    }
    const [rows] = await db.query(
      `SELECT ${EXT_COLUMNS}, t.task_number, t.title task_title, t.priority task_priority, t.status task_status, t.due_at task_due_at,
              u.display_name requester_name
         FROM task_extensions e
         JOIN tasks t ON t.id = e.task_id
         JOIN users u ON u.id = e.requested_by
        WHERE ${where.join(' AND ')}
        ORDER BY e.created_at DESC`,
      params,
    );
    return rows.map((r) => ({
      ...mapExtension(r, cipher),
      task: {
        id: r.task_id,
        number: r.task_number ?? undefined,
        title: r.task_title,
        priority: PRIORITY_OUT[r.task_priority] ?? 'medium',
        status: STATUS_OUT[effectiveStatus(r.task_status, r.task_due_at)],
        dueAt: iso(r.task_due_at),
      },
      requesterName: r.requester_name ?? 'Unknown',
    }));
  });

  app.post('/extensions', { preHandler: [app.authenticate] }, async (req, reply) => {
    const b = req.body ?? {};
    const a = req.auth;
    const orgId = a.requireOrg();
    const ext = await db.transaction(async (tx) => {
      await lockTask(tx, orgId, b.taskId);
      const t = await getTask(deps, a, b.taskId, { q: tx });
      const requested = isDate(b.requestedDueAt) ? new Date(b.requestedDueAt) : null;
      validate({
        reason: (typeof b.reason !== 'string' || b.reason.trim().length < 5) && 'Give a short reason (at least 5 characters)',
        requestedDueAt: (!requested || (t.dueAt && requested <= new Date(t.dueAt))) && 'Pick a date after the current deadline',
      });
      const [pending] = await tx.query("SELECT 1 ok FROM task_extensions WHERE task_id = UUID_TO_BIN(?) AND status = 'PENDING' LIMIT 1", [t.id]);
      if (pending[0]) fail(409, 'DUPLICATE', 'An extension request is already pending for this task');
      const id = newId();
      const reason = b.reason.trim();
      await tx.query(
        `INSERT INTO task_extensions (id, task_id, requested_by, current_due_at, requested_due_at, reason_encrypted, status)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, 'PENDING')`,
        [id, t.id, a.userId, t.dueAt ? new Date(t.dueAt) : null, requested, cipher.encrypt(reason)],
      );
      const to = requested.toISOString();
      await logActivity(tx, {
        orgId, taskId: t.id, type: 'extension_requested', actorId: a.userId, requestId: req.id,
        message: `Requested extension to ${fmtDate(to, callerTz(a), false)}`, meta: { reason, from: t.dueAt, to },
      });
      const approvers = await usersWithPermission(tx, orgId, 'extension.approve');
      await notify(tx, {
        orgId, userIds: approvers, actorId: a.userId, title: 'Extension requested',
        body: `${a.user?.name ?? 'Someone'} requested more time on ${t.number ?? t.title}`, type: 'extension', link: '/admin/extensions',
      });
      const [rows] = await tx.query(`SELECT ${EXT_COLUMNS} FROM task_extensions e WHERE e.id = UUID_TO_BIN(?)`, [id]);
      return mapExtension(rows[0], cipher);
    });
    reply.code(201);
    return ext;
  });

  app.post('/extensions/:id/decision', { preHandler: [app.authenticate, requirePermission('extension.approve')] }, async (req) => {
    const b = req.body ?? {};
    const a = req.auth;
    const orgId = a.requireOrg();
    const id = req.params.id;
    if (!isUuid(id)) fail(404, 'NOT_FOUND', 'Request not found');
    let movedTask = null;
    const ext = await db.transaction(async (tx) => {
      const [rows] = await tx.query(
        `SELECT ${EXT_COLUMNS} FROM task_extensions e JOIN tasks t ON t.id = e.task_id
          WHERE e.id = UUID_TO_BIN(?) AND t.organization_id = UUID_TO_BIN(?) AND t.status <> 'CANCELLED' FOR UPDATE`,
        [id, orgId],
      );
      if (!rows[0]) fail(404, 'NOT_FOUND', 'Request not found');
      const e = mapExtension(rows[0], cipher);
      if (e.requestedBy === a.userId) forbidden('You cannot approve your own request');
      if (e.status !== 'pending') fail(409, 'DUPLICATE', 'This request was already decided');
      validate({
        decision: !['approved', 'rejected'].includes(b.decision) && 'Choose approve or reject',
        approvedDueAt: b.approvedDueAt !== undefined && b.approvedDueAt !== null && b.approvedDueAt !== '' && !isDate(b.approvedDueAt) && 'Invalid date',
      });
      const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : undefined;
      if (b.decision === 'rejected') validate({ note: !note && 'Explain why the request is rejected' });

      const t = await fetchTask(deps, tx, orgId, e.taskId);
      await tx.query(
        'UPDATE task_extensions SET status = ?, decided_by = UUID_TO_BIN(?), decided_at = ?, decision_note = ? WHERE id = UUID_TO_BIN(?)',
        [b.decision.toUpperCase(), a.userId, new Date(), note ?? null, id],
      );
      if (b.decision === 'approved') {
        const newDue = (b.approvedDueAt ? new Date(b.approvedDueAt) : new Date(e.requestedDueAt)).toISOString();
        await logActivity(tx, {
          orgId, taskId: t.id, type: 'deadline_changed', actorId: a.userId, requestId: req.id,
          message: 'Deadline extended (approved request)', meta: { from: t.dueAt, to: newDue, reason: e.reason },
        });
        const sets = ['due_at = ?', 'version = version + 1', 'updated_at = CURRENT_TIMESTAMP'];
        if (t.status === 'overdue') sets.push("status = 'PENDING'");
        await tx.query(`UPDATE tasks SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [new Date(newDue), t.id]);
        movedTask = { id: t.id, orgId: t.orgId ?? orgId, version: t.version + 1 };
      }
      await logActivity(tx, {
        orgId, taskId: t.id, type: b.decision === 'approved' ? 'extension_approved' : 'extension_rejected', actorId: a.userId, requestId: req.id,
        message: `Extension ${b.decision}`, meta: { reason: note },
      });
      await notify(tx, {
        orgId, userIds: [e.requestedBy], actorId: a.userId, title: `Extension ${b.decision}`,
        body: `${t.number ?? t.title}${note ? ` — ${note}` : ''}`, type: 'extension', link: `/app/tasks/${t.id}`,
      });
      const [fresh] = await tx.query(`SELECT ${EXT_COLUMNS} FROM task_extensions e WHERE e.id = UUID_TO_BIN(?)`, [id]);
      return mapExtension(fresh[0], cipher);
    });
    if (movedTask) enqueueReminders(deps, movedTask);
    return ext;
  });
}
