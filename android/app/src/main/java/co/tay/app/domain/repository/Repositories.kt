package co.tay.app.domain.repository

import co.tay.app.core.common.AppResult
import co.tay.app.core.sync.OutboxItem
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.remote.dto.*
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.*
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonObject

// Domain-layer contracts. ViewModels depend on these interfaces only; implementations live in data/repository and are
// bound by Hilt (di/RepositoryModule). Every call returns AppResult: failures are values, never thrown.

/** Result of an offline-capable command. [queued] = it was stored in the outbox and shows as "waiting to sync". */
data class QueuedResult<T>(val data: T, val queued: Boolean)

data class TaskList(val items: List<Task>, val total: Int, val fromCache: Boolean)
data class TaskDetail(val task: Task, val activity: List<ActivityEntry>, val extensions: List<ExtensionRequest>, val fromCache: Boolean)
data class ExpenseList(val items: List<Expense>, val fromCache: Boolean)

/** Outcome of creating an account. */
sealed interface RegisterResult {
    /** The account is active and the session is already stored: the user is signed in. */
    data object SignedIn : RegisterResult
    /** The server wants the phone/email verified first: a code was sent. */
    data class VerifyCode(val challenge: OtpChallenge) : RegisterResult
}

interface AuthRepository {
    /** [identifier] is an email address or a phone number. */
    suspend fun login(identifier: String, password: String): AppResult<User>
    /** [phone] is required; [email] is optional (null or blank = none). On [RegisterResult.SignedIn] the session is stored. */
    suspend fun register(name: String, email: String?, phone: String, password: String): AppResult<RegisterResult>
    /** On `kind == "session"` the session is stored and the user is signed in before this returns. */
    suspend fun verifyOtp(challengeId: String, code: String): AppResult<VerifyOtpResponse>
    suspend fun resendOtp(challengeId: String): AppResult<OtpChallenge>
    /** [identifier] is an email address (code by email) or a phone number (code by SMS). */
    suspend fun forgotPassword(identifier: String): AppResult<OtpChallenge>
    suspend fun resetPassword(resetToken: String, newPassword: String): AppResult<Unit>
    suspend fun signOut()
    suspend fun refreshProfile(): AppResult<User>
    /** Build the body with `patch { … }` so fields can be cleared with an explicit null. */
    suspend fun updateProfile(patch: JsonObject): AppResult<User>
    suspend fun onboard(request: OnboardingRequest): AppResult<User>
    suspend fun submitSupportTicket(name: String, email: String, subject: String, message: String): AppResult<SupportTicketResponse>
}

interface TaskRepository {
    /** Bumped after every task mutation / sync so list screens know to refetch (web `taskStore.revision`). */
    val revision: StateFlow<Int>
    suspend fun list(query: TaskQuery = TaskQuery()): AppResult<TaskList>
    /** Fetches every page (for Kanban / Calendar / dashboards). */
    suspend fun listAll(query: TaskQuery = TaskQuery()): AppResult<TaskList>
    suspend fun detail(id: String): AppResult<TaskDetail>

    suspend fun create(request: CreateTaskRequest): AppResult<QueuedResult<Task>>
    /** [patch] must NOT contain `version`; it is added from [task]. */
    suspend fun update(task: Task, patch: JsonObject): AppResult<QueuedResult<Task>>
    suspend fun setStatus(task: Task, status: TaskStatus): AppResult<QueuedResult<Task>>
    suspend fun complete(task: Task, note: String?, proofAttachmentIds: List<String>?): AppResult<QueuedResult<Task>>
    /** [target] is "reminder" or "deadline". */
    suspend fun snooze(task: Task, target: String, untilIso: String, reason: String?): AppResult<QueuedResult<Task>>
    suspend fun remove(task: Task): AppResult<QueuedResult<Boolean>>
    suspend fun requestExtension(task: Task, requestedDueAtIso: String, reason: String): AppResult<QueuedResult<ExtensionRequest>>

