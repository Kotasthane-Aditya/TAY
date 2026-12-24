// Domain models shared by the client and the API contracts.
// Dates are ISO-8601 strings in UTC; the user's timezone is stored on the profile.

export type AccountType = 'individual' | 'business'
export type SystemRole = 'individual' | 'admin' | 'manager' | 'employee'

export const PERMISSIONS = [
  'task.create',
  'task.assign',
  'task.bulk',
  'task.delete_any',
  'task.view_all',
  'extension.approve',
  'employee.manage',
  'role.manage',
  'category.manage',
  'org.manage',
  'branding.manage',
  'notification_rules.manage',
  'report.view',
  'report.export',
  /** See every member's expense entries (team rough book). */
  'expense.view_all',
] as const
export type Permission = (typeof PERMISSIONS)[number]

export interface User {
  id: string
  name: string
  email: string
  phone?: string
  accountType: AccountType
  role: SystemRole
  /** Custom role (business accounts). Permissions are resolved server-side and echoed here. */
  roleId?: string
  permissions: Permission[]
  orgId?: string
  departmentId?: string
  managerId?: string
  /** YYYY-MM-DD. Only the day and month are shown to colleagues (birthday list). */
  dateOfBirth?: string
  /** YYYY-MM-DD date of joining this organisation (work anniversaries). */
  joinedOn?: string
  /** Post in the organisation hierarchy (e.g. "Finance Manager"). Separate from the access role. */
  designationId?: string
  designationName?: string
  /** Self-reported role/position in the company (e.g. "Junior Developer"). */
  jobRole?: string
  /** Self-reported person or role the user reports to (e.g. "Senior Developer"). */
  reportsTo?: string
  /** Business membership state; 'pending' = joined via link, awaiting admin approval. */
  membershipStatus?: MembershipStatus
  active: boolean
  onboarded: boolean
  language: string
  timezone: string
  avatarColor: string
  notificationPrefs: NotificationPrefs
  createdAt: string
}

export interface NotificationPrefs {
  push: boolean
  email: boolean
  sms: boolean
  dailyDigest: boolean
}

export type MembershipStatus = 'active' | 'pending' | 'rejected' | 'deactivated'

/**
 * A post/position in the organisation hierarchy ("CEO", "Head of HR", "Executive").
 * The tree is defined by parentId (the post this one reports to). Each post maps to an
 * access role (RBAC); posts created by employees while joining start as `pending_review`.
 */
export interface Designation {
  id: string
  orgId: string
  name: string
  parentId?: string
  /** Depth in the tree, 0 = top. Computed by the server. */
  level: number
  /** Access role granted to people holding this post once approved. Absent = org default (Employee). */
  accessRoleId?: string
  status: 'active' | 'pending_review'
  createdBy?: string
  memberCount: number
  sortOrder: number
}

/** Organisation join link that admins share offline with employees. */
export interface OrgInvite {
  /** Opaque token; the join URL is `${origin}/join/${token}`. */
  token: string
  enabled: boolean
  /** When true (default), joiners wait in the approval queue and get no access until approved. */
  requiresApproval: boolean
  /** Let joiners add a post that isn't in the hierarchy yet (created as pending_review). */
  allowNewDesignations: boolean
  /** Access role for people auto-admitted (approval off) and the pre-selection when approving. */
  defaultAccessRoleId: string
  uses: number
  createdAt: string
  createdBy?: string
}

export interface RoleDef {
  id: string
  orgId: string
  name: string
  description?: string
  baseRole: Exclude<SystemRole, 'individual'>
  permissions: Permission[]
  system: boolean
}

export interface Branding {
  appName: string
  primaryColor: string
  logoDataUrl?: string
}

export interface Organization {
  id: string
  name: string
  /** ISO 4217 currency used as the default for expenses, e.g. INR. */
  currency?: string
  industry?: string
  size?: string
  branding: Branding
  /** Source applications allowed to push tasks into this org (TM-063). */
  whitelist: WhitelistEntry[]
  timezone: string
  carryForward: { enabled: boolean; period: 'daily' | 'weekly'; agingThreshold: number }
  createdAt: string
}

export interface WhitelistEntry {
  id: string
  name: string
  identifier: string
  enabled: boolean
}

export type CategoryType = 'department' | 'project' | 'client'

export interface Category {
  id: string
  orgId?: string
  ownerId?: string
  name: string
  type: CategoryType
  /** Task number prefix, e.g. HR -> HR-0001 */
  prefix: string
  nextSequence: number
  color: string
  active: boolean
}

export interface Team {
  id: string
  orgId: string
  name: string
  memberIds: string[]
}

export type Priority = 'high' | 'medium' | 'low'
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'overdue'
export type TaskSource = 'form' | 'voice' | 'bulk' | 'integration'

export interface Attachment {
  id: string
  name: string
  size: number
  mimeType: string
  url: string
  uploadedAt: string
  kind: 'attachment' | 'proof' | 'voice'
}

export type FollowUpStatus = 'pending' | 'done' | 'rescheduled'

