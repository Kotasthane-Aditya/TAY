// Runs one automation job once, without Redis/BullMQ.
// Usage: node src/scripts/run-job.js <refresh-overdue|carry-forward|escalate-overdue|due-notifications|celebrations>
import { config } from '../config.js';
import { createDb } from '../db.js';
import { JOBS, runJob } from '../automation/jobs.js';

const name = process.argv[2];
if (!name || !JOBS[name]) {
  console.error(`Usage: node src/scripts/run-job.js <${Object.keys(JOBS).join('|')}>`);
  process.exit(1);
}
const db = createDb(config().mysql);
const log = { info: (o, m) => console.log(m ?? '', o), warn: (o, m) => console.warn(m ?? '', o), error: (o, m) => console.error(m ?? '', o), debug: () => {} };
try {
  const result = await runJob(name, { db, log });
  console.log(`${name} finished`, result);
} catch (error) {
  console.error(`${name} failed:`, error);
  process.exitCode = 1;
} finally {
  await db.close();
}
