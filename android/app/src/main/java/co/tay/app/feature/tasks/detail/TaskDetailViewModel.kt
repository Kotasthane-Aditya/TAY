package co.tay.app.feature.tasks.detail

import android.content.Intent
import android.net.Uri
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.navigation.toRoute
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.onFailure
import co.tay.app.core.common.onSuccess
import co.tay.app.core.files.FileRepository
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.session.SessionManager
import co.tay.app.core.navigation.TaskDetail as TaskDetailRoute
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.AssignTaskRequest
import co.tay.app.domain.model.Attachment
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskDetail
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.FollowUpActions
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.components.UploadItem
import co.tay.app.feature.tasks.components.UploadQueue
import co.tay.app.feature.tasks.components.snapshot
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import javax.inject.Inject
import co.tay.app.core.i18n.tr

enum class DetailTab {
    Activity, Deadlines, Comments;

    val label: String get() = when (this) { Activity -> tr("Activity"); Deadlines -> tr("Deadline history"); Comments -> tr("Comments") }
}

enum class DetailDialog { None, Complete, Snooze, Extension, Assign, Delete, FollowUpAdd, FollowUpEdit, FollowUpReschedule }

data class TaskDetailUiState(
    val content: Loadable<TaskDetail> = Loadable.Loading,
    val tab: DetailTab = DetailTab.Activity,
    val dialog: DetailDialog = DetailDialog.None,
    val dialogBusy: Boolean = false,
    val dialogError: String? = null,
    val dialogFields: Map<String, String> = emptyMap(),
    /** Name of the quick action in flight ("start", "reopen"), for its button spinner. */
    val busy: String? = null,
    val commentText: String = "",
    val commentBusy: Boolean = false,
    val commentError: String? = null,
    val attachmentBusyId: String? = null,
    val attachUploading: Boolean = false,
    val online: Boolean = true,
    val agingThreshold: Int = 3,
) {
    val detail: TaskDetail? get() = (content as? Loadable.Content)?.data
}

sealed interface DetailEffect {
    /** Start an activity (open / share a downloaded attachment). */
    data class Launch(val intent: Intent) : DetailEffect
    data object Close : DetailEffect
}

interface TaskDetailActions {
    fun retry()
    fun refresh()
    fun selectTab(tab: DetailTab)
    fun showDialog(dialog: DetailDialog)
    fun dismissDialog()
    fun start()
    fun reopen()
    fun complete(note: String)
    fun snooze(target: String, until: LocalDateTime, reason: String)
    fun requestExtension(requested: LocalDateTime, reason: String)
    fun assign(request: AssignTaskRequest)
    fun delete()
    fun saveFollowUp(note: String, due: LocalDateTime, urgency: Priority)
    fun rescheduleFollowUp(due: LocalDateTime)
    fun markFollowUpDone()
    fun setComment(text: String)
    fun postComment()
    fun openAttachment(attachment: Attachment, share: Boolean)
    fun uploadAttachments(uris: List<Uri>)
    fun newCameraTarget(): Uri
    fun addProof(uris: List<Uri>)
    fun removeProof(key: String)
}

