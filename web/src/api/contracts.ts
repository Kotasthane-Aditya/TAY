// REST contract between the web client and the backend (Spring Boot / Node).
// Every endpoint below is documented in docs/04-API-SERVICE-CONTRACTS.md and implemented
// by the mock server in src/api/mock/server.ts.
import type {
  AccountType,
  ActivityEntry,
  AppNotification,
  CategoryType,
  ExtensionRequest,
  FollowUp,
  FollowUpStatus,
  NotificationRule,
  Organization,
  Permission,
  Priority,
  RoleDef,
  Designation,
  Expense,
  EntryCategory,
  EntryType,
  Ownership,
  Task,
  TaskStatus,
  Team,
  User,
} from '@/types/models'

// ---------- Envelope & errors ----------

/** All non-2xx responses use this shape. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode
    message: string
    /** Field-level validation errors, keyed by request field path. */
    fields?: Record<string, string>
    /** Present on 409 VERSION_CONFLICT: the server's current copy. */
    current?: unknown
    traceId?: string
  }
}

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'DUPLICATE'
  | 'INVALID_OTP'
  | 'RATE_LIMITED'
  | 'AI_UNAVAILABLE'
  /** 403: audio sent without granted speech-transcription consent. */
  | 'SPEECH_CONSENT_REQUIRED'
  /** 429: monthly speech-transcription usage cap reached (do not retry). */
  | 'SPEECH_QUOTA_EXCEEDED'
  /** A dependency such as email delivery is not configured/available (503). */
  | 'SERVICE_UNAVAILABLE'
  /** 503: a feature's database migration has not been applied yet (e.g. `/income*` before migration 007). */
  | 'FEATURE_UNAVAILABLE'
  | 'INTERNAL'

export interface Page<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
}

// ---------- Auth ----------

/** Sign in with an email address (`email`) or a phone number (`phone`), plus the password. */
export interface LoginRequest {
  email?: string
  phone?: string
  password: string
}
export interface AuthSession {
  accessToken: string
  refreshToken: string
  expiresAt: string
  user: User
  organization?: Organization
}
/** The phone number is the one required contact; the email is optional (omit it or send ''). */
export interface RegisterRequest {
  name: string
  phone: string
  email?: string
  password: string
}
export interface OtpChallenge {
  challengeId: string
  channel: 'email' | 'sms'
  destinationMasked: string
  expiresAt: string
  /** Development backends only: the code, so testers don't need an email provider. */
  devCode?: string
}
/** Sign-up signs the user straight in; only when the server requires verification does it return a code challenge. */
export type RegisterResponse = OtpChallenge | { kind: 'session'; session: AuthSession }
export interface RefreshRequest {
  refreshToken: string
}
export interface VerifyOtpRequest {
  challengeId: string
  code: string
}
/** Reset by email (code by email) or by phone number (code by SMS): send one of the two. */
export interface ForgotPasswordRequest {
  email?: string
  phone?: string
}
export interface ResetPasswordRequest {
  resetToken: string
  newPassword: string
}
/** VerifyOtp returns a session for registration, or a reset token for password recovery. */
export type VerifyOtpResponse =
  | { kind: 'session'; session: AuthSession }
  | { kind: 'reset'; resetToken: string }
  /** Joined a company via link and waiting for admin approval: no session yet. */
  | { kind: 'pending'; organizationName: string }

export interface OnboardingRequest {
  accountType: AccountType
  language: string
  timezone: string
  organization?: { name: string; industry?: string; size?: string }
}

export interface UpdateProfileRequest {
  /** YYYY-MM-DD or null to clear */
  dateOfBirth?: string | null
  name?: string
  phone?: string
  language?: string
  timezone?: string
  jobRole?: string | null
  reportsTo?: string | null
  notificationPrefs?: User['notificationPrefs']
}

// ---------- Organisation hierarchy & join link ----------

