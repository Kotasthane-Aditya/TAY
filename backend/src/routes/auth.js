// Auth, profile, onboarding, directory and support tickets.
import crypto from 'node:crypto';
import { z } from 'zod';
import { hashSecret, verifySecret } from '../auth/service.js';
import { defaultOrgFor, listOrgUsers, loadContext } from '../domain/users.js';
import { provisionOrganization } from '../domain/provision.js';
import { fail, parse, validate } from '../http/errors.js';
import { notifyJoin } from '../domain/hierarchy.js';
import { sessionTools, maskEmail as mask } from '../http/session.js';
import { routeLimits } from '../http/rateLimit.js';
import { dateOfBirthIssue, todayIn } from '../lib/dates.js';
import { newId, randomToken, sha256 } from '../lib/ids.js';
import { maskPhone, phoneKey, toE164 } from '../lib/sms.js';

const EMAIL = z.string().trim().toLowerCase().email('Enter a valid email');
const COLORS = ['#4f46e5', '#db2777', '#059669', '#2563eb', '#ea580c', '#7c3aed', '#0891b2', '#d97706'];

export function passwordIssue(p) {
  if (!p || p.length < 8) return 'Use at least 8 characters';
  if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/\d/.test(p)) return 'Include upper and lower case letters and a number';
  return undefined;
}

/**
 * Creates an unverified (INACTIVE) account, or refreshes the details of an unverified sign-up that is
 * being retried. Callers must reject emails that belong to verified accounts first. Returns the user id.
 */
export async function saveUnverifiedUser(q, config, { existingId, name, email, phone, password, defaultOrgId = null }) {
  const hash = await hashSecret(password);
  if (existingId) {
    await q.query('UPDATE users SET display_name = ?, email = ?, phone = ?, password_hash = ? WHERE id = UUID_TO_BIN(?)', [name, email ?? null, phone ?? null, hash, existingId]);
    return existingId;
  }
  const userId = newId();
  await q.query(
    `INSERT INTO users (id, email, password_hash, display_name, phone, status, preferred_timezone, avatar_color, onboarded, notification_prefs, default_organization_id)
     VALUES (UUID_TO_BIN(?), ?, ?, ?, ?, 'INACTIVE', ?, ?, 0, ?, UUID_TO_BIN(?))`,
    [userId, email ?? null, hash, name, phone ?? null, config.defaultTimezone, COLORS[crypto.randomInt(COLORS.length)], JSON.stringify({ push: true, email: true, sms: false, dailyDigest: true }), defaultOrgId],
  );
  return userId;
}

/** Why a user without an active workspace cannot sign in (null = no memberships: mid-onboarding). */
export async function inactiveMembershipMessage(q, userId) {
  const [rows] = await q.query(
    `SELECT m.approval_status, o.name org_name FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = UUID_TO_BIN(?) ORDER BY m.created_at DESC`,
    [userId],
  );
  if (!rows.length) return null;
  const pending = rows.find((r) => r.approval_status === 'PENDING');
  if (pending) return `Your request to join ${pending.org_name} is waiting for approval by your administrator.`;
  if (rows.every((r) => r.approval_status === 'REJECTED')) return `Your request to join ${rows[0].org_name} was declined. Contact your administrator.`;
  return 'This account has been deactivated. Contact your administrator.';
}

/** Digits of a phone number as typed ("+91 98765-43210" -> "919876543210"). */
const phoneDigits = (raw) => String(raw ?? '').replace(/\D/g, '');

/** Decide whether the login field holds an email or a phone number (or neither). Exported for tests. */
export function classifyLogin(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return { kind: 'invalid', message: 'Enter your email or phone number' };
  if (value.includes('@')) {
    const email = EMAIL.safeParse(value);
    return email.success ? { kind: 'email', email: email.data } : { kind: 'invalid', message: 'Enter a valid email or phone number' };
  }
  const digits = phoneDigits(value);
  // Letters or symbols other than the usual phone punctuation mean this is not a phone number.
  if (!/^[\d\s+().-]+$/.test(value) || digits.length < 7 || digits.length > 15) return { kind: 'invalid', message: 'Enter a valid email or phone number' };
  // Match on the last 10 digits so "+91 98765 43210", "098765 43210" and "9876543210" are the same number.
  return { kind: 'phone', key: digits.slice(-10) };
}

