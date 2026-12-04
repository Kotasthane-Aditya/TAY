// Background automation jobs (reminder, escalation and carry-forward engines; contract §18).
// Each job is a plain async function of ({ db, log, now }) so it can run from the BullMQ worker,
// from `node src/scripts/run-job.js <name>` (no Redis needed) or from tests.
//
// Channel delivery: jobs write notification_deliveries rows (status QUEUED) per enabled rule
// channel. Actually sending push (Firebase) / email / SMS is an adapter that is not built yet
// (TODO: a 'send-deliveries' job that picks QUEUED rows, calls the provider and marks SENT/FAILED).
// Channels the recipient switched off in notificationPrefs are recorded as FAILED/USER_OPTED_OUT
// so the same reminder is not re-evaluated every run.
import { logActivity, notify, usersWithPermission } from '../domain/activity.js';
import { computeCelebrations, loadCelebrationRows } from '../domain/celebrations.js';
import { mapEntry as mapPersonalEntry } from '../domain/personalCelebrations.js';
import { todayIn } from '../lib/dates.js';
import { json, newId } from '../lib/ids.js';
import { fromWall, isValidTimezone, toWall, wallAddDays, wallDateString, wallStartOfDay, wallYmd } from '../lib/timezone.js';

const OPEN = "('PENDING','IN_PROGRESS','OVERDUE')";
const CHANNELS = ['push', 'email', 'sms'];
const DEFAULT_PREFS = { push: true, email: true, sms: false };
const ASSIGNEES_SQL = '(SELECT GROUP_CONCAT(BIN_TO_UUID(ta.user_id)) FROM task_assignees ta WHERE ta.task_id = t.id) assignee_ids';
const inList = (n) => Array.from({ length: n }, () => 'UUID_TO_BIN(?)').join(',');
const tzOf = (tz) => (isValidTimezone(tz) ? tz : 'UTC');
const label = (t) => (t.task_number ? `${t.task_number} · ${t.title}` : t.title);
const linkOf = (taskId) => `/app/tasks/${taskId}`;
const assigneesOf = (row) => (row.assignee_ids ? String(row.assignee_ids).split(',') : [row.owner_id]);

function localTime(date, tz) {
  const w = toWall(new Date(date), tz);
  return `${wallDateString(w)}, ${String(w.getUTCHours()).padStart(2, '0')}:${String(w.getUTCMinutes()).padStart(2, '0')}`;
}

function ruleChannels(raw) {
  return [...new Set(json(raw, []).map((c) => String(c).toLowerCase()))].filter((c) => CHANNELS.includes(c));
}

/** Writes one notification_deliveries row per (recipient, channel). Returns the number QUEUED. */
export async function enqueueDeliveries(q, { orgId, taskId, userIds, channels, template, payload, log }) {
  const recipients = [...new Set(userIds)].filter(Boolean);
  if (!recipients.length || !channels.length) return 0;
  const [users] = await q.query(`SELECT BIN_TO_UUID(id) id, notification_prefs FROM users WHERE id IN (${inList(recipients.length)})`, recipients);
  const prefs = new Map(users.map((u) => [u.id, { ...DEFAULT_PREFS, ...json(u.notification_prefs, {}) }]));
  let queued = 0;
  for (const userId of recipients) {
    const p = prefs.get(userId);
    if (!p) continue;
    for (const channel of channels) {
      const allowed = p[channel] !== false;
      await q.query(
        `INSERT INTO notification_deliveries (id, organization_id, task_id, recipient_user_id, channel, template_code, payload, status, error_code)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?)`,
        [newId(), orgId, taskId ?? null, userId, channel.toUpperCase(), template, JSON.stringify(payload), allowed ? 'QUEUED' : 'FAILED', allowed ? null : 'USER_OPTED_OUT'],
      );
      if (allowed) queued++;
    }
  }
  if (queued) log?.info?.({ template, taskId, queued }, 'deliveries queued (channel adapters not configured yet)');
  return queued;
}

