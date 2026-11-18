// In-app notification feed (doc 04 §19) and per-org notification rules (§18).
import { z } from 'zod';
import { fail, forbidden, notFound, parse } from '../http/errors.js';
import { iso, isUuid, json } from '../lib/ids.js';

const CHANNELS = ['push', 'email', 'sms'];
const EVENT_ORDER = `FIELD(event, 'task_assigned', 'deadline_approaching', 'follow_up_due', 'task_overdue', 'task_updated')`;

const RULE_SELECT = `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(organization_id) org_id, event, channels, lead_minutes, escalate_after_hours, escalate_to, enabled
  FROM notification_rules`;

const ruleSchema = z.object({
  event: z.string().optional(),
  channels: z
    .array(z.enum(CHANNELS, { errorMap: () => ({ message: 'Channels must be push, email or sms' }) }), { invalid_type_error: 'Pick at least one channel' })
    .optional(),
  leadMinutes: z.number({ invalid_type_error: 'Enter a number of minutes' }).int('Enter a whole number').min(0, 'Must be 0 or more').max(43200, 'Use at most 30 days').optional(),
  escalateAfterHours: z.number({ invalid_type_error: 'Enter a number of hours' }).int('Enter a whole number').min(1, 'Must be at least 1 hour').max(720, 'Use at most 30 days').nullish(),
  escalateTo: z.enum(['manager', 'admin'], { errorMap: () => ({ message: 'Escalate to manager or admin' }) }).nullish(),
  enabled: z.boolean({ invalid_type_error: 'Must be true or false' }).optional(),
});

function mapRule(row) {
  return {
    id: row.id,
    orgId: row.org_id,
    event: row.event,
    channels: json(row.channels, []),
    leadMinutes: Number(row.lead_minutes),
    escalateAfterHours: row.escalate_after_hours ?? undefined,
    escalateTo: row.escalate_to ?? undefined,
    enabled: !!row.enabled,
  };
}

const mapNotification = (row) => ({
  id: row.id,
  userId: row.user_id,
  title: row.title,
  body: row.body,
  type: row.type,
  read: row.read_at != null,
  at: iso(row.created_at),
  link: row.link ?? undefined,
});

export default async function notificationsRoutes(app, { db }) {
  const auth = { preHandler: app.authenticate };

  // ---------- feed ----------
  // Scoped to the caller AND the workspace they are signed in to (tenant isolation).
  app.get('/notifications', auth, async (req) => {
    const orgId = req.auth.orgId;
    if (!orgId) return [];
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(user_id) user_id, title, body, type, link, read_at, created_at
         FROM notifications WHERE user_id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)
        ORDER BY created_at DESC LIMIT 200`,
      [req.auth.userId, orgId],
    );
    return rows.map(mapNotification);
  });

  // Unknown or foreign ids are silently ignored (contract: no 404).
  app.post('/notifications/:id/read', auth, async (req) => {
    const { id } = req.params;
    if (isUuid(id)) {
      await db.query('UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?) AND read_at IS NULL', [id, req.auth.userId]);
    }
    return { ok: true };
  });

  app.post('/notifications/read-all', auth, async (req) => {
    const orgId = req.auth.orgId;
    if (orgId) {
      await db.query(
        'UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?) AND read_at IS NULL',
        [req.auth.userId, orgId],
      );
    }
    return { ok: true };
  });

  // ---------- rules ----------
  async function loadRule(orgId, id) {
    if (!isUuid(id)) return undefined;
    const [rows] = await db.query(`${RULE_SELECT} WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`, [id, orgId]);
    return rows[0] ? mapRule(rows[0]) : undefined;
  }

  app.get('/notification-rules', auth, async (req) => {
    const orgId = req.auth.requireBusiness();
    const [rows] = await db.query(`${RULE_SELECT} WHERE organization_id = UUID_TO_BIN(?) ORDER BY ${EVENT_ORDER}`, [orgId]);
    return rows.map(mapRule);
  });

  app.put('/notification-rules/:id', auth, async (req) => {
    const orgId = req.auth.requireBusiness();
    if (!req.auth.can('notification_rules.manage')) forbidden('Missing permission: notification_rules.manage');
    const rule = await loadRule(orgId, req.params.id);
    if (!rule) notFound('Rule');
    const b = parse(ruleSchema, req.body);
    // One rule per event per org: the event itself is fixed.
    if (b.event !== undefined && b.event !== rule.event) fail(422, 'VALIDATION_FAILED', 'The event of a rule cannot be changed', { fields: { event: 'Cannot be changed' } });

    // Whitelisted merge over the stored rule (never the raw body).
    const next = {
      channels: b.channels ? [...new Set(b.channels)] : rule.channels,
      leadMinutes: b.leadMinutes ?? rule.leadMinutes,
      enabled: b.enabled ?? rule.enabled,
      escalateAfterHours: b.escalateAfterHours !== undefined ? b.escalateAfterHours : rule.escalateAfterHours ?? null,
      escalateTo: b.escalateTo !== undefined ? b.escalateTo : rule.escalateTo ?? null,
    };
    if (next.enabled && !next.channels.length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { channels: 'Pick at least one channel' } });
    // Escalation only applies to overdue tasks.
    if (rule.event !== 'task_overdue') {
      next.escalateAfterHours = null;
      next.escalateTo = null;
    }

    await db.query(
      `UPDATE notification_rules SET channels = ?, lead_minutes = ?, escalate_after_hours = ?, escalate_to = ?, enabled = ?
        WHERE id = UUID_TO_BIN(?) AND organization_id = UUID_TO_BIN(?)`,
      [JSON.stringify(next.channels), next.leadMinutes, next.escalateAfterHours ?? null, next.escalateTo ?? null, next.enabled ? 1 : 0, rule.id, orgId],
    );
    return loadRule(orgId, rule.id);
  });
}