/** GET /join/:token (public) — what the join page needs to render. 404 if link invalid/disabled. */
export interface JoinInfoResponse {
  organization: { name: string; appName: string; primaryColor: string; logoDataUrl?: string }
  designations: Pick<Designation, 'id' | 'name' | 'parentId' | 'level'>[]
  departments: { id: string; name: string }[]
  requiresApproval: boolean
  allowNewDesignations: boolean
}

/**
 * POST /join/:token (public, or authenticated to join with the signed-in account).
 * Exactly one of designationId / newDesignation is required.
 * - New email: creates an unverified account and returns an OTP challenge (verify → session or 'pending').
 * - Existing email: password must match; returns JoinResult directly (no OTP).
 * - Authenticated caller: name/email/password are ignored; returns JoinResult.
 */
export interface JoinRequest {
  name?: string
  email?: string
  phone?: string
  password?: string
  designationId?: string
  /** Post not in the hierarchy yet. Created as pending_review under parentId. */
  newDesignation?: { name: string; parentId?: string }
  departmentId?: string
  dateOfBirth?: string
  joinedOn?: string
}
export type JoinResult = { kind: 'session'; session: AuthSession } | { kind: 'pending'; organizationName: string }
export type JoinResponse = ({ kind: 'otp' } & OtpChallenge) | JoinResult

export interface UpsertDesignationRequest {
  name: string
  parentId?: string | null
  accessRoleId?: string | null
  sortOrder?: number
}
export interface UpdateDesignationRequest extends Partial<UpsertDesignationRequest> {
  /** Admin approves a post that an employee added while joining. */
  status?: 'active'
}
export interface MergeDesignationRequest {
  /** Members of the source post move here; the source is deleted. */
  targetId: string
}

export interface UpdateInviteRequest {
  enabled?: boolean
  requiresApproval?: boolean
  allowNewDesignations?: boolean
  defaultAccessRoleId?: string
}

export interface JoinRequestItem {
  userId: string
  name: string
  email: string
  phone?: string
  designationId?: string
  designationName?: string
  designationPending: boolean
  departmentId?: string
  requestedAt: string
}
export interface DecideJoinRequest {
  decision: 'approve' | 'reject'
  /** Access role to grant; defaults to the post's mapped role, else the invite default. */
  accessRoleId?: string
  designationId?: string
  managerId?: string
  departmentId?: string
  note?: string
}

// ---------- Tasks ----------

export interface TaskQuery {
  q?: string
  status?: TaskStatus[]
  priority?: Priority[]
  categoryId?: string[]
  assigneeId?: string[]
  /** Legacy: 'mine' = created by or assigned to me; 'org' requires task.view_all. Ignored by the server when `kind` is present. */
  scope?: 'mine' | 'assigned' | 'org'
  /**
   * The two-way choice every account has. Business: `individual` = created by me and assigned to nobody but me; `organizational` =
   * every other task I can see (whole organisation with task.view_all). Individual accounts: the kind stored on the task.
   * Clients also send a matching legacy `scope`.
   */
  kind?: 'individual' | 'organizational'
  dueFrom?: string
  dueTo?: string
  tag?: string
  sort?: 'dueAt' | '-dueAt' | 'priority' | '-updatedAt' | 'createdAt'
  page?: number
  pageSize?: number
}

export interface CreateTaskRequest {
  /** Client-generated idempotency key; lets the offline queue retry safely. */
  clientId: string
  title: string
  description?: string
  categoryId?: string
  /** Manual number override (admin only, TM-016). */
  numberOverride?: string
  tags?: string[]
  priority: Priority
  dueAt?: string
  reminderAt?: string
  assigneeIds?: string[]
  teamId?: string
  /** Individual accounts only (default individual); business accounts ignore it. */
  kind?: 'individual' | 'organizational'
  source: Task['source']
  followUp?: { note: string; dueAt: string; urgency: Priority; aiGenerated: boolean }
  attachmentIds?: string[]
  /** Links the saved task to the AI extraction it came from, for accuracy tracking. */
  extraction?: { extractionId: string; candidateId: string; corrections: string[] }
}

