// People a task may be suggested for: "the people under me". Used by POST /ai/suggest-assignees.
import { descendantsOf } from './hierarchy.js';
import { allReportsOf, reportsDirectlyTo } from './reporting.js';
import { listOrgUsers } from './users.js';

/**
 * Pure part, so the rule can be tested without a database.
 * - Without task.assign: direct reports only (exactly the people assertCanAssign lets this person assign to).
 * - With task.assign: everyone below in the reporting line, plus holders of the posts below mine.
 *   When nobody is below (reporting was never set up), the whole organisation, which this permission already covers.
 */
export function poolFor({ me, canAssignAnyone, people, designations = [] }) {
  const others = people.filter((p) => p.active && p.id !== me.id);
  if (!canAssignAnyone) return others.filter((p) => reportsDirectlyTo(p, me));
  const under = new Set(allReportsOf(me, others).map((p) => p.id));
  const postsBelow = me.designationId ? descendantsOf(designations, me.designationId) : new Set();
  for (const p of others) if (p.designationId && postsBelow.has(p.designationId)) under.add(p.id);
  return under.size ? others.filter((p) => under.has(p.id)) : others;
}

/** Loads the caller's pool with what describes each person's work: post, own role, department and teams. */
export async function audiencePool(db, auth) {
  const orgId = auth.requireBusiness();
  const [people, [designations], [departments], [members]] = await Promise.all([
    listOrgUsers(db, orgId),
    db.query('SELECT BIN_TO_UUID(id) id, BIN_TO_UUID(parent_id) parent_id FROM designations WHERE organization_id = UUID_TO_BIN(?)', [orgId]),
    db.query('SELECT BIN_TO_UUID(id) id, name FROM task_categories WHERE organization_id = UUID_TO_BIN(?)', [orgId]),
    db.query('SELECT BIN_TO_UUID(tm.user_id) user_id, t.name FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE t.organization_id = UUID_TO_BIN(?) ORDER BY t.name', [orgId]),
  ]);
  const departmentName = new Map(departments.map((d) => [d.id, d.name]));
  const teams = new Map();
  for (const m of members) teams.set(m.user_id, [...(teams.get(m.user_id) ?? []), m.name]);
  // A person holding several access roles comes back once per role.
  const unique = [...new Map(people.map((p) => [p.id, p])).values()];
  return poolFor({ me: auth.user, canAssignAnyone: auth.can('task.assign'), people: unique, designations }).map((p) => ({
    id: p.id,
    name: p.name,
    post: p.designationName,
    jobRole: p.jobRole,
    department: departmentName.get(p.departmentId),
    teams: teams.get(p.id) ?? [],
  }));
}
