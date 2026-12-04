// End-to-end smoke test against a running API + the Acme DEMO database.
// Prepare: node src/scripts/reset.js --yes --demo     (or npm run db:reset; dev only)
// Run the API with RATE_LIMIT_ENABLED=false (the test signs in many times), then:
// Usage: npm run test:e2e   (API_URL defaults to http://localhost:3000/api/v1)
// Exercises each role's main journeys over real HTTP. Creates some data; safe to re-run on a dev DB.
const API = process.env.API_URL ?? 'http://localhost:3000/api/v1';
const results = [];
let current = '';

async function call(token, method, path, body, { form, expect } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(form ? {} : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = text;
  }
  const ok = expect ? res.status === expect : res.ok;
  if (!ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json?.error ?? json).slice(0, 300)}`);
  return json;
}

async function step(name, fn) {
  try {
    const detail = await fn();
    results.push({ group: current, name, ok: true });
    console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    results.push({ group: current, name, ok: false, error: e.message });
    console.log(`  ✗ ${name}\n      ${e.message}`);
  }
}
const group = (g) => {
  current = g;
  console.log(`\n${g}`);
};
const login = async (email) => (await call(null, 'POST', '/auth/login', { email, password: 'Demo@1234' })).accessToken;
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// ---------------------------------------------------------------------------
group('Auth');
let admin, mgr, emp, ind, session;
await step('login: admin / manager / employee / individual', async () => {
  session = await call(null, 'POST', '/auth/login', { email: 'admin@acme.test', password: 'Demo@1234' });
  admin = session.accessToken;
  [mgr, emp, ind] = await Promise.all(['manager@acme.test', 'employee@acme.test', 'individual@demo.test'].map(login));
  return `${session.user.name} (${session.user.role}, ${session.user.permissions.length} perms) @ ${session.organization?.name}`;
});
await step('wrong password → 401', () => call(null, 'POST', '/auth/login', { email: 'admin@acme.test', password: 'nope' }, { expect: 401 }));
await step('deactivated employee cannot log in → 403', () => call(null, 'POST', '/auth/login', { email: 'meera@acme.test', password: 'Demo@1234' }, { expect: 403 }));
await step('refresh token rotation', async () => {
  const s2 = await call(null, 'POST', '/auth/refresh', { refreshToken: session.refreshToken });
  await call(null, 'POST', '/auth/refresh', { refreshToken: session.refreshToken }, { expect: 401 });
  admin = s2.accessToken;
  return 'old refresh token rejected after use';
});
await step('GET /me without token → 401', () => call(null, 'GET', '/me', undefined, { expect: 401 }));

// (needs the backend started with REQUIRE_SIGNUP_VERIFICATION=true: this step walks the sign-up code)
const email = `e2e.${Date.now()}@demo.test`;
let newUserToken;
await step('register → OTP (devCode) → verify → onboard individual', async () => {
  const ch = await call(null, 'POST', '/auth/register', { name: 'E2E Tester', email, phone: `+91 9${String(Date.now()).slice(-9)}`, password: 'Secure@2026' }, { expect: 200 });
  assert(ch.devCode, 'devCode missing (EXPOSE_DEV_OTP)');
  await call(null, 'POST', '/auth/otp/verify', { challengeId: ch.challengeId, code: '000000' }, { expect: 400 });
  const v = await call(null, 'POST', '/auth/otp/verify', { challengeId: ch.challengeId, code: ch.devCode });
  assert(v.kind === 'session' && !v.session.user.onboarded, 'expected un-onboarded session');
  const ob = await call(v.session.accessToken, 'POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' });
  newUserToken = ob.session.accessToken;
  await call(newUserToken, 'POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' }, { expect: 409 });
  const cats = await call(newUserToken, 'GET', '/categories');
  return `onboarded, ${cats.length} default categories`;
});
await step('forgot → reset password → login with new password', async () => {
  const ch = await call(null, 'POST', '/auth/password/forgot', { email });
  const v = await call(null, 'POST', '/auth/otp/verify', { challengeId: ch.challengeId, code: ch.devCode });
  assert(v.kind === 'reset', 'expected reset token');
  await call(null, 'POST', '/auth/password/reset', { resetToken: v.resetToken, newPassword: 'Another@2026' });
  await call(null, 'POST', '/auth/login', { email, password: 'Another@2026' });
});
await step('forgot for unknown email does not reveal existence', () => call(null, 'POST', '/auth/password/forgot', { email: 'nobody@nowhere.test' }));
await step('PATCH /me ignores privileged fields', async () => {
  const u = await call(emp, 'PATCH', '/me', { name: 'Anita Desai', permissions: ['org.manage'], role: 'admin' });
  assert(!u.permissions.includes('org.manage'), 'permission escalation!');
});

// ---------------------------------------------------------------------------
group('Individual workspace');
let personalTask;
await step('personal dashboard', async () => {
  const d = await call(ind, 'GET', '/dashboard/personal');
  return `today ${d.today.length}, overdue ${d.overdue.length}, upcoming ${d.upcoming.length}, follow-ups ${d.followUps.length}, on-time ${d.stats.onTimeRate}%`;
});
await step('list tasks (mine) + filters + search', async () => {
  const all = await call(ind, 'GET', '/tasks?scope=mine');
  const high = await call(ind, 'GET', '/tasks?priority=high&status=pending&status=in_progress');
  const q = await call(ind, 'GET', '/tasks?q=invoice');
  const tag = await call(ind, 'GET', '/tasks?tag=bill');
  assert(all.total === 10, `expected 10 personal tasks, got ${all.total}`);
  assert(tag.items.length === 1, `tag filter expected 1, got ${tag.items.length}`);
  return `${all.total} tasks, high-open ${high.total}, "invoice" ${q.total}, #bill ${tag.items.length}`;
});
await step('AI extract (multi-task dictation)', async () => {
  const x = await call(ind, 'POST', '/ai/extract', {
    text: 'Um, so I need to send the quarterly budget report to finance by Friday, it is urgent. Also follow up with the client about the proposal next Tuesday.',
    language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: new Date().toISOString(), source: 'voice', multi: true,
  });
  assert(x.candidates.length === 2, `expected 2 candidates, got ${x.candidates.length}`);
  assert(x.candidates[1].deadline.ambiguous, 'expected ambiguous "next Tuesday"');
  await call(ind, 'POST', '/ai/feedback', { extractionId: x.extractionId, candidateId: x.candidates[0].candidateId, corrections: ['dueAt'], accepted: true });
  return `"${x.candidates[0].actionItem.value}" · ${x.candidates[0].priority.value}`;
});
await step('create task (idempotent clientId) with follow-up', async () => {
  const body = { clientId: `e2e-${Date.now()}`, title: 'E2E – renew insurance', priority: 'high', dueAt: new Date(Date.now() + 3 * 864e5).toISOString(), source: 'form', tags: ['e2e'], followUp: { note: 'Check quote', dueAt: new Date(Date.now() + 864e5).toISOString(), urgency: 'medium', aiGenerated: false } };
  personalTask = await call(ind, 'POST', '/tasks', body, { expect: 201 });
  const again = await call(ind, 'POST', '/tasks', body);
  assert(again.id === personalTask.id, 'idempotency failed: duplicate task created');
  return `${personalTask.id.slice(0, 8)} v${personalTask.version}, follow-up ${personalTask.followUp?.status}`;
});
await step('update + version conflict (409 with current)', async () => {
  const u = await call(ind, 'PATCH', `/tasks/${personalTask.id}`, { version: personalTask.version, status: 'in_progress', title: 'E2E – renew car insurance' });
  const err = await call(ind, 'PATCH', `/tasks/${personalTask.id}`, { version: personalTask.version, title: 'stale' }, { expect: 409 });
  assert(err.error.code === 'VERSION_CONFLICT' && err.error.current, 'no current copy');
  personalTask = u;
  return `v${u.version} ${u.status}`;
});
await step('snooze deadline, follow-up reschedule + done', async () => {
  personalTask = await call(ind, 'POST', `/tasks/${personalTask.id}/snooze`, { version: personalTask.version, target: 'deadline', until: new Date(Date.now() + 5 * 864e5).toISOString(), reason: 'waiting for quote' });
  personalTask = await call(ind, 'PATCH', `/tasks/${personalTask.id}/follow-up`, { dueAt: new Date(Date.now() + 2 * 864e5).toISOString() });
  assert(personalTask.followUp.status === 'rescheduled', 'follow-up not rescheduled');
  personalTask = await call(ind, 'PATCH', `/tasks/${personalTask.id}/follow-up`, { status: 'done' });
});
await step('upload → attach → signed download', async () => {
  const form = new FormData();
  form.append('file', new Blob(['hello proof'], { type: 'text/plain' }), 'proof.txt');
  const up = await call(ind, 'POST', '/uploads', undefined, { form });
  personalTask = await call(ind, 'POST', `/tasks/${personalTask.id}/attachments`, { attachmentIds: [up.id] });
  const dl = await fetch(personalTask.attachments[0].url);
  assert(dl.ok && (await dl.text()) === 'hello proof', 'download failed');
  const forged = await fetch(personalTask.attachments[0].url.replace(/sig=[^&]+/, 'sig=forged'));
  assert(forged.status === 403, `forged signature not rejected (${forged.status})`);
  return 'forged signature rejected';
});
await step('comment + complete with note + detail/activity', async () => {
  await call(ind, 'POST', `/tasks/${personalTask.id}/comments`, { message: 'Got the quote' });
  personalTask = await call(ind, 'POST', `/tasks/${personalTask.id}/complete`, { version: personalTask.version, note: 'Paid online' });
  const d = await call(ind, 'GET', `/tasks/${personalTask.id}`);
  assert(d.task.status === 'completed' && d.task.completionNote === 'Paid online', 'completion not stored');
  return `${d.activity.length} activity entries: ${[...new Set(d.activity.map((a) => a.type))].join(', ')}`;
});
await step('follow-ups list, insights report', async () => {
  const f = await call(ind, 'GET', '/follow-ups?status=pending');
  const r = await call(ind, 'GET', `/reports?from=${new Date(Date.now() - 30 * 864e5).toISOString()}&to=${new Date().toISOString()}&groupBy=week`);
  return `${f.length} pending follow-ups; report total ${r.summary.total}, completion ${r.summary.completionRate}%`;
});
await step('individual cannot open admin APIs', async () => {
  await call(ind, 'GET', '/dashboard/admin', undefined, { expect: 403 });
  await call(ind, 'GET', '/employees', undefined, { expect: 403 });
});
await step('cannot see another workspace task (404)', async () => {
  const orgTasks = await call(admin, 'GET', '/tasks?scope=org&pageSize=1');
  await call(ind, 'GET', `/tasks/${orgTasks.items[0].id}`, undefined, { expect: 404 });
});
await step('delete task', async () => {
  await call(ind, 'DELETE', `/tasks/${personalTask.id}`);
  await call(ind, 'GET', `/tasks/${personalTask.id}`, undefined, { expect: 404 });
});

