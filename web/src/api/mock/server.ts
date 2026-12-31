// In-process mock of the backend REST API. Each handler honours the contracts in
// ../contracts.ts, including auth, RBAC, validation errors and version conflicts,
// so the client behaves identically against the real Spring Boot service.
import { classifyLoginIdentifier, maskPhone, phoneKey } from '@/lib/loginIdentifier'
import { addMinutes, differenceInHours, eachDayOfInterval, endOfDay, format, startOfDay, startOfWeek, subDays } from 'date-fns'
import type { HttpMethod, MockHandler } from '../http'
import type * as C from '../contracts'
import type { ActivityEntry, ActivityType, AppNotification, Category, Designation, EntryCategory, EntryType, Expense, OrgInvite, Ownership, Permission, Priority, RoleDef, Task, TaskStatus, User } from '@/types/models'
import { categoriesFor as entryCategoriesFor, isCategoryOf, onlyType } from '@/lib/accounts'
import { db, persist, type StoredCelebration, type StoredDesignation, type StoredInvite, type StoredJoinRequest } from './db'
import { isDirectReport } from '@/lib/reporting'
import { extract, parseCelebrations, parseExpenses, polishTask } from './nlp'
import { env } from '@/config/env'
import { uid } from '@/lib/id'
import { filterByKind, isTaskKind } from '@/lib/taskKind'
import { daysInMonth, MIN_YEAR } from '@/lib/celebrations'

type Ctx = { user: User; query: Record<string, unknown>; body: any; params: Record<string, string> }
type PublicCtx = Omit<Ctx, 'user'> & { user?: User }

class HttpError extends Error {
  status: number
  code: C.ErrorCode
  fields?: Record<string, string>
  current?: unknown
  constructor(status: number, code: C.ErrorCode, message: string, extra?: { fields?: Record<string, string>; current?: unknown }) {
    super(message)
    this.status = status
    this.code = code
    this.fields = extra?.fields
    this.current = extra?.current
  }
}

const fail = (status: number, code: C.ErrorCode, message: string, extra?: { fields?: Record<string, string>; current?: unknown }): never => {
  throw new HttpError(status, code, message, extra)
}
const nowIso = () => new Date().toISOString()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------------------
// Helpers

function can(u: User, p: Permission) {
  return u.permissions.includes(p)
}
function requirePerm(u: User, p: Permission) {
  if (!can(u, p)) fail(403, 'FORBIDDEN', `Missing permission: ${p}`)
}
function requireOrg(u: User) {
  if (!u.orgId) fail(403, 'FORBIDDEN', 'Business account required')
  return u.orgId!
}

function validate(fields: Record<string, string | false | undefined | null>) {
  const errs = Object.fromEntries(Object.entries(fields).filter(([, v]) => !!v)) as Record<string, string>
  if (Object.keys(errs).length) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: errs })
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/


/** Date of birth: optional YYYY-MM-DD, not in the future, plausible age. null/'' clears. */
function dobIssue(v?: string | null) {
  if (v === undefined || v === null || v === '') return undefined
  if (!isValidYmd(v)) return 'Enter a valid date'
  const today = format(new Date(), 'yyyy-MM-dd')
  if (v > today) return 'Date of birth can’t be in the future'
  if (v < '1900-01-01') return 'Enter a valid date'
  return undefined
}
/** Joining date: optional YYYY-MM-DD, not in the future, after the date of birth. */
function joinedIssue(v?: string | null, dob?: string | null) {
  if (v === undefined || v === null || v === '') return undefined
  if (!isValidYmd(v)) return 'Enter a valid date'
  if (isFutureYmd(v)) return 'Joining date can’t be in the future'
  if (dob && isValidYmd(dob) && v <= dob) return 'Joining date must be after the date of birth'
  return undefined
}
function passwordIssue(p?: string) {
  if (!p || p.length < 8) return 'Use at least 8 characters'
  if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/\d/.test(p)) return 'Include upper and lower case letters and a number'
  return undefined
}

function mask(email: string) {
  const [n, d] = email.split('@')
  return `${n.slice(0, 2)}${'•'.repeat(Math.max(n.length - 2, 1))}@${d}`
}

function session(u: User): C.AuthSession {
  const token = uid('tok')
  db().sessions[token] = u.id
  persist()
  return {
    accessToken: token,
    refreshToken: uid('ref'),
    expiresAt: addMinutes(new Date(), 60 * 12).toISOString(),
    user: u,
    organization: db().organizations.find((o) => o.id === u.orgId),
  }
}

/** Server-side automation: overdue detection runs on read. */
function refreshStatus(t: Task) {
  if (t.status !== 'completed' && t.dueAt && new Date(t.dueAt) < new Date() && t.status !== 'overdue') {
    t.status = 'overdue'
  }
  return t
}

function visibleTasks(u: User) {
  return db().tasks.filter((t) => {
    if (t.createdBy === u.id || t.assigneeIds.includes(u.id)) return true
    return !!u.orgId && t.orgId === u.orgId && can(u, 'task.view_all')
  })
}

function getTask(u: User, id: string) {
  const t = db().tasks.find((x) => x.id === id)
  if (!t || !visibleTasks(u).includes(t)) return fail(404, 'NOT_FOUND', 'Task not found')
  return refreshStatus(t)
}

function canEditTask(u: User, t: Task) {
  return t.createdBy === u.id || (t.orgId === u.orgId && can(u, 'task.assign'))
}

function log(taskId: string, type: ActivityType, actorId: string, message: string, meta?: ActivityEntry['meta']) {
  db().activity.push({ id: uid('act'), taskId, type, actorId, at: nowIso(), message, meta })
}

function notify(userIds: string[], n: Omit<AppNotification, 'id' | 'userId' | 'read' | 'at'>) {
  for (const userId of new Set(userIds)) db().notifications.push({ id: uid('ntf'), userId, read: false, at: nowIso(), ...n })
}

function categoriesFor(u: User) {
  return db().categories.filter((c) => (u.orgId ? c.orgId === u.orgId : c.ownerId === u.id))
}

function allocateNumber(cat?: Category, override?: string) {
  if (override) {
    if (db().tasks.some((t) => t.number === override)) fail(409, 'DUPLICATE', `Task number ${override} already exists`, { fields: { numberOverride: 'Already in use' } })
    return override
  }
  if (!cat) return undefined
  return `${cat.prefix}-${String(cat.nextSequence++).padStart(4, '0')}`
}

function checkVersion(t: Task, version: number | undefined) {
  if (version !== undefined && version !== t.version) {
    fail(409, 'VERSION_CONFLICT', 'This task was changed on another device', { current: t })
  }
}

function bump(t: Task) {
  t.version += 1
  t.updatedAt = nowIso()
}

function names(ids: string[]) {
  return ids.map((id) => db().users.find((u) => u.id === id)?.name ?? 'Unknown')
}

function asArray(v: unknown): string[] | undefined {
  if (v === undefined || v === null || v === '') return undefined
  return Array.isArray(v) ? v.map(String) : String(v).split(',')
}

function createTask(u: User, b: C.CreateTaskRequest): Task {
  validate({
    title: !b.title?.trim() && 'Title is required',
    priority: !['high', 'medium', 'low'].includes(b.priority) && 'Choose a priority',
    kind: b.kind !== undefined && !isTaskKind(b.kind) && 'Kind must be individual or organizational',
    dueAt: b.dueAt && isNaN(Date.parse(b.dueAt)) && 'Invalid date',
  })
  // Idempotency: offline retries with the same clientId return the original task.
  const existingId = db().clientIds[b.clientId]
  if (existingId) {
    const existing = db().tasks.find((t) => t.id === existingId)
    if (existing) return existing
  }
  const assignees = b.assigneeIds?.length ? b.assigneeIds : [u.id]
  // People may assign to their own direct reports without the permission.
  if (assignees.some((a) => a !== u.id && !isDirectReport(u, db().users.find((x) => x.id === a) ?? { id: a }))) requirePerm(u, 'task.assign')
  if (b.numberOverride) requirePerm(u, 'task.assign')
  const cat = categoriesFor(u).find((c) => c.id === b.categoryId)
  const id = uid('t')
  const ts = nowIso()
  const t: Task = {
    id,
    number: allocateNumber(cat, b.numberOverride),
    title: b.title.trim(),
    description: b.description,
    categoryId: cat?.id,
    tags: b.tags ?? [],
    priority: b.priority,
    status: 'pending',
    dueAt: b.dueAt,
    reminderAt: b.reminderAt,
    createdAt: ts,
    updatedAt: ts,
    createdBy: u.id,
    assigneeIds: assignees,
    teamId: b.teamId,
    orgId: u.orgId && assignees.some((a) => a !== u.id) ? u.orgId : cat?.orgId,
    source: b.source,
    // Individual accounts store the kind (default individual); business accounts derive it from the assignees.
    kind: u.accountType === 'business' ? undefined : b.kind === 'organizational' ? 'organizational' : 'individual',
    carryForwardCount: 0,
    attachments: [],
    version: 1,
  }
  if (b.followUp) {
    t.followUp = { id: uid('fu'), taskId: id, note: b.followUp.note, dueAt: b.followUp.dueAt, urgency: b.followUp.urgency, aiGenerated: b.followUp.aiGenerated, status: 'pending', history: [] }
  }
  if (b.attachmentIds?.length) t.attachments = uploads.filter((x) => b.attachmentIds!.includes(x.id)).map((x) => ({ ...x, uploadedAt: ts, kind: 'attachment' as const }))
  db().tasks.push(t)
  db().clientIds[b.clientId] = id
  log(id, 'created', u.id, `Task created via ${b.source}${b.extraction ? ` (AI, ${b.extraction.corrections.length} correction(s))` : ''}`)
  if (assignees.some((a) => a !== u.id)) {
    log(id, 'assigned', u.id, `Assigned to ${names(assignees).join(', ')}`)
    notify(assignees.filter((a) => a !== u.id), { title: 'New task assigned', body: `${t.number ?? ''} ${t.title}`.trim(), type: 'task_assigned', link: `/app/tasks/${id}` })
  }
  return t
}

// Uploaded file registry (object URLs live only for the session in mock mode).
const uploads: C.UploadResponse[] = []

// ---------------------------------------------------------------------------
// Stats

function stats(tasks: Task[]): C.ProductivityStats {
  const completed = tasks.filter((t) => t.status === 'completed')
  const onTime = completed.filter((t) => !t.dueAt || (t.completedAt && new Date(t.completedAt) <= new Date(t.dueAt)))
  const days = eachDayOfInterval({ start: subDays(new Date(), 13), end: new Date() })
  return {
    completed: completed.length,
    pending: tasks.filter((t) => t.status === 'pending').length,
    inProgress: tasks.filter((t) => t.status === 'in_progress').length,
    overdue: tasks.filter((t) => t.status === 'overdue').length,
    onTimeRate: completed.length ? Math.round((onTime.length / completed.length) * 100) : 100,
    trend: days.map((d) => {
      const key = format(d, 'yyyy-MM-dd')
      return {
        date: key,
        completed: completed.filter((t) => t.completedAt && format(new Date(t.completedAt), 'yyyy-MM-dd') === key).length,
        created: tasks.filter((t) => format(new Date(t.createdAt), 'yyyy-MM-dd') === key).length,
      }
    }),
  }
}

function turnaroundHours(t: Task) {
  return t.completedAt ? Math.max(differenceInHours(new Date(t.completedAt), new Date(t.createdAt)), 1) : undefined
}

// ---------------------------------------------------------------------------
// Routes

type Handler = (ctx: Ctx) => unknown
type PublicHandler = (ctx: PublicCtx) => unknown
interface Route {
  method: HttpMethod
  pattern: RegExp
  keys: string[]
  handler: Handler | PublicHandler
  public: boolean
}
const routes: Route[] = []

function route(method: HttpMethod, path: string, handler: Handler, isPublic = false) {
  const keys: string[] = []
  const pattern = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$')
  routes.push({ method, pattern, keys, handler, public: isPublic })
}
const pub = (method: HttpMethod, path: string, handler: PublicHandler) => route(method, path, handler as Handler, true)

// ----- Auth -----
pub('POST', '/auth/login', ({ body }) => {
  const b = body as C.LoginRequest
  const id = classifyLoginIdentifier(b?.email ?? b?.phone ?? '')
  validate({
    identifier: id.kind === 'invalid' && (id.reason === 'empty' ? 'Enter your email or phone number' : 'Enter a valid email or phone number'),
    password: !b?.password && 'Password is required',
  })
  // A phone number isn't unique: the account whose password matches is the one signing in.
  const matches = db().users.filter((x) =>
    id.kind === 'email' ? x.email.toLowerCase() === id.email : id.kind === 'phone' && !!x.phone && phoneKey(x.phone) === phoneKey(id.phone),
  )
  const u = matches.find((x) => db().credentials.find((c) => c.userId === x.id)?.password === b.password)
  if (!u) fail(401, 'UNAUTHENTICATED', id.kind === 'phone' ? 'Incorrect phone number or password' : 'Incorrect email or password')
  blockUnapprovedMember(u!)
  if (!u!.active) fail(403, 'FORBIDDEN', 'This account has been deactivated. Contact your administrator.')
  return session(u!)
})

/** People who joined via the link can't sign in until an administrator approves them. */
function blockUnapprovedMember(u: User) {
  const org = orgName(u.orgId)
  if (u.membershipStatus === 'pending') {
    const jr = db().joinRequests.find((r) => r.userId === u.id)
    if (jr && !jr.verified) fail(403, 'FORBIDDEN', 'Please verify your email first. Open your company’s join link again to get a new code.')
    fail(403, 'FORBIDDEN', `Your request to join ${org} is waiting for approval. You’ll be able to sign in once an administrator approves it.`)
  }
  if (u.membershipStatus === 'rejected') fail(403, 'FORBIDDEN', `Your request to join ${org} was declined. Contact your administrator if you think this is a mistake.`)
}