export interface UpdateTaskRequest {
  /** Must equal the server's version or the server returns 409 VERSION_CONFLICT. */
  version: number
  title?: string
  description?: string
  categoryId?: string | null
  tags?: string[]
  priority?: Priority
  status?: TaskStatus
  dueAt?: string | null
  reminderAt?: string | null
  assigneeIds?: string[]
  /** Individual accounts only: move the task between the Individual and Organizational lists. */
  kind?: 'individual' | 'organizational'
  /** Required when dueAt changes on an assigned task; stored in the deadline log. */
  changeReason?: string
}

export interface SnoozeTaskRequest {
  version: number
  target: 'reminder' | 'deadline'
  until: string
  reason?: string
}

export interface CompleteTaskRequest {
  version: number
  note?: string
  proofAttachmentIds?: string[]
}

export interface AssignTaskRequest {
  assigneeIds: string[]
  teamId?: string
  mode: 'assign' | 'reassign' | 'escalate'
  note?: string
}

export interface BulkCreateRow {
  rowNumber: number
  title: string
  description?: string
  category?: string
  priority?: string
  dueDate?: string
  assigneeEmails?: string
  tags?: string
}
export interface BulkCreateRequest {
  rows: BulkCreateRow[]
  dryRun: boolean
}
export interface BulkCreateResponse {
  created: number
  failed: number
  results: { rowNumber: number; ok: boolean; taskId?: string; number?: string; errors?: string[] }[]
}

export interface TaskDetailResponse {
  task: Task
  activity: ActivityEntry[]
  extensions: ExtensionRequest[]
}

// ---------- Attachments ----------

export interface UploadResponse {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
}

// ---------- Follow-ups ----------

export interface UpdateFollowUpRequest {
  status?: FollowUpStatus
  dueAt?: string
  note?: string
}

// ---------- Extensions ----------

export interface CreateExtensionRequest {
  taskId: string
  requestedDueAt: string
  reason: string
}
export interface DecideExtensionRequest {
  decision: 'approved' | 'rejected'
  note?: string
  /** Approver may grant a different date than requested. */
  approvedDueAt?: string
}

// ---------- AI intake ----------

export interface TranscribeResponse {
  transcript: string
  /** Legacy: detectedLanguage ?? requested (if not auto) ?? ''. */
  language: string
  /** Only when the server could determine it reliably (auto mode). */
  detectedLanguage?: string
  requestedLanguage?: string
  /** Auto mode could not decide (e.g. Hindi vs Marathi): ask the user to confirm. */
  languageUncertain?: boolean
  /** The transcript strongly looks like this other supported language. */
  suggestedLanguage?: string
  /** Far fewer words than the audio length implies. */
  possiblyIncomplete?: boolean
  transcriptionProvider?: string
  transcriptionModel?: string
  processingStatus?: 'completed' | 'client_transcript'
  /** Not returned by the real service any more; kept optional for the mock/legacy. */
  confidence?: number
  durationMs: number
}

export type SpeechConsentStatus = 'granted' | 'not_granted' | 'withdrawn'

export interface SpeechConsent {
  required: boolean
  version: string
  status: SpeechConsentStatus
  /** Only when status is 'granted'. */
  grantedAt?: string
  disclosure: { title: string; body: string; bullets: string[] }
}

export interface SpeechConfig {
  enabled: boolean
  /** Why it is disabled: 'disabled' | 'not_configured' | 'consent_storage_unavailable'. */
  reason: string | null
  provider?: string
  model?: string
  languages: string[]
  limits: { maxDurationSeconds: number; maxUploadBytes: number }
  consent: SpeechConsent
}

export interface ExtractRequest {
  text: string
  language: string
  /** IANA timezone; relative dates ("Friday") resolve against this. */
  timezone: string
  /** ISO timestamp the user spoke at — anchors relative dates. */
  referenceTime: string
  source: 'voice' | 'text'
  /** Continuous dictation: allow multiple task candidates. */
  multi: boolean
}

export interface Scored<T> {
  value: T
  /** 0..1 */
  confidence: number
}