// ---------------------------------------------------------------------------
// refresh-overdue: open tasks past their deadline become OVERDUE.
export async function refreshOverdue({ db, log, now = new Date() }) {
  const [res] = await db.query(
    "UPDATE tasks SET status = 'OVERDUE', version = version + 1 WHERE status IN ('PENDING','IN_PROGRESS') AND due_at IS NOT NULL AND due_at < ?",
    [now],
  );
  log?.info?.({ updated: res.affectedRows }, 'refresh-overdue');
  return { updated: res.affectedRows };
}

// ---------------------------------------------------------------------------
// carry-forward: per org with carry_forward.enabled, open tasks due before the start of the
// org-local period are carried into it (once per to_period thanks to uq_carry_period).
export async function carryForward({ db, log, now = new Date() }) {
  const [orgs] = await db.query("SELECT BIN_TO_UUID(id) id, timezone, carry_forward FROM organizations WHERE status = 'ACTIVE'");
  let carried = 0;
  for (const org of orgs) {
    const cfg = { enabled: true, period: 'daily', agingThreshold: 3, ...json(org.carry_forward, {}) };
    if (!cfg.enabled) continue;
    const tz = tzOf(org.timezone);
    const today = wallStartOfDay(toWall(now, tz));
    const weekly = cfg.period === 'weekly';
    if (weekly && today.getUTCDay() !== 1) continue; // weekly periods roll over on Monday
    const fromPeriod = wallYmd(wallAddDays(today, weekly ? -7 : -1));
    const toPeriod = wallYmd(today);
    const threshold = Number(cfg.agingThreshold) || 3;
    const [tasks] = await db.query(
      `SELECT BIN_TO_UUID(t.id) id, t.title, t.task_number, BIN_TO_UUID(t.owner_user_id) owner_id, ${ASSIGNEES_SQL}
         FROM tasks t WHERE t.organization_id = UUID_TO_BIN(?) AND t.status IN ${OPEN} AND t.due_at IS NOT NULL AND t.due_at < ?`,
      [org.id, fromWall(today, tz)],
    );
    for (const task of tasks) {
      const done = await db.transaction(async (tx) => {
        const [ins] = await tx.query(
          `INSERT IGNORE INTO task_carry_forwards (id, task_id, from_period, to_period, carry_count)
           SELECT UUID_TO_BIN(?), t.id, ?, ?, t.carry_forward_count + 1 FROM tasks t WHERE t.id = UUID_TO_BIN(?)`,
          [newId(), fromPeriod, toPeriod, task.id],
        );
        if (!ins.affectedRows) return false; // already carried into this period
        await tx.query('UPDATE tasks SET carry_forward_count = carry_forward_count + 1, version = version + 1 WHERE id = UUID_TO_BIN(?)', [task.id]);
        const [rows] = await tx.query('SELECT carry_forward_count n FROM tasks WHERE id = UUID_TO_BIN(?)', [task.id]);
        const n = Number(rows[0]?.n ?? 0);
        await logActivity(tx, { orgId: org.id, taskId: task.id, type: 'carried_forward', actorId: 'system', message: `Carried forward (${n})`, meta: { from: fromPeriod, to: toPeriod } });
        if (n === threshold) {
          await notify(tx, {
            orgId: org.id,
            userIds: [task.owner_id, ...assigneesOf(task)],
            title: 'Aging task',
            body: `${label(task)} has been carried forward ${n} times`,
            type: 'system',
            link: linkOf(task.id),
          });
        }
        return true;
      });
      if (done) carried++;
    }
  }
  log?.info?.({ carried }, 'carry-forward');
  return { carried };
}

// ---------------------------------------------------------------------------
// escalate-overdue: per org rule task_overdue with escalate_after_hours.
async function managersOf(q, orgId, userIds) {
  if (!userIds.length) return [];
  const [rows] = await q.query(
    `SELECT DISTINCT BIN_TO_UUID(m.manager_user_id) id FROM organization_memberships m
       JOIN organization_memberships mm ON mm.organization_id = m.organization_id AND mm.user_id = m.manager_user_id AND mm.is_active = 1
      WHERE m.organization_id = UUID_TO_BIN(?) AND m.manager_user_id IS NOT NULL AND m.user_id IN (${inList(userIds.length)})`,
    [orgId, ...userIds],
  );
  return rows.map((r) => r.id);
}

