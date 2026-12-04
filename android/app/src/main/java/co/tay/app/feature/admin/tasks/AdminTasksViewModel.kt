package co.tay.app.feature.admin.tasks

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.map
import co.tay.app.core.export.CsvWriter
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.files.FileRepository
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.AssignTaskRequest
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.Team
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

/** Filters of the organisation task manager (web `AdminTasksPage` state). */
data class AdminTaskFilters(
    val search: String = "",
    val status: TaskStatus? = null,
    val priority: Priority? = null,
    val categoryId: String? = null,
    val assigneeId: String? = null,
    /** dueAt | -dueAt | priority | -updatedAt | createdAt */
    val sort: String = "dueAt",
) {
    val activeCount: Int get() = listOf(search.isNotBlank(), status != null, priority != null, categoryId != null, assigneeId != null).count { it }

    /** Always the organisation scope (needs task.view_all). */
    fun toQuery(page: Int? = null, pageSize: Int? = null) = TaskQuery(
        scope = "org",
        q = search.trim().ifEmpty { null },
        status = listOfNotNull(status),
        priority = listOfNotNull(priority),
        categoryId = listOfNotNull(categoryId),
        assigneeId = listOfNotNull(assigneeId),
        sort = sort,
        page = page,
        pageSize = pageSize,
    )

    fun cleared() = copy(search = "", status = null, priority = null, categoryId = null, assigneeId = null)
}

/** Selection rules of the task list. */
object TaskSelection {
    fun toggle(selected: Set<String>, id: String) = if (id in selected) selected - id else selected + id
    fun allSelected(visible: List<String>, selected: Set<String>) = visible.isNotEmpty() && visible.all { it in selected }
    fun toggleAll(visible: List<String>, selected: Set<String>) = if (allSelected(visible, selected)) emptySet() else visible.toSet()
    /** Drops selections that are no longer in the list. */
    fun prune(selected: Set<String>, visible: List<String>): Set<String> = if (selected.isEmpty()) selected else selected.intersect(visible.toSet())
}

sealed interface AdminTasksDialog {
    data class Assign(val action: AssignAction) : AdminTasksDialog
    data object ConfirmComplete : AdminTasksDialog
    data object ConfirmDelete : AdminTasksDialog
}

data class AdminTasksState(
    val filters: AdminTaskFilters = AdminTaskFilters(),
    val items: List<Task> = emptyList(),
    val total: Int = 0,
    val page: Int = 0,
    val loading: Boolean = true,
    val loadingMore: Boolean = false,
    val refreshing: Boolean = false,
    val error: ApiError? = null,
    val fromCache: Boolean = false,
    val selected: Set<String> = emptySet(),
    val busy: Boolean = false,
    val exporting: Boolean = false,
    val dialog: AdminTasksDialog? = null,
) {
    val hasMore: Boolean get() = items.size < total
    val selectedTasks: List<Task> get() = items.filter { it.id in selected }
}

sealed interface AdminTasksEffect {
    data class Exported(val file: ExportedFile) : AdminTasksEffect
}

/** Hand-off from the dashboard tiles to the task manager: the route has no arguments, so the status filter travels here. */
@Singleton
class AdminTaskFilterHandoff @Inject constructor() {
    @Volatile private var status: TaskStatus? = null
    fun offer(status: TaskStatus?) { this.status = status }
    fun consume(): TaskStatus? = status.also { status = null }
}

