// "My birthdays & anniversaries": a user's own list of dates (typed or captured by the AI voice assistant).
// Private to the user. Only the day and month are required; the year is optional (age / years are shown only when given).
import { z } from 'zod';
import { isLeap, nextOccurrence, todayIn } from '../lib/dates.js';
import { newId } from '../lib/ids.js';

export const MAX_ENTRIES = 500;

export const COLUMNS = `BIN_TO_UUID(id) id, kind, name, event_month, event_day, event_year, note, source, created_at`;

export const daysIn = (m, y) => [31, isLeap(y ?? 2000) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

const fields = {
  kind: z.enum(['birthday', 'anniversary'], { errorMap: () => ({ message: 'Choose birthday or anniversary' }) }),
  name: z.string({ required_error: 'Enter a name', invalid_type_error: 'Enter a name' }).trim().min(1, 'Enter a name').max(200, 'Keep the name under 200 characters'),
  month: z.number({ required_error: 'Pick a month', invalid_type_error: 'Pick a month' }).int().min(1, 'Pick a month').max(12, 'Pick a month'),
  day: z.number({ required_error: 'Pick a day', invalid_type_error: 'Pick a day' }).int().min(1, 'Pick a day').max(31, 'Pick a day'),
  year: z.number().int().min(1900, 'Use a year from 1900').max(new Date().getUTCFullYear() + 1, 'That year is in the future').nullish(),
  note: z.string().trim().max(300, 'Keep the note under 300 characters').nullish().transform((v) => v || null),
  source: z.enum(['manual', 'ai']).default('manual'),
};

/** The month/day must exist (Feb 30 does not); Feb 29 is allowed. */
const dayExists = (b) => b.month === undefined || b.day === undefined || b.day <= daysIn(b.month, b.year ?? undefined);
const dayMessage = { message: 'That day does not exist in that month', path: ['day'] };

export const createSchema = z.object(fields).refine(dayExists, dayMessage);
export const updateSchema = z
  .object({ kind: fields.kind.optional(), name: fields.name.optional(), month: fields.month.optional(), day: fields.day.optional(), year: fields.year, note: fields.note })
  .refine(dayExists, dayMessage);

/** Row → API item with the next occurrence in the user's timezone. */
export function mapEntry(row, today) {
  const ymd = `2000-${String(row.event_month).padStart(2, '0')}-${String(row.event_day).padStart(2, '0')}`; // 2000 is a leap year: Feb 29 stays valid
  const next = nextOccurrence(ymd, today);
  const out = {
    id: row.id,
    kind: row.kind === 'ANNIVERSARY' ? 'anniversary' : 'birthday',
    name: row.name,
    month: row.event_month,
    day: row.event_day,
    date: next.date,
    daysAway: next.daysAway,
    source: row.source === 'AI' ? 'ai' : 'manual',
    createdAt: new Date(row.created_at).toISOString(),
  };
  if (row.event_year) {
    out.year = row.event_year;
    const years = next.year - row.event_year;
    if (years >= 1) out.years = years;
  }
  if (row.note) out.note = row.note;
  return out;
}

export const byUpcoming = (a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name);

export async function listEntries(q, userId, tz) {
  const [rows] = await q.query(`SELECT ${COLUMNS} FROM personal_celebrations WHERE user_id = UUID_TO_BIN(?)`, [userId]);
  const today = todayIn(tz);
  return rows.map((r) => mapEntry(r, today)).sort(byUpcoming);
}

export const newEntryId = newId;
