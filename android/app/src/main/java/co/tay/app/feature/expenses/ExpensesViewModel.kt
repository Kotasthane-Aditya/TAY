package co.tay.app.feature.expenses

import android.content.Intent
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.files.FileRepository
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxOp
import co.tay.app.data.remote.dto.ExpenseQuery
import co.tay.app.data.remote.dto.ExpenseSummaryResponse
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.ExpenseRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.SyncRepository
import co.tay.app.domain.repository.TaskRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject

enum class ExpenseScope { Mine, Team }

data class ExpenseFilters(
    val scope: ExpenseScope = ExpenseScope.Mine,
    val preset: DatePreset = DatePreset.Month,
    val customFrom: LocalDate? = null,
    val customTo: LocalDate? = null,
    val categories: Set<ExpenseCategory> = emptySet(),
    val members: Set<String> = emptySet(),
    val query: String = "",
) {
    val range: DateRange get() = ExpenseStats.rangeFor(preset, customFrom, customTo)
    val customInvalid: Boolean get() = ExpenseStats.customInvalid(preset, customFrom, customTo)
    val hasFilters: Boolean get() = query.isNotBlank() || categories.isNotEmpty() || members.isNotEmpty()
}

data class ExpensesUiState(
    val filters: ExpenseFilters = ExpenseFilters(),
    val canTeam: Boolean = false,
    val currency: String = "INR",
    val userId: String? = null,
    val list: Loadable<List<Expense>> = Loadable.Loading,
    val cards: PeriodCards? = null,
    val summary: ExpenseSummaryResponse? = null,
    val summaryError: ApiError? = null,
    val people: List<DirectoryEntry> = emptyList(),
    val form: ExpenseForm? = null,
    val linkableTasks: List<Task> = emptyList(),
    val deleting: Expense? = null,
    val deleteBusy: Boolean = false,
    val exporting: Boolean = false,
) {
    val team: Boolean get() = filters.scope == ExpenseScope.Team && canTeam
    val items: List<Expense> get() = (list as? Loadable.Content)?.data.orEmpty()
}

sealed interface ExpensesEvent { data class Share(val intent: Intent) : ExpensesEvent }

