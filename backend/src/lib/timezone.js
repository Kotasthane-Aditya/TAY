// IANA timezone helpers without extra dependencies.
// A "wall" date is a Date whose UTC fields hold the local wall-clock time in some zone
// (so getUTCHours() === local hour). Arithmetic on wall dates is DST-free; convert back
// with fromWall() to get the real instant.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const formatters = new Map();

export function isValidTimezone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset of `tz` from UTC in minutes at `instant` (e.g. Asia/Kolkata → 330). Unknown zones → 0. */
export function tzOffsetMinutes(tz, instant = new Date()) {
  if (!tz || tz === 'UTC') return 0;
  let dtf = formatters.get(tz);
  if (!dtf) {
    try {
      dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 0;
    }
    formatters.set(tz, dtf);
  }
  const p = Object.fromEntries(dtf.formatToParts(instant).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  const t = instant.getTime() - instant.getUTCMilliseconds();
  return Math.round((asUtc - t) / 60000);
}

/** Real instant → wall-clock date in `tz`. */
export const toWall = (instant, tz) => new Date(instant.getTime() + tzOffsetMinutes(tz, instant) * 60000);

/** Wall-clock date in `tz` → real instant (handles DST transitions). */
export function fromWall(wall, tz) {
  const off1 = tzOffsetMinutes(tz, new Date(wall.getTime()));
  let t = wall.getTime() - off1 * 60000;
  const off2 = tzOffsetMinutes(tz, new Date(t));
  if (off2 !== off1) t = wall.getTime() - off2 * 60000;
  return new Date(t);
}

/** Wall date at y-m-d h:min (month 1-based). */
export const wallOf = (y, m, d, h = 0, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min, 0, 0));
export const wallAt = (wall, h, min = 0) => wallOf(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), h, min);
export const wallAddDays = (wall, n) => new Date(wall.getTime() + n * 864e5);
export const wallStartOfDay = (wall) => wallAt(wall, 0, 0);
export const wallEndOfDay = (wall) => new Date(wallAt(wall, 0, 0).getTime() + 864e5 - 1);
export const wallEndOfMonth = (wall) => new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + 1, 0));
/** Sunday-start week, like date-fns startOfWeek defaults. */
/** Monday-based week (ISO, as in India and as the apps' "This week" cards use). */
export const wallStartOfWeek = (wall) => wallAddDays(wallStartOfDay(wall), -((wall.getUTCDay() + 6) % 7));
/** Next given weekday strictly after `wall` (date-fns nextFriday semantics). */
export function wallNextWeekday(wall, weekday) {
  const delta = (weekday - wall.getUTCDay() + 7) % 7 || 7;
  return wallAddDays(wall, delta);
}

export const wallYmd = (wall) => `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
/** Same text as Date#toDateString(), e.g. "Tue Oct 13 2026". */
export const wallDateString = (wall) => `${DAYS[wall.getUTCDay()]} ${MONTHS[wall.getUTCMonth()]} ${pad(wall.getUTCDate())} ${wall.getUTCFullYear()}`;
/** date-fns-like labels: 'dd MMM' and 'MMM yyyy'. */
export const wallDdMmm = (wall) => `${pad(wall.getUTCDate())} ${MONTHS[wall.getUTCMonth()]}`;
/** dd MMM yyyy: used for report period labels when a range is long enough to repeat the same day/week label in two years. */
export const wallDdMmmYyyy = (wall) => `${wallDdMmm(wall)} ${wall.getUTCFullYear()}`;
export const wallMmmYyyy = (wall) => `${MONTHS[wall.getUTCMonth()]} ${wall.getUTCFullYear()}`;

/** Local calendar date (YYYY-MM-DD) of an instant in `tz`. */
export const localYmd = (instant, tz) => wallYmd(toWall(instant, tz));
