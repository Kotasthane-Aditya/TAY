package co.tay.app.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import co.tay.app.core.i18n.tr

// Domain models, mirrored from web/src/types/models.ts. They are @Serializable so the network layer, Room cache and
// outbox share one definition (no parallel DTO hierarchy). Every enum-typed property has a default so an unknown
// value from a newer server degrades instead of crashing (Json.coerceInputValues = true).

@Serializable enum class AccountType { @SerialName("individual") Individual, @SerialName("business") Business }

@Serializable
enum class SystemRole {
    @SerialName("individual") Individual,
    @SerialName("admin") Admin,
    @SerialName("manager") Manager,
    @SerialName("employee") Employee,
}

/** Permission strings are kept as plain strings so a new server-side permission never breaks parsing. */
object Perm {
    const val TASK_CREATE = "task.create"
    const val TASK_ASSIGN = "task.assign"
    const val TASK_BULK = "task.bulk"
    const val TASK_DELETE_ANY = "task.delete_any"
    const val TASK_VIEW_ALL = "task.view_all"
    const val EXTENSION_APPROVE = "extension.approve"
    const val EMPLOYEE_MANAGE = "employee.manage"
    const val ROLE_MANAGE = "role.manage"
    const val CATEGORY_MANAGE = "category.manage"
    const val ORG_MANAGE = "org.manage"
    const val BRANDING_MANAGE = "branding.manage"
    const val NOTIFICATION_RULES_MANAGE = "notification_rules.manage"
    const val REPORT_VIEW = "report.view"
    const val REPORT_EXPORT = "report.export"
    const val EXPENSE_VIEW_ALL = "expense.view_all"

    val ALL = listOf(
        TASK_CREATE, TASK_ASSIGN, TASK_BULK, TASK_DELETE_ANY, TASK_VIEW_ALL, EXTENSION_APPROVE, EMPLOYEE_MANAGE, ROLE_MANAGE,
        CATEGORY_MANAGE, ORG_MANAGE, BRANDING_MANAGE, NOTIFICATION_RULES_MANAGE, REPORT_VIEW, REPORT_EXPORT, EXPENSE_VIEW_ALL,
    )

    /** Business users holding any of these see the admin portal (authStore.ADMIN_PORTAL_PERMS). */
    val ADMIN_PORTAL = listOf(
        TASK_VIEW_ALL, TASK_ASSIGN, TASK_BULK, EMPLOYEE_MANAGE, CATEGORY_MANAGE, EXTENSION_APPROVE, REPORT_VIEW,
        ORG_MANAGE, BRANDING_MANAGE, ROLE_MANAGE, NOTIFICATION_RULES_MANAGE,
    )

    fun label(p: String): String = when (p) {
        TASK_CREATE -> tr("Create tasks")
        TASK_ASSIGN -> tr("Assign tasks")
        TASK_BULK -> tr("Bulk upload tasks")
        TASK_DELETE_ANY -> tr("Delete any task")
        TASK_VIEW_ALL -> tr("View all organisation tasks")
        EXTENSION_APPROVE -> tr("Approve deadline extensions")
        EMPLOYEE_MANAGE -> tr("Manage employees")
        ROLE_MANAGE -> tr("Manage roles & permissions")
        CATEGORY_MANAGE -> tr("Manage categories")
        ORG_MANAGE -> tr("Manage organisation settings")
        BRANDING_MANAGE -> tr("Manage branding")
        NOTIFICATION_RULES_MANAGE -> tr("Manage notification rules")
        REPORT_VIEW -> tr("View reports")
        REPORT_EXPORT -> tr("Export reports")
        EXPENSE_VIEW_ALL -> tr("View team expenses")
        else -> p
    }
}

@Serializable
data class NotificationPrefs(
    val push: Boolean = true,
    val email: Boolean = true,
    val sms: Boolean = false,
    val dailyDigest: Boolean = true,
)

@Serializable enum class MembershipStatus { @SerialName("active") Active, @SerialName("pending") Pending, @SerialName("rejected") Rejected, @SerialName("deactivated") Deactivated }

@Serializable
data class User(
    val id: String,
    val name: String,
    val email: String,
    val phone: String? = null,
    val accountType: AccountType = AccountType.Individual,
    val role: SystemRole = SystemRole.Individual,
    val roleId: String? = null,
    val permissions: List<String> = emptyList(),
    val orgId: String? = null,
    val departmentId: String? = null,
    val managerId: String? = null,
    /** YYYY-MM-DD */
    val dateOfBirth: String? = null,
    /** YYYY-MM-DD */
    val joinedOn: String? = null,
    val designationId: String? = null,
    val designationName: String? = null,
    val jobRole: String? = null,
    val reportsTo: String? = null,
    val membershipStatus: MembershipStatus? = null,
    val active: Boolean = true,
    val onboarded: Boolean = false,
    val language: String = "en-IN",
    val timezone: String = "UTC",
    val avatarColor: String = "#4f46e5",
    val notificationPrefs: NotificationPrefs = NotificationPrefs(),
    val createdAt: String = "",
) {
    val isBusiness: Boolean get() = accountType == AccountType.Business
    fun can(permission: String) = permission in permissions
    fun canAny(vararg perms: String) = perms.any { it in permissions }
    fun canAny(perms: Collection<String>) = perms.any { it in permissions }
    val canUseAdminPortal: Boolean get() = isBusiness && canAny(Perm.ADMIN_PORTAL)
}

