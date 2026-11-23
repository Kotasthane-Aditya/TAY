package co.tay.app.core.sync

import co.tay.app.data.remote.dto.CompleteTaskRequest
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.CreateExtensionRequest
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.SnoozeTaskRequest
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Task
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** A queued mutation (web `OutboxOp`). Serialised into `outbox.payload` with a `type` discriminator. */
@Serializable
sealed interface OutboxOp {
    @Serializable @SerialName("task.create") data class TaskCreate(val body: CreateTaskRequest) : OutboxOp
    /** [patch] already contains the `version` the edit was based on. */
    @Serializable @SerialName("task.update") data class TaskUpdate(val taskId: String, val patch: JsonObject) : OutboxOp
    @Serializable @SerialName("task.complete") data class TaskComplete(val taskId: String, val body: CompleteTaskRequest) : OutboxOp
    @Serializable @SerialName("task.snooze") data class TaskSnooze(val taskId: String, val body: SnoozeTaskRequest) : OutboxOp
    @Serializable @SerialName("task.delete") data class TaskDelete(val taskId: String) : OutboxOp
    @Serializable @SerialName("extension.create") data class ExtensionCreate(val body: CreateExtensionRequest) : OutboxOp
    @Serializable @SerialName("expense.create") data class ExpenseCreate(val body: CreateExpenseRequest) : OutboxOp
    /** Income create: its own op (and endpoint). Payloads queued before income existed have no such op and stay expenses. */
    @Serializable @SerialName("income.create") data class IncomeCreate(val body: CreateExpenseRequest) : OutboxOp

    /** The entry type an entry-creating op produces; null for every other op. */
    val entryTypeOrNull: EntryType?
        get() = when (this) {
            is ExpenseCreate -> EntryType.Expense
            is IncomeCreate -> EntryType.Income
            else -> null
        }

    /** The body of an entry-creating op (expense or income); null for every other op. */
    val createBodyOrNull: CreateExpenseRequest?
        get() = when (this) {
            is ExpenseCreate -> body
            is IncomeCreate -> body
            else -> null
        }

    /** The task this op edits, when it edits one. */
    val taskIdOrNull: String?
        get() = when (this) {
            is TaskUpdate -> taskId
            is TaskComplete -> taskId
            is TaskSnooze -> taskId
            is TaskDelete -> taskId
            else -> null
        }

    /** Same op rebased onto [version] (used by "Keep mine" after a conflict). Null when the op carries no version. */
    fun withVersion(version: Int): OutboxOp? = when (this) {
        is TaskUpdate -> copy(patch = JsonObject(patch + ("version" to JsonPrimitive(version))))
        is TaskComplete -> copy(body = body.copy(version = version))
        is TaskSnooze -> copy(body = body.copy(version = version))
        else -> null
    }
}

enum class OutboxState { Queued, Syncing, Failed, Conflict }

data class OutboxItem(
    val seq: Long,
    val op: OutboxOp,
    val label: String,
    val createdAt: String,
    val attempts: Int,
    val state: OutboxState,
    val lastError: String?,
    val serverCopy: Task?,
)
