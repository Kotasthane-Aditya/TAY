// "My birthdays & anniversaries" (docs/04-API-SERVICE-CONTRACTS.md): GET/POST /me/celebrations, PATCH/DELETE /me/celebrations/:id.
// Private to the caller; available to every account type. When migration 011 is not applied GET answers an empty list and
// writes answer 503 so clients keep working.
import { fail, notFound, parse } from '../http/errors.js';
import { isUuid } from '../lib/ids.js';
import { isValidTimezone } from '../lib/timezone.js';
import { COLUMNS, MAX_ENTRIES, createSchema, daysIn, listEntries, mapEntry, newEntryId, updateSchema } from '../domain/personalCelebrations.js';
import { todayIn } from '../lib/dates.js';

async function hasTable(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'personal_celebrations'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

export default async function celebrationRoutes(app, { db }) {
  const supported = await hasTable(db);
  if (!supported) app.log.warn('personal_celebrations is missing: "My birthdays & anniversaries" is disabled until migration 011_personal_celebrations.sql is applied');
  const auth = { preHandler: app.authenticate };
  const tzOf = (a) => [a.user?.timezone, a.organization?.timezone, a.orgRow?.timezone].find((tz) => tz && isValidTimezone(tz)) ?? 'UTC';
  const unavailable = () => fail(503, 'FEATURE_UNAVAILABLE', 'Saving birthdays and anniversaries is not available on this server yet');

  app.get('/me/celebrations', auth, async (req) => {
    if (!supported) return { items: [] };
    return { items: await listEntries(db, req.auth.userId, tzOf(req.auth)) };
  });

  app.post('/me/celebrations', auth, async (req, reply) => {
    if (!supported) unavailable();
    const b = parse(createSchema, req.body);
    const uid = req.auth.userId;
    const [dup] = await db.query(
      `SELECT ${COLUMNS} FROM personal_celebrations WHERE user_id = UUID_TO_BIN(?) AND kind = ? AND event_month = ? AND event_day = ? AND LOWER(name) = LOWER(?) LIMIT 1`,
      [uid, b.kind.toUpperCase(), b.month, b.day, b.name],
    );
    // Saving the same person and date twice (a voice retry, a double tap) returns the existing entry.
    if (dup[0]) return mapEntry(dup[0], todayIn(tzOf(req.auth)));
    const [[count]] = await db.query('SELECT COUNT(*) n FROM personal_celebrations WHERE user_id = UUID_TO_BIN(?)', [uid]);
    if (Number(count.n) >= MAX_ENTRIES) fail(409, 'LIMIT_REACHED', `You can save up to ${MAX_ENTRIES} dates. Delete some to add more.`);
    const id = newEntryId();
    await db.query(
      `INSERT INTO personal_celebrations (id, user_id, kind, name, event_month, event_day, event_year, note, source) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, ?)`,
      [id, uid, b.kind.toUpperCase(), b.name, b.month, b.day, b.year ?? null, b.note, b.source.toUpperCase()],
    );
    const [rows] = await db.query(`SELECT ${COLUMNS} FROM personal_celebrations WHERE id = UUID_TO_BIN(?)`, [id]);
    reply.code(201);
    return mapEntry(rows[0], todayIn(tzOf(req.auth)));
  });

  const owned = async (req) => {
    if (!supported) unavailable();
    if (!isUuid(req.params.id)) notFound('Entry');
    const [rows] = await db.query(`SELECT ${COLUMNS} FROM personal_celebrations WHERE id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`, [req.params.id, req.auth.userId]);
    if (!rows[0]) notFound('Entry');
    return rows[0];
  };

  app.patch('/me/celebrations/:id', auth, async (req) => {
    const row = await owned(req);
    const b = parse(updateSchema, req.body ?? {});
    // The day must exist in the month/year the entry will have after the change (changing only the month can break an old day).
    const month = b.month ?? row.event_month;
    const day = b.day ?? row.event_day;
    if (day > daysIn(month, b.year !== undefined ? b.year : row.event_year)) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { day: 'That day does not exist in that month' } });
    const sets = [];
    const params = [];
    const set = (col, v) => { sets.push(`${col} = ?`); params.push(v); };
    if (b.kind !== undefined) set('kind', b.kind.toUpperCase());
    if (b.name !== undefined) set('name', b.name);
    if (b.month !== undefined) set('event_month', b.month);
    if (b.day !== undefined) set('event_day', b.day);
    if (b.year !== undefined) set('event_year', b.year ?? null);
    if (b.note !== undefined) set('note', b.note);
    if (sets.length) await db.query(`UPDATE personal_celebrations SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, req.params.id]);
    const [rows] = await db.query(`SELECT ${COLUMNS} FROM personal_celebrations WHERE id = UUID_TO_BIN(?)`, [req.params.id]);
    return mapEntry(rows[0], todayIn(tzOf(req.auth)));
  });

  app.delete('/me/celebrations/:id', auth, async (req) => {
    await owned(req);
    await db.query('DELETE FROM personal_celebrations WHERE id = UUID_TO_BIN(?)', [req.params.id]);
    return { ok: true };
  });
}
