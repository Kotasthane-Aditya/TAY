// Dashboards and reports (docs/04-API-SERVICE-CONTRACTS.md §11–12).
// Ported from the client's mock server: same stats(), turnaround and grouping rules.
// Calendar bucketing (today, trend days, report periods) uses the caller's timezone.
import { requirePermission } from '../http/auth.js';
import { fail } from '../http/errors.js';
import { loadTasks } from '../domain/tasks.js';
import { listOrgUsers, userNames } from '../domain/users.js';
import { json } from '../lib/ids.js';
import {
  fromWall, isValidTimezone, toWall, wallAddDays, wallDdMmm, wallDdMmmYyyy, wallEndOfDay, wallMmmYyyy, wallOf, wallStartOfDay, wallStartOfWeek, wallYmd,
} from '../lib/timezone.js';

const PRIORITIES = ['high', 'medium', 'low'];
const STATUSES = ['pending', 'in_progress', 'completed', 'overdue'];
const MINE_SQL = '(t.owner_user_id = UUID_TO_BIN(?) OR EXISTS (SELECT 1 FROM task_assignees ma WHERE ma.task_id = t.id AND ma.user_id = UUID_TO_BIN(?)))';

const ms = (iso) => (iso ? new Date(iso).getTime() : NaN);
const pct = (num, den, empty) => (den ? Math.round((num / den) * 100) : empty);
const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
const onTime = (t) => !t.dueAt || (t.completedAt && ms(t.completedAt) <= ms(t.dueAt));
/** completedAt − createdAt in whole hours, minimum 1 (date-fns differenceInHours truncates). */
const turnaroundHours = (t) => (t.completedAt ? Math.max(Math.trunc((ms(t.completedAt) - ms(t.createdAt)) / 36e5), 1) : undefined);

function asArray(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const list = (Array.isArray(v) ? v : [v]).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
  return list.length ? list : undefined;
}

const userTz = (auth) => [auth.user?.timezone, auth.organization?.timezone, auth.orgRow?.timezone].find((tz) => tz && isValidTimezone(tz)) ?? 'UTC';

/** ProductivityStats over `tasks`; trend = last 14 local days. */
export function stats(tasks, tz, now = new Date()) {
  const completed = tasks.filter((t) => t.status === 'completed');
  const ymd = (iso) => wallYmd(toWall(new Date(iso), tz));
  const today = toWall(now, tz);
  const completedBy = new Map();
  const createdBy = new Map();
  for (const t of completed) if (t.completedAt) completedBy.set(ymd(t.completedAt), (completedBy.get(ymd(t.completedAt)) ?? 0) + 1);
  for (const t of tasks) if (t.createdAt) createdBy.set(ymd(t.createdAt), (createdBy.get(ymd(t.createdAt)) ?? 0) + 1);
  const trend = [];
  for (let i = 13; i >= 0; i--) {
    const date = wallYmd(wallAddDays(today, -i));
    trend.push({ date, completed: completedBy.get(date) ?? 0, created: createdBy.get(date) ?? 0 });
  }
  return {
    completed: completed.length,
    pending: tasks.filter((t) => t.status === 'pending').length,
    overdue: tasks.filter((t) => t.status === 'overdue').length,
    inProgress: tasks.filter((t) => t.status === 'in_progress').length,
    onTimeRate: pct(completed.filter(onTime).length, completed.length, 100),
    trend,
  };
}

/** Date-only ("2026-10-07") or ISO input → start/end of that local day in `tz`. */
function boundary(value, tz, end) {
  let wall;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (m) wall = wallOf(+m[1], +m[2], +m[3]);
  else {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    wall = toWall(d, tz);
  }
  return { wall: end ? wallEndOfDay(wall) : wallStartOfDay(wall) };
}

