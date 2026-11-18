// Prints row counts per table (sanity check after seeding). Usage: node src/scripts/db-stats.js
import { config } from '../config.js';
import { createDb } from '../db.js';
const cfg = config();
const db = createDb(cfg.mysql);
const [tables] = await db.raw('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? ORDER BY table_name', [cfg.mysql.database]);
for (const { t } of tables) {
  const [[{ n }]] = await db.raw(`SELECT COUNT(*) AS n FROM \`${t}\``);
  console.log(`${t.padEnd(26)} ${n}`);
}
const [[u]] = await db.raw("SELECT BIN_TO_UUID(id) id, email, created_at FROM users WHERE email = 'admin@acme.test'");
console.log('\nUUID round-trip:', u);
await db.close();
