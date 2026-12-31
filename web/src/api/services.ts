// Typed service layer. Components and stores call these, never `http` directly.
import { http } from './http'
import type * as C from './contracts'
import { onlyType, withEntryType } from '@/lib/accounts'
import type {
  AppNotification,
  Appointment,
  AppointmentStatus,
  Category,
  Designation,
  EntryType,
  Expense,
  ExtensionRequest,
  Meeting,
  MeetingMode,
  MeetingStatus,
  FollowUp,
  NotificationRule,
  OrgInvite,
  Organization,
  RoleDef,
  Task,
  Team,
  User,
} from '@/types/models'

export interface DirectoryEntry {
  id: string
  name: string
  email: string
  phone?: string
  avatarColor: string
  active: boolean
  role: User['role']
  departmentId?: string
  managerId?: string
  /** The person's post (see `hierarchyApi.list`); absent for individuals and people without a post. */
  designationId?: string
  designationName?: string
  jobRole?: string
  reportsTo?: string
}

export type ExtensionWithTask = ExtensionRequest & {
  task: Pick<Task, 'id' | 'number' | 'title' | 'priority' | 'status' | 'dueAt'>
  requesterName: string
}

export type FollowUpWithTask = FollowUp & { taskTitle: string; taskNumber?: string }

export const authApi = {
  login: (b: C.LoginRequest) => http.post<C.AuthSession>('/auth/login', b),
  register: (b: C.RegisterRequest) => http.post<C.RegisterResponse>('/auth/register', b),
  verifyOtp: (b: C.VerifyOtpRequest) => http.post<C.VerifyOtpResponse>('/auth/otp/verify', b),
  resendOtp: (challengeId: string) => http.post<C.OtpChallenge>('/auth/otp/resend', { challengeId }),
  forgotPassword: (b: C.ForgotPasswordRequest) => http.post<C.OtpChallenge>('/auth/password/forgot', b),
  resetPassword: (b: C.ResetPasswordRequest) => http.post<{ ok: true }>('/auth/password/reset', b),
  logout: (refreshToken?: string | null) => http.post<{ ok: true }>('/auth/logout', { refreshToken: refreshToken ?? undefined }),
  me: () => http.get<{ user: User; organization?: Organization }>('/me'),
  updateProfile: (b: C.UpdateProfileRequest) => http.patch<User>('/me', b),
  /** Real API also returns `session`: a new token scoped to the workspace just created. */
  onboard: (b: C.OnboardingRequest) => http.post<{ user: User; organization?: Organization; session?: C.AuthSession }>('/me/onboarding', b),
  directory: () => http.get<DirectoryEntry[]>('/directory'),
}

export const taskApi = {
  list: (q: C.TaskQuery = {}) => http.get<C.Page<Task>>('/tasks', q as Record<string, unknown>),
  get: (id: string) => http.get<C.TaskDetailResponse>(`/tasks/${id}`),
  create: (b: C.CreateTaskRequest) => http.post<Task>('/tasks', b),
  update: (id: string, b: C.UpdateTaskRequest) => http.patch<Task>(`/tasks/${id}`, b),
  remove: (id: string) => http.delete<{ ok: true }>(`/tasks/${id}`),
  snooze: (id: string, b: C.SnoozeTaskRequest) => http.post<Task>(`/tasks/${id}/snooze`, b),
  complete: (id: string, b: C.CompleteTaskRequest) => http.post<Task>(`/tasks/${id}/complete`, b),
  assign: (id: string, b: C.AssignTaskRequest) => http.post<Task>(`/tasks/${id}/assign`, b),
  comment: (id: string, message: string) => http.post<{ ok: true }>(`/tasks/${id}/comments`, { message }),
  attach: (id: string, attachmentIds: string[]) => http.post<Task>(`/tasks/${id}/attachments`, { attachmentIds }),
  setFollowUp: (id: string, b: { note: string; dueAt: string; urgency?: Task['priority'] }) => http.put<Task>(`/tasks/${id}/follow-up`, b),
  updateFollowUp: (id: string, b: C.UpdateFollowUpRequest) => http.patch<Task>(`/tasks/${id}/follow-up`, b),
  followUps: (q: { status?: string[]; scope?: 'org' } = {}) => http.get<FollowUpWithTask[]>('/follow-ups', q),
  bulk: (b: C.BulkCreateRequest) => http.post<C.BulkCreateResponse>('/tasks/bulk', b),
}

