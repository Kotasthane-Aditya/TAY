// In-browser persistence for the mock backend. Mirrors the server-side data model.
import { addDays, addHours, format, setHours, startOfDay, subDays, subHours, subYears } from 'date-fns'
import type {
  ActivityEntry,
  AppNotification,
  Category,
  Designation,
  Expense,
  ExpenseCategory,
  IncomeCategory,
  ExtensionRequest,
  NotificationRule,
  OrgInvite,
  Organization,
  Permission,
  Priority,
  RoleDef,
  SupportTicket,
  Task,
  TaskStatus,
  Team,
  User,
} from '@/types/models'
import { PERMISSIONS } from '@/types/models'

export interface Credential {
  userId: string
  password: string
}

/** Stored post; `level` and `memberCount` are computed when the server responds. */
export type StoredDesignation = Omit<Designation, 'level' | 'memberCount'>

export type StoredInvite = OrgInvite & { orgId: string }

/** A person who opened the join link. `verified` turns true once their email is confirmed (or they used an existing account). */
export interface StoredJoinRequest {
  userId: string
  orgId: string
  requestedAt: string
  verified: boolean
  /** Profile fields of an existing account before it joined, restored if the request is rejected. */
  prior?: Pick<User, 'accountType' | 'role' | 'roleId' | 'permissions' | 'onboarded' | 'orgId' | 'active'>
}

export interface MockDB {
  version: number
  users: User[]
  credentials: Credential[]
  organizations: Organization[]
  designations: StoredDesignation[]
  invites: StoredInvite[]
  joinRequests: StoredJoinRequest[]
  roles: RoleDef[]
  categories: Category[]
  teams: Team[]
  tasks: Task[]
  activity: ActivityEntry[]
  extensions: ExtensionRequest[]
  notifications: AppNotification[]
  rules: NotificationRule[]
  tickets: SupportTicket[]
  /** Accounts entries: expenses AND income (`type`; missing = expense), like the real `expenses` table. */
  expenses: Expense[]
  /** idempotency: clientId -> entry id. Expense keys are `user:clientId`, income keys `income:user:clientId` (per prefix). */
  expenseClientIds: Record<string, string>
  /** "My birthdays & anniversaries" (private to each user). Optional so older stored databases keep working. */
  personalCelebrations?: StoredCelebration[]
  sessions: Record<string, string> // token -> userId
  otps: Record<string, { code: string; userId: string; purpose: 'register' | 'reset'; expiresAt: string; channel?: 'email' | 'sms'; destination?: string }>
  resetTokens: Record<string, string>
  clientIds: Record<string, string> // idempotency: clientId -> taskId
}

export interface StoredCelebration {
  id: string
  userId: string
  kind: 'birthday' | 'anniversary'
  name: string
  month: number
  day: number
  year?: number
  note?: string
  source: 'manual' | 'ai'
  createdAt: string
}

const KEY = 'tm_mock_db_v6'
const DB_VERSION = 6
/** Shared password for every seeded demo account (mock backend only). */
export const DEMO_PASSWORD = 'Demo@1234'

let cache: MockDB | null = null

export function db(): MockDB {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as MockDB
      if (parsed.version === DB_VERSION) return (cache = parsed)
    }
  } catch {
    /* storage unavailable or corrupted: fall through to a fresh seed */
  }
  cache = seed()
  persist()
  try {
    // Drop older mock databases so they don't linger in storage.
    for (let v = 1; v < DB_VERSION; v++) localStorage.removeItem(`tm_mock_db_v${v}`)
  } catch {
    /* ignore */
  }
  return cache
}

export function persist() {
  try {
    if (cache) localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    /* quota or private mode: keep in memory */
  }
}

export function resetDb() {
  cache = seed()
  persist()
}

// ---------------------------------------------------------------------------

const ORG_ID = 'org_acme'
const now = new Date()
const iso = (d: Date) => d.toISOString()
const at = (days: number, hour = 18) => iso(setHours(startOfDay(addDays(now, days)), hour))
/** YYYY-MM-DD whose day/month is `days` from today, `yearsAgo` years back (birthdays & joining dates). */
const md = (days: number, yearsAgo: number) => format(subYears(addDays(now, days), yearsAgo), 'yyyy-MM-dd')
const ymd = (daysAgo: number) => format(subDays(now, daysAgo), 'yyyy-MM-dd')

