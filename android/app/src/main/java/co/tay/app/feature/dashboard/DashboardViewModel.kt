package co.tay.app.feature.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.onFailure
import co.tay.app.core.common.onSuccess
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.data.remote.dto.PersonalDashboardResponse
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.FollowUpActions
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.list.TaskFilterHandoff
import co.tay.app.feature.tasks.list.TaskListRequest
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import javax.inject.Inject

data class DashboardUiState(
    val content: Loadable<PersonalDashboardResponse> = Loadable.Loading,
    val refreshing: Boolean = false,
    val online: Boolean = true,
    /** The task whose checkbox was tapped and is waiting for the user to confirm "mark complete" (the dialog is open). */
    val confirmingComplete: Task? = null,
    /** The task being completed right now (confirmed; the dialog shows a spinner until the write finishes). */
    val busyTaskId: String? = null,
    val busyFollowUpId: String? = null,
    val rescheduling: FollowUpWithTask? = null,
    val rescheduleBusy: Boolean = false,
    val rescheduleError: String? = null,
    /** Own extension requests (employees only); null while loading or on failure. */
    val extensions: List<ExtensionWithTask>? = null,
)

interface DashboardActions {
    fun retry()
    fun refresh()
    /** Checkbox tapped: opens the confirmation dialog. Nothing is changed until [confirmComplete]. */
    fun askComplete(task: Task)
    /** Dialog dismissed / Cancel: the task is left exactly as it was. */
    fun cancelComplete()
    /** Dialog confirmed: marks the task complete. */
    fun confirmComplete()
    fun markFollowUpDone(f: FollowUpWithTask)
    fun startReschedule(f: FollowUpWithTask?)
    fun reschedule(due: LocalDateTime)
    fun openTaskList(request: TaskListRequest, navigate: () -> Unit)
}

@HiltViewModel
class DashboardViewModel @Inject constructor(
    private val dashboard: DashboardRepository,
    private val extensions: ExtensionRepository,
    private val tasks: TaskRepository,
    private val taskActions: TaskActions,
    private val followUps: FollowUpActions,
    private val handoff: TaskFilterHandoff,
    private val session: co.tay.app.core.session.SessionManager,
    monitor: NetworkMonitor,
) : ViewModel(), DashboardActions {
    private val _state = MutableStateFlow(DashboardUiState())
    val state: StateFlow<DashboardUiState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        viewModelScope.launch {
            monitor.isOnline.collect { on ->
                _state.update { it.copy(online = on) }
                if (on) load(silent = _state.value.content is Loadable.Content)
            }
        }
        viewModelScope.launch { tasks.revision.drop(1).collect { load(silent = true) } }
    }

    private fun load(silent: Boolean, refreshing: Boolean = false) {
        job?.cancel()
        job = viewModelScope.launch {
            if (!silent) _state.update { it.copy(content = Loadable.Loading) }
            _state.update { it.copy(refreshing = refreshing) }
            when (val r = dashboard.personal()) {
                is AppResult.Success -> _state.update { it.copy(content = Loadable.Content(r.value), refreshing = false) }
                is AppResult.Failure -> _state.update { if (silent && it.content is Loadable.Content) it.copy(refreshing = false) else it.copy(content = Loadable.Failed(r.error), refreshing = false) }
            }
            val user = session.currentUser
            if (user != null && user.isBusiness && user.role == co.tay.app.domain.model.SystemRole.Employee) {
                (extensions.list(mine = true) as? AppResult.Success)?.let { r -> _state.update { it.copy(extensions = r.value) } }
            }
        }
    }

    override fun retry() = load(silent = false)
    override fun refresh() = load(silent = true, refreshing = true)

    override fun askComplete(task: Task) {
        // Ignore taps while a completion is being written (a second tap must not open a second dialog or complete twice).
        if (_state.value.busyTaskId != null) return
        _state.update { it.copy(confirmingComplete = task) }
    }

    override fun cancelComplete() {
        if (_state.value.busyTaskId != null) return // already confirmed: it is being saved, the dialog closes by itself
        _state.update { it.copy(confirmingComplete = null) }
    }

    override fun confirmComplete() {
        val task = _state.value.confirmingComplete ?: return
        if (_state.value.busyTaskId != null) return
        viewModelScope.launch {
            _state.update { it.copy(busyTaskId = task.id) }
            try {
                taskActions.changeStatus(task, TaskStatus.Completed)
            } finally {
                _state.update { it.copy(busyTaskId = null, confirmingComplete = null) }
            }
        }
    }

    override fun markFollowUpDone(f: FollowUpWithTask) {
        viewModelScope.launch {
            _state.update { it.copy(busyFollowUpId = f.id) }
            followUps.markDone(f.taskId)
            _state.update { it.copy(busyFollowUpId = null) }
        }
    }

    override fun startReschedule(f: FollowUpWithTask?) { _state.update { it.copy(rescheduling = f, rescheduleError = null, rescheduleBusy = false) } }

    override fun reschedule(due: LocalDateTime) {
        val f = _state.value.rescheduling ?: return
        viewModelScope.launch {
            _state.update { it.copy(rescheduleBusy = true, rescheduleError = null) }
            followUps.reschedule(f.taskId, Format.toIso(due))
                .onSuccess { _state.update { s -> s.copy(rescheduling = null, rescheduleBusy = false) } }
                .onFailure { e -> _state.update { s -> s.copy(rescheduleBusy = false, rescheduleError = e.fieldError("dueAt") ?: e.message) } }
        }
    }

    override fun openTaskList(request: TaskListRequest, navigate: () -> Unit) { handoff.post(request); navigate() }
}