    // Online-only commands
    suspend fun assign(taskId: String, request: AssignTaskRequest): AppResult<Task>
    suspend fun comment(taskId: String, message: String): AppResult<Unit>
    suspend fun attach(taskId: String, attachmentIds: List<String>): AppResult<Task>
    suspend fun setFollowUp(taskId: String, note: String, dueAtIso: String, urgency: Priority?): AppResult<Task>
    suspend fun updateFollowUp(taskId: String, request: UpdateFollowUpRequest): AppResult<Task>
    suspend fun followUps(statuses: List<FollowUpStatus> = emptyList(), orgScope: Boolean = false): AppResult<List<FollowUpWithTask>>
    suspend fun bulkCreate(rows: List<BulkCreateRow>, dryRun: Boolean): AppResult<BulkCreateResponse>
}

interface ExpenseRepository {
    val revision: StateFlow<Int>
    suspend fun list(query: ExpenseQuery = ExpenseQuery()): AppResult<ExpenseList>
    suspend fun summary(query: ExpenseQuery = ExpenseQuery()): AppResult<ExpenseSummaryResponse>
    /** [type] picks the endpoint (`/expenses` or `/income`) and the outbox op; AI/voice callers only ever create expenses. */
    suspend fun create(request: CreateExpenseRequest, type: EntryType = EntryType.Expense): AppResult<QueuedResult<Expense>>
    suspend fun update(id: String, patch: JsonObject, type: EntryType = EntryType.Expense): AppResult<Expense>
    suspend fun remove(id: String, type: EntryType = EntryType.Expense): AppResult<Unit>
}

interface ExtensionRepository {
    /** [mine] = only my own requests; [statuses] empty = all. */
    suspend fun list(statuses: List<ExtensionStatus> = emptyList(), mine: Boolean = false): AppResult<List<ExtensionWithTask>>
    suspend fun decide(id: String, approve: Boolean, note: String?, approvedDueAtIso: String?): AppResult<ExtensionRequest>
}

interface AiRepository {
    suspend fun extract(request: ExtractRequest): AppResult<ExtractResponse>
    suspend fun polishTask(request: PolishTaskRequest): AppResult<PolishTaskResponse>
    /** Who under this person each task is for (business accounts). */
    suspend fun suggestAssignees(request: SuggestAssigneesRequest): AppResult<SuggestAssigneesResponse>
    suspend fun parseExpense(request: ParseExpenseRequest): AppResult<ParseExpenseResponse>
    suspend fun parseCelebration(request: ParseCelebrationRequest): AppResult<ParseCelebrationResponse>
    suspend fun feedback(request: AiFeedbackRequest): AppResult<Unit>

    // Server speech-to-text. Never queued offline: a failed transcription is surfaced to the caller, which keeps the audio in memory.
    suspend fun speechConfig(): AppResult<SpeechConfig>
    suspend fun setSpeechConsent(granted: Boolean, version: String): AppResult<SpeechConsent>
    suspend fun transcribe(wav: ByteArray, language: String, durationMs: Long): AppResult<TranscribeResponse>

    // Offline capture drafts (voice/text captured without connectivity, extracted when back online, then reviewed).
    fun observeDrafts(): Flow<List<DraftEntity>>
    suspend fun saveDraft(draft: DraftEntity)
    suspend fun getDraft(id: String): DraftEntity?
    suspend fun deleteDraft(id: String)
}

interface DashboardRepository {
    suspend fun personal(): AppResult<PersonalDashboardResponse>
    suspend fun admin(): AppResult<AdminDashboardResponse>
    suspend fun report(query: ReportQuery): AppResult<ReportResponse>
}