export interface TaskCandidate {
  candidateId: string
  /** The slice of the transcript this candidate was extracted from. */
  sourceText: string
  actionItem: Scored<string>
  description?: string
  deadline: {
    value?: string
    /** The phrase the deadline was resolved from, e.g. "by Friday". */
    phrase?: string
    confidence: number
    /** True when the phrase has multiple plausible readings. Confirmation is mandatory. */
    ambiguous: boolean
    alternatives?: { label: string; value: string }[]
  }
  category: { categoryId?: string; label?: string; confidence: number }
  tags: Scored<string[]>
  priority: Scored<Priority>
  followUp: {
    required: boolean
    cue?: string
    note?: string
    dueAt?: string
    urgency?: Priority
    confidence: number
  }
}

/** An expense mentioned in dictation/text ("I paid 450 for a cab"). Saved only after the user confirms. */
export interface ExpenseCandidate {
  candidateId: string
  sourceText: string
  amount: Scored<number>
  currency: string
  /** An income category when `type` is 'income' (the client re-validates it against the type). */
  category: Scored<EntryCategory>
  description: Scored<string>
  /** YYYY-MM-DD in the user's timezone */
  spentOn: Scored<string>
  merchant?: string
  paymentMethod?: string
  /** 'income' when the user received money; missing = expense. Plain value, or `{ value, confidence }` from some providers. */
  type?: EntryType | Scored<EntryType>
  /** Personal or organizational, when the speaker said so. Missing: the client decides from the account type. */
  ownership?: Ownership | Scored<Ownership>
}

/**
 * A birthday or anniversary of a person mentioned in dictation/text ("remind me on 31 dec to wish Aditya happy birthday").
 * Saved only after the user confirms. Fields may arrive as plain values or as `{ value, confidence }` (see `Scored`);
 * the client reads both (lib/celebrations.ts `candidateToDraft`).
 */
export interface CelebrationCandidate {
  candidateId: string
  kind: CelebrationKind | Scored<CelebrationKind>
  /** The person's name exactly as said (never translated). */
  name: string | Scored<string>
  /** 1-12 */
  month: number | Scored<number>
  /** 1-31 */
  day: number | Scored<number>
  /** Birth / wedding / start year, only when clearly said. */
  year?: number | null
  note?: string | null
  sourceText?: string
  /** A single 0-1 score, or per-field scores such as `{ kind, name, date }` (the server sends the latter). */
  confidence?: number | Record<string, number>
}

export interface ExtractResponse {
  extractionId: string
  modelVersion: string
  promptVersion: string
  latencyMs: number
  /** Which engine produced this: Gemini, or the built-in rules fallback. */
  provider?: 'gemini' | 'heuristic'
  candidates: TaskCandidate[]
  /** Expenses detected in the same input (may be empty). */
  expenses?: ExpenseCandidate[]
  /** Birthdays / anniversaries of people mentioned in the same input (may be empty). Saved to `/me/celebrations` after the user confirms. */
  celebrations?: CelebrationCandidate[]
  /** Leftover conversational content not attributed to any candidate. */
  discardedText?: string
}

export interface ParseCelebrationRequest {
  text: string
  language: string
  timezone: string
  referenceTime: string
  source: 'voice' | 'text'
}
export interface ParseCelebrationResponse {
  extractionId: string
  provider: 'gemini' | 'heuristic'
  celebrations: CelebrationCandidate[]
}

// ---------- AI: task polish (form path) & expense parsing ----------

/** "Improve with AI" on the task form: turn rough input into a clear, structured task. */
export interface PolishTaskRequest {
  title: string
  description?: string
  language: string
  timezone: string
  referenceTime: string
}
export interface PolishTaskResponse {
  extractionId: string
  provider: 'gemini' | 'heuristic'
  title: string
  description?: string
  categoryId?: string
  priority: Priority
  tags: string[]
  dueAt?: string
  /** Phrase the deadline came from, e.g. "by Friday" */
  dueAtPhrase?: string
  followUp?: { note: string; dueAt: string; urgency: Priority }
}

