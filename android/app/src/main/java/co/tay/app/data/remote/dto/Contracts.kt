package co.tay.app.data.remote.dto

import co.tay.app.core.common.Ids
import co.tay.app.domain.model.*
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// REST contract (web/src/api/contracts.ts, verified against backend/src/routes/*). Request bodies that need
// explicit JSON nulls (clearing a field) are built with JsonPatch instead of these classes.

@Serializable data class Page<T>(val items: List<T> = emptyList(), val page: Int = 1, val pageSize: Int = 0, val total: Int = 0)

// ---------- Auth ----------

/** Sign in with an email address ([email]) or a phone number ([phone]) plus the password; the unused one is omitted. */
@Serializable data class LoginRequest(val email: String? = null, val phone: String? = null, val password: String)

@Serializable
data class AuthSession(
    val accessToken: String,
    val refreshToken: String,
    val expiresAt: String = "",
    val user: User,
    val organization: Organization? = null,
)

@Serializable data class RefreshRequest(val refreshToken: String)
/** The refresh endpoint returns a full session; only the tokens are needed. */
@Serializable data class RefreshResponse(val accessToken: String, val refreshToken: String, val expiresAt: String = "")

/** The phone number is required; [email] is optional and omitted (explicitNulls = false) when the person gave none. */
@Serializable data class RegisterRequest(val name: String, val email: String? = null, val phone: String, val password: String)

@Serializable
data class OtpChallenge(
    val challengeId: String,
    /** "email" or "sms": where the code was sent. */
    val channel: String = "email",
    val destinationMasked: String = "",
    val expiresAt: String = "",
    /** Development servers only (EXPOSE_DEV_OTP=true). */
    val devCode: String? = null,
)

@Serializable data class VerifyOtpRequest(val challengeId: String, val code: String)
@Serializable data class ResendOtpRequest(val challengeId: String)
/** Reset by email (code by email) or by phone number (code by SMS): exactly one of [email] / [phone] is sent. */
@Serializable data class ForgotPasswordRequest(val email: String? = null, val phone: String? = null)
@Serializable data class ResetPasswordRequest(val resetToken: String, val newPassword: String)
@Serializable data class LogoutRequest(val refreshToken: String? = null)
@Serializable data class OkResponse(val ok: Boolean = true)

/**
 * POST /auth/register answers with either a signed-in session (`kind == "session"`, the default) or, when the server
 * requires verification, an OTP challenge (challenge fields present, no `kind`).
 */
@Serializable
data class RegisterResponse(
    val kind: String? = null,
    val session: AuthSession? = null,
    val challengeId: String? = null,
    val channel: String? = null,
    val destinationMasked: String? = null,
    val expiresAt: String? = null,
    val devCode: String? = null,
) {
    fun otpChallenge(): OtpChallenge? = challengeId?.let { OtpChallenge(it, channel ?: "email", destinationMasked ?: "", expiresAt ?: "", devCode) }
}

/** `kind`: "session" | "reset" | "pending" (joined a company via link and waiting for admin approval). */
@Serializable
data class VerifyOtpResponse(
    val kind: String,
    val session: AuthSession? = null,
    val resetToken: String? = null,
    val organizationName: String? = null,
)

@Serializable
data class OnboardingOrganization(val name: String, val industry: String? = null, val size: String? = null)

@Serializable
data class OnboardingRequest(
    val accountType: AccountType,
    val language: String,
    val timezone: String,
    val organization: OnboardingOrganization? = null,
)

@Serializable data class MeResponse(val user: User, val organization: Organization? = null)
@Serializable data class OnboardingResponse(val user: User, val organization: Organization? = null, val session: AuthSession? = null)

// ---------- Join link & hierarchy ----------

@Serializable
data class JoinOrganization(val name: String, val appName: String = "", val primaryColor: String = "#4f46e5", val logoDataUrl: String? = null)

@Serializable
data class JoinDesignation(val id: String, val name: String, val parentId: String? = null, val level: Int = 0)

@Serializable data class JoinDepartment(val id: String, val name: String)

@Serializable
data class JoinInfoResponse(
    val organization: JoinOrganization,
    val designations: List<JoinDesignation> = emptyList(),
    val departments: List<JoinDepartment> = emptyList(),
    val requiresApproval: Boolean = true,
    val allowNewDesignations: Boolean = false,
)

@Serializable data class NewDesignation(val name: String, val parentId: String? = null)

