package co.tay.app.feature.tasks.extensions

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.snapshot
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** `null` = all. */
data class MyExtensionsUiState(
    val content: Loadable<List<ExtensionWithTask>> = Loadable.Loading,
    val filter: ExtensionStatus? = null,
    val online: Boolean = true,
) {
    val all: List<ExtensionWithTask> get() = (content as? Loadable.Content)?.data.orEmpty()
    val visible: List<ExtensionWithTask> get() = if (filter == null) all else all.filter { it.status == filter }
    fun count(s: ExtensionStatus) = all.count { it.status == s }
}

@HiltViewModel
class MyExtensionsViewModel @Inject constructor(
    private val repo: ExtensionRepository,
    tasks: TaskRepository,
    monitor: NetworkMonitor,
    lookup: LookupRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(MyExtensionsUiState())
    val state: StateFlow<MyExtensionsUiState> = _state.asStateFlow()
    val lookups: StateFlow<Lookups> = lookup.snapshot(viewModelScope)
    private var job: Job? = null

    init {
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch { monitor.isOnline.collect { on -> _state.update { it.copy(online = on) }; if (on) load(silent = _state.value.content is Loadable.Content) } }
        viewModelScope.launch { tasks.revision.drop(1).collect { load(silent = true) } }
    }

    private fun load(silent: Boolean) {
        job?.cancel()
        job = viewModelScope.launch {
            if (!silent) _state.update { it.copy(content = Loadable.Loading) }
            when (val r = repo.list(mine = true)) {
                is AppResult.Success -> _state.update { it.copy(content = Loadable.Content(r.value)) }
                is AppResult.Failure -> if (!silent || _state.value.all.isEmpty()) _state.update { it.copy(content = Loadable.Failed(r.error)) }
            }
        }
    }

    fun setFilter(f: ExtensionStatus?) { _state.update { it.copy(filter = f) } }
    fun refresh() = load(silent = true)
    fun retry() = load(silent = false)
}