export async function escalateOverdue({ db, log, now = new Date() }) {
  const [rules] = await db.query(
    `SELECT BIN_TO_UUID(r.organization_id) org_id, r.escalate_after_hours, r.escalate_to, r.channels
       FROM notification_rules r JOIN organizations o ON o.id = r.organization_id
      WHERE r.event = 'task_overdue' AND r.enabled = 1 AND r.escalate_after_hours IS NOT NULL AND o.status = 'ACTIVE'`,
  );
  let escalated = 0;
  for (const rule of rules) {
    const hours = Number(rule.escalate_after_hours);
    const orgId = rule.org_id;
    const channels = ruleChannels(rule.channels);
    const [tasks] = await db.query(
      `SELECT BIN_TO_UUID(t.id) id, t.title, t.task_number, t.due_at, BIN_TO_UUID(t.owner_user_id) owner_id, ${ASSIGNEES_SQL}
         FROM tasks t WHERE t.organization_id = UUID_TO_BIN(?) AND t.escalated = 0 AND t.status IN ${OPEN}
          AND t.due_at IS NOT NULL AND t.due_at < ?`,
      [orgId, new Date(now.getTime() - hours * 36e5)],
    );
    for (const task of tasks) {
      const ok = await db.transaction(async (tx) => {
        const [upd] = await tx.query(
          `UPDATE tasks SET escalated = 1, status = IF(status IN ('PENDING','IN_PROGRESS'), 'OVERDUE', status), version = version + 1
            WHERE id = UUID_TO_BIN(?) AND escalated = 0`,
          [task.id],
        );
        if (!upd.affectedRows) return false;
        const assignees = assigneesOf(task);
        let recipients = rule.escalate_to === 'admin' ? [] : await managersOf(tx, orgId, assignees);
        if (!recipients.length) recipients = await usersWithPermission(tx, orgId, 'org.manage');
        await logActivity(tx, {
          orgId, taskId: task.id, type: 'escalated', actorId: 'system',
          message: `Escalated to ${rule.escalate_to === 'admin' ? 'admins' : 'manager'} after ${hours} h overdue`,
          meta: { escalateTo: rule.escalate_to ?? 'manager', afterHours: hours },
        });
        const link = linkOf(task.id);
        await notify(tx, { orgId, userIds: recipients, title: 'Task escalated', body: `${label(task)} has been overdue for more than ${hours} h`, type: 'task_overdue', link });
        await notify(tx, { orgId, userIds: assignees, title: 'Task overdue', body: `${label(task)} is past its deadline and was escalated`, type: 'task_overdue', link });
        const payload = { taskId: task.id, title: label(task), link, dueAt: task.due_at ? new Date(task.due_at).toISOString() : null };
        await enqueueDeliveries(tx, { orgId, taskId: task.id, userIds: recipients, channels, template: 'task_escalated', payload, log });
        await enqueueDeliveries(tx, { orgId, taskId: task.id, userIds: assignees, channels, template: 'task_overdue', payload, log });
        return true;
      });
      if (ok) escalated++;
    }
  }
  log?.info?.({ escalated }, 'escalate-overdue');
  return { escalated };
}