@Serializable
data class JoinRequest(
    val name: String? = null,
    val email: String? = null,
    val phone: String? = null,
    val password: String? = null,
    val designationId: String? = null,
    val newDesignation: NewDesignation? = null,
    val departmentId: String? = null,
    val dateOfBirth: String? = null,
    val joinedOn: String? = null,
)

/** `kind`: "otp" (OtpChallenge fields present) | "session" | "pending". */
@Serializable
data class JoinResponse(
    val kind: String,
    val challengeId: String? = null,
    val channel: String? = null,
    val destinationMasked: String? = null,
    val expiresAt: String? = null,
    val devCode: String? = null,
    val session: AuthSession? = null,
    val organizationName: String? = null,
) {
    fun otpChallenge(): OtpChallenge? = challengeId?.let { OtpChallenge(it, channel ?: "email", destinationMasked ?: "", expiresAt ?: "", devCode) }
}

@Serializable
data class UpsertDesignationRequest(val name: String, val parentId: String? = null, val accessRoleId: String? = null, val sortOrder: Int? = null)

@Serializable data class MergeDesignationRequest(val targetId: String)

@Serializable
data class UpdateInviteRequest(
    val enabled: Boolean? = null,
    val requiresApproval: Boolean? = null,
    val allowNewDesignations: Boolean? = null,
    val defaultAccessRoleId: String? = null,
)

@Serializable
data class JoinRequestItem(
    val userId: String,
    val name: String,
    val email: String = "",
    val phone: String? = null,
    val designationId: String? = null,
    val designationName: String? = null,
    val designationPending: Boolean = false,
    val departmentId: String? = null,
    val requestedAt: String = "",
)

@Serializable
data class DecideJoinRequest(
    val decision: String,
    val accessRoleId: String? = null,
    val designationId: String? = null,
    val managerId: String? = null,
    val departmentId: String? = null,
    val note: String? = null,
)

// ---------- Tasks ----------

/** Query for GET /tasks. Lists are sent as repeated parameters. */
data class TaskQuery(
    val q: String? = null,
    val status: List<TaskStatus> = emptyList(),
    val priority: List<Priority> = emptyList(),
    val categoryId: List<String> = emptyList(),
    val assigneeId: List<String> = emptyList(),
    /** "mine" | "assigned" | "org" (org needs task.view_all). Legacy: a server that knows [kind] ignores it when [kind] is set. */
    val scope: String? = null,
    /** "individual" | "organizational" (every account; see [co.tay.app.domain.model.TaskKind]). */
    val kind: String? = null,
    val dueFrom: String? = null,
    val dueTo: String? = null,
    val tag: String? = null,
    /** dueAt | -dueAt | priority | -updatedAt | createdAt */
    val sort: String? = null,
    val page: Int? = null,
    val pageSize: Int? = null,
)

@Serializable
data class FollowUpInput(val note: String, val dueAt: String, val urgency: Priority = Priority.Medium, val aiGenerated: Boolean = false)

@Serializable
data class ExtractionLink(val extractionId: String, val candidateId: String, val corrections: List<String> = emptyList())

@Serializable
data class CreateTaskRequest(
    /** Idempotency key: lets the offline queue retry without duplicating the task. */
    val clientId: String = Ids.uid("c"),
    val title: String,
    val description: String? = null,
    val categoryId: String? = null,
    val numberOverride: String? = null,
    val tags: List<String>? = null,
    val priority: Priority = Priority.Medium,
    val dueAt: String? = null,
    val reminderAt: String? = null,
    val assigneeIds: List<String>? = null,
    val teamId: String? = null,
    /** Individual accounts only (stored on the task); organisation accounts leave it null. */
    val kind: co.tay.app.domain.model.TaskKind? = null,
    val source: TaskSource = TaskSource.Form,
    val followUp: FollowUpInput? = null,
    val attachmentIds: List<String>? = null,
    val extraction: ExtractionLink? = null,
)

@Serializable
data class SnoozeTaskRequest(val version: Int, val target: String, val until: String, val reason: String? = null)

@Serializable
data class CompleteTaskRequest(val version: Int, val note: String? = null, val proofAttachmentIds: List<String>? = null)

@Serializable
data class AssignTaskRequest(val assigneeIds: List<String>, val teamId: String? = null, val mode: String, val note: String? = null)

@Serializable data class CommentRequest(val message: String)
@Serializable data class AttachRequest(val attachmentIds: List<String>)
@Serializable data class FollowUpUpsert(val note: String, val dueAt: String, val urgency: Priority? = null)

