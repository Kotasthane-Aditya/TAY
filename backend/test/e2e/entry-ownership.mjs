// End-to-end: expense / income entries are personal or organizational; the team never sees personal ones.
// Run against a PRIVATE backend (never a real database) with migration 012 applied:
//   BASE=http://127.0.0.1:3100/api/v1 node test/e2e/entry-ownership.mjs
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const call = async (method, path, body, token) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const login = async (email) => (await call('POST', '/auth/login', { email, password: 'Demo@1234' })).j.accessToken;
const today = new Date().toISOString().slice(0, 10);
const stamp = Date.now();
const entry = (extra) => ({ clientId: `own-${stamp}-${Math.random().toString(36).slice(2, 8)}`, amount: 123, category: 'other', description: 'Ownership test', spentOn: today, ...extra });

const admin = await login('admin@acme.test');
const employee = await login('employee@acme.test');

let r = await call('POST', '/expenses', entry({ description: 'Org taxi' }), employee);
check('business default is organizational', r.s === 201 && r.j.ownership === 'organizational', JSON.stringify(r.j));
const orgId = r.j.id;
r = await call('POST', '/expenses', entry({ description: 'My movie', ownership: 'personal' }), employee);
check('business user can file a personal expense', r.s === 201 && r.j.ownership === 'personal', JSON.stringify(r.j));
const personalId = r.j.id;
r = await call('POST', '/income', entry({ category: 'salary', description: 'My side job', ownership: 'personal' }), employee);
check('personal income', r.s === 201 && r.j.type === 'income' && r.j.ownership === 'personal', JSON.stringify(r.j));
r = await call('POST', '/income', entry({ category: 'business', description: 'Client payment', ownership: 'organizational' }), employee);
check('organizational income', r.s === 201 && r.j.ownership === 'organizational', JSON.stringify(r.j));
r = await call('POST', '/expenses', entry({ ownership: 'sideways' }), employee);
check('bad ownership is rejected', r.s === 422 && !!r.j.error?.fields?.ownership, JSON.stringify(r.j));

r = await call('GET', '/expenses?scope=mine', null, employee);
check('my list holds both', r.s === 200 && r.j.some((e) => e.id === orgId) && r.j.some((e) => e.id === personalId), JSON.stringify(r.j).slice(0, 200));
r = await call('GET', '/expenses?scope=mine&ownership=personal', null, employee);
check('filter personal', r.j.length > 0 && r.j.every((e) => e.ownership === 'personal') && r.j.some((e) => e.id === personalId), JSON.stringify(r.j).slice(0, 200));
r = await call('GET', '/expenses?scope=mine&ownership=organizational', null, employee);
check('filter organizational', r.j.length > 0 && r.j.every((e) => e.ownership === 'organizational') && !r.j.some((e) => e.id === personalId), JSON.stringify(r.j).slice(0, 200));
r = await call('GET', '/expenses?scope=mine&ownership=nope', null, employee);
check('bad filter value is rejected', r.s === 422, JSON.stringify(r.j));
r = await call('GET', '/expenses?scope=team', null, admin);
check('team view shows the organizational entry but never the personal one', r.s === 200 && r.j.some((e) => e.id === orgId) && !r.j.some((e) => e.id === personalId), JSON.stringify(r.j).slice(0, 200));
r = await call('GET', '/income?scope=team', null, admin);
check('team income hides personal income', r.s === 200 && r.j.every((e) => e.ownership === 'organizational') && r.j.some((e) => e.description === 'Client payment'), JSON.stringify(r.j).slice(0, 200));
r = await call('GET', '/expenses/summary?scope=mine&ownership=personal', null, employee);
check('summary honours the filter', r.s === 200 && r.j.count >= 1, JSON.stringify(r.j).slice(0, 200));

r = await call('PATCH', `/expenses/${personalId}`, { ownership: 'organizational' }, employee);
check('switch personal -> organizational', r.s === 200 && r.j.ownership === 'organizational', JSON.stringify(r.j));
r = await call('GET', '/expenses?scope=team', null, admin);
check('it now appears in the team view', r.j.some((e) => e.id === personalId), JSON.stringify(r.j).slice(0, 100));

// An individual account: personal by default, organizational is just a tag.
const stampN = Date.now().toString().slice(-8);
r = await call('POST', '/auth/register', { name: 'Solo Money', phone: `9${stampN}6`, password: 'Money@2026' });
let solo = r.j.session.accessToken;
r = await call('POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' }, solo);
solo = r.j.session.accessToken;
r = await call('POST', '/expenses', entry({ description: 'Groceries' }), solo);
check('individual default is personal', r.s === 201 && r.j.ownership === 'personal', JSON.stringify(r.j));
r = await call('POST', '/income', entry({ category: 'freelance', description: 'Design job', ownership: 'organizational' }), solo);
check('individual can tag organizational', r.s === 201 && r.j.ownership === 'organizational', JSON.stringify(r.j));
r = await call('GET', '/income?scope=mine&ownership=organizational', null, solo);
check('individual organizational filter', r.s === 200 && r.j.length === 1 && r.j[0].description === 'Design job', JSON.stringify(r.j));
console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