@OptIn(FlowPreview::class)
@HiltViewModel
class ExpensesViewModel @Inject constructor(
    private val expenses: ExpenseRepository,
    private val tasks: TaskRepository,
    private val sync: SyncRepository,
    private val lookup: LookupRepository,
    private val session: SessionManager,
    private val files: FileRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val user = session.currentUser
    private val canTeam = user != null && user.isBusiness && user.can(Perm.EXPENSE_VIEW_ALL)
    private val currency = session.organizationFlow.value?.currency ?: "INR"

    private val _state = MutableStateFlow(ExpensesUiState(canTeam = canTeam, currency = currency, userId = user?.id))
    val state: StateFlow<ExpensesUiState> = _state.asStateFlow()
    private val refreshTick = MutableStateFlow(0)
    private val _events = Channel<ExpensesEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    init {
        if (canTeam) {
            viewModelScope.launch { lookup.load() }
            viewModelScope.launch { lookup.people.collect { p -> _state.update { it.copy(people = p.filter { e -> e.active }) } } }
        }
        val initial = _state.value.filters
        viewModelScope.launch {
            combine(_state.map { it.filters }.distinctUntilChanged().debounce { f -> if (f === initial) 0L else 250L }, expenses.revision, refreshTick) { f, _, _ -> f }
                .collectLatest { load(it) }
        }
    }

    // ---------------------------------------------------------------- filters

    fun setScope(scope: ExpenseScope) = updateFilters { it.copy(scope = scope, members = emptySet()) }
    fun setPreset(p: DatePreset) = updateFilters { it.copy(preset = p) }
    fun setCustomFrom(d: LocalDate?) = updateFilters { it.copy(customFrom = d) }
    fun setCustomTo(d: LocalDate?) = updateFilters { it.copy(customTo = d) }
    fun setCategories(c: Set<ExpenseCategory>) = updateFilters { it.copy(categories = c) }
    fun setMembers(m: Set<String>) = updateFilters { it.copy(members = m) }
    fun setQuery(q: String) = updateFilters { it.copy(query = q) }
    fun clearFilters() = updateFilters { it.copy(categories = emptySet(), members = emptySet(), query = "") }

    private fun updateFilters(change: (ExpenseFilters) -> ExpenseFilters) = _state.update { it.copy(filters = change(it.filters)) }

    fun refresh() { _state.update { it.copy(list = (it.list as? Loadable.Content)?.copy(refreshing = true) ?: Loadable.Loading) }; refreshTick.value++ }

    // ---------------------------------------------------------------- loading

    private suspend fun load(f: ExpenseFilters) = coroutineScope {
        val team = f.scope == ExpenseScope.Team && canTeam
        val scope = if (team) "team" else "mine"
        val range = f.range
        if (f.customInvalid) {
            _state.update { it.copy(list = Loadable.Content(emptyList()), summary = null) }
            return@coroutineScope
        }
        val query = ExpenseQuery(
            from = range.from.toString(), to = range.to.toString(), category = f.categories.toList(), scope = scope,
            userId = if (team) f.members.toList() else emptyList(), q = f.query.trim().ifBlank { null },
        )
        val today = LocalDate.now()
        val listD = async { expenses.list(query) }
        val summaryD = async { expenses.summary(query) }
        val overviewD = async { expenses.list(ExpenseQuery(scope = scope, from = ExpenseStats.overviewFrom(today).toString(), to = today.toString())) }

        when (val r = listD.await()) {
            is AppResult.Success -> {
                _state.update { it.copy(list = Loadable.Content(r.value.items, fromCache = r.value.fromCache)) }
                when (val s = summaryD.await()) {
                    is AppResult.Success -> _state.update { it.copy(summary = s.value, summaryError = null) }
                    is AppResult.Failure ->
                        // Offline or transient: derive the same figures from the entries we have.
                        _state.update { it.copy(summary = ExpenseStats.localSummary(r.value.items, currency, team), summaryError = s.error) }
                }
            }
            is AppResult.Failure -> { _state.update { it.copy(list = Loadable.Failed(r.error), summary = null) }; summaryD.cancel() }
        }
        (overviewD.await() as? AppResult.Success)?.let { r -> _state.update { it.copy(cards = ExpenseStats.cards(r.value.items, today)) } }
    }

    // ---------------------------------------------------------------- manual form

    fun openNew(description: String = "") {
        _state.update { it.copy(form = ExpenseForm.forNew(currency, description.take(200))) }
        loadLinkableTasks()
    }

    fun openEdit(e: Expense) {
        _state.update { it.copy(form = ExpenseForm.forEdit(e)) }
        loadLinkableTasks()
    }

    fun closeForm() = _state.update { if (it.form?.busy == true) it else it.copy(form = null) }

    fun editForm(change: (ExpenseForm) -> ExpenseForm, clearError: String? = null) = _state.update { s ->
        s.copy(form = s.form?.let { f -> change(f).let { n -> if (clearError != null) n.copy(errors = n.errors - clearError) else n } })
    }

    private fun loadLinkableTasks() {
        viewModelScope.launch {
            val r = tasks.list(TaskQuery(scope = "mine", status = listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue), sort = "-updatedAt", pageSize = 100))
            _state.update { it.copy(linkableTasks = (r as? AppResult.Success)?.value?.items.orEmpty().filter { t -> !t.id.startsWith("local_") }) }
        }
    }

    fun submitForm() {
        val form = _state.value.form ?: return
        if (form.busy) return
        val errors = form.validate()
        if (errors.isNotEmpty()) { editForm({ it.copy(errors = errors) }); return }
        editForm({ it.copy(busy = true, errors = emptyMap()) })
        viewModelScope.launch {
            val editing = form.editing
            val failure: ApiError? = if (editing != null) {
                val patch = form.toPatch()
                if (patch.isEmpty()) { messenger.info("No changes to save"); _state.update { it.copy(form = null) }; return@launch }
                when (val r = expenses.update(editing.id, patch)) {
                    is AppResult.Success -> { messenger.success("Expense updated"); null }
                    is AppResult.Failure -> r.error
                }
            } else when (val r = expenses.create(form.toCreateRequest())) {
                is AppResult.Success ->
                    { if (r.value.queued) messenger.warning("Saved offline", "The expense will sync when you're back online.") else messenger.success("Expense added"); null }
                is AppResult.Failure -> r.error
            }
            if (failure == null) _state.update { it.copy(form = null) }
            else {
                editForm({ it.copy(busy = false, errors = failure.fields) })
                messenger.error(if (editing != null) "Couldn't update the expense" else "Couldn't add the expense", failure.message)
            }
        }
    }

    // ---------------------------------------------------------------- delete & export

    fun askDelete(e: Expense) = _state.update { it.copy(deleting = e) }
    fun cancelDelete() = _state.update { if (it.deleteBusy) it else it.copy(deleting = null) }

    fun confirmDelete() {
        val e = _state.value.deleting ?: return
        _state.update { it.copy(deleteBusy = true) }
        viewModelScope.launch {
            if (e.pendingSync) {
                // Never reached the server: drop it from the outbox (which also removes the optimistic copy).
                val clientId = e.id.removePrefix("local_")
                val item = sync.items.first().firstOrNull { (it.op as? OutboxOp.ExpenseCreate)?.body?.clientId == clientId }
                if (item != null) sync.discard(item.seq)
                messenger.success("Expense deleted")
                _state.update { it.copy(deleting = null, deleteBusy = false) }
                refreshTick.value++
            } else when (val r = expenses.remove(e.id)) {
                is AppResult.Success -> { messenger.success("Expense deleted"); _state.update { it.copy(deleting = null, deleteBusy = false) } }
                is AppResult.Failure -> { messenger.error("Couldn't delete the expense", r.error.message); _state.update { it.copy(deleteBusy = false) } }
            }
        }
    }

    fun exportCsv() {
        val s = _state.value
        if (s.items.isEmpty() || s.exporting) return
        _state.update { it.copy(exporting = true) }
        viewModelScope.launch {
            runCatching {
                val csv = ExpenseCsv.build(s.items, s.team)
                val file = files.saveToCache(ExpenseCsv.fileName(s.team, s.filters.range)) { out -> out.write(csv.toByteArray(Charsets.UTF_8)) }
                _events.send(ExpensesEvent.Share(files.shareIntent(file, "text/csv", "Expenses")))
            }.onFailure { messenger.error("Couldn't export", it.message ?: "Try again") }
            _state.update { it.copy(exporting = false) }
        }
    }
}
