// Task list "kind" filter (individual vs organizational) against a RUNNING backend with a THROW-AWAY database.
//   BASE=http://127.0.0.1:3100/api/v1 PW=... node test/e2e/task-kind.mjs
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
const login = async (email) => { const r = await call(null, 'POST', '/auth/login', { email, password: PW }); return { tok: r.j?.accessToken, id: r.j?.user?.id, canViewAll: !!r.j?.user?.permissions?.includes('task.view_all') }; };
const run = Date.now().toString(36);
const admin = await login('admin@acme.test'), emp = await login('employee@acme.test'), mgr = await login('manager@acme.test');
const mk = (tok, title, assigneeIds) => call(tok, 'POST', '/tasks', { title: `KIND ${title} ${run}`, priority: 'low', dueAt: new Date(Date.now() + 86400e3).toISOString(), assigneeIds, clientId: `kind-${title}-${run}` });
const titles = async (u, qs) => ((await call(u.tok, 'GET', `/tasks?pageSize=500&${qs}`)).j.items ?? []).map((t) => t.title).filter((t) => t.includes(run));

const own = await mk(emp.tok, 'own', [emp.id]);                    // employee: personal to-do
const own2 = await mk(emp.tok, 'own-default', undefined);            // no assignees given: defaults to the creator
const fromAdmin = await mk(admin.tok, 'fromadmin', [emp.id]);        // admin assigns to the employee
const fromMgr = await mk(mgr.tok, 'frommgr', [emp.id]);              // manager assigns to the employee (created by the manager, assigned to someone else)
const shared = await mk(admin.tok, 'shared', [emp.id, mgr.id]);      // admin shares with employee and manager
ok([own, own2, fromAdmin, fromMgr, shared].every((r) => r.s === 201), 'sample tasks created (own, default-assignee, from admin, from manager, shared)');

let ind = await titles(emp, 'kind=individual&scope=mine');
ok(ind.includes(`KIND own ${run}`) && ind.includes(`KIND own-default ${run}`), 'employee individual: own personal tasks');
ok(!ind.some((t) => /fromadmin|frommgr|shared/.test(t)), 'employee individual: excludes tasks others assigned to them');
let org = await titles(emp, 'kind=organizational&scope=mine');
ok(org.includes(`KIND fromadmin ${run}`) && org.includes(`KIND frommgr ${run}`) && org.includes(`KIND shared ${run}`), 'employee organizational: assigned by admin, by manager, and shared');
ok(!org.some((t) => /KIND own/.test(t)), 'employee organizational: excludes personal tasks');
ok(!(await titles(emp, 'kind=organizational')).includes(`KIND own ${run}`), 'kind overrides the (default) scope');

const mOrg = await titles(mgr, 'kind=organizational');
ok(mOrg.includes(`KIND frommgr ${run}`) && mOrg.includes(`KIND shared ${run}`), 'manager organizational: tasks they delegated and tasks shared with them');
ok(mOrg.includes(`KIND fromadmin ${run}`) === mgr.canViewAll, 'manager organizational: organisation-wide only when the manager has task.view_all (' + mgr.canViewAll + ')');
const mInd = await titles(mgr, 'kind=individual');
ok(!mInd.some((t) => t.includes(run)), "manager individual: delegated/shared tasks are not personal tasks");

const aOrg = await titles(admin, 'kind=organizational&scope=org');
ok(['own', 'fromadmin', 'frommgr', 'shared'].every((k) => aOrg.some((t) => t.includes(`KIND ${k}`))), "admin (view_all) organizational: the whole organisation, including other people's tasks");
const aInd = await titles(admin, 'kind=individual');
ok(!aInd.some((t) => t.includes(run)), "admin individual: only the admin's own personal tasks (none yet)");
const adminOwn = await mk(admin.tok, 'adminpersonal', [admin.id]);
ok((await titles(admin, 'kind=individual')).includes(`KIND adminpersonal ${run}`), 'admin individual: own personal task appears');
ok(!(await titles(admin, 'kind=organizational')).includes(`KIND adminpersonal ${run}`), "admin organizational: excludes the admin's own personal task");

const bad = await call(emp.tok, 'GET', '/tasks?kind=nonsense');
ok(bad.s === 422 && bad.j.error.fields?.kind, 'unknown kind is rejected (422)');
const total = (await call(emp.tok, 'GET', '/tasks?kind=individual&pageSize=1')).j;
ok(typeof total.total === 'number' && total.total >= 2, 'total reflects the kind filter');
const withStatus = await titles(emp, 'kind=individual&status=pending');
ok(withStatus.includes(`KIND own ${run}`), 'kind combines with other filters (status)');
const noKind = await titles(emp, '');
ok(noKind.includes(`KIND own ${run}`) && noKind.includes(`KIND fromadmin ${run}`), 'without kind the old default (mine) is unchanged');
const forbidden = await call(emp.tok, 'GET', '/tasks?scope=org');
ok(forbidden.s === 403, 'scope=org still needs task.view_all');

for (const [tok, r] of [[emp.tok, own], [emp.tok, own2], [admin.tok, fromAdmin], [mgr.tok, fromMgr], [admin.tok, shared], [admin.tok, adminOwn]]) if (r?.j?.id) await call(tok, 'DELETE', `/tasks/${r.j.id}`);
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
