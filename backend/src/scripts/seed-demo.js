// Seeds the demo workspace used by the web client (same accounts and data as the client's mock API).
// Usage: node src/scripts/seed-demo.js            (skips if demo data already exists)
//        node src/scripts/seed-demo.js --force    (adds again even if present)
//        node src/scripts/reset.js --yes --demo   (wipe + migrate + this seed; used by the e2e smoke test)
// Never run against production (the production bootstrap seed is src/scripts/seed.js).
import { addDays, addHours, setHours, startOfDay, subDays } from 'date-fns';
import { config } from '../config.js';
import { createDb } from '../db.js';
import { createFieldCipher } from '../lib/crypto.js';
import { hashSecret } from '../auth/service.js';
import { addMember, createCategory, createRole, provisionOrganization } from '../domain/provision.js';
import { createHierarchy } from '../domain/hierarchy.js';
import { addDaysYmd, occurrenceIn, parseYmd, todayIn } from '../lib/dates.js';
import { newId } from '../lib/ids.js';

const cfg = config();
if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed demo data in production');
const db = createDb(cfg.mysql);
const cipher = createFieldCipher(cfg.encryptionKey);
const PASSWORD = 'Demo@1234';

const [existing] = await db.query("SELECT 1 FROM users WHERE email = 'admin@acme.test'");
if (existing.length && !process.argv.includes('--force')) {
  console.log('Demo data already present (admin@acme.test exists). Use `npm run db:reset` (reset.js --yes --demo) for a clean database.');
  await db.close();
  process.exit(0);
}

const now = new Date();
const at = (days, hour = 18) => setHours(startOfDay(addDays(now, days)), hour);
const prefs = JSON.stringify({ push: true, email: true, sms: false, dailyDigest: true });
// Calendar dates relative to today in the demo org's timezone (birthdays/anniversaries).
const TODAY = todayIn('Asia/Kolkata', now);
/** The day `days` from today, moved back `years` years (Feb 29 → Feb 28 when needed). */
const dayYearsAgo = (days, years) => occurrenceIn(addDaysYmd(TODAY, days), parseYmd(addDaysYmd(TODAY, days)).y - years);
// [date of birth, joined on] per user. Anita's birthday is today; Karan completes 3 years in 3 days.
const DATES = {
  admin: [dayYearsAgo(45, 41), dayYearsAgo(120, 6)],
  mgr: [dayYearsAgo(5, 38), dayYearsAgo(-40, 5)],
  emp1: [dayYearsAgo(0, 31), dayYearsAgo(60, 2)],
  emp2: [dayYearsAgo(150, 29), dayYearsAgo(3, 3)],
  emp3: [dayYearsAgo(20, 27), dayYearsAgo(12, 2)],
  emp4: [dayYearsAgo(-30, 34), dayYearsAgo(200, 1)],
  emp5: [dayYearsAgo(1, 26), dayYearsAgo(-90, 1)],
  ind: [dayYearsAgo(75, 33), null],
  rohit: [dayYearsAgo(2, 25), null],
};

