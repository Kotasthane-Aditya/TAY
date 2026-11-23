// Notification flow end-to-end against a RUNNING backend that uses a THROW-AWAY database.
//   source <env for the private test stack>; BASE=http://127.0.0.1:3100/api/v1 PW=... node test/e2e/notifications.mjs
// Creates sample notifications through real actions (assign, update, complete, extension request/decision) and through the
// background jobs (run once with src/scripts/run-job.js, no Redis), then checks each recipient's feed, read/unread handling
// and isolation. It writes data: never point it at a real database.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const PW = process.env.PW;
if (!PW) throw new Error('set PW to the demo password');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const call = async (tok, method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j; try { j = await r.json(); } catch { j = undefined; }
  return { s: r.status, j };
};
const login = async (email) => { const r = await call(null, 'POST', '/auth/login', { email, password: PW }); return { tok: r.j?.accessToken, id: r.j?.user?.id }; };
const runJob = (name) => execFileSync('node', ['src/scripts/run-job.js', name], { cwd: fileURLToPath(new URL('../..', import.meta.url)), env: process.env, encoding: 'utf8' }).split('\n').filter((l) => /finished|failed/.test(l)).join(' ');
const feed = async (u) => (await call(u.tok, 'GET', '/notifications')).j ?? [];
const run = Date.now().toString(36);
const inH = (h) => new Date(Date.now() + h * 3600_000).toISOString();

const admin = await login('admin@acme.test');
const mgr = await login('manager@acme.test');
const emp = await login('employee@acme.test');
const ind = await login('individual@demo.test');
ok(admin.tok && mgr.tok && emp.tok && ind.tok && emp.id, 'demo logins');
const before = { admin: (await feed(admin)).length, emp: (await feed(emp)).length, mgr: (await feed(mgr)).length };

// ---- 1. assignment
const t1 = await call(admin.tok, 'POST', '/tasks', { title: `NTF assign ${run}`, priority: 'high', dueAt: inH(3), assigneeIds: [emp.id], clientId: `ntf-${run}-1` });
ok(t1.s === 201, 'admin creates a task for the employee');
let f = await feed(emp);
const assigned = f.find((n) => n.type === 'task_assigned' && n.body.includes(`NTF assign ${run}`));
ok(assigned && assigned.title === 'New task assigned' && !assigned.read && assigned.link === `/app/tasks/${t1.j.id}`, 'employee gets "New task assigned" with a link to the task');
ok(!(await feed(admin)).some((n) => n.body.includes(`NTF assign ${run}`)), 'the actor (admin) is not notified about their own action');

// ---- 2. update
const up = await call(admin.tok, 'PATCH', `/tasks/${t1.j.id}`, { title: `NTF assign ${run} (edited)` });
ok(up.s === 200, 'admin edits the task');
ok((await feed(emp)).some((n) => n.type === 'task_updated' && n.body.includes(`NTF assign ${run} (edited)`)), 'employee gets "Task updated" showing the NEW title');
const nUpd = (await feed(emp)).filter((n) => n.type === 'task_updated').length;
await call(admin.tok, 'PATCH', `/tasks/${t1.j.id}`, { title: `NTF assign ${run} (edited)` });
ok((await feed(emp)).filter((n) => n.type === 'task_updated').length === nUpd, 'a save that changes nothing sends no "Task updated"');

// ---- 3. completion
const t2 = await call(admin.tok, 'POST', '/tasks', { title: `NTF complete ${run}`, priority: 'medium', dueAt: inH(30), assigneeIds: [emp.id], clientId: `ntf-${run}-2` });
const done = await call(emp.tok, 'POST', `/tasks/${t2.j.id}/complete`, {});
ok(done.s === 200, 'employee completes a task');
ok((await feed(admin)).some((n) => n.title === 'Task completed' && n.body.includes(`NTF complete ${run}`) === false ? false : n.title === 'Task completed'), 'creator (admin) gets "Task completed"');

