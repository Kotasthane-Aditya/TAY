package co.tay.app.feature.tasks.followups

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.onFailure
import co.tay.app.core.common.onSuccess
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.FollowUpActions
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

data class FollowUpsUiState(
    val content: Loadable<List<FollowUpWithTask>> = Loadable.Loading,
    val status: FollowUpStatus = FollowUpStatus.Pending,
    val orgScope: Boolean = false,
    val online: Boolean = true,
    val busyId: String? = null,
    val rescheduling: FollowUpWithTask? = null,
    val rescheduleBusy: Boolean = false,
    val rescheduleError: String? = null,
) {
    val all: List<FollowUpWithTask> get() = (content as? Loadable.Content)?.data.orEmpty()
}

interface FollowUpsActions {
    fun setStatus(status: FollowUpStatus)
    fun setOrgScope(org: Boolean)
    fun refresh()
    fun retry()
    fun markDone(f: FollowUpWithTask)
    fun startReschedule(f: FollowUpWithTask?)
    fun reschedule(due: LocalDateTime)
}

@HiltViewModel
class FollowUpsViewModel @Inject constructor(
    private val repo: TaskRepository,
    private val actions: FollowUpActions,
    monitor: NetworkMonitor,
) : ViewModel(), FollowUpsActions {
    private val _state = MutableStateFlow(FollowUpsUiState())
    val state: StateFlow<FollowUpsUiState> = _state.asStateFlow()
    private var job: Job? = null

    init {
        viewModelScope.launch {
            // Same triggers as the web page: scope, task revision, connectivity.
            monitor.isOnline.collect { on -> _state.update { it.copy(online = on) }; if (on) load(silent = _state.value.content is Loadable.Content) }
        }
        viewModelScope.launch { repo.revision.drop(1).collect { load(silent = true) } }
    }

    private fun load(silent: Boolean) {
        job?.cancel()
        job = viewModelScope.launch {
            if (!silent) _state.update { it.copy(content = Loadable.Loading) }
            // All statuses at once so the tab counts are right.
            when (val r = repo.followUps(emptyList(), _state.value.orgScope)) {
                is AppResult.Success -> _state.update { it.copy(content = Loadable.Content(r.value)) }
                is AppResult.Failure -> if (!silent || _state.value.all.isEmpty()) _state.update { it.copy(content = Loadable.Failed(r.error)) }
            }
        }
    }

    override fun setStatus(status: FollowUpStatus) { _state.update { it.copy(status = status) } }
    override fun setOrgScope(org: Boolean) { _state.update { it.copy(orgScope = org) }; load(silent = false) }
    override fun refresh() = load(silent = true)
    override fun retry() = load(silent = false)

    override fun markDone(f: FollowUpWithTask) {
        viewModelScope.launch {
            _state.update { it.copy(busyId = f.id) }
            actions.markDone(f.taskId)
            _state.update { it.copy(busyId = null) }
        }
    }

    override fun startReschedule(f: FollowUpWithTask?) { _state.update { it.copy(rescheduling = f, rescheduleError = null, rescheduleBusy = false) } }

    override fun reschedule(due: LocalDateTime) {
        val f = _state.value.rescheduling ?: return
        viewModelScope.launch {
            _state.update { it.copy(rescheduleBusy = true, rescheduleError = null) }
            actions.reschedule(f.taskId, Format.toIso(due))
                .onSuccess { _state.update { s -> s.copy(rescheduling = null, rescheduleBusy = false) } }
                .onFailure { e -> _state.update { s -> s.copy(rescheduleBusy = false, rescheduleError = e.fieldError("dueAt") ?: e.message) } }
        }
    }
}