@Serializable
data class UpdateFollowUpRequest(val status: FollowUpStatus? = null, val dueAt: String? = null, val note: String? = null)

@Serializable
data class BulkCreateRow(
    val rowNumber: Int,
    val title: String,
    val description: String? = null,
    val category: String? = null,
    val priority: String? = null,
    val dueDate: String? = null,
    val assigneeEmails: String? = null,
    val tags: String? = null,
)

@Serializable data class BulkCreateRequest(val rows: List<BulkCreateRow>, val dryRun: Boolean)

@Serializable
data class BulkRowResult(
    val rowNumber: Int,
    val ok: Boolean,
    val taskId: String? = null,
    val number: String? = null,
    val errors: List<String> = emptyList(),
)

@Serializable data class BulkCreateResponse(val created: Int = 0, val failed: Int = 0, val results: List<BulkRowResult> = emptyList())

@Serializable
data class TaskDetailResponse(
    val task: Task,
    val activity: List<ActivityEntry> = emptyList(),
    val extensions: List<ExtensionRequest> = emptyList(),
)

@Serializable
data class FollowUpWithTask(
    val id: String,
    val taskId: String = "",
    val note: String = "",
    val dueAt: String = "",
    val urgency: Priority = Priority.Medium,
    val status: FollowUpStatus = FollowUpStatus.Pending,
    val aiGenerated: Boolean = false,
    val history: List<FollowUpHistory> = emptyList(),
    val taskTitle: String = "",
    val taskNumber: String? = null,
)

// ---------- Uploads ----------

@Serializable
data class UploadResponse(val id: String, val name: String, val size: Long = 0, val mimeType: String = "", val url: String = "")

// ---------- Extensions ----------

@Serializable data class CreateExtensionRequest(val taskId: String, val requestedDueAt: String, val reason: String)
@Serializable data class DecideExtensionRequest(val decision: String, val note: String? = null, val approvedDueAt: String? = null)

@Serializable
data class ExtensionTaskSummary(
    val id: String,
    val number: String? = null,
    val title: String = "",
    val priority: Priority = Priority.Medium,
    val status: TaskStatus = TaskStatus.Pending,
    val dueAt: String? = null,
)

@Serializable
data class ExtensionWithTask(
    val id: String,
    val taskId: String = "",
    val requestedBy: String = "",
    val currentDueAt: String? = null,
    val requestedDueAt: String = "",
    val reason: String = "",
    val status: ExtensionStatus = ExtensionStatus.Pending,
    val decidedBy: String? = null,
    val decidedAt: String? = null,
    val decisionNote: String? = null,
    val createdAt: String = "",
    val task: ExtensionTaskSummary? = null,
    val requesterName: String = "",
)

// ---------- AI ----------

/**
 * `POST /ai/transcribe` (multilingual voice contract §5). Every field after [durationMs] is additive and optional, so
 * older servers and the legacy `transcriptHint` echo (`processingStatus = "client_transcript"`) still decode.
 * [confidence] is no longer returned by the server: treat it as absent.
 */
@Serializable
data class TranscribeResponse(
    val transcript: String = "",
    /** Legacy field: detectedLanguage ?? requested language (when not auto) ?? "". */
    val language: String = "",
    val confidence: Double? = null,
    val durationMs: Long = 0,
    /** Present only when the language was reliably determined (auto mode). Never a confidence number. */
    val detectedLanguage: String? = null,
    val requestedLanguage: String? = null,
    val languageUncertain: Boolean = false,
    val suggestedLanguage: String? = null,
    val possiblyIncomplete: Boolean = false,
    val transcriptionProvider: String? = null,
    val transcriptionModel: String? = null,
    val processingStatus: String? = null,
)

/** `GET /ai/speech/config` (contract §3). */
@Serializable
data class SpeechConfig(
    val enabled: Boolean = false,
    /** `disabled` | `not_configured` | `consent_storage_unavailable` when [enabled] is false. */
    val reason: String? = null,
    val provider: String? = null,
    val model: String? = null,
    val languages: List<String> = emptyList(),
    val limits: SpeechLimits = SpeechLimits(),
    val consent: SpeechConsent = SpeechConsent(),
)

@Serializable
data class SpeechLimits(val maxDurationSeconds: Int = 120, val maxUploadBytes: Long = 10_485_760)

