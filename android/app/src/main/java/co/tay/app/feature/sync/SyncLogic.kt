package co.tay.app.feature.sync

import co.tay.app.core.sync.OutboxOp
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/** One line of the conflict comparison: what the user's queued change sets vs what the server has now. */
data class DiffRow(val key: String, val label: String, val mine: String, val server: String?, val differs: Boolean)

/** What differs between a queued edit and the server copy it conflicts with (web `SyncCenterPage` conflict card). */
object ConflictDiff {
    private val labels = linkedMapOf(
        "title" to "Title", "description" to "Description", "categoryId" to "Category", "tags" to "Tags", "priority" to "Priority",
        "status" to "Status", "dueAt" to "Due", "reminderAt" to "Reminder", "assigneeIds" to "Assignees", "changeReason" to "Reason",
        "note" to "Note", "target" to "Snooze target", "until" to "Until", "delete" to "Action",
    )
    private val ignored = setOf("version", "clientId", "proofAttachmentIds", "extraction")

    /** The fields the queued operation will write. `null` value = explicitly cleared. */
    fun proposed(op: OutboxOp): Map<String, JsonElement> = when (op) {
        is OutboxOp.TaskUpdate -> op.patch.filterKeys { it !in ignored }
        is OutboxOp.TaskComplete -> buildMap {
            put("status", JsonPrimitive("completed"))
            op.body.note?.let { put("note", JsonPrimitive(it)) }
        }
        is OutboxOp.TaskSnooze -> buildMap {
            put("target", JsonPrimitive(op.body.target))
            put("until", JsonPrimitive(op.body.until))
            op.body.reason?.let { put("note", JsonPrimitive(it)) }
        }
        is OutboxOp.TaskDelete -> mapOf("delete" to JsonPrimitive("Delete this task"))
        else -> emptyMap()
    }

    private fun serverValue(task: Task, key: String): JsonElement? = when (key) {
        "title" -> JsonPrimitive(task.title)
        "description" -> task.description?.let(::JsonPrimitive)
        "categoryId" -> task.categoryId?.let(::JsonPrimitive)
        "tags" -> JsonArray(task.tags.map(::JsonPrimitive))
        "priority" -> JsonPrimitive(task.priority.wire)
        "status" -> JsonPrimitive(task.status.wire)
        "dueAt" -> task.dueAt?.let(::JsonPrimitive)
        "reminderAt" -> task.reminderAt?.let(::JsonPrimitive)
        "assigneeIds" -> JsonArray(task.assigneeIds.map(::JsonPrimitive))
        "until", "target" -> if (key == "until") task.snoozedUntil?.let(::JsonPrimitive) else null
        else -> null
    }

    fun display(key: String, v: JsonElement?, formatDate: (String) -> String = { Format.date(it, withTime = true) }): String = when {
        v == null -> "-"
        v is JsonNull -> "(cleared)"
        v is JsonArray -> if (v.isEmpty()) "(none)" else v.joinToString(", ") { (it as? JsonPrimitive)?.contentOrNull ?: it.toString() }
        v is JsonPrimitive -> {
            val s = v.contentOrNull.orEmpty()
            when {
                s.isEmpty() -> "-"
                v.booleanOrNull != null -> s
                key.endsWith("At") || key == "until" -> formatDate(s)
                key == "priority" -> s.replaceFirstChar { it.uppercase() }
                key == "status" -> s.replace('_', ' ').replaceFirstChar { it.uppercase() }
                else -> s
            }
        }
        else -> v.toString()
    }

    /** Rows for the "Your change" / "Current on server" columns; [differs] marks values that would actually change. */
    fun rows(op: OutboxOp, server: Task?, formatDate: (String) -> String = { Format.date(it, withTime = true) }): List<DiffRow> =
        proposed(op).map { (key, mine) ->
            val theirs = server?.let { serverValue(it, key) }
            val mineText = display(key, mine, formatDate)
            val serverText = server?.let { display(key, theirs, formatDate) }
            val same = server != null && key != "delete" && normalise(mine) == normalise(theirs)
            DiffRow(key, labels[key] ?: key, mineText, serverText, differs = !same)
        }

    private fun normalise(v: JsonElement?): String = when (v) {
        null, is JsonNull -> ""
        is JsonArray -> v.joinToString("\u0000") { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }
        is JsonPrimitive -> v.contentOrNull.orEmpty()
        else -> v.toString()
    }

    /** Context lines about the server copy shown under the diff. */
    fun serverFacts(server: Task, formatDate: (String) -> String = { Format.date(it, withTime = true) }): List<Pair<String, String>> = listOf(
        "Title" to server.title,
        "Status" to server.status.label,
        "Due" to (server.dueAt?.let(formatDate) ?: "-"),
        "Priority" to server.priority.label,
        "Version" to server.version.toString(),
        "Updated" to (server.updatedAt.takeIf { it.isNotBlank() }?.let(formatDate) ?: "-"),
    )
}
