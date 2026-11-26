package co.tay.app.feature.admin.people

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.RoleDef
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.HierarchyRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

enum class HierarchyTabKey { Hierarchy, Link, Requests }

/** Lets other screens (Employees → "Review join requests") open the Hierarchy page on a given tab (web `?tab=requests`). */
@Singleton
class HierarchyTabHint @Inject constructor() {
    @Volatile var requested: HierarchyTabKey? = null
    fun consume(): HierarchyTabKey? = requested.also { requested = null }
}

data class EmployeesData(val employees: List<User>, val roles: List<RoleDef>, val designations: List<Designation>)

data class EmployeeEditor(
    val target: User?,
    val form: EmployeeForm,
    val roleTouched: Boolean = false,
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
) { val isNew: Boolean get() = target == null }

data class EmployeesUiState(
    val load: Loadable<EmployeesData> = Loadable.Loading,
    val query: String = "",
    val roleFilter: String = "",
    val statusFilter: RowStatus? = null,
    val editor: EmployeeEditor? = null,
    val toggling: User? = null,
    val toggleBusy: Boolean = false,
) {
    val data: EmployeesData? get() = load.dataOrNull
    val visible: List<User> get() = data?.let { EmployeeRules.filter(it.employees, query, roleFilter.ifEmpty { null }, statusFilter) } ?: emptyList()
}

@HiltViewModel
class EmployeesViewModel @Inject constructor(
    private val org: OrgRepository,
    private val hierarchy: HierarchyRepository,
    private val lookup: LookupRepository,
    private val messenger: AppMessenger,
    private val tabHint: HierarchyTabHint,
) : ViewModel() {
    private val _state = MutableStateFlow(EmployeesUiState())
    val state: StateFlow<EmployeesUiState> = _state.asStateFlow()

    /** Departments for the form (categories of type "department"), from the shared lookup cache. */
    val categories = lookup.categories

    init {
        viewModelScope.launch { lookup.load() }
        refresh()
    }

    fun refresh() {
        _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = fetch()) {
                is AppResult.Success -> _state.update { it.copy(load = Loadable.Content(r.value)) }
                is AppResult.Failure -> {
                    val hadData = _state.value.data != null
                    _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it) } ?: Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    private suspend fun fetch(): AppResult<EmployeesData> = coroutineScope {
        val employees = async { org.employees() }
        val roles = async { org.roles() }
        val posts = async { hierarchy.designations() }
        val e = employees.await()
        val r = roles.await()
        val d = posts.await()
        when {
            e is AppResult.Failure -> e
            r is AppResult.Failure -> r
            else -> AppResult.Success(EmployeesData((e as AppResult.Success).value, (r as AppResult.Success).value, (d as? AppResult.Success)?.value.orEmpty()))
        }
    }

    // ---- filters
    fun onQuery(q: String) = _state.update { it.copy(query = q) }
    fun onRoleFilter(id: String) = _state.update { it.copy(roleFilter = id) }
    fun onStatusFilter(s: RowStatus?) = _state.update { it.copy(statusFilter = s) }

    // ---- editor
    fun openNew() {
        val roles = _state.value.data?.roles ?: return
        if (roles.isEmpty()) return
        _state.update { it.copy(editor = EmployeeEditor(null, EmployeeRules.newForm(roles))) }
    }

    fun openEdit(u: User) = _state.update { it.copy(editor = EmployeeEditor(u, EmployeeRules.formFor(u))) }
    fun closeEditor() = _state.update { it.copy(editor = null) }

    fun edit(transform: (EmployeeForm) -> EmployeeForm, field: String? = null) = _state.update { s ->
        val e = s.editor ?: return@update s
        s.copy(editor = e.copy(form = transform(e.form), errors = if (field != null) e.errors - field else e.errors))
    }

    fun choosePost(postId: String) = _state.update { s ->
        val e = s.editor ?: return@update s
        val posts = s.data?.designations.orEmpty()
        s.copy(editor = e.copy(form = EmployeeRules.roleAfterPostChoice(e.form, posts, postId, e.isNew, e.roleTouched), errors = e.errors - "designationId"))
    }

    fun chooseRole(roleId: String) = _state.update { s ->
        val e = s.editor ?: return@update s
        s.copy(editor = e.copy(form = e.form.copy(roleId = roleId), roleTouched = true, errors = e.errors - "roleId"))
    }

    fun save(today: LocalDate = LocalDate.now()) {
        val e = _state.value.editor ?: return
        if (e.saving) return
        val errors = EmployeeRules.validate(e.form, e.isNew, today)
        if (errors.isNotEmpty()) { _state.update { it.copy(editor = e.copy(errors = errors)) }; return }
        _state.update { it.copy(editor = e.copy(saving = true, errors = emptyMap())) }
        viewModelScope.launch {
            val result = if (e.target == null) org.inviteEmployee(EmployeeRules.inviteRequest(e.form)) else org.updateEmployee(e.target.id, EmployeeRules.updatePatch(e.form))
            when (result) {
                is AppResult.Success -> {
                    if (e.isNew) messenger.success(tr("Invitation sent"), tr("{trim} will receive an email to set up their account.", "trim" to e.form.name.trim()))
                    else messenger.success(tr("Employee updated"))
                    _state.update { it.copy(editor = null) }
                    refresh()
                    lookup.load(true)
                }
                is AppResult.Failure -> {
                    _state.update { s -> s.copy(editor = s.editor?.copy(saving = false, errors = result.error.fields)) }
                    messenger.error(if (e.isNew) tr("Could not send invitation") else tr("Could not save changes"), result.error.message)
                }
            }
        }
    }

    // ---- activate / deactivate
    fun askToggle(u: User) = _state.update { it.copy(toggling = u) }
    fun cancelToggle() = _state.update { it.copy(toggling = null) }

    fun confirmToggle() {
        val u = _state.value.toggling ?: return
        if (_state.value.toggleBusy) return
        _state.update { it.copy(toggleBusy = true) }
        viewModelScope.launch {
            when (val r = org.updateEmployee(u.id, EmployeeRules.activePatch(!u.active))) {
                is AppResult.Success -> {
                    messenger.success(if (u.active) tr("{name} deactivated", "name" to u.name) else tr("{name} reactivated", "name" to u.name))
                    _state.update { it.copy(toggling = null, toggleBusy = false) }
                    refresh()
                    lookup.load(true)
                }
                is AppResult.Failure -> {
                    messenger.error(tr("Could not update employee"), r.error.message)
                    _state.update { it.copy(toggleBusy = false) }
                }
            }
        }
    }

    /** "Review request" / the pending banner: the Hierarchy page opens on its Join requests tab. */
    fun requestJoinRequestsTab() { tabHint.requested = HierarchyTabKey.Requests }
}
