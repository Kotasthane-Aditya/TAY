// Background worker: BullMQ consumers for the 'reminders' and 'automation' queues plus the
// repeatable schedules (overdue refresh, carry-forward, escalation, due notifications, celebrations at 08:00).
// Usage: npm run worker   (needs REDIS_URL and MySQL; jobs are in src/automation/jobs.js)
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import pino from 'pino';
import { config } from './config.js';
import { createDb } from './db.js';
import { JOBS, SCHEDULES } from './automation/jobs.js';

const cfg = config();
const log = pino({ name: 'worker' });

if (!cfg.redisUrl) {
  console.error('REDIS_URL is not set: the background worker needs Redis. Set REDIS_URL (e.g. redis://localhost:6379) or run a job once with `node src/scripts/run-job.js <name>`.');
  process.exit(1);
}

const db = createDb(cfg.mysql);
const connection = new IORedis(cfg.redisUrl, { maxRetriesPerRequest: null });

async function processJob(job) {
  const fn = JOBS[job.name];
  if (!fn) {
    log.warn({ queue: job.queueName, name: job.name }, 'unknown job ignored');
    return null;
  }
  const started = Date.now();
  const result = await fn({ db, log: log.child({ job: job.name }), now: new Date(), data: job.data });
  log.info({ queue: job.queueName, name: job.name, ms: Date.now() - started, result }, 'job done');
  return result;
}

const workers = ['reminders', 'automation'].map((name) => {
  const w = new Worker(name, processJob, { connection, concurrency: 1 });
  w.on('failed', (job, err) => log.error({ err, queue: name, name: job?.name }, 'job failed'));
  return w;
});

// Repeatable jobs (BullMQ >= 5.16 job schedulers; upsert is idempotent across restarts).
const queues = { reminders: new Queue('reminders', { connection }), automation: new Queue('automation', { connection }) };
for (const s of SCHEDULES) {
  const repeat = s.repeat.pattern ? { ...s.repeat, tz: cfg.defaultTimezone } : s.repeat;
  await queues[s.queue].upsertJobScheduler(s.id, repeat, { name: s.id, opts: { removeOnComplete: 100, removeOnFail: 500 } });
}
log.info({ schedules: SCHEDULES.map((s) => s.id) }, 'Worker started');

async function shutdown(signal) {
  log.info({ signal }, 'Worker stopping');
  await Promise.allSettled(workers.map((w) => w.close()));
  await Promise.allSettled(Object.values(queues).map((q) => q.close()));
  await connection.quit().catch(() => {});
  await db.close();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => shutdown(signal));