// ---------------------------------------------------------------------------
group('Employee');
let empTask, ext;
await step('assigned tasks + directory', async () => {
  const t = await call(emp, 'GET', '/tasks?scope=assigned');
  const dir = await call(emp, 'GET', '/directory');
  empTask = t.items.find((x) => x.status === 'pending' && x.orgId && x.createdBy !== x.assigneeIds[0]);
  assert(empTask, 'no assigned pending task');
  return `${t.total} assigned, directory ${dir.length} people, picked ${empTask.number}`;
});
await step('employee cannot change fields of assigned task (only status)', async () => {
  await call(emp, 'PATCH', `/tasks/${empTask.id}`, { version: empTask.version, title: 'hacked' }, { expect: 403 });
  empTask = await call(emp, 'PATCH', `/tasks/${empTask.id}`, { version: empTask.version, status: 'in_progress' });
});
await step('employee cannot snooze manager deadline (403), can snooze reminder', async () => {
  await call(emp, 'POST', `/tasks/${empTask.id}/snooze`, { version: empTask.version, target: 'deadline', until: new Date(Date.now() + 9 * 864e5).toISOString() }, { expect: 403 });
  empTask = await call(emp, 'POST', `/tasks/${empTask.id}/snooze`, { version: empTask.version, target: 'reminder', until: new Date(Date.now() + 3600e3).toISOString() });
});
await step('request extension (+ duplicate → 409)', async () => {
  ext = await call(emp, 'POST', '/extensions', { taskId: empTask.id, requestedDueAt: new Date(new Date(empTask.dueAt).getTime() + 3 * 864e5).toISOString(), reason: 'Need sign-off from legal first' }, { expect: 201 });
  await call(emp, 'POST', '/extensions', { taskId: empTask.id, requestedDueAt: new Date(new Date(empTask.dueAt).getTime() + 4 * 864e5).toISOString(), reason: 'again please' }, { expect: 409 });
  const mine = await call(emp, 'GET', '/extensions?mine=true');
  return `${mine.length} of my requests`;
});
await step('employee cannot approve (403) and sees no admin dashboard', async () => {
  await call(emp, 'POST', `/extensions/${ext.id}/decision`, { decision: 'approved' }, { expect: 403 });
  await call(emp, 'GET', '/dashboard/admin', undefined, { expect: 403 });
});