export default async function insightRoutes(app, deps) {
  const { db } = deps;

  async function orgCategories(orgId) {
    const [rows] = await db.query('SELECT BIN_TO_UUID(id) id, name, color FROM task_categories WHERE organization_id = UUID_TO_BIN(?) ORDER BY name', [orgId]);
    return rows;
  }

  // ---------- Personal dashboard ----------
  app.get('/dashboard/personal', { preHandler: app.authenticate }, async (req) => {
    const auth = req.auth;
    const tz = userTz(auth);
    const now = new Date();
    const mine = await loadTasks(deps, auth, { where: [MINE_SQL], params: [auth.userId, auth.userId], ignoreVisibility: true });
    const open = mine.filter((t) => t.status !== 'completed');
    const todayStart = fromWall(wallStartOfDay(toWall(now, tz)), tz).getTime();
    const todayEnd = fromWall(wallEndOfDay(toWall(now, tz)), tz).getTime();
    const weekEnd = fromWall(wallEndOfDay(wallAddDays(toWall(now, tz), 7)), tz).getTime();
    const byDue = (a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? '');
    return {
      today: open.filter((t) => t.status !== 'overdue' && t.dueAt && ms(t.dueAt) >= todayStart && ms(t.dueAt) <= todayEnd).sort(byDue),
      upcoming: open.filter((t) => t.dueAt && ms(t.dueAt) > todayEnd && ms(t.dueAt) <= weekEnd).sort(byDue),
      overdue: open.filter((t) => t.status === 'overdue').sort(byDue),
      followUps: open.filter((t) => t.followUp && t.followUp.status !== 'done').map((t) => ({ ...t.followUp, taskTitle: t.title })),
      stats: stats(mine, tz, now),
    };
  });

  // ---------- Admin dashboard ----------
  app.get('/dashboard/admin', { preHandler: [app.authenticate, async (req) => { req.auth.requireBusiness(); }, requirePermission('task.view_all')] }, async (req) => {
    const auth = req.auth;
    const orgId = auth.requireOrg();
    const tz = userTz(auth);
    const now = Date.now();
    const tasks = await loadTasks(deps, auth, { ignoreVisibility: true });
    const cats = await orgCategories(orgId);
    const carry = { enabled: true, period: 'daily', agingThreshold: 3, ...json(auth.orgRow?.carry_forward, {}) };
    const threshold = Number(carry.agingThreshold) || 3;
    const emps = (await listOrgUsers(db, orgId)).filter((u) => u.active);
    const uniqueEmps = [...new Map(emps.map((u) => [u.id, u])).values()];
    const isOpen = (t) => t.status !== 'completed';
    const aging = tasks.filter((t) => isOpen(t) && t.carryForwardCount >= threshold);

    const alertsRaw = [
      ...tasks.filter((t) => t.escalated && isOpen(t)).map((t) => ({ kind: 'escalated', t, detail: 'Escalated after exceeding overdue threshold' })),
      ...tasks
        .filter((t) => t.status === 'overdue' && !t.escalated)
        .map((t) => ({ kind: 'overdue', t, detail: `Overdue by ${Math.max(1, Math.round(Math.trunc((now - ms(t.dueAt)) / 36e5) / 24))} day(s)` })),
      ...aging.map((t) => ({ kind: 'aging', t, detail: `Carried forward ${t.carryForwardCount} times` })),
    ];
    const names = await userNames(db, [...new Set(alertsRaw.flatMap((a) => a.t.assigneeIds))]);

    const [ext] = await db.query(
      `SELECT COUNT(*) n FROM task_extensions e JOIN tasks t ON t.id = e.task_id
        WHERE t.organization_id = UUID_TO_BIN(?) AND t.status <> 'CANCELLED' AND e.status = 'PENDING'`,
      [orgId],
    );

    return {
      totals: {
        total: tasks.length,
        pending: tasks.filter((t) => t.status === 'pending').length,
        inProgress: tasks.filter((t) => t.status === 'in_progress').length,
        completed: tasks.filter((t) => t.status === 'completed').length,
        overdue: tasks.filter((t) => t.status === 'overdue').length,
        escalated: tasks.filter((t) => t.escalated && isOpen(t)).length,
      },
      byCategory: cats.map((c) => ({
        categoryId: c.id,
        name: c.name,
        color: c.color,
        count: tasks.filter((t) => t.categoryId === c.id).length,
        overdue: tasks.filter((t) => t.categoryId === c.id && t.status === 'overdue').length,
      })),
      byPriority: PRIORITIES.map((p) => ({ priority: p, count: tasks.filter((t) => t.priority === p && isOpen(t)).length })),
      workload: uniqueEmps.map((u) => {
        const s = stats(tasks.filter((t) => t.assigneeIds.includes(u.id)), tz);
        return { userId: u.id, name: u.name, open: s.pending + s.inProgress, overdue: s.overdue, completed: s.completed, onTimeRate: s.onTimeRate };
      }),
      alerts: alertsRaw.map(({ kind, t, detail }) => ({
        taskId: t.id,
        number: t.number,
        title: t.title,
        kind,
        detail,
        assigneeNames: t.assigneeIds.map((id) => names.get(id) ?? 'Unknown'),
      })),
      pendingExtensions: Number(ext[0]?.n ?? 0),
      followUps: {
        pending: tasks.filter((t) => t.followUp?.status === 'pending').length,
        done: tasks.filter((t) => t.followUp?.status === 'done').length,
        rescheduled: tasks.filter((t) => t.followUp?.status === 'rescheduled').length,
      },
      carryForward: { tasks: tasks.filter((t) => t.carryForwardCount > 0 && isOpen(t)).length, aging: aging.length },
    };
  });

  // ---------- Reports ----------
  app.get('/reports', { preHandler: [app.authenticate, requirePermission('report.view')] }, async (req) => {
    const auth = req.auth;
    const orgId = auth.requireOrg();
    const q = req.query ?? {};
    const tz = userTz(auth);
    const nowWall = toWall(new Date(), tz);
    const fromB = q.from ? boundary(q.from, tz, false) : { wall: wallStartOfDay(wallAddDays(nowWall, -30)) };
    const toB = q.to ? boundary(q.to, tz, true) : { wall: wallEndOfDay(nowWall) };
    if (!fromB || !toB) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { [!fromB ? 'from' : 'to']: 'Use a valid date' } });
    if (fromB.wall > toB.wall) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { to: 'End date must be after the start date' } });
    if (toB.wall - fromB.wall > 3 * 366 * 864e5) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { from: 'Pick a range of at most 3 years' } });
    const from = fromWall(fromB.wall, tz).getTime();
    const to = fromWall(toB.wall, tz).getTime();

    const groupBy = ['day', 'week', 'month'].includes(q.groupBy) ? q.groupBy : 'week';
    const cats = asArray(q.categoryId ?? q['categoryId[]']);
    const assignees = asArray(q.assigneeId ?? q['assigneeId[]']);
    const pr = asArray(q.priority ?? q['priority[]']);
    const st = asArray(q.status ?? q['status[]']);
    if (pr?.some((p) => !PRIORITIES.includes(p))) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { priority: 'Unknown priority' } });
    if (st?.some((s) => !STATUSES.includes(s))) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { status: 'Unknown status' } });

    const scopeOrg = auth.accountType === 'business' && auth.can('task.view_all');
    let tasks = await loadTasks(deps, auth, { where: ['t.created_at <= ?'], params: [new Date(to)], ignoreVisibility: scopeOrg });
    tasks = tasks.filter(
      (t) => ms(t.createdAt) <= to && (!t.completedAt || ms(t.completedAt) >= from) && (ms(t.dueAt ?? t.createdAt) >= from || t.status !== 'completed'),
    );
    if (cats) tasks = tasks.filter((t) => t.categoryId && cats.includes(t.categoryId));
    if (assignees) tasks = tasks.filter((t) => t.assigneeIds.some((a) => assignees.includes(a)));
    if (pr) tasks = tasks.filter((t) => pr.includes(t.priority));
    if (st) tasks = tasks.filter((t) => st.includes(t.status));

    // Labels carry no year, so a range of about a year or more would give the same label to two different days/weeks and merge them.
    const ddMmm = toB.wall - fromB.wall >= 330 * 864e5 ? wallDdMmmYyyy : wallDdMmm;
    const keyOfWall = (w) => (groupBy === 'day' ? ddMmm(w) : groupBy === 'month' ? wallMmmYyyy(w) : `Wk ${ddMmm(wallStartOfWeek(w))}`);
    const keyOf = (iso) => keyOfWall(toWall(new Date(iso), tz));
    const periods = [];
    for (let w = wallStartOfDay(fromB.wall); w <= toB.wall; w = wallAddDays(w, 1)) {
      const k = keyOfWall(w);
      if (!periods.includes(k)) periods.push(k);
    }

    const completed = tasks.filter((t) => t.status === 'completed');
    const catList = await orgCategories(orgId);
    const people = scopeOrg ? [...new Map((await listOrgUsers(db, orgId)).map((u) => [u.id, u])).values()] : [auth.user];
    const names = await userNames(db, [...new Set(tasks.flatMap((t) => t.assigneeIds))]);

    return {
      summary: {
        total: tasks.length,
        completed: completed.length,
        completionRate: pct(completed.length, tasks.length, 0),
        avgTurnaroundHours: avg(completed.map(turnaroundHours)),
        overdue: tasks.filter((t) => t.status === 'overdue').length,
        onTimeRate: pct(completed.filter(onTime).length, completed.length, 0),
      },
      turnaround: periods.map((p) => ({ period: p, avgHours: avg(completed.filter((t) => t.completedAt && keyOf(t.completedAt) === p).map(turnaroundHours)) })),
      overdueTrend: periods.map((p) => ({
        period: p,
        overdue: tasks.filter((t) => t.dueAt && keyOf(t.dueAt) === p && (t.status === 'overdue' || (t.completedAt && ms(t.completedAt) > ms(t.dueAt)))).length,
        completed: completed.filter((t) => t.completedAt && keyOf(t.completedAt) === p).length,
        created: tasks.filter((t) => keyOf(t.createdAt) === p).length,
      })),
      byEmployee: people
        .map((u) => {
          const mine = tasks.filter((t) => t.assigneeIds.includes(u.id));
          const done = mine.filter((t) => t.status === 'completed');
          return {
            userId: u.id,
            name: u.name,
            assigned: mine.length,
            completed: done.length,
            overdue: mine.filter((t) => t.status === 'overdue').length,
            onTimeRate: pct(done.filter(onTime).length, done.length, 0),
            avgTurnaroundHours: avg(done.map(turnaroundHours)),
          };
        })
        .filter((r) => r.assigned > 0),
      byCategory: catList
        .map((c) => {
          const mine = tasks.filter((t) => t.categoryId === c.id);
          const done = mine.filter((t) => t.status === 'completed').length;
          return { categoryId: c.id, name: c.name, assigned: mine.length, completed: done, overdue: mine.filter((t) => t.status === 'overdue').length, completionRate: pct(done, mine.length, 0) };
        })
        .filter((r) => r.assigned > 0),
      rows: tasks.map((t) => ({
        number: t.number,
        title: t.title,
        category: catList.find((c) => c.id === t.categoryId)?.name,
        assignees: t.assigneeIds.map((id) => names.get(id) ?? 'Unknown').join(', '),
        priority: t.priority,
        status: t.status,
        dueAt: t.dueAt,
        completedAt: t.completedAt,
      })),
    };
  });
}
