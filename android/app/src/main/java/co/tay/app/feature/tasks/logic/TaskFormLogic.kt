package co.tay.app.feature.tasks.logic

import co.tay.app.core.utilities.Format
import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.FollowUpInput
import co.tay.app.data.remote.dto.PolishTaskResponse
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskSource
import co.tay.app.feature.tasks.voice.TaskFill
import kotlinx.serialization.json.JsonObject
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit
import co.tay.app.core.i18n.tr

/** A file on the form. [existing] = already attached to the task on the server (edit mode). */
data class FileRef(val id: String, val name: String, val size: Long, val existing: Boolean = false)

/** Everything the New/Edit task form edits (web `TaskFormPage.FormState`). */
data class TaskFormState(
    val title: String = "",
    val description: String = "",
    val categoryId: String? = null,
    val priority: Priority = Priority.Medium,
    val dueAt: LocalDateTime? = null,
    val reminderAt: LocalDateTime? = null,
    val tags: List<String> = emptyList(),
    val files: List<FileRef> = emptyList(),
    val followUpEnabled: Boolean = false,
    val followUpNote: String = "",
    val followUpDueAt: LocalDateTime? = null,
    val followUpUrgency: Priority = Priority.Medium,
    val assigneeIds: List<String> = emptyList(),
    val teamId: String? = null,
    /** Individual accounts only: file the task as Individual or Organizational (stored on the task). */
    val kind: TaskKind = TaskKind.Individual,
    val numberOverride: String = "",
    val changeReason: String = "",
    /** `Voice` when the form was filled from dictated words, so the task shows the microphone like voice-captured tasks. */
    val source: TaskSource = TaskSource.Form,
)

enum class PolishField { Title, Description, CategoryId, Priority, Tags, DueAt, FollowUp }

/** One line of the "Improve with AI" suggestion card: current vs suggested text. */
data class PolishRow(val field: PolishField, val label: String, val current: String, val suggested: String)

object TaskFormLogic {
    const val MAX_TAGS = 20
    const val TITLE_MAX = 200

    private fun LocalDateTime?.min(): LocalDateTime? = this?.truncatedTo(ChronoUnit.MINUTES)

    fun emptyForm(userId: String?, kind: TaskKind = TaskKind.Individual): TaskFormState = TaskFormState(assigneeIds = listOfNotNull(userId), kind = kind)

    /**
     * Puts what the voice box found into the form: only what was heard changes, everything else stays. People are only taken
     * when [canAssign] (the person may pick assignees); otherwise the task stays their own.
     */
    fun applyFill(form: TaskFormState, fill: TaskFill, canAssign: Boolean): TaskFormState {
        val followUp = fill.followUpDays != null && fill.due != null
        val people = canAssign && fill.assigneeIds.isNotEmpty()
        return form.copy(
            title = fill.title?.take(TITLE_MAX) ?: form.title,
            description = fill.description ?: form.description,
            categoryId = fill.categoryId ?: form.categoryId,
            priority = fill.priority ?: form.priority,
            dueAt = fill.due ?: form.dueAt,
            tags = if (fill.tags.isNotEmpty()) (form.tags + fill.tags).distinctBy { it.lowercase() }.take(MAX_TAGS) else form.tags,
            followUpEnabled = if (followUp) true else form.followUpEnabled,
            followUpDueAt = if (followUp) fill.due!!.minusDays(fill.followUpDays!!.toLong()) else form.followUpDueAt,
            followUpNote = if (followUp) fill.followUpNote ?: form.followUpNote else form.followUpNote,
            followUpUrgency = if (followUp) fill.priority ?: form.priority else form.followUpUrgency,
            assigneeIds = if (people) fill.assigneeIds.toList() else form.assigneeIds,
            teamId = if (people) fill.teamId else form.teamId,
            source = if (fill.viaVoice) TaskSource.Voice else form.source,
        )
    }

    fun fromTask(t: Task): TaskFormState {
        val fu = t.followUp?.takeIf { it.status != FollowUpStatus.Done }
        return TaskFormState(
            title = t.title, description = t.description.orEmpty(), categoryId = t.categoryId, priority = t.priority,
            dueAt = Format.toLocalDateTime(t.dueAt), reminderAt = Format.toLocalDateTime(t.reminderAt), tags = t.tags,
            files = t.attachments.filter { it.kind == co.tay.app.domain.model.AttachmentKind.Attachment }
                .map { FileRef(it.id, it.name, it.size, existing = true) },
            followUpEnabled = fu != null, followUpNote = fu?.note.orEmpty(), followUpDueAt = Format.toLocalDateTime(fu?.dueAt),
            followUpUrgency = fu?.urgency ?: Priority.Medium, assigneeIds = t.assigneeIds, teamId = t.teamId,
            kind = t.kind ?: TaskKind.Individual,
        )
    }