export const uploadApi = {
  upload(file: File) {
    const form = new FormData()
    form.append('file', file)
    return http.upload<C.UploadResponse>('/uploads', form)
  },
}

export const extensionApi = {
  list: (q: { status?: string[]; mine?: boolean } = {}) => http.get<ExtensionWithTask[]>('/extensions', q),
  create: (b: C.CreateExtensionRequest) => http.post<ExtensionRequest>('/extensions', b),
  decide: (id: string, b: C.DecideExtensionRequest) => http.post<ExtensionRequest>(`/extensions/${id}/decision`, b),
}

function audioFilename(audio: Blob) {
  const t = audio.type.toLowerCase()
  if (t.includes('wav')) return 'intake.wav'
  if (t.includes('ogg')) return 'intake.ogg'
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'intake.m4a'
  if (t.includes('mpeg') || t.includes('mp3')) return 'intake.mp3'
  return 'intake.webm'
}

export const aiApi = {
  /**
   * Uploads recorded audio for server-side speech-to-text. `language` is 'auto' or one hint code (never two).
   * `transcriptHint` is legacy and only used by the mock server; the real flow never sends it.
   */
  transcribe(audio: Blob, language: string, durationMs: number, transcriptHint?: string) {
    const form = new FormData()
    form.append('audio', audio, audioFilename(audio))
    form.append('language', language)
    form.append('client', 'web')
    form.append('durationMs', String(Math.round(durationMs)))
    if (transcriptHint) form.append('transcriptHint', transcriptHint)
    return http.upload<C.TranscribeResponse>('/ai/transcribe', form)
  },
  speechConfig: () => http.get<C.SpeechConfig>('/ai/speech/config'),
  setSpeechConsent: (granted: boolean, version: string) => http.put<C.SpeechConsent>('/ai/speech/consent', { granted, version }),
  extract: (b: C.ExtractRequest) => http.post<C.ExtractResponse>('/ai/extract', b),
  /** 'Improve with AI' on the task form. Never saves anything. */
  polishTask: (b: C.PolishTaskRequest) => http.post<C.PolishTaskResponse>('/ai/polish-task', b),
  /** Only me / only others / me and others, plus the matching people under the caller. Never assigns anything. */
  suggestAssignees: (b: C.SuggestAssigneesRequest) => http.post<C.SuggestAssigneesResponse>('/ai/suggest-assignees', b),
  /** Turns 'spent 450 on a cab' into expense candidates for confirmation. */
  parseExpense: (b: C.ParseExpenseRequest) => http.post<C.ParseExpenseResponse>('/ai/parse-expense', b),
  /** Turns 'remind me on 31 Dec to wish Aditya happy birthday' into birthday / anniversary candidates for confirmation. */
  parseCelebration: (b: C.ParseCelebrationRequest) => http.post<C.ParseCelebrationResponse>('/ai/parse-celebration', b),
  /** Reports which fields the user corrected, for accuracy KPIs and model tuning (TM-046/TM-081). */
  feedback: (b: { extractionId: string; candidateId: string; corrections: string[]; accepted: boolean }) => http.post<{ ok: true }>('/ai/feedback', b),
  bulkCreateEntries: (b: { entries: unknown[]; idempotencyKey?: string }) => http.post<{ created: number; failed: number; results: { index: number; type: string; ok: boolean; id?: string; created?: boolean; errors?: string[] }[] }>('/ai/entries/bulk-create', b),
}

/**
 * Accounts entries. `/expenses*` only ever returns expenses and `/income*` only income; both are also
 * filtered by `type` here (a missing type = expense) so an old or misbehaving server can't leak one into the other.
 * 'team' scope needs expense.view_all (it covers team income too) and is read-only.
 */