@Serializable
data class Designation(
    val id: String,
    val orgId: String = "",
    val name: String,
    val parentId: String? = null,
    val level: Int = 0,
    val accessRoleId: String? = null,
    val status: DesignationStatus = DesignationStatus.Active,
    val createdBy: String? = null,
    val memberCount: Int = 0,
    val sortOrder: Int = 0,
)

@Serializable enum class DesignationStatus { @SerialName("active") Active, @SerialName("pending_review") PendingReview }

@Serializable
data class OrgInvite(
    val token: String,
    val enabled: Boolean = true,
    val requiresApproval: Boolean = true,
    val allowNewDesignations: Boolean = false,
    val defaultAccessRoleId: String = "",
    val uses: Int = 0,
    val createdAt: String = "",
    val createdBy: String? = null,
)

@Serializable
data class RoleDef(
    val id: String,
    val orgId: String = "",
    val name: String,
    val description: String? = null,
    val baseRole: SystemRole = SystemRole.Employee,
    val permissions: List<String> = emptyList(),
    val system: Boolean = false,
)

@Serializable
data class Branding(
    val appName: String = "",
    val primaryColor: String = "#4f46e5",
    /** `data:` URL */
    val logoDataUrl: String? = null,
)

@Serializable
data class WhitelistEntry(val id: String, val name: String, val identifier: String, val enabled: Boolean = true)

@Serializable
data class CarryForward(
    val enabled: Boolean = false,
    val period: CarryPeriod = CarryPeriod.Daily,
    val agingThreshold: Int = 3,
)

@Serializable enum class CarryPeriod { @SerialName("daily") Daily, @SerialName("weekly") Weekly }

@Serializable
data class Organization(
    val id: String,
    val name: String,
    val currency: String? = null,
    val industry: String? = null,
    val size: String? = null,
    val branding: Branding = Branding(),
    val whitelist: List<WhitelistEntry> = emptyList(),
    val timezone: String = "UTC",
    val carryForward: CarryForward = CarryForward(),
    val createdAt: String = "",
)

@Serializable enum class CategoryType { @SerialName("department") Department, @SerialName("project") Project, @SerialName("client") Client }

@Serializable
data class Category(
    val id: String,
    val orgId: String? = null,
    val ownerId: String? = null,
    val name: String,
    val type: CategoryType = CategoryType.Department,
    val prefix: String = "",
    val nextSequence: Int = 1,
    val color: String = "#64748b",
    val active: Boolean = true,
)

@Serializable
data class Team(val id: String, val orgId: String = "", val name: String, val memberIds: List<String> = emptyList())

@Serializable enum class Priority { @SerialName("high") High, @SerialName("medium") Medium, @SerialName("low") Low;
    val label: String get() = when (this) { High -> tr("High"); Medium -> tr("Medium"); Low -> tr("Low") }
    val wire: String get() = name.lowercase()
}

@Serializable enum class TaskStatus { @SerialName("pending") Pending, @SerialName("in_progress") InProgress, @SerialName("completed") Completed, @SerialName("overdue") Overdue;
    val label: String get() = when (this) { Pending -> tr("Pending"); InProgress -> tr("In progress"); Completed -> tr("Completed"); Overdue -> tr("Overdue") }
    val wire: String get() = when (this) { Pending -> "pending"; InProgress -> "in_progress"; Completed -> "completed"; Overdue -> "overdue" }
}

@Serializable enum class TaskSource { @SerialName("form") Form, @SerialName("voice") Voice, @SerialName("bulk") Bulk, @SerialName("integration") Integration }

@Serializable enum class AttachmentKind { @SerialName("attachment") Attachment, @SerialName("proof") Proof, @SerialName("voice") Voice }

@Serializable
data class Attachment(
    val id: String,
    val name: String,
    val size: Long = 0,
    val mimeType: String = "application/octet-stream",
    /** Short-lived signed URL. Refetch the task when it returns 403. */
    val url: String = "",
    val uploadedAt: String = "",
    val kind: AttachmentKind = AttachmentKind.Attachment,
)

@Serializable enum class FollowUpStatus { @SerialName("pending") Pending, @SerialName("done") Done, @SerialName("rescheduled") Rescheduled }

