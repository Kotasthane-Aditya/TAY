// Exports the CURRENT database as one importable MySQL 8 SQL file (schema + data) for Amazon RDS.
// Usage: node src/scripts/export-sql.js --out ../deploy/database/tay_database.sql [--allow-encrypted]
//
// Output: header (import instructions), the schema = migrations 001–005 verbatim (NOT 000: MySQL 8 has native
// UUID_TO_BIN/BIN_TO_UUID), schema_migrations rows for every migration (including 000) so `npm run db:migrate`
// later sees them as applied, then INSERTs for every non-empty table except volatile/secret ones.
// Columns ending in _encrypted depend on FIELD_ENCRYPTION_KEY_BASE64; the export refuses to include non-NULL
// values unless --allow-encrypted is passed (the production seed creates none).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../config.js';
import { splitStatements } from './migrate.js';

export const EXCLUDED_TABLES = [
  'schema_migrations', // regenerated below
  'refresh_tokens',
  'otp_challenges',
  'password_reset_tokens',
  'organization_invites', // token is encrypted with this instance's key; recreated on first GET /org/invite
  'ai_intake_runs',
  'ai_feedback',
  'notification_deliveries',
  'support_tickets',
  'notifications',
];

const COMPAT = '000_mysql55_compat.sql';
const pad = (n) => String(n).padStart(2, '0');

/** One SQL literal. Buffers (BINARY ids) → UNHEX('…'); strings escaped by mysql2. */
export function sqlValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (Buffer.isBuffer(value)) return value.length ? `UNHEX('${value.toString('hex').toUpperCase()}')` : "''";
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (value instanceof Date) {
    return `'${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}'`;
  }
  return mysql.escape(String(value));
}

export function insertStatements(table, columns, rows, batch = 100) {
  const out = [];
  const cols = columns.map((c) => `\`${c}\``).join(', ');
  for (let i = 0; i < rows.length; i += batch) {
    const values = rows.slice(i, i + batch).map((r) => `  (${columns.map((c) => sqlValue(r[c])).join(', ')})`);
    out.push(`INSERT INTO \`${table}\` (${cols}) VALUES\n${values.join(',\n')};`);
  }
  return out;
}

