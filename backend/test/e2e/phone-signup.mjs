// End-to-end: phone-required / email-optional sign-up, SMS-code verification, sign-in by phone, password reset by phone.
// Run against a PRIVATE backend (never a real database): BASE=http://127.0.0.1:3100/api/v1 node test/e2e/phone-signup.mjs
// The backend must run with REQUIRE_SIGNUP_VERIFICATION=true, without an SMS provider (codes come back as devCode) and with
// migration 009 applied. The default (instant sign-up) is covered by test/e2e/instant-signup.mjs.
const BASE = process.env.BASE ?? 'http://127.0.0.1:3100/api/v1';
const call = async (path, body) => {
  const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
const stamp = Date.now().toString().slice(-8);
const phoneA = `+91 9${stamp.slice(0, 4)} ${stamp.slice(4)}1`;          // phone only
const phoneB = `9${stamp.slice(0, 4)}${stamp.slice(4)}2`;                 // phone + email
const emailB = `both${stamp}@signup.test`;
const PW = 'Phone@2026';

// ---- validation
let r = await call('/auth/register', { name: 'No Phone', password: PW });
check('phone is required', r.s === 422 && r.j.error?.fields?.phone === 'Phone number is required', JSON.stringify(r.j));
r = await call('/auth/register', { name: 'Bad Phone', phone: 'abc', password: PW });
check('phone must look like a phone number', r.s === 422 && r.j.error?.fields?.phone === 'Enter a valid phone number', JSON.stringify(r.j));
r = await call('/auth/register', { name: 'Bad Email', phone: phoneA, email: 'nope@', password: PW });
check('a typed email must be valid', r.s === 422 && !!r.j.error?.fields?.email, JSON.stringify(r.j));
r = await call('/auth/register', { name: 'Weak', phone: phoneA, password: 'abc' });
check('password rules still apply', r.s === 422 && !!r.j.error?.fields?.password, JSON.stringify(r.j));

// ---- phone-only sign-up, code by SMS
r = await call('/auth/register', { name: 'Phone Only', phone: phoneA, email: '', password: PW });
check('phone-only register -> SMS challenge', r.s === 200 && r.j.channel === 'sms' && /•/.test(r.j.destinationMasked) && !!r.j.devCode, JSON.stringify(r.j));
const chA = r.j;
r = await call('/auth/login', { phone: phoneA, password: PW });
check('cannot sign in before verifying', r.s === 403 && /Verify your email/.test(r.j.error?.message), JSON.stringify(r.j));
r = await call('/auth/otp/resend', { challengeId: chA.challengeId });
check('resend keeps the SMS channel', r.s === 200 && r.j.channel === 'sms' && r.j.challengeId !== chA.challengeId, JSON.stringify(r.j));
const chA2 = r.j;
r = await call('/auth/otp/verify', { challengeId: chA2.challengeId, code: '000000' });
check('wrong code rejected', r.s === 400, JSON.stringify(r.j));
r = await call('/auth/otp/verify', { challengeId: chA2.challengeId, code: chA2.devCode });
check('right code activates the account and signs in', r.s === 200 && r.j.kind === 'session' && r.j.session?.user?.email === '', JSON.stringify(r.j).slice(0, 200));
r = await call('/auth/login', { identifier: phoneA.replace(/\s/g, ''), password: PW });
check('phone-only user signs in with the phone number', r.s === 200 && r.j.user?.name === 'Phone Only', JSON.stringify(r.j).slice(0, 200));
r = await call('/auth/register', { name: 'Dup', phone: phoneA, password: PW });
check('same phone cannot register twice', r.s === 409 && r.j.error?.fields?.phone === 'Already registered', JSON.stringify(r.j));

// ---- phone + email sign-up
r = await call('/auth/register', { name: 'Both', phone: phoneB, email: emailB.toUpperCase(), password: PW });
check('phone + email -> the code still goes to the PHONE, never the email', r.s === 200 && r.j.channel === 'sms' && /^\+?[\d*•\s-]+$/.test(r.j.destinationMasked ?? '') && !String(r.j.destinationMasked).includes('@') && !!r.j.devCode, JSON.stringify(r.j));
r = await call('/auth/register', { name: 'Both again', phone: phoneB, email: emailB, password: PW });
check('unverified sign-up can be retried', r.s === 200 && !!r.j.devCode, JSON.stringify(r.j));
const chB = r.j;
r = await call('/auth/otp/verify', { challengeId: chB.challengeId, code: chB.devCode });
check('code verification works and keeps the email on the account', r.s === 200 && r.j.kind === 'session' && r.j.session?.user?.email === emailB, JSON.stringify(r.j).slice(0, 200));
for (const [name, body] of [['by email', { email: emailB, password: PW }], ['by phone', { phone: phoneB, password: PW }]]) {
  r = await call('/auth/login', body);
  check(`phone+email user signs in ${name}`, r.s === 200 && r.j.user?.email === emailB, JSON.stringify(r.j).slice(0, 160));
}
r = await call('/auth/register', { name: 'Dup mail', phone: `9${stamp}99`, email: emailB, password: PW });
check('same email cannot register twice', r.s === 409 && r.j.error?.fields?.email === 'Already registered', JSON.stringify(r.j));

// ---- password reset by phone and by email
r = await call('/auth/password/forgot', { phone: phoneA });
check('forgot by phone -> SMS challenge', r.s === 200 && r.j.channel === 'sms' && !!r.j.devCode, JSON.stringify(r.j));
const fa = r.j;
r = await call('/auth/otp/verify', { challengeId: fa.challengeId, code: fa.devCode });
check('reset code gives a reset token', r.s === 200 && r.j.kind === 'reset' && !!r.j.resetToken, JSON.stringify(r.j));
r = await call('/auth/password/reset', { resetToken: r.j.resetToken, newPassword: 'Changed@2026' });
check('password reset', r.s === 200, JSON.stringify(r.j));
r = await call('/auth/login', { phone: phoneA, password: PW });
check('old password no longer works', r.s === 401, JSON.stringify(r.j));
r = await call('/auth/login', { phone: phoneA, password: 'Changed@2026' });
check('new password works by phone', r.s === 200, JSON.stringify(r.j).slice(0, 120));
r = await call('/auth/password/forgot', { email: emailB });
check('forgot by email still uses email', r.s === 200 && r.j.channel === 'email' && !!r.j.devCode, JSON.stringify(r.j));
r = await call('/auth/password/forgot', { phone: '9000000001' });
check('unknown phone gets the same shape (no account hint)', r.s === 200 && r.j.channel === 'sms' && !r.j.devCode && !!r.j.challengeId, JSON.stringify(r.j));
r = await call('/auth/password/forgot', { identifier: 'xyz' });
check('forgot with garbage -> 422', r.s === 422 && !!r.j.error?.fields?.identifier, JSON.stringify(r.j));
r = await call('/auth/password/forgot', { email: 'nope@' });
check('forgot with a bad email reports it on `email`', r.s === 422 && !!r.j.error?.fields?.email, JSON.stringify(r.j));

console.log(bad ? `${bad} FAILED` : 'ALL PASS');
process.exit(bad ? 1 : 0);
