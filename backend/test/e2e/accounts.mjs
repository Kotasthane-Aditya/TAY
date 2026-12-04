// Accounts (expenses + income) end-to-end check against a RUNNING backend.
//   BASE=http://127.0.0.1:3100/api/v1 PW=... EXPECT_INCOME=1 node test/e2e/accounts.mjs
// Uses the seeded demo users (admin@acme.test, employee@acme.test, individual@demo.test) and creates then deletes its own entries.
// EXPECT_INCOME=0 checks the "database not migrated yet" behaviour (income answers 503, expenses are unaffected).
const BASE = process.env.BASE ?? 'http://127.0.0.1:3000/api/v1';
const PW = process.env.PW;
const INCOME = process.env.EXPECT_INCOME !== '0';
if (!PW) throw new Error('set PW to the demo password');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const call = async (tok, method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j; try { j = await r.json(); } catch { j = undefined; }
  return { s: r.status, j };
};
const login = async (email) => { const r = await call(null, 'POST', '/auth/login', { email, password: PW }); return r.j?.accessToken ?? r.j?.tokens?.accessToken; };
const ymd = new Date().toISOString().slice(0, 10);
const run = Date.now().toString(36);
const mk = (type, extra = {}) => ({ clientId: `acct-${type}-${run}-${Math.random().toString(36).slice(2, 7)}`, amount: 1234.5, category: type === 'income' ? 'salary' : 'food', description: `${type} test ${run}`, spentOn: ymd, ...extra });

const admin = await login('admin@acme.test');
const emp = await login('employee@acme.test');
const ind = await login('individual@demo.test');
ok(admin && emp && ind, 'demo logins');

const e1 = await call(admin, 'POST', '/expenses', mk('expense'));
ok(e1.s === 201 && e1.j.type === 'expense' && e1.j.category === 'food', 'create expense -> 201, type=expense');
const eList = await call(admin, 'GET', `/expenses?from=${ymd}&to=${ymd}`);
ok(eList.s === 200 && eList.j.every((x) => x.type === 'expense') && eList.j.some((x) => x.id === e1.j.id), 'GET /expenses returns only expenses incl. the new one');

if (!INCOME) {
  const i0 = await call(admin, 'GET', '/income');
  ok(i0.s === 503 && i0.j?.error?.code === 'FEATURE_UNAVAILABLE', 'income is cleanly unavailable (503) before the migration');
  const i1 = await call(admin, 'POST', '/income', mk('income'));
  ok(i1.s === 503, 'creating income before the migration is refused (never saved as an expense)');
  const after = await call(admin, 'GET', `/expenses?from=${ymd}&to=${ymd}`);
  ok(!after.j.some((x) => x.description.startsWith('income test')), 'no income entry leaked into expenses');
  await call(admin, 'DELETE', `/expenses/${e1.j.id}`);
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
}

const i1 = await call(admin, 'POST', '/income', mk('income'));
ok(i1.s === 201 && i1.j.type === 'income' && i1.j.category === 'salary' && i1.j.amount === 1234.5, 'create income -> 201, type=income');
const iList = await call(admin, 'GET', `/income?from=${ymd}&to=${ymd}`);
ok(iList.s === 200 && iList.j.length > 0 && iList.j.every((x) => x.type === 'income') && iList.j.some((x) => x.id === i1.j.id), 'GET /income returns only income');
const eList2 = await call(admin, 'GET', `/expenses?from=${ymd}&to=${ymd}`);
ok(!eList2.j.some((x) => x.id === i1.j.id), 'income does not appear under /expenses');

const badCat = await call(admin, 'POST', '/income', mk('income', { category: 'food' }));
ok(badCat.s === 422 && badCat.j.error.fields?.category, 'expense category rejected for income (422)');
const badCat2 = await call(admin, 'POST', '/expenses', mk('expense', { category: 'salary' }));
ok(badCat2.s === 422 && badCat2.j.error.fields?.category, 'income category rejected for expense (422)');
const badAmt = await call(admin, 'POST', '/income', mk('income', { amount: 0 }));
ok(badAmt.s === 422 && badAmt.j.error.fields?.amount, 'income amount must be > 0');

