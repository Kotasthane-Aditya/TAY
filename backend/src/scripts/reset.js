// DEV ONLY: drops every table in the configured database, then re-runs migrations and a seed.
// Usage: node src/scripts/reset.js --yes --demo   Acme demo data (src/scripts/seed-demo.js; used by the e2e smoke test)
//        node src/scripts/reset.js --yes          tay.co.in production bootstrap seed (src/scripts/seed.js; needs SEED_*_PASSWORD)
import { execFileSync } from 'node:child_process';
import { config } from '../config.js';
import { createDb } from '../db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
if (!process.argv.includes('--yes')) {
  console.error('This deletes ALL data in the configured database. Re-run with --yes to confirm.');
  process.exit(1);
}
if (!process.argv.includes('--demo')) {
  // Check the seed's inputs before wiping anything.
  const { readSeedPasswords } = await import('./seed.js');
  const { errors } = readSeedPasswords();
  if (errors) {
    console.error(`The production seed needs its passwords first (or pass --demo for the Acme demo data):\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
}
const cfg = config();
const db = createDb(cfg.mysql);
const [tables] = await db.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [cfg.mysql.database]);
// FOREIGN_KEY_CHECKS is per-connection, so run every DROP on one connection.
await db.transaction(async (tx) => {
  await tx.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const { t } of tables) await tx.query(`DROP TABLE IF EXISTS \`${t}\``);
  await tx.query('SET FOREIGN_KEY_CHECKS = 1');
});
await db.close();
console.log(`Dropped ${tables.length} tables from ${cfg.mysql.database}`);
const seed = process.argv.includes('--demo') ? 'src/scripts/seed-demo.js' : 'src/scripts/seed.js';
for (const script of ['src/scripts/migrate.js', seed]) execFileSync(process.execPath, [script], { stdio: 'inherit' });