    fun dueChanged(form: TaskFormState, task: Task?): Boolean = task != null && form.dueAt.min() != Format.toLocalDateTime(task.dueAt).min()

    fun reminderAfterDue(form: TaskFormState): Boolean =
        form.reminderAt != null && form.dueAt != null && !form.reminderAt.isBefore(form.dueAt)

    fun followUpAfterDue(form: TaskFormState): Boolean =
        form.followUpEnabled && form.followUpDueAt != null && form.dueAt != null && !form.followUpDueAt.isBefore(form.dueAt)

    /** Client-side validation, same rules as the web form. Keys match `ApiError.fields` so server errors land on the same fields. */
    fun validate(form: TaskFormState, needsReason: Boolean): Map<String, String> = buildMap {
        if (form.title.isBlank()) put("title", tr("Give the task a title"))
        if (form.followUpEnabled && form.followUpDueAt == null) put("followUpDueAt", tr("Pick when to follow up"))
        if (needsReason && form.changeReason.isBlank()) put("changeReason", tr("Explain why the deadline is changing — assignees will see this"))
    }

    fun followUpInput(form: TaskFormState): FollowUpInput? {
        if (!form.followUpEnabled || form.followUpDueAt == null) return null
        return FollowUpInput(form.followUpNote.trim().ifEmpty { tr("Follow up") }, Format.toIso(form.followUpDueAt), form.followUpUrgency, aiGenerated = false)
    }

    /** [showKind]: the account is an individual account, whose tasks carry a stored kind. */
    fun buildCreate(form: TaskFormState, showAssign: Boolean, clientId: String? = null, showKind: Boolean = false): CreateTaskRequest {
        val newFiles = form.files.filter { !it.existing }
        val base = CreateTaskRequest(
            title = form.title.trim(),
            description = form.description.trim().ifEmpty { null },
            categoryId = form.categoryId,
            numberOverride = form.numberOverride.trim().takeIf { showAssign && form.categoryId != null && it.isNotEmpty() },
            tags = form.tags,
            priority = form.priority,
            dueAt = form.dueAt?.let(Format::toIso),
            reminderAt = form.reminderAt?.let(Format::toIso),
            assigneeIds = form.assigneeIds.takeIf { showAssign && it.isNotEmpty() },
            teamId = form.teamId.takeIf { showAssign },
            kind = form.kind.takeIf { showKind },
            source = form.source,
            followUp = followUpInput(form),
            attachmentIds = newFiles.map { it.id }.ifEmpty { null },
        )
        return if (clientId != null) base.copy(clientId = clientId) else base
    }

    /** PATCH body with only the changed fields (explicit nulls clear a value). `version` is added by the repository. */
    fun buildPatch(form: TaskFormState, task: Task, showAssign: Boolean, needsReason: Boolean, showKind: Boolean = false): JsonObject {
        val dueChanged = dueChanged(form, task)
        return patch {
            if (form.title.trim() != task.title) set("title", form.title.trim())
            if (form.description != task.description.orEmpty()) set("description", form.description)
            if (form.categoryId != task.categoryId) set("categoryId", form.categoryId)
            if (form.priority != task.priority) set("priority", form.priority.wire)
            if (form.tags.toSet() != task.tags.toSet() || form.tags.size != task.tags.size) setStrings("tags", form.tags)
            if (dueChanged) set("dueAt", form.dueAt?.let(Format::toIso))
            if (form.reminderAt.min() != Format.toLocalDateTime(task.reminderAt).min()) set("reminderAt", form.reminderAt?.let(Format::toIso))
            if (showAssign && (form.assigneeIds.toSet() != task.assigneeIds.toSet() || form.assigneeIds.size != task.assigneeIds.size)) setStrings("assigneeIds", form.assigneeIds)
            if (showKind && form.kind != (task.kind ?: TaskKind.Individual)) set("kind", form.kind.wire)
            if (dueChanged && needsReason) set("changeReason", form.changeReason.trim())
        }
    }

    fun followUpChanged(form: TaskFormState, task: Task): Boolean {
        val before = fromTask(task)
        return before.followUpEnabled != form.followUpEnabled ||
            (form.followUpEnabled && (before.followUpNote != form.followUpNote || before.followUpDueAt.min() != form.followUpDueAt.min() || before.followUpUrgency != form.followUpUrgency))
    }

    // ---- tags (web TagInput) ----