function orgName(orgId?: string) {
  return db().organizations.find((o) => o.id === orgId)?.name ?? 'the organisation'
}

pub('POST', '/auth/register', ({ body }) => {
  const b = body as C.RegisterRequest
  const email = (b?.email ?? '').trim().toLowerCase()
  const phone = (b?.phone ?? '').trim()
  validate({
    name: !b?.name?.trim() && 'Name is required',
    phone: !phone ? 'Phone number is required' : classifyLoginIdentifier(phone).kind !== 'phone' && 'Enter a valid phone number',
    email: !!email && !EMAIL_RE.test(email) && 'Enter a valid email',
    password: passwordIssue(b?.password),
  })
  if (email && db().users.some((u) => u.email.toLowerCase() === email)) fail(409, 'DUPLICATE', 'An account with this email already exists', { fields: { email: 'Already registered' } })
  if (db().users.some((u) => !!u.phone && phoneKey(u.phone) === phoneKey(phone))) fail(409, 'DUPLICATE', 'An account with this phone number already exists', { fields: { phone: 'Already registered' } })
  const u: User = {
    id: uid('u'),
    name: b.name.trim(),
    email, // '' for phone-only accounts, like the real API
    phone,
    accountType: 'individual',
    role: 'individual',
    permissions: ['task.create', 'report.view'],
    active: true, // instant sign-up: no verification step
    onboarded: false,
    language: 'en-IN',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    avatarColor: '#4f46e5',
    notificationPrefs: { push: true, email: true, sms: false, dailyDigest: true },
    createdAt: nowIso(),
  }
  db().users.push(u)
  db().credentials.push({ userId: u.id, password: b.password })
  persist()
  return { kind: 'session', session: session(u) } satisfies C.RegisterResponse
})

function otpFor(u: User, purpose: 'register' | 'reset', channel: 'email' | 'sms' = 'email'): C.OtpChallenge {
  const challengeId = uid('otp')
  const expiresAt = addMinutes(new Date(), 10).toISOString()
  // Mock OTP is always 123456. The real service delivers via email/SMS.
  db().otps[challengeId] = { code: '123456', userId: u.id, purpose, expiresAt, channel }
  persist()
  return { challengeId, channel, destinationMasked: channel === 'sms' ? maskPhone(u.phone ?? '') : mask(u.email), expiresAt }
}

pub('POST', '/auth/otp/verify', ({ body }) => {
  const b = body as C.VerifyOtpRequest
  const ch = db().otps[b?.challengeId]
  if (!ch || new Date(ch.expiresAt) < new Date()) fail(400, 'INVALID_OTP', 'This code has expired. Request a new one.')
  if (ch.code !== b.code) fail(400, 'INVALID_OTP', 'Incorrect code', { fields: { code: 'Incorrect code' } })
  delete db().otps[b.challengeId]
  const u = db().users.find((x) => x.id === ch.userId)!
  if (ch.purpose === 'register') {
    // Registered through a company join link: the request becomes visible to admins now.
    const jr = db().joinRequests.find((r) => r.userId === u.id && !r.verified)
    if (jr) {
      jr.verified = true
      jr.requestedAt = nowIso()
      inviteFor(jr.orgId).uses += 1
      if (u.membershipStatus === 'pending') {
        notifyJoinRequest(u)
        return { kind: 'pending', organizationName: orgName(jr.orgId) } satisfies C.VerifyOtpResponse
      }
      db().joinRequests = db().joinRequests.filter((r) => r !== jr)
    }
    u.active = true
    return { kind: 'session', session: session(u) } satisfies C.VerifyOtpResponse
  }
  const resetToken = uid('rst')
  db().resetTokens[resetToken] = u.id
  return { kind: 'reset', resetToken } satisfies C.VerifyOtpResponse
})

pub('POST', '/auth/otp/resend', ({ body }) => {
  const ch = db().otps[body?.challengeId]
  if (!ch) fail(400, 'INVALID_OTP', 'Challenge not found. Start again.')
  ch.expiresAt = addMinutes(new Date(), 10).toISOString()
  const u = db().users.find((x) => x.id === ch.userId)!
  const channel = ch.channel ?? 'email'
  return { challengeId: body.challengeId, channel, destinationMasked: channel === 'sms' ? maskPhone(u.phone ?? '') : mask(u.email), expiresAt: ch.expiresAt } satisfies C.OtpChallenge
})

pub('POST', '/auth/password/forgot', ({ body }) => {
  const b = body as C.ForgotPasswordRequest
  const id = classifyLoginIdentifier(b?.email ?? b?.phone ?? '')
  const key = b?.email !== undefined ? 'email' : 'phone'
  validate({ [key]: id.kind === 'invalid' && (id.reason === 'empty' ? 'Enter your email or phone number' : 'Enter a valid email or phone number') })
  const u = db().users.find((x) => (id.kind === 'email' ? x.email.toLowerCase() === id.email : id.kind === 'phone' && !!x.phone && phoneKey(x.phone) === phoneKey(id.phone)) && x.active)
  const channel = id.kind === 'phone' ? 'sms' : 'email'
  // Do not reveal whether the account exists: return a challenge either way.
  if (!u) return { challengeId: uid('otp'), channel, destinationMasked: id.kind === 'phone' ? maskPhone(id.phone) : mask(id.kind === 'email' ? id.email : ''), expiresAt: addMinutes(new Date(), 10).toISOString() }
  return otpFor(u, 'reset', channel)
})

pub('POST', '/auth/password/reset', ({ body }) => {
  const b = body as C.ResetPasswordRequest
  const userId = db().resetTokens[b?.resetToken]
  if (!userId) fail(400, 'INVALID_OTP', 'Reset link expired. Start again.')
  validate({ newPassword: passwordIssue(b.newPassword) })
  db().credentials.find((c) => c.userId === userId)!.password = b.newPassword
  delete db().resetTokens[b.resetToken]
  return { ok: true }
})

route('POST', '/auth/logout', () => ({ ok: true }))

// ----- Profile / onboarding -----
route('GET', '/me', ({ user }) => ({ user, organization: db().organizations.find((o) => o.id === user.orgId) }))

route('PATCH', '/me', ({ user, body }) => {
  const b = body as C.UpdateProfileRequest
  validate({ name: b.name !== undefined && !b.name.trim() && 'Name is required', dateOfBirth: dobIssue(b.dateOfBirth) })
  if (b.dateOfBirth !== undefined) user.dateOfBirth = b.dateOfBirth || undefined
  // Whitelist editable fields; never let a client set permissions/role via profile.
  const allowed: (keyof C.UpdateProfileRequest)[] = ['name', 'phone', 'language', 'timezone', 'notificationPrefs']
  for (const k of allowed) if (b[k] !== undefined) (user as any)[k] = b[k]
  return user
})