@HiltViewModel
class TaskDetailViewModel @Inject constructor(
    savedStateHandle: SavedStateHandle,
    private val repo: TaskRepository,
    private val actions: TaskActions,
    private val followUps: FollowUpActions,
    private val files: FileRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
    private val reminders: ReminderScheduler,
    monitor: NetworkMonitor,
    lookup: LookupRepository,
) : ViewModel(), TaskDetailActions {
    val taskId: String = savedStateHandle.toRoute<TaskDetailRoute>().id

    private val _state = MutableStateFlow(TaskDetailUiState())
    val state: StateFlow<TaskDetailUiState> = _state.asStateFlow()
    val lookups: StateFlow<Lookups> = lookup.snapshot(viewModelScope)
    private val _effects = Channel<DetailEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    private val attachQueue = UploadQueue(files, viewModelScope)
    private val proofQueue = UploadQueue(files, viewModelScope)
    val attachUploads: StateFlow<List<UploadItem>> get() = attachQueue.items
    val proofUploads: StateFlow<List<UploadItem>> get() = proofQueue.items

    init {
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch { monitor.isOnline.collect { on -> _state.update { it.copy(online = on) } } }
        viewModelScope.launch { repo.revision.drop(1).collect { load(silent = true) } }
        load()
    }

    private fun load(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) _state.update { it.copy(content = Loadable.Loading) }
            when (val r = repo.detail(taskId)) {
                is AppResult.Success -> {
                    _state.update { it.copy(content = Loadable.Content(r.value, fromCache = r.value.fromCache), agingThreshold = session.organizationFlow.value?.carryForward?.agingThreshold ?: 3) }
                    reminders.schedule(r.value.task)
                }
                is AppResult.Failure -> if (!silent || _state.value.detail == null) _state.update { it.copy(content = Loadable.Failed(r.error)) }
            }
        }
    }

    override fun retry() = load()
    override fun refresh() = load(silent = true)
    override fun selectTab(tab: DetailTab) { _state.update { it.copy(tab = tab) } }
    override fun showDialog(dialog: DetailDialog) { _state.update { it.copy(dialog = dialog, dialogError = null, dialogFields = emptyMap(), dialogBusy = false) } }
    override fun dismissDialog() {
        if (_state.value.dialogBusy) return
        _state.update { it.copy(dialog = DetailDialog.None, dialogError = null, dialogFields = emptyMap()) }
        proofQueue.clear()
    }

    private fun closeDialog() {
        _state.update { it.copy(dialog = DetailDialog.None, dialogBusy = false, dialogError = null, dialogFields = emptyMap()) }
        proofQueue.clear()
    }

    private fun dialogFailed(e: ApiError, vararg fieldKeys: String) =
        _state.update { it.copy(dialogBusy = false, dialogError = e.fieldError(*fieldKeys) ?: e.message, dialogFields = e.fields.ifEmpty { fieldKeys.firstOrNull()?.let { k -> mapOf(k to e.message) } ?: emptyMap() }) }

    private fun quick(name: String, to: TaskStatus) {
        val task = _state.value.detail?.task ?: return
        viewModelScope.launch {
            _state.update { it.copy(busy = name) }
            actions.changeStatus(task, to)
            _state.update { it.copy(busy = null) }
        }
    }

    override fun start() = quick("start", TaskStatus.InProgress)
    override fun reopen() = quick("reopen", TaskStatus.Pending)

    override fun complete(note: String) {
        val task = _state.value.detail?.task ?: return
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true) }
            actions.complete(task, note, proofQueue.doneIds())
                .onSuccess { closeDialog() }
                .onFailure { _state.update { s -> s.copy(dialogBusy = false) }; messenger.error(tr("Could not complete task"), it.message) }
        }
    }

    override fun snooze(target: String, until: LocalDateTime, reason: String) {
        val task = _state.value.detail?.task ?: return
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true, dialogError = null) }
            actions.snooze(task, target, Format.toIso(until), reason).onSuccess { closeDialog() }.onFailure { dialogFailed(it, "until") }
        }
    }

    override fun requestExtension(requested: LocalDateTime, reason: String) {
        val task = _state.value.detail?.task ?: return
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true, dialogError = null, dialogFields = emptyMap()) }
            actions.requestExtension(task, Format.toIso(requested), reason).onSuccess { closeDialog() }.onFailure { dialogFailed(it, "reason", "requestedDueAt") }
        }
    }

    override fun assign(request: AssignTaskRequest) {
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true, dialogError = null) }
            repo.assign(taskId, request)
                .onSuccess { messenger.success(if (request.mode == "escalate") tr("Task escalated") else tr("Task reassigned")); closeDialog() }
                .onFailure { dialogFailed(it, "assigneeIds") }
        }
    }

    override fun delete() {
        val task = _state.value.detail?.task ?: return
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true) }
            actions.remove(task)
                .onSuccess { closeDialog(); _effects.send(DetailEffect.Close) }
                .onFailure { closeDialog(); messenger.error(tr("Could not delete task"), it.message) }
        }
    }

    override fun saveFollowUp(note: String, due: LocalDateTime, urgency: Priority) {
        val isEdit = _state.value.dialog == DetailDialog.FollowUpEdit
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true, dialogFields = emptyMap()) }
            followUps.save(taskId, note, Format.toIso(due), urgency, isEdit).onSuccess { closeDialog() }.onFailure { dialogFailed(it, "note", "dueAt") }
        }
    }

    override fun rescheduleFollowUp(due: LocalDateTime) {
        viewModelScope.launch {
            _state.update { it.copy(dialogBusy = true, dialogError = null) }
            followUps.reschedule(taskId, Format.toIso(due)).onSuccess { closeDialog() }.onFailure { dialogFailed(it, "dueAt") }
        }
    }

    override fun markFollowUpDone() {
        viewModelScope.launch {
            _state.update { it.copy(busy = "followup") }
            followUps.markDone(taskId)
            _state.update { it.copy(busy = null) }
        }
    }

    override fun setComment(text: String) { _state.update { it.copy(commentText = text, commentError = null) } }

    override fun postComment() {
        val text = _state.value.commentText.trim()
        if (text.isEmpty()) { _state.update { it.copy(commentError = tr("Write a comment")) }; return }
        viewModelScope.launch {
            _state.update { it.copy(commentBusy = true, commentError = null) }
            repo.comment(taskId, text)
                .onSuccess { _state.update { s -> s.copy(commentText = "", commentBusy = false) } }
                .onFailure { e -> _state.update { s -> s.copy(commentBusy = false, commentError = e.fieldError("message") ?: e.message) } }
        }
    }

    /** Downloads the file and hands an open/share intent to the screen. A 403 means the signed URL expired: refetch and retry once. */
    override fun openAttachment(attachment: Attachment, share: Boolean) {
        if (_state.value.attachmentBusyId != null) return
        viewModelScope.launch {
            _state.update { it.copy(attachmentBusyId = attachment.id) }
            var result = files.download(attachment)
            if (result is AppResult.Failure && result.error.kind == ErrorKind.Forbidden) {
                val fresh = (repo.detail(taskId) as? AppResult.Success)?.value?.also { d -> _state.update { it.copy(content = Loadable.Content(d, fromCache = d.fromCache)) } }
                    ?.task?.attachments?.firstOrNull { it.id == attachment.id }
                if (fresh != null && fresh.url.isNotEmpty()) result = files.download(fresh)
            }
            when (result) {
                is AppResult.Success -> _effects.send(
                    DetailEffect.Launch(if (share) files.shareIntent(result.value, attachment.mimeType, attachment.name) else files.openIntent(result.value, attachment.mimeType)),
                )
                is AppResult.Failure -> messenger.error(tr("Couldn't open {name}", "name" to attachment.name), result.error.message)
            }
            _state.update { it.copy(attachmentBusyId = null) }
        }
    }

    override fun uploadAttachments(uris: List<Uri>) {
        viewModelScope.launch {
            _state.update { it.copy(attachUploading = true) }
            val ids = attachQueue.upload(uris)
            if (ids.isNotEmpty()) {
                repo.attach(taskId, ids)
                    .onSuccess { messenger.success(tr("{count, plural, one {# file attached} other {# files attached}}", "count" to ids.size)) }
                    .onFailure { messenger.error(tr("Upload failed"), it.message) }
            }
            attachQueue.removeFinished()
            _state.update { it.copy(attachUploading = false) }
        }
    }

    override fun newCameraTarget(): Uri = files.newCameraTarget()
    override fun addProof(uris: List<Uri>) = proofQueue.add(uris)
    override fun removeProof(key: String) = proofQueue.remove(key)

    /** Dismisses a failed attachment upload row. */
    fun removeAttachUpload(key: String) = attachQueue.remove(key)
}