// ---------------------------------------------------------------------------
group('Manager');
await step('manager approves extension → deadline moves, employee notified', async () => {
  const pending = await call(mgr, 'GET', '/extensions?status=pending');
  assert(pending.some((e) => e.id === ext.id), 'request not visible to manager');
  await call(mgr, 'POST', `/extensions/${ext.id}/decision`, { decision: 'approved', note: 'OK, go ahead' });
  await call(mgr, 'POST', `/extensions/${ext.id}/decision`, { decision: 'approved' }, { expect: 409 });
  const d = await call(emp, 'GET', `/tasks/${empTask.id}`);
  const n = await call(emp, 'GET', '/notifications');
  assert(d.task.dueAt === ext.requestedDueAt, `deadline not moved: ${d.task.dueAt} vs ${ext.requestedDueAt}`);
  assert(n.some((x) => x.type === 'extension'), 'no extension notification');
  return `new deadline ${d.task.dueAt}`;
});
await step('admin dashboard (manager)', async () => {
  const d = await call(mgr, 'GET', '/dashboard/admin');
  return `total ${d.totals.total}, overdue ${d.totals.overdue}, alerts ${d.alerts.length}, workload ${d.workload.length}`;
});

// ---------------------------------------------------------------------------
group('Business admin');
let cat, role, team, employee;
await step('org + branding update', async () => {
  const o = await call(admin, 'PATCH', '/org', { branding: { primaryColor: '#0f766e', appName: 'Acme Tasks' } });
  await call(admin, 'PATCH', '/org', { branding: { primaryColor: 'teal' } }, { expect: 422 });
  await call(admin, 'PATCH', '/org', { branding: { primaryColor: '#4f46e5' } });
  return `brand ${o.branding.primaryColor}`;
});
await step('category CRUD + numbering + duplicate prefix 409', async () => {
  cat = await call(admin, 'POST', '/categories', { name: 'Legal', type: 'department', prefix: `LG${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`, color: '#334155' });
  await call(admin, 'POST', '/categories', { name: 'Legal 2', type: 'department', prefix: cat.prefix, color: '#334155' }, { expect: 409 });
  await call(emp, 'POST', '/categories', { name: 'X', type: 'department', prefix: 'XYZ', color: '#334155' }, { expect: 403 });
  return `${cat.prefix} next ${cat.nextSequence}`;
});
await step('custom role + employee invite + team', async () => {
  role = await call(admin, 'POST', '/roles', { name: `Auditor ${Date.now() % 1000}`, baseRole: 'employee', permissions: ['task.create', 'report.view'] });
  const roles = await call(admin, 'GET', '/roles');
  employee = await call(admin, 'POST', '/employees', { name: 'E2E Employee', email: `emp.${Date.now()}@acme.test`, roleId: role.id });
  team = await call(admin, 'POST', '/teams', { name: 'E2E Team', memberIds: [employee.id] });
  return `${roles.length} roles; ${employee.name} has ${employee.permissions.join('+')}`;
});
await step('assign shared task with number → assignee notified', async () => {
  const t = await call(admin, 'POST', '/tasks', { clientId: `e2e-a-${Date.now()}`, title: 'E2E – contract review', priority: 'medium', categoryId: cat.id, assigneeIds: [employee.id], teamId: team.id, dueAt: new Date(Date.now() + 2 * 864e5).toISOString(), source: 'form' }, { expect: 201 });
  assert(t.number === `${cat.prefix}-0001`, `bad number ${t.number}`);
  const reassigned = await call(admin, 'POST', `/tasks/${t.id}/assign`, { assigneeIds: [employee.id], mode: 'escalate', note: 'urgent' });
  assert(reassigned.escalated, 'not escalated');
  return t.number;
});
await step('bulk upload dry-run + import', async () => {
  const rows = [
    { rowNumber: 2, title: 'Bulk A', category: 'HR', priority: 'High', dueDate: '2026-12-01', assigneeEmails: 'employee@acme.test' },
    { rowNumber: 3, title: '', category: 'NOPE', priority: 'Urgent' },
  ];
  const dry = await call(admin, 'POST', '/tasks/bulk', { rows, dryRun: true });
  assert(dry.failed === 1 && dry.created === 0, 'dry-run counts wrong');
  const real = await call(admin, 'POST', '/tasks/bulk', { rows: [rows[0]], dryRun: false });
  assert(real.created === 1 && real.results[0].number?.startsWith('HR-'), 'import failed');
  return `dry-run errors: ${dry.results[1].errors.join('; ')}`;
});
await step('reports (org) + notification rules', async () => {
  const r = await call(admin, 'GET', `/reports?from=${new Date(Date.now() - 90 * 864e5).toISOString()}&to=${new Date().toISOString()}&groupBy=month`);
  const rules = await call(admin, 'GET', '/notification-rules');
  const overdue = rules.find((x) => x.event === 'task_overdue');
  await call(admin, 'PUT', `/notification-rules/${overdue.id}`, { ...overdue, escalateAfterHours: 12 });
  await call(admin, 'PUT', `/notification-rules/${overdue.id}`, { ...overdue, channels: [] }, { expect: 422 });
  return `${r.summary.total} tasks, ${r.byEmployee.length} employees, ${r.rows.length} rows; ${rules.length} rules`;
});
await step('role permission change applies immediately', async () => {
  const empToken = await (async () => {
    // Invited users get Demo@1234 in development.
    return login(employee.email);
  })();
  await call(empToken, 'GET', '/reports?from=2026-01-01T00:00:00Z&to=2026-12-31T00:00:00Z');
  await call(admin, 'PATCH', `/roles/${role.id}`, { permissions: ['task.create'] });
  await call(empToken, 'GET', '/reports?from=2026-01-01T00:00:00Z&to=2026-12-31T00:00:00Z', undefined, { expect: 403 });
});
await step('deactivate employee → token rejected', async () => {
  const t = await login(employee.email);
  await call(admin, 'PATCH', `/employees/${employee.id}`, { active: false });
  await call(t, 'GET', '/me', undefined, { expect: 401 });
  await call(admin, 'PATCH', `/employees/${admin && session.user.id}`, { active: false }, { expect: 422 });
});
await step('cleanup: team, role in use (409), category with tasks (409)', async () => {
  await call(admin, 'DELETE', `/teams/${team.id}`);
  await call(admin, 'DELETE', `/roles/${role.id}`, undefined, { expect: 409 });
  await call(admin, 'DELETE', `/categories/${cat.id}`, undefined, { expect: 409 });
});
await step('notifications read-all, support ticket', async () => {
  await call(admin, 'POST', '/notifications/read-all');
  const n = await call(admin, 'GET', '/notifications');
  const t = await call(null, 'POST', '/support/tickets', { name: 'E2E', email: 'e2e@demo.test', subject: 'Test', message: 'This is an automated test ticket.' });
  assert(n.every((x) => x.read), 'not all read');
  return t.reference;
});

