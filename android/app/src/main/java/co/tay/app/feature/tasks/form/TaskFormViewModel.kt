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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.data.remote.dto.AudienceTask
import co.tay.app.data.remote.dto.SuggestAssigneesRequest
import co.tay.app.feature.tasks.logic.Audience
import co.tay.app.feature.tasks.logic.AudienceInfo
import co.tay.app.feature.tasks.logic.AudienceStatus
import co.tay.app.feature.tasks.voice.TaskFill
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
    /** What the AI is doing about who the task is for (organisation tasks). */
    val audience: AudienceInfo = AudienceInfo(),
    /** The mode chosen by the person; null while it follows the assignees. */
    val fixedMode: AudienceMode? = null,
    /** The AI wants other people but found nobody, so the mode cannot be read from the assignees. */
    val wantedMode: AudienceMode? = null,
    /** The person picked the people: the AI leaves them alone until it is asked. */
    val handPicked: Boolean = false,
    /** What was said to fill the form; dropped once the title is edited. */
    val saidText: String? = null,
) {
    /** Organisation tasks can be for only me, only others, or both. */
    val showAudience: Boolean get() = showAssign && userId != null && form.kind == TaskKind.Organizational
    val audienceMode: AudienceMode get() = fixedMode ?: wantedMode ?: Audience.modeOf(form.assigneeIds, userId.orEmpty())
    val canSuggest: Boolean get() = showAudience && online && form.title.trim().length >= MIN_AUDIENCE_TITLE
    val audienceIncomplete: Boolean get() = showAudience && Audience.lacksPeople(form.assigneeIds, audienceMode, userId.orEmpty())
    /** What to ask the AI while the task is being written; null when the AI should not choose by itself. */
    val autoRequest: AudienceQuestion? get() = if (!editing && canSuggest && !handPicked && fixedMode != AudienceMode.Me) question() else null
    fun question(mode: AudienceMode? = fixedMode) = AudienceQuestion(form.title.trim(), form.description.trim().take(5000), saidText?.take(2000), mode?.takeIf { it != AudienceMode.Me })

    /** Moving the deadline of a task other people work on needs a reason (server: 422 `changeReason`). */
    val needsReason: Boolean get() = editing && TaskPermissions.needsChangeReason(userId, task, TaskFormLogic.dueChanged(form, task))
}

private const val MIN_AUDIENCE_TITLE = 4
private const val AUDIENCE_DEBOUNCE_MS = 900L

data class AudienceQuestion(val title: String, val description: String, val saidText: String?, val mode: AudienceMode?)

sealed interface FormEffect {
    /** Saved. [taskId] is the id to open (null → just go back, e.g. a task that only exists offline). */
    data class Saved(val taskId: String?, val created: Boolean) : FormEffect
}

