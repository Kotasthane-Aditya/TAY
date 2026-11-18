// Applies db/migrations/*.sql in filename order, once each. Statements are split on ";" at end of line.
// Uses the text protocol because CREATE FUNCTION / CREATE TRIGGER cannot be prepared.
// MySQL >= 8.0.13 (e.g. Amazon RDS MySQL 8.0/8.4) has native UUID_TO_BIN/BIN_TO_UUID, so the MySQL 5.5
// compatibility migration (000) is recorded as applied without running it.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { createDb } from '../db.js';

export const COMPAT_MIGRATION = '000_mysql55_compat.sql';

/** "8.0.36" / "8.4.3-log" / "5.5.44" → { major, minor, patch, mariadb } */
export function parseVersion(version) {
  const [major = 0, minor = 0, patch = 0] = String(version).split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  return { major, minor, patch, mariadb: /mariadb/i.test(String(version)) };
}

/** True when the server has native UUID_TO_BIN / BIN_TO_UUID (MySQL 8.0.13+; not MariaDB). */
export function hasNativeUuidFunctions(version) {
  const v = parseVersion(version);
  if (v.mariadb) return false;
  return v.major > 8 || (v.major === 8 && (v.minor > 0 || v.patch >= 13));
}

export const splitStatements = (sql) =>
  sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);

const BINLOG_HINT = `
  Hint (ER 1419): binary logging is on and this user lacks SUPER, so MySQL refuses to create stored functions/triggers.
  On Amazon RDS: create a custom DB parameter group with  log_bin_trust_function_creators = 1 , attach it to the
  instance (it is a dynamic parameter; no reboot needed once attached), then run  npm run db:migrate  again.`;

async function main() {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/migrations');
  const db = createDb(config().mysql);
  try {
    const [[{ v: version }]] = await db.raw('SELECT VERSION() AS v');
    const native = hasNativeUuidFunctions(version);
    console.log(`MySQL ${version}${native ? ' (native UUID_TO_BIN/BIN_TO_UUID)' : ''}`);
    await db.raw('CREATE TABLE IF NOT EXISTS schema_migrations (filename VARCHAR(191) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    const [applied] = await db.raw('SELECT filename FROM schema_migrations');
    const done = new Set(applied.map((x) => x.filename));
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    let count = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      if (file === COMPAT_MIGRATION && native) {
        console.log(`Skipping ${file} (not needed on MySQL ${version}); recorded as applied`);
        await db.raw('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
        continue;
      }
      console.log(`Applying ${file}`);
      const statements = splitStatements(await fs.readFile(path.join(dir, file), 'utf8'));
      for (const [i, statement] of statements.entries()) {
        try {
          await db.raw(statement);
        } catch (e) {
          console.error(`\n${file} statement ${i + 1} failed: ${e.code} ${e.message}\n---\n${statement.slice(0, 400)}\n---`);
          if (e.errno === 1419 || e.code === 'ER_BINLOG_CREATE_ROUTINE_NEED_SUPER') console.error(BINLOG_HINT);
          throw e;
        }
      }
      await db.raw('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
      count++;
    }
    console.log(count ? `Applied ${count} migration(s).` : 'Database is up to date.');
  } finally {
    await db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
