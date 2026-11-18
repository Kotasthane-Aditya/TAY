// Gives business organisations created before migration 004 a default post hierarchy
// (Director → Manager → Executive, mapped to the system roles; existing members get the post matching
// their access role) and a join link. Idempotent: organisations that already have posts / a link are skipped.
// Usage (after `npm run db:migrate`): node src/scripts/backfill-hierarchy.js
import { config } from '../config.js';
import { createDb } from '../db.js';
import { createFieldCipher } from '../lib/crypto.js';
import { backfillOrganization } from '../domain/hierarchy.js';

const cfg = config();
const db = createDb(cfg.mysql);
const cipher = createFieldCipher(cfg.encryptionKey);
try {
  const [orgs] = await db.query("SELECT BIN_TO_UUID(id) id, name FROM organizations WHERE account_type = 'BUSINESS' ORDER BY created_at");
  let changed = 0;
  for (const org of orgs) {
    const done = await db.transaction((tx) => backfillOrganization(tx, cipher, org.id));
    if (done.designations || done.invite) {
      changed++;
      console.log(`${org.name}: ${[done.designations && 'default posts', done.invite && 'join link'].filter(Boolean).join(' + ')} created`);
    }
  }
  console.log(changed ? `Backfilled ${changed} of ${orgs.length} business organisation(s).` : `All ${orgs.length} business organisation(s) already have posts and a join link.`);
} finally {
  await db.close();
}