// Interface-language preference (same contract as the real backend: GET/PUT /user/preferences). Kept per user in memory.
const UI_LANGUAGES = ['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'pa', 'or', 'as', 'ur', 'sa', 'ks', 'kok', 'sd', 'mni', 'br', 'doi', 'sat', 'mai']
const uiLanguageByUser = new Map<string, string>()
route('GET', '/user/preferences', ({ user }) => ({ language: uiLanguageByUser.get(user.id) ?? null }))
route('PUT', '/user/preferences', ({ user, body }) => {
  const code = (body as { language?: unknown } | undefined)?.language
  if (typeof code !== 'string' || !UI_LANGUAGES.includes(code)) fail(422, 'VALIDATION_FAILED', 'Please fix the highlighted fields', { fields: { language: 'Pick a supported language' } })
  uiLanguageByUser.set(user.id, code as string)
  return { language: code }
})

route('POST', '/me/onboarding', ({ user, body }) => {
  const b = body as C.OnboardingRequest
  if (user.onboarded) fail(409, 'DUPLICATE', 'Onboarding already completed')
  user.language = b.language
  user.timezone = b.timezone
  user.onboarded = true
  if (b.accountType === 'business') {
    validate({ 'organization.name': !b.organization?.name?.trim() && 'Organisation name is required' })
    const orgId = uid('org')
    db().organizations.push({
      id: orgId,
      name: b.organization!.name.trim(),
      industry: b.organization!.industry,
      size: b.organization!.size,
      currency: 'INR',
      branding: { appName: `${b.organization!.name.trim()} Tasks`, primaryColor: '#4f46e5' },
      whitelist: [],
      timezone: b.timezone,
      carryForward: { enabled: true, period: 'daily', agingThreshold: 3 },
      createdAt: nowIso(),
    })
    const adminPerms = db().roles.find((r) => r.id === 'role_admin')!.permissions
    const adminRoleId = uid('role')
    db().roles.push(
      { id: adminRoleId, orgId, name: 'Administrator', baseRole: 'admin', permissions: adminPerms, system: true },
      { id: uid('role'), orgId, name: 'Manager', baseRole: 'manager', permissions: db().roles.find((r) => r.id === 'role_manager')!.permissions, system: true },
      { id: uid('role'), orgId, name: 'Employee', baseRole: 'employee', permissions: ['task.create'], system: true },
    )
    Object.assign(user, { accountType: 'business', role: 'admin', roleId: adminRoleId, orgId, permissions: adminPerms, membershipStatus: 'active' })
    // Every organisation gets a join link straight away so the admin can share it.
    inviteFor(orgId, user.id)
    db().categories.push({ id: uid('cat'), orgId, name: 'General', type: 'department', prefix: 'GEN', nextSequence: 1, color: '#4f46e5', active: true })
  } else {
    db().categories.push(
      { id: uid('cat'), ownerId: user.id, name: 'Personal', type: 'project', prefix: 'PERS', nextSequence: 1, color: '#d97706', active: true },
      { id: uid('cat'), ownerId: user.id, name: 'Work', type: 'project', prefix: 'WORK', nextSequence: 1, color: '#0891b2', active: true },
    )
  }
  return { user, organization: db().organizations.find((o) => o.id === user.orgId) }
})

route('GET', '/directory', ({ user }) => {
  // People awaiting approval (or rejected) aren't assignable and don't appear in pickers.
  const list = user.orgId ? db().users.filter((u) => u.orgId === user.orgId && u.membershipStatus !== 'pending' && u.membershipStatus !== 'rejected') : [user]
  return list.map((u) => ({ id: u.id, name: u.name, email: u.email, avatarColor: u.avatarColor, active: u.active, role: u.role, departmentId: u.departmentId, managerId: u.managerId, designationId: u.designationId, designationName: u.designationName, jobRole: u.jobRole, reportsTo: u.reportsTo }))
})

// ----- Tasks -----
route('GET', '/tasks', ({ user, query }) => {
  const q = query as Record<string, any>
  let list = visibleTasks(user).map(refreshStatus)
  if (q.kind !== undefined && !isTaskKind(q.kind)) fail(422, 'VALIDATION_FAILED', 'Unknown task kind', { fields: { kind: 'Must be individual or organizational' } })
  if (q.kind) {
    // `kind` replaces the legacy `scope` (visibleTasks already adds the whole organisation for task.view_all).
    list = filterByKind(list, q.kind, user.id)
  } else {
    const scope = q.scope ?? 'mine'
    if (scope === 'assigned') list = list.filter((t) => t.assigneeIds.includes(user.id))
    else if (scope === 'mine') list = list.filter((t) => t.assigneeIds.includes(user.id) || t.createdBy === user.id)
    else if (scope === 'org') requirePerm(user, 'task.view_all')
  }
  const status = asArray(q.status)
  const priority = asArray(q.priority)
  const cats = asArray(q.categoryId)
  const assignees = asArray(q.assigneeId)
  if (status) list = list.filter((t) => status.includes(t.status))
  if (priority) list = list.filter((t) => priority.includes(t.priority))
  if (cats) list = list.filter((t) => t.categoryId && cats.includes(t.categoryId))
  if (assignees) list = list.filter((t) => t.assigneeIds.some((a) => assignees.includes(a)))
  if (q.tag) list = list.filter((t) => t.tags.includes(String(q.tag)))
  if (q.dueFrom) list = list.filter((t) => t.dueAt && t.dueAt >= String(q.dueFrom))
  if (q.dueTo) list = list.filter((t) => t.dueAt && t.dueAt <= String(q.dueTo))
  if (q.q) {
    const s = String(q.q).toLowerCase()
    list = list.filter((t) => t.title.toLowerCase().includes(s) || t.number?.toLowerCase().includes(s) || t.description?.toLowerCase().includes(s) || t.tags.some((x) => x.includes(s)))
  }
  const prio: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
  const sort = String(q.sort ?? 'dueAt')
  list.sort((a, b) => {
    switch (sort) {
      case '-dueAt':
        return (b.dueAt ?? '').localeCompare(a.dueAt ?? '')
      case 'priority':
        return prio[a.priority] - prio[b.priority]
      case '-updatedAt':
        return b.updatedAt.localeCompare(a.updatedAt)
      case 'createdAt':
        return a.createdAt.localeCompare(b.createdAt)
      default:
        return (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999')
    }
  })
  const page = Number(q.page ?? 1)
  const pageSize = Math.min(Number(q.pageSize ?? 200), 500)
  return { items: list.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: list.length } satisfies C.Page<Task>
})

route('POST', '/tasks', ({ user, body }) => createTask(user, body as C.CreateTaskRequest))

route('GET', '/tasks/:id', ({ user, params }) => {
  const task = getTask(user, params.id)
  return {
    task,
    activity: db().activity.filter((a) => a.taskId === task.id).sort((a, b) => b.at.localeCompare(a.at)),
    extensions: db().extensions.filter((e) => e.taskId === task.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  } satisfies C.TaskDetailResponse
})

route('PATCH', '/tasks/:id', ({ user, params, body }) => {
  const b = body as C.UpdateTaskRequest
  const t = getTask(user, params.id)
  const isAssigneeOnly = !canEditTask(user, t) && t.assigneeIds.includes(user.id)
  if (!canEditTask(user, t) && !isAssigneeOnly) fail(403, 'FORBIDDEN', 'You cannot edit this task')
  // Assignees may only move status; everything else needs edit rights.
  if (isAssigneeOnly && Object.keys(b).some((k) => !['version', 'status'].includes(k))) fail(403, 'FORBIDDEN', 'Only the task owner can change these fields. Request an extension to change the deadline.')
  checkVersion(t, b.version)
  validate({ title: b.title !== undefined && !b.title.trim() && 'Title is required', kind: b.kind !== undefined && !isTaskKind(b.kind) && 'Kind must be individual or organizational' })

  if (b.dueAt !== undefined && b.dueAt !== t.dueAt) {
    log(t.id, 'deadline_changed', user.id, 'Deadline changed', { from: t.dueAt, to: b.dueAt ?? undefined, reason: b.changeReason })
    t.dueAt = b.dueAt ?? undefined
    if (t.status === 'overdue' && t.dueAt && new Date(t.dueAt) > new Date()) t.status = 'pending'
  }
  if (b.status && b.status !== t.status) {
    log(t.id, b.status === 'completed' ? 'completed' : 'status_changed', user.id, `Status: ${t.status} → ${b.status}`, { from: t.status, to: b.status })
    t.status = b.status
    t.completedAt = b.status === 'completed' ? nowIso() : undefined
  }
  if (b.assigneeIds && b.assigneeIds.join() !== t.assigneeIds.join()) {
    requirePerm(user, 'task.assign')
    log(t.id, 'assigned', user.id, `Assignees: ${names(b.assigneeIds).join(', ')}`)
    notify(b.assigneeIds.filter((a) => !t.assigneeIds.includes(a)), { title: 'New task assigned', body: t.title, type: 'task_assigned', link: `/app/tasks/${t.id}` })
    t.assigneeIds = b.assigneeIds
  }
  const simple: (keyof C.UpdateTaskRequest)[] = ['title', 'description', 'tags', 'priority', 'reminderAt']
  const changed = simple.filter((k) => b[k] !== undefined && JSON.stringify(b[k]) !== JSON.stringify((t as any)[k]))
  for (const k of changed) (t as any)[k] = b[k]
  if (b.categoryId !== undefined && b.categoryId !== t.categoryId) {
    t.categoryId = b.categoryId ?? undefined
    changed.push('categoryId' as any)
  }
  if (b.kind !== undefined && user.accountType !== 'business' && b.kind !== (t.kind ?? 'individual')) {
    t.kind = b.kind
    changed.push('kind' as any)
  }
  if (changed.length) log(t.id, 'updated', user.id, `Updated ${changed.join(', ')}`)
  bump(t)
  notify(t.assigneeIds.filter((a) => a !== user.id), { title: 'Task updated', body: t.title, type: 'task_updated', link: `/app/tasks/${t.id}` })
  return t
})

route('DELETE', '/tasks/:id', ({ user, params }) => {
  const t = getTask(user, params.id)
  if (t.createdBy !== user.id && !can(user, 'task.delete_any')) fail(403, 'FORBIDDEN', 'You cannot delete this task')
  db().tasks = db().tasks.filter((x) => x.id !== t.id)
  return { ok: true }
})

route('POST', '/tasks/:id/snooze', ({ user, params, body }) => {
  const b = body as C.SnoozeTaskRequest
  const t = getTask(user, params.id)
  checkVersion(t, b.version)
  validate({ until: (!b.until || new Date(b.until) <= new Date()) && 'Pick a time in the future' })
  if (b.target === 'deadline') {
    // Assigned business tasks cannot have their deadline moved by the assignee: use extension requests.
    if (t.orgId && t.createdBy !== user.id && !can(user, 'task.assign')) fail(403, 'FORBIDDEN', 'Deadline is set by your manager. Request an extension instead.')
    log(t.id, 'deadline_changed', user.id, 'Deadline snoozed', { from: t.dueAt, to: b.until, reason: b.reason })
    t.dueAt = b.until
    if (t.status === 'overdue') t.status = 'pending'
  } else {
    t.snoozedUntil = b.until
    t.reminderAt = b.until
  }
  log(t.id, 'snoozed', user.id, `Snoozed ${b.target} until ${format(new Date(b.until), 'PPp')}`, { reason: b.reason, to: b.until })
  bump(t)
  return t
})

route('POST', '/tasks/:id/complete', ({ user, params, body }) => {
  const b = body as C.CompleteTaskRequest
  const t = getTask(user, params.id)
  checkVersion(t, b.version)
  t.status = 'completed'
  t.completedAt = nowIso()
  t.completionNote = b.note
  const proofs = uploads.filter((x) => b.proofAttachmentIds?.includes(x.id))
  t.attachments.push(...proofs.map((p) => ({ ...p, uploadedAt: nowIso(), kind: 'proof' as const })))
  if (t.followUp?.status === 'pending') t.followUp.status = 'done'
  log(t.id, 'completed', user.id, `Marked complete${proofs.length ? ` with ${proofs.length} proof file(s)` : ''}`, { reason: b.note })
  bump(t)
  if (t.createdBy !== user.id) notify([t.createdBy], { title: 'Task completed', body: `${names([user.id])[0]} completed ${t.number ?? t.title}`, type: 'task_updated', link: `/app/tasks/${t.id}` })
  return t
})

route('POST', '/tasks/:id/assign', ({ user, params, body }) => {
  const b = body as C.AssignTaskRequest
  requirePerm(user, 'task.assign')
  const t = getTask(user, params.id)
  validate({ assigneeIds: !b.assigneeIds?.length && 'Pick at least one person' })
  const verb = b.mode === 'escalate' ? 'Escalated' : b.mode === 'reassign' ? 'Reassigned' : 'Assigned'
  t.assigneeIds = b.assigneeIds
  t.teamId = b.teamId
  if (b.mode === 'escalate') t.escalated = true
  log(t.id, b.mode === 'escalate' ? 'escalated' : 'assigned', user.id, `${verb} to ${names(b.assigneeIds).join(', ')}`, { reason: b.note })
  notify(b.assigneeIds, { title: `Task ${verb.toLowerCase()}`, body: t.title, type: 'task_assigned', link: `/app/tasks/${t.id}` })
  bump(t)
  return t
})

route('POST', '/tasks/:id/comments', ({ user, params, body }) => {
  const t = getTask(user, params.id)
  validate({ message: !body?.message?.trim() && 'Write a comment' })
  log(t.id, 'comment', user.id, body.message.trim())
  return { ok: true }
})

route('POST', '/tasks/:id/attachments', ({ user, params, body }) => {
  const t = getTask(user, params.id)
  const ids: string[] = body?.attachmentIds ?? []
  const files = uploads.filter((u) => ids.includes(u.id))
  t.attachments.push(...files.map((f) => ({ ...f, uploadedAt: nowIso(), kind: 'attachment' as const })))
  log(t.id, 'attachment', user.id, `Attached ${files.map((f) => f.name).join(', ')}`)
  bump(t)
  return t
})

route('PUT', '/tasks/:id/follow-up', ({ user, params, body }) => {
  const t = getTask(user, params.id)
  validate({ note: !body?.note?.trim() && 'Describe the follow-up', dueAt: !body?.dueAt && 'Pick a date' })
  if (t.followUp) {
    t.followUp.history.push({ at: nowIso(), from: t.followUp.dueAt, to: body.dueAt, status: 'rescheduled', by: user.id })
    Object.assign(t.followUp, { note: body.note, dueAt: body.dueAt, urgency: body.urgency ?? t.followUp.urgency, status: 'pending' })
  } else {
    t.followUp = { id: uid('fu'), taskId: t.id, note: body.note, dueAt: body.dueAt, urgency: body.urgency ?? 'medium', status: 'pending', aiGenerated: false, history: [] }
  }
  log(t.id, 'follow_up', user.id, `Follow-up set for ${format(new Date(body.dueAt), 'PPp')}`)
  bump(t)
  return t
})

route('PATCH', '/tasks/:id/follow-up', ({ user, params, body }) => {
  const t = getTask(user, params.id)
  const b = body as C.UpdateFollowUpRequest
  if (!t.followUp) return fail(404, 'NOT_FOUND', 'No follow-up on this task')
  const status = b.dueAt && b.dueAt !== t.followUp.dueAt ? 'rescheduled' : b.status ?? t.followUp.status
  t.followUp.history.push({ at: nowIso(), from: t.followUp.dueAt, to: b.dueAt, status, by: user.id })
  Object.assign(t.followUp, { ...b, status })
  log(t.id, 'follow_up', user.id, `Follow-up ${status}`)
  bump(t)
  return t
})

route('GET', '/follow-ups', ({ user, query }) => {
  const status = asArray(query.status)
  return visibleTasks(user)
    .filter((t) => t.followUp && (t.assigneeIds.includes(user.id) || t.createdBy === user.id || query.scope === 'org'))
    .filter((t) => !status || status.includes(t.followUp!.status))
    .map((t) => ({ ...t.followUp!, taskTitle: t.title, taskNumber: t.number }))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
})

route('POST', '/tasks/bulk', ({ user, body }) => {
  requirePerm(user, 'task.bulk')
  const b = body as C.BulkCreateRequest
  const dir = db().users.filter((u) => u.orgId === user.orgId)
  const cats = categoriesFor(user)
  const results: C.BulkCreateResponse['results'] = []
  for (const r of b.rows) {
    const errors: string[] = []
    if (!r.title?.trim()) errors.push('Title is required')
    const cat = r.category ? cats.find((c) => c.prefix.toLowerCase() === r.category!.toLowerCase() || c.name.toLowerCase() === r.category!.toLowerCase()) : undefined
    if (r.category && !cat) errors.push(`Unknown category "${r.category}"`)
    const priority = (r.priority ?? 'medium').toLowerCase()
    if (!['high', 'medium', 'low'].includes(priority)) errors.push(`Priority must be High, Medium or Low`)
    const due = r.dueDate ? new Date(r.dueDate) : undefined
    if (due && isNaN(+due)) errors.push(`Invalid due date "${r.dueDate}"`)
    const emails = (r.assigneeEmails ?? '').split(/[;,]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
    const assignees = emails.map((e) => dir.find((u) => u.email.toLowerCase() === e))
    emails.forEach((e, i) => {
      if (!assignees[i]) errors.push(`No employee with email ${e}`)
      else if (!assignees[i]!.active) errors.push(`${e} is deactivated`)
    })
    if (errors.length) {
      results.push({ rowNumber: r.rowNumber, ok: false, errors })
      continue
    }
    if (b.dryRun) {
      results.push({ rowNumber: r.rowNumber, ok: true })
      continue
    }
    const t = createTask(user, {
      clientId: uid('bulk'),
      title: r.title,
      description: r.description,
      categoryId: cat?.id,
      priority: priority as Priority,
      dueAt: due ? (r.dueDate!.length <= 10 ? new Date(due.setHours(18, 0, 0, 0)) : due).toISOString() : undefined,
      assigneeIds: assignees.length ? assignees.map((a) => a!.id) : [user.id],
      tags: r.tags?.split(/[;,]/).map((s) => s.trim()).filter(Boolean),
      source: 'bulk',
    })
    results.push({ rowNumber: r.rowNumber, ok: true, taskId: t.id, number: t.number })
  }
  return { created: b.dryRun ? 0 : results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results } satisfies C.BulkCreateResponse
})

// ----- Uploads -----
route('POST', '/uploads', ({ body }) => {
  const file = body?.file as File | undefined
  if (!file) return fail(422, 'VALIDATION_FAILED', 'No file provided')
  if (file.size > 20 * 1024 * 1024) fail(422, 'VALIDATION_FAILED', 'Files must be 20 MB or smaller')
  const rec: C.UploadResponse = { id: uid('file'), name: file.name, size: file.size, mimeType: file.type || 'application/octet-stream', url: URL.createObjectURL(file) }
  uploads.push(rec)
  return rec
})

// ----- Extensions -----
route('GET', '/extensions', ({ user, query }) => {
  const status = asArray(query.status)
  const mine = query.mine === 'true' || query.mine === true
  let list = db().extensions.filter((e) => {
    const t = db().tasks.find((x) => x.id === e.taskId)
    if (!t) return false
    if (mine) return e.requestedBy === user.id
    return can(user, 'extension.approve') && t.orgId === user.orgId
  })
  if (status) list = list.filter((e) => status.includes(e.status))
  return list
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((e) => {
      const t = db().tasks.find((x) => x.id === e.taskId)!
      return { ...e, task: { id: t.id, number: t.number, title: t.title, priority: t.priority, status: refreshStatus(t).status, dueAt: t.dueAt }, requesterName: names([e.requestedBy])[0] }
    })
})

route('POST', '/extensions', ({ user, body }) => {
  const b = body as C.CreateExtensionRequest
  const t = getTask(user, b.taskId)
  validate({
    reason: (!b.reason || b.reason.trim().length < 5) && 'Give a short reason (at least 5 characters)',
    requestedDueAt: (!b.requestedDueAt || (t.dueAt && b.requestedDueAt <= t.dueAt)) && 'Pick a date after the current deadline',
  })
  if (db().extensions.some((e) => e.taskId === t.id && e.status === 'pending')) fail(409, 'DUPLICATE', 'An extension request is already pending for this task')
  const e = { id: uid('ext'), taskId: t.id, requestedBy: user.id, currentDueAt: t.dueAt, requestedDueAt: b.requestedDueAt, reason: b.reason.trim(), status: 'pending' as const, createdAt: nowIso() }
  db().extensions.push(e)
  log(t.id, 'extension_requested', user.id, `Requested extension to ${format(new Date(b.requestedDueAt), 'PP')}`, { reason: b.reason, from: t.dueAt, to: b.requestedDueAt })
  const approvers = db().users.filter((u) => u.orgId === t.orgId && can(u, 'extension.approve')).map((u) => u.id)
  notify(approvers, { title: 'Extension requested', body: `${names([user.id])[0]} requested more time on ${t.number ?? t.title}`, type: 'extension', link: '/admin/extensions' })
  return e
})

route('POST', '/extensions/:id/decision', ({ user, params, body }) => {
  requirePerm(user, 'extension.approve')
  const b = body as C.DecideExtensionRequest
  const e = db().extensions.find((x) => x.id === params.id && db().tasks.find((t) => t.id === x.taskId)?.orgId === user.orgId)
  if (!e) return fail(404, 'NOT_FOUND', 'Request not found')
  if (e.requestedBy === user.id) fail(403, 'FORBIDDEN', 'You cannot approve your own request')
  if (e.status !== 'pending') fail(409, 'DUPLICATE', 'This request was already decided')
  if (b.decision === 'rejected') validate({ note: !b.note?.trim() && 'Explain why the request is rejected' })
  const t = db().tasks.find((x) => x.id === e.taskId)!
  e.status = b.decision
  e.decidedBy = user.id
  e.decidedAt = nowIso()
  e.decisionNote = b.note
  if (b.decision === 'approved') {
    const newDue = b.approvedDueAt ?? e.requestedDueAt
    log(t.id, 'deadline_changed', user.id, 'Deadline extended (approved request)', { from: t.dueAt, to: newDue, reason: e.reason })
    t.dueAt = newDue
    if (t.status === 'overdue') t.status = 'pending'
    bump(t)
  }
  log(t.id, b.decision === 'approved' ? 'extension_approved' : 'extension_rejected', user.id, `Extension ${b.decision}`, { reason: b.note })
  notify([e.requestedBy], { title: `Extension ${b.decision}`, body: `${t.number ?? t.title}${b.note ? ` — ${b.note}` : ''}`, type: 'extension', link: `/app/tasks/${t.id}` })
  return e
})

// ----- AI -----
route('POST', '/ai/transcribe', ({ body }) => {
  // The real service runs speech-to-text on the audio. The mock has no STT: it only echoes a browser-side transcript hint.
  const hint = typeof body?.transcriptHint === 'string' ? body.transcriptHint : ''
  if (!hint) fail(503, 'AI_UNAVAILABLE', 'Speech service unavailable in mock mode. Type or use browser dictation.')
  const requested = typeof body?.language === 'string' && body.language ? body.language : 'auto'
  return {
    transcript: hint,
    language: requested === 'auto' ? '' : requested,
    requestedLanguage: requested,
    transcriptionProvider: 'client',
    processingStatus: 'client_transcript',
    durationMs: Number(body.durationMs ?? 0),
  } satisfies C.TranscribeResponse
})

// Server speech-to-text is never available in demo mode; clients fall back to on-device dictation.
const MOCK_SPEECH_CONSENT: C.SpeechConsent = {
  required: true,
  version: '2026-11-v1',
  status: 'not_granted',
  disclosure: { title: 'Voice transcription', body: 'Speech transcription is not available in demo mode.', bullets: [] },
}

route('GET', '/ai/speech/config', () => {
  return {
    enabled: false,
    reason: 'disabled',
    languages: ['auto', 'en-IN', 'hi-IN', 'mr-IN'],
    limits: { maxDurationSeconds: 120, maxUploadBytes: 10485760 },
    consent: MOCK_SPEECH_CONSENT,
  } satisfies C.SpeechConfig
})

route('PUT', '/ai/speech/consent', ({ body }) => {
  const b = body as { granted?: unknown; version?: unknown }
  validate({ version: b?.version !== MOCK_SPEECH_CONSENT.version && 'Unknown consent version' })
  return { ...MOCK_SPEECH_CONSENT, status: b.granted ? 'granted' : 'withdrawn' } satisfies C.SpeechConsent
})

route('POST', '/ai/extract', ({ user, body }) => {
  const b = body as C.ExtractRequest
  validate({ text: (!b?.text || b.text.trim().length < 3) && 'Say or type a bit more' })
  return extract(b, categoriesFor(user).filter((c) => c.active), currencyFor(user))
})

route('POST', '/ai/polish-task', ({ user, body }) => {
  const b = body as C.PolishTaskRequest
  validate({ title: (!b?.title || b.title.trim().length < 2) && 'Type a title first' })
  return polishTask(b, categoriesFor(user).filter((c) => c.active)) satisfies C.PolishTaskResponse
})

route('POST', '/ai/parse-expense', ({ user, body }) => {
  const b = body as C.ParseExpenseRequest
  validate({ text: (!b?.text || b.text.trim().length < 2) && 'Say or type the expense, e.g. “Spent 450 on a cab”' })
  const expenses = parseExpenses(b.text, new Date(b.referenceTime || nowIso()), currencyFor(user), { requireCue: false })
  return { extractionId: uid('pex'), provider: 'heuristic', expenses } satisfies C.ParseExpenseResponse
})

route('POST', '/ai/parse-celebration', ({ body }) => {
  const b = body as C.ParseCelebrationRequest
  validate({ text: (!b?.text || b.text.trim().length < 2) && 'Say or type the date, e.g. “Remind me on 31 Dec to wish Aditya happy birthday”' })
  const celebrations = parseCelebrations(b.text, new Date(b.referenceTime || nowIso()))
  return { extractionId: uid('pce'), provider: 'heuristic', celebrations } satisfies C.ParseCelebrationResponse
})

/** Demo stand-in for "who is this task for?": words of a person's post, department or team, and names. The real rules are in the backend. */
route('POST', '/ai/suggest-assignees', ({ user, body }) => {
  const b = body as C.SuggestAssigneesRequest
  if (user.accountType !== 'business') fail(403, 'FORBIDDEN', 'Business account required')
  validate({ tasks: !b?.tasks?.length && 'Send at least one task' })
  const others = db().users.filter((u) => u.orgId === user.orgId && u.active && u.id !== user.id && u.membershipStatus !== 'pending' && u.membershipStatus !== 'rejected')
  const under = new Set<string>()
  const walk = (lead: User) => others.filter((p) => !under.has(p.id) && isDirectReport(lead, p)).forEach((p) => (under.add(p.id), can(user, 'task.assign') && walk(p)))
  walk(user)
  const pool = under.size || !can(user, 'task.assign') ? others.filter((p) => under.has(p.id)) : others
  const generic = new Set(['executive', 'manager', 'lead', 'head', 'team', 'developer', 'engineer', 'senior', 'junior', 'and', 'of', 'the', 'managing', 'director', 'human', 'resources', 'core', 'people'])
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const suggestions = b.tasks.map((task): C.AssigneeSuggestion => {
    const text = new Set(words([task.sourceText, task.title, task.description].filter(Boolean).join(' ')))
    const groups = new Set<string>()
    const picked = pool.filter((p) => {
      const cat = db().categories.find((c) => c.id === p.departmentId)
      const teams = db().teams.filter((t) => t.memberIds.includes(p.id)).map((t) => t.name)
      const hit = words([p.designationName, p.jobRole, cat?.name, cat?.prefix, ...teams].filter(Boolean).join(' ')).find((w) => !generic.has(w) && text.has(w))
      const named = text.has(words(p.name)[0] ?? '')
      if (hit) groups.add(hit.length <= 3 ? hit.toUpperCase() : hit[0].toUpperCase() + hit.slice(1))
      else if (named) groups.add(p.name)
      return hit || named
    })
    const together = ['we', 'us', 'let', 'together', 'meeting', 'meet', 'discuss', 'connect', 'me'].some((w) => text.has(w))
    const mode = b.mode ?? (!picked.length ? 'me' : together ? 'me_and_others' : 'others')
    const ids = mode === 'me' ? [] : picked.map((p) => p.id)
    return { key: task.key, mode, assigneeIds: mode === 'others' ? ids : [user.id, ...ids], group: mode === 'me' ? undefined : [...groups].join(', ') || undefined, needsPeople: mode !== 'me' && !ids.length, confidence: 0.8 }
  })
  return { extractionId: uid('aud'), provider: 'heuristic', poolSize: pool.length, suggestions } satisfies C.SuggestAssigneesResponse
})

route('POST', '/ai/feedback', () => ({ ok: true }))

// ----- Dashboards -----
route('GET', '/dashboard/personal', ({ user }) => {
  const mine = visibleTasks(user).map(refreshStatus).filter((t) => t.assigneeIds.includes(user.id) || t.createdBy === user.id)
  const open = mine.filter((t) => t.status !== 'completed')
  const todayStart = startOfDay(new Date()).toISOString()
  const todayEnd = endOfDay(new Date()).toISOString()
  const weekEnd = endOfDay(subDays(new Date(), -7)).toISOString()
  const byDue = (a: Task, b: Task) => (a.dueAt ?? '').localeCompare(b.dueAt ?? '')
  return {
    today: open.filter((t) => t.status !== 'overdue' && t.dueAt && t.dueAt >= todayStart && t.dueAt <= todayEnd).sort(byDue),
    upcoming: open.filter((t) => t.dueAt && t.dueAt > todayEnd && t.dueAt <= weekEnd).sort(byDue),
    overdue: open.filter((t) => t.status === 'overdue').sort(byDue),
    followUps: open.filter((t) => t.followUp && t.followUp.status !== 'done').map((t) => ({ ...t.followUp!, taskTitle: t.title })),
    stats: stats(mine),
  } satisfies C.PersonalDashboardResponse
})

route('GET', '/dashboard/admin', ({ user }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'task.view_all')
  const tasks = db().tasks.filter((t) => t.orgId === orgId).map(refreshStatus)
  const cats = categoriesFor(user)
  const org = db().organizations.find((o) => o.id === orgId)!
  const emps = db().users.filter((u) => u.orgId === orgId && u.active)
  const aging = tasks.filter((t) => t.status !== 'completed' && t.carryForwardCount >= org.carryForward.agingThreshold)
  return {
    totals: {
      total: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      inProgress: tasks.filter((t) => t.status === 'in_progress').length,
      completed: tasks.filter((t) => t.status === 'completed').length,
      overdue: tasks.filter((t) => t.status === 'overdue').length,
      escalated: tasks.filter((t) => t.escalated && t.status !== 'completed').length,
    },
    byCategory: cats.map((c) => ({
      categoryId: c.id,
      name: c.name,
      color: c.color,
      count: tasks.filter((t) => t.categoryId === c.id).length,
      overdue: tasks.filter((t) => t.categoryId === c.id && t.status === 'overdue').length,
    })),
    byPriority: (['high', 'medium', 'low'] as Priority[]).map((p) => ({ priority: p, count: tasks.filter((t) => t.priority === p && t.status !== 'completed').length })),
    workload: emps.map((u) => {
      const s = stats(tasks.filter((t) => t.assigneeIds.includes(u.id)))
      return { userId: u.id, name: u.name, open: s.pending + s.inProgress, overdue: s.overdue, completed: s.completed, onTimeRate: s.onTimeRate }
    }),
    alerts: [
      ...tasks.filter((t) => t.escalated && t.status !== 'completed').map((t) => ({ kind: 'escalated' as const, t, detail: 'Escalated after exceeding overdue threshold' })),
      ...tasks
        .filter((t) => t.status === 'overdue' && !t.escalated)
        .map((t) => ({ kind: 'overdue' as const, t, detail: `Overdue by ${Math.max(1, Math.round(differenceInHours(new Date(), new Date(t.dueAt!)) / 24))} day(s)` })),
      ...aging.map((t) => ({ kind: 'aging' as const, t, detail: `Carried forward ${t.carryForwardCount} times` })),
    ].map(({ kind, t, detail }) => ({ taskId: t.id, number: t.number, title: t.title, kind, detail, assigneeNames: names(t.assigneeIds) })),
    pendingExtensions: db().extensions.filter((e) => e.status === 'pending' && tasks.some((t) => t.id === e.taskId)).length,
    followUps: {
      pending: tasks.filter((t) => t.followUp?.status === 'pending').length,
      done: tasks.filter((t) => t.followUp?.status === 'done').length,
      rescheduled: tasks.filter((t) => t.followUp?.status === 'rescheduled').length,
    },
    carryForward: { tasks: tasks.filter((t) => t.carryForwardCount > 0 && t.status !== 'completed').length, aging: aging.length },
  } satisfies C.AdminDashboardResponse
})

// ----- Reports -----
route('GET', '/reports', ({ user, query }) => {
  requirePerm(user, 'report.view')
  const q = query as Record<string, any>
  const from = startOfDay(new Date(q.from ?? subDays(new Date(), 30)))
  const to = endOfDay(new Date(q.to ?? new Date()))
  const scopeOrg = !!user.orgId && can(user, 'task.view_all')
  let tasks = (scopeOrg ? db().tasks.filter((t) => t.orgId === user.orgId) : visibleTasks(user)).map(refreshStatus)
  tasks = tasks.filter((t) => new Date(t.createdAt) <= to && (!t.completedAt || new Date(t.completedAt) >= from) && (new Date(t.dueAt ?? t.createdAt) >= from || t.status !== 'completed'))
  const cats = asArray(q.categoryId)
  const assignees = asArray(q.assigneeId)
  const pr = asArray(q.priority)
  const st = asArray(q.status)
  if (cats) tasks = tasks.filter((t) => t.categoryId && cats.includes(t.categoryId))
  if (assignees) tasks = tasks.filter((t) => t.assigneeIds.some((a) => assignees.includes(a)))
  if (pr) tasks = tasks.filter((t) => pr.includes(t.priority))
  if (st) tasks = tasks.filter((t) => st.includes(t.status))

  const groupBy = (q.groupBy ?? 'week') as 'day' | 'week' | 'month'
  const keyOf = (d: Date) => (groupBy === 'day' ? format(d, 'dd MMM') : groupBy === 'month' ? format(d, 'MMM yyyy') : `Wk ${format(startOfWeek(d, { weekStartsOn: 1 }), 'dd MMM')}`)
  const periods = Array.from(new Set(eachDayOfInterval({ start: from, end: to }).map(keyOf)))
  const completed = tasks.filter((t) => t.status === 'completed')
  const onTime = completed.filter((t) => !t.dueAt || new Date(t.completedAt!) <= new Date(t.dueAt))
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0)
  const catList = categoriesFor(user)
  const people = scopeOrg ? db().users.filter((u) => u.orgId === user.orgId) : [user]

  return {
    summary: {
      total: tasks.length,
      completed: completed.length,
      completionRate: tasks.length ? Math.round((completed.length / tasks.length) * 100) : 0,
      avgTurnaroundHours: avg(completed.map((t) => turnaroundHours(t)!)),
      overdue: tasks.filter((t) => t.status === 'overdue').length,
      onTimeRate: completed.length ? Math.round((onTime.length / completed.length) * 100) : 0,
    },
    turnaround: periods.map((p) => ({ period: p, avgHours: avg(completed.filter((t) => keyOf(new Date(t.completedAt!)) === p).map((t) => turnaroundHours(t)!)) })),
    overdueTrend: periods.map((p) => ({
      period: p,
      overdue: tasks.filter((t) => t.dueAt && keyOf(new Date(t.dueAt)) === p && (t.status === 'overdue' || (t.completedAt && t.completedAt > t.dueAt))).length,
      completed: completed.filter((t) => keyOf(new Date(t.completedAt!)) === p).length,
      created: tasks.filter((t) => keyOf(new Date(t.createdAt)) === p).length,
    })),
    byEmployee: people
      .map((u) => {
        const mine = tasks.filter((t) => t.assigneeIds.includes(u.id))
        const done = mine.filter((t) => t.status === 'completed')
        const ot = done.filter((t) => !t.dueAt || new Date(t.completedAt!) <= new Date(t.dueAt))
        return {
          userId: u.id,
          name: u.name,
          assigned: mine.length,
          completed: done.length,
          overdue: mine.filter((t) => t.status === 'overdue').length,
          onTimeRate: done.length ? Math.round((ot.length / done.length) * 100) : 0,
          avgTurnaroundHours: avg(done.map((t) => turnaroundHours(t)!)),
        }
      })
      .filter((r) => r.assigned > 0),
    byCategory: catList
      .map((c) => {
        const mine = tasks.filter((t) => t.categoryId === c.id)
        const done = mine.filter((t) => t.status === 'completed').length
        return { categoryId: c.id, name: c.name, assigned: mine.length, completed: done, overdue: mine.filter((t) => t.status === 'overdue').length, completionRate: mine.length ? Math.round((done / mine.length) * 100) : 0 }
      })
      .filter((r) => r.assigned > 0),
    rows: tasks.map((t) => ({
      number: t.number,
      title: t.title,
      category: catList.find((c) => c.id === t.categoryId)?.name,
      assignees: names(t.assigneeIds).join(', '),
      priority: t.priority,
      status: t.status,
      dueAt: t.dueAt,
      completedAt: t.completedAt,
    })),
  } satisfies C.ReportResponse
})

// ----- Organisation -----
route('GET', '/org', ({ user }) => db().organizations.find((o) => o.id === requireOrg(user)))

route('PATCH', '/org', ({ user, body }) => {
  const org = db().organizations.find((o) => o.id === requireOrg(user))!
  const b = body as C.UpdateOrganizationRequest
  if (b.branding || b.whitelist) requirePerm(user, 'branding.manage')
  else requirePerm(user, 'org.manage')
  validate({ name: b.name !== undefined && !b.name.trim() && 'Name is required', 'branding.primaryColor': b.branding?.primaryColor !== undefined && !/^#[0-9a-f]{6}$/i.test(b.branding.primaryColor) && 'Use a hex colour like #4f46e5', currency: b.currency !== undefined && !CURRENCY_CODES.includes(b.currency) && 'Pick a supported currency' })
  if (b.branding) org.branding = { ...org.branding, ...b.branding }
  const { branding: _b, ...rest } = b
  Object.assign(org, rest)
  return org
})

// ----- Categories -----
route('GET', '/categories', ({ user }) => categoriesFor(user))

function upsertCategory(user: User, b: C.UpsertCategoryRequest, existing?: Category) {
  if (user.orgId) requirePerm(user, 'category.manage')
  const prefix = b.prefix?.trim().toUpperCase()
  validate({
    name: !b.name?.trim() && 'Name is required',
    prefix: (!prefix || !/^[A-Z]{2,5}$/.test(prefix)) && 'Prefix must be 2–5 letters',
  })
  if (categoriesFor(user).some((c) => c.prefix === prefix && c.id !== existing?.id)) fail(409, 'DUPLICATE', `Prefix ${prefix} is already used`, { fields: { prefix: 'Already used' } })
  if (existing) {
    Object.assign(existing, { name: b.name.trim(), type: b.type, prefix, color: b.color, active: b.active ?? existing.active })
    if (b.nextSequence) existing.nextSequence = b.nextSequence
    return existing
  }
  const c: Category = { id: uid('cat'), orgId: user.orgId, ownerId: user.orgId ? undefined : user.id, name: b.name.trim(), type: b.type, prefix: prefix!, nextSequence: b.nextSequence ?? 1, color: b.color, active: b.active ?? true }
  db().categories.push(c)
  return c
}
route('POST', '/categories', ({ user, body }) => upsertCategory(user, body))
route('PATCH', '/categories/:id', ({ user, params, body }) => {
  const c = categoriesFor(user).find((x) => x.id === params.id)
  if (!c) return fail(404, 'NOT_FOUND', 'Category not found')
  return upsertCategory(user, { ...c, ...body }, c)
})
route('DELETE', '/categories/:id', ({ user, params }) => {
  if (user.orgId) requirePerm(user, 'category.manage')
  if (db().tasks.some((t) => t.categoryId === params.id)) fail(409, 'DUPLICATE', 'Category has tasks. Deactivate it instead.')
  db().categories = db().categories.filter((c) => c.id !== params.id)
  return { ok: true }
})

// ----- Employees -----
route('GET', '/employees', ({ user }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  // Joiners who haven't confirmed their email yet aren't shown.
  return db().users.filter((u) => u.orgId === orgId && !db().joinRequests.some((r) => r.userId === u.id && !r.verified))
})

route('POST', '/employees', ({ user, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  const b = body as C.InviteEmployeeRequest
  validate({ name: !b.name?.trim() && 'Name is required', email: !EMAIL_RE.test(b.email ?? '') && 'Enter a valid email', roleId: !b.roleId && 'Pick a role', dateOfBirth: dobIssue(b.dateOfBirth), joinedOn: joinedIssue(b.joinedOn, b.dateOfBirth) })
  if (db().users.some((u) => u.email.toLowerCase() === b.email.toLowerCase())) fail(409, 'DUPLICATE', 'A user with this email already exists', { fields: { email: 'Already exists' } })
  const role = db().roles.find((r) => r.id === b.roleId && r.orgId === orgId)
  if (!role) return fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { roleId: 'Unknown role' } })
  const des = b.designationId ? designationIn(orgId, b.designationId, 'designationId') : undefined
  const u: User = {
    designationId: des?.id,
    designationName: des?.name,
    membershipStatus: 'active',
    dateOfBirth: b.dateOfBirth || undefined,
    joinedOn: b.joinedOn || undefined,
    id: uid('u'),
    name: b.name.trim(),
    email: b.email.trim().toLowerCase(),
    phone: b.phone,
    accountType: 'business',
    role: role.baseRole,
    roleId: role.id,
    permissions: role.permissions,
    orgId,
    departmentId: b.departmentId,
    managerId: b.managerId,
    active: true,
    onboarded: true,
    language: 'en-IN',
    timezone: 'Asia/Kolkata',
    avatarColor: ['#db2777', '#059669', '#2563eb', '#ea580c', '#7c3aed'][db().users.length % 5],
    notificationPrefs: { push: true, email: true, sms: false, dailyDigest: true },
    createdAt: nowIso(),
  }
  db().users.push(u)
  // Mock: invited employees sign in with the demo password; real API emails an invite link.
  db().credentials.push({ userId: u.id, password: 'Demo@1234' })
  return u
})

route('PATCH', '/employees/:id', ({ user, params, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  const u = db().users.find((x) => x.id === params.id && x.orgId === orgId)
  if (!u) return fail(404, 'NOT_FOUND', 'Employee not found')
  const b = body as C.UpdateEmployeeRequest
  if (u.id === user.id && b.active === false) fail(422, 'VALIDATION_FAILED', 'You cannot deactivate yourself')
  validate({ dateOfBirth: dobIssue(b.dateOfBirth), joinedOn: joinedIssue(b.joinedOn, b.dateOfBirth === undefined ? u.dateOfBirth : b.dateOfBirth) })
  if (b.dateOfBirth !== undefined) u.dateOfBirth = b.dateOfBirth || undefined
  if (b.joinedOn !== undefined) u.joinedOn = b.joinedOn || undefined
  if ((u.membershipStatus === 'pending' || u.membershipStatus === 'rejected') && (b.active !== undefined || b.roleId)) {
    fail(422, 'VALIDATION_FAILED', 'Approve or reject this join request first (Hierarchy & join link → Join requests).')
  }
  if (b.designationId !== undefined) setDesignation(u, b.designationId ? designationIn(orgId, b.designationId, 'designationId') : undefined)
  if (b.active !== undefined) u.membershipStatus = b.active ? 'active' : 'deactivated'
  if (b.roleId) {
    const role = db().roles.find((r) => r.id === b.roleId && r.orgId === orgId)
    if (!role) return fail(422, 'VALIDATION_FAILED', 'Unknown role')
    Object.assign(u, { roleId: role.id, role: role.baseRole, permissions: role.permissions })
  }
  for (const k of ['name', 'phone', 'active'] as const) if (b[k] !== undefined) (u as any)[k] = b[k]
  if (b.departmentId !== undefined) u.departmentId = b.departmentId ?? undefined
  if (b.managerId !== undefined) u.managerId = b.managerId ?? undefined
  return u
})

// ----- Roles -----
route('GET', '/roles', ({ user }) => db().roles.filter((r) => r.orgId === requireOrg(user)))
route('POST', '/roles', ({ user, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'role.manage')
  const b = body as C.UpsertRoleRequest
  validate({ name: !b.name?.trim() && 'Name is required', permissions: !b.permissions?.length && 'Grant at least one permission' })
  const r = { id: uid('role'), orgId, name: b.name.trim(), description: b.description, baseRole: b.baseRole, permissions: b.permissions, system: false }
  db().roles.push(r)
  return r
})
route('PATCH', '/roles/:id', ({ user, params, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'role.manage')
  const r = db().roles.find((x) => x.id === params.id && x.orgId === orgId)
  if (!r) return fail(404, 'NOT_FOUND', 'Role not found')
  if (r.system && r.baseRole === 'admin') fail(422, 'VALIDATION_FAILED', 'The Administrator role cannot be edited')
  const rb = body as Partial<C.UpsertRoleRequest>
  for (const k of ['name', 'description', 'baseRole', 'permissions'] as const) if (rb[k] !== undefined) (r as any)[k] = rb[k]
  // Propagate permission changes to members immediately (dynamic RBAC).
  db().users.filter((u) => u.roleId === r.id).forEach((u) => Object.assign(u, { permissions: r.permissions, role: r.baseRole }))
  return r
})
route('DELETE', '/roles/:id', ({ user, params }) => {
  requirePerm(user, 'role.manage')
  const r = db().roles.find((x) => x.id === params.id)
  if (r?.system) fail(422, 'VALIDATION_FAILED', 'System roles cannot be deleted')
  if (db().users.some((u) => u.roleId === params.id)) fail(409, 'DUPLICATE', 'Reassign members before deleting this role')
  db().roles = db().roles.filter((x) => x.id !== params.id)
  return { ok: true }
})

// ----- Teams -----
route('GET', '/teams', ({ user }) => db().teams.filter((t) => t.orgId === requireOrg(user)))
route('POST', '/teams', ({ user, body }) => {
  requirePerm(user, 'employee.manage')
  validate({ name: !body?.name?.trim() && 'Name is required' })
  const t = { id: uid('team'), orgId: requireOrg(user), name: body.name.trim(), memberIds: body.memberIds ?? [] }
  db().teams.push(t)
  return t
})
route('PATCH', '/teams/:id', ({ user, params, body }) => {
  requirePerm(user, 'employee.manage')
  const t = db().teams.find((x) => x.id === params.id && x.orgId === user.orgId)
  if (!t) return fail(404, 'NOT_FOUND', 'Team not found')
  if (body?.name !== undefined) t.name = String(body.name).trim()
  if (Array.isArray(body?.memberIds)) t.memberIds = body.memberIds
  return t
})
route('DELETE', '/teams/:id', ({ user, params }) => {
  requirePerm(user, 'employee.manage')
  db().teams = db().teams.filter((x) => x.id !== params.id)
  return { ok: true }
})

// ----- Organisation hierarchy (posts) -----

const HIERARCHY_PERMS: Permission[] = ['role.manage', 'employee.manage']
/** Roles holding any of these can't be the join link default (auto-admitted people must not become admins). */
const ADMIN_LIKE: Permission[] = ['employee.manage', 'role.manage', 'org.manage']

function requireAnyPerm(u: User, perms: Permission[]) {
  if (!perms.some((p) => can(u, p))) fail(403, 'FORBIDDEN', `Missing permission: ${perms.join(' or ')}`)
}

function orgDesignations(orgId: string) {
  return db().designations.filter((d) => d.orgId === orgId)
}

function levelOf(d: StoredDesignation, list: StoredDesignation[]) {
  let level = 0
  const seen = new Set([d.id])
  let parentId = d.parentId
  while (parentId) {
    const p = list.find((x) => x.id === parentId)
    if (!p || seen.has(p.id)) break
    seen.add(p.id)
    level++
    parentId = p.parentId
  }
  return level
}

function descendantIds(list: StoredDesignation[], id: string) {
  const out = new Set<string>()
  const walk = (pid: string) =>
    list.filter((d) => d.parentId === pid && !out.has(d.id)).forEach((d) => {
      out.add(d.id)
      walk(d.id)
    })
  walk(id)
  return out
}

/** Depth-first order: parents before children, siblings by sortOrder then name. */
function treeOrder<T extends Pick<StoredDesignation, 'id' | 'parentId' | 'name' | 'sortOrder'>>(list: T[]): T[] {
  const ids = new Set(list.map((d) => d.id))
  const byOrder = (a: T, b: T) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
  const out: T[] = []
  const seen = new Set<string>()
  const visit = (d: T) => {
    if (seen.has(d.id)) return
    seen.add(d.id)
    out.push(d)
    list.filter((c) => c.parentId === d.id).sort(byOrder).forEach(visit)
  }
  list.filter((d) => !d.parentId || !ids.has(d.parentId)).sort(byOrder).forEach(visit)
  list.filter((d) => !seen.has(d.id)).forEach(visit) // cycles (shouldn't happen) still get listed
  return out
}

function membersOf(designationId: string) {
  return db().users.filter((u) => u.designationId === designationId && u.membershipStatus !== 'rejected' && !db().joinRequests.some((r) => r.userId === u.id && !r.verified))
}

function toDesignation(d: StoredDesignation): Designation {
  return { ...d, level: levelOf(d, orgDesignations(d.orgId)), memberCount: membersOf(d.id).length }
}

function designationIn(orgId: string, id: string, field: string) {
  const d = orgDesignations(orgId).find((x) => x.id === id)
  if (!d) return fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { [field]: 'Pick a post from the hierarchy' } })
  return d
}

function setDesignation(u: User, d?: StoredDesignation) {
  u.designationId = d?.id
  u.designationName = d?.name
}

function applyRole(u: User, role: RoleDef) {
  Object.assign(u, { roleId: role.id, role: role.baseRole, permissions: role.permissions })
}

function roleIn(orgId: string, id: string, field: string) {
  const r = db().roles.find((x) => x.id === id && x.orgId === orgId)
  if (!r) return fail(422, 'VALIDATION_FAILED', 'Unknown role', { fields: { [field]: 'Pick an access role' } })
  return r
}

function checkDesignationInput(orgId: string, b: Partial<C.UpsertDesignationRequest>, existing?: StoredDesignation) {
  const list = orgDesignations(orgId)
  if (b.name !== undefined) {
    const name = b.name.trim()
    validate({ name: (!name && 'Name is required') || (name.length > 80 && 'Keep it under 80 characters') })
    if (list.some((d) => d.id !== existing?.id && d.name.toLowerCase() === name.toLowerCase())) fail(409, 'DUPLICATE', `A post called “${name}” already exists`, { fields: { name: 'Already exists' } })
  }
  if (b.parentId) {
    if (!list.some((d) => d.id === b.parentId)) fail(422, 'VALIDATION_FAILED', 'Unknown parent post', { fields: { parentId: 'Pick a post from the hierarchy' } })
    if (existing && (b.parentId === existing.id || descendantIds(list, existing.id).has(b.parentId))) {
      fail(422, 'VALIDATION_FAILED', 'A post can’t report to itself or to one of its sub-posts', { fields: { parentId: 'Pick a post outside this branch' } })
    }
  }
  if (b.accessRoleId) roleIn(orgId, b.accessRoleId, 'accessRoleId')
}

route('GET', '/designations', ({ user }) => treeOrder(orgDesignations(requireOrg(user))).map(toDesignation))

route('POST', '/designations', ({ user, body }) => {
  const orgId = requireOrg(user)
  requireAnyPerm(user, HIERARCHY_PERMS)
  const b = body as C.UpsertDesignationRequest
  checkDesignationInput(orgId, { ...b, name: b?.name ?? '' })
  const siblings = orgDesignations(orgId).filter((d) => (d.parentId ?? null) === (b.parentId ?? null))
  const d: StoredDesignation = {
    id: uid('des'),
    orgId,
    name: b.name.trim(),
    parentId: b.parentId ?? undefined,
    accessRoleId: b.accessRoleId ?? undefined,
    status: 'active',
    createdBy: user.id,
    sortOrder: b.sortOrder ?? siblings.length,
  }
  db().designations.push(d)
  return toDesignation(d)
})

route('PATCH', '/designations/:id', ({ user, params, body }) => {
  const orgId = requireOrg(user)
  requireAnyPerm(user, HIERARCHY_PERMS)
  const d = orgDesignations(orgId).find((x) => x.id === params.id)
  if (!d) return fail(404, 'NOT_FOUND', 'Post not found')
  const b = body as C.UpdateDesignationRequest
  checkDesignationInput(orgId, b, d)
  if (b.name !== undefined) {
    d.name = b.name.trim()
    db().users.filter((u) => u.designationId === d.id).forEach((u) => (u.designationName = d.name))
  }
  if (b.parentId !== undefined) d.parentId = b.parentId ?? undefined
  if (b.accessRoleId !== undefined) d.accessRoleId = b.accessRoleId ?? undefined
  if (b.sortOrder !== undefined) d.sortOrder = Number(b.sortOrder) || 0
  if (b.status === 'active') d.status = 'active'
  return toDesignation(d)
})

route('DELETE', '/designations/:id', ({ user, params }) => {
  const orgId = requireOrg(user)
  requireAnyPerm(user, HIERARCHY_PERMS)
  const d = orgDesignations(orgId).find((x) => x.id === params.id)
  if (!d) return fail(404, 'NOT_FOUND', 'Post not found')
  const n = membersOf(d.id).length
  if (n) fail(409, 'DUPLICATE', `${n} ${n === 1 ? 'person holds' : 'people hold'} this post. Merge it into another post instead.`)
  // Sub-posts move up one level.
  orgDesignations(orgId).filter((x) => x.parentId === d.id).forEach((x) => (x.parentId = d.parentId))
  db().users.filter((u) => u.designationId === d.id).forEach((u) => setDesignation(u, undefined))
  db().designations = db().designations.filter((x) => x.id !== d.id)
  return { ok: true }
})

route('POST', '/designations/:id/merge', ({ user, params, body }) => {
  const orgId = requireOrg(user)
  requireAnyPerm(user, HIERARCHY_PERMS)
  const list = orgDesignations(orgId)
  const source = list.find((x) => x.id === params.id)
  if (!source) return fail(404, 'NOT_FOUND', 'Post not found')
  const b = body as C.MergeDesignationRequest
  const target = list.find((x) => x.id === b?.targetId)
  if (!target || target.id === source.id) return fail(422, 'VALIDATION_FAILED', 'Pick a different post to merge into', { fields: { targetId: 'Pick a different post' } })
  const targetInBranch = descendantIds(list, source.id).has(target.id)
  list
    .filter((x) => x.parentId === source.id)
    .forEach((x) => (x.parentId = x.id === target.id || targetInBranch ? source.parentId : target.id))
  db().users.filter((u) => u.designationId === source.id).forEach((u) => setDesignation(u, target))
  db().designations = db().designations.filter((x) => x.id !== source.id)
  return { ok: true }
})

// ----- Join link -----

function newJoinToken() {
  const raw = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() + crypto.randomUUID() : Math.random().toString(36).repeat(3)
  return raw.replace(/[^a-z0-9]/gi, '').slice(0, 22)
}

/** The org's join link, created on first use (orgs made before this feature, or by onboarding). */
function inviteFor(orgId: string, createdBy?: string): StoredInvite {
  let inv = db().invites.find((i) => i.orgId === orgId)
  if (!inv) {
    const roles = db().roles.filter((r) => r.orgId === orgId)
    const def = roles.find((r) => r.system && r.baseRole === 'employee') ?? roles.find((r) => !r.permissions.some((p) => ADMIN_LIKE.includes(p)))
    inv = { orgId, token: newJoinToken(), enabled: true, requiresApproval: true, allowNewDesignations: true, defaultAccessRoleId: def?.id ?? '', uses: 0, createdAt: nowIso(), createdBy }
    db().invites.push(inv)
  }
  return inv
}

const inviteOut = ({ orgId: _o, ...i }: StoredInvite): OrgInvite => i

function openInvite(token: string) {
  const inv = db().invites.find((i) => i.token === token)
  const org = inv && db().organizations.find((o) => o.id === inv.orgId)
  if (!inv || !inv.enabled || !org) return fail(404, 'NOT_FOUND', 'This join link is invalid or has been turned off. Ask your administrator for a new one.')
  return { inv, org }
}

function notifyJoinRequest(u: User) {
  const admins = db().users.filter((x) => x.orgId === u.orgId && x.active && can(x, 'employee.manage')).map((x) => x.id)
  const post = u.designationName ? ` as ${u.designationName}` : ''
  notify(admins, { title: 'New join request', body: `${u.name} wants to join${post}`, type: 'system', link: '/admin/hierarchy?tab=requests' })
}

pub('GET', '/join/:token', ({ params }) => {
  const { inv, org } = openInvite(params.token)
  const active = orgDesignations(org.id).filter((d) => d.status === 'active')
  const ids = new Set(active.map((d) => d.id))
  return {
    organization: { name: org.name, appName: org.branding.appName, primaryColor: org.branding.primaryColor, logoDataUrl: org.branding.logoDataUrl },
    designations: treeOrder(active).map((d) => ({ id: d.id, name: d.name, parentId: d.parentId && ids.has(d.parentId) ? d.parentId : undefined, level: levelOf(d, active) })),
    departments: db().categories.filter((c) => c.orgId === org.id && c.type === 'department' && c.active).map((c) => ({ id: c.id, name: c.name })),
    requiresApproval: inv.requiresApproval,
    allowNewDesignations: inv.allowNewDesignations,
  } satisfies C.JoinInfoResponse
})

pub('POST', '/join/:token', ({ user: sessionUser, params, body }) => {
  const { inv, org } = openInvite(params.token)
  const b = (body ?? {}) as C.JoinRequest
  const caller = sessionUser?.active ? sessionUser : undefined
  const list = orgDesignations(org.id)
  const activePosts = list.filter((d) => d.status === 'active')

  validate({
    designationId: !b.designationId && !b.newDesignation && 'Choose your post',
    'newDesignation.name': !!b.newDesignation && !b.newDesignation.name?.trim() && 'Enter the name of your post',
  })
  if (b.designationId && b.newDesignation) fail(422, 'VALIDATION_FAILED', 'Pick a post from the list or add a new one, not both', { fields: { designationId: 'Pick one option' } })
  if (b.designationId && !activePosts.some((d) => d.id === b.designationId)) fail(422, 'VALIDATION_FAILED', 'That post is no longer available', { fields: { designationId: 'Pick a post from the list' } })
  if (b.newDesignation && !inv.allowNewDesignations) fail(422, 'VALIDATION_FAILED', 'New posts can’t be added with this link', { fields: { 'newDesignation.name': 'Pick a post from the list' } })
  if (b.newDesignation?.parentId && !activePosts.some((d) => d.id === b.newDesignation!.parentId)) fail(422, 'VALIDATION_FAILED', 'Unknown post', { fields: { 'newDesignation.parentId': 'Pick a post from the list' } })
  if (b.departmentId && !db().categories.some((c) => c.id === b.departmentId && c.orgId === org.id && c.type === 'department')) fail(422, 'VALIDATION_FAILED', 'Unknown department', { fields: { departmentId: 'Pick a department from the list' } })
  validate({ dateOfBirth: dobIssue(b.dateOfBirth), joinedOn: joinedIssue(b.joinedOn, b.dateOfBirth) })

  let target: User
  let isNew = false
  if (caller) {
    target = caller
  } else {
    validate({
      name: !b.name?.trim() && 'Name is required',
      email: !EMAIL_RE.test(b.email?.trim() ?? '') && 'Enter a valid email',
      password: !b.password && 'Password is required',
      phone: !!b.phone && !/^[+\d][\d\s-]{6,}$/.test(b.phone.trim()) && 'Enter a valid phone number',
    })
    const email = b.email!.trim().toLowerCase()
    const existing = db().users.find((u) => u.email.toLowerCase() === email)
    if (existing) {
      const cred = db().credentials.find((c) => c.userId === existing.id)
      if (!cred || cred.password !== b.password) fail(401, 'UNAUTHENTICATED', 'Incorrect password for this email.')
      const unverified = db().joinRequests.find((r) => r.userId === existing.id && !r.verified)
      if (unverified) {
        // Started joining earlier but never confirmed the email: send a fresh code.
        unverified.orgId = org.id
        return { kind: 'otp', ...otpFor(existing, 'register') } satisfies C.JoinResponse
      }
      if (!existing.active && existing.membershipStatus !== 'pending' && existing.membershipStatus !== 'rejected') fail(403, 'FORBIDDEN', 'This account has been deactivated. Contact your administrator.')
      target = existing
    } else {
      validate({ password: passwordIssue(b.password) })
      isNew = true
      target = {
        id: uid('u'),
        name: b.name!.trim(),
        email,
        phone: b.phone?.trim() || undefined,
        accountType: 'business',
        role: 'employee',
        permissions: [],
        active: false, // until the email is verified
        onboarded: true,
        language: 'en-IN',
        timezone: org.timezone,
        avatarColor: ['#db2777', '#059669', '#2563eb', '#ea580c', '#7c3aed', '#0d9488'][db().users.length % 6],
        notificationPrefs: { push: true, email: true, sms: false, dailyDigest: true },
        createdAt: nowIso(),
      }
      db().users.push(target)
      db().credentials.push({ userId: target.id, password: b.password! })
    }
  }

  if (!isNew && target.orgId) {
    if (target.orgId === org.id && target.membershipStatus === 'pending') fail(409, 'DUPLICATE', `Your request to join ${org.name} is already waiting for approval.`)
    if (target.membershipStatus !== 'rejected') {
      fail(409, 'DUPLICATE', target.orgId === org.id ? `You’re already a member of ${org.name}. Sign in to continue.` : 'This account already belongs to another organisation. Use a different email to join.')
    }
  }

  // Resolve the post: an existing one, or a new post that waits for admin review.
  let post = b.designationId ? activePosts.find((d) => d.id === b.designationId) : undefined
  if (b.newDesignation) {
    const name = b.newDesignation.name.trim().slice(0, 80)
    post = list.find((d) => d.name.toLowerCase() === name.toLowerCase())
    if (!post) {
      const parentId = b.newDesignation.parentId || undefined
      post = { id: uid('des'), orgId: org.id, name, parentId, status: 'pending_review', createdBy: target.id, sortOrder: list.filter((d) => d.parentId === parentId).length }
      db().designations.push(post)
    }
  }

  const prior = isNew ? undefined : { accountType: target.accountType, role: target.role, roleId: target.roleId, permissions: target.permissions, onboarded: target.onboarded, orgId: target.membershipStatus === 'rejected' ? undefined : target.orgId, active: true }
  Object.assign(target, { orgId: org.id, accountType: 'business', onboarded: true, departmentId: b.departmentId || undefined, managerId: undefined })
  if (!isNew && b.phone?.trim()) target.phone = b.phone.trim()
  if (b.dateOfBirth) target.dateOfBirth = b.dateOfBirth
  if (b.joinedOn) target.joinedOn = b.joinedOn
  setDesignation(target, post)
  db().joinRequests = db().joinRequests.filter((r) => r.userId !== target.id)
  const jr: StoredJoinRequest = { userId: target.id, orgId: org.id, requestedAt: nowIso(), verified: !isNew, prior }

  if (inv.requiresApproval) {
    Object.assign(target, { membershipStatus: 'pending', active: false, role: 'employee', roleId: undefined, permissions: [] })
    db().joinRequests.push(jr)
  } else {
    // Approval off: admitted with the link's default role (never the post's mapped role).
    const role = db().roles.find((r) => r.id === inv.defaultAccessRoleId && r.orgId === org.id) ?? db().roles.find((r) => r.orgId === org.id && r.system && r.baseRole === 'employee')
    if (role) applyRole(target, role)
    target.membershipStatus = 'active'
    if (isNew) db().joinRequests.push(jr) // consumed when the email is verified
    else target.active = true
  }

  if (isNew) return { kind: 'otp', ...otpFor(target, 'register') } satisfies C.JoinResponse
  inv.uses += 1
  if (inv.requiresApproval) {
    notifyJoinRequest(target)
    return { kind: 'pending', organizationName: org.name } satisfies C.JoinResponse
  }
  return { kind: 'session', session: session(target) } satisfies C.JoinResponse
})

route('GET', '/org/invite', ({ user }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  return inviteOut(inviteFor(orgId, user.id))
})

route('PATCH', '/org/invite', ({ user, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  const inv = inviteFor(orgId, user.id)
  const b = body as C.UpdateInviteRequest
  if (b.defaultAccessRoleId !== undefined) {
    const role = roleIn(orgId, b.defaultAccessRoleId, 'defaultAccessRoleId')
    if (role.permissions.some((p) => ADMIN_LIKE.includes(p))) fail(422, 'VALIDATION_FAILED', 'The default role can’t include admin permissions', { fields: { defaultAccessRoleId: 'Pick a role without admin permissions' } })
    inv.defaultAccessRoleId = role.id
  }
  for (const k of ['enabled', 'requiresApproval', 'allowNewDesignations'] as const) if (typeof b[k] === 'boolean') inv[k] = b[k]!
  return inviteOut(inv)
})

route('POST', '/org/invite/regenerate', ({ user }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  const inv = inviteFor(orgId, user.id)
  Object.assign(inv, { token: newJoinToken(), uses: 0, createdAt: nowIso(), createdBy: user.id })
  return inviteOut(inv)
})

// ----- Join requests -----

route('GET', '/join-requests', ({ user }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  return db()
    .joinRequests.filter((r) => r.orgId === orgId && r.verified)
    .map((r) => ({ r, u: db().users.find((u) => u.id === r.userId && u.membershipStatus === 'pending') }))
    .filter((x): x is { r: StoredJoinRequest; u: User } => !!x.u)
    .sort((a, b) => b.r.requestedAt.localeCompare(a.r.requestedAt))
    .map(({ r, u }) => {
      const d = db().designations.find((x) => x.id === u.designationId)
      return {
        userId: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        designationId: u.designationId,
        designationName: d?.name ?? u.designationName,
        designationPending: d?.status === 'pending_review',
        departmentId: u.departmentId,
        requestedAt: r.requestedAt,
      } satisfies C.JoinRequestItem
    })
})

route('POST', '/join-requests/:userId/decision', ({ user, params, body }) => {
  const orgId = requireOrg(user)
  requirePerm(user, 'employee.manage')
  const jr = db().joinRequests.find((r) => r.userId === params.userId && r.orgId === orgId && r.verified)
  const u = jr && db().users.find((x) => x.id === jr.userId && x.membershipStatus === 'pending')
  if (!jr || !u) return fail(404, 'NOT_FOUND', 'This request was already handled or withdrawn')
  const b = body as C.DecideJoinRequest
  const org = orgName(orgId)

  if (b?.decision === 'approve') {
    const post = b.designationId ? designationIn(orgId, b.designationId, 'designationId') : orgDesignations(orgId).find((d) => d.id === u.designationId)
    const inv = inviteFor(orgId)
    const roleId = b.accessRoleId || post?.accessRoleId || inv.defaultAccessRoleId
    const role = roleIn(orgId, roleId, 'accessRoleId')
    if (b.managerId && !db().users.some((m) => m.id === b.managerId && m.orgId === orgId && m.active)) fail(422, 'VALIDATION_FAILED', 'Unknown manager', { fields: { managerId: 'Pick an active person' } })
    if (b.departmentId && !db().categories.some((c) => c.id === b.departmentId && c.orgId === orgId)) fail(422, 'VALIDATION_FAILED', 'Unknown department', { fields: { departmentId: 'Pick a department' } })
    // Approving someone into a post an employee added also approves the post.
    if (post?.status === 'pending_review') post.status = 'active'
    setDesignation(u, post)
    applyRole(u, role)
    Object.assign(u, { membershipStatus: 'active', active: true, onboarded: true, accountType: 'business' })
    if (b.managerId !== undefined) u.managerId = b.managerId || undefined
    if (b.departmentId !== undefined) u.departmentId = b.departmentId || undefined
    db().joinRequests = db().joinRequests.filter((r) => r !== jr)
    notify([u.id], { title: `Welcome to ${org}`, body: `Your request was approved${post ? ` as ${post.name}` : ''}.`, type: 'system', link: '/app' })
    return { ok: true }
  }
  if (b?.decision !== 'reject') return fail(422, 'VALIDATION_FAILED', 'Choose approve or reject', { fields: { decision: 'Choose approve or reject' } })

  const post = db().designations.find((d) => d.id === u.designationId)
  if (jr.prior) {
    // Existing account: give them their previous workspace back.
    Object.assign(u, jr.prior, { membershipStatus: undefined, departmentId: undefined, managerId: undefined })
    setDesignation(u, undefined)
  } else {
    Object.assign(u, { membershipStatus: 'rejected', active: false })
  }
  db().joinRequests = db().joinRequests.filter((r) => r !== jr)
  // Drop a post this person suggested if nobody else holds it.
  if (post?.status === 'pending_review' && post.createdBy === u.id && membersOf(post.id).filter((m) => m.id !== u.id).length === 0) {
    db().designations = db().designations.filter((d) => d.id !== post.id)
    if (u.designationId === post.id) setDesignation(u, undefined)
  }
  return { ok: true }
})

// ----- Expenses (rough book) -----

const CURRENCY_CODES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY']
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/

function currencyFor(u: User) {
  return db().organizations.find((o) => o.id === u.orgId)?.currency ?? 'INR'
}

function isValidYmd(v: unknown): v is string {
  return typeof v === 'string' && YMD_RE.test(v) && !isNaN(Date.parse(`${v}T00:00:00`)) && format(new Date(`${v}T00:00:00`), 'yyyy-MM-dd') === v
}
/** Allows one day of slack for timezone differences between client and server. */
function isFutureYmd(v: string) {
  return v > format(addMinutes(new Date(), 24 * 60), 'yyyy-MM-dd')
}

function expenseIssues(b: Partial<C.CreateExpenseRequest>, partial: boolean, type: EntryType) {
  const has = (k: keyof C.CreateExpenseRequest) => !partial || b[k] !== undefined
  validate({
    amount: has('amount') && (typeof b.amount !== 'number' || !isFinite(b.amount) || b.amount <= 0 ? 'Enter an amount greater than 0' : b.amount > 10_000_000 && 'That amount looks too large'),
    // Expense categories are rejected for income and vice versa.
    category: has('category') && !isCategoryOf(type, b.category) && 'Pick a category',
    description: has('description') && (!b.description?.trim() ? (type === 'income' ? 'Describe the income' : 'Add a short description') : b.description.trim().length > 200 && 'Keep it under 200 characters'),
    spentOn: has('spentOn') && (!isValidYmd(b.spentOn) ? 'Pick a valid date' : isFutureYmd(b.spentOn) && 'The date can’t be in the future'),
    currency: b.currency !== undefined && !CURRENCY_CODES.includes(b.currency) && 'Unsupported currency',
    merchant: b.merchant !== undefined && b.merchant.length > 120 && 'Keep it under 120 characters',
    ownership: b.ownership !== undefined && b.ownership !== 'personal' && b.ownership !== 'organizational' && 'Choose personal or organizational',
  })
}

/** The stored ownership, else decided by the owner's workspace (business -> organizational), like the real server. */
function entryOwnership(e: Expense): Ownership {
  return e.ownership ?? (db().users.find((u) => u.id === e.userId)?.accountType === 'business' ? 'organizational' : 'personal')
}

function withUserName(e: Expense): Expense {
  return { ...e, ownership: entryOwnership(e), userName: db().users.find((u) => u.id === e.userId)?.name }
}

/**
 * Test hook for the "older server / unmigrated database" paths of the income views:
 * `localStorage.tm_mock_income = '404'` (no /income routes) or `'503'` (FEATURE_UNAVAILABLE). Unset = available.
 */
function incomeGate() {
  let mode: string | null = null
  try {
    mode = localStorage.getItem('tm_mock_income')
  } catch {
    /* storage unavailable */
  }
  if (mode === '404') fail(404, 'NOT_FOUND', 'Route not found')
  if (mode === '503') fail(503, 'FEATURE_UNAVAILABLE', 'Income tracking is not available on this server yet')
}

/** Applies the shared ExpenseQuery filters (GET /expenses|/income and their /summary). */
function queryEntries(user: User, q: Record<string, unknown>, type: EntryType) {
  const scope = q.scope === 'team' ? 'team' : 'mine'
  let list: Expense[]
  if (scope === 'team') {
    const orgId = requireOrg(user)
    requirePerm(user, 'expense.view_all')
    list = onlyType(db().expenses, type).filter((e) => e.orgId === orgId)
    // The team never sees a colleague's personal entries (not even admins).
    list = list.filter((e) => entryOwnership(e) === 'organizational')
    const users = asArray(q.userId)
    if (users) list = list.filter((e) => users.includes(e.userId))
  } else {
    list = onlyType(db().expenses, type).filter((e) => e.userId === user.id)
    if (q.ownership === 'personal' || q.ownership === 'organizational') list = list.filter((e) => entryOwnership(e) === q.ownership)
  }
  if (q.from) list = list.filter((e) => e.spentOn >= String(q.from).slice(0, 10))
  if (q.to) list = list.filter((e) => e.spentOn <= String(q.to).slice(0, 10))
  const cats = asArray(q.category)
  if (cats) list = list.filter((e) => cats.includes(e.category))
  if (q.q) {
    const s = String(q.q).toLowerCase()
    list = list.filter((e) => e.description.toLowerCase().includes(s) || e.merchant?.toLowerCase().includes(s) || (scope === 'team' && names([e.userId])[0].toLowerCase().includes(s)))
  }
  return { scope, list: list.sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt)) }
}

function ownEntry(user: User, id: string, type: EntryType) {
  const label = type === 'income' ? 'Income' : 'Expense'
  // An income id is a 404 under /expenses and vice versa.
  const e = onlyType(db().expenses, type).find((x) => x.id === id)
  if (!e) return fail(404, 'NOT_FOUND', `${label} not found`)
  if (e.userId !== user.id) {
    // Team viewers can see but never change other people's entries.
    if (e.orgId && e.orgId === user.orgId && can(user, 'expense.view_all')) fail(403, 'FORBIDDEN', `Only the person who logged this ${label.toLowerCase()} can change it`)
    fail(404, 'NOT_FOUND', `${label} not found`)
  }
  return e
}

/** Registers the five routes of one Accounts prefix. `/income*` mirrors `/expenses*` and only touches income. */
function registerEntryRoutes(type: EntryType, prefix: '/expenses' | '/income') {
  const gate = type === 'income' ? incomeGate : () => {}
  const clientKey = (userId: string, clientId: string) => (type === 'income' ? `income:${userId}:${clientId}` : `${userId}:${clientId}`)

  route('GET', prefix, ({ user, query }) => {
    gate()
    return queryEntries(user, query, type).list.map(withUserName)
  })

  route('GET', `${prefix}/summary`, ({ user, query }) => {
    gate()
    const { scope, list: all } = queryEntries(user, query, type)
    // Same rule as the real server: totals are in the workspace currency, other currencies are reported separately.
    const currency = currencyFor(user)
    const list = all.filter((e) => e.currency === currency)
    const others = Array.from(new Set(all.filter((e) => e.currency !== currency).map((e) => e.currency))).sort()
    const to = query.to ? new Date(`${String(query.to).slice(0, 10)}T00:00:00`) : new Date()
    const from = query.from ? new Date(`${String(query.from).slice(0, 10)}T00:00:00`) : subDays(to, 29)
    const days = from <= to && (to.getTime() - from.getTime()) / 864e5 <= 366 ? eachDayOfInterval({ start: from, end: to }) : []
    const sum = (xs: Expense[]) => Math.round(xs.reduce((a, e) => a + e.amount, 0) * 100) / 100
    const byCategory = entryCategoriesFor(type)
      .map((category) => {
        const xs = list.filter((e) => e.category === category)
        return { category: category as EntryCategory, total: sum(xs), count: xs.length }
      })
      .filter((r) => r.count > 0)
      .sort((a, b) => b.total - a.total)
    const res: C.ExpenseSummaryResponse = {
      currency,
      total: sum(list),
      count: list.length,
      byCategory,
      byDay: days.map((d) => {
        const key = format(d, 'yyyy-MM-dd')
        return { date: key, total: sum(list.filter((e) => e.spentOn === key)) }
      }),
    }
    if (others.length) res.otherCurrencies = others.map((c) => ({ currency: c, total: sum(all.filter((e) => e.currency === c)), count: all.filter((e) => e.currency === c).length }))
    if (scope === 'team') {
      const ids = Array.from(new Set(list.map((e) => e.userId)))
      res.byUser = ids
        .map((userId) => {
          const xs = list.filter((e) => e.userId === userId)
          return { userId, name: names([userId])[0], total: sum(xs), count: xs.length }
        })
        .sort((a, b) => b.total - a.total)
    }
    return res
  })

  route('POST', prefix, ({ user, body }) => {
    gate()
    const b = body as C.CreateExpenseRequest
    validate({ clientId: !b?.clientId && 'clientId is required' })
    // Idempotency (per prefix): offline retries with the same clientId return the original entry.
    const existingId = db().expenseClientIds[clientKey(user.id, b.clientId)]
    const existing = existingId && onlyType(db().expenses, type).find((e) => e.id === existingId)
    if (existing) return withUserName(existing)
    expenseIssues(b, false, type)
    if (b.taskId && !visibleTasks(user).some((t) => t.id === b.taskId)) fail(422, 'VALIDATION_FAILED', 'Unknown task', { fields: { taskId: 'Pick one of your tasks' } })
    const e: Expense = {
      id: uid(type === 'income' ? 'inc' : 'exp'),
      type,
      orgId: user.orgId,
      userId: user.id,
      amount: Math.round(b.amount * 100) / 100,
      currency: b.currency ?? currencyFor(user),
      category: b.category,
      description: b.description.trim(),
      spentOn: b.spentOn,
      paymentMethod: b.paymentMethod?.trim() || undefined,
      merchant: b.merchant?.trim() || undefined,
      source: ['text', 'voice', 'form'].includes(b.source) ? b.source : 'form',
      taskId: b.taskId,
      ownership: b.ownership ?? (user.accountType === 'business' ? 'organizational' : 'personal'),
      createdAt: nowIso(),
    }
    db().expenses.push(e)
    db().expenseClientIds[clientKey(user.id, b.clientId)] = e.id
    return withUserName(e)
  })

  route('PATCH', `${prefix}/:id`, ({ user, params, body }) => {
    gate()
    const e = ownEntry(user, params.id, type)
    const b = (body ?? {}) as C.UpdateExpenseRequest
    expenseIssues(b, true, type)
    if (b.taskId && !visibleTasks(user).some((t) => t.id === b.taskId)) fail(422, 'VALIDATION_FAILED', 'Unknown task', { fields: { taskId: 'Pick one of your tasks' } })
    if (b.amount !== undefined) e.amount = Math.round(b.amount * 100) / 100
    if (b.description !== undefined) e.description = b.description.trim()
    if (b.merchant !== undefined) e.merchant = b.merchant.trim() || undefined
    if (b.paymentMethod !== undefined) e.paymentMethod = b.paymentMethod.trim() || undefined
    for (const k of ['currency', 'category', 'spentOn', 'taskId'] as const) if (b[k] !== undefined) (e as any)[k] = b[k] || undefined
    if (b.ownership !== undefined) e.ownership = b.ownership
    e.updatedAt = nowIso()
    return withUserName(e)
  })

  route('DELETE', `${prefix}/:id`, ({ user, params }) => {
    gate()
    const e = ownEntry(user, params.id, type)
    db().expenses = db().expenses.filter((x) => x.id !== e.id)
    return { ok: true }
  })
}

registerEntryRoutes('expense', '/expenses')
registerEntryRoutes('income', '/income')

// ----- My birthdays & anniversaries (private to each user, every account type) -----

const celebrationValidation = (b: Partial<C.CreateCelebrationRequest>, partial: boolean, current?: StoredCelebration) => {
  const thisYear = new Date().getFullYear()
  const month = b.month ?? current?.month
  const year = b.year === undefined ? current?.year : (b.year ?? undefined)
  validate({
    kind: b.kind !== undefined || !partial ? b.kind !== 'birthday' && b.kind !== 'anniversary' && 'Choose birthday or anniversary' : false,
    name: b.name !== undefined || !partial ? (typeof b.name !== 'string' || !b.name.trim() ? 'Enter a name' : b.name.trim().length > 200 && 'Keep the name under 200 characters') : false,
    month: b.month !== undefined || !partial ? !(Number.isInteger(b.month) && b.month! >= 1 && b.month! <= 12) && 'Pick a month' : false,
    day:
      b.day !== undefined || !partial || b.month !== undefined
        ? !(Number.isInteger(b.day ?? current?.day) && (b.day ?? current?.day)! >= 1 && (b.day ?? current?.day)! <= 31)
          ? 'Pick a day'
          : !!month && (b.day ?? current?.day)! > daysInMonth(month, year) && 'That day does not exist in that month'
        : false,
    year: b.year != null && (!Number.isInteger(b.year) || b.year < MIN_YEAR ? 'Use a year from 1900' : b.year > thisYear + 1 && 'That year is in the future'),
    note: typeof b.note === 'string' && b.note.trim().length > 300 && 'Keep the note under 300 characters',
  })
}

function celebrationItem(c: StoredCelebration): C.CelebrationEntry {
  const next = nextOccurrence(`2000-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`, startOfDay(new Date()))
  const years = c.year ? next.getFullYear() - c.year : 0
  return {
    id: c.id,
    kind: c.kind,
    name: c.name,
    month: c.month,
    day: c.day,
    date: format(next, 'yyyy-MM-dd'),
    daysAway: Math.round((next.getTime() - startOfDay(new Date()).getTime()) / 864e5),
    source: c.source,
    createdAt: c.createdAt,
    ...(c.year ? { year: c.year } : {}),
    ...(years >= 1 ? { years } : {}),
    ...(c.note ? { note: c.note } : {}),
  }
}

const myCelebrations = (user: User) => (db().personalCelebrations ??= []).filter((c) => c.userId === user.id)

route('GET', '/me/celebrations', ({ user }) => ({
  items: myCelebrations(user).map(celebrationItem).sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name)),
}))

