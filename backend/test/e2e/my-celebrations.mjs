// End-to-end: "My birthdays & anniversaries" (GET/POST/PATCH/DELETE /me/celebrations) for an individual account.
// Run against a PRIVATE backend (never a real database) with migration 011 applied:
//   BASE=http://127.0.0.1:3100/api/v1 node test/e2e/my-celebrations.mjs
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const call = async (method, path, body, token) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const stamp = Date.now().toString().slice(-8);
const signUp = async (name, n) => {
  let r = await call('POST', '/auth/register', { name, phone: `9${stamp}${n}`, password: 'Cele@2026' });
  r = await call('POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' }, r.j.session.accessToken);
  return r.j.session.accessToken;
};
const A = await signUp('Cele One', 1);
const B = await signUp('Cele Two', 2);

let r = await call('GET', '/me/celebrations', null, A);
check('starts empty', r.s === 200 && Array.isArray(r.j.items) && r.j.items.length === 0, JSON.stringify(r.j));
r = await call('POST', '/me/celebrations', { kind: 'birthday', name: 'Aditya', month: 12, day: 31 }, A);
const adi = r.j;
check('add a birthday (31 Dec)', r.s === 201 && adi.kind === 'birthday' && adi.name === 'Aditya' && adi.month === 12 && adi.day === 31 && /^\d{4}-12-31$/.test(adi.date) && Number.isInteger(adi.daysAway) && adi.source === 'manual', JSON.stringify(r.j));
r = await call('POST', '/me/celebrations', { kind: 'birthday', name: ' aditya ', month: 12, day: 31 }, A);
check('same person and date twice returns the existing entry', r.s === 200 && r.j.id === adi.id, JSON.stringify(r.j));
r = await call('POST', '/me/celebrations', { kind: 'anniversary', name: 'Priya & Rahul', month: 2, day: 14, year: 2015, note: 'Wedding', source: 'ai' }, A);
const pr = r.j;
check('add an anniversary with a year and note (voice source)', r.s === 201 && pr.kind === 'anniversary' && pr.year === 2015 && pr.years >= 11 && pr.note === 'Wedding' && pr.source === 'ai', JSON.stringify(r.j));
r = await call('POST', '/me/celebrations', { kind: 'birthday', name: 'आदित्य', month: 3, day: 5 }, A);
check('native-script names are stored', r.s === 201 && r.j.name === 'आदित्य', JSON.stringify(r.j));
r = await call('POST', '/me/celebrations', { kind: 'birthday', name: 'Leap', month: 2, day: 29 }, A);
check('29 Feb is allowed', r.s === 201, JSON.stringify(r.j));

for (const [label, body, field] of [
  ['30 Feb is rejected', { kind: 'birthday', name: 'X', month: 2, day: 30 }, 'day'],
  ['month 13 is rejected', { kind: 'birthday', name: 'X', month: 13, day: 1 }, 'month'],
  ['blank name is rejected', { kind: 'birthday', name: '  ', month: 1, day: 1 }, 'name'],
  ['unknown kind is rejected', { kind: 'party', name: 'X', month: 1, day: 1 }, 'kind'],
  ['future year is rejected', { kind: 'birthday', name: 'X', month: 1, day: 1, year: 2999 }, 'year'],
]) {
  r = await call('POST', '/me/celebrations', body, A);
  check(label, r.s === 422 && !!r.j.error?.fields?.[field], JSON.stringify(r.j));
}

r = await call('GET', '/me/celebrations', null, A);
const days = r.j.items.map((i) => i.daysAway);
check('list is sorted by next date', r.s === 200 && r.j.items.length === 4 && days.every((d, i) => i === 0 || days[i - 1] <= d), JSON.stringify(days));
r = await call('GET', '/me/celebrations', null, B);
check('another user sees none of them', r.s === 200 && r.j.items.length === 0, JSON.stringify(r.j));
r = await call('PATCH', `/me/celebrations/${adi.id}`, { name: 'Aditya K', day: 30 }, B);
check('another user cannot edit it', r.s === 404, JSON.stringify(r.j));
r = await call('DELETE', `/me/celebrations/${adi.id}`, null, B);
check('another user cannot delete it', r.s === 404, JSON.stringify(r.j));

r = await call('PATCH', `/me/celebrations/${adi.id}`, { name: 'Aditya K', day: 30 }, A);
check('edit name and day', r.s === 200 && r.j.name === 'Aditya K' && r.j.day === 30 && r.j.month === 12, JSON.stringify(r.j));
r = await call('PATCH', `/me/celebrations/${adi.id}`, { month: 2, day: 30 }, A);
check('edit to a day that does not exist is rejected', r.s === 422 && !!r.j.error?.fields?.day, JSON.stringify(r.j));
r = await call('PATCH', `/me/celebrations/${adi.id}`, { month: 2 }, A);
check('changing only the month re-checks the old day (30 Feb)', r.s === 422, JSON.stringify(r.j));
r = await call('DELETE', `/me/celebrations/${adi.id}`, null, A);
check('delete', r.s === 200 && r.j.ok === true, JSON.stringify(r.j));
r = await call('GET', '/me/celebrations', null, A);
check('deleted entry is gone', r.j.items.length === 3 && !r.j.items.some((i) => i.id === adi.id), JSON.stringify(r.j));
r = await call('GET', '/me/celebrations');
check('needs a session', r.s === 401, JSON.stringify(r.j));

// The daily reminder job: an entry for today (Asia/Kolkata) notifies its owner once.
const nowIst = new Date(Date.now() + 5.5 * 3600e3);
r = await call('POST', '/me/celebrations', { kind: 'birthday', name: 'Today Person', month: nowIst.getUTCMonth() + 1, day: nowIst.getUTCDate() }, A);
check('add an entry for today', r.s === 201 && r.j.daysAway === 0, JSON.stringify(r.j));
console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