@Serializable
data class FollowUpHistory(
    val at: String = "",
    val from: String? = null,
    val to: String? = null,
    val status: FollowUpStatus = FollowUpStatus.Pending,
    val by: String = "",
)

@Serializable
data class FollowUp(
    val id: String,
    val taskId: String = "",
    val note: String = "",
    val dueAt: String = "",
    val urgency: Priority = Priority.Medium,
    val status: FollowUpStatus = FollowUpStatus.Pending,
    val aiGenerated: Boolean = false,
    val history: List<FollowUpHistory> = emptyList(),
)

@Serializable
data class Task(
    val id: String,
    val number: String? = null,
    val title: String,
    val description: String? = null,
    val categoryId: String? = null,
    val tags: List<String> = emptyList(),
    val priority: Priority = Priority.Medium,
    val status: TaskStatus = TaskStatus.Pending,
    val dueAt: String? = null,
    val reminderAt: String? = null,
    val snoozedUntil: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    val createdBy: String = "",
    val assigneeIds: List<String> = emptyList(),
    val teamId: String? = null,
    val orgId: String? = null,
    val source: TaskSource = TaskSource.Form,
    /** Stored kind: set by the server for individual accounts only (organisation accounts derive it, see [TaskKind]). */
    val kind: TaskKind? = null,
    val followUp: FollowUp? = null,
    val carryForwardCount: Int = 0,
    val attachments: List<Attachment> = emptyList(),
    val completedAt: String? = null,
    val completionNote: String? = null,
    val escalated: Boolean? = null,
    /** Optimistic concurrency token. The server answers 409 VERSION_CONFLICT when it does not match. */
    val version: Int = 0,
    /** Client-only: created or edited offline and not yet acknowledged by the server. */
    val pendingSync: Boolean = false,
)

@Serializable
enum class ActivityType {
    @SerialName("created") Created, @SerialName("updated") Updated, @SerialName("status_changed") StatusChanged,
    @SerialName("deadline_changed") DeadlineChanged, @SerialName("snoozed") Snoozed, @SerialName("assigned") Assigned,
    @SerialName("extension_requested") ExtensionRequested, @SerialName("extension_approved") ExtensionApproved,
    @SerialName("extension_rejected") ExtensionRejected, @SerialName("completed") Completed,
    @SerialName("carried_forward") CarriedForward, @SerialName("escalated") Escalated, @SerialName("follow_up") FollowUpEvent,
    @SerialName("comment") Comment, @SerialName("attachment") AttachmentEvent,
}

@Serializable data class ActivityMeta(val from: String? = null, val to: String? = null, val reason: String? = null)

@Serializable
data class ActivityEntry(
    val id: String,
    val taskId: String = "",
    val type: ActivityType = ActivityType.Updated,
    val actorId: String = "",
    val at: String = "",
    val message: String = "",
    val meta: ActivityMeta? = null,
)

@Serializable enum class ExtensionStatus { @SerialName("pending") Pending, @SerialName("approved") Approved, @SerialName("rejected") Rejected }

@Serializable
data class ExtensionRequest(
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
)

@Serializable enum class NotificationChannel { @SerialName("push") Push, @SerialName("email") Email, @SerialName("sms") Sms }

@Serializable
enum class NotificationEvent {
    @SerialName("task_assigned") TaskAssigned, @SerialName("task_updated") TaskUpdated,
    @SerialName("deadline_approaching") DeadlineApproaching, @SerialName("follow_up_due") FollowUpDue,
    @SerialName("task_overdue") TaskOverdue;

    val label: String get() = when (this) {
        TaskAssigned -> tr("Task assigned"); TaskUpdated -> tr("Task updated"); DeadlineApproaching -> tr("Deadline approaching")
        FollowUpDue -> tr("Follow-up due"); TaskOverdue -> tr("Task overdue")
    }
}

@Serializable
data class NotificationRule(
    val id: String,
    val orgId: String = "",
    val event: NotificationEvent = NotificationEvent.TaskAssigned,
    val channels: List<NotificationChannel> = emptyList(),
    val leadMinutes: Int = 0,
    val escalateAfterHours: Int? = null,
    val escalateTo: EscalateTo? = null,
    val enabled: Boolean = true,
)

@Serializable enum class EscalateTo { @SerialName("manager") Manager, @SerialName("admin") Admin }

/** `type` is NotificationEvent | 'extension' | 'system', so it stays a string. */
@Serializable
data class AppNotification(
    val id: String,
    val userId: String = "",
    val title: String = "",
    val body: String = "",
    val type: String = "system",
    val read: Boolean = false,
    val at: String = "",
    /** A web path such as `/app/tasks/<id>`; mapped to an Android destination by DeepLinks. */
    val link: String? = null,
)