interface TaskFormActions {
    fun edit(change: (TaskFormState) -> TaskFormState)
    fun save(another: Boolean = false)
    /** Puts what the voice box understood into the form. */
    fun fill(fill: TaskFill)
    /** Only me / only others / me and others. Without anyone to keep, the AI looks for the people. */
    fun chooseAudience(mode: AudienceMode)
    fun chooseAssignees(ids: List<String>, teamId: String?)
    fun suggestAudience()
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
            // While an organisation task is being written the AI keeps "who is this for" up to date, until the person decides.
            viewModelScope.launch {
                _state.map { it.autoRequest }.distinctUntilChanged().collectLatest { q ->
                    if (q == null || q == askedFor) return@collectLatest
                    delay(AUDIENCE_DEBOUNCE_MS)
                    if (q != askedFor) ask(q)
                }
            }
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
            s.copy(form = next, errors = s.errors.filterKeys { k -> before[k] == after[k] }, saidText = s.saidText.takeIf { next.title == s.form.title })
        }
    }

    // ---------- who the task is for ----------

    private var askedFor: AudienceQuestion? = null
    private var asking: Deferred<Boolean>? = null
    /** People recognised by name on the device: kept when the AI finds nobody. */
    private var heardIds: List<String> = emptyList()

    override fun fill(fill: TaskFill) {
        val canAssign = _state.value.showAssign
        edit { TaskFormLogic.applyFill(it, fill, canAssign) }
        heardIds = if (canAssign) fill.assigneeIds.toList() else emptyList()
        _state.update { it.copy(saidText = fill.sourceText, handPicked = false, fixedMode = null, wantedMode = null) }
    }

    /** Asks who the task is for and puts the answer into the form. The result is true when the assignees changed. */
    private fun ask(q: AudienceQuestion): Deferred<Boolean> {
        asking?.cancel()
        askedFor = q
        _state.update { it.copy(audience = AudienceInfo(AudienceStatus.Thinking)) }
        val job = viewModelScope.async {
            val request = SuggestAssigneesRequest(listOf(AudienceTask("form", q.title, q.description.ifEmpty { null }, q.saidText)), q.mode, user?.language?.ifEmpty { null })
            val answer = (ai.suggestAssignees(request) as? AppResult.Success)?.value?.suggestions?.firstOrNull()
            ensureActive()
            if (answer == null) { _state.update { it.copy(audience = AudienceInfo(AudienceStatus.Failed)) }; return@async false }
            val before = _state.value.form.assigneeIds.toSet()
            if (heardIds.isNotEmpty() && q.mode == null && (answer.needsPeople || answer.mode == AudienceMode.Me)) {
                _state.update { it.copy(audience = AudienceInfo()) }
                return@async false
            }
            _state.update {
                it.copy(
                    audience = AudienceInfo.of(answer),
                    // "Me and others" with nobody found is still that choice, not "only me".
                    wantedMode = answer.mode.takeIf { answer.needsPeople },
                    form = it.form.copy(assigneeIds = answer.assigneeIds, teamId = null), errors = it.errors - "assigneeIds",
                )
            }
            before != answer.assigneeIds.toSet()
        }
        asking = job
        return job
    }

    private fun stopAsking() {
        asking?.cancel()
        asking = null
        heardIds = emptyList()
    }

    override fun chooseAudience(mode: AudienceMode) {
        val me = _state.value.userId ?: return
        stopAsking()
        edit { f -> f.copy(assigneeIds = Audience.apply(f.assigneeIds, mode, me), teamId = f.teamId.takeIf { mode != AudienceMode.Me }) }
        // People already in the form are kept: only an empty choice needs the AI now.
        askedFor = _state.value.question(mode)
        _state.update { it.copy(fixedMode = mode, wantedMode = null, audience = AudienceInfo()) }
        if (_state.value.audienceIncomplete && _state.value.canSuggest) ask(_state.value.question(mode))
    }

    override fun chooseAssignees(ids: List<String>, teamId: String?) {
        stopAsking()
        _state.update { it.copy(handPicked = true, fixedMode = null, wantedMode = null, audience = AudienceInfo()) }
        edit { it.copy(assigneeIds = ids, teamId = teamId) }
    }

    override fun suggestAudience() {
        if (!_state.value.canSuggest) return
        heardIds = emptyList()
        _state.update { it.copy(handPicked = false, fixedMode = it.fixedMode.takeIf { m -> m != AudienceMode.Me }) }
        ask(_state.value.question())
    }

    /** Before saving: finishes a suggestion that is due, so nobody is notified by surprise. True when the assignees just changed. */
    private suspend fun settleAudience(): Boolean {
        val q = _state.value.autoRequest ?: return false
        val job = if (q != askedFor) ask(q) else asking?.takeIf { it.isActive } ?: return false
        return try { job.await() } catch (e: CancellationException) { currentCoroutineContext().ensureActive(); false }
    }

    override fun save(another: Boolean) {
        if (_state.value.saving != Saving.None || queue.busy) return
        _state.update { it.copy(formError = null, saving = if (another) Saving.Another else Saving.Save) }
        viewModelScope.launch {
            try {
                // Saved before the AI finished: show who it picked first, because these people are notified.
                if (settleAudience()) { _state.update { it.copy(formError = tr("Check who this task is for, then save it.")) }; return@launch }
                val s = _state.value
                val errors = TaskFormLogic.validate(s.form, s.needsReason) + if (s.audienceIncomplete) mapOf("assigneeIds" to tr("Choose at least one person")) else emptyMap()
                if (errors.isNotEmpty()) { _state.update { it.copy(errors = errors, errorTick = it.errorTick + 1) }; return@launch }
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
                    stopAsking()
                    askedFor = null
                    _state.update { it.copy(audience = AudienceInfo(), fixedMode = null, wantedMode = null, handPicked = false, saidText = null, form = TaskFormLogic.emptyForm(user?.id, s.form.kind).copy(categoryId = s.form.categoryId, assigneeIds = s.form.assigneeIds, teamId = s.form.teamId), errors = emptyMap(), polish = null, resetTick = it.resetTick + 1) }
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
