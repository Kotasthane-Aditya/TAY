package co.tay.app.feature.admin.tasks

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.Perm
import co.tay.app.core.session.SessionManager
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.common.AppResult
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.FollowUpInput
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskSource
import co.tay.app.domain.model.Team
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.voice.TaskFill
import co.tay.app.core.common.Ids
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId
import javax.inject.Inject
import co.tay.app.core.i18n.tr

enum class AssignMode { Shared, Separate }

/** The Assign tasks form (web `AssignTaskPage`). */
data class AssignTaskForm(
    val title: String = "",
    val description: String = "",
    val categoryId: String? = null,
    val numberOverride: String = "",
    val priority: Priority = Priority.Medium,
    val due: LocalDateTime? = null,
    val reminder: LocalDateTime? = null,
    val tags: String = "",
    val followUp: Boolean = false,
    val followUpDays: String = "1",
    val followUpNote: String = "",
    val mode: AssignMode = AssignMode.Shared,
    val assignees: Set<String> = emptySet(),
    val teamId: String? = null,
    /** `Voice` when the form was filled from dictated words, so the task shows the microphone like voice-captured tasks. */
    val source: TaskSource = TaskSource.Form,
) {
    fun tagList(): List<String> = tags.split(',').map { it.trim() }.filter { it.isNotEmpty() }
}

object AssignTaskRules {
    private val NUMBER_RE = Regex("^[A-Z]{2,5}-\\d{1,6}$")

    /** Same checks, same messages as the web form. Keys match the API field names so server errors land on the same inputs. */
    fun validate(f: AssignTaskForm, now: LocalDateTime): Map<String, String> {
        val e = LinkedHashMap<String, String>()
        if (f.title.isBlank()) e["title"] = tr("Title is required")
        if (f.assignees.isEmpty()) e["assigneeIds"] = tr("Pick at least one person")
        if (f.mode == AssignMode.Shared && f.numberOverride.isNotEmpty() && !NUMBER_RE.matches(f.numberOverride)) {
            e["numberOverride"] = tr("Use the format PREFIX-1234 (2–5 capital letters, a dash, 1–6 digits)")
        }
        if (f.due != null && f.due.isBefore(now)) e["dueAt"] = tr("Deadline is in the past")
        if (f.reminder != null && f.due != null && f.reminder.isAfter(f.due)) e["reminderAt"] = tr("Reminder should be before the deadline")
        if (f.followUp) {
            val d = f.followUpDays.trim().toIntOrNull()
            if (f.due == null) e["followUp"] = tr("Set a deadline to schedule a follow-up")
            if (d == null || d < 0 || d > 60) e["followUp"] = tr("Enter 0–60 days")
        }
        return e
    }

    /** "HR-0004" preview of the next number in a category (web `preview`). */
    fun numberPreview(c: Category?): String? = c?.let { "${it.prefix}-${it.nextSequence.toString().padStart(4, '0')}" }

    /**
     * One request for a shared task, or one per person. [clientIds] supplies stable idempotency keys so a retry after a partial
     * failure does not create the same task twice.
     */
    fun requests(f: AssignTaskForm, teamId: String?, zone: ZoneId, clientId: (String) -> String): List<CreateTaskRequest> {
        fun iso(d: LocalDateTime?) = d?.atZone(zone)?.toInstant()?.toString()
        val dueAt = iso(f.due)
        val followUp = if (f.followUp && f.due != null) {
            val days = f.followUpDays.trim().toLongOrNull() ?: 1
            FollowUpInput(
                note = f.followUpNote.trim().ifEmpty { tr("Follow up on \"{trim}\"", "trim" to f.title.trim()) },
                dueAt = iso(f.due.minusDays(days))!!, urgency = f.priority, aiGenerated = false,
            )
        } else null
        fun base(key: String, assignees: List<String>) = CreateTaskRequest(
            clientId = clientId(key),
            title = f.title.trim(),
            description = f.description.trim().ifEmpty { null },
            categoryId = f.categoryId,
            priority = f.priority,
            dueAt = dueAt,
            reminderAt = iso(f.reminder),
            tags = f.tagList(),
            source = f.source,
            followUp = followUp,
            assigneeIds = assignees,
        )
        return if (f.mode == AssignMode.Shared) {
            listOf(base("shared", f.assignees.toList()).copy(teamId = teamId, numberOverride = f.numberOverride.ifEmpty { null }))
        } else f.assignees.map { id -> base(id, listOf(id)) }
    }
}

data class AssignTaskState(
    val form: AssignTaskForm = AssignTaskForm(),
    val errors: Map<String, String> = emptyMap(),
    val busy: Boolean = false,
    val workload: Map<String, Int> = emptyMap(),
)

sealed interface AssignTaskEffect { data object Done : AssignTaskEffect }

