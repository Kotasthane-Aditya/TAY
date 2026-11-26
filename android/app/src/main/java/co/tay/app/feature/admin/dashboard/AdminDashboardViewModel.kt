package co.tay.app.feature.admin.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.map
import co.tay.app.data.remote.dto.AdminAlert
import co.tay.app.data.remote.dto.AdminDashboardResponse
import co.tay.app.data.remote.dto.AssignTaskRequest
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Team
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.admin.tasks.AdminTaskFilterHandoff
import co.tay.app.feature.admin.tasks.AssignAction
import co.tay.app.feature.admin.tasks.runBulk
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** Alert filter chips (web `AlertFilter`). */
enum class AlertFilter(val kind: String?) {
    All(null), Overdue("overdue"), Aging("aging"), Escalated("escalated");

    val label: String get() = when (this) { All -> tr("All"); Overdue -> tr("Overdue"); Aging -> tr("Aging"); Escalated -> tr("Escalated") }
}

object AlertRules {
    fun counts(alerts: List<AdminAlert>): Map<AlertFilter, Int> = AlertFilter.entries.associateWith { f -> if (f.kind == null) alerts.size else alerts.count { it.kind == f.kind } }
    fun filter(alerts: List<AdminAlert>, f: AlertFilter) = if (f.kind == null) alerts else alerts.filter { it.kind == f.kind }
    /** Busiest first: open + overdue (web `Workload`). */
    fun workloadOrder(d: AdminDashboardResponse) = d.workload.sortedByDescending { it.open + it.overdue }
    /** Escalated alerts cannot be escalated again. */
    fun canEscalate(a: AdminAlert) = a.kind != "escalated"
}

data class AdminDashboardState(
    val data: Loadable<AdminDashboardResponse> = Loadable.Loading,
    val refreshing: Boolean = false,
    val filter: AlertFilter = AlertFilter.All,
    val action: AssignAction? = null,
    val busy: Boolean = false,
)

@HiltViewModel
class AdminDashboardViewModel @Inject constructor(
    private val dashboard: DashboardRepository,
    private val tasks: TaskRepository,
    private val lookup: LookupRepository,
    private val handoff: AdminTaskFilterHandoff,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(AdminDashboardState())
    val state: StateFlow<AdminDashboardState> = _state.asStateFlow()
    val people: StateFlow<List<DirectoryEntry>> = lookup.people
    val teams: StateFlow<List<Team>> = lookup.teams

    init {
        viewModelScope.launch { lookup.load() }
        load()
        // Refetch when tasks change elsewhere (sync, edits); the first emission is the current value.
        viewModelScope.launch { tasks.revision.drop(1).collect { load(silent = true) } }
    }

    fun load(refresh: Boolean = false, silent: Boolean = false) {
        viewModelScope.launch {
            if (refresh) _state.update { it.copy(refreshing = true) }
            else if (!silent && _state.value.data !is Loadable.Content) _state.update { it.copy(data = Loadable.Loading) }
            when (val r = dashboard.admin()) {
                is AppResult.Success -> _state.update { it.copy(data = Loadable.Content(r.value), refreshing = false) }
                is AppResult.Failure -> _state.update {
                    if (it.data is Loadable.Content) { if (!silent) messenger.error(r.error); it.copy(refreshing = false) }
                    else it.copy(data = Loadable.Failed(r.error), refreshing = false)
                }
            }
        }
    }

    fun setFilter(f: AlertFilter) = _state.update { it.copy(filter = f) }

    /** Totals tiles open the task manager pre-filtered; the route has no arguments so the status goes through the hand-off. */
    fun offerStatus(status: TaskStatus?) = handoff.offer(status)

    fun startAction(alert: AdminAlert, escalate: Boolean) {
        val subject = (alert.number?.let { "$it · " } ?: "") + alert.title
        _state.update { it.copy(action = AssignAction(listOf(alert.taskId), escalate, subject)) }
    }

    fun dismissAction() { if (!_state.value.busy) _state.update { it.copy(action = null) } }

    fun submitAction(assigneeIds: List<String>, note: String?) {
        val a = _state.value.action ?: return
        if (_state.value.busy) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            val mode = if (a.escalate) "escalate" else "reassign"
            val o = runBulk(a.taskIds) { id -> tasks.assign(id, AssignTaskRequest(assigneeIds = assigneeIds, mode = mode, note = note)).map { false } }
            _state.update { it.copy(busy = false, action = null) }
            if (o.ok > 0) messenger.success(if (a.escalate) tr("{count, plural, one {Escalated # task} other {Escalated # tasks}}", "count" to o.ok) else tr("{count, plural, one {Reassigned # task} other {Reassigned # tasks}}", "count" to o.ok))
            if (o.failed > 0) messenger.error(tr("{failed} task(s) could not be updated", "failed" to o.failed), o.firstError)
            load(silent = true)
        }
    }
}