function header({ database, version, generatedAt, tables, encryptedAllowed }) {
  return `-- =====================================================================================================
-- tay.co.in database export (schema + data) for MySQL 8.0 / 8.4 (Amazon RDS)
-- Generated ${generatedAt} from \`${database}\` on MySQL ${version}
--
-- HOW TO IMPORT
--   1. RDS parameter group: set  log_bin_trust_function_creators = 1  (the schema creates triggers, and RDS
--      enables binary logging with automated backups; without it the import fails with ERROR 1419).
--   2. Create the database:
--        mysql -h <rds-endpoint> -u <admin> -p -e "CREATE DATABASE tay CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
--   3. Import (into the EMPTY database):
--        mysql -h <rds-endpoint> -u <admin> -p --default-character-set=utf8mb4 tay < tay_database.sql
--   4. Point the API at it (MYSQL_DATABASE=tay) and run  npm run db:migrate  — it reports "up to date"
--      because schema_migrations is included.
--
-- NOTES
--   * Password hashes (scrypt) are portable: users sign in with the same passwords.
--   * Columns named *_encrypted depend on FIELD_ENCRYPTION_KEY_BASE64. ${encryptedAllowed ? 'This export MAY contain encrypted values: the target API must use the SAME key.' : 'This export contains no encrypted values (verified),\n--     so the production instance can use its own new key.'}
--   * Not exported (volatile or secret): ${EXCLUDED_TABLES.filter((t) => t !== 'schema_migrations').join(', ')}.
--     Users simply sign in again; each organisation's join link is recreated on first GET /org/invite.
--   * Uploaded files are not part of the database (local storage dir or the S3 bucket).
--   * Tables with data: ${tables.length ? tables.join(', ') : '(none)'}
-- =====================================================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET @OLD_SQL_MODE = @@SESSION.sql_mode;
SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION';
SET @OLD_FOREIGN_KEY_CHECKS = @@FOREIGN_KEY_CHECKS;
SET FOREIGN_KEY_CHECKS = 0;
SET @OLD_UNIQUE_CHECKS = @@UNIQUE_CHECKS;
SET UNIQUE_CHECKS = 0;
`;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = path.resolve(outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : '../deploy/database/tay_database.sql');
  const allowEncrypted = args.includes('--allow-encrypted');
  const cfg = config();
  const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

  const { connectionLimit, ...connOpts } = cfg.mysql;
  const conn = await mysql.createConnection({ ...connOpts, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, charset: 'UTF8MB4_GENERAL_CI' });
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [[{ v: version }]] = await conn.query('SELECT VERSION() AS v');
    const [tableRows] = await conn.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name", [cfg.mysql.database]);
    const tables = tableRows.map((r) => r.t).filter((t) => !EXCLUDED_TABLES.includes(t));

    const data = [];
    const withData = [];
    const encryptedProblems = [];
    let rowTotal = 0;
    for (const table of tables) {
      const [rows, fields] = await conn.query(`SELECT * FROM \`${table}\``);
      if (!rows.length) continue;
      const columns = fields.map((f) => f.name);
      for (const col of columns.filter((c) => c.endsWith('_encrypted'))) {
        const n = rows.filter((r) => r[col] !== null && r[col] !== undefined).length;
        if (n) encryptedProblems.push(`${table}.${col}: ${n} non-NULL value(s)`);
      }
      withData.push(`${table} (${rows.length})`);
      rowTotal += rows.length;
      data.push(`-- ${table}: ${rows.length} row(s)`, `DELETE FROM \`${table}\`;`, ...insertStatements(table, columns, rows), '');
    }
    if (encryptedProblems.length && !allowEncrypted) {
      throw new Error(
        `Refusing to export encrypted values (they only decrypt with this instance's FIELD_ENCRYPTION_KEY_BASE64):\n  - ${encryptedProblems.join('\n  - ')}\n` +
          'Export a database seeded with src/scripts/seed.js, or pass --allow-encrypted and reuse the same key in production.',
      );
    }

    const schema = [];
    for (const file of files.filter((f) => f !== COMPAT)) {
      const statements = splitStatements(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
      schema.push(`-- ---------- ${file} ----------`, ...statements.map((s) => `${s};`), '');
    }

    const sql = [
      header({ database: cfg.mysql.database, version, generatedAt: new Date().toISOString(), tables: withData, encryptedAllowed: encryptedProblems.length > 0 }),
      '-- ===================== SCHEMA (migrations 001+) =====================',
      ...schema,
      '-- ===================== MIGRATION BOOKKEEPING =====================',
      'CREATE TABLE IF NOT EXISTS schema_migrations (filename VARCHAR(191) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB;',
      `INSERT IGNORE INTO schema_migrations (filename) VALUES\n${files.map((f) => `  (${sqlValue(f)})`).join(',\n')};`,
      '',
      '-- ===================== DATA =====================',
      '-- The permission catalogue inserted by the schema above is replaced by the exported rows (same codes, original ids).',
      ...data,
      'SET FOREIGN_KEY_CHECKS = @OLD_FOREIGN_KEY_CHECKS;',
      'SET UNIQUE_CHECKS = @OLD_UNIQUE_CHECKS;',
      'SET SESSION sql_mode = @OLD_SQL_MODE;',
      '-- end of export',
      '',
    ].join('\n');

    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, sql, 'utf8');
    console.log(`Wrote ${out}\n  ${files.length - 1} schema migrations, ${withData.length} tables, ${rowTotal} rows: ${withData.join(', ') || 'none'}`);
    if (encryptedProblems.length) console.warn(`WARNING: includes encrypted values (--allow-encrypted): ${encryptedProblems.join('; ')}`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
