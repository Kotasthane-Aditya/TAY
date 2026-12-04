// End-to-end: an INDIVIDUAL account can file tasks as "individual" or "organizational" and list them separately.
// Run against a PRIVATE backend (never a real database) with migration 010 applied:
//   BASE=http://127.0.0.1:3100/api/v1 node test/e2e/individual-task-kind.mjs
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const call = async (method, path, body, token) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const stamp = Date.now().toString().slice(-8);
const PW = 'Kinds@2026';

let r = await call('POST', '/auth/register', { name: 'Solo User', phone: `9${stamp}7`, password: PW });
let token = r.j.session?.accessToken;
r = await call('POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' }, token);
token = r.j.session?.accessToken;
check('individual account onboarded', r.s === 200 && r.j.user?.accountType === 'individual' && !!token, JSON.stringify(r.j).slice(0, 200));

const make = (title, kind) => call('POST', '/tasks', { title, priority: 'medium', ...(kind ? { kind } : {}) }, token);
const personal = await make('Buy groceries', 'individual');
const shared = await make('Plan team offsite', 'organizational');
const plain = await make('No kind given');
check('individual kind stored', personal.s === 201 && personal.j.kind === 'individual', JSON.stringify(personal.j).slice(0, 200));
check('organizational kind stored', shared.s === 201 && shared.j.kind === 'organizational', JSON.stringify(shared.j).slice(0, 200));
check('kind defaults to individual', plain.s === 201 && plain.j.kind === 'individual', JSON.stringify(plain.j).slice(0, 200));
r = await make('Bad kind', 'sideways');
check('unknown kind is rejected', r.s === 422 && !!r.j.error?.fields?.kind, JSON.stringify(r.j));

const titles = async (kind) => (await call('GET', `/tasks?kind=${kind}`, null, token)).j.items?.map((t) => t.title).sort() ?? (await call('GET', `/tasks?kind=${kind}`, null, token)).j;
const ind = await titles('individual');
const org = await titles('organizational');
check('individual list', JSON.stringify(ind) === JSON.stringify(['Buy groceries', 'No kind given']), JSON.stringify(ind));
check('organizational list', JSON.stringify(org) === JSON.stringify(['Plan team offsite']), JSON.stringify(org));

r = await call('PATCH', `/tasks/${personal.j.id}`, { version: personal.j.version, kind: 'organizational' }, token);
check('a task can be moved to organizational', r.s === 200 && r.j.kind === 'organizational', JSON.stringify(r.j).slice(0, 200));
const org2 = await titles('organizational');
check('moved task now appears in the organizational list', org2.includes('Buy groceries') && org2.length === 2, JSON.stringify(org2));
r = await call('PATCH', `/tasks/${personal.j.id}`, { version: r.j.version, kind: 'bogus' }, token);
check('bad kind on edit is rejected', r.s === 422 && !!r.j.error?.fields?.kind, JSON.stringify(r.j));

console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