@Serializable
data class SpeechConsent(
    val required: Boolean = true,
    val version: String = "",
    /** `granted` | `not_granted` | `withdrawn`. */
    val status: String = SpeechConsent.NOT_GRANTED,
    val grantedAt: String? = null,
    val disclosure: SpeechDisclosure = SpeechDisclosure(),
) {
    /** True when no consent is needed or the user has granted it. */
    val satisfied: Boolean get() = !required || status == GRANTED
    val granted: Boolean get() = status == GRANTED

    companion object {
        const val GRANTED = "granted"
        const val NOT_GRANTED = "not_granted"
        const val WITHDRAWN = "withdrawn"
    }
}

@Serializable
data class SpeechDisclosure(val title: String = "", val body: String = "", val bullets: List<String> = emptyList())

/** `PUT /ai/speech/consent` body (contract §4). */
@Serializable
data class SpeechConsentRequest(val granted: Boolean, val version: String)

@Serializable
data class ExtractRequest(
    val text: String,
    val language: String,
    val timezone: String,
    val referenceTime: String,
    val source: String,
    val multi: Boolean = true,
)

@Serializable data class ScoredString(val value: String = "", val confidence: Double = 0.0)
@Serializable data class ScoredStrings(val value: List<String> = emptyList(), val confidence: Double = 0.0)
@Serializable data class ScoredPriority(val value: Priority = Priority.Medium, val confidence: Double = 0.0)
@Serializable data class ScoredNumber(val value: Double = 0.0, val confidence: Double = 0.0)
@Serializable data class ScoredExpenseCategory(val value: ExpenseCategory = ExpenseCategory.Other, val confidence: Double = 0.0)

@Serializable data class DeadlineAlternative(val label: String, val value: String)

@Serializable
data class CandidateDeadline(
    val value: String? = null,
    val phrase: String? = null,
    val confidence: Double = 0.0,
    val ambiguous: Boolean = false,
    val alternatives: List<DeadlineAlternative> = emptyList(),
)

@Serializable data class CandidateCategory(val categoryId: String? = null, val label: String? = null, val confidence: Double = 0.0)

@Serializable
data class CandidateFollowUp(
    val required: Boolean = false,
    val cue: String? = null,
    val note: String? = null,
    val dueAt: String? = null,
    val urgency: Priority? = null,
    val confidence: Double = 0.0,
)

@Serializable
data class TaskCandidate(
    val candidateId: String,
    val sourceText: String = "",
    val actionItem: ScoredString = ScoredString(),
    val description: String? = null,
    val deadline: CandidateDeadline = CandidateDeadline(),
    val category: CandidateCategory = CandidateCategory(),
    val tags: ScoredStrings = ScoredStrings(),
    val priority: ScoredPriority = ScoredPriority(),
    val followUp: CandidateFollowUp = CandidateFollowUp(),
)

@Serializable
data class ExpenseCandidate(
    val candidateId: String,
    val sourceText: String = "",
    val amount: ScoredNumber = ScoredNumber(),
    val currency: String = "INR",
    val category: ScoredExpenseCategory = ScoredExpenseCategory(),
    val description: ScoredString = ScoredString(),
    val spentOn: ScoredString = ScoredString(),
    val merchant: String? = null,
    val paymentMethod: String? = null,
    /** `expense` | `income`. Older servers only know expenses; an unknown value falls back to expense (coerceInputValues). */
    val type: EntryType = EntryType.Expense,
    /** `personal` | `organizational` when the sentence says so; null: the account type decides. Unknown values read as null. */
    val ownership: Ownership? = null,
)

@Serializable
data class ExtractResponse(
    val extractionId: String = "",
    val modelVersion: String = "",
    val promptVersion: String = "",
    val latencyMs: Long = 0,
    /** "gemini" | "heuristic" */
    val provider: String? = null,
    val candidates: List<TaskCandidate> = emptyList(),
    val expenses: List<ExpenseCandidate> = emptyList(),
    /** Birthdays / anniversaries the assistant heard ("remind me on 31 Dec to wish Aditya"). Absent on older servers. */
    val celebrations: List<CelebrationCandidate> = emptyList(),
    val discardedText: String? = null,
)

@Serializable
data class PolishTaskRequest(val title: String, val description: String? = null, val language: String, val timezone: String, val referenceTime: String)

@Serializable data class PolishFollowUp(val note: String = "", val dueAt: String = "", val urgency: Priority = Priority.Medium)

@Serializable
data class PolishTaskResponse(
    val extractionId: String = "",
    val provider: String = "heuristic",
    val title: String = "",
    val description: String? = null,
    val categoryId: String? = null,
    val priority: Priority = Priority.Medium,
    val tags: List<String> = emptyList(),
    val dueAt: String? = null,
    val dueAtPhrase: String? = null,
    val followUp: PolishFollowUp? = null,
)