// ---- 4. extension request + decisions
const t3 = await call(admin.tok, 'POST', '/tasks', { title: `NTF extension ${run}`, priority: 'medium', dueAt: inH(5), assigneeIds: [emp.id], clientId: `ntf-${run}-3` });
const t4 = await call(admin.tok, 'POST', '/tasks', { title: `NTF extension two ${run}`, priority: 'low', dueAt: inH(6), assigneeIds: [emp.id], clientId: `ntf-${run}-4` });
const x1 = await call(emp.tok, 'POST', '/extensions', { taskId: t3.j.id, reason: 'Waiting for the client documents', requestedDueAt: inH(48) });
const x2 = await call(emp.tok, 'POST', '/extensions', { taskId: t4.j.id, reason: 'Blocked on another team', requestedDueAt: inH(72) });
ok(x1.s === 201 && x2.s === 201, 'employee requests two extensions');
const adminFeed = await feed(admin); const mgrFeed = await feed(mgr);
ok(adminFeed.some((n) => n.type === 'extension' && /extension/i.test(n.title + n.body)), 'approver (admin) is notified of the extension request');
ok(mgrFeed.some((n) => n.type === 'extension'), 'approver (manager) is notified of the extension request');
const d1 = await call(admin.tok, 'POST', `/extensions/${x1.j.id}/decision`, { decision: 'approved', note: 'OK, take the extra time' });
const d2 = await call(admin.tok, 'POST', `/extensions/${x2.j.id}/decision`, { decision: 'rejected', note: 'Please escalate the blocker instead' });
ok(d1.s === 200 && d2.s === 200, 'admin approves one and declines the other');
f = await feed(emp);
ok(f.filter((n) => n.type === 'extension').length >= 2, 'employee is notified of both decisions');

// ---- 5. background jobs
const t5 = await call(admin.tok, 'POST', '/tasks', { title: `NTF overdue ${run}`, priority: 'high', dueAt: inH(-60), assigneeIds: [emp.id], clientId: `ntf-${run}-5` });
const t6 = await call(admin.tok, 'POST', '/tasks', { title: `NTF followup ${run}`, priority: 'medium', dueAt: inH(24), assigneeIds: [emp.id], clientId: `ntf-${run}-6`, followUp: { note: 'Call the vendor', dueAt: inH(0.5), urgency: 'medium' } });
ok(t5.s === 201 && t6.s === 201, 'tasks for the job-driven notifications created (overdue 60 h ago, follow-up in 30 min)');
console.log('  jobs:', runJob('refresh-overdue'), '|', runJob('escalate-overdue'), '|', runJob('due-notifications'), '|', runJob('celebrations'));
f = await feed(emp);
ok(f.some((n) => n.type === 'task_overdue' && n.body.includes(`NTF overdue ${run}`)), 'overdue job: assignee gets "Task overdue"');
ok((await feed(mgr)).concat(await feed(admin)).some((n) => n.type === 'task_overdue' && /escalated/i.test(n.title)), 'escalation job: manager/admin get "Task escalated"');
ok(f.some((n) => n.type === 'deadline_approaching' && n.body.includes(`NTF assign ${run}`)), 'due-notifications job: "Deadline approaching" (due in 3 h, lead 240 min)');
ok(f.some((n) => n.type === 'follow_up_due' && n.body.includes(`NTF followup ${run}`)), 'due-notifications job: "Follow-up due" (30 min away, lead 60 min)');
const again = JSON.stringify((await feed(emp)).map((n) => n.id).sort());
runJob('due-notifications'); runJob('escalate-overdue');
ok(JSON.stringify((await feed(emp)).map((n) => n.id).sort()) === again, 'running the jobs again does not duplicate notifications');

// ---- 6. feed behaviour
f = await feed(emp);
ok(f.length > before.emp && f.every((n, i) => i === 0 || n.at <= f[i - 1].at), 'feed is newest first');
ok(f.every((n) => n.userId === emp.id), 'feed only contains the caller\'s notifications');
ok((await feed(ind)).every((n) => !n.body.includes('NTF')), 'a different account/workspace sees none of them (isolation)');
if (process.env.LEAVE_UNREAD) { console.log(fails ? `\n${fails} FAILED` : '\nGENERATION PASSED (left unread for UI testing)'); process.exit(fails ? 1 : 0); }
const target = f.find((n) => !n.read);
const rd = await call(emp.tok, 'POST', `/notifications/${target.id}/read`);
ok(rd.s === 200 && (await feed(emp)).find((n) => n.id === target.id).read === true, 'mark one as read');
const foreign = (await feed(admin)).find((n) => !n.read);
const rdF = await call(emp.tok, 'POST', `/notifications/${foreign.id}/read`);
ok(rdF.s === 200 && (await feed(admin)).find((n) => n.id === foreign.id).read === false, "another user's notification id is ignored (still unread for its owner)");
ok((await call(emp.tok, 'POST', '/notifications/not-a-uuid/read')).s === 200, 'malformed id is ignored (200, contract: no 404)');
const all = await call(emp.tok, 'POST', '/notifications/read-all');
ok(all.s === 200 && (await feed(emp)).every((n) => n.read), 'mark all as read');
ok((await feed(mgr)).some((n) => !n.read), "marking the employee's feed does not touch the manager's");
ok((await call(null, 'GET', '/notifications')).s === 401, 'feed requires sign-in');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
