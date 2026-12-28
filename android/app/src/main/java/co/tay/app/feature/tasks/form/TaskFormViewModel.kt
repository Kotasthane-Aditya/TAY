package co.tay.app.feature.tasks.form

import android.net.Uri
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Ids
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.files.FileRepository
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.PolishTaskRequest
import co.tay.app.data.remote.dto.PolishTaskResponse
import co.tay.app.data.remote.dto.UpdateFollowUpRequest
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.UploadItem
import co.tay.app.feature.tasks.components.UploadQueue
import co.tay.app.feature.tasks.components.UploadStatus
import co.tay.app.feature.tasks.components.snapshot
import co.tay.app.feature.tasks.logic.FileRef
import co.tay.app.feature.tasks.logic.PolishField
import co.tay.app.feature.tasks.logic.PolishRow
import co.tay.app.feature.tasks.logic.TaskFormLogic
import co.tay.app.feature.tasks.logic.TaskFormState
import co.tay.app.feature.tasks.logic.TaskPermissions
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.TimeZone
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** Form as it was when an AI suggestion arrived (rows are diffed against it, Undo restores it) plus what was applied. */
data class PolishState(val suggestion: PolishTaskResponse, val base: TaskFormState, val applied: Set<PolishField> = emptySet())

enum class Saving { None, Save, Another }

data class TaskFormUiState(
    val editing: Boolean = false,
    /** Edit mode: the task being edited (null while loading or when loading failed). */
    val task: Task? = null,
    val loading: Boolean = false,
    val loadError: ApiError? = null,
    val form: TaskFormState = TaskFormState(),
    val errors: Map<String, String> = emptyMap(),
    val formError: String? = null,
    val conflict: Boolean = false,
    val saving: Saving = Saving.None,
    val polishing: Boolean = false,
    val polish: PolishState? = null,
    val online: Boolean = true,
    val showAssign: Boolean = false,
    /** Individual accounts choose Individual / Organizational on the form (organisation accounts assign people instead). */
    val showKind: Boolean = false,
    /** Bumped on every failed validation so the screen scrolls to the first error. */
    val errorTick: Int = 0,
    /** Bumped by "Save & add another" so the screen can refocus the title. */
    val resetTick: Int = 0,
    val userId: String? = null,
) {
    /** Moving the deadline of a task other people work on needs a reason (server: 422 `changeReason`). */
    val needsReason: Boolean get() = editing && TaskPermissions.needsChangeReason(userId, task, TaskFormLogic.dueChanged(form, task))
}

sealed interface FormEffect {
    /** Saved. [taskId] is the id to open (null → just go back, e.g. a task that only exists offline). */
    data class Saved(val taskId: String?, val created: Boolean) : FormEffect
}

interface TaskFormActions {
    fun edit(change: (TaskFormState) -> TaskFormState)
    fun save(another: Boolean = false)
    fun reloadLatest()
    fun retryLoad()
    fun improve()
    fun applyPolish(fields: List<PolishField>)
    fun undoPolish()
    fun dismissPolish()
    fun addFiles(uris: List<Uri>)
    fun removeFile(id: String)
    fun removeUpload(key: String)
    fun newCameraTarget(): Uri
}