/** Who a task is for. */
@Serializable
enum class AudienceMode {
    @SerialName("me") Me, @SerialName("others") Others, @SerialName("me_and_others") MeAndOthers,
}

@Serializable data class AudienceTask(val key: String, val title: String, val description: String? = null, val sourceText: String? = null)

/** [mode] is set when the person already chose "Only others" or "Me & others"; the assistant then only finds the people. */
@Serializable data class SuggestAssigneesRequest(val tasks: List<AudienceTask>, val mode: AudienceMode? = null, val language: String? = null)

@Serializable
data class AudienceSuggestion(
    val key: String,
    val mode: AudienceMode = AudienceMode.Me,
    val assigneeIds: List<String> = emptyList(),
    val group: String? = null,
    val needsPeople: Boolean = false,
    val confidence: Double = 1.0,
)

@Serializable data class SuggestAssigneesResponse(val provider: String = "heuristic", val poolSize: Int = 0, val suggestions: List<AudienceSuggestion> = emptyList())

@Serializable
data class ParseExpenseRequest(val text: String, val language: String, val timezone: String, val referenceTime: String, val source: String)

@Serializable
data class ParseCelebrationRequest(val text: String, val language: String, val timezone: String, val referenceTime: String, val source: String)

@Serializable
data class ParseCelebrationResponse(val extractionId: String = "", val provider: String = "heuristic", val celebrations: List<CelebrationCandidate> = emptyList())

@Serializable
data class ParseExpenseResponse(val extractionId: String = "", val provider: String = "heuristic", val expenses: List<ExpenseCandidate> = emptyList())

@Serializable
data class AiFeedbackRequest(val extractionId: String, val candidateId: String, val corrections: List<String>, val accepted: Boolean)

// ---------- Expenses ----------

data class ExpenseQuery(
    /** Which prefix to call (`/expenses` or `/income`). Never mixed in one request. */
    val type: EntryType = EntryType.Expense,
    val from: String? = null,
    val to: String? = null,
    val category: List<ExpenseCategory> = emptyList(),
    /** "mine" | "team" (team needs expense.view_all) */
    val scope: String? = null,
    val userId: List<String> = emptyList(),
    val q: String? = null,
    /** Narrows `scope=mine` to personal or organizational entries (the server ignores it for the team scope). Null: both. */
    val ownership: Ownership? = null,
)

@Serializable
data class CreateExpenseRequest(
    val clientId: String = Ids.uid("c"),
    val amount: Double,
    val currency: String? = null,
    val category: ExpenseCategory,
    val description: String,
    val spentOn: String,
    val paymentMethod: String? = null,
    val merchant: String? = null,
    val source: ExpenseSource = ExpenseSource.Form,
    val taskId: String? = null,
    val extraction: ExtractionLink? = null,
    /** Omitted (null) lets the server decide by workspace, which is what older servers do anyway. */
    val ownership: Ownership? = null,
)

@Serializable data class ExpenseByCategory(val category: ExpenseCategory = ExpenseCategory.Other, val total: Double = 0.0, val count: Int = 0)
@Serializable data class ExpenseByDay(val date: String = "", val total: Double = 0.0)
@Serializable data class ExpenseOtherCurrency(val currency: String = "", val total: Double = 0.0, val count: Int = 0)
@Serializable data class ExpenseByUser(val userId: String = "", val name: String = "", val total: Double = 0.0, val count: Int = 0)

@Serializable
data class ExpenseSummaryResponse(
    val currency: String = "INR",
    val total: Double = 0.0,
    val count: Int = 0,
    val byCategory: List<ExpenseByCategory> = emptyList(),
    val byDay: List<ExpenseByDay> = emptyList(),
    val byUser: List<ExpenseByUser>? = null,
    /** Entries in other currencies; the server leaves them out of every total above. */
    val otherCurrencies: List<ExpenseOtherCurrency> = emptyList(),
)

// ---------- People ----------

@Serializable
data class CelebrationItem(
    val userId: String,
    val name: String,
    val avatarColor: String = "#4f46e5",
    val designationName: String? = null,
    val departmentName: String? = null,
    val date: String = "",
    val daysAway: Int = 0,
    val years: Int? = null,
)

@Serializable data class MissingDates(val dateOfBirth: Int = 0, val joinedOn: Int = 0)

