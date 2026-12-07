// End-to-end: instant sign-up (the default): phone required, email optional, no code to enter, signed in straight away.
// Run against a PRIVATE backend (never a real database) started WITHOUT REQUIRE_SIGNUP_VERIFICATION and with migration 009 applied:
//   BASE=http://127.0.0.1:3100/api/v1 node test/e2e/instant-signup.mjs
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const call = async (path, body, token) => {
  const r = await fetch(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const stamp = Date.now().toString().slice(-8);
const phoneA = `+91 9${stamp.slice(0, 4)} ${stamp.slice(4)}3`;
const phoneB = `9${stamp}4`;
const emailB = `instant${stamp}@signup.test`;
const PW = 'Instant@2026';

let r = await call('/auth/register', { name: 'No Phone', password: PW });
check('phone is still required', r.s === 422 && r.j.error?.fields?.phone === 'Phone number is required', JSON.stringify(r.j));
r = await call('/auth/register', { name: 'Weak', phone: phoneA, password: 'abc' });
check('password rules still apply', r.s === 422 && !!r.j.error?.fields?.password, JSON.stringify(r.j));

r = await call('/auth/register', { name: 'Instant Phone', phone: phoneA, password: PW });
check('phone-only sign-up returns a session, no code', r.s === 200 && r.j.kind === 'session' && !!r.j.session?.accessToken && !r.j.challengeId && r.j.session.user.email === '' && r.j.session.user.onboarded === false, JSON.stringify(r.j).slice(0, 220));
const tokenA = r.j.session?.accessToken;
r = await call('/me', null, tokenA);
check('the new session works', r.s === 200 && r.j.user?.name === 'Instant Phone', JSON.stringify(r.j).slice(0, 160));
r = await call('/auth/login', { phone: phoneA.replace(/\s/g, ''), password: PW });
check('signs in by phone straight away', r.s === 200 && r.j.user?.name === 'Instant Phone', JSON.stringify(r.j).slice(0, 160));
r = await call('/auth/register', { name: 'Dup', phone: phoneA, password: PW });
check('same phone cannot register twice', r.s === 409 && r.j.error?.fields?.phone === 'Already registered', JSON.stringify(r.j));

r = await call('/auth/register', { name: 'Instant Both', phone: phoneB, email: emailB.toUpperCase(), password: PW });
check('phone + email sign-up returns a session', r.s === 200 && r.j.kind === 'session' && r.j.session.user.email === emailB, JSON.stringify(r.j).slice(0, 220));
for (const [name, body] of [['by email', { email: emailB, password: PW }], ['by phone', { phone: phoneB, password: PW }]]) {
  r = await call('/auth/login', body);
  check(`signs in ${name}`, r.s === 200 && r.j.user?.email === emailB, JSON.stringify(r.j).slice(0, 160));
}
r = await call('/auth/register', { name: 'Dup mail', phone: `9${stamp}5`, email: emailB, password: PW });
check('same email cannot register twice', r.s === 409 && r.j.error?.fields?.email === 'Already registered', JSON.stringify(r.j));

// The email is optional however a client says "none": omitted, empty or null.
for (const [label, email, n] of [['omitted', undefined, 6], ['empty', '', 7], ['null', null, 8]]) {
  r = await call('/auth/register', { name: `No email ${label}`, phone: `9${stamp}${n}`, ...(email === undefined ? {} : { email }), password: PW });
  check(`sign-up without an email works (${label})`, r.s === 200 && r.j.kind === 'session' && r.j.session.user.email === '', JSON.stringify(r.j).slice(0, 200));
}

console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