function entryApiFor(type: EntryType) {
  const prefix = type === 'income' ? '/income' : '/expenses'
  const norm = (e: Expense): Expense => withEntryType(e, type)
  return {
    list: async (q: C.ExpenseQuery = {}) => onlyType(await http.get<Expense[]>(prefix, q as Record<string, unknown>), type).map(norm),
    create: async (b: C.CreateExpenseRequest) => norm(await http.post<Expense>(prefix, b)),
    update: async (id: string, b: C.UpdateExpenseRequest) => norm(await http.patch<Expense>(`${prefix}/${id}`, b)),
    remove: (id: string) => http.delete<{ ok: true }>(`${prefix}/${id}`),
    summary: (q: C.ExpenseQuery = {}) => http.get<C.ExpenseSummaryResponse>(`${prefix}/summary`, q as Record<string, unknown>),
  }
}
export const expenseApi = entryApiFor('expense')
export const incomeApi = entryApiFor('income')
export const entryApi = (type: EntryType) => (type === 'income' ? incomeApi : expenseApi)

/** Birthdays & work anniversaries (business; employee.manage or task.view_all). */
export const peopleApi = {
  celebrations: (days = 30) => http.get<C.CelebrationsResponse>('/people/celebrations', { days }),
}

/** "My birthdays & anniversaries": the caller's own saved dates (every account type). Saving the same entry twice returns the existing one. */
export const celebrationsApi = {
  list: async () => (await http.get<{ items: C.CelebrationEntry[] }>('/me/celebrations')).items,
  create: (b: C.CreateCelebrationRequest) => http.post<C.CelebrationEntry>('/me/celebrations', b),
  update: (id: string, b: C.UpdateCelebrationRequest) => http.patch<C.CelebrationEntry>(`/me/celebrations/${id}`, b),
  remove: (id: string) => http.delete<{ ok: true }>(`/me/celebrations/${id}`),
}

export const dashboardApi = {
  personal: () => http.get<C.PersonalDashboardResponse>('/dashboard/personal'),
  admin: () => http.get<C.AdminDashboardResponse>('/dashboard/admin'),
}

export const reportApi = {
  run: (q: C.ReportQuery) => http.get<C.ReportResponse>('/reports', q as unknown as Record<string, unknown>),
}

export const orgApi = {
  get: () => http.get<Organization>('/org'),
  update: (b: C.UpdateOrganizationRequest) => http.patch<Organization>('/org', b),
  categories: () => http.get<Category[]>('/categories'),
  createCategory: (b: C.UpsertCategoryRequest) => http.post<Category>('/categories', b),
  updateCategory: (id: string, b: Partial<C.UpsertCategoryRequest>) => http.patch<Category>(`/categories/${id}`, b),
  deleteCategory: (id: string) => http.delete<{ ok: true }>(`/categories/${id}`),
  employees: () => http.get<User[]>('/employees'),
  inviteEmployee: (b: C.InviteEmployeeRequest) => http.post<User>('/employees', b),
  updateEmployee: (id: string, b: C.UpdateEmployeeRequest) => http.patch<User>(`/employees/${id}`, b),
  roles: () => http.get<RoleDef[]>('/roles'),
  createRole: (b: C.UpsertRoleRequest) => http.post<RoleDef>('/roles', b),
  updateRole: (id: string, b: Partial<C.UpsertRoleRequest>) => http.patch<RoleDef>(`/roles/${id}`, b),
  deleteRole: (id: string) => http.delete<{ ok: true }>(`/roles/${id}`),
  teams: () => http.get<Team[]>('/teams'),
  createTeam: (b: C.UpsertTeamRequest) => http.post<Team>('/teams', b),
  updateTeam: (id: string, b: Partial<C.UpsertTeamRequest>) => http.patch<Team>(`/teams/${id}`, b),
  deleteTeam: (id: string) => http.delete<{ ok: true }>(`/teams/${id}`),
  rules: () => http.get<NotificationRule[]>('/notification-rules'),
  updateRule: (id: string, b: C.UpsertNotificationRuleRequest) => http.put<NotificationRule>(`/notification-rules/${id}`, b),
}