route('POST', '/me/celebrations', ({ user, body }) => {
  const b = (body ?? {}) as C.CreateCelebrationRequest
  celebrationValidation(b, false)
  const name = b.name.trim()
  // The same person and date twice (a retry, a double tap) returns the existing entry.
  const dup = myCelebrations(user).find((c) => c.kind === b.kind && c.month === b.month && c.day === b.day && c.name.toLowerCase() === name.toLowerCase())
  if (dup) return celebrationItem(dup)
  const row: StoredCelebration = { id: uid('cel'), userId: user.id, kind: b.kind, name, month: b.month, day: b.day, year: b.year ?? undefined, note: b.note?.trim() || undefined, source: b.source === 'ai' ? 'ai' : 'manual', createdAt: nowIso() }
  ;(db().personalCelebrations ??= []).push(row)
  persist()
  return celebrationItem(row)
})

route('PATCH', '/me/celebrations/:id', ({ user, params, body }) => {
  const row = myCelebrations(user).find((c) => c.id === params.id)
  if (!row) fail(404, 'NOT_FOUND', 'Entry not found')
  const b = (body ?? {}) as C.UpdateCelebrationRequest
  celebrationValidation(b, true, row!)
  Object.assign(row!, {
    ...(b.kind !== undefined ? { kind: b.kind } : {}),
    ...(b.name !== undefined ? { name: b.name.trim() } : {}),
    ...(b.month !== undefined ? { month: b.month } : {}),
    ...(b.day !== undefined ? { day: b.day } : {}),
    ...(b.year !== undefined ? { year: b.year ?? undefined } : {}),
    ...(b.note !== undefined ? { note: b.note?.trim() || undefined } : {}),
  })
  persist()
  return celebrationItem(row!)
})