@Serializable
data class CelebrationsResponse(
    val birthdays: List<CelebrationItem> = emptyList(),
    val anniversaries: List<CelebrationItem> = emptyList(),
    val missing: MissingDates = MissingDates(),
)

// ---------- Organisation / admin ----------

@Serializable
data class UpsertCategoryRequest(
    val name: String,
    val type: CategoryType,
    val prefix: String,
    val color: String,
    val active: Boolean? = null,
    val nextSequence: Int? = null,
)

@Serializable
data class InviteEmployeeRequest(
    val name: String,
    val email: String,
    val phone: String? = null,
    val roleId: String,
    val designationId: String? = null,
    val dateOfBirth: String? = null,
    val joinedOn: String? = null,
    val departmentId: String? = null,
    val managerId: String? = null,
)

@Serializable
data class UpsertRoleRequest(val name: String, val description: String? = null, val baseRole: SystemRole, val permissions: List<String>)

@Serializable data class UpsertTeamRequest(val name: String, val memberIds: List<String>)

@Serializable
data class UpsertNotificationRuleRequest(
    val event: NotificationEvent,
    val channels: List<NotificationChannel>,
    val leadMinutes: Int,
    val escalateAfterHours: Int? = null,
    val escalateTo: EscalateTo? = null,
    val enabled: Boolean,
)

@Serializable
data class SupportTicketRequest(val name: String, val email: String, val subject: String, val message: String)
@Serializable data class SupportTicketResponse(val id: String = "", val reference: String = "")

// ---------- Dashboards & reports ----------

@Serializable
data class ProductivityTrendPoint(val date: String = "", val completed: Int = 0, val created: Int = 0)

@Serializable
data class ProductivityStats(
    val completed: Int = 0,
    val pending: Int = 0,
    val overdue: Int = 0,
    val inProgress: Int = 0,
    val onTimeRate: Double = 0.0,
    val trend: List<ProductivityTrendPoint> = emptyList(),
)

@Serializable
data class PersonalDashboardResponse(
    val today: List<Task> = emptyList(),
    val upcoming: List<Task> = emptyList(),
    val overdue: List<Task> = emptyList(),
    val followUps: List<FollowUpWithTask> = emptyList(),
    val stats: ProductivityStats = ProductivityStats(),
)

@Serializable
data class AdminTotals(
    val total: Int = 0, val pending: Int = 0, val inProgress: Int = 0, val completed: Int = 0, val overdue: Int = 0, val escalated: Int = 0,
)

@Serializable data class AdminByCategory(val categoryId: String = "", val name: String = "", val color: String = "#64748b", val count: Int = 0, val overdue: Int = 0)
@Serializable data class AdminByPriority(val priority: Priority = Priority.Medium, val count: Int = 0)
@Serializable data class AdminWorkload(val userId: String = "", val name: String = "", val open: Int = 0, val overdue: Int = 0, val completed: Int = 0, val onTimeRate: Double = 0.0)

@Serializable
data class AdminAlert(
    val taskId: String = "",
    val number: String? = null,
    val title: String = "",
    /** overdue | aging | escalated */
    val kind: String = "overdue",
    val detail: String = "",
    val assigneeNames: List<String> = emptyList(),
)

@Serializable data class AdminFollowUps(val pending: Int = 0, val done: Int = 0, val rescheduled: Int = 0)
@Serializable data class AdminCarryForward(val tasks: Int = 0, val aging: Int = 0)

@Serializable
data class AdminDashboardResponse(
    val totals: AdminTotals = AdminTotals(),
    val byCategory: List<AdminByCategory> = emptyList(),
    val byPriority: List<AdminByPriority> = emptyList(),
    val workload: List<AdminWorkload> = emptyList(),
    val alerts: List<AdminAlert> = emptyList(),
    val pendingExtensions: Int = 0,
    val followUps: AdminFollowUps = AdminFollowUps(),
    val carryForward: AdminCarryForward = AdminCarryForward(),
)

data class ReportQuery(
    val from: String,
    val to: String,
    val categoryId: List<String> = emptyList(),
    val assigneeId: List<String> = emptyList(),
    val priority: List<Priority> = emptyList(),
    val status: List<TaskStatus> = emptyList(),
    /** day | week | month */
    val groupBy: String? = null,
)

@Serializable
data class ReportSummary(
    val total: Int = 0, val completed: Int = 0, val completionRate: Double = 0.0, val avgTurnaroundHours: Double = 0.0,
    val overdue: Int = 0, val onTimeRate: Double = 0.0,
)