// ---------------------------------------------------------------------------
// due-notifications: deadline_approaching (leadMinutes before dueAt) and follow_up_due.
// Deduplicated per (template, task, recipient, dueAt) through notification_deliveries, so a
// changed deadline / rescheduled follow-up notifies again.
async function sentKeys(q, orgId, template, taskIds) {
  if (!taskIds.length) return new Set();
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(task_id) task_id, BIN_TO_UUID(recipient_user_id) user_id, payload
       FROM notification_deliveries WHERE organization_id = UUID_TO_BIN(?) AND template_code = ? AND task_id IN (${inList(taskIds.length)})`,
    [orgId, template, ...taskIds],
  );
  // payload is TEXT on MySQL 5.5, so the dueAt key is read in JS rather than with JSON_EXTRACT.
  return new Set(rows.map((r) => `${r.task_id}|${r.user_id}|${json(r.payload, {}).dueAt}`));
}

async function rulesFor(db, event) {
  const [rules] = await db.query(
    `SELECT BIN_TO_UUID(r.organization_id) org_id, r.lead_minutes, r.channels, o.timezone
       FROM notification_rules r JOIN organizations o ON o.id = r.organization_id
      WHERE r.event = ? AND r.enabled = 1 AND o.status = 'ACTIVE'`,
    [event],
  );
  return rules.map((r) => ({ ...r, channels: ruleChannels(r.channels), lead: Math.max(Number(r.lead_minutes) || 0, 5), tz: tzOf(r.timezone) }));
}

async function deliverOnce(db, { orgId, template, items, title, body, type, log }) {
  // items: [{ taskId, dueAt(ISO), recipients[], payload }]
  const seen = await sentKeys(db, orgId, template, [...new Set(items.map((i) => i.taskId))]);
  let sent = 0;
  for (const item of items) {
    const fresh = item.recipients.filter((u) => !seen.has(`${item.taskId}|${u}|${item.dueAt}`));
    if (!fresh.length) continue;
    await db.transaction(async (tx) => {
      await notify(tx, { orgId, userIds: fresh, title, body: body(item), type, link: linkOf(item.taskId) });
      await enqueueDeliveries(tx, { orgId, taskId: item.taskId, userIds: fresh, channels: item.channels, template, payload: item.payload, log });
    });
    for (const u of fresh) seen.add(`${item.taskId}|${u}|${item.dueAt}`);
    sent += fresh.length;
  }
  return sent;
}

export async function dueNotifications({ db, log, now = new Date() }) {
  let deadlines = 0;
  let followUps = 0;

  for (const rule of await rulesFor(db, 'deadline_approaching')) {
    if (!rule.channels.length) continue;
    const [tasks] = await db.query(
      `SELECT BIN_TO_UUID(t.id) id, t.title, t.task_number, t.due_at, BIN_TO_UUID(t.owner_user_id) owner_id, ${ASSIGNEES_SQL}
         FROM tasks t WHERE t.organization_id = UUID_TO_BIN(?) AND t.status IN ('PENDING','IN_PROGRESS')
          AND t.due_at > ? AND t.due_at <= ? AND (t.snoozed_until IS NULL OR t.snoozed_until <= ?)`,
      [rule.org_id, now, new Date(now.getTime() + rule.lead * 60000), now],
    );
    const items = tasks.map((t) => {
      const dueAt = new Date(t.due_at).toISOString();
      return {
        taskId: t.id, dueAt, recipients: assigneesOf(t), channels: rule.channels,
        label: label(t), when: localTime(t.due_at, rule.tz),
        payload: { taskId: t.id, title: label(t), link: linkOf(t.id), dueAt },
      };
    });
    deadlines += await deliverOnce(db, {
      orgId: rule.org_id, template: 'deadline_approaching', items, type: 'deadline_approaching', log,
      title: 'Deadline approaching', body: (i) => `${i.label} is due ${i.when}`,
    });
  }

  for (const rule of await rulesFor(db, 'follow_up_due')) {
    if (!rule.channels.length) continue;
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(t.id) id, t.title, t.task_number, f.note, f.due_at, BIN_TO_UUID(t.owner_user_id) owner_id, ${ASSIGNEES_SQL}
         FROM task_follow_ups f JOIN tasks t ON t.id = f.task_id
        WHERE t.organization_id = UUID_TO_BIN(?) AND t.status IN ${OPEN} AND f.status IN ('PENDING','RESCHEDULED')
          AND f.due_at <= ? AND f.due_at > ?`,
      [rule.org_id, new Date(now.getTime() + rule.lead * 60000), new Date(now.getTime() - 7 * 864e5)],
    );
    const items = rows.map((t) => {
      const dueAt = new Date(t.due_at).toISOString();
      return {
        taskId: t.id, dueAt, recipients: [...new Set([t.owner_id, ...assigneesOf(t)])], channels: rule.channels,
        label: label(t), note: t.note, when: localTime(t.due_at, rule.tz),
        payload: { taskId: t.id, title: label(t), note: t.note, link: linkOf(t.id), dueAt },
      };
    });
    followUps += await deliverOnce(db, {
      orgId: rule.org_id, template: 'follow_up_due', items, type: 'follow_up_due', log,
      title: 'Follow-up due', body: (i) => `${i.note || 'Follow up'} — ${i.label} (${i.when})`,
    });
  }

  log?.info?.({ deadlines, followUps }, 'due-notifications');
  return { deadlines, followUps };
}