export interface FollowUp {
  id: string
  taskId: string
  note: string
  dueAt: string
  urgency: Priority
  status: FollowUpStatus
  aiGenerated: boolean
  history: { at: string; from?: string; to?: string; status: FollowUpStatus; by: string }[]
}

export interface Task {
  id: string
  /** Category-based number, e.g. HR-0001. Absent for uncategorised personal tasks. */
  number?: string
  title: string
  description?: string
  categoryId?: string
  tags: string[]
  priority: Priority
  status: TaskStatus
  dueAt?: string
  reminderAt?: string
  snoozedUntil?: string
  createdAt: string
  updatedAt: string
  createdBy: string
  assigneeIds: string[]
  teamId?: string
  orgId?: string
  source: TaskSource
  /** Individual accounts only: the kind stored on the task. Business accounts derive it (see lib/taskKind). */
  kind?: 'individual' | 'organizational'
  followUp?: FollowUp
  carryForwardCount: number
  attachments: Attachment[]
  completedAt?: string
  completionNote?: string
  escalated?: boolean
  /** Optimistic concurrency token used by offline sync conflict detection. */
  version: number
  /** Client-only: task created offline and not yet acknowledged by the server. */
  pendingSync?: boolean
}

export type ActivityType =
  | 'created'
  | 'updated'
  | 'status_changed'
  | 'deadline_changed'
  | 'snoozed'
  | 'assigned'
  | 'extension_requested'
  | 'extension_approved'
  | 'extension_rejected'
  | 'completed'
  | 'carried_forward'
  | 'escalated'
  | 'follow_up'
  | 'comment'
  | 'attachment'

export interface ActivityEntry {
  id: string
  taskId: string
  type: ActivityType
  actorId: string
  at: string
  message: string
  meta?: { from?: string; to?: string; reason?: string }
}

export type ExtensionStatus = 'pending' | 'approved' | 'rejected'

export interface ExtensionRequest {
  id: string
  taskId: string
  requestedBy: string
  currentDueAt?: string
  requestedDueAt: string
  reason: string
  status: ExtensionStatus
  decidedBy?: string
  decidedAt?: string
  decisionNote?: string
  createdAt: string
}

export type NotificationChannel = 'push' | 'email' | 'sms'
export type NotificationEvent = 'task_assigned' | 'task_updated' | 'deadline_approaching' | 'follow_up_due' | 'task_overdue'

export interface NotificationRule {
  id: string
  orgId: string
  event: NotificationEvent
  channels: NotificationChannel[]
  /** Minutes before the deadline (deadline events) or repeat frequency in minutes. */
  leadMinutes: number
  escalateAfterHours?: number
  escalateTo?: 'manager' | 'admin'
  enabled: boolean
}

export interface AppNotification {
  id: string
  userId: string
  title: string
  body: string
  type: NotificationEvent | 'extension' | 'system'
  read: boolean
  at: string
  link?: string
}

export const EXPENSE_CATEGORIES = ['travel', 'food', 'fuel', 'office', 'utilities', 'client', 'medical', 'shopping', 'other'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

/** Income uses its own category list; expense and income categories never mix. */
export const INCOME_CATEGORIES = ['salary', 'business', 'freelance', 'investment', 'refund', 'gift', 'other'] as const
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number]

/** An Accounts entry is either money spent or money received. */
export type EntryType = 'expense' | 'income'

/** Whose money it is: the person's own (`personal`) or the organization's (`organizational`). Older servers omit it: the account type decides. */
export type Ownership = 'personal' | 'organizational'
export type EntryCategory = ExpenseCategory | IncomeCategory

/**
 * Accounts entry. Despite the name it is either an expense ("I spent 450 on a taxi to the client")
 * or income ("received 50,000 salary"); `type` tells which. Old data and servers omit it = 'expense'.
 */
export interface Expense {
  id: string
  type?: EntryType
  /** Missing on older servers: treat as the account-type default (business -> organizational, individual -> personal). */
  ownership?: Ownership
  orgId?: string
  userId: string
  userName?: string
  amount: number
  /** ISO 4217, e.g. INR */
  currency: string
  category: EntryCategory
  description: string
  /** YYYY-MM-DD (the date spent, or received for income) */
  spentOn: string
  paymentMethod?: string
  merchant?: string
  source: 'text' | 'voice' | 'form'
  taskId?: string
  createdAt: string
  updatedAt?: string
  /** Client-only: created offline, not yet synced. */
  pendingSync?: boolean
}

export interface SupportTicket {
  id: string
  name: string
  email: string
  subject: string
  message: string
  createdAt: string
}

export type MeetingMode = 'online' | 'in_person'
export type MeetingStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled'

export interface Meeting {
  id: string
  userId: string
  orgId?: string
  title: string
  agenda: string
  mode: MeetingMode
  meetingLink?: string
  location?: string
  participants: string[]
  startAt: string
  endAt: string
  status: MeetingStatus
  notes: string
  createdAt: string
  updatedAt: string
}

export type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled'

export interface Appointment {
  id: string
  userId: string
  orgId?: string
  title: string
  withPerson: string
  contactInfo?: string
  venue?: string
  scheduledAt: string
  durationMinutes: number
  status: AppointmentStatus
  notes: string
  createdAt: string
  updatedAt: string
}