/** Which request key carried the email/phone, so a validation error lands on the field the client showed. */
const loginFieldKey = (b) => (b.identifier !== undefined ? 'identifier' : b.email !== undefined ? 'email' : 'phone');

/** Accounts whose stored phone (free text) has these last 10 digits, oldest first. `extraWhere` narrows it (e.g. to ACTIVE). */
async function usersByPhoneKey(db, key, extraWhere = '') {
  const [rows] = await db.query(
    `SELECT BIN_TO_UUID(id) id, password_hash, status FROM users
      WHERE phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, '[^0-9]', ''), 10) = ? ${extraWhere}
      ORDER BY created_at LIMIT 5`,
    [key],
  );
  return rows;
}

/** Why a phone number typed at sign-up is not acceptable (undefined = fine). */
export function phoneIssue(raw) {
  if (!String(raw ?? '').trim()) return 'Phone number is required';
  return classifyLogin(raw).kind === 'phone' ? undefined : 'Enter a valid phone number';
}

/** Whether users.email may be NULL (migration 009). Cached once true; re-checked while false so applying the migration needs no restart. */
let emailOptional = false;
async function emailIsOptional(db) {
  if (emailOptional) return true;
  try {
    const [rows] = await db.query("SELECT is_nullable FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email'");
    emailOptional = rows[0]?.is_nullable === 'YES' || rows[0]?.IS_NULLABLE === 'YES';
  } catch {
    emailOptional = false;
  }
  return emailOptional;
}

/** Accounts a login could belong to: one for an email, up to a few for a phone number (stored as free text). */
async function findLoginCandidates(db, login) {
  if (login.kind === 'email') {
    const [rows] = await db.query('SELECT BIN_TO_UUID(id) id, password_hash, status FROM users WHERE email = ?', [login.email]);
    return rows;
  }
  return usersByPhoneKey(db, login.key);
}

