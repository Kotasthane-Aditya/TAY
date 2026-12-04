// Session and OTP helpers shared by the auth and join-link routes.
import crypto from 'node:crypto';
import { hashSecret } from '../auth/service.js';
import { loadContext } from '../domain/users.js';
import { newId, randomToken, sha256 } from '../lib/ids.js';
import { maskPhone } from '../lib/sms.js';
import { fail } from './errors.js';

export const maskEmail = (email) => {
  const [n, d] = email.split('@');
  return `${n.slice(0, 2)}${'•'.repeat(Math.max(n.length - 2, 1))}@${d}`;
};

export const EMAIL_NOT_CONFIGURED = 'Email delivery is not configured. Contact support.';
export const EMAIL_SEND_FAILED = 'We couldn’t send the verification email. Please try again shortly.';
const OTP_MINUTES = 10;

export const SMS_NOT_CONFIGURED = 'SMS delivery is not configured. Contact support.';
export const SMS_SEND_FAILED = 'We couldn’t send the verification code. Please try again shortly.';

export function sessionTools(app, { db, config, mailer, sms }) {
  async function issueSession(userId, orgId) {
    const ctx = await loadContext(db, userId, orgId);
    const accessToken = app.jwt.sign({ sub: userId, orgId: ctx.orgId }, { expiresIn: config.jwtAccessTtl });
    const refreshToken = randomToken();
    await db.query(
      `INSERT INTO refresh_tokens (id, user_id, organization_id, token_hash, expires_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?)`,
      [newId(), userId, ctx.orgId, sha256(refreshToken), new Date(Date.now() + config.refreshTtlDays * 864e5)],
    );
    const { exp } = app.jwt.decode(accessToken);
    return { accessToken, refreshToken, expiresAt: new Date(exp * 1000).toISOString(), user: ctx.user, organization: ctx.organization };
  }

  /**
   * OTP endpoints call this before doing any work: in production without SMTP no code could ever reach the
   * user, so fail fast (503) instead of creating accounts or challenges nobody can complete.
   */
  function assertEmailDelivery() {
    if (config.isProduction && !mailer?.configured) fail(503, 'SERVICE_UNAVAILABLE', EMAIL_NOT_CONFIGURED);
  }

  /** Same fail-fast rule for codes that have to go out by SMS. */
  function assertSmsDelivery() {
    if (config.isProduction && !sms?.configured) fail(503, 'SERVICE_UNAVAILABLE', SMS_NOT_CONFIGURED);
  }

  /** A challenge's channel follows its destination: an address with "@" is email, anything else is a phone number. */
  const channelOf = (destination) => (String(destination).includes('@') ? 'email' : 'sms');
  const assertDelivery = (channel) => (channel === 'sms' ? assertSmsDelivery() : assertEmailDelivery());

  /**
   * Where to send a sign-up code when the person gave a phone number and maybe an email. SMS when a provider is set up (the
   * phone is the one contact everybody has); otherwise the email if there is one; otherwise SMS, which in development just
   * logs the code and in production answers 503.
   */
  function pickChannel({ hasEmail }) {
    if (sms?.configured) return 'sms';
    return hasEmail ? 'email' : 'sms';
  }

  async function createOtp(userId, destination, purpose, channel = channelOf(destination)) {
    assertDelivery(channel);
    const id = newId();
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_MINUTES * 60_000);
    await db.query(
      `INSERT INTO otp_challenges (id, user_id, destination, purpose, code_hash, expires_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?)`,
      [id, userId, destination, purpose, await hashSecret(code), expiresAt],
    );
    const sender = channel === 'sms' ? sms : mailer;
    if (sender?.configured) {
      try {
        if (channel === 'sms') {
          await sms.sendOtp(destination, { code, purpose, minutes: OTP_MINUTES });
        } else {
          const [rows] = await db.query('SELECT display_name FROM users WHERE id = UUID_TO_BIN(?)', [userId]);
          await mailer.send('otp', destination, { name: rows[0]?.display_name, code, purpose, minutes: OTP_MINUTES });
        }
      } catch (err) {
        // No usable challenge may be left behind when the code never reached the user.
        await db.query('DELETE FROM otp_challenges WHERE id = UUID_TO_BIN(?)', [id]).catch(() => {});
        app.log.error({ err: { message: err?.message, code: err?.code, responseCode: err?.responseCode }, purpose, channel }, 'OTP could not be sent');
        fail(503, 'SERVICE_UNAVAILABLE', channel === 'sms' ? SMS_SEND_FAILED : EMAIL_SEND_FAILED);
      }
    }
    const masked = channel === 'sms' ? maskPhone(destination) : maskEmail(destination);
    // Without a provider (development only) the code is logged and echoed as devCode.
    if (config.exposeDevOtp) app.log.info({ destination: masked, purpose }, `DEV OTP ${code}`);
    return { challengeId: id, channel, destinationMasked: masked, expiresAt: expiresAt.toISOString(), ...(config.exposeDevOtp ? { devCode: code } : {}) };
  }

  return { issueSession, createOtp, assertEmailDelivery, assertDelivery, pickChannel, channelOf };
}