    fun normalizeTag(raw: String): String = raw.trim().lowercase().replace(Regex("\\s+"), "-").removePrefix("#")

    /** Adds the comma-separated tags in [raw] to [current], skipping blanks and duplicates, up to [MAX_TAGS]. */
    fun addTags(current: List<String>, raw: String): List<String> {
        val next = current.toMutableList()
        raw.split(',').map(::normalizeTag).filter { it.isNotEmpty() }.forEach { if (it !in next && next.size < MAX_TAGS) next += it }
        return next
    }

    fun numberPreview(category: Category?): String = category?.let { "${it.prefix}-${it.nextSequence.toString().padStart(4, '0')}" }.orEmpty()

    // ---- Improve with AI ----

    /** Rows of the suggestion card: only fields where the suggestion differs from the form as it was ([base]). */
    fun polishRows(s: PolishTaskResponse, base: TaskFormState, categories: List<Category>): List<PolishRow> {
        val none = tr("None")
        val rows = mutableListOf<PolishRow>()
        if (s.title.isNotEmpty() && s.title != base.title.trim()) rows += PolishRow(PolishField.Title, tr("Title"), base.title.ifEmpty { none }, s.title)
        if (!s.description.isNullOrEmpty() && s.description != base.description.trim()) rows += PolishRow(PolishField.Description, tr("Description"), base.description.ifEmpty { none }, s.description)
        val cat = categories.firstOrNull { it.id == s.categoryId }
        if (cat != null && cat.id != base.categoryId) rows += PolishRow(PolishField.CategoryId, tr("Category"), categories.firstOrNull { it.id == base.categoryId }?.name ?: none, cat.name)
        if (s.priority != base.priority) rows += PolishRow(PolishField.Priority, tr("Priority"), base.priority.label, s.priority.label)
        if (s.tags.any { it !in base.tags }) rows += PolishRow(PolishField.Tags, tr("Tags"), base.tags.joinToString(", ").ifEmpty { none }, (base.tags + s.tags).distinct().joinToString(", "))
        val sDue = Format.toLocalDateTime(s.dueAt).min()
        if (s.dueAt != null && sDue != base.dueAt.min()) {
            rows += PolishRow(PolishField.DueAt, tr("Due date"), base.dueAt?.let { Format.date(Format.toIso(it), true) } ?: none, Format.date(s.dueAt, true) + (s.dueAtPhrase?.let { " (“$it”)" } ?: ""))
        }
        val fu = s.followUp
        if (fu != null && (!base.followUpEnabled || base.followUpNote != fu.note)) {
            rows += PolishRow(PolishField.FollowUp, tr("Follow-up"), if (base.followUpEnabled) base.followUpNote.ifEmpty { tr("Follow up") } else none, "${fu.note} · ${Format.date(fu.dueAt, true)}")
        }
        return rows
    }

    /** Applies one suggested field on top of [form]; [base] is the form when the suggestion arrived (tags merge against it). */
    fun applyPolish(form: TaskFormState, s: PolishTaskResponse, field: PolishField, base: TaskFormState): TaskFormState = when (field) {
        PolishField.Title -> form.copy(title = s.title)
        PolishField.Description -> form.copy(description = s.description.orEmpty())
        PolishField.CategoryId -> form.copy(categoryId = s.categoryId)
        PolishField.Priority -> form.copy(priority = s.priority)
        PolishField.Tags -> form.copy(tags = (base.tags + s.tags).distinct())
        PolishField.DueAt -> form.copy(dueAt = Format.toLocalDateTime(s.dueAt))
        PolishField.FollowUp -> s.followUp?.let {
            form.copy(followUpEnabled = true, followUpNote = it.note, followUpDueAt = Format.toLocalDateTime(it.dueAt), followUpUrgency = it.urgency)
        } ?: form
    }

    /** Restores the fields touched by [applied] suggestions to their [base] values (the card's Undo). */
    fun undoPolish(form: TaskFormState, base: TaskFormState, applied: Collection<PolishField>): TaskFormState = applied.fold(form) { f, field ->
        when (field) {
            PolishField.Title -> f.copy(title = base.title)
            PolishField.Description -> f.copy(description = base.description)
            PolishField.CategoryId -> f.copy(categoryId = base.categoryId)
            PolishField.Priority -> f.copy(priority = base.priority)
            PolishField.Tags -> f.copy(tags = base.tags)
            PolishField.DueAt -> f.copy(dueAt = base.dueAt)
            PolishField.FollowUp -> f.copy(followUpEnabled = base.followUpEnabled, followUpNote = base.followUpNote, followUpDueAt = base.followUpDueAt, followUpUrgency = base.followUpUrgency)
        }
    }
}
