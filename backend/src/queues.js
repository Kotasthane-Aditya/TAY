import { Queue } from 'bullmq';
import IORedis from 'ioredis';

/** BullMQ queues. Without REDIS_URL the API runs with no-op queues (background jobs disabled). */
export function createQueues(redisUrl, log = console) {
  if (!redisUrl) {
    log.warn?.('REDIS_URL not set: reminders/escalation jobs are disabled');
    const noop = { add: async () => null, close: async () => {} };
    return { connection: null, reminders: noop, automation: noop, enabled: false };
  }
  const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
  const safe = (q) => ({
    // Enqueueing is best-effort: a Redis blip must not fail the user's request.
    add: (...args) => q.add(...args).catch((e) => log.error?.({ err: e }, 'queue add failed')),
    close: () => q.close(),
    raw: q,
  });
  return { connection, reminders: safe(new Queue('reminders', { connection })), automation: safe(new Queue('automation', { connection })), enabled: true };
}
