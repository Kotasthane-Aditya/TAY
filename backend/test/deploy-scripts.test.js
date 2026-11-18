import test from 'node:test';
import assert from 'node:assert/strict';
import { hasNativeUuidFunctions, parseVersion, splitStatements } from '../src/scripts/migrate.js';
import { insertStatements, sqlValue, EXCLUDED_TABLES } from '../src/scripts/export-sql.js';
import { readSeedPasswords } from '../src/scripts/seed.js';

test('migrate: MySQL version detection for the 5.5 compat migration', () => {
  assert.equal(hasNativeUuidFunctions('5.5.44'), false);
  assert.equal(hasNativeUuidFunctions('5.7.44-log'), false);
  assert.equal(hasNativeUuidFunctions('8.0.12'), false);
  assert.equal(hasNativeUuidFunctions('8.0.13'), true);
  assert.equal(hasNativeUuidFunctions('8.0.39'), true);
  assert.equal(hasNativeUuidFunctions('8.4.3'), true);
  assert.equal(hasNativeUuidFunctions('10.11.6-MariaDB'), false);
  assert.deepEqual(parseVersion('8.4.3-log'), { major: 8, minor: 4, patch: 3, mariadb: false });
  assert.deepEqual(splitStatements('-- c\nSELECT 1;\nSELECT 2;\n'), ['SELECT 1', 'SELECT 2']);
});

test('export: SQL literals', () => {
  assert.equal(sqlValue(null), 'NULL');
  assert.equal(sqlValue(Buffer.from('00ff10', 'hex')), "UNHEX('00FF10')");
  assert.equal(sqlValue(42), '42');
  assert.equal(sqlValue("O'Brien \\ \n"), "'O\\'Brien \\\\ \\n'");
  assert.equal(sqlValue('2026-10-17 05:30:00'), "'2026-10-17 05:30:00'");
  assert.equal(sqlValue(new Date('2026-10-17T05:30:09Z')), "'2026-10-17 05:30:09'");
  const [stmt] = insertStatements('t', ['id', 'name'], [{ id: Buffer.from('ab', 'hex'), name: 'x' }]);
  assert.equal(stmt, "INSERT INTO `t` (`id`, `name`) VALUES\n  (UNHEX('AB'), 'x');");
  for (const t of ['refresh_tokens', 'otp_challenges', 'password_reset_tokens', 'organization_invites', 'ai_intake_runs', 'ai_feedback', 'notification_deliveries', 'support_tickets', 'notifications']) {
    assert.ok(EXCLUDED_TABLES.includes(t), t);
  }
});

test('production seed: passwords are required and must pass the policy', () => {
  const ok = { SEED_ADMIN_PASSWORD: 'Admin#2026x', SEED_MANAGER_PASSWORD: 'Manager#2026x', SEED_EMPLOYEE_PASSWORD: 'Employee#2026x', SEED_INDIVIDUAL_PASSWORD: 'Individual#2026x' };
  assert.ok(readSeedPasswords(ok).passwords);
  const missing = readSeedPasswords({ ...ok, SEED_MANAGER_PASSWORD: '' });
  assert.match(missing.errors.join(), /SEED_MANAGER_PASSWORD is not set/);
  const weak = readSeedPasswords({ ...ok, SEED_ADMIN_PASSWORD: 'weakpass' });
  assert.match(weak.errors.join(), /SEED_ADMIN_PASSWORD does not meet the password policy/);
  assert.doesNotMatch(weak.errors.join(), /weakpass/);
});