@OptIn(FlowPreview::class)
@HiltViewModel
class AdminTasksViewModel @Inject constructor(
    private val tasks: TaskRepository,
    private val lookup: LookupRepository,
    private val files: FileRepository,
    private val messenger: AppMessenger,
    private val handoff: AdminTaskFilterHandoff,
    private val session: SessionManager,
) : ViewModel() {
    private val _state = MutableStateFlow(AdminTasksState())
    val state: StateFlow<AdminTasksState> = _state.asStateFlow()
    private val _effects = Channel<AdminTasksEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    val categories: StateFlow<List<Category>> = lookup.categories
    val people: StateFlow<List<DirectoryEntry>> = lookup.people
    val teams: StateFlow<List<Team>> = lookup.teams

    private val refreshNonce = MutableStateFlow(0)
    private var loadMoreJob: Job? = null
    private var appliedSearch = ""

    init {
        handoff.consume()?.let { s -> _state.update { it.copy(filters = it.filters.copy(status = s)) } }
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch {
            val filters = _state.map { it.filters }
                .distinctUntilChanged()
                .debounce { f -> if (f.search == appliedSearch) 0L else SEARCH_DEBOUNCE_MS }
                .distinctUntilChanged()
            combine(filters, tasks.revision, refreshNonce) { f, _, _ -> f }.collectLatest { f ->
                appliedSearch = f.search
                loadFirstPage(f)
            }
        }
    }

    fun setSearch(v: String) = updateFilters { it.copy(search = v) }
    fun setStatus(v: TaskStatus?) = updateFilters { it.copy(status = v) }
    fun setPriority(v: Priority?) = updateFilters { it.copy(priority = v) }
    fun setCategory(v: String?) = updateFilters { it.copy(categoryId = v) }
    fun setAssignee(v: String?) = updateFilters { it.copy(assigneeId = v) }
    fun setSort(v: String) = updateFilters { it.copy(sort = v) }
    fun clearFilters() = updateFilters { it.cleared() }

    private fun updateFilters(f: (AdminTaskFilters) -> AdminTaskFilters) = _state.update { it.copy(filters = f(it.filters)) }

    fun retry() { refreshNonce.update { it + 1 } }

    fun refresh() {
        _state.update { it.copy(refreshing = true) }
        refreshNonce.update { it + 1 }
    }

    private suspend fun loadFirstPage(f: AdminTaskFilters) {
        loadMoreJob?.cancel()
        _state.update { it.copy(loading = true, loadingMore = false, error = null) }
        when (val r = tasks.list(f.toQuery(page = 1, pageSize = PAGE_SIZE))) {
            is AppResult.Success -> _state.update { s ->
                val items = r.value.items
                s.copy(items = items, total = r.value.total, page = 1, loading = false, refreshing = false, fromCache = r.value.fromCache, error = null,
                    selected = TaskSelection.prune(s.selected, items.map { it.id }))
            }
            is AppResult.Failure -> _state.update { s ->
                if (s.items.isEmpty()) s.copy(loading = false, refreshing = false, error = r.error)
                else { messenger.error(r.error); s.copy(loading = false, refreshing = false) }
            }
        }
    }

    fun loadMore() {
        val s = _state.value
        if (s.loading || s.loadingMore || !s.hasMore || s.error != null) return
        loadMoreJob = viewModelScope.launch {
            _state.update { it.copy(loadingMore = true) }
            val next = s.page + 1
            when (val r = tasks.list(s.filters.toQuery(page = next, pageSize = PAGE_SIZE))) {
                is AppResult.Success -> _state.update { cur ->
                    val merged = (cur.items + r.value.items).distinctBy { it.id }
                    // an empty page ends paging even if the server total was stale
                    cur.copy(items = merged, page = next, loadingMore = false, total = if (r.value.items.isEmpty()) merged.size else cur.total, fromCache = cur.fromCache || r.value.fromCache)
                }
                is AppResult.Failure -> { messenger.error(r.error); _state.update { it.copy(loadingMore = false) } }
            }
        }
    }

    // ---------- selection ----------

    fun toggleSelected(id: String) = _state.update { it.copy(selected = TaskSelection.toggle(it.selected, id)) }
    fun toggleAll() = _state.update { it.copy(selected = TaskSelection.toggleAll(it.items.map { t -> t.id }, it.selected)) }
    fun clearSelection() = _state.update { it.copy(selected = emptySet()) }

    // ---------- bulk actions ----------

    fun openAssign(escalate: Boolean) {
        val ids = _state.value.selected.toList()
        if (ids.isNotEmpty()) _state.update { it.copy(dialog = AdminTasksDialog.Assign(AssignAction(ids, escalate, null))) }
    }

    fun confirmComplete() { if (_state.value.selected.isNotEmpty()) _state.update { it.copy(dialog = AdminTasksDialog.ConfirmComplete) } }
    fun confirmDelete() { if (_state.value.selected.isNotEmpty()) _state.update { it.copy(dialog = AdminTasksDialog.ConfirmDelete) } }
    fun dismissDialog() { if (!_state.value.busy) _state.update { it.copy(dialog = null) } }

    fun assign(assigneeIds: List<String>, note: String?) {
        val d = _state.value.dialog as? AdminTasksDialog.Assign ?: return
        val mode = if (d.action.escalate) "escalate" else "reassign"
        runBulkJob({ n -> if (d.action.escalate) tr("{count, plural, one {Escalated # task} other {Escalated # tasks}}", "count" to n) else tr("{count, plural, one {Reassigned # task} other {Reassigned # tasks}}", "count" to n) }, d.action.taskIds) { id ->
            tasks.assign(id, AssignTaskRequest(assigneeIds = assigneeIds, mode = mode, note = note)).map { false }
        }
    }

    fun completeSelected() {
        runBulkJob({ n -> tr("{count, plural, one {Completed # task} other {Completed # tasks}}", "count" to n) }, _state.value.selectedTasks) { t ->
            if (t.status == TaskStatus.Completed) AppResult.Success(false) else tasks.complete(t, "Marked complete by admin", null).map { it.queued }
        }
    }

    fun deleteSelected() {
        runBulkJob({ n -> tr("{count, plural, one {Deleted # task} other {Deleted # tasks}}", "count" to n) }, _state.value.selectedTasks) { t -> tasks.remove(t).map { it.queued } }
    }

    private fun <T> runBulkJob(label: (Int) -> String, items: List<T>, op: suspend (T) -> AppResult<Boolean>) {
        if (_state.value.busy || items.isEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(busy = true) }
            val outcome = runBulk(items, op)
            _state.update { it.copy(busy = false, dialog = null, selected = emptySet()) }
            reportOutcome(label, outcome)
            refreshNonce.update { it + 1 }
        }
    }

    private fun reportOutcome(label: (Int) -> String, o: BulkOutcome) {
        if (o.ok > 0) messenger.success(label(o.ok), if (o.queued > 0) tr("{queued} will sync when you're back online", "queued" to o.queued) else null)
        if (o.failed > 0) messenger.error(tr("{failed} task(s) failed", "failed" to o.failed), o.firstError)
    }

    // ---------- export ----------

    fun exportCsv() {
        val s = _state.value
        if (s.exporting) return
        viewModelScope.launch {
            _state.update { it.copy(exporting = true) }
            when (val r = tasks.listAll(s.filters.toQuery())) {
                is AppResult.Failure -> messenger.error(r.error)
                is AppResult.Success -> {
                    if (r.value.items.isEmpty()) messenger.info(tr("No tasks to export"))
                    else runCatching {
                        val rows = taskCsvRows(r.value.items, { id -> lookup.category(id)?.name.orEmpty() }, { id -> lookup.person(id)?.name ?: id }, ZoneId.systemDefault())
                        val name = "tasks-${java.time.LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}.csv"
                        val file = files.saveToCache(name) { out -> CsvWriter.write(out, rows, bom = true, neutralizeFormulas = true) }
                        _effects.send(AdminTasksEffect.Exported(ExportedFile(file, name, ExportedFile.MIME_CSV)))
                    }.onFailure { messenger.error(tr("Export failed"), it.message) }
                }
            }
            _state.update { it.copy(exporting = false) }
        }
    }

    fun notify(message: String) = messenger.error(message)
    fun openIntent(f: ExportedFile) = files.openIntent(f.file, f.mimeType)
    fun shareIntent(f: ExportedFile) = files.shareIntent(f.file, f.mimeType, f.displayName)
    fun saveTo(f: ExportedFile, uri: android.net.Uri) {
        viewModelScope.launch {
            when (val r = files.copyTo(f.file, uri)) {
                is AppResult.Success -> messenger.success(tr("Saved to your device"))
                is AppResult.Failure -> messenger.error(r.error)
            }
        }
    }

    val canDelete: Boolean get() = session.currentUser?.can(co.tay.app.domain.model.Perm.TASK_DELETE_ANY) == true

    companion object {
        const val PAGE_SIZE = 30
        const val SEARCH_DEBOUNCE_MS = 250L
    }
}

private val CSV_DATE: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")

/** The CSV the web "Export CSV" button writes (header names included). */
fun taskCsvRows(tasks: List<Task>, categoryName: (String?) -> String, personName: (String) -> String, zone: ZoneId): List<List<Any?>> {
    val header = listOf(tr("Number"), tr("Title"), tr("Category"), tr("Assignees"), tr("Priority"), tr("Status"), tr("Due date"), tr("Tags"), tr("Escalated"), tr("Carried forward"))
    val body = tasks.map { t ->
        listOf(
            t.number.orEmpty(), t.title, categoryName(t.categoryId), t.assigneeIds.joinToString("; ") { personName(it) },
            t.priority.label, t.status.label,
            co.tay.app.core.utilities.Format.parse(t.dueAt)?.withZoneSameInstant(zone)?.format(CSV_DATE).orEmpty(),
            t.tags.joinToString("; "), if (t.escalated == true) tr("Yes") else "", t.carryForwardCount,
        )
    }
    return listOf(header) + body
}