route('DELETE', '/me/celebrations/:id', ({ user, params }) => {
  if (!myCelebrations(user).some((c) => c.id === params.id)) fail(404, 'NOT_FOUND', 'Entry not found')
  const all = (db().personalCelebrations ??= [])
  all.splice(all.findIndex((c) => c.id === params.id), 1)
  persist()
  return { ok: true as const }
})

// ----- People: birthdays & work anniversaries -----

/** Next occurrence (today or later) of a YYYY-MM-DD's month/day. 29 Feb falls on 28 Feb in other years. */
function nextOccurrence(ymd: string, today: Date) {
  const [, m, d] = ymd.split('-').map(Number)
  const make = (y: number) => {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    return new Date(y, m - 1, m === 2 && d === 29 && !leap ? 28 : d)
  }
  let next = make(today.getFullYear())
  if (next < today) next = make(today.getFullYear() + 1)
  return next
}

route('GET', '/people/celebrations', ({ user, query }) => {
  const orgId = requireOrg(user)
  requireAnyPerm(user, ['employee.manage', 'task.view_all'])
  const days = Math.min(366, Math.max(1, Number(query.days ?? 30) || 30))
  const today = startOfDay(new Date())
  const people = db().users.filter((u) => u.orgId === orgId && u.active && (u.membershipStatus ?? 'active') === 'active')
  const designation = (u: User) => u.designationName
  const department = (u: User) => db().categories.find((c) => c.id === u.departmentId)?.name
  const item = (u: User, next: Date, years?: number): C.CelebrationItem => ({
    userId: u.id,
    name: u.name,
    avatarColor: u.avatarColor,
    designationName: designation(u),
    departmentName: department(u),
    date: format(next, 'yyyy-MM-dd'),
    daysAway: Math.round((next.getTime() - today.getTime()) / 864e5),
    years,
  })
  const order = (a: C.CelebrationItem, b: C.CelebrationItem) => a.daysAway - b.daysAway || a.name.localeCompare(b.name)
  const birthdays = people
    .filter((u) => isValidYmd(u.dateOfBirth))
    .map((u) => item(u, nextOccurrence(u.dateOfBirth!, today)))
    .filter((i) => i.daysAway < days)
    .sort(order)
  const anniversaries = people
    .filter((u) => isValidYmd(u.joinedOn))
    .map((u) => {
      const next = nextOccurrence(u.joinedOn!, today)
      return item(u, next, next.getFullYear() - Number(u.joinedOn!.slice(0, 4)))
    })
    .filter((i) => i.daysAway < days && (i.years ?? 0) >= 1)
    .sort(order)
  return {
    birthdays,
    anniversaries,
    missing: { dateOfBirth: people.filter((u) => !u.dateOfBirth).length, joinedOn: people.filter((u) => !u.joinedOn).length },
  } satisfies C.CelebrationsResponse
})