export default async function authRoutes(app, { db, config, cipher, mailer, sms }) {
  // ---------- sessions ----------
  const { issueSession, createOtp, assertDelivery, pickChannel, channelOf } = sessionTools(app, { db, config, mailer, sms });
  const limits = routeLimits(config);

  // Sign in with an email address OR a phone number plus the password. Clients send the value as `email` or
  // `phone` (what older apps already send) or as `identifier`; whichever is present is classified by its shape.
  const loginSchema = z.object({
    identifier: z.string().max(254).optional(),
    email: z.string().max(254).optional(),
    phone: z.string().max(60).optional(),
    password: z.string().min(1, 'Password is required'),
  });
  app.post('/auth/login', limits.login, async (req) => {
    const b = parse(loginSchema, req.body);
    const login = classifyLogin(b.identifier ?? b.email ?? b.phone);
    if (login.kind === 'invalid') {
      fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { [loginFieldKey(b)]: login.message } });
    }
    const candidates = await findLoginCandidates(db, login);
    // A phone number is not unique across accounts: the one whose password matches is the person signing in.
    let u;
    for (const c of candidates) {
      if (await verifySecret(c.password_hash, b.password)) { u = c; break; }
    }
    if (!u) fail(401, 'UNAUTHENTICATED', login.kind === 'phone' ? 'Incorrect phone number or password' : 'Incorrect email or password');
    if (u.status === 'LOCKED') fail(403, 'FORBIDDEN', 'This account is locked. Contact support.');
    // Signing in needs no code: a self-registered account still waiting for its sign-up code (INACTIVE, no workspace link yet)
    // is activated by a correct password. Operators who switch REQUIRE_SIGNUP_VERIFICATION on keep the code step.
    if (u.status === 'INACTIVE' && !config.requireSignupVerification) {
      const [linked] = await db.query('SELECT 1 FROM organization_memberships WHERE user_id = UUID_TO_BIN(?) LIMIT 1', [u.id]);
      if (!linked.length) {
        await db.query("UPDATE users SET status = 'ACTIVE' WHERE id = UUID_TO_BIN(?) AND status = 'INACTIVE'", [u.id]);
        u.status = 'ACTIVE';
      }
    }
    if (u.status !== 'ACTIVE') fail(403, 'FORBIDDEN', 'Verify your email or phone number to finish creating your account, or contact your administrator.');
    const orgId = await defaultOrgFor(db, u.id);
    if (!orgId) {
      // No active workspace: mid-onboarding (no memberships at all), a join request awaiting approval
      // or declined, or deactivated everywhere.
      const message = await inactiveMembershipMessage(db, u.id);
      if (message) fail(403, 'FORBIDDEN', message);
    }
    return issueSession(u.id, orgId);
  });

  app.post('/auth/refresh', async (req) => {
    const token = String(req.body?.refreshToken ?? '');
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(user_id) user_id, BIN_TO_UUID(organization_id) org_id FROM refresh_tokens
        WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
      [sha256(token)],
    );
    if (!rows[0]) fail(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
    // Rotation: each refresh token is single-use.
    await db.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = UUID_TO_BIN(?)', [rows[0].id]);
    return issueSession(rows[0].user_id, rows[0].org_id);
  });

  app.post('/auth/logout', async (req) => {
    if (req.body?.refreshToken) await db.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ? AND revoked_at IS NULL', [sha256(String(req.body.refreshToken))]);
    return { ok: true };
  });

  // The phone number is the one required contact; the email is optional (empty string = not given).
  const registerSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(160),
    email: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), EMAIL.optional()),
    phone: z.string({ required_error: 'Phone number is required', invalid_type_error: 'Phone number is required' }).trim().max(40),
    password: z.string(),
  });
  app.post('/auth/register', limits.sensitive, async (req) => {
    const b = parse(registerSchema, req.body);
    validate({ phone: phoneIssue(b.phone), password: passwordIssue(b.password) });
    if (!b.email && !(await emailIsOptional(db))) {
      fail(503, 'SERVICE_UNAVAILABLE', 'Sign-up without an email is not available yet. Please enter an email address.');
    }
    const verify = !!config.requireSignupVerification;
    // Only when verification is on: where the code goes (SMS to the phone when a provider is set up, else the email, else SMS).
    const channel = pickChannel({ hasEmail: !!b.email });
    const destination = channel === 'sms' ? toE164(b.phone, config.sms?.defaultCountryCode) : b.email;
    if (verify) assertDelivery(channel);
    const [byEmail] = b.email ? await db.query('SELECT BIN_TO_UUID(id) id, status FROM users WHERE email = ?', [b.email]) : [[]];
    if (byEmail[0] && byEmail[0].status !== 'INACTIVE') fail(409, 'DUPLICATE', 'An account with this email already exists', { fields: { email: 'Already registered' } });
    const byPhone = await usersByPhoneKey(db, phoneKey(b.phone));
    if (byPhone.some((u) => u.status !== 'INACTIVE')) fail(409, 'DUPLICATE', 'An account with this phone number already exists', { fields: { phone: 'Already registered' } });
    const existingId = byEmail[0]?.id ?? byPhone[0]?.id;
    if (!verify && existingId) {
      // An unfinished company-join sign-up has to be completed through its own link, not taken over here.
      const [joined] = await db.query('SELECT 1 FROM organization_memberships WHERE user_id = UUID_TO_BIN(?) LIMIT 1', [existingId]);
      if (joined.length) fail(409, 'DUPLICATE', 'An account with this email already exists', { fields: { [b.email ? 'email' : 'phone']: 'Already registered' } });
    }
    // Unverified sign-up retried: refresh details instead of blocking the email or number forever.
    const userId = await saveUnverifiedUser(db, config, { existingId, name: b.name, email: b.email, phone: b.phone, password: b.password });
    if (!verify) {
      // Instant sign-up: active and signed in now (no workspace yet, so the client continues to onboarding).
      await db.query("UPDATE users SET status = 'ACTIVE' WHERE id = UUID_TO_BIN(?)", [userId]);
      return { kind: 'session', session: await issueSession(userId, null) };
    }
    return createOtp(userId, destination, 'VERIFY_EMAIL', channel);
  });

  app.post('/auth/otp/verify', limits.otpVerify, async (req) => {
    const b = parse(z.object({ challengeId: z.string().uuid('Start again'), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req.body);
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(user_id) user_id, purpose, code_hash, attempts, expires_at, consumed_at FROM otp_challenges WHERE id = UUID_TO_BIN(?)`,
      [b.challengeId],
    );
    const ch = rows[0];
    if (!ch || ch.consumed_at || new Date(ch.expires_at) < new Date() || ch.attempts >= 5) fail(400, 'INVALID_OTP', 'This code has expired. Request a new one.');
    if (!(await verifySecret(ch.code_hash, b.code))) {
      await db.query('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = UUID_TO_BIN(?)', [b.challengeId]);
      fail(400, 'INVALID_OTP', 'Incorrect code', { fields: { code: 'Incorrect code' } });
    }
    await db.query('UPDATE otp_challenges SET consumed_at = UTC_TIMESTAMP() WHERE id = UUID_TO_BIN(?)', [b.challengeId]);
    if (ch.purpose === 'VERIFY_EMAIL') {
      const joined = await db.transaction(async (tx) => {
        const [[u]] = await tx.query('SELECT status, display_name, email FROM users WHERE id = UUID_TO_BIN(?) FOR UPDATE', [ch.user_id]);
        await tx.query("UPDATE users SET status = 'ACTIVE' WHERE id = UUID_TO_BIN(?)", [ch.user_id]);
        if (u?.status !== 'INACTIVE') return null;
        // First verification of an account created through a company join link: finish the join.
        const [ms] = await tx.query(
          `SELECT BIN_TO_UUID(m.organization_id) org_id, m.approval_status, o.name org_name, d.name designation_name
             FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id LEFT JOIN designations d ON d.id = m.designation_id
            WHERE m.user_id = UUID_TO_BIN(?) AND m.joined_via_invite = 1 AND m.decided_at IS NULL AND m.approval_status <> 'REJECTED'
            ORDER BY m.created_at DESC LIMIT 1`,
          [ch.user_id],
        );
        const m = ms[0];
        if (!m) return null;
        await tx.query('UPDATE users SET onboarded = 1, default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [m.org_id, ch.user_id]);
        const admitted = m.approval_status === 'APPROVED';
        if (admitted) {
          await tx.query('UPDATE organization_memberships SET is_active = 1 WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [m.org_id, ch.user_id]);
        }
        // Admins hear about the request only once the joiner has proven the email address.
        await notifyJoin(tx, { orgId: m.org_id, userId: ch.user_id, name: u.display_name, postName: m.designation_name, admitted });
        return { ...m, admitted, name: u.display_name, email: u.email };
      });
      if (joined && !joined.admitted) {
        mailer?.notify('joinPending', joined.email, { name: joined.name, organizationName: joined.org_name });
        return { kind: 'pending', organizationName: joined.org_name };
      }
      return { kind: 'session', session: await issueSession(ch.user_id, joined ? joined.org_id : await defaultOrgFor(db, ch.user_id)) };
    }
    const resetToken = randomToken();
    await db.query('INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, UUID_TO_BIN(?), ?)', [sha256(resetToken), ch.user_id, new Date(Date.now() + 15 * 60_000)]);
    return { kind: 'reset', resetToken };
  });

  app.post('/auth/otp/resend', limits.sensitive, async (req) => {
    const b = parse(z.object({ challengeId: z.string().uuid() }), req.body);
    const [rows] = await db.query(`SELECT BIN_TO_UUID(user_id) user_id, destination, purpose FROM otp_challenges WHERE id = UUID_TO_BIN(?) AND consumed_at IS NULL`, [b.challengeId]);
    if (!rows[0]) fail(400, 'INVALID_OTP', 'Challenge not found. Start again.');
    assertDelivery(channelOf(rows[0].destination));
    await db.query('UPDATE otp_challenges SET consumed_at = UTC_TIMESTAMP() WHERE id = UUID_TO_BIN(?)', [b.challengeId]);
    return createOtp(rows[0].user_id, rows[0].destination, rows[0].purpose);
  });

  // Reset by email (code by email) or by phone number (code by SMS). `email`, `phone` or `identifier` carries the value.
  const forgotSchema = z.object({ identifier: z.string().max(254).optional(), email: z.string().max(254).optional(), phone: z.string().max(60).optional() });
  app.post('/auth/password/forgot', limits.sensitive, async (req) => {
    const b = parse(forgotSchema, req.body);
    const login = classifyLogin(b.identifier ?? b.email ?? b.phone);
    if (login.kind === 'invalid') fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { [loginFieldKey(b)]: login.message } });
    const channel = login.kind === 'phone' ? 'sms' : 'email';
    assertDelivery(channel);
    const raw = String(b.identifier ?? b.email ?? b.phone).trim();
    const destination = login.kind === 'phone' ? toE164(raw, config.sms?.defaultCountryCode) : login.email;
    const rows = login.kind === 'phone'
      ? await usersByPhoneKey(db, login.key, "AND status = 'ACTIVE'")
      : (await db.query("SELECT BIN_TO_UUID(id) id FROM users WHERE email = ? AND status = 'ACTIVE'", [login.email]))[0];
    // Never reveal whether the account exists.
    if (!rows[0]) return { challengeId: newId(), channel, destinationMasked: login.kind === 'phone' ? maskPhone(destination) : mask(login.email), expiresAt: new Date(Date.now() + 600_000).toISOString() };
    return createOtp(rows[0].id, destination, 'RESET_PASSWORD', channel);
  });

  app.post('/auth/password/reset', async (req) => {
    const b = parse(z.object({ resetToken: z.string().min(10), newPassword: z.string() }), req.body);
    const [rows] = await db.query('SELECT BIN_TO_UUID(user_id) user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()', [sha256(b.resetToken)]);
    if (!rows[0]) fail(400, 'INVALID_OTP', 'Reset link expired. Start again.');
    validate({ newPassword: passwordIssue(b.newPassword) });
    await db.transaction(async (tx) => {
      await tx.query('UPDATE users SET password_hash = ? WHERE id = UUID_TO_BIN(?)', [await hashSecret(b.newPassword), rows[0].user_id]);
      await tx.query('UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP() WHERE token_hash = ?', [sha256(b.resetToken)]);
      // Sign out everywhere after a password change.
      await tx.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = UUID_TO_BIN(?) AND revoked_at IS NULL', [rows[0].user_id]);
    });
    return { ok: true };
  });

  // ---------- profile ----------
  const auth = { preHandler: app.authenticate };

  app.get('/me', auth, async (req) => ({ user: req.auth.user, organization: req.auth.organization }));

  const profileSchema = z.object({
    dateOfBirth: z.string({ invalid_type_error: 'Use a valid date (YYYY-MM-DD)' }).trim().nullable().optional(),
    name: z.string().trim().min(1, 'Name is required').max(160).optional(),
    phone: z.string().trim().max(40).optional(),
    language: z.string().max(16).optional(),
    timezone: z.string().max(64).optional(),
    notificationPrefs: z.object({ push: z.boolean(), email: z.boolean(), sms: z.boolean(), dailyDigest: z.boolean() }).optional(),
  });
  app.patch('/me', auth, async (req) => {
    const b = parse(profileSchema, req.body);
    const sets = [];
    const args = [];
    if (b.dateOfBirth !== undefined) {
      const tz = req.auth.user?.timezone || req.auth.orgRow?.timezone || 'UTC';
      if (b.dateOfBirth) validate({ dateOfBirth: dateOfBirthIssue(b.dateOfBirth, todayIn(tz)) });
      sets.push('date_of_birth = ?') && args.push(b.dateOfBirth || null);
    }
    if (b.name !== undefined) sets.push('display_name = ?') && args.push(b.name);
    if (b.phone !== undefined) sets.push('phone = ?') && args.push(b.phone || null);
    if (b.language !== undefined) sets.push('language = ?') && args.push(b.language);
    if (b.timezone !== undefined) sets.push('preferred_timezone = ?') && args.push(b.timezone);
    if (b.notificationPrefs) sets.push('notification_prefs = ?') && args.push(JSON.stringify(b.notificationPrefs));
    if (sets.length) await db.query(`UPDATE users SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...args, req.auth.userId]);
    return (await loadContext(db, req.auth.userId, req.auth.orgId)).user;
  });

  const onboardSchema = z.object({
    accountType: z.enum(['individual', 'business']),
    language: z.string().max(16).default('en-IN'),
    timezone: z.string().max(64).default('UTC'),
    organization: z.object({ name: z.string().trim().max(180), industry: z.string().max(120).optional(), size: z.string().max(20).optional() }).optional(),
  });
  app.post('/me/onboarding', auth, async (req) => {
    const b = parse(onboardSchema, req.body);
    if (req.auth.user.onboarded) fail(409, 'DUPLICATE', 'Onboarding already completed');
    if (b.accountType === 'business') validate({ 'organization.name': !b.organization?.name && 'Organisation name is required' });
    const { orgId } = await db.transaction(async (tx) => {
      const created = await provisionOrganization(tx, {
        ownerId: req.auth.userId,
        accountType: b.accountType,
        name: b.accountType === 'business' ? b.organization.name : `${req.auth.user.name}'s workspace`,
        industry: b.organization?.industry,
        size: b.organization?.size,
        timezone: b.timezone,
        cipher,
      });
      await tx.query('UPDATE users SET onboarded = 1, language = ?, preferred_timezone = ?, default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [b.language, b.timezone, created.orgId, req.auth.userId]);
      return created;
    });
    // The caller's token had no workspace; hand back a fresh session scoped to the new one.
    const session = await issueSession(req.auth.userId, orgId);
    return { user: session.user, organization: session.organization, session };
  });

  app.get('/directory', auth, async (req) => {
    if (!req.auth.orgId || req.auth.accountType !== 'business') {
      const u = req.auth.user;
      return [{ id: u.id, name: u.name, email: u.email, avatarColor: u.avatarColor, active: true, role: u.role }];
    }
    const users = await listOrgUsers(db, req.auth.orgId);
    return users.map((u) => ({ id: u.id, name: u.name, email: u.email, avatarColor: u.avatarColor, active: u.active, role: u.role, departmentId: u.departmentId, designationId: u.designationId }));
  });

  // ---------- support ----------
  const ticketSchema = z.object({
    name: z.string().trim().min(1, 'Name is required').max(160),
    email: EMAIL,
    subject: z.string().trim().min(1, 'Subject is required').max(200),
    message: z.string().trim().min(10, 'Tell us a bit more (10+ characters)').max(5000),
  });
  app.post('/support/tickets', async (req) => {
    const b = parse(ticketSchema, req.body);
    const id = newId();
    const reference = `SUP-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
    await db.query('INSERT INTO support_tickets (id, reference, name, email, subject, message_encrypted) VALUES (UUID_TO_BIN(?), ?, ?, ?, ?, ?)', [id, reference, b.name, b.email, b.subject, cipher.encrypt(b.message)]);
    return { id, reference };
  });
}
