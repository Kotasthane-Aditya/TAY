package co.tay.app.feature.tasks.list

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.onFailure
import co.tay.app.core.datastore.TaskViewMode
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.designsystem.components.buildReportRoleSuggestions
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.utilities.patch
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskList
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.components.snapshot
import co.tay.app.feature.tasks.logic.CalendarLogic
import co.tay.app.feature.tasks.logic.TaskFilterState
import co.tay.app.feature.tasks.logic.TaskPermissions
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.YearMonth
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class TasksUiState(
    val view: TaskViewMode = TaskViewMode.Calendar,
    val filters: TaskFilterState = TaskFilterState(),
    val month: YearMonth = YearMonth.now(),
    val items: List<Task> = emptyList(),
    val total: Int = 0,
    val loadedPages: Int = 0,
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    val error: ApiError? = null,
    /** True when the server could not be reached and the list comes from the on-device cache. */
    val fromCache: Boolean = false,
    val busyIds: Set<String> = emptySet(),
    val selecting: Boolean = false,
    val selected: Set<String> = emptySet(),
    val bulkBusy: Boolean = false,
    val rolePromptDismissed: Boolean = false,
    val savingRole: Boolean = false,
) {
    val hasMore: Boolean get() = view == TaskViewMode.List && !fromCache && items.size < total
    val isEmptyAndLoading: Boolean get() = items.isEmpty() && loading
}

interface TasksActions {
    fun setView(view: TaskViewMode)
    fun setSearch(q: String)
    fun setKind(kind: TaskKind)
    fun updateFilters(change: (TaskFilterState) -> TaskFilterState)
    fun clearFilters()
    fun refresh()
    fun retry()
    fun loadMore()
    fun moveTo(task: Task, status: TaskStatus)
    fun setMonth(month: YearMonth)
    fun setSelecting(on: Boolean)
    fun toggleSelected(id: String)
    fun completeSelected()
    fun reschedule(task: Task, to: LocalDateTime)
    fun dismissRolePrompt()
    fun saveRole(jobRole: String, reportsTo: String, onError: (String) -> Unit)
}