const ADMIN_PERMS: Permission[] = [...PERMISSIONS]
const MANAGER_PERMS: Permission[] = ['task.create', 'task.assign', 'task.bulk', 'task.view_all', 'extension.approve', 'report.view', 'report.export']
const EMPLOYEE_PERMS: Permission[] = ['task.create']
const INDIVIDUAL_PERMS: Permission[] = ['task.create', 'report.view']

function user(p: Partial<User> & Pick<User, 'id' | 'name' | 'email' | 'role' | 'accountType'>): User {
  return {
    permissions: [],
    active: true,
    onboarded: true,
    language: 'en-IN',
    timezone: 'Asia/Kolkata',
    avatarColor: '#6366f1',
    notificationPrefs: { push: true, email: true, sms: false, dailyDigest: true },
    createdAt: iso(subDays(now, 120)),
    ...p,
  }
}

function seed(): MockDB {
  const roles: RoleDef[] = [
    { id: 'role_admin', orgId: ORG_ID, name: 'Administrator', baseRole: 'admin', permissions: ADMIN_PERMS, system: true, description: 'Full organisation access' },
    { id: 'role_manager', orgId: ORG_ID, name: 'Manager', baseRole: 'manager', permissions: MANAGER_PERMS, system: true, description: 'Assigns work and approves extensions' },
    { id: 'role_employee', orgId: ORG_ID, name: 'Employee', baseRole: 'employee', permissions: EMPLOYEE_PERMS, system: true, description: 'Works on assigned tasks' },
    { id: 'role_hr_lead', orgId: ORG_ID, name: 'HR Lead', baseRole: 'employee', permissions: ['task.create', 'task.assign', 'report.view'], system: false, description: 'Custom role example' },
  ]

  // Acme's post hierarchy. Posts map to access roles; "Procurement Executive" was added by a joiner.
  const designations: StoredDesignation[] = [
    { id: 'des_md', orgId: ORG_ID, name: 'Managing Director', accessRoleId: 'role_admin', status: 'active', sortOrder: 0 },
    { id: 'des_ops_mgr', orgId: ORG_ID, name: 'Operations Manager', parentId: 'des_md', accessRoleId: 'role_manager', status: 'active', sortOrder: 0 },
    { id: 'des_hr_exec', orgId: ORG_ID, name: 'HR Executive', parentId: 'des_ops_mgr', accessRoleId: 'role_employee', status: 'active', sortOrder: 0 },
    { id: 'des_fin_exec', orgId: ORG_ID, name: 'Finance Executive', parentId: 'des_ops_mgr', accessRoleId: 'role_employee', status: 'active', sortOrder: 1 },
    { id: 'des_ops_exec', orgId: ORG_ID, name: 'Operations Executive', parentId: 'des_ops_mgr', accessRoleId: 'role_employee', status: 'active', sortOrder: 2 },
    { id: 'des_head_hr', orgId: ORG_ID, name: 'Head of HR', parentId: 'des_md', accessRoleId: 'role_manager', status: 'active', sortOrder: 1 },
    { id: 'des_hr_lead', orgId: ORG_ID, name: 'HR Lead', parentId: 'des_head_hr', accessRoleId: 'role_hr_lead', status: 'active', sortOrder: 0 },
    { id: 'des_proc_exec', orgId: ORG_ID, name: 'Procurement Executive', parentId: 'des_ops_mgr', accessRoleId: 'role_employee', status: 'pending_review', createdBy: 'u_rohit', sortOrder: 3 },
  ]
  const post = (id: string) => ({ designationId: id, designationName: designations.find((d) => d.id === id)!.name })
  const member = { accountType: 'business' as const, orgId: ORG_ID, membershipStatus: 'active' as const }

  const users: User[] = [
    user({ id: 'u_admin', dateOfBirth: md(45, 42), joinedOn: md(-160, 8), name: 'Priya Sharma', email: 'admin@acme.test', role: 'admin', roleId: 'role_admin', ...member, ...post('des_md'), permissions: ADMIN_PERMS, avatarColor: '#7c3aed', phone: '+91 98200 11111' }),
    user({ id: 'u_mgr', dateOfBirth: md(12, 36), joinedOn: md(25, 5), name: 'Rahul Verma', email: 'manager@acme.test', role: 'manager', roleId: 'role_manager', ...member, ...post('des_ops_mgr'), permissions: MANAGER_PERMS, avatarColor: '#0891b2', departmentId: 'cat_ops', managerId: 'u_admin' }),
    user({ id: 'u_emp1', dateOfBirth: md(0, 29), name: 'Anita Desai', email: 'employee@acme.test', role: 'employee', roleId: 'role_employee', ...member, ...post('des_hr_exec'), permissions: EMPLOYEE_PERMS, avatarColor: '#db2777', departmentId: 'cat_hr', managerId: 'u_mgr' }),
    user({ id: 'u_emp2', joinedOn: md(-40, 1), name: 'Karan Mehta', email: 'karan@acme.test', role: 'employee', roleId: 'role_employee', ...member, ...post('des_fin_exec'), permissions: EMPLOYEE_PERMS, avatarColor: '#059669', departmentId: 'cat_fin', managerId: 'u_mgr' }),
    user({ id: 'u_emp3', dateOfBirth: md(3, 27), joinedOn: md(60, 1), name: 'Sneha Iyer', email: 'sneha@acme.test', role: 'employee', roleId: 'role_hr_lead', ...member, ...post('des_hr_lead'), permissions: ['task.create', 'task.assign', 'report.view'], avatarColor: '#ea580c', departmentId: 'cat_hr', managerId: 'u_mgr' }),
    user({ id: 'u_emp4', dateOfBirth: md(20, 33), joinedOn: md(5, 3), name: 'Vikram Rao', email: 'vikram@acme.test', role: 'employee', roleId: 'role_employee', ...member, ...post('des_ops_exec'), permissions: EMPLOYEE_PERMS, avatarColor: '#2563eb', departmentId: 'cat_ops', managerId: 'u_mgr' }),
    user({ id: 'u_emp5', dateOfBirth: md(1, 30), joinedOn: md(9, 2), name: 'Meera Joshi', email: 'meera@acme.test', role: 'employee', roleId: 'role_employee', ...member, membershipStatus: 'deactivated', ...post('des_ops_exec'), permissions: EMPLOYEE_PERMS, avatarColor: '#65a30d', active: false }),
    // Joined via the link and waiting for approval: no access role or permissions yet.
    user({
      id: 'u_rohit',
      name: 'Rohit Kulkarni',
      email: 'rohit@acme.test',
      phone: '+91 98200 22222',
      role: 'employee',
      ...member,
      membershipStatus: 'pending',
      ...post('des_proc_exec'),
      permissions: [],
      avatarColor: '#0d9488',
      departmentId: 'cat_ops',
      active: false,
      createdAt: iso(subHours(now, 5)),
    }),
    user({ id: 'u_ind', name: 'Arjun Patil', email: 'individual@demo.test', role: 'individual', accountType: 'individual', permissions: INDIVIDUAL_PERMS, avatarColor: '#d97706' }),
  ]

  const invites: StoredInvite[] = [
    {
      orgId: ORG_ID,
      token: 'acme-demo-join',
      enabled: true,
      requiresApproval: true,
      allowNewDesignations: true,
      defaultAccessRoleId: 'role_employee',
      uses: 1,
      createdAt: iso(subDays(now, 30)),
      createdBy: 'u_admin',
    },
  ]
  const joinRequests: StoredJoinRequest[] = [{ userId: 'u_rohit', orgId: ORG_ID, requestedAt: iso(subHours(now, 5)), verified: true }]

  const organizations: Organization[] = [
    {
      id: ORG_ID,
      name: 'Acme Industries',
      currency: 'INR',
      industry: 'Manufacturing',
      size: '51-200',
      branding: { appName: 'Acme Tasks', primaryColor: '#4f46e5' },
      whitelist: [
        { id: 'wl_1', name: 'Outlook Mail', identifier: 'com.microsoft.outlook', enabled: true },
        { id: 'wl_2', name: 'WhatsApp Business', identifier: 'com.whatsapp.w4b', enabled: true },
        { id: 'wl_3', name: 'Slack', identifier: 'com.slack', enabled: false },
      ],
      timezone: 'Asia/Kolkata',
      carryForward: { enabled: true, period: 'daily', agingThreshold: 3 },
      createdAt: iso(subDays(now, 200)),
    },
  ]

  const categories: Category[] = [
    { id: 'cat_hr', orgId: ORG_ID, name: 'Human Resources', type: 'department', prefix: 'HR', nextSequence: 1, color: '#db2777', active: true },
    { id: 'cat_fin', orgId: ORG_ID, name: 'Finance', type: 'department', prefix: 'FIN', nextSequence: 1, color: '#059669', active: true },
    { id: 'cat_ops', orgId: ORG_ID, name: 'Operations', type: 'department', prefix: 'OPS', nextSequence: 1, color: '#2563eb', active: true },
    { id: 'cat_web', orgId: ORG_ID, name: 'Website Revamp', type: 'project', prefix: 'WEB', nextSequence: 1, color: '#7c3aed', active: true },
    { id: 'cat_globex', orgId: ORG_ID, name: 'Globex Corp', type: 'client', prefix: 'GLX', nextSequence: 1, color: '#ea580c', active: true },
    { id: 'cat_pers', ownerId: 'u_ind', name: 'Personal', type: 'project', prefix: 'PERS', nextSequence: 1, color: '#d97706', active: true },
    { id: 'cat_work', ownerId: 'u_ind', name: 'Work', type: 'project', prefix: 'WORK', nextSequence: 1, color: '#0891b2', active: true },
  ]

  const teams: Team[] = [
    { id: 'team_people', orgId: ORG_ID, name: 'People Ops', memberIds: ['u_emp1', 'u_emp3'] },
    { id: 'team_core', orgId: ORG_ID, name: 'Core Ops', memberIds: ['u_emp2', 'u_emp4'] },
  ]

  const tasks: Task[] = []
  const activity: ActivityEntry[] = []
  const extensions: ExtensionRequest[] = []

  const nextNumber = (catId?: string) => {
    const c = categories.find((x) => x.id === catId)
    if (!c) return undefined
    return `${c.prefix}-${String(c.nextSequence++).padStart(4, '0')}`
  }

  type Spec = [title: string, cat: string | undefined, pri: Priority, dueDays: number, status: TaskStatus, assignees: string[], extra?: Partial<Task>]
  const orgSpecs: Spec[] = [
    ['Finalise Q3 appraisal calendar', 'cat_hr', 'high', 0, 'in_progress', ['u_emp1'], { tags: ['appraisal', 'review'] }],
    ['Schedule interviews for backend candidates', 'cat_hr', 'high', 1, 'pending', ['u_emp1', 'u_emp3'], { tags: ['hiring'] }],
    ['Update leave policy document', 'cat_hr', 'medium', 4, 'pending', ['u_emp3']],
    ['Onboarding kit for October joiners', 'cat_hr', 'medium', -2, 'overdue', ['u_emp1'], { carryForwardCount: 4, tags: ['onboarding'] }],
    ['Reconcile vendor invoices for September', 'cat_fin', 'high', -1, 'overdue', ['u_emp2'], { carryForwardCount: 2, escalated: true, tags: ['invoice'] }],
    ['Prepare GST filing summary', 'cat_fin', 'high', 3, 'in_progress', ['u_emp2']],
    ['Quarterly budget report for leadership', 'cat_fin', 'medium', 6, 'pending', ['u_emp2', 'u_mgr'], { tags: ['report', 'budget'] }],
    ['Expense reimbursement batch #42', 'cat_fin', 'low', -6, 'completed', ['u_emp2'], { completedAt: iso(subDays(now, 7)) }],
    ['Warehouse safety audit', 'cat_ops', 'high', 2, 'pending', ['u_emp4']],
    ['Renew logistics contract with BlueDart', 'cat_ops', 'medium', 9, 'pending', ['u_emp4'], { tags: ['contract'] }],
    ['Server maintenance window planning', 'cat_ops', 'low', -3, 'completed', ['u_emp4'], { completedAt: iso(subDays(now, 2)) }],
    ['Inventory cycle count – Plant 2', 'cat_ops', 'medium', -4, 'overdue', ['u_emp4'], { carryForwardCount: 3 }],
    ['Homepage wireframes sign-off', 'cat_web', 'high', 0, 'pending', ['u_emp1', 'u_emp4'], { tags: ['design', 'approval'] }],
    ['Migrate blog content to new CMS', 'cat_web', 'medium', 12, 'pending', ['u_emp3']],
    ['SEO audit of product pages', 'cat_web', 'low', -10, 'completed', ['u_emp3'], { completedAt: iso(subDays(now, 11)) }],
    ['Globex – send revised proposal', 'cat_globex', 'high', 1, 'in_progress', ['u_mgr'], { tags: ['client', 'proposal'] }],
    ['Globex – monthly status call', 'cat_globex', 'medium', 5, 'pending', ['u_mgr', 'u_emp2'], { tags: ['call', 'client'] }],
    ['Globex – collect pending PO', 'cat_globex', 'medium', -8, 'completed', ['u_emp2'], { completedAt: iso(subDays(now, 6)) }],
    ['Employee engagement survey rollout', 'cat_hr', 'low', 15, 'pending', ['u_emp3', 'u_emp1']],
    ['Close August books', 'cat_fin', 'high', -20, 'completed', ['u_emp2'], { completedAt: iso(subDays(now, 22)) }],
    ['Fire drill coordination', 'cat_ops', 'medium', -14, 'completed', ['u_emp4'], { completedAt: iso(subDays(now, 13)) }],
    ['Payroll variance check', 'cat_hr', 'medium', -5, 'completed', ['u_emp1'], { completedAt: iso(subDays(now, 4)) }],
    ['Accessibility review of checkout', 'cat_web', 'medium', 2, 'in_progress', ['u_emp3']],
    ['Draft vendor NDA template', 'cat_ops', 'low', 7, 'pending', ['u_emp4']],
    ['Finalize sprint review deck', 'cat_web', 'high', 0, 'in_progress', ['u_emp1'], { tags: ['planning'] }],
  ]
  const personalSpecs: Spec[] = [
    ['Pay electricity bill', 'cat_pers', 'high', 0, 'pending', ['u_ind'], { tags: ['bill'] }],
    ['Book car service', 'cat_pers', 'low', 5, 'pending', ['u_ind']],
    ['Prepare slides for Monday review', 'cat_work', 'high', 1, 'in_progress', ['u_ind'], { tags: ['presentation'] }],
    ['Call bank about GST refund', 'cat_work', 'medium', -1, 'overdue', ['u_ind'], { carryForwardCount: 1 }],
    ['Renew gym membership', 'cat_pers', 'low', -3, 'completed', ['u_ind'], { completedAt: iso(subDays(now, 3)) }],
    ['Send invoice to freelance client', 'cat_work', 'medium', 3, 'pending', ['u_ind'], { tags: ['invoice', 'client'] }],
    ['Mom’s birthday gift', 'cat_pers', 'medium', 8, 'pending', ['u_ind']],
    ['Read contract draft from lawyer', 'cat_work', 'medium', -7, 'completed', ['u_ind'], { completedAt: iso(subDays(now, 8)) }],
    ['Doctor appointment follow-up', undefined, 'medium', 2, 'pending', ['u_ind']],
    ['Quarterly tax estimate', 'cat_work', 'high', -12, 'completed', ['u_ind'], { completedAt: iso(subDays(now, 10)) }],
  ]

  // Personal tasks for org users (created by me, assigned only to me).
  const empPersonal: Spec[] = [
    ['Renew passport appointment', undefined, 'low', 10, 'pending', ['u_emp1']],
    ['Submit annual tax declaration', undefined, 'medium', 4, 'pending', ['u_emp1'], { tags: ['tax'] }],
  ]
  const adminPersonal: Spec[] = [
    ['Review monthly personal budget', undefined, 'high', 1, 'pending', ['u_admin'], { tags: ['finance'] }],
    ['Book dental checkup', undefined, 'medium', 3, 'pending', ['u_admin'], { tags: ['health'] }],
    ['Renew home broadband plan', undefined, 'low', 6, 'in_progress', ['u_admin'], { tags: ['utilities'] }],
    ['Order birthday gift for sister', undefined, 'medium', -1, 'completed', ['u_admin'], { completedAt: iso(subDays(now, 1)) }],
  ]
  const mgrPersonal: Spec[] = [
    ['Schedule car insurance renewal', undefined, 'high', 2, 'pending', ['u_mgr'], { tags: ['insurance'] }],
    ['Pick up dry cleaning', undefined, 'low', 0, 'pending', ['u_mgr']],
  ]

  const build = (specs: Spec[], createdBy: string, orgId?: string) => {
    specs.forEach(([title, cat, priority, dueDays, status, assigneeIds, extra], i) => {
      const id = `t_${tasks.length + 1}`
      const createdAt = subDays(now, Math.max(3, Math.abs(dueDays) + 4 + (i % 5)))
      const dueAt = at(dueDays, dueDays === 0 ? 17 : 18)
      const t: Task = {
        id,
        number: orgId ? nextNumber(cat) : cat ? nextNumber(cat) : undefined,
        title,
        description: `${title}. Added during seed data generation for the demo workspace.`,
        categoryId: cat,
        tags: [],
        priority,
        status,
        dueAt,
        createdAt: iso(createdAt),
        updatedAt: iso(subDays(now, i % 3)),
        createdBy,
        assigneeIds,
        orgId,
        source: i % 4 === 0 ? 'voice' : 'form',
        carryForwardCount: 0,
        attachments: [],
        version: 1,
        ...extra,
      }
      // Some completed tasks finish late to make on-time rate realistic.
      if (t.status === 'completed' && t.completedAt && i % 3 === 0) t.completedAt = iso(addHours(new Date(dueAt), 20))
      if (i % 5 === 1 && status !== 'completed') {
        t.followUp = {
          id: `fu_${id}`,
          taskId: id,
          note: i % 2 ? 'Follow up for approval' : 'Check status with stakeholder',
          dueAt: at(Math.max(dueDays - 1, 0), 10),
          urgency: priority,
          status: 'pending',
          aiGenerated: t.source === 'voice',
          history: [],
        }
      }
      tasks.push(t)
      activity.push({ id: `a_${id}_1`, taskId: id, type: 'created', actorId: createdBy, at: t.createdAt, message: `Task created via ${t.source}` })
      if (orgId) activity.push({ id: `a_${id}_2`, taskId: id, type: 'assigned', actorId: createdBy, at: t.createdAt, message: 'Assigned', meta: { to: assigneeIds.join(',') } })
      if (t.carryForwardCount) {
        for (let k = 1; k <= t.carryForwardCount; k++)
          activity.push({ id: `a_${id}_cf${k}`, taskId: id, type: 'carried_forward', actorId: 'system', at: iso(subDays(now, t.carryForwardCount - k + 1)), message: `Carried forward (${k})` })
      }
      if (i % 6 === 2) {
        activity.push({ id: `a_${id}_dl`, taskId: id, type: 'deadline_changed', actorId: createdBy, at: iso(subDays(now, 1)), message: 'Deadline changed', meta: { from: at(dueDays - 2), to: dueAt, reason: 'Waiting on inputs from stakeholder' } })
      }
      if (t.status === 'completed') activity.push({ id: `a_${id}_c`, taskId: id, type: 'completed', actorId: assigneeIds[0], at: t.completedAt!, message: 'Marked complete' })
      if (t.escalated) activity.push({ id: `a_${id}_e`, taskId: id, type: 'escalated', actorId: 'system', at: iso(subDays(now, 0)), message: 'Auto-escalated to manager after 24h overdue' })
    })
  }
  build(orgSpecs, 'u_admin', ORG_ID)
  build(personalSpecs, 'u_ind')
  build(empPersonal, 'u_emp1')
  build(adminPersonal, 'u_admin', ORG_ID)
  build(mgrPersonal, 'u_mgr', ORG_ID)

  const ext = (taskIdx: number, by: string, days: number, reason: string, status: ExtensionRequest['status'] = 'pending'): void => {
    const t = tasks[taskIdx]
    extensions.push({
      id: `ext_${extensions.length + 1}`,
      taskId: t.id,
      requestedBy: by,
      currentDueAt: t.dueAt,
      requestedDueAt: iso(addDays(new Date(t.dueAt!), days)),
      reason,
      status,
      createdAt: iso(subDays(now, 1)),
      ...(status !== 'pending' ? { decidedBy: 'u_mgr', decidedAt: iso(now), decisionNote: 'OK' } : {}),
    })
    activity.push({ id: `a_ext_${extensions.length}`, taskId: t.id, type: 'extension_requested', actorId: by, at: iso(subDays(now, 1)), message: `Requested ${days} more day(s)`, meta: { reason } })
  }
  ext(3, 'u_emp1', 3, 'Waiting for laptops from IT before kit can be assembled.')
  ext(4, 'u_emp2', 2, 'Two vendors have not shared final invoices yet.')
  ext(11, 'u_emp4', 4, 'Plant 2 shutdown for maintenance this week.')
  ext(5, 'u_emp2', 5, 'CA requested additional documents.', 'approved')

  const notifications: AppNotification[] = [
    { id: 'n1', userId: 'u_emp1', title: 'New task assigned', body: 'HR-0002 Schedule interviews for backend candidates', type: 'task_assigned', read: false, at: iso(subDays(now, 0)), link: '/app/tasks/t_2' },
    { id: 'n2', userId: 'u_emp1', title: 'Deadline approaching', body: 'HR-0001 is due today at 5 PM', type: 'deadline_approaching', read: false, at: iso(addHours(now, -2)), link: '/app/tasks/t_1' },
    { id: 'n3', userId: 'u_admin', title: '3 extension requests pending', body: 'Review requests from Anita, Karan and Vikram', type: 'extension', read: false, at: iso(addHours(now, -5)), link: '/admin/extensions' },
    { id: 'n4', userId: 'u_admin', title: 'Task escalated', body: 'FIN-0001 is overdue by more than 24h', type: 'task_overdue', read: false, at: iso(addHours(now, -8)), link: '/app/tasks/t_5' },
    { id: 'n5', userId: 'u_ind', title: 'Follow-up due', body: 'Prepare slides for Monday review — check status', type: 'follow_up_due', read: false, at: iso(addHours(now, -1)), link: '/app/tasks/t_27' },
    { id: 'n7', userId: 'u_admin', title: 'New join request', body: 'Rohit Kulkarni wants to join as Procurement Executive (new post)', type: 'system', read: false, at: iso(subHours(now, 5)), link: '/admin/hierarchy?tab=requests' },
    { id: 'n8', userId: 'u_admin', title: 'Birthday today', body: 'Anita Desai celebrates a birthday today. Vikram Rao completes 3 years this week.', type: 'system', read: false, at: iso(subHours(now, 1)), link: '/admin/celebrations' },
    { id: 'n6', userId: 'u_mgr', title: 'Extension requested', body: 'Anita requested 3 more days on HR-0004', type: 'extension', read: false, at: iso(addHours(now, -20)), link: '/admin/extensions' },
  ]

  const rules: NotificationRule[] = [
    { id: 'r1', orgId: ORG_ID, event: 'task_assigned', channels: ['push', 'email'], leadMinutes: 0, enabled: true },
    { id: 'r2', orgId: ORG_ID, event: 'deadline_approaching', channels: ['push', 'email'], leadMinutes: 240, enabled: true },
    { id: 'r3', orgId: ORG_ID, event: 'follow_up_due', channels: ['push'], leadMinutes: 60, enabled: true },
    { id: 'r4', orgId: ORG_ID, event: 'task_overdue', channels: ['push', 'email', 'sms'], leadMinutes: 0, escalateAfterHours: 24, escalateTo: 'manager', enabled: true },
    { id: 'r5', orgId: ORG_ID, event: 'task_updated', channels: ['push'], leadMinutes: 0, enabled: false },
  ]

  // Expenses rough book: [user, daysAgo, amount, category, description, source, merchant?, payment?]
  type ExpSpec = [userId: string, daysAgo: number, amount: number, category: ExpenseCategory, description: string, source: Expense['source'], merchant?: string, payment?: string]
  const expSpecs: ExpSpec[] = [
    ['u_emp1', 0, 450, 'travel', 'Taxi to the client office', 'voice', 'Uber', 'UPI'],
    ['u_emp1', 0, 180, 'food', 'Team coffee', 'text', 'Third Wave Coffee', 'Card'],
    ['u_emp1', 1, 1200, 'client', 'Lunch with Globex procurement team', 'voice', 'Smoke House Deli', 'Card'],
    ['u_emp1', 3, 2500, 'office', 'Printer cartridges', 'form', 'Amazon', 'Card'],
    ['u_emp1', 6, 320, 'travel', 'Auto to the warehouse', 'text', undefined, 'Cash'],
    ['u_emp1', 12, 799, 'utilities', 'Mobile recharge', 'form', 'Airtel', 'UPI'],
    ['u_emp1', 22, 650, 'medical', 'Pharmacy — first-aid kit refill', 'text', 'Apollo Pharmacy', 'UPI'],
    ['u_mgr', 0, 1800, 'fuel', 'Diesel for site visit', 'voice', 'HP Petrol Pump', 'Card'],
    ['u_mgr', 2, 3400, 'travel', 'Train tickets to Pune', 'form', 'IRCTC', 'Card'],
    ['u_mgr', 9, 560, 'food', 'Working dinner', 'text', undefined, 'UPI'],
    ['u_emp2', 1, 150, 'travel', 'Parking at the bank', 'text', undefined, 'Cash'],
    ['u_emp2', 4, 890, 'office', 'Courier of signed invoices', 'form', 'Blue Dart', 'UPI'],
    ['u_admin', 5, 4200, 'client', 'Gift hamper for Globex', 'form', 'FNP', 'Card'],
    ['u_ind', 0, 260, 'food', 'Groceries top-up', 'voice', 'BigBasket', 'UPI'],
    ['u_ind', 2, 1500, 'fuel', 'Petrol', 'text', 'Indian Oil', 'Card'],
    ['u_ind', 8, 999, 'utilities', 'Broadband bill', 'form', 'ACT Fibernet', 'UPI'],
  ]
  const expenses: Expense[] = expSpecs.map(([userId, daysAgo, amount, category, description, source, merchant, paymentMethod], i) => {
    const u = users.find((x) => x.id === userId)!
    const createdAt = iso(setHours(startOfDay(subDays(now, daysAgo)), 9 + (i % 9)))
    return { id: `exp_${i + 1}`, type: 'expense', orgId: u.orgId, userId, amount, currency: 'INR', category, description, spentOn: ymd(daysAgo), merchant, paymentMethod, source, createdAt, ...(i === 4 ? { taskId: 't_9' } : {}), ...(i === 2 ? { ownership: 'personal' as const } : {}) }
  })

  // Income: [user, daysAgo, amount, category, description, source, from?, receivedVia?]
  type IncSpec = [userId: string, daysAgo: number, amount: number, category: IncomeCategory, description: string, source: Expense['source'], from?: string, receivedVia?: string]
  const incSpecs: IncSpec[] = [
    ['u_emp1', 0, 1500, 'refund', 'Travel claim refund', 'form', 'Acme Finance', 'Bank transfer'],
    ['u_emp1', 2, 3200, 'freelance', 'Logo design for a friend', 'text', 'Neha S.', 'UPI'],
    ['u_emp1', 5, 800, 'gift', 'Birthday gift money', 'form', undefined, 'Cash'],
    ['u_emp1', 11, 62000, 'salary', 'Salary for last month', 'form', 'Acme Corp', 'Bank transfer'],
    ['u_emp1', 24, 1250, 'investment', 'Mutual fund dividend', 'text', 'HDFC AMC', 'Bank transfer'],
    ['u_mgr', 0, 15000, 'business', 'Consulting retainer', 'voice', 'Globex India', 'Bank transfer'],
    ['u_mgr', 4, 88000, 'salary', 'Salary for last month', 'form', 'Acme Corp', 'Bank transfer'],
    ['u_mgr', 13, 4200, 'investment', 'Fixed deposit interest', 'text', 'SBI', 'Bank transfer'],
    ['u_emp2', 1, 2100, 'refund', 'Online order refund', 'text', 'Flipkart', 'UPI'],
    ['u_emp2', 6, 54000, 'salary', 'Salary for last month', 'form', 'Acme Corp', 'Bank transfer'],
    ['u_emp2', 18, 3500, 'freelance', 'Weekend data-entry gig', 'form', undefined, 'UPI'],
    ['u_admin', 0, 25000, 'business', 'Client payment — Initech project', 'form', 'Initech', 'Bank transfer'],
    ['u_admin', 3, 120000, 'salary', 'Director’s drawing', 'form', 'Acme Corp', 'Bank transfer'],
    ['u_admin', 15, 7800, 'investment', 'Dividend income', 'text', 'Zerodha', 'Bank transfer'],
    ['u_ind', 0, 4500, 'freelance', 'Website fix for a client', 'voice', 'Ravi Traders', 'UPI'],
    ['u_ind', 1, 700, 'refund', 'Cab fare refund', 'text', 'Uber', 'UPI'],
    ['u_ind', 3, 45000, 'salary', 'Monthly salary', 'form', 'Bright Labs', 'Bank transfer'],
    ['u_ind', 9, 2000, 'gift', 'Diwali gift from family', 'form', undefined, 'UPI'],
    ['u_ind', 20, 12500, 'business', 'Tutoring income', 'text', undefined, 'Cash'],
  ]
  const income: Expense[] = incSpecs.map(([userId, daysAgo, amount, category, description, source, merchant, paymentMethod], i) => {
    const u = users.find((x) => x.id === userId)!
    const createdAt = iso(setHours(startOfDay(subDays(now, daysAgo)), 10 + (i % 8)))
    return { id: `inc_${i + 1}`, type: 'income', orgId: u.orgId, userId, amount, currency: 'INR', category, description, spentOn: ymd(daysAgo), merchant, paymentMethod, source, createdAt }
  })

  return {
    version: DB_VERSION,
    users,
    credentials: users.map((u) => ({ userId: u.id, password: DEMO_PASSWORD })),
    organizations,
    designations,
    invites,
    joinRequests,
    roles,
    categories,
    teams,
    tasks,
    activity,
    extensions,
    notifications,
    rules,
    tickets: [],
    expenses: [...expenses, ...income],
    expenseClientIds: {},
    sessions: {},
    otps: {},
    resetTokens: {},
    clientIds: {},
  }
}