// ----- Notification rules -----
route('GET', '/notification-rules', ({ user }) => db().rules.filter((r) => r.orgId === requireOrg(user)))
route('PUT', '/notification-rules/:id', ({ user, params, body }) => {
  requirePerm(user, 'notification_rules.manage')
  const r = db().rules.find((x) => x.id === params.id && x.orgId === user.orgId)
  if (!r) return fail(404, 'NOT_FOUND', 'Rule not found')
  validate({ channels: body.enabled && !body.channels?.length && 'Pick at least one channel' })
  Object.assign(r, body)
  return r
})

// ----- Notifications -----
route('GET', '/notifications', ({ user }) => db().notifications.filter((n) => n.userId === user.id).sort((a, b) => b.at.localeCompare(a.at)))
route('POST', '/notifications/:id/read', ({ user, params }) => {
  const n = db().notifications.find((x) => x.id === params.id && x.userId === user.id)
  if (n) n.read = true
  return { ok: true }
})
route('POST', '/notifications/read-all', ({ user }) => {
  db().notifications.filter((n) => n.userId === user.id).forEach((n) => (n.read = true))
  return { ok: true }
})

// ----- Support -----
pub('POST', '/support/tickets', ({ body }) => {
  validate({
    name: !body?.name?.trim() && 'Name is required',
    email: !EMAIL_RE.test(body?.email ?? '') && 'Enter a valid email',
    subject: !body?.subject?.trim() && 'Subject is required',
    message: (!body?.message || body.message.trim().length < 10) && 'Tell us a bit more (10+ characters)',
  })
  const t = { id: uid('tkt'), createdAt: nowIso(), ...body }
  db().tickets.push(t)
  return { id: t.id, reference: `SUP-${t.id.slice(-6).toUpperCase()}` }
})

