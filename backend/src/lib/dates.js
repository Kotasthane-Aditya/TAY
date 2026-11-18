// Calendar-day (YYYY-MM-DD) helpers: validation, "today" in a timezone, day arithmetic,
// age and the next yearly occurrence of a date (birthdays / work anniversaries).
import { localYmd } from './timezone.js';

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strictly valid calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isYmd(v) {
  if (typeof v !== 'string') return false;
  const m = v.match(YMD);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2999) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export const parseYmd = (v) => {
  const [y, m, d] = v.split('-').map(Number);
  return { y, m, d };
};
const toUtc = (v) => {
  const { y, m, d } = parseYmd(v);
  return Date.UTC(y, m - 1, d);
};
const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Today's calendar date in `tz`. */
export const todayIn = (tz, now = new Date()) => localYmd(now, tz || 'UTC');
export const addDaysYmd = (v, n) => fmt(toUtc(v) + n * 864e5);
/** Whole days from a to b (b - a). */
export const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 864e5);

export const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The date in `year` on which a yearly event for `ymd` falls (Feb 29 → Feb 28 in non-leap years). */
export function occurrenceIn(ymd, year) {
  const { m, d } = parseYmd(ymd);
  const day = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
  return `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Next occurrence on or after `today` → { date, year, daysAway }. */
export function nextOccurrence(ymd, today) {
  const ty = parseYmd(today).y;
  let date = occurrenceIn(ymd, ty);
  let year = ty;
  if (date < today) {
    year = ty + 1;
    date = occurrenceIn(ymd, year);
  }
  return { date, year, daysAway: diffDays(today, date) };
}

/** Completed years between `ymd` and `today`. */
export function ageOn(ymd, today) {
  const b = parseYmd(ymd);
  const t = parseYmd(today);
  let age = t.y - b.y;
  if (today < occurrenceIn(ymd, t.y)) age--;
  return age;
}

/** Validation message for a date of birth, or '' when fine (must be in the past, age 14–100). */
export function dateOfBirthIssue(v, today) {
  if (!isYmd(v)) return 'Use a valid date (YYYY-MM-DD)';
  if (v >= today) return 'Date of birth must be in the past';
  const age = ageOn(v, today);
  if (age < 14 || age > 100) return 'Age must be between 14 and 100';
  return '';
}

/** Validation message for a joining date, or '' (valid date, not in the future). */
export function joinedOnIssue(v, today) {
  if (!isYmd(v)) return 'Use a valid date (YYYY-MM-DD)';
  if (v > today) return 'Joining date cannot be in the future';
  return '';
}
