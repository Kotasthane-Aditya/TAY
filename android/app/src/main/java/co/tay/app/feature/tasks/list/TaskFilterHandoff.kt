package co.tay.app.feature.tasks.list

import co.tay.app.core.datastore.TaskViewMode
import co.tay.app.feature.tasks.logic.TaskFilterState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/** A request to open the Tasks screen with filters pre-applied (dashboard tiles: "Overdue", "Due today", "Calendar"…). */
data class TaskListRequest(val filters: TaskFilterState, val view: TaskViewMode? = null)

/**
 * The Tasks route takes no arguments, so screens that link into a filtered list leave the request here and the Tasks
 * ViewModel picks it up (once) when it starts.
 */
@Singleton
class TaskFilterHandoff @Inject constructor() {
    private val _request = MutableStateFlow<TaskListRequest?>(null)
    val request: StateFlow<TaskListRequest?> = _request.asStateFlow()
    fun post(request: TaskListRequest) { _request.value = request }
    fun take(): TaskListRequest? = _request.value.also { _request.value = null }
}
