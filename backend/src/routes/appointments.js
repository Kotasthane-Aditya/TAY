// Appointments under "My work": GET/POST /appointments, PATCH/DELETE /appointments/:id.
import { z } from 'zod';
import { fail, notFound, parse } from '../http/errors.js';
import { isUuid, newId } from '../lib/ids.js';

const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  withPerson: z.string().trim().min(1).max(200),
  contactInfo: z.string().trim().max(200).optional().nullable(),
  venue: z.string().trim().max(250).optional().nullable(),
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  durationMinutes: z.number().int().min(5).max(480).default(30),
  notes: z.string().trim().max(4000).optional().nullable(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  withPerson: z.string().trim().min(1).max(200).optional(),
  contactInfo: z.string().trim().max(200).optional().nullable(),
  venue: z.string().trim().max(250).optional().nullable(),
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().datetime()).optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  status: z.enum(STATUSES).optional(),
  notes: z.string().trim().max(4000).optional().nullable(),
});

const COLS = `BIN_TO_UUID(id) id, BIN_TO_UUID(user_id) userId, BIN_TO_UUID(organization_id) orgId,
  title, with_person withPerson, contact_info contactInfo, venue,
  scheduled_at scheduledAt, duration_minutes durationMinutes, status, notes,
  created_at createdAt, updated_at updatedAt`;

function mapAppointment(r) {
  return {
    id: r.id,
    userId: r.userId,
    orgId: r.orgId ?? undefined,
    title: r.title,
    withPerson: r.withPerson,
    contactInfo: r.contactInfo ?? undefined,
    venue: r.venue ?? undefined,
    scheduledAt: new Date(r.scheduledAt).toISOString(),
    durationMinutes: Number(r.durationMinutes ?? 30),
    status: String(r.status ?? 'PENDING').toLowerCase(),
    notes: r.notes ?? '',
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

async function hasTable(db) {
  try {
    const [rows] = await db.query("SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'appointments'");
    return rows.length > 0;
  } catch {
    return false;
  }
}

export default async function appointmentRoutes(app, { db }) {
  const supported = await hasTable(db);
  if (!supported) app.log.warn('appointments table is missing: run migration 013_meetings_appointments.sql');
  const auth = { preHandler: app.authenticate };
  const unavailable = () => fail(503, 'FEATURE_UNAVAILABLE', 'Appointments are not available until migration 013 is applied');

  app.get('/appointments', auth, async (req) => {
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
      where.push('(LOWER(title) LIKE LOWER(?) OR LOWER(with_person) LIKE LOWER(?) OR LOWER(COALESCE(venue, "")) LIKE LOWER(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const [rows] = await db.query(`SELECT ${COLS} FROM appointments WHERE ${where.join(' AND ')} ORDER BY scheduled_at ASC`, params);
    return { items: rows.map(mapAppointment) };
  });

  app.post('/appointments', auth, async (req, reply) => {
    if (!supported) unavailable();
    const b = parse(createSchema, req.body);
    const id = newId();
    await db.query(
      `INSERT INTO appointments (id, user_id, organization_id, title, with_person, contact_info, venue, scheduled_at, duration_minutes, status, notes)
       VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
      [id, req.auth.userId, req.auth.orgId ?? null, b.title, b.withPerson, b.contactInfo ?? null, b.venue ?? null, new Date(b.scheduledAt), b.durationMinutes, b.notes ?? null],
    );
    const [rows] = await db.query(`SELECT ${COLS} FROM appointments WHERE id = UUID_TO_BIN(?)`, [id]);
    reply.code(201);
    return mapAppointment(rows[0]);
  });

  const owned = async (req) => {
    if (!supported) unavailable();
    if (!isUuid(req.params.id)) notFound('Appointment');
    const [rows] = await db.query(`SELECT ${COLS} FROM appointments WHERE id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)`, [req.params.id, req.auth.userId]);
    if (!rows[0]) notFound('Appointment');
    return rows[0];
  };

  app.patch('/appointments/:id', auth, async (req) => {
    await owned(req);
    const b = parse(updateSchema, req.body ?? {});
    const sets = [];
    const params = [];
    const set = (col, v) => { sets.push(`${col} = ?`); params.push(v); };
    if (b.title !== undefined) set('title', b.title);
    if (b.withPerson !== undefined) set('with_person', b.withPerson);
    if (b.contactInfo !== undefined) set('contact_info', b.contactInfo ?? null);
    if (b.venue !== undefined) set('venue', b.venue ?? null);
    if (b.scheduledAt !== undefined) set('scheduled_at', new Date(b.scheduledAt));
    if (b.durationMinutes !== undefined) set('duration_minutes', b.durationMinutes);
    if (b.status !== undefined) set('status', b.status.toUpperCase());
    if (b.notes !== undefined) set('notes', b.notes ?? null);
    if (sets.length) await db.query(`UPDATE appointments SET ${sets.join(', ')} WHERE id = UUID_TO_BIN(?)`, [...params, req.params.id]);
    const [rows] = await db.query(`SELECT ${COLS} FROM appointments WHERE id = UUID_TO_BIN(?)`, [req.params.id]);
    return mapAppointment(rows[0]);
  });

  app.delete('/appointments/:id', auth, async (req) => {
    await owned(req);
    await db.query('DELETE FROM appointments WHERE id = UUID_TO_BIN(?)', [req.params.id]);
    return { ok: true };
  });
}