/** Who is a task for? The people come only from those under the caller. Business accounts only; nothing is assigned by this call. */
export interface SuggestAssigneesRequest {
  /** `sourceText`: what was actually said or typed, when the title is a cleaned-up version of it. */
  tasks: { key: string; title: string; description?: string; sourceText?: string }[]
  /** The writer already chose; the AI then only picks the people. */
  mode?: 'others' | 'me_and_others'
  language?: string
}
export interface AssigneeSuggestion {
  key: string
  mode: 'me' | 'others' | 'me_and_others'
  /** Ready to save: includes the caller unless `mode` is 'others'. */
  assigneeIds: string[]
  /** Who it is for, e.g. "Backend developers". */
  group?: string
  /** Others are meant, but nobody under the caller fits. */
  needsPeople: boolean
  confidence: number
}
export interface SuggestAssigneesResponse {
  /** Absent when nobody is under the caller (no AI run). */
  extractionId?: string
  provider: 'gemini' | 'heuristic'
  poolSize: number
  suggestions: AssigneeSuggestion[]
}

export interface ParseExpenseRequest {
  text: string
  language: string
  timezone: string
  referenceTime: string
  source: 'voice' | 'text'
}
export interface ParseExpenseResponse {
  extractionId: string
  provider: 'gemini' | 'heuristic'
  expenses: ExpenseCandidate[]
}

// ---------- Accounts: expenses (rough book) and income ----------
// `/income*` mirrors `/expenses*` exactly (same query, request and response shapes); see docs §10b/§10c.

export interface ExpenseQuery {
  from?: string
  to?: string
  category?: string[]
  /** 'team' requires expense.view_all (business) */
  scope?: 'mine' | 'team'
  userId?: string[]
  q?: string
  /** 'mine' scope only: narrow to personal or organizational entries (the team view only ever has organizational ones). */
  ownership?: Ownership
}
export interface CreateExpenseRequest {
  /** Idempotency key (offline queue retries). */
  clientId: string
  amount: number
  currency?: string
  /** Expense category for `/expenses`, income category for `/income`. */
  category: EntryCategory
  description: string
  spentOn: string
  paymentMethod?: string
  merchant?: string
  source: Expense['source']
  taskId?: string
  /** Optional: the workspace decides when omitted (business -> organizational, individual -> personal). */
  ownership?: Ownership
  extraction?: { extractionId: string; candidateId: string; corrections: string[] }
}
export type UpdateExpenseRequest = Partial<Omit<CreateExpenseRequest, 'clientId' | 'source' | 'extraction'>>
export interface ExpenseSummaryResponse {
  currency: string
  total: number
  count: number
  byCategory: { category: EntryCategory; total: number; count: number }[]
  byDay: { date: string; total: number }[]
  /** Team scope only */
  byUser?: { userId: string; name: string; total: number; count: number }[]
  /** Entries in other currencies are NOT part of the totals above; they are reported here instead. */
  otherCurrencies?: { currency: string; total: number; count: number }[]
}

// ---------- People: birthdays & work anniversaries ----------

export type CelebrationKind = 'birthday' | 'anniversary'

/** A date the user saved under "My birthdays & anniversaries" (private to them, every account type). */
export interface CelebrationEntry {
  id: string
  kind: CelebrationKind
  name: string
  month: number
  day: number
  /** Next occurrence, YYYY-MM-DD (the user's timezone). */
  date: string
  daysAway: number
  source: 'manual' | 'ai'
  createdAt: string
  /** Birth / wedding / start year, when given. */
  year?: number
  /** Age or number of years reached on `date`; only present when `year` is. */
  years?: number
  note?: string
}
export interface CreateCelebrationRequest {
  kind: CelebrationKind
  name: string
  month: number
  day: number
  year?: number | null
  note?: string | null
  source?: 'manual' | 'ai'
}
export type UpdateCelebrationRequest = Partial<Omit<CreateCelebrationRequest, 'source'>>