const body = mk('income');
const r1 = await call(admin, 'POST', '/income', body); const r2 = await call(admin, 'POST', '/income', body);
ok(r1.s === 201 && r2.s === 200 && r1.j.id === r2.j.id, 'income create is idempotent on clientId (201 then 200, same id)');
const xtype = await call(admin, 'POST', '/expenses', { ...body });
ok(xtype.s === 422 || xtype.j?.type === 'expense' && xtype.j.id !== r1.j.id, 'same clientId on /expenses does not replay the income entry');

const sum = await call(admin, 'GET', `/income/summary?from=${ymd}&to=${ymd}`);
ok(sum.s === 200 && sum.j.total >= 1234.5 && sum.j.byCategory.some((c) => c.category === 'salary'), 'income summary has total and salary category');
const esum = await call(admin, 'GET', `/expenses/summary?from=${ymd}&to=${ymd}`);
ok(esum.s === 200 && !esum.j.byCategory.some((c) => c.category === 'salary'), 'expense summary has no income categories');

const p = await call(admin, 'PATCH', `/income/${i1.j.id}`, { category: 'freelance', amount: 99 });
ok(p.s === 200 && p.j.category === 'freelance' && p.j.amount === 99 && p.j.type === 'income', 'PATCH income');
const crossGet = await call(admin, 'PATCH', `/expenses/${i1.j.id}`, { amount: 5 });
ok(crossGet.s === 404, 'an income id is not reachable through /expenses (404)');
const crossGet2 = await call(admin, 'DELETE', `/income/${e1.j.id}`);
ok(crossGet2.s === 404, 'an expense id is not reachable through /income (404)');

const team = await call(admin, 'GET', `/income?scope=team&from=${ymd}&to=${ymd}`);
ok(team.s === 200 && team.j.every((x) => x.type === 'income') && team.j.some((x) => x.id === i1.j.id), 'team income (admin) lists members\' income');
const teamE = await call(admin, 'GET', `/expenses?scope=team&from=${ymd}&to=${ymd}`);
ok(teamE.s === 200 && teamE.j.every((x) => x.type === 'expense'), 'team expenses (admin) only expenses');
const empTeam = await call(emp, 'GET', '/income?scope=team');
ok(empTeam.s === 403, 'employee without expense.view_all: team income is 403');
const indTeam = await call(ind, 'GET', '/income?scope=team');
ok(indTeam.s === 403, 'individual account: team income is 403');

const empIncome = await call(emp, 'POST', '/income', mk('income'));
ok(empIncome.s === 201, 'employee can log own income');
const adminSeesOwn = await call(admin, 'GET', `/income?from=${ymd}&to=${ymd}`);
ok(!adminSeesOwn.j.some((x) => x.id === empIncome.j.id), "my income does not include another member's income");
const adminPatchOther = await call(admin, 'PATCH', `/income/${empIncome.j.id}`, { amount: 1 });
ok(adminPatchOther.s === 403, "admin cannot edit another member's income (read-only team view): 403");

const noauth = await call(null, 'GET', '/income');
ok(noauth.s === 401, 'income requires sign-in (401)');

for (const [t, id, tok] of [['income', i1.j.id, admin], ['income', r1.j.id, admin], ['income', empIncome.j.id, emp], ['expenses', e1.j.id, admin]]) await call(tok, 'DELETE', `/${t}/${id}`);
if (xtype.j?.id) await call(admin, 'DELETE', `/expenses/${xtype.j.id}`);
const gone = await call(admin, 'GET', `/income?from=${ymd}&to=${ymd}`);
ok(!gone.j.some((x) => x.description.includes(run)), 'cleanup: test entries deleted');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