interface OrgRepository {
    suspend fun organization(): AppResult<Organization>
    suspend fun updateOrganization(patch: JsonObject): AppResult<Organization>
    suspend fun categories(): AppResult<List<Category>>
    suspend fun createCategory(request: UpsertCategoryRequest): AppResult<Category>
    suspend fun updateCategory(id: String, patch: JsonObject): AppResult<Category>
    suspend fun deleteCategory(id: String): AppResult<Unit>
    suspend fun employees(): AppResult<List<User>>
    suspend fun inviteEmployee(request: InviteEmployeeRequest): AppResult<User>
    suspend fun updateEmployee(id: String, patch: JsonObject): AppResult<User>
    suspend fun roles(): AppResult<List<RoleDef>>
    suspend fun createRole(request: UpsertRoleRequest): AppResult<RoleDef>
    suspend fun updateRole(id: String, patch: JsonObject): AppResult<RoleDef>
    suspend fun deleteRole(id: String): AppResult<Unit>
    suspend fun teams(): AppResult<List<Team>>
    suspend fun createTeam(request: UpsertTeamRequest): AppResult<Team>
    suspend fun updateTeam(id: String, patch: JsonObject): AppResult<Team>
    suspend fun deleteTeam(id: String): AppResult<Unit>
    suspend fun notificationRules(): AppResult<List<NotificationRule>>
    suspend fun updateNotificationRule(id: String, request: UpsertNotificationRuleRequest): AppResult<NotificationRule>
    suspend fun celebrations(days: Int = 30): AppResult<CelebrationsResponse>
}

/** The user's own birthdays & anniversaries (`/me/celebrations`). Online only: writes are never queued. */
interface CelebrationRepository {
    suspend fun list(): AppResult<List<MyCelebration>>
    suspend fun create(request: SaveCelebrationRequest): AppResult<MyCelebration>
    suspend fun update(id: String, patch: JsonObject): AppResult<MyCelebration>
    suspend fun delete(id: String): AppResult<Unit>
}

interface HierarchyRepository {
    suspend fun joinInfo(token: String): AppResult<JoinInfoResponse>
    /** For a signed-in caller a `session` result is accepted into the session store automatically. */
    suspend fun join(token: String, request: JoinRequest): AppResult<JoinResponse>
    suspend fun designations(): AppResult<List<Designation>>
    suspend fun createDesignation(request: UpsertDesignationRequest): AppResult<Designation>
    suspend fun updateDesignation(id: String, patch: JsonObject): AppResult<Designation>
    suspend fun deleteDesignation(id: String): AppResult<Unit>
    suspend fun mergeDesignation(id: String, targetId: String): AppResult<Unit>
    suspend fun invite(): AppResult<OrgInvite>
    suspend fun updateInvite(request: UpdateInviteRequest): AppResult<OrgInvite>
    suspend fun regenerateInvite(): AppResult<OrgInvite>
    suspend fun joinRequests(): AppResult<List<JoinRequestItem>>
    suspend fun decideJoinRequest(userId: String, request: DecideJoinRequest): AppResult<Unit>
}

interface NotificationRepository {
    suspend fun list(): AppResult<List<AppNotification>>
    suspend fun markRead(id: String): AppResult<Unit>
    suspend fun markAllRead(): AppResult<Unit>
}

/** Categories, people and teams used by dropdowns/pickers everywhere. Cached in Room so offline forms still work. */
interface LookupRepository {
    val categories: StateFlow<List<Category>>
    val people: StateFlow<List<DirectoryEntry>>
    val teams: StateFlow<List<Team>>
    /** The organisation's posts (hierarchy), so "all the Operations Executives" can be turned into the people who hold that post. */
    val designations: StateFlow<List<Designation>>
    suspend fun load(force: Boolean = false)
    fun category(id: String?): Category?
    fun person(id: String?): DirectoryEntry?
}

/** Sync center + background sync (web `syncStore`). */
interface SyncRepository {
    val items: Flow<List<OutboxItem>>
    val pendingCount: Flow<Int>
    val flushing: StateFlow<Boolean>
    val lastSyncAtMillis: StateFlow<Long?>
    suspend fun syncNow()
    suspend fun keepMine(seq: Long)
    suspend fun useServer(seq: Long)
    suspend fun retry(seq: Long)
    suspend fun discard(seq: Long)
}