@HiltViewModel
class TaskFormViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val repo: TaskRepository,
    private val ai: AiRepository,
    private val files: FileRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
    private val reminders: ReminderScheduler,
    private val prefs: UserPreferences,
    monitor: NetworkMonitor,
    lookup: LookupRepository,
) : ViewModel(), TaskFormActions {
    /** Set by type-safe navigation for `TaskEdit(id)`; absent for `TaskNew`. */
    private val taskId: String? = savedStateHandle.get<String>("id")
    private val user get() = session.currentUser

    private val _state = MutableStateFlow(
        TaskFormUiState(editing = taskId != null, loading = taskId != null, form = TaskFormLogic.emptyForm(session.currentUser?.id), showAssign = TaskPermissions.canPickAssignees(session.currentUser), showKind = session.currentUser?.isBusiness == false, userId = session.currentUser?.id),
    )
    val state: StateFlow<TaskFormUiState> = _state.asStateFlow()
    val lookups: StateFlow<Lookups> = lookup.snapshot(viewModelScope)
    private val _effects = Channel<FormEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()
    private val queue = UploadQueue(files, viewModelScope)
    val uploads: StateFlow<List<UploadItem>> get() = queue.items

    init {
        viewModelScope.launch { lookup.load(force = true) }
        viewModelScope.launch { lookups.collect { lk -> _state.update { it.copy(showAssign = TaskPermissions.canPickAssignees(user, lk.people)) } } }
        viewModelScope.launch { monitor.isOnline.collect { on -> _state.update { it.copy(online = on) } } }
        // A finished upload becomes a file on the form; failures stay in the queue until dismissed.
        viewModelScope.launch {
            queue.items.collect { items ->
                items.filter { it.status == UploadStatus.Done && it.serverId != null }.forEach { u ->
                    _state.update { it.copy(form = it.form.copy(files = it.form.files + FileRef(u.serverId!!, u.name, u.size))) }
                    queue.remove(u.key)
                }
            }
        }
        if (taskId != null) loadTask()
        else {
            // New task: start from the list the person is looking at (their last Individual / Organizational choice).
            viewModelScope.launch {
                val stored = user?.id?.let { id -> runCatching { prefs.taskKind(id) }.getOrNull() }
                val resolved = TaskKind.resolve(null, stored, user?.isBusiness == true)
                _state.update { s -> if (s.form.kind == resolved || s.form.title.isNotEmpty()) s else s.copy(form = s.form.copy(kind = resolved)) }
            }
        }
    }

    private fun loadTask() {
        val id = taskId ?: return
        viewModelScope.launch {
            _state.update { it.copy(loading = true, loadError = null) }
            when (val r = repo.detail(id)) {
                is AppResult.Success -> _state.update { it.copy(loading = false, task = r.value.task, form = TaskFormLogic.fromTask(r.value.task), errors = emptyMap(), conflict = false) }
                is AppResult.Failure -> _state.update { it.copy(loading = false, loadError = r.error) }
            }
        }
    }

    override fun retryLoad() = loadTask()

    override fun reloadLatest() { _state.update { it.copy(conflict = false) }; loadTask() }

    /** Values the server reports errors for, to clear a field's error as soon as it is edited. */
    private fun errorKeyValues(f: TaskFormState): Map<String, Any?> = mapOf(
        "title" to f.title, "description" to f.description, "categoryId" to f.categoryId, "dueAt" to f.dueAt, "reminderAt" to f.reminderAt,
        "assigneeIds" to f.assigneeIds, "numberOverride" to f.numberOverride, "changeReason" to f.changeReason, "followUpDueAt" to f.followUpDueAt,
    )

    override fun edit(change: (TaskFormState) -> TaskFormState) {
        _state.update { s ->
            val next = change(s.form)
            val before = errorKeyValues(s.form)
            val after = errorKeyValues(next)
            s.copy(form = next, errors = s.errors.filterKeys { k -> before[k] == after[k] })
        }
    }

    override fun save(another: Boolean) {
        val s = _state.value
        if (s.saving != Saving.None || queue.busy) return
        _state.update { it.copy(formError = null) }
        val errors = TaskFormLogic.validate(s.form, s.needsReason)
        if (errors.isNotEmpty()) { _state.update { it.copy(errors = errors, errorTick = it.errorTick + 1) }; return }
        _state.update { it.copy(saving = if (another) Saving.Another else Saving.Save) }
        viewModelScope.launch {
            try {
                if (s.editing) update(s) else create(s, another)
            } finally {
                _state.update { it.copy(saving = Saving.None) }
            }
        }
    }

    private fun handleError(e: ApiError) {
        if (e.kind == ErrorKind.VersionConflict) { _state.update { it.copy(conflict = true, formError = null) }; return }
        _state.update { it.copy(errors = it.errors + e.fields, formError = e.message, errorTick = it.errorTick + 1) }
    }

    private suspend fun create(s: TaskFormUiState, another: Boolean) {
        when (val r = repo.create(TaskFormLogic.buildCreate(s.form, s.showAssign, showKind = true))) {
            is AppResult.Failure -> handleError(r.error)
            is AppResult.Success -> {
                val task = r.value.data
                reminders.schedule(task)
                if (r.value.queued) messenger.warning(tr("Saved offline"), tr("The task will sync when you’re back online."))
                else messenger.success(tr("Task created"), if (task.number != null) "${task.number} · ${task.title}" else task.title)
                if (another) {
                    _state.update { it.copy(form = TaskFormLogic.emptyForm(user?.id, s.form.kind).copy(categoryId = s.form.categoryId, assigneeIds = s.form.assigneeIds, teamId = s.form.teamId), errors = emptyMap(), polish = null, resetTick = it.resetTick + 1) }
                    queue.clear()
                } else _effects.send(FormEffect.Saved(task.id.takeUnless { Ids.isLocal(it) }, created = true))
            }
        }
    }

    private suspend fun update(s: TaskFormUiState) {
        val task = s.task ?: return
        val patch = TaskFormLogic.buildPatch(s.form, task, s.showAssign, s.needsReason, s.showKind)
        val hasPatch = patch.isNotEmpty()
        val followChanged = TaskFormLogic.followUpChanged(s.form, task)
        val newFiles = s.form.files.filter { !it.existing }
        var current = task
        var queued = false
        if (hasPatch) {
            when (val r = repo.update(task, patch)) {
                is AppResult.Failure -> { handleError(r.error); return }
                is AppResult.Success -> { current = r.value.data; queued = r.value.queued; reminders.schedule(current) }
            }
        }
        val skipped = mutableListOf<String>()
        val canServer = s.online && !Ids.isLocal(task.id)
        if (followChanged) {
            if (canServer) {
                val fu = TaskFormLogic.followUpInput(s.form)
                val r = when {
                    fu != null -> repo.setFollowUp(task.id, fu.note, fu.dueAt, fu.urgency)
                    task.followUp != null && task.followUp.status != FollowUpStatus.Done -> repo.updateFollowUp(task.id, UpdateFollowUpRequest(status = FollowUpStatus.Done))
                    else -> null
                }
                if (r is AppResult.Failure) { handleError(r.error); return }
            } else skipped += "followUp"
        }
        if (newFiles.isNotEmpty()) {
            if (canServer) {
                val r = repo.attach(task.id, newFiles.map { it.id })
                if (r is AppResult.Failure) { handleError(r.error); return }
            } else skipped += "attachments"
        }
        if (!hasPatch && !followChanged && newFiles.isEmpty()) messenger.info(tr("No changes to save"))
        else {
            if (queued) messenger.warning(tr("Saved offline"), tr("Your changes will sync when you’re back online.")) else messenger.success(tr("Task updated"))
            if (skipped.isNotEmpty()) messenger.warning(
                when {
                    skipped.size > 1 -> tr("Couldn’t update follow-up and attachments offline")
                    skipped.first() == "followUp" -> tr("Couldn’t update follow-up offline")
                    else -> tr("Couldn’t update attachments offline")
                },
                tr("Edit them again once you’re online."),
            )
        }
        _effects.send(FormEffect.Saved(current.id.takeUnless { Ids.isLocal(it) }, created = false))
    }

    // ---------- Improve with AI ----------

    override fun improve() {
        val u = user ?: return
        val s = _state.value
        if (s.form.title.isBlank() || s.polishing) return
        viewModelScope.launch {
            _state.update { it.copy(polishing = true) }
            val req = PolishTaskRequest(
                title = s.form.title.trim(), description = s.form.description.trim().ifEmpty { null },
                language = u.language.ifEmpty { "en-IN" }, timezone = u.timezone.ifEmpty { TimeZone.getDefault().id }, referenceTime = Format.nowIso(),
            )
            when (val r = ai.polishTask(req)) {
                is AppResult.Success -> _state.update { it.copy(polishing = false, polish = PolishState(r.value, it.form)) }
                is AppResult.Failure -> {
                    _state.update { it.copy(polishing = false) }
                    messenger.error(
                        tr("Couldn’t improve this task"),
                        when (r.error.kind) {
                            ErrorKind.AiUnavailable -> tr("The AI service is unavailable right now. Your text is unchanged.")
                            ErrorKind.Offline, ErrorKind.Network -> tr("You’re offline — try again once you’re connected.")
                            else -> r.error.message
                        },
                    )
                }
            }
        }
    }

    override fun applyPolish(fields: List<PolishField>) {
        _state.update { s ->
            val p = s.polish ?: return@update s
            val next = fields.fold(s.form) { f, field -> TaskFormLogic.applyPolish(f, p.suggestion, field, p.base) }
            s.copy(form = next, errors = emptyMap(), polish = p.copy(applied = p.applied + fields))
        }
    }

    override fun undoPolish() {
        _state.update { s ->
            val p = s.polish ?: return@update s
            s.copy(form = TaskFormLogic.undoPolish(s.form, p.base, p.applied), polish = p.copy(applied = emptySet()))
        }
        messenger.info(tr("AI changes undone"))
    }

    override fun dismissPolish() { _state.update { it.copy(polish = null) } }

    /** Rows for the suggestion card (diff against the form when the suggestion arrived). */
    fun polishRows(p: PolishState, lookups: Lookups): List<PolishRow> = TaskFormLogic.polishRows(p.suggestion, p.base, lookups.categories)

    // ---------- attachments ----------

    override fun addFiles(uris: List<Uri>) = queue.add(uris)
    override fun removeFile(id: String) { _state.update { it.copy(form = it.form.copy(files = it.form.files.filterNot { f -> f.id == id && !f.existing })) } }
    override fun removeUpload(key: String) = queue.remove(key)
    override fun newCameraTarget(): Uri = files.newCameraTarget()
}
