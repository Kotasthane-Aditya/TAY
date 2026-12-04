// Production bootstrap seed: one sign-in per role for tay.co.in. Safe to run in production.
//
//   business org "tay.co.in" (Asia/Kolkata, INR, default Director → Manager → Executive posts)
//     admin@tay.co.in      Tay Admin       Administrator · Director
//     manager@tay.co.in    Tay Manager     Manager · Manager
//     employee@tay.co.in   Tay Employee    Employee · Executive (reports to Tay Manager)
//   individual@tay.co.in   Tay Individual  personal workspace (default categories)
//
// Passwords come ONLY from the environment and are never printed:
//   SEED_ADMIN_PASSWORD, SEED_MANAGER_PASSWORD, SEED_EMPLOYEE_PASSWORD, SEED_INDIVIDUAL_PASSWORD
// Each must pass the app's password policy (8+ chars, upper + lower case letters and a number).
//
// Usage: node src/scripts/seed.js           refuses if any of these accounts already exists
//        node src/scripts/seed.js --force   creates the missing accounts; existing ones get their password reset
//                                           to the env value and are re-activated (nothing else is touched)
// No tasks, expenses or notifications are created. The org's join link is created on first GET /org/invite
// (so nothing in the seeded data depends on FIELD_ENCRYPTION_KEY_BASE64).
import { config, BRAND_NAME, PRODUCT_NAME } from '../config.js';
import { createDb } from '../db.js';
import { hashSecret } from '../auth/service.js';
import { addMember, provisionOrganization } from '../domain/provision.js';
import { systemRoleId } from '../domain/hierarchy.js';
import { passwordIssue } from '../routes/auth.js';
import { todayIn } from '../lib/dates.js';
import { newId } from '../lib/ids.js';

const TZ = 'Asia/Kolkata';
const ORG_NAME = PRODUCT_NAME;
const PREFS = JSON.stringify({ push: true, email: true, sms: false, dailyDigest: true });

export const SEED_USERS = [
  { key: 'admin', email: 'admin@tay.co.in', name: 'Tay Admin', env: 'SEED_ADMIN_PASSWORD', color: '#4f46e5' },
  { key: 'manager', email: 'manager@tay.co.in', name: 'Tay Manager', env: 'SEED_MANAGER_PASSWORD', color: '#0891b2' },
  { key: 'employee', email: 'employee@tay.co.in', name: 'Tay Employee', env: 'SEED_EMPLOYEE_PASSWORD', color: '#db2777' },
  { key: 'individual', email: 'individual@tay.co.in', name: 'Tay Individual', env: 'SEED_INDIVIDUAL_PASSWORD', color: '#d97706' },
];

/** Returns { passwords } or { errors } — messages never contain the password values. */
export function readSeedPasswords(env = process.env) {
  const errors = [];
  const passwords = {};
  for (const u of SEED_USERS) {
    const value = env[u.env];
    if (!value) errors.push(`${u.env} is not set`);
    else if (passwordIssue(value)) errors.push(`${u.env} does not meet the password policy: ${passwordIssue(value)}`);
    else passwords[u.key] = value;
  }
  return errors.length ? { errors } : { passwords };
}

async function insertUser(tx, u, hash, defaultOrgId = null) {
  const id = newId();
  await tx.query(
    `INSERT INTO users (id, email, password_hash, display_name, status, preferred_timezone, language, avatar_color, onboarded, notification_prefs, default_organization_id)
     VALUES (UUID_TO_BIN(?), ?, ?, ?, 'ACTIVE', ?, 'en-IN', ?, 1, ?, UUID_TO_BIN(?))`,
    [id, u.email, hash, u.name, TZ, u.color, PREFS, defaultOrgId],
  );
  return id;
}

async function designationId(tx, orgId, name) {
  const [rows] = await tx.query('SELECT BIN_TO_UUID(id) id FROM designations WHERE organization_id = UUID_TO_BIN(?) AND name_key = ?', [orgId, name.toLowerCase()]);
  return rows[0]?.id ?? null;
}