// ---------------------------------------------------------------------------
group('Hierarchy & join link');
const sfx = Date.now() % 100000;
let invite, roles, posts, head, lead, leaf, joinerEmail, joinerPost, joiner;
await step('admin reads join link + posts; employee can read posts but not the link', async () => {
  invite = await call(admin, 'GET', '/org/invite');
  posts = await call(admin, 'GET', '/designations');
  roles = await call(admin, 'GET', '/roles');
  assert(invite.token?.length >= 32 && invite.enabled && typeof invite.requiresApproval === 'boolean', 'bad invite');
  assert(posts.length > 0 && posts.every((p) => typeof p.level === 'number'), 'no posts');
  await call(emp, 'GET', '/designations');
  await call(emp, 'GET', '/org/invite', undefined, { expect: 403 });
  await call(emp, 'POST', '/designations', { name: 'Nope' }, { expect: 403 });
  // Start from a known state (an earlier run may have changed the settings).
  invite = await call(admin, 'PATCH', '/org/invite', { enabled: true, requiresApproval: true, allowNewDesignations: true });
  return `${posts.length} posts, link used ${invite.uses}×`;
});
await step('create post tree; cycle → 422; duplicate name (case/space-insensitive) → 409', async () => {
  head = await call(admin, 'POST', '/designations', { name: `E2E  Head ${sfx}`, accessRoleId: roles.find((r) => r.baseRole === 'manager').id });
  lead = await call(admin, 'POST', '/designations', { name: `E2E Lead ${sfx}`, parentId: head.id });
  leaf = await call(admin, 'POST', '/designations', { name: `E2E Associate ${sfx}`, parentId: lead.id });
  assert(head.name === `E2E Head ${sfx}`, `name not normalised: "${head.name}"`);
  assert(head.level === 0 && lead.level === 1 && leaf.level === 2 && leaf.status === 'active', 'levels wrong');
  const err = await call(admin, 'PATCH', `/designations/${head.id}`, { parentId: leaf.id }, { expect: 422 });
  assert(err.error.fields?.parentId, 'no parentId field error');
  await call(admin, 'PATCH', `/designations/${head.id}`, { parentId: head.id }, { expect: 422 });
  await call(admin, 'POST', '/designations', { name: ` e2e lead   ${sfx} ` }, { expect: 409 });
  const moved = await call(admin, 'PATCH', `/designations/${leaf.id}`, { parentId: head.id, sortOrder: 5 });
  assert(moved.parentId === head.id && moved.level === 1, 'reparent failed');
  return `${head.name} → ${lead.name}, ${leaf.name}`;
});
await step('public GET /join/:token lists active posts only; bad token → 404', async () => {
  const info = await call(null, 'GET', `/join/${invite.token}`);
  const all = await call(admin, 'GET', '/designations');
  const pending = new Set(all.filter((p) => p.status === 'pending_review').map((p) => p.id));
  assert(info.organization.name && info.requiresApproval === true && info.allowNewDesignations === true, 'bad join info');
  assert(info.designations.some((d) => d.id === lead.id) && !info.designations.some((d) => pending.has(d.id)), 'pending posts leaked');
  const bad = await call(null, 'GET', '/join/not-a-real-token-123456', undefined, { expect: 404 });
  assert(bad.error.message === 'This join link is invalid or has been disabled', bad.error.message);
  return `${info.organization.name}: ${info.designations.length} posts, ${info.departments.length} departments`;
});
await step('join with new email + new post → OTP → verify → pending', async () => {
  joinerEmail = `joiner.${Date.now()}@demo.test`;
  joinerPost = `E2E Buyer ${sfx}`;
  await call(null, 'POST', `/join/${invite.token}`, { name: 'E2E Joiner', email: joinerEmail, password: 'Join@2026' }, { expect: 422 });
  await call(null, 'POST', `/join/${invite.token}`, { name: 'E2E Joiner', email: joinerEmail, password: 'weak', designationId: lead.id }, { expect: 422 });
  const ch = await call(null, 'POST', `/join/${invite.token}`, { name: 'E2E Joiner', email: joinerEmail, password: 'Join@2026', newDesignation: { name: `  ${joinerPost} `, parentId: head.id } });
  assert(ch.kind === 'otp' && ch.devCode, 'expected OTP challenge');
  // Unverified joiners are not shown to admins yet.
  assert(!(await call(admin, 'GET', '/join-requests')).some((r) => r.email === joinerEmail), 'unverified joiner listed');
  const v = await call(null, 'POST', '/auth/otp/verify', { challengeId: ch.challengeId, code: ch.devCode });
  assert(v.kind === 'pending' && v.organizationName, `expected pending, got ${v.kind}`);
  const info = await call(null, 'GET', `/join/${invite.token}`);
  assert(!info.designations.some((d) => d.name === joinerPost), 'pending post listed on join page');
  return `waiting for ${v.organizationName}`;
});
await step('pending joiner cannot sign in (403 waiting for approval)', async () => {
  const err = await call(null, 'POST', '/auth/login', { email: joinerEmail, password: 'Join@2026' }, { expect: 403 });
  assert(/waiting for approval/.test(err.error.message), err.error.message);
  return err.error.message;
});
await step('admin sees request (post pending review); employees list shows it, directory does not', async () => {
  const reqs = await call(admin, 'GET', '/join-requests');
  const r = reqs.find((x) => x.email === joinerEmail);
  assert(r && r.designationName === joinerPost && r.designationPending, 'request missing or post not pending');
  joiner = r;
  const emps = await call(admin, 'GET', '/employees');
  assert(emps.find((u) => u.id === r.userId)?.membershipStatus === 'pending', 'employees list lacks pending member');
  const dir = await call(admin, 'GET', '/directory');
  assert(!dir.some((u) => u.id === r.userId), 'pending member in directory');
  const notes = await call(admin, 'GET', '/notifications');
  assert(notes.some((n) => n.title === 'New join request' && n.body.includes(joinerPost)), 'admin not notified');
  return `${reqs.length} pending request(s)`;
});
await step('approve with access role → joiner signs in, /me shows post', async () => {
  const employeeRole = roles.find((r) => r.system && r.baseRole === 'employee');
  const u = await call(admin, 'POST', `/join-requests/${joiner.userId}/decision`, { decision: 'approve', accessRoleId: employeeRole.id, managerId: session.user.id });
  assert(u.membershipStatus === 'active' && u.roleId === employeeRole.id, 'not approved');
  await call(admin, 'POST', `/join-requests/${joiner.userId}/decision`, { decision: 'approve' }, { expect: 409 });
  const s = await call(null, 'POST', '/auth/login', { email: joinerEmail, password: 'Join@2026' });
  const me = await call(s.accessToken, 'GET', '/me');
  assert(me.user.designationName === joinerPost && me.user.membershipStatus === 'active', `me: ${me.user.designationName}`);
  const posts = await call(admin, 'GET', '/designations');
  assert(posts.find((d) => d.name === joinerPost)?.status === 'active', 'approving the joiner did not approve their proposed post');
  return `${me.user.name} — ${me.user.designationName} (${me.user.role}); proposed post now active`;
});
await step('existing account joins with password (wrong → 401); signed-in member → 409; reject', async () => {
  await call(null, 'POST', `/join/${invite.token}`, { email: 'individual@demo.test', password: 'Wrong@1234', designationId: lead.id }, { expect: 401 });
  const r = await call(null, 'POST', `/join/${invite.token}`, { email: 'individual@demo.test', password: 'Demo@1234', designationId: lead.id });
  assert(r.kind === 'pending', `expected pending, got ${r.kind}`);
  await call(admin, 'POST', `/join/${invite.token}`, { designationId: lead.id }, { expect: 409 });
  const indUser = (await call(ind, 'GET', '/me')).user;
  const rej = await call(admin, 'POST', `/join-requests/${indUser.id}/decision`, { decision: 'reject', note: 'E2E test' });
  assert(rej.membershipStatus === 'rejected', 'not rejected');
  const s = await call(null, 'POST', '/auth/login', { email: 'individual@demo.test', password: 'Demo@1234' });
  assert(s.user.accountType === 'individual', 'individual lost personal workspace');
});
await step('approval off: picking an admin-mapped post still gets the default access role', async () => {
  const adminRole = roles.find((r) => r.system && r.baseRole === 'admin');
  const bad = await call(admin, 'PATCH', '/org/invite', { defaultAccessRoleId: adminRole.id }, { expect: 422 });
  assert(/admin permissions/.test(bad.error.message), bad.error.message);
  const topPost = (await call(admin, 'GET', '/designations')).find((p) => p.accessRoleId === adminRole.id && p.status === 'active');
  assert(topPost, 'no admin-mapped post');
  const inv = await call(admin, 'PATCH', '/org/invite', { requiresApproval: false });
  try {
    const ch = await call(null, 'POST', `/join/${invite.token}`, { name: 'E2E Climber', email: `climber.${Date.now()}@demo.test`, password: 'Climb@2026', designationId: topPost.id });
    const v = await call(null, 'POST', '/auth/otp/verify', { challengeId: ch.challengeId, code: ch.devCode });
    assert(v.kind === 'session', `expected session, got ${v.kind}`);
    const u = v.session.user;
    assert(u.roleId === inv.defaultAccessRoleId && !u.permissions.includes('employee.manage') && u.role !== 'admin', `privilege escalation: ${u.role} ${u.permissions}`);
    assert(u.designationName === topPost.name && v.session.organization?.id === session.organization.id, 'wrong post/org');
    return `${u.name} holds "${u.designationName}" with role ${u.role}`;
  } finally {
    await call(admin, 'PATCH', '/org/invite', { requiresApproval: true });
  }
});
await step('regenerate link → old token 404, new token works', async () => {
  const fresh = await call(admin, 'POST', '/org/invite/regenerate');
  assert(fresh.token !== invite.token && fresh.uses === 0, 'token not rotated');
  await call(null, 'GET', `/join/${invite.token}`, undefined, { expect: 404 });
  await call(null, 'POST', `/join/${invite.token}`, { name: 'X', email: `x.${Date.now()}@demo.test`, password: 'Xx@12345', designationId: lead.id }, { expect: 404 });
  await call(null, 'GET', `/join/${fresh.token}`);
  const off = await call(admin, 'PATCH', '/org/invite', { enabled: false });
  await call(null, 'GET', `/join/${off.token}`, undefined, { expect: 404 });
  await call(admin, 'PATCH', '/org/invite', { enabled: true });
  invite = fresh;
});
await step('merge a joiner-proposed post into an existing one; delete post with members → 409; delete empty post', async () => {
  const all = await call(admin, 'GET', '/designations');
  // The joiner's proposed post (activated when the joiner was approved) is folded into an existing post.
  const pendingPost = all.find((p) => p.name === joinerPost);
  assert(pendingPost, 'joiner post missing');
  await call(admin, 'POST', `/designations/${pendingPost.id}/merge`, { targetId: pendingPost.id }, { expect: 422 });
  const target = await call(admin, 'POST', `/designations/${pendingPost.id}/merge`, { targetId: lead.id });
  assert(target.id === lead.id && target.memberCount >= 1, 'merge did not move members');
  const emps = await call(admin, 'GET', '/employees');
  assert(emps.find((u) => u.id === joiner.userId)?.designationId === lead.id, 'member not moved');
  const err = await call(admin, 'DELETE', `/designations/${lead.id}`, undefined, { expect: 409 });
  // Deleting the head re-parents its sub-posts to the top.
  const child = await call(admin, 'POST', '/designations', { name: `E2E Temp ${sfx}`, parentId: leaf.id });
  await call(admin, 'DELETE', `/designations/${leaf.id}`);
  const after = (await call(admin, 'GET', '/designations')).find((p) => p.id === child.id);
  assert(after.parentId === head.id, 'children not re-parented');
  return err.error.message;
});