@Serializable data class TurnaroundPoint(val period: String = "", val avgHours: Double = 0.0)
@Serializable data class OverdueTrendPoint(val period: String = "", val overdue: Int = 0, val completed: Int = 0, val created: Int = 0)

@Serializable
data class ReportByEmployee(
    val userId: String = "", val name: String = "", val assigned: Int = 0, val completed: Int = 0, val overdue: Int = 0,
    val onTimeRate: Double = 0.0, val avgTurnaroundHours: Double = 0.0,
)

@Serializable
data class ReportByCategory(
    val categoryId: String = "", val name: String = "", val assigned: Int = 0, val completed: Int = 0, val overdue: Int = 0,
    val completionRate: Double = 0.0,
)

@Serializable
data class ReportRow(
    val number: String? = null,
    val title: String = "",
    val category: String? = null,
    val assignees: String = "",
    val priority: Priority = Priority.Medium,
    val status: TaskStatus = TaskStatus.Pending,
    val dueAt: String? = null,
    val completedAt: String? = null,
)

@Serializable
data class ReportResponse(
    val summary: ReportSummary = ReportSummary(),
    val turnaround: List<TurnaroundPoint> = emptyList(),
    val overdueTrend: List<OverdueTrendPoint> = emptyList(),
    val byEmployee: List<ReportByEmployee> = emptyList(),
    val byCategory: List<ReportByCategory> = emptyList(),
    val rows: List<ReportRow> = emptyList(),
)

// ---- interface language preference (GET/PUT /user/preferences) ----
@Serializable data class UserPreferencesResponse(val language: String? = null)
@Serializable data class UpdateUserPreferencesRequest(val language: String)

// ---------- My birthdays & anniversaries (`/me/celebrations`, private to the user, every account type) ----------

/** One saved date. [kind] is "birthday" | "anniversary"; [date] is the next occurrence, [years] the age / years reached on it (only when a year was given). */
@Serializable
data class MyCelebration(
    val id: String,
    val kind: String = "birthday",
    val name: String = "",
    val month: Int = 1,
    val day: Int = 1,
    val year: Int? = null,
    val years: Int? = null,
    val note: String? = null,
    val date: String = "",
    val daysAway: Int = 0,
    /** "manual" | "ai" */
    val source: String = "manual",
    val createdAt: String = "",
)

@Serializable
data class MyCelebrationsResponse(val items: List<MyCelebration> = emptyList())

@Serializable
data class SaveCelebrationRequest(
    val kind: String,
    val name: String,
    val month: Int,
    val day: Int,
    val year: Int? = null,
    val note: String? = null,
    val source: String = "manual",
)

/**
 * A birthday / anniversary the assistant found. Parsed leniently: each field may arrive plain (`"name": "Aditya"`) or as a
 * scored object (`"name": {"value": "Aditya", "confidence": 0.9}`, like the expense candidate), and a missing month/day can be
 * read from a `date` ("2026-12-31" or "12-31"). An older server simply has no candidates.
 */
@Serializable(with = CelebrationCandidateSerializer::class)
data class CelebrationCandidate(
    val candidateId: String = "",
    val kind: String = "birthday",
    val name: String = "",
    val month: Int = 0,
    val day: Int = 0,
    val year: Int? = null,
    val note: String? = null,
    val confidence: Double? = null,
    val sourceText: String = "",
)

@Serializable
internal data class CelebrationCandidateWire(
    val candidateId: String = "",
    val kind: String = "birthday",
    val name: String = "",
    val month: Int = 0,
    val day: Int = 0,
    val year: Int? = null,
    val note: String? = null,
    val confidence: Double? = null,
    val sourceText: String = "",
)

object CelebrationCandidateSerializer : kotlinx.serialization.KSerializer<CelebrationCandidate> {
    override val descriptor: kotlinx.serialization.descriptors.SerialDescriptor = CelebrationCandidateWire.serializer().descriptor

