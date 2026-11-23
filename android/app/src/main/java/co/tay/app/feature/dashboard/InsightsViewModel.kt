package co.tay.app.feature.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.ProductivityStats
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Task
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.snapshot
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class InsightsData(
    val tasks: List<Task>,
    val stats: ProductivityStats,
    val fromCache: Boolean,
    val turnaround: Turnaround,
    /** Whole percent, or null when nothing has been completed yet (there is nothing to measure). */
    val onTimeRate: Int?,
)

@HiltViewModel
class InsightsViewModel @Inject constructor(
    private val tasksRepo: TaskRepository,
    private val dashboard: DashboardRepository,
    private val session: SessionManager,
    lookup: LookupRepository,
) : ViewModel() {
    private val _state = MutableStateFlow<Loadable<InsightsData>>(Loadable.Loading)
    val state: StateFlow<Loadable<InsightsData>> = _state.asStateFlow()
    val lookups: StateFlow<Lookups> = lookup.snapshot(viewModelScope)

    init {
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch { tasksRepo.revision.drop(1).collect { load(silent = true) } }
        load(silent = false)
    }

    fun retry() = load(silent = false)
    fun refresh() = load(silent = true)

    private fun load(silent: Boolean) {
        viewModelScope.launch {
            if (!silent) _state.value = Loadable.Loading
            val (tasksRes, dash) = coroutineScope {
                val t = async { tasksRepo.listAll(TaskQuery(scope = "mine")) }
                val d = async { dashboard.personal() }
                t.await() to d.await()
            }
            when (tasksRes) {
                is AppResult.Failure -> if (!silent || _state.value !is Loadable.Content) _state.value = Loadable.Failed(tasksRes.error)
                is AppResult.Success -> {
                    val tasks = tasksRes.value.items
                    val serverStats = (dash as? AppResult.Success)?.value?.stats
                    val stats = serverStats ?: InsightsLogic.computeStats(tasks)
                    // Everything on this screen is about the signed-in user's own tasks, so the turnaround is computed from them
                    // (the /reports endpoint covers the whole organisation for managers and admins).
                    val turnaround = InsightsLogic.computeTurnaround(tasks)
                    val rate = InsightsLogic.onTimePercent(stats)
                    _state.value = Loadable.Content(InsightsData(tasks, stats, tasksRes.value.fromCache || serverStats == null, turnaround, rate), fromCache = tasksRes.value.fromCache || serverStats == null)
                }
            }
        }
    }
}
