// Consent ledger + monthly usage for server-side transcription.
//
// DbSpeechStore needs two tables that are NOT part of db/migrations on purpose: the migration is a reviewed proposal
// (docs/multilingual-voice/proposals/006-speech-consent-and-usage.sql) that must be approved before it touches any shared
// database. Until the tables exist `ready()` is false and the feature reports `consent_storage_unavailable` (disabled).
// MemorySpeechStore is used by the tests and can back a single-process development run.

export const periodOf = (date = new Date()) => date.toISOString().slice(0, 7); // 'YYYY-MM' (UTC)

function over(cap, value) {
  return cap > 0 && value > cap;
}

/**
 * caps: { monthlyRequestsPerUser, monthlySecondsPerUser, monthlyRequestsGlobal, monthlySecondsGlobal } (0 = unlimited).
 * Seconds are committed after a successful transcription, so the seconds caps stop the *next* request once exceeded.
 */
export function checkCaps(caps, user, global) {
  if (over(caps.monthlyRequestsPerUser, user.requests)) return 'user_requests';
  if (caps.monthlySecondsPerUser > 0 && user.seconds >= caps.monthlySecondsPerUser) return 'user_seconds';
  if (over(caps.monthlyRequestsGlobal, global.requests)) return 'global_requests';
  if (caps.monthlySecondsGlobal > 0 && global.seconds >= caps.monthlySecondsGlobal) return 'global_seconds';
  return null;
}

export class MemorySpeechStore {
  constructor() {
    this.consents = new Map(); // userId -> [{ granted, version, at }]
    this.usage = new Map(); // `${period}|${userId}` -> { requests, seconds }
  }

  async ready() {
    return true;
  }

  async getConsent(userId) {
    const rows = this.consents.get(userId) ?? [];
    const last = rows[rows.length - 1];
    if (!last) return { status: 'not_granted' };
    return last.granted ? { status: 'granted', version: last.version, grantedAt: last.at.toISOString() } : { status: 'withdrawn', version: last.version };
  }

  async setConsent(userId, { granted, version }) {
    const rows = this.consents.get(userId) ?? [];
    rows.push({ granted, version, at: new Date() });
    this.consents.set(userId, rows);
  }

  #row(userId, period) {
    const key = `${period}|${userId}`;
    if (!this.usage.has(key)) this.usage.set(key, { requests: 0, seconds: 0 });
    return this.usage.get(key);
  }

  #global(period) {
    let requests = 0;
    let seconds = 0;
    for (const [key, v] of this.usage) if (key.startsWith(`${period}|`)) { requests += v.requests; seconds += v.seconds; }
    return { requests, seconds };
  }

  /** Counts the request, or refuses it when a cap would be exceeded. Returns null (ok) or the cap that was hit. */
  async reserve(userId, period, caps) {
    const row = this.#row(userId, period);
    row.requests += 1;
    const hit = checkCaps(caps, row, this.#global(period));
    if (hit) row.requests -= 1;
    return hit;
  }

  async commit(userId, period, seconds) {
    this.#row(userId, period).seconds += Math.max(0, Math.round(seconds));
  }

  async refund(userId, period) {
    const row = this.#row(userId, period);
    row.requests = Math.max(0, row.requests - 1);
  }

  async summary(userId, period) {
    return { user: { ...this.#row(userId, period) }, global: this.#global(period) };
  }
}

export class DbSpeechStore {
  constructor(db, { logger } = {}) {
    this.db = db;
    this.logger = logger;
    this._ready = undefined;
    this._checkedAt = 0;
  }

  /** True when both tables exist. Cached for a minute so a migration is picked up without a restart. */
  async ready() {
    const now = Date.now();
    if (this._ready !== undefined && now - this._checkedAt < 60_000) return this._ready;
    try {
      await this.db.query('SELECT 1 FROM user_speech_consents LIMIT 1');
      await this.db.query('SELECT 1 FROM speech_usage LIMIT 1');
      this._ready = true;
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE') this.logger?.warn?.({ code: error?.code }, 'speech store check failed');
      this._ready = false;
    }
    this._checkedAt = now;
    return this._ready;
  }

  async getConsent(userId) {
    const [rows] = await this.db.query(
      'SELECT status, consent_version AS version, created_at AS at FROM user_speech_consents WHERE user_id = UUID_TO_BIN(?) ORDER BY id DESC LIMIT 1',
      [userId],
    );
    const r = rows[0];
    if (!r) return { status: 'not_granted' };
    return r.status === 'GRANTED' ? { status: 'granted', version: r.version, grantedAt: new Date(r.at).toISOString() } : { status: 'withdrawn', version: r.version };
  }

  async setConsent(userId, { granted, version }) {
    await this.db.query(
      "INSERT INTO user_speech_consents (user_id, consent_version, provider, status) VALUES (UUID_TO_BIN(?), ?, 'gemini', ?)",
      [userId, version, granted ? 'GRANTED' : 'WITHDRAWN'],
    );
  }

  async #snapshot(userId, period) {
    const [u] = await this.db.query('SELECT requests, audio_seconds AS seconds FROM speech_usage WHERE user_id = UUID_TO_BIN(?) AND period = ?', [userId, period]);
    const [g] = await this.db.query('SELECT COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(audio_seconds),0) AS seconds FROM speech_usage WHERE period = ?', [period]);
    return { user: { requests: Number(u[0]?.requests ?? 0), seconds: Number(u[0]?.seconds ?? 0) }, global: { requests: Number(g[0].requests), seconds: Number(g[0].seconds) } };
  }

  async reserve(userId, period, caps) {
    await this.db.query(
      'INSERT INTO speech_usage (user_id, period, requests, audio_seconds) VALUES (UUID_TO_BIN(?), ?, 1, 0) ON DUPLICATE KEY UPDATE requests = requests + 1',
      [userId, period],
    );
    const snap = await this.#snapshot(userId, period);
    const hit = checkCaps(caps, snap.user, snap.global);
    if (hit) await this.refund(userId, period);
    return hit;
  }

  async commit(userId, period, seconds) {
    await this.db.query('UPDATE speech_usage SET audio_seconds = audio_seconds + ? WHERE user_id = UUID_TO_BIN(?) AND period = ?', [Math.max(0, Math.round(seconds)), userId, period]);
  }

  async refund(userId, period) {
    await this.db.query('UPDATE speech_usage SET requests = GREATEST(requests, 1) - 1 WHERE user_id = UUID_TO_BIN(?) AND period = ?', [userId, period]);
  }

  summary(userId, period) {
    return this.#snapshot(userId, period);
  }
}
