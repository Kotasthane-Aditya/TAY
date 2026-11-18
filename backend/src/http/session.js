// Session and OTP helpers shared by the auth and join-link routes.
import crypto from 'node:crypto';
import { hashSecret } from '../auth/service.js';
import { loadContext } from '../domain/users.js';
import { newId, randomToken, sha256 } from '../lib/ids.js';
import { fail } from './errors.js';

export const maskEmail = (email) => {
  const [n, d] = email.split('@');
  return `${n.slice(0, 2)}${'•'.repeat(Math.max(n.length - 2, 1))}@${d}`;
};

export const EMAIL_NOT_CONFIGURED = 'Email delivery is not configured. Contact support.';
export const EMAIL_SEND_FAILED = 'We couldn’t send the verification email. Please try again shortly.';
const OTP_MINUTES = 10;

export function sessionTools(app, { db, config, mailer }) {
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

  async function createOtp(userId, destination, purpose) {
    assertEmailDelivery();
    const id = newId();
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + OTP_MINUTES * 60_000);
    await db.query(
      `INSERT INTO otp_challenges (id, user_id, destination, purpose, code_hash, expires_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?)`,
      [id, userId, destination, purpose, await hashSecret(code), expiresAt],
    );
    if (mailer?.configured) {
      try {
        const [rows] = await db.query('SELECT display_name FROM users WHERE id = UUID_TO_BIN(?)', [userId]);
        await mailer.send('otp', destination, { name: rows[0]?.display_name, code, purpose, minutes: OTP_MINUTES });
      } catch (err) {
        // No usable challenge may be left behind when the code never reached the user.
        await db.query('DELETE FROM otp_challenges WHERE id = UUID_TO_BIN(?)', [id]).catch(() => {});
        app.log.error({ err: { message: err?.message, code: err?.code, responseCode: err?.responseCode }, purpose }, 'OTP email could not be sent');
        fail(503, 'SERVICE_UNAVAILABLE', EMAIL_SEND_FAILED);
      }
    }
    // Without an email provider (development only) the code is logged and echoed as devCode.
    if (config.exposeDevOtp) app.log.info({ destination: maskEmail(destination), purpose }, `DEV OTP ${code}`);
    return { challengeId: id, channel: 'email', destinationMasked: maskEmail(destination), expiresAt: expiresAt.toISOString(), ...(config.exposeDevOtp ? { devCode: code } : {}) };
  }

  return { issueSession, createOtp, assertEmailDelivery };
}