// ---------------------------------------------------------------------------
// schedule-task-reminders: enqueued by the API on task create/update. due-notifications polls
// every 5 minutes and covers it, so this is intentionally a no-op.
export async function scheduleTaskReminders({ log, data }) {
  log?.debug?.({ taskId: data?.taskId }, 'schedule-task-reminders: handled by due-notifications');
  return { skipped: true };
}

// ---------------------------------------------------------------------------
// celebrations: daily (08:00). Today's birthdays and work anniversaries (org timezone) become in-app
// notifications for people with employee.manage or task.view_all. Deduplicated per
// (recipient, kind, celebrant, date) through notification_deliveries (template 'celebration', PUSH).
export async function celebrations({ db, log, now = new Date() }) {
  const [orgs] = await db.query("SELECT BIN_TO_UUID(id) id, name, timezone FROM organizations WHERE status = 'ACTIVE' AND account_type = 'BUSINESS'");
  let notified = 0;
  for (const org of orgs) {
    const today = todayIn(tzOf(org.timezone), now);
    const { birthdays, anniversaries } = computeCelebrations(await loadCelebrationRows(db, org.id), today, 0);
    const items = [
      ...birthdays.map((b) => ({ kind: 'birthday', ...b, title: `🎂 Today is ${b.name}'s birthday`, body: `Wish ${b.name.split(' ')[0]} a happy birthday!` })),
      ...anniversaries.map((a) => ({
        kind: 'anniversary', ...a,
        title: `🎉 ${a.name} completes ${a.years} year${a.years === 1 ? '' : 's'} at ${org.name} today`,
        body: `Congratulate ${a.name.split(' ')[0]} on ${a.years} year${a.years === 1 ? '' : 's'} with the team.`,
      })),
    ];
    if (!items.length) continue;
    const recipients = [...new Set([...(await usersWithPermission(db, org.id, 'employee.manage')), ...(await usersWithPermission(db, org.id, 'task.view_all'))])];
    if (!recipients.length) continue;
    const [sent] = await db.query(
      `SELECT BIN_TO_UUID(recipient_user_id) user_id, payload FROM notification_deliveries
        WHERE organization_id = UUID_TO_BIN(?) AND template_code = 'celebration' AND created_at >= ?`,
      [org.id, new Date(now.getTime() - 3 * 864e5)],
    );
    const seen = new Set(sent.map((r) => `${r.user_id}|${json(r.payload, {}).key}`));
    for (const item of items) {
      const key = `${item.kind}:${item.userId}:${item.date}`;
      // The person being celebrated does not get their own reminder.
      const fresh = recipients.filter((u) => u !== item.userId && !seen.has(`${u}|${key}`));
      if (!fresh.length) continue;
      await db.transaction(async (tx) => {
        await notify(tx, { orgId: org.id, userIds: fresh, title: item.title, body: item.body, type: 'system', link: '/admin/celebrations' });
        await enqueueDeliveries(tx, {
          orgId: org.id, userIds: fresh, channels: ['push'], template: 'celebration', log,
          payload: { key, kind: item.kind, userId: item.userId, name: item.name, date: item.date, years: item.years, title: item.title, link: '/admin/celebrations' },
        });
      });
      for (const u of fresh) seen.add(`${u}|${key}`);
      notified += fresh.length;
    }
  }
  log?.info?.({ notified }, 'celebrations');
  return { notified };
}

