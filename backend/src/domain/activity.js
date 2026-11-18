// Task activity is stored in the immutable audit_events table:
//   action = activity type (upper-case), after_json = { message, meta }.
// In-app notifications go to `notifications`; channel delivery (push/email/SMS) is the worker's job.
import { iso, json, newId } from '../lib/ids.js';

export const ACTIVITY_TYPES = [
  'created', 'updated', 'status_changed', 'deadline_changed', 'snoozed', 'assigned', 'extension_requested',
  'extension_approved', 'extension_rejected', 'completed', 'carried_forward', 'escalated', 'follow_up', 'comment', 'attachment',
];

export async function logActivity(q, { orgId, taskId, type, actorId, message, meta, before, requestId }) {
  await q.query(
    `INSERT INTO audit_events (id, organization_id, actor_user_id, entity_type, entity_id, action, before_json, after_json, request_id)
     VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), 'TASK', UUID_TO_BIN(?), ?, ?, ?, ?)`,
    [newId(), orgId, actorId === 'system' ? null : actorId, taskId, type.toUpperCase(), before ? JSON.stringify(before) : null, JSON.stringify({ message, meta: meta ?? undefined }), requestId ?? null],
  );
}

export async function listActivity(q, orgId, taskId) {
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(actor_user_id) actor_id, action, after_json, created_at
       FROM audit_events WHERE organization_id = UUID_TO_BIN(?) AND entity_type = 'TASK' AND entity_id = UUID_TO_BIN(?)
      ORDER BY created_at DESC, id`,
    [orgId, taskId],
  );
  return rows.map((r) => {
    const after = json(r.after_json, {});
    const type = r.action.toLowerCase();
    return {
      id: r.id,
      taskId,
      type: ACTIVITY_TYPES.includes(type) ? type : type === 'task_created' ? 'created' : 'updated',
      actorId: r.actor_id ?? 'system',
      at: iso(r.created_at),
      message: after.message ?? r.action.replace(/_/g, ' ').toLowerCase(),
      meta: after.meta,
    };
  });
}

/** In-app notification for each distinct recipient (skips the actor). */
export async function notify(q, { orgId, userIds, actorId, title, body, type, link }) {
  const recipients = [...new Set(userIds)].filter((u) => u && u !== actorId);
  for (const userId of recipients) {
    await q.query(
      `INSERT INTO notifications (id, organization_id, user_id, title, body, type, link) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?)`,
      [newId(), orgId, userId, title.slice(0, 200), body.slice(0, 1000), type, link ?? null],
    );
  }
}

/** Users in the org holding a permission (e.g. approvers for extension requests). */
export async function usersWithPermission(q, orgId, code) {
  const [rows] = await q.query(
    `SELECT DISTINCT BIN_TO_UUID(mr.user_id) id FROM membership_roles mr
       JOIN role_permissions rp ON rp.role_id = mr.role_id JOIN permissions p ON p.id = rp.permission_id
       JOIN organization_memberships m ON m.organization_id = mr.organization_id AND m.user_id = mr.user_id
      WHERE mr.organization_id = UUID_TO_BIN(?) AND p.code = ? AND m.is_active = 1`,
    [orgId, code],
  );
  return rows.map((r) => r.id);
}
