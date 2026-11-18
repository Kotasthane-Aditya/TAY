import crypto from 'node:crypto';

export const newId = () => crypto.randomUUID();
export const isUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** MySQL DATETIME(3) value -> ISO string (pool runs with timezone 'Z'). */
export const iso = (d) => (d ? new Date(d).toISOString() : undefined);
/** ISO string -> Date for parameter binding (null-safe). */
export const toDate = (v) => (v ? new Date(v) : null);

export function json(v, fallback) {
  if (v == null) return fallback;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v);
    } catch {
      return fallback;
    }
  }
  return v;
}