// personal-celebrations: daily (08:00). Dates people saved under "My birthdays & anniversaries" become an in-app
// notification (and a queued push) for their owner on the day, in the owner's timezone. Deduplicated per (entry, date).
export async function personalCelebrations({ db, log, now = new Date() }) {
  let rows;
  try {
    const [r] = await db.query(
      `SELECT BIN_TO_UUID(p.id) id, p.kind, p.name, p.event_month, p.event_day, p.event_year, p.note, p.source, p.created_at,
              BIN_TO_UUID(p.user_id) owner_id, u.preferred_timezone tz, BIN_TO_UUID(u.default_organization_id) org_id
         FROM personal_celebrations p JOIN users u ON u.id = p.user_id
        WHERE u.status = 'ACTIVE' AND u.default_organization_id IS NOT NULL`,
    );
    rows = r;
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return { skipped: true };
    throw e;
  }
  const [sent] = await db.query(
    `SELECT payload FROM notification_deliveries WHERE template_code = 'personal_celebration' AND created_at >= ?`,
    [new Date(now.getTime() - 3 * 864e5)],
  );
  const seen = new Set(sent.map((x) => json(x.payload, {}).key));
  let notified = 0;
  for (const row of rows) {
    const today = todayIn(tzOf(row.tz), now);
    const item = mapPersonalEntry(row, today);
    if (item.daysAway !== 0) continue;
    const key = `${row.id}:${item.date}`;
    if (seen.has(key)) continue;
    const birthday = item.kind === 'birthday';
    const title = birthday ? `🎂 Today is ${item.name}'s birthday` : `🎉 Today is ${item.name}'s anniversary`;
    const body = birthday ? `Don't forget to wish ${item.name} a happy birthday!` : `Don't forget to congratulate ${item.name} on the anniversary!`;
    await db.transaction(async (tx) => {
      await notify(tx, { orgId: row.org_id, userIds: [row.owner_id], title, body, type: 'system', link: '/app/celebrations' });
      await enqueueDeliveries(tx, { orgId: row.org_id, userIds: [row.owner_id], channels: ['push'], template: 'personal_celebration', log, payload: { key, kind: item.kind, name: item.name, date: item.date, title, link: '/app/celebrations' } });
    });
    seen.add(key);
    notified++;
  }
  log?.info?.({ notified }, 'personal-celebrations');
  return { notified };
}

export const JOBS = {
  'refresh-overdue': refreshOverdue,
  'carry-forward': carryForward,
  'escalate-overdue': escalateOverdue,
  'due-notifications': dueNotifications,
  'schedule-task-reminders': scheduleTaskReminders,
  celebrations,
  'personal-celebrations': personalCelebrations,
};

/** Repeatable schedules registered by the worker (queue → scheduler id → repeat options). */
export const SCHEDULES = [
  { queue: 'automation', id: 'refresh-overdue', repeat: { every: 5 * 60_000 } },
  { queue: 'automation', id: 'carry-forward', repeat: { pattern: '5 0 * * *' } },
  { queue: 'automation', id: 'escalate-overdue', repeat: { every: 15 * 60_000 } },
  { queue: 'reminders', id: 'due-notifications', repeat: { every: 5 * 60_000 } },
  // 08:00 every day in DEFAULT_TIMEZONE (the worker adds tz to cron patterns).
  { queue: 'automation', id: 'celebrations', repeat: { pattern: '0 8 * * *' } },
  { queue: 'automation', id: 'personal-celebrations', repeat: { pattern: '0 8 * * *' } },
];

export async function runJob(name, deps) {
  const fn = JOBS[name];
  if (!fn) throw new Error(`Unknown job "${name}". Known jobs: ${Object.keys(JOBS).join(', ')}`);
  return fn({ now: new Date(), ...deps });
}
