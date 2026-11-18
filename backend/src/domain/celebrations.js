// Birthdays & work anniversaries of active members, computed in the organisation's timezone.
// Used by GET /people/celebrations and the daily `celebrations` automation job.
// The birth year is never exposed: items carry only the next occurrence date.
import { nextOccurrence, parseYmd } from '../lib/dates.js';

/** Active, approved members of a business org with their dates. */
export async function loadCelebrationRows(q, orgId) {
  const [rows] = await q.query(
    `SELECT BIN_TO_UUID(u.id) user_id, u.display_name name, u.avatar_color, DATE_FORMAT(u.date_of_birth, '%Y-%m-%d') dob,
            DATE_FORMAT(m.joined_on, '%Y-%m-%d') joined_on, d.name designation_name, c.name department_name
       FROM organization_memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN designations d ON d.id = m.designation_id
       LEFT JOIN task_categories c ON c.id = m.department_id
      WHERE m.organization_id = UUID_TO_BIN(?) AND m.is_active = 1 AND m.approval_status = 'APPROVED' AND u.status = 'ACTIVE'`,
    [orgId],
  );
  return rows;
}

const byDaysThenName = (a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name);

/**
 * @param rows from loadCelebrationRows
 * @param today YYYY-MM-DD in the org timezone
 * @param days window: occurrences with 0 <= daysAway <= days
 * @returns CelebrationsResponse
 */
export function computeCelebrations(rows, today, days) {
  const birthdays = [];
  const anniversaries = [];
  let missingDob = 0;
  let missingJoined = 0;
  for (const r of rows) {
    const base = { userId: r.user_id, name: r.name, avatarColor: r.avatar_color };
    if (r.designation_name) base.designationName = r.designation_name;
    if (r.department_name) base.departmentName = r.department_name;
    if (r.dob) {
      const next = nextOccurrence(r.dob, today);
      if (next.daysAway <= days) birthdays.push({ ...base, date: next.date, daysAway: next.daysAway });
    } else {
      missingDob++;
    }
    if (r.joined_on) {
      const next = nextOccurrence(r.joined_on, today);
      const years = next.year - parseYmd(r.joined_on).y;
      if (years >= 1 && next.daysAway <= days) anniversaries.push({ ...base, date: next.date, daysAway: next.daysAway, years });
    } else {
      missingJoined++;
    }
  }
  return {
    birthdays: birthdays.sort(byDaysThenName),
    anniversaries: anniversaries.sort(byDaysThenName),
    missing: { dateOfBirth: missingDob, joinedOn: missingJoined },
  };
}
