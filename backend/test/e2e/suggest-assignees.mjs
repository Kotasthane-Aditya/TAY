// End-to-end: "who is this task for?" on an IT company, from the AI suggestion to what each person sees.
// Run against a PRIVATE backend on a throwaway demo database (creates posts, employees and tasks), never a real one:
//   BASE=http://127.0.0.1:3104/api/v1 PW=Demo@1234 node test/e2e/suggest-assignees.mjs
const BASE = process.env.BASE ?? 'http://127.0.0.1:3104/api/v1';
const PW = process.env.PW ?? 'Demo@1234';
if (/:3000\b|\.sagehealthy|tay_local/.test(BASE)) throw new Error('refusing to run against a non-private backend');
let bad = 0;
const ok = (name, cond, extra) => { if (!cond) bad++; console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : JSON.stringify(extra)?.slice(0, 500) ?? ''); };
const call = async (method, path, body, token) => {
  const r = await fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const login = async (email) => (await call('POST', '/auth/login', { email, password: PW })).j.accessToken;
const run = Date.now().toString(36);
const admin = await login('admin@acme.test');
const roles = (await call('GET', '/roles', undefined, admin)).j;
const roleId = (base) => roles.find((r) => r.baseRole === base && r.system).id;

// An IT department: a manager, a team lead without any admin permission, and people of different trades.
const people = {};
const add = async (key, name, post, { role = 'employee', managerId } = {}) => {
  const list = (await call('GET', '/designations', undefined, admin)).j;
  const d = list.find((x) => x.name === post) ?? (await call('POST', '/designations', { name: post }, admin)).j;
  const email = `${key}.${run}@acme.test`;
  const r = await call('POST', '/employees', { name, email, roleId: roleId(role), designationId: d.id, managerId }, admin);
  if (!r.j.id) throw new Error(`employee ${key}: ${JSON.stringify(r)}`);
  people[key] = { id: r.j.id, name, token: await login(email) };
};
await add('boss', `Asha${run} Rane`, 'Engineering Manager', { role: 'manager' });
const under = { managerId: people.boss.id };
await add('lead', `Om${run} Lead`, 'Tech Lead', under);
await add('be1', `Ravi${run} Kumar`, 'Backend Developer', under);
await add('be2', `Neha${run} Joshi`, 'Node.js Developer', under);
await add('fe', `Tina${run} Shah`, 'Frontend Developer', under);
await add('ux', `Sara${run} Khan`, 'UI/UX Designer', under);
await add('qa', `Kiran${run} Patil`, 'QA Engineer', under);
await add('beOther', `Zed${run} Other`, 'Backend Developer'); // same trade, not under this manager
const P = people;
const set = (...keys) => keys.map((k) => P[k].id).sort().join();
const got = (ids) => [...(ids ?? [])].sort().join();
const suggest = (tasks, token, extra = {}) => call('POST', '/ai/suggest-assignees', { tasks: tasks.map((t, i) => ({ key: `k${i}`, title: t })), ...extra }, token);

// 1. The example: me + backend developers under me, nobody else.
const TITLE = 'Tomorrow we will connect internally to discuss backend things with backend team';
let r = await suggest([TITLE, 'Ask the frontend team to fix the menu', 'Prepare my appraisal notes'], P.boss.token);
ok('suggest 200', r.s === 200 && r.j.suggestions?.length === 3, r);
ok('me and backend developers', r.j.suggestions[0].mode === 'me_and_others' && got(r.j.suggestions[0].assigneeIds) === set('boss', 'be1', 'be2'), r.j);
ok('only others', r.j.suggestions[1].mode === 'others' && got(r.j.suggestions[1].assigneeIds) === set('fe'), r.j.suggestions[1]);
ok('only me', r.j.suggestions[2].mode === 'me' && got(r.j.suggestions[2].assigneeIds) === set('boss'), r.j.suggestions[2]);
const suggestion = r.j.suggestions[0];

// 2. Saved with that suggestion: who sees it.
const due = new Date(new Date().setHours(23, 0, 0, 0)).toISOString();
const task = await call('POST', '/tasks', { clientId: `aud-${run}`, title: TITLE, priority: 'medium', tags: [], source: 'form', kind: 'organizational', dueAt: due, assigneeIds: suggestion.assigneeIds }, P.boss.token);
ok('task created for them', task.s === 201 && got(task.j.assigneeIds) === set('boss', 'be1', 'be2'), task);
const sees = async (key) => {
  const [list, dash, detail, bell] = await Promise.all([
    call('GET', '/tasks?kind=organizational&pageSize=500', undefined, P[key].token), call('GET', '/dashboard/personal', undefined, P[key].token),
    call('GET', `/tasks/${task.j.id}`, undefined, P[key].token), call('GET', '/notifications', undefined, P[key].token),
  ]);
  const inDash = [...dash.j.today, ...dash.j.upcoming, ...dash.j.overdue].some((t) => t.id === task.j.id);
  return { list: list.j.items.some((t) => t.id === task.j.id), dash: inDash, detail: detail.s, bell: JSON.stringify(bell.j).includes(task.j.id) };
};
for (const k of ['be1', 'be2']) { const v = await sees(k); ok(`${k} sees it in tasks, dashboard and notifications`, v.list && v.dash && v.detail === 200 && v.bell, v); }
{ const v = await sees('boss'); ok('the manager sees it too', v.list && v.dash && v.detail === 200, v); }
for (const k of ['fe', 'ux', 'qa', 'beOther']) { const v = await sees(k); ok(`${k} cannot see it anywhere`, !v.list && !v.dash && v.detail === 404 && !v.bell, v); }

// 3. "Only others": not in the writer's organizational tab, still theirs to open.
const others = await call('POST', '/tasks', { clientId: `aud2-${run}`, title: 'Ask the frontend team to fix the menu', priority: 'medium', tags: [], source: 'form', kind: 'organizational', assigneeIds: [P.fe.id] }, P.boss.token);
const bossList = await call('GET', '/tasks?kind=organizational&pageSize=500', undefined, P.boss.token);
ok('only others: hidden from my organizational tab, openable', !bossList.j.items.some((t) => t.id === others.j.id) && (await call('GET', `/tasks/${others.j.id}`, undefined, P.boss.token)).s === 200);

// 4. A chosen mode is kept.
r = await suggest([TITLE], P.boss.token, { mode: 'others' });
ok('forced "others" leaves me out', r.j.suggestions[0].mode === 'others' && got(r.j.suggestions[0].assigneeIds) === set('be1', 'be2'), r.j);
r = await suggest(['Ask the legal team to check the contract'], P.boss.token, { mode: 'others' });
ok('nobody fits: asks for people', r.j.suggestions[0].needsPeople === true && r.j.suggestions[0].assigneeIds.length === 0, r.j);

// 5. A team lead without task.assign, whose people chose them under "Reports to".
r = await suggest([TITLE], P.lead.token);
ok('lead with no reports: empty pool', r.s === 200 && r.j.poolSize === 0 && r.j.suggestions[0].mode === 'me', r.j);
for (const k of ['be1', 'fe']) await call('PATCH', '/me', { jobRole: k === 'be1' ? 'Backend Developer' : 'Frontend Developer', reportsTo: `Tech Lead — ${P.lead.name}` }, P[k].token);
r = await suggest([TITLE], P.lead.token);
ok('lead: only own reports are considered', r.j.poolSize === 2 && got(r.j.suggestions[0].assigneeIds) === set('lead', 'be1'), r.j);
const byLead = await call('POST', '/tasks', { clientId: `aud3-${run}`, title: TITLE, priority: 'medium', tags: [], source: 'form', assigneeIds: r.j.suggestions[0].assigneeIds }, P.lead.token);
ok('lead may save the suggestion', byLead.s === 201, byLead);
const notMine = await call('POST', '/tasks', { clientId: `aud4-${run}`, title: TITLE, priority: 'medium', tags: [], source: 'form', assigneeIds: [P.ux.id] }, P.lead.token);
ok('lead cannot assign someone else', notMine.s === 403, notMine);

// 6. Guards.
ok('individual accounts: 403', (await suggest([TITLE], await login('individual@demo.test'))).s === 403);
ok('signed out: 401', (await suggest([TITLE])).s === 401);
ok('empty title: 422', (await suggest([' '], P.boss.token)).s === 422);
console.log(bad ? `\n${bad} FAILED` : '\nALL PASSED');
process.exit(bad ? 1 : 0);