/** What an Accounts entry is. Expenses and income share the model, the cache and the screen but never mix in a list. */
@Serializable
enum class EntryType(val wire: String) {
    @SerialName("expense") Expense("expense"),
    @SerialName("income") Income("income");

    companion object {
        /** Unknown / missing values are expenses: old servers and old cached rows only ever knew expenses. */
        fun fromWire(value: String?): EntryType = entries.firstOrNull { it.wire == value } ?: Expense
    }
}

/**
 * Whose money an Accounts entry is: the person's own ([Personal]) or the organisation's ([Organizational]). The server decides
 * when it is not told: business workspaces are organizational, individual ones personal ([defaultFor]).
 */
@Serializable
enum class Ownership(val wire: String) {
    @SerialName("personal") Personal("personal"),
    @SerialName("organizational") Organizational("organizational");

    companion object {
        /** Null for a missing or unknown value (an older server, an older cached row). */
        fun fromWire(value: String?): Ownership? = entries.firstOrNull { it.wire.equals(value?.trim(), ignoreCase = true) }

        /** The workspace rule the server applies when `ownership` is not sent. */
        fun defaultFor(accountType: AccountType?): Ownership = if (accountType == AccountType.Business) Organizational else Personal
    }
}

/**
 * One enum for both kinds of entry (the wire names are what the API uses). Expense categories are the first nine;
 * `salary..gift` are income-only; [Other] belongs to both. Always go through [forType] when offering a choice, so an
 * expense picker never shows income categories and vice versa.
 */
@Serializable
enum class ExpenseCategory(val label: String) {
    @SerialName("travel") Travel(tr("Travel")), @SerialName("food") Food(tr("Food")), @SerialName("fuel") Fuel(tr("Fuel")),
    @SerialName("office") Office(tr("Office")), @SerialName("utilities") Utilities(tr("Utilities")), @SerialName("client") Client(tr("Client")),
    @SerialName("medical") Medical(tr("Medical")), @SerialName("shopping") Shopping(tr("Shopping")), @SerialName("other") Other(tr("Other")),
    @SerialName("salary") Salary(tr("Salary")), @SerialName("business") Business(tr("Business")), @SerialName("freelance") Freelance(tr("Freelance")),
    @SerialName("investment") Investment(tr("Investment")), @SerialName("refund") Refund(tr("Refund")), @SerialName("gift") Gift(tr("Gift"));

    val wire: String get() = name.lowercase()

    fun isValidFor(type: EntryType): Boolean = this in forType(type)

    companion object {
        private val EXPENSE = listOf(Travel, Food, Fuel, Office, Utilities, Client, Medical, Shopping, Other)
        private val INCOME = listOf(Salary, Business, Freelance, Investment, Refund, Gift, Other)

        /** The categories offered for [type], in display order. */
        fun forType(type: EntryType): List<ExpenseCategory> = if (type == EntryType.Income) INCOME else EXPENSE
    }
}

@Serializable enum class ExpenseSource { @SerialName("text") Text, @SerialName("voice") Voice, @SerialName("form") Form }

@Serializable
data class Expense(
    val id: String,
    /** Missing on servers that predate income: those entries are expenses. */
    val type: EntryType = EntryType.Expense,
    /** Personal or organizational. Null on servers that predate it (and on old cached rows): [ownershipFor] gives the workspace default. */
    val ownership: Ownership? = null,
    val orgId: String? = null,
    val userId: String = "",
    val userName: String? = null,
    val amount: Double = 0.0,
    val currency: String = "INR",
    val category: ExpenseCategory = ExpenseCategory.Other,
    val description: String = "",
    val spentOn: String = "",
    val paymentMethod: String? = null,
    val merchant: String? = null,
    val source: ExpenseSource = ExpenseSource.Form,
    val taskId: String? = null,
    val createdAt: String = "",
    val updatedAt: String? = null,
    val pendingSync: Boolean = false,
) {
    /** What the entry is, for display and filtering: the stored value, else the rule of the account type the user has. */
    fun ownershipFor(accountType: AccountType?): Ownership = ownership ?: Ownership.defaultFor(accountType)
}

@Serializable
data class DirectoryEntry(
    val id: String,
    val name: String,
    val email: String = "",
    val phone: String? = null,
    val avatarColor: String = "#4f46e5",
    val active: Boolean = true,
    val role: SystemRole = SystemRole.Employee,
    val departmentId: String? = null,
    /** The person's post (see [Designation]); null for individuals and people without a post. */
    val designationId: String? = null,
    val designationName: String? = null,
    val jobRole: String? = null,
    val reportsTo: String? = null,
    val managerId: String? = null,
)

/** Server-side conflict payload holder (kept generic: the server sends the task copy in `error.current`). */
data class ConflictCopy(val raw: JsonElement)