// ---------------------------------------------------------------------------

export const handle: MockHandler = async ({ method, path, query, body, token }) => {
  await sleep(env.mockLatencyMs * (path.startsWith('/ai/') ? 3 : 1))
  const [pathname] = path.split('?')
  for (const r of routes) {
    if (r.method !== method) continue
    const m = pathname.match(r.pattern)
    if (!m) continue
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]))
    try {
      const userId = token ? db().sessions[token] : undefined
      const user = userId ? db().users.find((u) => u.id === userId) : undefined
      if (!r.public && (!user || !user.active)) throw new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.')
      const result = await (r.handler as PublicHandler)({ user, query, body, params })
      persist()
      // Structured clone so callers can't mutate the "server" copy.
      return { status: 200, body: result === undefined ? undefined : JSON.parse(JSON.stringify(result)) }
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: { code: e.code, message: e.message, fields: e.fields, current: e.current } } satisfies C.ApiErrorBody }
      console.error('[mock-server]', e)
      return { status: 500, body: { error: { code: 'INTERNAL', message: 'Something went wrong' } } }
    }
  }
  return { status: 404, body: { error: { code: 'NOT_FOUND', message: `No route ${method} ${pathname}` } } }
}

// Re-exported for tests / dev tools.
export type { TaskStatus }