async function main() {
  const { passwords, errors } = readSeedPasswords();
  if (errors) {
    console.error(`Refusing to seed:\n  - ${errors.join('\n  - ')}\nSet the four SEED_*_PASSWORD variables (never commit them) and run again.`);
    process.exit(1);
  }
  const force = process.argv.includes('--force');
  const cfg = config();
  const db = createDb(cfg.mysql);
  try {
    const [rows] = await db.query(
      `SELECT BIN_TO_UUID(id) id, email, BIN_TO_UUID(default_organization_id) org_id FROM users WHERE email IN (${SEED_USERS.map(() => '?').join(',')})`,
      SEED_USERS.map((u) => u.email),
    );
    const existing = new Map(rows.map((r) => [r.email, r]));
    if (existing.size && !force) {
      console.error(`Refusing to seed: ${[...existing.keys()].join(', ')} already exist(s). Re-run with --force to create only the missing accounts and reset the passwords of existing ones.`);
      process.exit(1);
    }

    const report = await db.transaction(async (tx) => {
      const today = todayIn(TZ);
      const hashes = {};
      for (const u of SEED_USERS) hashes[u.key] = await hashSecret(passwords[u.key]);
      const done = [];
      const by = Object.fromEntries(SEED_USERS.map((u) => [u.key, u]));

      // Existing accounts (--force): reset password, re-activate.
      for (const u of SEED_USERS) {
        const row = existing.get(u.email);
        if (!row) continue;
        await tx.query("UPDATE users SET password_hash = ?, status = 'ACTIVE' WHERE id = UUID_TO_BIN(?)", [hashes[u.key], row.id]);
        done.push(`${u.email}: password reset`);
      }

      // ---------- business org + admin ----------
      let orgId = existing.get(by.admin.email)?.org_id ?? null;
      if (!existing.has(by.admin.email)) {
        const adminId = await insertUser(tx, by.admin, hashes.admin);
        // provisionOrganization: Administrator/Manager/Employee roles, Director → Manager → Executive posts (the
        // owner holds Director, joined today), the "General" department and default notification rules.
        ({ orgId } = await provisionOrganization(tx, { ownerId: adminId, accountType: 'business', name: ORG_NAME, timezone: TZ }));
        await tx.query('UPDATE organizations SET currency = ?, branding = ? WHERE id = UUID_TO_BIN(?)', ['INR', JSON.stringify({ appName: BRAND_NAME, primaryColor: '#4f46e5' }), orgId]);
        await tx.query('UPDATE users SET default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [orgId, adminId]);
        done.push(`${by.admin.email}: created (Administrator, Director) with organisation "${ORG_NAME}"`);
      }
      if (!orgId) throw new Error(`${by.admin.email} exists but has no default organisation; fix it manually`);

      // ---------- manager & employee ----------
      let managerId = existing.get(by.manager.email)?.id ?? null;
      if (!managerId) {
        managerId = await insertUser(tx, by.manager, hashes.manager, orgId);
        await addMember(tx, { orgId, userId: managerId, roleId: await systemRoleId(tx, orgId, 'manager'), memberType: 'EMPLOYEE', designationId: await designationId(tx, orgId, 'Manager'), joinedOn: today });
        done.push(`${by.manager.email}: created (Manager, Manager)`);
      }
      if (!existing.has(by.employee.email)) {
        const employeeId = await insertUser(tx, by.employee, hashes.employee, orgId);
        await addMember(tx, {
          orgId, userId: employeeId, roleId: await systemRoleId(tx, orgId, 'employee'), memberType: 'EMPLOYEE',
          designationId: await designationId(tx, orgId, 'Executive'), managerId, joinedOn: today,
        });
        done.push(`${by.employee.email}: created (Employee, Executive, reports to ${by.manager.name})`);
      }

      // ---------- individual ----------
      if (!existing.has(by.individual.email)) {
        const indId = await insertUser(tx, by.individual, hashes.individual);
        const { orgId: personalId } = await provisionOrganization(tx, { ownerId: indId, accountType: 'individual', name: `${by.individual.name}'s workspace`, timezone: TZ });
        await tx.query('UPDATE users SET default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [personalId, indId]);
        done.push(`${by.individual.email}: created (individual, personal workspace)`);
      }
      return done;
    });
    console.log(`Production seed complete:\n  ${report.join('\n  ')}\nPasswords are the SEED_*_PASSWORD values (not printed).`);
  } finally {
    await db.close();
  }
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('src/scripts/seed.js')) {
  await main();
}
