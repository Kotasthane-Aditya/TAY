// End-to-end: signing in by phone number or email needs no verification code.
// A self-registered account still marked INACTIVE (it was waiting for a sign-up code) is activated by its correct password.
// Run against a PRIVATE backend and its private MySQL (socket /tmp/tay-e2e-mysql.sock), never a real database:
//   BASE=http://127.0.0.1:3100/api/v1 node test/e2e/login-no-verification.mjs
import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const SOCKET = '/tmp/tay-e2e-mysql.sock';
const sql = (q) => execFileSync('mysql', ['--no-defaults', '-uroot', `--socket=${SOCKET}`, '-N', 'tay_e2e', '-e', q], { encoding: 'utf8', env: { PATH: process.env.PATH } }).trim();
if (sql('SELECT DATABASE()') !== 'tay_e2e') throw new Error('ABORT: not the private test database');
const call = async (method, path, body, token) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const stamp = Date.now().toString().slice(-8);
const status = (phoneOrEmail) => sql(`SELECT status FROM users WHERE ${phoneOrEmail.includes('@') ? 'email' : 'phone'} = '${phoneOrEmail}'`);
const pending = (key) => sql(`UPDATE users SET status='INACTIVE' WHERE ${key.includes('@') ? 'email' : 'phone'} = '${key}'`);
const pw = 'Login@2026';

// 1. pending account, sign in by phone number
const phone = `9${stamp}1`;
let r = await call('POST', '/auth/register', { name: 'Pending Phone', phone, password: pw });
check('sign-up works', r.s === 200 && r.j.session?.accessToken, JSON.stringify(r.j).slice(0, 200));
pending(phone);
check('account is waiting for verification', status(phone) === 'INACTIVE');
r = await call('POST', '/auth/login', { phone, password: 'Wrong@2026' });
check('wrong password is still rejected', r.s === 401, JSON.stringify(r.j));
check('...and does not activate the account', status(phone) === 'INACTIVE');
r = await call('POST', '/auth/login', { phone, password: pw });
check('phone number + password signs in without a code', r.s === 200 && !!r.j.accessToken, JSON.stringify(r.j).slice(0, 200));
check('...and the account is now active', status(phone) === 'ACTIVE');

// 2. pending account, sign in by email (the single `identifier` field and the older `email` field)
const email = `pending${stamp}@example.test`;
r = await call('POST', '/auth/register', { name: 'Pending Email', phone: `9${stamp}2`, email, password: pw });
check('sign-up with email works', r.s === 200, JSON.stringify(r.j).slice(0, 200));
pending(email);
r = await call('POST', '/auth/login', { identifier: email, password: pw });
check('email + password signs in without a code', r.s === 200 && !!r.j.accessToken, JSON.stringify(r.j).slice(0, 200));
check('...and the account is now active', status(email) === 'ACTIVE');
pending(email);
r = await call('POST', '/auth/login', { email, password: pw });
check('the older `email` field works the same', r.s === 200, JSON.stringify(r.j));

// 3. an onboarded (workspace member) account that is INACTIVE is not silently re-activated, and LOCKED stays locked
const phone3 = `9${stamp}3`;
r = await call('POST', '/auth/register', { name: 'Member', phone: phone3, password: pw });
r = await call('POST', '/me/onboarding', { accountType: 'individual', language: 'en-IN', timezone: 'Asia/Kolkata' }, r.j.session.accessToken);
check('onboarding works', r.s === 200, JSON.stringify(r.j).slice(0, 200));
pending(phone3);
r = await call('POST', '/auth/login', { phone: phone3, password: pw });
check('an INACTIVE workspace member keeps the old gate', r.s === 403, JSON.stringify(r.j));
sql(`UPDATE users SET status='LOCKED' WHERE phone='${phone3}'`);
r = await call('POST', '/auth/login', { phone: phone3, password: pw });
check('a LOCKED account stays locked', r.s === 403 && /locked/i.test(r.j.error?.message ?? ''), JSON.stringify(r.j));
console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
process.exit(bad ? 1 : 0);