@HiltViewModel
class TasksViewModel @Inject constructor(
    private val repo: TaskRepository,
    private val auth: AuthRepository,
    private val actions: TaskActions,
    private val prefs: UserPreferences,
    private val session: SessionManager,
    private val reminders: ReminderScheduler,
    private val messenger: AppMessenger,
    private val handoff: TaskFilterHandoff,
    lookup: LookupRepository,
) : ViewModel(), TasksActions {
    private val _state = MutableStateFlow(TasksUiState())
    val state: StateFlow<TasksUiState> = _state.asStateFlow()
    val reportSuggestions: StateFlow<List<String>> = combine(lookup.designations, lookup.people) { des, ppl ->
        buildReportRoleSuggestions(session.currentUser?.id, des, ppl)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())
    val lookups: StateFlow<Lookups> = lookup.snapshot(viewModelScope)

    private val ready = CompletableDeferred<Unit>()
    private var loadJob: Job? = null
    private var searchJob: Job? = null

    init {
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch {
            // Persisted view mode; the first emission decides what the first load fetches.
            val stored = prefs.flow.first().taskView
            val storedKind = meId?.let { runCatching { prefs.taskKind(it) }.getOrNull() }
            val req = handoff.take()
            val filters = (req?.filters ?: _state.value.filters).let { it.copy(kind = resolveKind(it.kind, storedKind)) }
            _state.update { it.copy(view = req?.view ?: stored, filters = filters) }
            if (req?.view != null) prefs.setTaskView(req.view)
            reload()
            ready.complete(Unit)
            repo.revision.drop(1).collect { reload(silent = true) }
        }
    }

    private val me get() = session.currentUser
    private val meId get() = me?.id

    /** Every account has a kind (requested, else last choice, else Organizational for organisations / Individual for individual accounts). */
    private fun resolveKind(requested: TaskKind?, stored: TaskKind?): TaskKind? = TaskKind.resolve(requested, stored, me?.isBusiness == true)

    private fun TaskFilterState.query(page: Int? = null, pageSize: Int? = null, calendar: Pair<java.time.LocalDate, java.time.LocalDate>? = null) =
        toQuery(page = page, pageSize = pageSize, calendar = calendar, canViewAll = me?.can(Perm.TASK_VIEW_ALL) == true)

    /**
     * Applies a dashboard request posted while the Tasks screen is open. Called from the screen's composition (not from
     * the ViewModel scope): a ViewModel left behind by navigation can outlive its screen for a moment, and would swallow
     * the request meant for the new one. Starts only after the initial load decided the first state.
     */
    suspend fun collectHandoff() {
        ready.await()
        handoff.request.filterNotNull().collect { r -> handoff.take(); applyRequest(r) }
    }

    private fun applyRequest(r: TaskListRequest) {
        // A tile that names no kind keeps the one on screen; one that suggests a kind shows it (without overwriting the saved choice).
        val filters = r.filters.copy(kind = resolveKind(r.filters.kind, _state.value.filters.kind))
        _state.update { it.copy(filters = filters, view = r.view ?: it.view, items = emptyList(), total = 0, loadedPages = 0, selecting = false, selected = emptySet()) }
        r.view?.let { v -> viewModelScope.launch { prefs.setTaskView(v) } }
        reload()
    }

    private suspend fun fetch(s: TasksUiState, pageSize: Int, page: Int): AppResult<TaskList> = when (s.view) {
        TaskViewMode.List -> repo.list(s.filters.query(page = page, pageSize = pageSize))
        TaskViewMode.Board -> repo.listAll(s.filters.query())
        TaskViewMode.Calendar -> repo.listAll(s.filters.query(calendar = CalendarLogic.range(s.month)))
    }

    private fun reload(silent: Boolean = false, refreshing: Boolean = false) {
        loadJob?.cancel()
        val snapshot = _state.value
        loadJob = viewModelScope.launch {
            _state.update { it.copy(loading = true, refreshing = refreshing, loadingMore = false, error = null) }
            // After a mutation keep every page the user already scrolled through (capped at the server limit of 500).
            val pages = if (silent) snapshot.loadedPages.coerceAtLeast(1) else 1
            val size = if (snapshot.view == TaskViewMode.List) minOf(MAX_PAGE_SIZE, pages * PAGE_SIZE) else PAGE_SIZE
            when (val r = fetch(snapshot, size, 1)) {
                is AppResult.Success -> {
                    _state.update {
                        it.copy(items = r.value.items, total = r.value.total, fromCache = r.value.fromCache, loading = false, refreshing = false,
                            loadedPages = if (size > PAGE_SIZE) size / PAGE_SIZE else 1, selected = it.selected.intersect(r.value.items.mapTo(HashSet()) { t -> t.id }))
                    }
                    reminders.sync(r.value.items)
                }
                is AppResult.Failure -> {
                    _state.update { it.copy(loading = false, refreshing = false, error = r.error) }
                    if (_state.value.items.isNotEmpty()) messenger.error(r.error)
                }
            }
        }
    }

    override fun setView(view: TaskViewMode) {
        if (view == _state.value.view) return
        _state.update { it.copy(view = view, items = emptyList(), total = 0, loadedPages = 0, selecting = false, selected = emptySet(), error = null) }
        viewModelScope.launch { prefs.setTaskView(view) }
        reload()
    }

    override fun setSearch(q: String) {
        _state.update { it.copy(filters = it.filters.copy(q = q)) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch { delay(SEARCH_DEBOUNCE_MS); reload() }
    }

    override fun setKind(kind: TaskKind) {
        if (me == null || kind == _state.value.filters.kind) return
        _state.update { it.copy(filters = it.filters.copy(kind = kind), items = emptyList(), total = 0, loadedPages = 0, selecting = false, selected = emptySet(), error = null) }
        meId?.let { id -> viewModelScope.launch { runCatching { prefs.setTaskKind(id, kind) } } }
        reload()
    }

    override fun updateFilters(change: (TaskFilterState) -> TaskFilterState) {
        _state.update { it.copy(filters = change(it.filters)) }
        searchJob?.cancel()
        reload()
    }

    override fun clearFilters() = updateFilters { it.cleared() }

    override fun refresh() = reload(silent = true, refreshing = true)
    override fun retry() = reload()

    override fun loadMore() {
        val s = _state.value
        if (!s.hasMore || s.loading || s.loadingMore) return
        _state.update { it.copy(loadingMore = true) }
        viewModelScope.launch {
            val next = s.loadedPages + 1
            when (val r = repo.list(s.filters.query(page = next, pageSize = PAGE_SIZE))) {
                is AppResult.Success -> _state.update {
                    val merged = (it.items + r.value.items).distinctBy { t -> t.id }
                    it.copy(items = merged, total = r.value.total.coerceAtLeast(merged.size), loadedPages = next, loadingMore = false, fromCache = it.fromCache || r.value.fromCache)
                }
                is AppResult.Failure -> { _state.update { it.copy(loadingMore = false) }; messenger.error(r.error) }
            }
        }
    }

    override fun moveTo(task: Task, status: TaskStatus) {
        viewModelScope.launch {
            _state.update { it.copy(busyIds = it.busyIds + task.id) }
            actions.changeStatus(task, status)
            _state.update { it.copy(busyIds = it.busyIds - task.id) }
        }
    }

    override fun setMonth(month: YearMonth) {
        _state.update { it.copy(month = month) }
        if (_state.value.view == TaskViewMode.Calendar) reload()
    }

    override fun setSelecting(on: Boolean) { _state.update { it.copy(selecting = on, selected = emptySet()) } }

    override fun toggleSelected(id: String) {
        _state.update { s ->
            val task = s.items.firstOrNull { it.id == id }
            when {
                id in s.selected -> s.copy(selected = s.selected - id)
                // Completed tasks (nothing to do) and tasks the person may not change cannot be ticked.
                task == null || !TaskPermissions.canSelectForCompletion(session.currentUser, task) -> s
                else -> s.copy(selected = s.selected + id)
            }
        }
    }

    override fun completeSelected() {
        val s = _state.value
        if (s.bulkBusy) return
        val user = session.currentUser
        val todo = s.items.filter { it.id in s.selected && TaskPermissions.canSelectForCompletion(user, it) }
        if (todo.isEmpty()) { messenger.info(tr("Pick at least one task that is not completed yet")); return }
        viewModelScope.launch {
            _state.update { it.copy(bulkBusy = true) }
            actions.completeMany(todo)
            _state.update { it.copy(bulkBusy = false, selecting = false, selected = emptySet()) }
        }
    }

    override fun reschedule(task: Task, to: LocalDateTime) {
        if (!TaskPermissions.canManage(session.currentUser, task)) {
            messenger.warning(tr("Ask your manager — request an extension"), tr("Only the task owner can move this deadline. Open the task to request more time."))
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(busyIds = it.busyIds + task.id) }
            actions.reschedule(task, Format.toIso(to), tr("Rescheduled from calendar")).onFailure { messenger.error(tr("Could not reschedule"), it.message) }
            _state.update { it.copy(busyIds = it.busyIds - task.id) }
        }
    }

    override fun dismissRolePrompt() {
        _state.update { it.copy(rolePromptDismissed = true) }
    }

    override fun saveRole(jobRole: String, reportsTo: String, onError: (String) -> Unit) {
        val role = jobRole.trim()
        val mgr = reportsTo.trim()
        if (role.isEmpty() || mgr.isEmpty()) {
            onError(tr("Please enter both your role and who you report to."))
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(savingRole = true) }
            when (val r = auth.updateProfile(patch { set("jobRole", role); set("reportsTo", mgr) })) {
                is AppResult.Success -> {
                    messenger.success(tr("Role & reporting saved"))
                    _state.update { it.copy(savingRole = false, rolePromptDismissed = true) }
                }
                is AppResult.Failure -> {
                    _state.update { it.copy(savingRole = false) }
                    onError(r.error.message)
                }
            }
        }
    }

    companion object {
        const val PAGE_SIZE = 30
        const val MAX_PAGE_SIZE = 500
        const val SEARCH_DEBOUNCE_MS = 300L
    }
}