// ---------------------------------------------------------------------------
group('AI (Gemini or heuristic fallback)');
const nowIso = () => new Date().toISOString();
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
await step('GET /health reports the AI provider without the key', async () => {
  const h = await fetch(API.replace(/\/api\/v1$/, '') + '/health').then((r) => r.json());
  assert(['gemini', 'heuristic'].includes(h.ai?.provider) && typeof h.ai.keyConfigured === 'boolean', `bad health ai: ${JSON.stringify(h.ai)}`);
  assert(!JSON.stringify(h).match(/AIza|apiKey/i), 'health leaks a key');
  return `${h.ai.provider} · ${h.ai.model} · key ${h.ai.keyConfigured ? 'set' : 'not set'}`;
});
await step('POST /ai/extract returns provider, tasks and detected expenses', async () => {
  const x = await call(ind, 'POST', '/ai/extract', {
    text: 'I spent 450 on a taxi to the client office. Also send the invoice to Globex by Friday.',
    language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: nowIso(), source: 'text', multi: true,
  });
  assert(['gemini', 'heuristic'].includes(x.provider), `provider ${x.provider}`);
  assert(Array.isArray(x.expenses) && x.expenses.some((e) => e.amount.value === 450), 'expense 450 not detected');
  assert(x.candidates.length === 1 && /invoice/i.test(x.candidates[0].actionItem.value), `tasks: ${x.candidates.map((c) => c.actionItem.value)}`);
  return `${x.provider}: task "${x.candidates[0].actionItem.value}", expense ${x.expenses[0].currency} ${x.expenses[0].amount.value} (${x.expenses[0].category.value})`;
});
await step('POST /ai/polish-task turns rough input into a structured task', async () => {
  const cats = await call(admin, 'GET', '/categories');
  const p = await call(admin, 'POST', '/ai/polish-task', { title: 'urgent!! send the quarterly budget report to finance by friday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: nowIso() });
  assert(p.extractionId && ['gemini', 'heuristic'].includes(p.provider), 'missing extractionId/provider');
  assert(p.title && p.title.length <= 80 && !/friday|urgent/i.test(p.title) && /^[A-Z]/.test(p.title), `title "${p.title}"`);
  assert(p.priority === 'high' && p.dueAt && Array.isArray(p.tags), `priority ${p.priority}, dueAt ${p.dueAt}`);
  assert(!p.categoryId || cats.some((c) => c.id === p.categoryId), 'categoryId not an org category');
  await call(admin, 'POST', '/ai/polish-task', { title: '' }, { expect: 422 });
  return `"${p.title}" · ${p.priority} · due ${p.dueAt}${p.categoryId ? ` · ${cats.find((c) => c.id === p.categoryId).name}` : ''}`;
});
let parsed;
await step('POST /ai/parse-expense finds 450 in "spent 450 on taxi yesterday"', async () => {
  parsed = await call(emp, 'POST', '/ai/parse-expense', { text: 'spent 450 on taxi yesterday', language: 'en-IN', timezone: 'Asia/Kolkata', referenceTime: nowIso(), source: 'voice' });
  const e = parsed.expenses[0];
  assert(e && e.amount.value === 450 && e.currency === 'INR' && e.category.value === 'travel', JSON.stringify(e));
  assert(e.spentOn.value === ymd(new Date(Date.now() - 864e5)), `spentOn ${e.spentOn.value}`);
  await call(emp, 'POST', '/ai/parse-expense', { text: '' }, { expect: 422 });
  return `${parsed.provider}: ${e.currency} ${e.amount.value} · ${e.category.value} · "${e.description.value}" · ${e.spentOn.value}`;
});

// ---------------------------------------------------------------------------
group('Expenses (rough book)');
let myExpense;
await step('confirm parsed expense → 201, replay same clientId → 200 (idempotent)', async () => {
  const e = parsed.expenses[0];
  const body = {
    clientId: `e2e-exp-${Date.now()}`, amount: e.amount.value, currency: e.currency, category: e.category.value, description: e.description.value,
    spentOn: e.spentOn.value, source: 'voice', extraction: { extractionId: parsed.extractionId, candidateId: e.candidateId, corrections: [] },
  };
  myExpense = await call(emp, 'POST', '/expenses', body, { expect: 201 });
  const again = await call(emp, 'POST', '/expenses', body, { expect: 200 });
  assert(again.id === myExpense.id, 'replay created a duplicate');
  assert(typeof myExpense.amount === 'number' && myExpense.amount === 450 && myExpense.spentOn === e.spentOn.value, JSON.stringify(myExpense));
  return `${myExpense.currency} ${myExpense.amount} "${myExpense.description}"`;
});
await step('validation: amount, category, date, description, currency, taskId → 422', async () => {
  const base = { clientId: `e2e-bad-${Date.now()}`, amount: 100, category: 'food', description: 'Tea', spentOn: ymd(new Date()), source: 'form' };
  const bad = [
    [{ amount: 0 }, 'amount'], [{ amount: -5 }, 'amount'], [{ amount: 12.345 }, 'amount'], [{ amount: 20_000_000 }, 'amount'],
    [{ category: 'yachts' }, 'category'], [{ spentOn: '2026-02-30' }, 'spentOn'], [{ spentOn: ymd(new Date(Date.now() + 5 * 864e5)) }, 'spentOn'],
    [{ description: '' }, 'description'], [{ currency: 'rupees' }, 'currency'], [{ taskId: '00000000-0000-0000-0000-000000000000' }, 'taskId'],
  ];
  for (const [patch, field] of bad) {
    const r = await call(emp, 'POST', '/expenses', { ...base, ...patch }, { expect: 422 });
    assert(r.error.fields?.[field], `expected fields.${field} for ${JSON.stringify(patch)}: ${JSON.stringify(r.error.fields)}`);
  }
  const zero = await call(emp, 'POST', '/expenses', { ...base, amount: 0 }, { expect: 422 });
  assert(zero.error.fields.amount === 'Enter an amount greater than 0', zero.error.fields.amount);
  return `${bad.length} invalid bodies rejected`;
});
await step('list mine (newest first) + filters + summary', async () => {
  const mine = await call(emp, 'GET', '/expenses');
  assert(mine.every((x) => x.userId === myExpense.userId), 'mine contains other users');
  assert(mine.every((x, i) => i === 0 || mine[i - 1].spentOn >= x.spentOn), 'not sorted by spentOn desc');
  const travel = await call(emp, 'GET', '/expenses?category=travel');
  assert(travel.length && travel.every((x) => x.category === 'travel'), 'category filter');
  const q = await call(emp, 'GET', `/expenses?q=${encodeURIComponent('taxi')}`);
  assert(q.some((x) => x.id === myExpense.id), 'search');
  const s = await call(emp, 'GET', '/expenses/summary');
  assert(s.currency === 'INR' && s.count === mine.filter((x) => x.currency === 'INR').length && !s.byUser, `summary ${JSON.stringify(s).slice(0, 200)}`);
  const sum = Math.round(mine.filter((x) => x.currency === 'INR').reduce((a, x) => a + x.amount * 100, 0)) / 100;
  assert(s.total === sum, `total ${s.total} ≠ ${sum}`);
  return `${mine.length} entries, total ${s.currency} ${s.total}, ${s.byCategory.length} categories`;
});
await step('team scope: employee 403, admin & manager 200 (with byUser)', async () => {
  await call(emp, 'GET', '/expenses?scope=team', undefined, { expect: 403 });
  await call(emp, 'GET', '/expenses/summary?scope=team', undefined, { expect: 403 });
  await call(ind, 'GET', '/expenses?scope=team', undefined, { expect: 403 });
  const team = await call(admin, 'GET', '/expenses?scope=team');
  assert(new Set(team.map((x) => x.userId)).size > 1 && team.some((x) => x.id === myExpense.id), 'team view incomplete');
  const one = await call(admin, 'GET', `/expenses?scope=team&userId=${myExpense.userId}`);
  assert(one.length && one.every((x) => x.userId === myExpense.userId), 'userId filter');
  const s = await call(mgr, 'GET', '/expenses/summary?scope=team');
  assert(Array.isArray(s.byUser) && s.byUser.length > 1, 'byUser missing');
  return `${team.length} team entries, ${s.byUser.length} people, total ${s.currency} ${s.total}`;
});
await step('only the owner can edit/delete (admin read-only 403, others 404)', async () => {
  const upd = await call(emp, 'PATCH', `/expenses/${myExpense.id}`, { amount: 475.5, description: 'Taxi to the HR interview venue', merchant: 'Uber' });
  assert(upd.amount === 475.5 && upd.merchant === 'Uber' && upd.updatedAt, JSON.stringify(upd));
  await call(emp, 'PATCH', `/expenses/${myExpense.id}`, { amount: 0 }, { expect: 422 });
  await call(admin, 'PATCH', `/expenses/${myExpense.id}`, { amount: 1 }, { expect: 403 });
  await call(admin, 'DELETE', `/expenses/${myExpense.id}`, undefined, { expect: 403 });
  const karan = await login('karan@acme.test');
  await call(karan, 'PATCH', `/expenses/${myExpense.id}`, { amount: 1 }, { expect: 404 });
  await call(emp, 'DELETE', `/expenses/${myExpense.id}`);
  await call(emp, 'DELETE', `/expenses/${myExpense.id}`, undefined, { expect: 404 });
});
await step('individual: log an expense linked to own task', async () => {
  const tasks = await call(ind, 'GET', '/tasks?scope=mine');
  const e = await call(ind, 'POST', '/expenses', { clientId: `e2e-ind-${Date.now()}`, amount: 20, currency: 'usd', category: 'office', description: 'Stock photo', spentOn: ymd(new Date()), source: 'form', taskId: tasks.items[0].id }, { expect: 201 });
  assert(e.currency === 'USD' && e.taskId === tasks.items[0].id && e.orgId === undefined, JSON.stringify(e));
  const s = await call(ind, 'GET', '/expenses/summary');
  assert(s.otherCurrencies?.some((c) => c.currency === 'USD'), 'USD not reported separately');
  await call(ind, 'DELETE', `/expenses/${e.id}`);
});
await step('org currency: PATCH /org currency needs org.manage; validated', async () => {
  const o = await call(admin, 'PATCH', '/org', { currency: 'usd' });
  assert(o.currency === 'USD', o.currency);
  await call(admin, 'PATCH', '/org', { currency: 'DOLLARS' }, { expect: 422 });
  await call(mgr, 'PATCH', '/org', { currency: 'EUR' }, { expect: 403 });
  const back = await call(admin, 'PATCH', '/org', { currency: 'INR' });
  assert(back.currency === 'INR', 'reset failed');
});

// ---------------------------------------------------------------------------
group('Birthdays & work anniversaries');
await step('admin: today\'s birthday present, no birth year leaked', async () => {
  const c = await call(admin, 'GET', '/people/celebrations?days=30');
  const today = ymd(new Date());
  const anita = c.birthdays.find((b) => b.name === 'Anita Desai');
  assert(anita && anita.daysAway === 0 && anita.date === today, `Anita missing: ${JSON.stringify(c.birthdays.map((b) => [b.name, b.date]))}`);
  assert(c.birthdays.every((b, i) => i === 0 || c.birthdays[i - 1].daysAway <= b.daysAway), 'not sorted');
  const items = [...c.birthdays, ...c.anniversaries];
  assert(items.every((b) => !('dateOfBirth' in b) && !('joinedOn' in b) && b.date >= today), 'birth year / raw dates leaked');
  assert(!JSON.stringify(items).match(/\b(19\d\d|20[01]\d)-\d\d-\d\d/), 'birth year leaked');
  const karan = c.anniversaries.find((a) => a.name === 'Karan Mehta');
  assert(karan && karan.years === 3 && karan.daysAway <= 7, `anniversary: ${JSON.stringify(c.anniversaries)}`);
  assert(typeof c.missing.dateOfBirth === 'number' && typeof c.missing.joinedOn === 'number', 'missing counts');
  assert(!c.birthdays.some((b) => b.name === 'Meera Joshi' || b.name === 'Rohit Kulkarni'), 'inactive/pending members listed');
  return `${c.birthdays.length} birthdays, ${c.anniversaries.length} anniversaries in 30 days; missing ${JSON.stringify(c.missing)}`;
});
await step('manager 200, employee 403, individual 403, days out of range 422', async () => {
  const m = await call(mgr, 'GET', '/people/celebrations');
  assert(m.birthdays.length >= 1, 'manager sees none');
  await call(emp, 'GET', '/people/celebrations', undefined, { expect: 403 });
  await call(ind, 'GET', '/people/celebrations', undefined, { expect: 403 });
  await call(admin, 'GET', '/people/celebrations?days=0', undefined, { expect: 422 });
  await call(admin, 'GET', '/people/celebrations?days=367', undefined, { expect: 422 });
  const year = await call(admin, 'GET', '/people/celebrations?days=366');
  return `full year: ${year.birthdays.length} birthdays, ${year.anniversaries.length} anniversaries`;
});
await step('dates: PATCH /me dateOfBirth rules; employees carry dateOfBirth/joinedOn; directory hides them', async () => {
  await call(emp, 'PATCH', '/me', { dateOfBirth: ymd(new Date(Date.now() + 864e5)) }, { expect: 422 });
  await call(emp, 'PATCH', '/me', { dateOfBirth: '2020-01-01' }, { expect: 422 });
  await call(emp, 'PATCH', '/me', { dateOfBirth: '1900-01-01' }, { expect: 422 });
  const me = await call(emp, 'PATCH', '/me', { dateOfBirth: '1995-03-14' });
  assert(me.dateOfBirth === '1995-03-14', me.dateOfBirth);
  const emps = await call(admin, 'GET', '/employees');
  const anita = emps.find((u) => u.email === 'employee@acme.test');
  assert(anita.dateOfBirth === '1995-03-14' && /^\d{4}-\d{2}-\d{2}$/.test(anita.joinedOn ?? ''), JSON.stringify([anita.dateOfBirth, anita.joinedOn]));
  const dir = await call(emp, 'GET', '/directory');
  assert(dir.every((u) => u.dateOfBirth === undefined && u.joinedOn === undefined), 'directory leaks dates');
  await call(admin, 'PATCH', `/employees/${anita.id}`, { joinedOn: ymd(new Date(Date.now() + 3 * 864e5)) }, { expect: 422 });
  const upd = await call(admin, 'PATCH', `/employees/${anita.id}`, { joinedOn: '2022-06-01', dateOfBirth: null });
  assert(upd.joinedOn === '2022-06-01' && upd.dateOfBirth === undefined, JSON.stringify([upd.joinedOn, upd.dateOfBirth]));
  const created = await call(admin, 'POST', '/employees', { name: 'E2E Dated', email: `dated.${Date.now()}@acme.test`, roleId: anita.roleId, dateOfBirth: '1990-07-01' });
  assert(created.dateOfBirth === '1990-07-01' && created.joinedOn === ymd(new Date()), `new employee joinedOn ${created.joinedOn}`);
  // Restore Anita's seeded birthday (today, so the celebrations demo keeps working).
  const t = new Date();
  await call(admin, 'PATCH', `/employees/${anita.id}`, { dateOfBirth: `1995-${ymd(t).slice(5)}` });
  return `new employee joinedOn ${created.joinedOn}`;
});

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('\nFailures:');
  for (const f of failed) console.log(`  [${f.group}] ${f.name}: ${f.error}`);
}
process.exit(failed.length ? 1 : 0);