    override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: CelebrationCandidate) {
        encoder.encodeSerializableValue(
            CelebrationCandidateWire.serializer(),
            CelebrationCandidateWire(value.candidateId, value.kind, value.name, value.month, value.day, value.year, value.note, value.confidence, value.sourceText),
        )
    }

    override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): CelebrationCandidate {
        val input = decoder as? kotlinx.serialization.json.JsonDecoder ?: error("CelebrationCandidate is JSON only")
        return fromJson(input.decodeJsonElement())
    }

    /** Pure and total: whatever the server sent, this returns a candidate (blank name / zero month mean "needs review"). */
    fun fromJson(element: kotlinx.serialization.json.JsonElement): CelebrationCandidate {
        val o = element as? kotlinx.serialization.json.JsonObject ?: return CelebrationCandidate()
        fun prim(key: String): kotlinx.serialization.json.JsonPrimitive? {
            val v = o[key]
            val inner = (v as? kotlinx.serialization.json.JsonObject)?.get("value") ?: v
            return (inner as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it !is kotlinx.serialization.json.JsonNull }
        }
        fun str(key: String) = prim(key)?.content?.trim()?.takeIf { it.isNotEmpty() }
        fun int(key: String) = prim(key)?.let { it.content.trim().toIntOrNull() ?: it.content.trim().toDoubleOrNull()?.toInt() }
        var month = int("month") ?: 0
        var day = int("day") ?: 0
        if (month == 0 || day == 0) {
            str("date")?.let { Regex("^(?:\\d{4}-)?(\\d{1,2})-(\\d{1,2})$").find(it) }?.let { m ->
                month = m.groupValues[1].toInt(); day = m.groupValues[2].toInt()
            }
        }
        val confidence = (o["confidence"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.toDoubleOrNull()
            ?: ((o["confidence"] as? kotlinx.serialization.json.JsonObject)?.get("value") as? kotlinx.serialization.json.JsonPrimitive)?.content?.toDoubleOrNull()
        return CelebrationCandidate(
            candidateId = str("candidateId").orEmpty(), kind = str("kind")?.lowercase().orEmpty().ifEmpty { "birthday" },
            name = str("name").orEmpty(), month = month, day = day, year = int("year")?.takeIf { it > 0 }, note = str("note"),
            confidence = confidence, sourceText = str("sourceText").orEmpty(),
        )
    }
}

@Serializable
data class MeetingDto(
    val id: String,
    val userId: String = "",
    val orgId: String? = null,
    val title: String = "",
    val agenda: String = "",
    val mode: String = "online",
    val meetingLink: String? = null,
    val location: String? = null,
    val participants: List<String> = emptyList(),
    val startAt: String = "",
    val endAt: String = "",
    val status: String = "scheduled",
    val notes: String = "",
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class MeetingsResponse(val items: List<MeetingDto> = emptyList())

@Serializable
data class UpsertMeetingRequest(
    val title: String,
    val agenda: String? = null,
    val mode: String = "online",
    val meetingLink: String? = null,
    val location: String? = null,
    val participants: List<String> = emptyList(),
    val startAt: String,
    val endAt: String,
    val status: String? = null,
    val notes: String? = null,
)

@Serializable
data class AppointmentDto(
    val id: String,
    val userId: String = "",
    val orgId: String? = null,
    val title: String = "",
    val withPerson: String = "",
    val contactInfo: String? = null,
    val venue: String? = null,
    val scheduledAt: String = "",
    val durationMinutes: Int = 30,
    val status: String = "pending",
    val notes: String = "",
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class AppointmentsResponse(val items: List<AppointmentDto> = emptyList())

@Serializable
data class UpsertAppointmentRequest(
    val title: String,
    val withPerson: String,
    val contactInfo: String? = null,
    val venue: String? = null,
    val scheduledAt: String,
    val durationMinutes: Int = 30,
    val status: String? = null,
    val notes: String? = null,
)

@Serializable
data class ParseAppointmentRequest(
    val text: String,
    val language: String? = null,
    val timezone: String? = null,
    val referenceTime: String? = null,
    val source: String = "text",
)

@Serializable
data class ParsedAppointmentDto(
    val title: String = "",
    val withPerson: String = "",
    val contactInfo: String? = null,
    val venue: String? = null,
    val scheduledAt: String = "",
    val durationMinutes: Int = 30,
    val notes: String? = null,
)

@Serializable
data class ParseAppointmentResponse(
    val extractionId: String = "",
    val provider: String = "heuristic",
    val appointment: ParsedAppointmentDto = ParsedAppointmentDto(),
)

@Serializable
data class ParsedMeetingDto(
    val title: String = "",
    val agenda: String? = null,
    val mode: String = "online",
    val location: String? = null,
    val participants: List<String> = emptyList(),
    val startAt: String = "",
    val endAt: String = "",
    val notes: String? = null,
)

@Serializable
data class ParseMeetingResponse(
    val extractionId: String = "",
    val provider: String = "heuristic",
    val meeting: ParsedMeetingDto = ParsedMeetingDto(),
)