@HiltViewModel
class AssignTaskViewModel @Inject constructor(
    private val tasks: TaskRepository,
    private val dashboard: DashboardRepository,
    private val lookup: LookupRepository,
    private val messenger: AppMessenger,
    private val prefs: UserPreferences,
    private val session: SessionManager,
) : ViewModel() {
    private val _state = MutableStateFlow(AssignTaskState())
    val state: StateFlow<AssignTaskState> = _state.asStateFlow()
    private val _effects = Channel<AssignTaskEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    val categories: StateFlow<List<Category>> = lookup.categories
    val people: StateFlow<List<DirectoryEntry>> = lookup.people
    val teams: StateFlow<List<Team>> = lookup.teams

    private val clientIds = HashMap<String, String>()
    private var now: () -> LocalDateTime = { LocalDateTime.now() }
    private var zone: ZoneId = ZoneId.systemDefault()

    init {
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch {
            (dashboard.admin() as? AppResult.Success)?.value?.let { d ->
                _state.update { it.copy(workload = d.workload.associate { w -> w.userId to (w.open + w.overdue) }) }
            }
        }
    }

    /** Applies [change] to the form and clears the error of [errorKey] (the field being edited). */
    fun edit(errorKey: String? = null, change: (AssignTaskForm) -> AssignTaskForm) =
        _state.update { s -> s.copy(form = change(s.form), errors = if (errorKey != null && s.errors.containsKey(errorKey)) s.errors - errorKey else s.errors) }

    /** The voice box understood a sentence: put what it found into the form (the user reviews and presses Assign). */
    fun applyFill(fill: TaskFill) = _state.update { s ->
        s.copy(form = s.form.withFill(fill), errors = s.errors - setOf("title", "assigneeIds", "dueAt", "categoryId", "reminderAt", "followUp"))
    }

    fun setAssignees(ids: Set<String>, teamId: String?) = edit("assigneeIds") { it.copy(assignees = ids, teamId = teamId) }

    fun effectiveTeamId(): String? = _state.value.form.let { AssigneeSelection.effectiveTeamId(it.teamId, lookup.teams.value, it.assignees) }

    fun submit() {
        val s = _state.value
        if (s.busy) return
        val errors = AssignTaskRules.validate(s.form, now())
        _state.update { it.copy(errors = errors) }
        if (errors.isNotEmpty()) return
        val requests = AssignTaskRules.requests(s.form, effectiveTeamId(), zone) { key -> clientIds.getOrPut(key) { Ids.uid("c") } }
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            val numbers = ArrayList<String>()
            var queued = 0
            var created = 0
            for (r in requests) {
                when (val res = tasks.create(r)) {
                    is AppResult.Success -> { created++; if (res.value.queued) queued++ else res.value.data.number?.let { numbers += it } }
                    is AppResult.Failure -> {
                        _state.update { it.copy(busy = false, errors = res.error.fields) }
                        messenger.error(if (numbers.isNotEmpty()) tr("Created {numbers} before an error", "numbers" to numbers.joinToString(", ")) else tr("Could not assign task"), res.error.message)
                        return@launch
                    }
                }
            }
            clientIds.clear()
            messenger.success(
                tr("{count, plural, one {# task assigned} other {# tasks assigned}}", "count" to created),
                listOfNotNull(numbers.takeIf { it.isNotEmpty() }?.joinToString(", "), queued.takeIf { it > 0 }?.let { tr("{it} queued to sync when you are back online", "it" to it) }).joinToString(" · ").ifEmpty { null },
            )
            _state.update { it.copy(busy = false) }
            // People who may only assign (no TASK_VIEW_ALL) are sent to their own Tasks list afterwards: make sure it opens on
            // the Organizational view, where the tasks they created for others are, whatever they last chose.
            session.currentUser?.takeIf { !it.can(Perm.TASK_VIEW_ALL) }?.let { runCatching { prefs.setTaskKind(it.id, TaskKind.Organizational) } }
            _effects.send(AssignTaskEffect.Done)
        }
    }

    /** Test seam. */
    internal fun useClock(now: () -> LocalDateTime, zone: ZoneId) { this.now = now; this.zone = zone }
}

/** Puts what the voice box found into the Assign form: only what was heard changes; everything else the user already entered stays. */
internal fun AssignTaskForm.withFill(fill: TaskFill): AssignTaskForm = copy(
        title = fill.title ?: title,
        description = fill.description ?: description,
        categoryId = fill.categoryId ?: categoryId,
        priority = fill.priority ?: priority,
        due = fill.due ?: due,
        tags = if (fill.tags.isNotEmpty()) fill.tags.joinToString(", ") else tags,
        followUp = if (fill.followUpDays != null) true else followUp,
        followUpDays = fill.followUpDays?.toString() ?: followUpDays,
        followUpNote = fill.followUpNote ?: followUpNote,
        assignees = if (fill.assigneeIds.isNotEmpty()) fill.assigneeIds else assignees,
        teamId = if (fill.assigneeIds.isNotEmpty()) fill.teamId else teamId,
        source = if (fill.viaVoice) TaskSource.Voice else source,
    )