/** Public join link (works signed-in or anonymous; the bearer token is sent when present). */
export const joinApi = {
  info: (token: string) => http.get<C.JoinInfoResponse>(`/join/${encodeURIComponent(token)}`),
  join: (token: string, b: C.JoinRequest) => http.post<C.JoinResponse>(`/join/${encodeURIComponent(token)}`, b),
}

/** Organisation hierarchy (posts/designations), the join link and the join-request queue. */
export const hierarchyApi = {
  list: () => http.get<Designation[]>('/designations'),
  create: (b: C.UpsertDesignationRequest) => http.post<Designation>('/designations', b),
  update: (id: string, b: C.UpdateDesignationRequest) => http.patch<Designation>(`/designations/${id}`, b),
  remove: (id: string) => http.delete<{ ok: true }>(`/designations/${id}`),
  merge: (id: string, b: C.MergeDesignationRequest) => http.post<{ ok: true }>(`/designations/${id}/merge`, b),
  invite: () => http.get<OrgInvite>('/org/invite'),
  updateInvite: (b: C.UpdateInviteRequest) => http.patch<OrgInvite>('/org/invite', b),
  regenerateInvite: () => http.post<OrgInvite>('/org/invite/regenerate'),
  joinRequests: () => http.get<C.JoinRequestItem[]>('/join-requests'),
  decide: (userId: string, b: C.DecideJoinRequest) => http.post<{ ok: true }>(`/join-requests/${userId}/decision`, b),
}

export const notificationApi = {
  list: () => http.get<AppNotification[]>('/notifications'),
  read: (id: string) => http.post<{ ok: true }>(`/notifications/${id}/read`),
  readAll: () => http.post<{ ok: true }>('/notifications/read-all'),
}

export const supportApi = {
  createTicket: (b: { name: string; email: string; subject: string; message: string }) => http.post<{ id: string; reference: string }>('/support/tickets', b),
}

export interface UpsertMeetingBody {
  title: string
  agenda?: string | null
  mode: MeetingMode
  meetingLink?: string | null
  location?: string | null
  participants: string[]
  startAt: string
  endAt: string
  status?: MeetingStatus
  notes?: string | null
}

export interface ParsedMeeting {
  title: string
  agenda?: string
  mode: MeetingMode
  location?: string
  participants: string[]
  startAt: string
  endAt: string
  notes?: string
}

export const meetingsApi = {
  list: (params?: { status?: string; q?: string }) => http.get<{ items: Meeting[] }>('/meetings', params),
  create: (b: UpsertMeetingBody) => http.post<Meeting>('/meetings', b),
  update: (id: string, b: Partial<UpsertMeetingBody>) => http.patch<Meeting>(`/meetings/${id}`, b),
  remove: (id: string) => http.delete<{ ok: true }>(`/meetings/${id}`),
  parse: (b: { text: string; language?: string; timezone?: string; referenceTime?: string; source?: 'voice' | 'text' }) =>
    http.post<{ extractionId: string; provider: string; meeting: ParsedMeeting }>('/ai/parse-meeting', b),
}

export interface UpsertAppointmentBody {
  title: string
  withPerson: string
  contactInfo?: string | null
  venue?: string | null
  scheduledAt: string
  durationMinutes: number
  status?: AppointmentStatus
  notes?: string | null
}

export interface ParsedAppointment {
  title: string
  withPerson: string
  contactInfo?: string
  venue?: string
  scheduledAt: string
  durationMinutes: number
  notes?: string
}

export const appointmentsApi = {
  list: (params?: { status?: string; q?: string }) => http.get<{ items: Appointment[] }>('/appointments', params),
  create: (b: UpsertAppointmentBody) => http.post<Appointment>('/appointments', b),
  update: (id: string, b: Partial<UpsertAppointmentBody>) => http.patch<Appointment>(`/appointments/${id}`, b),
  remove: (id: string) => http.delete<{ ok: true }>(`/appointments/${id}`),
  parse: (b: { text: string; language?: string; timezone?: string; referenceTime?: string; source?: 'voice' | 'text' }) =>
    http.post<{ extractionId: string; provider: 'gemini' | 'heuristic'; appointment: ParsedAppointment }>('/ai/parse-appointment', b),
}
