import test from 'node:test';
import assert from 'node:assert/strict';
import { createMailer } from '../src/lib/mailer.js';
import { otpEmail, welcomeEmployeeEmail, joinApprovedEmail, joinDeclinedEmail, joinPendingEmail } from '../src/lib/mail-templates.js';
import { sessionTools } from '../src/http/session.js';
import { ApiError } from '../src/http/errors.js';

const appUrl = 'https://tay.co.in';
const fakeTransport = (fail = false) => {
  const sent = [];
  return {
    sent,
    async sendMail(msg) {
      if (fail) throw Object.assign(new Error('SMTP down'), { responseCode: 454 });
      sent.push(msg);
      return { messageId: `<${sent.length}@test>` };
    },
  };
};
const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

test('OTP template: code, logo, brand, accessible markup and plain text', () => {
  const m = otpEmail({ appUrl, name: 'Asha<script>', code: '123456', purpose: 'VERIFY_EMAIL' });
  assert.match(m.subject, /123456 is your tay\.co\.in verification code/);
  assert.match(m.html, /<html lang="en">/);
  assert.match(m.html, /https:\/\/tay\.co\.in\/brand\/tay-logo-light\.png/);
  assert.match(m.html, /alt="tay\.co\.in"/);
  assert.match(m.html, /#4f46e5/);
  assert.match(m.html, /role="presentation"/);
  assert.match(m.html, /Asha&lt;script&gt;/);
  assert.doesNotMatch(m.html, /<script>/);
  assert.match(m.text, /123456/);
  assert.match(m.text, /tay\.co\.in · https:\/\/tay\.co\.in/);
  const reset = otpEmail({ appUrl, name: 'A', code: '654321', purpose: 'RESET_PASSWORD' });
  assert.match(reset.subject, /password reset code/);
});

test('notification templates', () => {
  assert.match(joinPendingEmail({ appUrl, name: 'Ravi', organizationName: 'Acme' }).text, /Acme.*received/s);
  assert.match(joinApprovedEmail({ appUrl, name: 'Ravi', organizationName: 'Acme', note: 'Welcome' }).html, /https:\/\/tay\.co\.in\/login/);
  assert.match(joinDeclinedEmail({ appUrl, name: 'Ravi', organizationName: 'Acme', note: 'Not now' }).text, /Reason: "Not now"/);
  const prod = welcomeEmployeeEmail({ appUrl, name: 'Ravi K', email: 'ravi@x.in', organizationName: 'Acme', invitedBy: 'Priya' });
  assert.match(prod.text, /https:\/\/tay\.co\.in\/forgot-password/);
  assert.match(prod.text, /ravi@x\.in/);
  assert.doesNotMatch(prod.text, /Demo@1234/);
  const dev = welcomeEmployeeEmail({ appUrl, name: 'Ravi', email: 'ravi@x.in', organizationName: 'Acme', temporaryPassword: 'Demo@1234' });
  assert.match(dev.text, /Demo@1234/);
});

test('mailer sends through the transport; notify never throws', async () => {
  const transport = fakeTransport();
  const mailer = createMailer({ mail: { from: 'tay.co.in <no-reply@tay.co.in>' }, appUrl, transport, logger: silentLog });
  assert.equal(mailer.configured, true);
  await mailer.send('otp', 'u@x.in', { name: 'U', code: '111222', purpose: 'VERIFY_EMAIL' });
  assert.equal(transport.sent[0].to, 'u@x.in');
  assert.equal(transport.sent[0].from, 'tay.co.in <no-reply@tay.co.in>');
  assert.match(transport.sent[0].text, /111222/);
  const failing = createMailer({ mail: {}, appUrl, transport: fakeTransport(true), logger: silentLog });
  assert.equal(await failing.notify('joinPending', 'u@x.in', { name: 'U', organizationName: 'Acme' }), null);
  const none = createMailer({ mail: {}, appUrl });
  assert.equal(none.configured, false);
  assert.equal(await none.notify('joinPending', 'u@x.in', {}), null);
  await assert.rejects(none.send('otp', 'u@x.in', { code: '1' }), /not configured/);
});

// createOtp with a fake DB / Fastify instance.
function harness({ isProduction, exposeDevOtp, mailer }) {
  const queries = [];
  const db = {
    async query(sql) {
      queries.push(sql);
      if (/SELECT display_name/.test(sql)) return [[{ display_name: 'Asha' }]];
      return [{ affectedRows: 1 }];
    },
  };
  const app = { log: silentLog, jwt: {} };
  const tools = sessionTools(app, { db, config: { isProduction, exposeDevOtp }, mailer });
  return { tools, queries };
}
const USER = '00000000-0000-0000-0000-000000000001';

test('createOtp: development without SMTP returns devCode (unchanged behaviour)', async () => {
  const { tools } = harness({ isProduction: false, exposeDevOtp: true, mailer: createMailer({ mail: {} }) });
  const r = await tools.createOtp(USER, 'asha@x.in', 'VERIFY_EMAIL');
  assert.match(r.devCode, /^\d{6}$/);
  assert.equal(r.channel, 'email');
});

test('createOtp: production without SMTP → 503 SERVICE_UNAVAILABLE before touching the DB', async () => {
  const { tools, queries } = harness({ isProduction: true, exposeDevOtp: false, mailer: createMailer({ mail: {} }) });
  await assert.rejects(tools.createOtp(USER, 'asha@x.in', 'VERIFY_EMAIL'), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.status, 503);
    assert.equal(e.code, 'SERVICE_UNAVAILABLE');
    assert.equal(e.message, 'Email delivery is not configured. Contact support.');
    return true;
  });
  assert.equal(queries.length, 0);
});

test('createOtp: SMTP configured → emails the code, no devCode in production', async () => {
  const transport = fakeTransport();
  const { tools } = harness({ isProduction: true, exposeDevOtp: false, mailer: createMailer({ mail: { from: 'x' }, appUrl, transport, logger: silentLog }) });
  const r = await tools.createOtp(USER, 'asha@x.in', 'RESET_PASSWORD');
  assert.equal(r.devCode, undefined);
  assert.equal(transport.sent.length, 1);
  assert.match(transport.sent[0].subject, /password reset code/);
  assert.match(transport.sent[0].text, /Hi Asha/);
});

test('createOtp: send failure → 503 and the challenge is deleted', async () => {
  const { tools, queries } = harness({ isProduction: true, exposeDevOtp: false, mailer: createMailer({ mail: {}, appUrl, transport: fakeTransport(true), logger: silentLog }) });
  await assert.rejects(tools.createOtp(USER, 'asha@x.in', 'VERIFY_EMAIL'), (e) => {
    assert.equal(e.status, 503);
    assert.equal(e.code, 'SERVICE_UNAVAILABLE');
    assert.equal(e.message, 'We couldn’t send the verification email. Please try again shortly.');
    return true;
  });
  assert.ok(queries.some((q) => /INSERT INTO otp_challenges/.test(q)));
  assert.ok(queries.some((q) => /DELETE FROM otp_challenges/.test(q)));
});