let joinToken;
await db.transaction(async (tx) => {
  const hash = await hashSecret(PASSWORD);
  const U = {};
  const users = [
    ['admin', 'Priya Sharma', 'admin@acme.test', '#7c3aed', '+91 98200 11111'],
    ['mgr', 'Rahul Verma', 'manager@acme.test', '#0891b2'],
    ['emp1', 'Anita Desai', 'employee@acme.test', '#db2777'],
    ['emp2', 'Karan Mehta', 'karan@acme.test', '#059669'],
    ['emp3', 'Sneha Iyer', 'sneha@acme.test', '#ea580c'],
    ['emp4', 'Vikram Rao', 'vikram@acme.test', '#2563eb'],
    ['emp5', 'Meera Joshi', 'meera@acme.test', '#65a30d'],
    ['ind', 'Arjun Patil', 'individual@demo.test', '#d97706'],
    // Joined through the company link; waiting for an admin to approve (see join requests).
    ['rohit', 'Rohit Kulkarni', 'rohit@acme.test', '#0d9488', '+91 98200 22222'],
  ];
  for (const [key, name, email, color, phone] of users) {
    U[key] = newId();
    await tx.query(
      `INSERT INTO users (id, email, password_hash, display_name, phone, status, preferred_timezone, language, avatar_color, onboarded, notification_prefs, created_at)
       VALUES (UUID_TO_BIN(?), ?, ?, ?, ?, 'ACTIVE', 'Asia/Kolkata', 'en-IN', ?, 1, ?, ?)`,
      [U[key], email, hash, name, phone ?? null, color, prefs, subDays(now, 120)],
    );
    await tx.query('UPDATE users SET date_of_birth = ? WHERE id = UUID_TO_BIN(?)', [DATES[key][0], U[key]]);
  }

  // ---------- Business org ----------
  const { orgId: ORG, roleIds, inviteToken } = await provisionOrganization(tx, {
    ownerId: U.admin,
    accountType: 'business',
    name: 'Acme Industries',
    industry: 'Manufacturing',
    size: '51-200',
    timezone: 'Asia/Kolkata',
    categories: [],
    hierarchy: [],
    cipher,
  });
  joinToken = inviteToken;
  await tx.query('UPDATE organizations SET branding = ?, whitelist = ? WHERE id = UUID_TO_BIN(?)', [
    JSON.stringify({ appName: 'Acme Tasks', primaryColor: '#4f46e5' }),
    JSON.stringify([
      { id: 'wl_1', name: 'Outlook Mail', identifier: 'com.microsoft.outlook', enabled: true },
      { id: 'wl_2', name: 'WhatsApp Business', identifier: 'com.whatsapp.w4b', enabled: true },
      { id: 'wl_3', name: 'Slack', identifier: 'com.slack', enabled: false },
    ]),
    ORG,
  ]);
  const C = {};
  for (const [key, name, type, prefix, color] of [
    ['hr', 'Human Resources', 'department', 'HR', '#db2777'],
    ['fin', 'Finance', 'department', 'FIN', '#059669'],
    ['ops', 'Operations', 'department', 'OPS', '#2563eb'],
    ['web', 'Website Revamp', 'project', 'WEB', '#7c3aed'],
    ['glx', 'Globex Corp', 'client', 'GLX', '#ea580c'],
  ]) C[key] = await createCategory(tx, ORG, { name, type, prefix, color });

  const hrLead = await createRole(tx, ORG, { code: 'hr_lead', name: 'HR Lead', description: 'Custom role example', baseRole: 'employee', permissions: ['task.create', 'task.assign', 'report.view'], system: false });
  // ---------- Post hierarchy (separate from access roles; each post maps to a default access role) ----------
  const D = await createHierarchy(tx, ORG, [
    { key: 'md', name: 'Managing Director', role: 'admin' },
    { key: 'opsMgr', name: 'Operations Manager', parent: 'md', role: 'manager' },
    { key: 'hrExec', name: 'HR Executive', parent: 'opsMgr', role: 'employee' },
    { key: 'finExec', name: 'Finance Executive', parent: 'opsMgr', role: 'employee' },
    { key: 'opsExec', name: 'Operations Executive', parent: 'opsMgr', role: 'employee' },
    { key: 'headHr', name: 'Head of HR', parent: 'md', role: 'manager' },
    { key: 'hrLead', name: 'HR Lead', parent: 'headHr', roleId: hrLead },
    // Added by Rohit while joining; an admin still has to review it.
    { key: 'procExec', name: 'Procurement Executive', parent: 'opsMgr', status: 'PENDING_REVIEW', createdBy: U.rohit },
  ], roleIds, U.admin);
  await tx.query('UPDATE organization_memberships SET designation_id = UUID_TO_BIN(?) WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [D.md, ORG, U.admin]);

  await addMember(tx, { orgId: ORG, userId: U.mgr, roleId: roleIds.manager, departmentId: C.ops, designationId: D.opsMgr });
  await addMember(tx, { orgId: ORG, userId: U.emp1, roleId: roleIds.employee, departmentId: C.hr, managerId: U.mgr, designationId: D.hrExec });
  await addMember(tx, { orgId: ORG, userId: U.emp2, roleId: roleIds.employee, departmentId: C.fin, managerId: U.mgr, designationId: D.finExec });
  await addMember(tx, { orgId: ORG, userId: U.emp3, roleId: hrLead, departmentId: C.hr, managerId: U.mgr, designationId: D.hrLead });
  await addMember(tx, { orgId: ORG, userId: U.emp4, roleId: roleIds.employee, departmentId: C.ops, managerId: U.mgr, designationId: D.opsExec });
  await addMember(tx, { orgId: ORG, userId: U.emp5, roleId: roleIds.employee, designationId: D.opsExec, active: false });
  // Pending join request: no access until approved (membership inactive, default Employee role recorded).
  await addMember(tx, {
    orgId: ORG, userId: U.rohit, roleId: roleIds.employee, departmentId: C.ops, designationId: D.procExec,
    active: false, approvalStatus: 'PENDING', joinedViaInvite: true,
  });
  await tx.query("UPDATE organization_invites SET uses = 1 WHERE organization_id = UUID_TO_BIN(?) AND revoked_at IS NULL", [ORG]);
  for (const k of ['admin', 'mgr', 'emp1', 'emp2', 'emp3', 'emp4', 'emp5', 'rohit']) await tx.query('UPDATE users SET default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [ORG, U[k]]);
  for (const k of ['admin', 'mgr', 'emp1', 'emp2', 'emp3', 'emp4', 'emp5', 'rohit']) {
    await tx.query('UPDATE organization_memberships SET joined_on = ? WHERE organization_id = UUID_TO_BIN(?) AND user_id = UUID_TO_BIN(?)', [DATES[k][1], ORG, U[k]]);
  }

  for (const [name, members] of [['People Ops', ['emp1', 'emp3']], ['Core Ops', ['emp2', 'emp4']]]) {
    const id = newId();
    await tx.query('INSERT INTO teams (id, organization_id, name) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?)', [id, ORG, name]);
    for (const m of members) await tx.query('INSERT INTO team_members (team_id, user_id) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?))', [id, U[m]]);
  }

  // ---------- Personal workspace ----------
  const { orgId: PORG } = await provisionOrganization(tx, { ownerId: U.ind, accountType: 'individual', name: "Arjun Patil's workspace", timezone: 'Asia/Kolkata', categories: [] });
  C.pers = await createCategory(tx, PORG, { name: 'Personal', type: 'project', prefix: 'PERS', color: '#d97706' });
  C.work = await createCategory(tx, PORG, { name: 'Work', type: 'project', prefix: 'WORK', color: '#0891b2' });
  await tx.query('UPDATE users SET default_organization_id = UUID_TO_BIN(?) WHERE id = UUID_TO_BIN(?)', [PORG, U.ind]);

  // ---------- Tasks ----------
  const seq = {};
  const [cats] = await tx.query('SELECT BIN_TO_UUID(id) id, code FROM task_categories WHERE organization_id IN (UUID_TO_BIN(?), UUID_TO_BIN(?))', [ORG, PORG]);
  const codeOf = Object.fromEntries(cats.map((c) => [c.id, c.code]));
  const P = { high: 'HIGH', medium: 'MEDIUM', low: 'LOW' };
  const S = { pending: 'PENDING', in_progress: 'IN_PROGRESS', completed: 'COMPLETED', overdue: 'OVERDUE' };
  const taskIds = [];

  const log = async (orgId, taskId, type, actor, message, meta, when) => {
    await tx.query(
      `INSERT INTO audit_events (id, organization_id, actor_user_id, entity_type, entity_id, action, after_json, created_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), 'TASK', UUID_TO_BIN(?), ?, ?, ?)`,
      [newId(), orgId, actor, taskId, type.toUpperCase(), JSON.stringify({ message, meta }), when],
    );
  };

  async function build(specs, createdBy, orgId) {
    for (const [i, [title, catKey, priority, dueDays, status, assignees, extra = {}]] of specs.entries()) {
      const id = newId();
      taskIds.push({ id, orgId, assignees, createdBy, title });
      const catId = catKey ? C[catKey] : null;
      let number = null;
      if (catId) {
        seq[catId] = (seq[catId] ?? 0) + 1;
        number = `${codeOf[catId]}-${String(seq[catId]).padStart(4, '0')}`;
      }
      const createdAt = subDays(now, Math.max(3, Math.abs(dueDays) + 4 + (i % 5)));
      const dueAt = at(dueDays, dueDays === 0 ? 17 : 18);
      let completedAt = extra.completedDaysAgo !== undefined ? subDays(now, extra.completedDaysAgo) : null;
      if (status === 'completed' && i % 3 === 0) completedAt = addHours(dueAt, 20);
      const source = i % 4 === 0 ? 'voice' : 'form';
      await tx.query(
        `INSERT INTO tasks (id, organization_id, task_number, category_id, title, description_encrypted, priority, tags, status, owner_user_id, due_at, source,
                            completed_at, carry_forward_count, escalated, version, created_at, updated_at)
         VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, UUID_TO_BIN(?), ?, ?, ?, ?, ?, UUID_TO_BIN(?), ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, orgId, number, catId, title, cipher.encrypt(`${title}. Added by the demo seed.`), P[priority], JSON.stringify(extra.tags ?? []), S[status], U[createdBy], dueAt, source,
          status === 'completed' ? completedAt : null, extra.carry ?? 0, extra.escalated ? 1 : 0, createdAt, subDays(now, i % 3)],
      );
      for (const a of assignees) await tx.query('INSERT INTO task_assignees (task_id, user_id, assigned_by, assigned_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?)', [id, U[a], U[createdBy], createdAt]);
      await log(orgId, id, 'created', U[createdBy], `Task created via ${source}`, undefined, createdAt);
      if (orgId === ORG) await log(orgId, id, 'assigned', U[createdBy], `Assigned`, undefined, createdAt);
      for (let k = 1; k <= (extra.carry ?? 0); k++) await log(orgId, id, 'carried_forward', null, `Carried forward (${k})`, undefined, subDays(now, (extra.carry ?? 0) - k + 1));
      if (i % 6 === 2) await log(orgId, id, 'deadline_changed', U[createdBy], 'Deadline changed', { from: at(dueDays - 2).toISOString(), to: dueAt.toISOString(), reason: 'Waiting on inputs from stakeholder' }, subDays(now, 1));
      if (status === 'completed') await log(orgId, id, 'completed', U[assignees[0]], 'Marked complete', undefined, completedAt);
      if (extra.escalated) await log(orgId, id, 'escalated', null, 'Auto-escalated to manager after 24h overdue', undefined, now);
      if (i % 5 === 1 && status !== 'completed') {
        await tx.query(
          `INSERT INTO task_follow_ups (id, task_id, note, due_at, urgency, status, source, history) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, 'PENDING', ?, '[]')`,
          [newId(), id, i % 2 ? 'Follow up for approval' : 'Check status with stakeholder', at(Math.max(dueDays - 1, 0), 10), P[priority], source === 'voice' ? 'AI' : 'MANUAL'],
        );
      }
    }
  }

  await build([
    ['Finalise Q3 appraisal calendar', 'hr', 'high', 0, 'in_progress', ['emp1'], { tags: ['appraisal', 'review'] }],
    ['Schedule interviews for backend candidates', 'hr', 'high', 1, 'pending', ['emp1', 'emp3'], { tags: ['hiring'] }],
    ['Update leave policy document', 'hr', 'medium', 4, 'pending', ['emp3']],
    ['Onboarding kit for October joiners', 'hr', 'medium', -2, 'overdue', ['emp1'], { carry: 4, tags: ['onboarding'] }],
    ['Reconcile vendor invoices for September', 'fin', 'high', -1, 'overdue', ['emp2'], { carry: 2, escalated: true, tags: ['invoice'] }],
    ['Prepare GST filing summary', 'fin', 'high', 3, 'in_progress', ['emp2']],
    ['Quarterly budget report for leadership', 'fin', 'medium', 6, 'pending', ['emp2', 'mgr'], { tags: ['report', 'budget'] }],
    ['Expense reimbursement batch #42', 'fin', 'low', -6, 'completed', ['emp2'], { completedDaysAgo: 7 }],
    ['Warehouse safety audit', 'ops', 'high', 2, 'pending', ['emp4']],
    ['Renew logistics contract with BlueDart', 'ops', 'medium', 9, 'pending', ['emp4'], { tags: ['contract'] }],
    ['Server maintenance window planning', 'ops', 'low', -3, 'completed', ['emp4'], { completedDaysAgo: 2 }],
    ['Inventory cycle count – Plant 2', 'ops', 'medium', -4, 'overdue', ['emp4'], { carry: 3 }],
    ['Homepage wireframes sign-off', 'web', 'high', 0, 'pending', ['emp1', 'emp4'], { tags: ['design', 'approval'] }],
    ['Migrate blog content to new CMS', 'web', 'medium', 12, 'pending', ['emp3']],
    ['SEO audit of product pages', 'web', 'low', -10, 'completed', ['emp3'], { completedDaysAgo: 11 }],
    ['Globex – send revised proposal', 'glx', 'high', 1, 'in_progress', ['mgr'], { tags: ['client', 'proposal'] }],
    ['Globex – monthly status call', 'glx', 'medium', 5, 'pending', ['mgr', 'emp2'], { tags: ['call', 'client'] }],
    ['Globex – collect pending PO', 'glx', 'medium', -8, 'completed', ['emp2'], { completedDaysAgo: 6 }],
    ['Employee engagement survey rollout', 'hr', 'low', 15, 'pending', ['emp3', 'emp1']],
    ['Close August books', 'fin', 'high', -20, 'completed', ['emp2'], { completedDaysAgo: 22 }],
    ['Fire drill coordination', 'ops', 'medium', -14, 'completed', ['emp4'], { completedDaysAgo: 13 }],
    ['Payroll variance check', 'hr', 'medium', -5, 'completed', ['emp1'], { completedDaysAgo: 4 }],
    ['Accessibility review of checkout', 'web', 'medium', 2, 'in_progress', ['emp3']],
    ['Draft vendor NDA template', 'ops', 'low', 7, 'pending', ['emp4']],
    ['Finalize sprint review deck', 'web', 'high', 0, 'in_progress', ['emp1'], { tags: ['planning'] }],
  ], 'admin', ORG);
  await build([
    ['Renew passport appointment', null, 'low', 10, 'pending', ['emp1']],
    ['Submit annual tax declaration', null, 'medium', 4, 'pending', ['emp1'], { tags: ['tax'] }],
  ], 'emp1', ORG);
  await build([
    ['Review monthly personal budget', null, 'high', 1, 'pending', ['admin'], { tags: ['finance'] }],
    ['Book dental checkup', null, 'medium', 3, 'pending', ['admin'], { tags: ['health'] }],
    ['Renew home broadband plan', null, 'low', 6, 'in_progress', ['admin'], { tags: ['utilities'] }],
    ['Order birthday gift for sister', null, 'medium', -1, 'completed', ['admin'], { completedDaysAgo: 1 }],
  ], 'admin', ORG);
  await build([
    ['Schedule car insurance renewal', null, 'high', 2, 'pending', ['mgr'], { tags: ['insurance'] }],
    ['Pick up dry cleaning', null, 'low', 0, 'pending', ['mgr']],
  ], 'mgr', ORG);
  await build([
    ['Pay electricity bill', 'pers', 'high', 0, 'pending', ['ind'], { tags: ['bill'] }],
    ['Book car service', 'pers', 'low', 5, 'pending', ['ind']],
    ['Prepare slides for Monday review', 'work', 'high', 1, 'in_progress', ['ind'], { tags: ['presentation'] }],
    ['Call bank about GST refund', 'work', 'medium', -1, 'overdue', ['ind'], { carry: 1 }],
    ['Renew gym membership', 'pers', 'low', -3, 'completed', ['ind'], { completedDaysAgo: 3 }],
    ['Send invoice to freelance client', 'work', 'medium', 3, 'pending', ['ind'], { tags: ['invoice', 'client'] }],
    ['Mom’s birthday gift', 'pers', 'medium', 8, 'pending', ['ind']],
    ['Read contract draft from lawyer', 'work', 'medium', -7, 'completed', ['ind'], { completedDaysAgo: 8 }],
    ['Doctor appointment follow-up', null, 'medium', 2, 'pending', ['ind']],
    ['Quarterly tax estimate', 'work', 'high', -12, 'completed', ['ind'], { completedDaysAgo: 10 }],
  ], 'ind', PORG);
  for (const [catId, n] of Object.entries(seq)) await tx.query('UPDATE task_categories SET next_sequence = ? WHERE id = UUID_TO_BIN(?)', [n + 1, catId]);

  // ---------- Extension requests ----------
  const ext = async (idx, by, days, reason, status = 'PENDING') => {
    const t = taskIds[idx];
    const [[row]] = await tx.query('SELECT due_at FROM tasks WHERE id = UUID_TO_BIN(?)', [t.id]);
    await tx.query(
      `INSERT INTO task_extensions (id, task_id, requested_by, current_due_at, requested_due_at, reason_encrypted, status, decided_by, decided_at, decision_note, created_at)
       VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, UUID_TO_BIN(?), ?, ?, ?)`,
      [newId(), t.id, U[by], row.due_at, addDays(row.due_at, days), cipher.encrypt(reason), status, status === 'PENDING' ? null : U.mgr, status === 'PENDING' ? null : now, status === 'PENDING' ? null : 'OK', subDays(now, 1)],
    );
    await log(ORG, t.id, 'extension_requested', U[by], `Requested ${days} more day(s)`, { reason }, subDays(now, 1));
  };
  await ext(3, 'emp1', 3, 'Waiting for laptops from IT before kit can be assembled.');
  await ext(4, 'emp2', 2, 'Two vendors have not shared final invoices yet.');
  await ext(11, 'emp4', 4, 'Plant 2 shutdown for maintenance this week.');
  await ext(5, 'emp2', 5, 'CA requested additional documents.', 'APPROVED');

  // ---------- Expenses (rough book), last 30 days ----------
  const expense = async (orgId, user, daysAgo, amount, category, description, extra = {}) =>
    tx.query(
      `INSERT INTO expenses (id, organization_id, user_id, amount, currency, category, description, spent_on, payment_method, merchant, source, client_id, created_at)
       VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId(), orgId, U[user], amount.toFixed(2), extra.currency ?? 'INR', category, description, addDaysYmd(TODAY, -daysAgo), extra.method ?? null, extra.merchant ?? null,
        extra.source ?? 'text', `seed-${newId()}`, addHours(subDays(now, daysAgo), -2)],
    );
  await expense(PORG, 'ind', 0, 450, 'travel', 'Taxi to the co-working space', { method: 'UPI', source: 'voice' });
  await expense(PORG, 'ind', 2, 1200, 'food', 'Team lunch with freelance client', { merchant: 'Barbeque Nation', method: 'Card' });
  await expense(PORG, 'ind', 6, 2300, 'fuel', 'Petrol for the car', { method: 'UPI' });
  await expense(PORG, 'ind', 12, 999, 'utilities', 'Broadband bill', { merchant: 'Airtel', source: 'form' });
  await expense(PORG, 'ind', 21, 640, 'medical', 'Medicines', { merchant: 'Apollo Pharmacy', method: 'Cash' });
  await expense(ORG, 'emp1', 1, 350, 'travel', 'Auto to the interview venue', { method: 'Cash', source: 'voice' });
  await expense(ORG, 'emp1', 4, 780, 'food', 'Snacks for the onboarding session', { merchant: 'Swiggy', method: 'UPI' });
  await expense(ORG, 'emp1', 15, 1450, 'office', 'Printing of appraisal forms', { source: 'form' });
  await expense(ORG, 'emp2', 0, 2500, 'client', 'Dinner with Globex team', { method: 'Card' });
  await expense(ORG, 'emp2', 9, 20, 'office', 'Spreadsheet add-on subscription', { currency: 'USD', method: 'Card' });
  await expense(ORG, 'emp2', 18, 560, 'travel', 'Cab to the bank', { method: 'UPI' });
  await expense(ORG, 'mgr', 3, 4200, 'travel', 'Train tickets to Pune plant', { merchant: 'IRCTC', method: 'Card' });
  await expense(ORG, 'mgr', 25, 1800, 'client', 'Client lunch at Taj', { method: 'Card' });
  await expense(ORG, 'admin', 7, 3500, 'office', 'Office stationery restock', { merchant: 'Amazon', source: 'form' });
  await expense(ORG, 'emp4', 11, 1650, 'fuel', 'Diesel for the plant vehicle', { method: 'Cash', source: 'voice' });

  // ---------- Notifications ----------
  const n = async (orgId, user, title, body, type, link, hoursAgo) =>
    tx.query('INSERT INTO notifications (id, organization_id, user_id, title, body, type, link, created_at) VALUES (UUID_TO_BIN(?), UUID_TO_BIN(?), UUID_TO_BIN(?), ?, ?, ?, ?, ?)', [newId(), orgId, U[user], title, body, type, link, addHours(now, -hoursAgo)]);
  await n(ORG, 'emp1', 'New task assigned', 'HR-0002 Schedule interviews for backend candidates', 'task_assigned', `/app/tasks/${taskIds[1].id}`, 0);
  await n(ORG, 'emp1', 'Deadline approaching', 'HR-0001 is due today at 5 PM', 'deadline_approaching', `/app/tasks/${taskIds[0].id}`, 2);
  await n(ORG, 'admin', '3 extension requests pending', 'Review requests from Anita, Karan and Vikram', 'extension', '/admin/extensions', 5);
  await n(ORG, 'admin', 'Task escalated', 'FIN-0001 is overdue by more than 24h', 'task_overdue', `/app/tasks/${taskIds[4].id}`, 8);
  await n(PORG, 'ind', 'Follow-up due', 'Prepare slides for Monday review — check status', 'follow_up_due', `/app/tasks/${taskIds[27].id}`, 1);
  await n(ORG, 'admin', 'New join request', 'Rohit Kulkarni wants to join as Procurement Executive', 'system', '/admin/hierarchy?tab=requests', 3);
  await n(ORG, 'mgr', 'Extension requested', 'Anita requested 3 more days on HR-0004', 'extension', '/admin/extensions', 20);
});

console.log(`Seeded demo data. Sign in with admin@acme.test / manager@acme.test / employee@acme.test / individual@demo.test — password ${PASSWORD}`);
console.log('Pending join request: rohit@acme.test (cannot sign in until an admin approves it).');
console.log(`Celebrations: Anita Desai's birthday is today (${TODAY}); Karan Mehta's 3-year work anniversary is on ${addDaysYmd(TODAY, 3)}.`);
console.log(`Join link: ${cfg.corsOrigins[0] ?? 'http://localhost:5173'}/join/${joinToken}`);
await db.close();