export interface CelebrationItem {
  userId: string
  name: string
  avatarColor: string
  designationName?: string
  departmentName?: string
  /** Next occurrence, YYYY-MM-DD (org timezone). Birth year is never exposed. */
  date: string
  daysAway: number
  /** Anniversaries: years completed on that date. */
  years?: number
}
export interface CelebrationsResponse {
  birthdays: CelebrationItem[]
  anniversaries: CelebrationItem[]
  /** Active members missing a date of birth / joining date (admins can fill them in). */
  missing: { dateOfBirth: number; joinedOn: number }
}

// ---------- Organization / admin ----------

export interface UpdateOrganizationRequest {
  name?: string
  currency?: string
  industry?: string
  branding?: Partial<Organization['branding']>
  whitelist?: Organization['whitelist']
  timezone?: string
  carryForward?: Organization['carryForward']
}

export interface UpsertCategoryRequest {
  name: string
  type: CategoryType
  prefix: string
  color: string
  active?: boolean
  /** Reset the numbering sequence (admin only). */
  nextSequence?: number
}

export interface InviteEmployeeRequest {
  name: string
  email: string
  phone?: string
  roleId: string
  designationId?: string
  dateOfBirth?: string
  joinedOn?: string
  departmentId?: string
  managerId?: string
}
export interface UpdateEmployeeRequest {
  dateOfBirth?: string | null
  joinedOn?: string | null
  name?: string
  phone?: string
  roleId?: string
  designationId?: string | null
  departmentId?: string | null
  managerId?: string | null
  active?: boolean
}

export interface UpsertRoleRequest {
  name: string
  description?: string
  baseRole: RoleDef['baseRole']
  permissions: Permission[]
}

export interface UpsertTeamRequest {
  name: string
  memberIds: string[]
}

export type UpsertNotificationRuleRequest = Omit<NotificationRule, 'id' | 'orgId'>

// ---------- Dashboards & reports ----------

export interface PersonalDashboardResponse {
  today: Task[]
  upcoming: Task[]
  overdue: Task[]
  followUps: (FollowUp & { taskTitle: string })[]
  stats: ProductivityStats
}

export interface ProductivityStats {
  completed: number
  pending: number
  overdue: number
  inProgress: number
  onTimeRate: number
  /** Last 14 days */
  trend: { date: string; completed: number; created: number }[]
}

export interface AdminDashboardResponse {
  totals: { total: number; pending: number; inProgress: number; completed: number; overdue: number; escalated: number }
  byCategory: { categoryId: string; name: string; color: string; count: number; overdue: number }[]
  byPriority: { priority: Priority; count: number }[]
  workload: { userId: string; name: string; open: number; overdue: number; completed: number; onTimeRate: number }[]
  alerts: { taskId: string; number?: string; title: string; kind: 'overdue' | 'aging' | 'escalated'; detail: string; assigneeNames: string[] }[]
  pendingExtensions: number
  followUps: { pending: number; done: number; rescheduled: number }
  carryForward: { tasks: number; aging: number }
}

export interface ReportQuery {
  from: string
  to: string
  categoryId?: string[]
  assigneeId?: string[]
  priority?: Priority[]
  status?: TaskStatus[]
  groupBy?: 'day' | 'week' | 'month'
}

export interface ReportResponse {
  summary: { total: number; completed: number; completionRate: number; avgTurnaroundHours: number; overdue: number; onTimeRate: number }
  turnaround: { period: string; avgHours: number }[]
  overdueTrend: { period: string; overdue: number; completed: number; created: number }[]
  byEmployee: { userId: string; name: string; assigned: number; completed: number; overdue: number; onTimeRate: number; avgTurnaroundHours: number }[]
  byCategory: { categoryId: string; name: string; assigned: number; completed: number; overdue: number; completionRate: number }[]
  rows: { number?: string; title: string; category?: string; assignees: string; priority: Priority; status: TaskStatus; dueAt?: string; completedAt?: string }[]
}

export type { AppNotification, Team }
