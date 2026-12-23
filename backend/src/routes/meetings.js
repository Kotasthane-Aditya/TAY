// Meetings under "My work": GET/POST /meetings, PATCH/DELETE /meetings/:id.
import { z } from 'zod';
import { fail, notFound, parse } from '../http/errors.js';
import { isUuid, json, newId } from '../lib/ids.js';

const MODES = ['online', 'in_person'];
const STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'];

const participantSchema = z.string().trim().min(1).max(160);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  agenda: z.string().trim().max(4000).optional().nullable(),
  mode: z.enum(MODES).default('online'),
  meetingLink: z.string().trim().max(500).optional().nullable(),
  location: z.string().trim().max(250).optional().nullable(),
  participants: z.array(participantSchema).max(50).default([]),
  startAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  endAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  notes: z.string().trim().max(4000).optional().nullable(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  agenda: z.string().trim().max(4000).optional().nullable(),
  mode: z.enum(MODES).optional(),
  meetingLink: z.string().trim().max(500).optional().nullable(),
  location: z.string().trim().max(250).optional().nullable(),
  participants: z.array(participantSchema).max(50).optional(),
  startAt: z.string().datetime({ offset: true }).or(z.string().datetime()).optional(),
  endAt: z.string().datetime({ offset: true }).or(z.string().datetime()).optional(),
  status: z.enum(STATUSES).optional(),
  notes: z.string().trim().max(4000).optional().nullable(),
});

const COLS = `BIN_TO_UUID(id) id, BIN_TO_UUID(user_id) userId, BIN_TO_UUID(organization_id) orgId,
  title, agenda, mode, meeting_link meetingLink, location, participants_json participantsJson,
  start_at startAt, end_at endAt, status, notes, created_at createdAt, updated_at updatedAt`;

function mapMeeting(r) {
  return {
    id: r.id,
    userId: r.userId,
    orgId: r.orgId ?? undefined,
    title: r.title,
    agenda: r.agenda ?? '',
    mode: String(r.mode ?? 'ONLINE').toLowerCase(),
    meetingLink: r.meetingLink ?? undefined,
    location: r.location ?? undefined,
    participants: json(r.participantsJson, []),
    startAt: new Date(r.startAt).toISOString(),
    endAt: new Date(r.endAt).toISOString(),
    status: String(r.status ?? 'SCHEDULED').toLowerCase(),
    notes: r.notes ?? '',
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

async function hasTable(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'meetings'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

export default async function meetingRoutes(app, { db }) {
  const supported = await hasTable(db);
  if (!supported) app.log.warn('meetings table is missing: run migration 013_meetings_appointments.sql');
  const auth = { preHandler: app.authenticate };
  const unavailable = () => fail(503, 'FEATURE_UNAVAILABLE', 'Meetings are not available until migration 013 is applied');

  app.get('/meetings', auth, async (req) => {
    if (!supported) return { items: [] };
    const status = typeof req.query?.status === 'string' ? req.query.status.toLowerCase() : '';
    const q = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
    const where = ['user_id = UUID_TO_BIN(?)'];
    const params = [req.auth.userId];
    if (STATUSES.includes(status)) {
      where.push('status = ?');
      params.push(status.toUpperCase());
    }
    if (q) {
      where.push('(LOWER(title) LIKE LOWER(?) OR LOWER(COALESCE(agenda, "")) LIKE LOWER(?) OR LOWER(COALESCE(location, "")) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const [rows] = await db.query(`SELECT ${COLS} FROM meetings WHERE ${where.join(' AND ')} ORDER BY start_at ASC`, params);
    return { items: rows.map(mapMeeting) };
  });

  app.post('/meetings', auth, async (req, reply) => {
    if (!supported) unavailable();
    const b = parse(createSchema, req.body);
    const start = new Date(b.startAt);
    const end = new Date(b.endAt);
    if (end <= start) fail(422, 'VALIDATION_FAILED', 'End time must be after start time', { fields: { endAt: 'End time must be after start time' } });
    const id = newId();
    await db.query(
      `INSERT INTO meetings (id, user_id, organization_id, title, agenda, mode, meeting_link, location, participants_json, start_at, end_at, status, notes)
       VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED', ?)`,
      [id, req.auth.userId, req.auth.orgId ?? null, b.title, b.agenda ?? null, b.mode.toUpperCase(), b.meetingLink ?? null, b.location ?? null, JSON.stringify(b.participants), start, end, b.notes ?? null],
    );
    const [rows] = await db.query(`SELECT ${COLS} FROM meetings WHERE id = UUID_TO_BIN(?)`, [id]);
    reply.code(201);
    return mapMeeting(rows[0]);
  });

  const owned = async (req) => {
    if (!supported) unavailable();
    if (!isUuid(req.params.id)) notFound('Meeting');
    const [rows] = await db.query(`SELECT ${COLS} FROM meetings WHERE id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`, [req.params.id, req.auth.userId]);
    if (!rows[0]) notFound('Meeting');
    return rows[0];
  };

  app.patch('/meetings/:id', auth, async (req) => {
    const row = await owned(req);
    const b = parse(updateSchema, req.body ?? {});
    const start = b.startAt ? new Date(b.startAt) : new Date(row.startAt);
    const end = b.endAt ? new Date(b.endAt) : new Date(row.endAt);
    if (end <= start) fail(422, 'VALIDATION_FAILED', 'End time must be after start time', { fields: { endAt: 'End time must be after start time' } });
    const sets = [];
    const params = [];
    const set = (col, v) => { sets.push(`${col} = ?`); params.push(v); };
    if (b.title !== undefined) set('title', b.title);
    if (b.agenda !== undefined) set('agenda', b.agenda ?? null);
    if (b.mode !== undefined) set('mode', b.mode.toUpperCase());
    if (b.meetingLink !== undefined) set('meeting_link', b.meetingLink ?? null);
    if (b.location !== undefined) set('location', b.location ?? null);
    if (b.participants !== undefined) set('participants_json', JSON.stringify(b.participants));
    if (b.startAt !== undefined) set('start_at', start);
    if (b.endAt !== undefined) set('end_at', end);
    if (b.status !== undefined) set('status', b.status.toUpperCase());
    if (b.notes !== undefined) set('notes', b.notes ?? null);
    if (sets.length) await db.query(`UPDATE meetings SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, req.params.id]);
    const [rows] = await db.query(`SELECT ${COLS} FROM meetings WHERE id = UUID_TO_BIN(?)`, [req.params.id]);
    return mapMeeting(rows[0]);
  });

  app.delete('/meetings/:id', auth, async (req) => {
    await owned(req);
    await db.query('DELETE FROM meetings WHERE id = UUID_TO_BIN(?)', [req.params.id]);
    return { ok: true };
  });
}
