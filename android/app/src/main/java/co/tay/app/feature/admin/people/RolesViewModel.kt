package co.tay.app.feature.admin.people

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.core.session.SessionManager
import co.tay.app.domain.model.RoleDef
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** Selection sentinel for the "new custom role" editor. */
const val NEW_ROLE = "__new__"

data class RolesData(val roles: List<RoleDef>, val employees: List<User>?)

data class RolesUiState(
    val load: Loadable<RolesData> = Loadable.Loading,
    /** Role id, [NEW_ROLE] or null (nothing selected). */
    val selected: String? = null,
    val draft: RoleDraft = RoleRules.NEW_DRAFT,
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
    val confirmDelete: Boolean = false,
) {
    val data: RolesData? get() = load.dataOrNull
    val roles: List<RoleDef> get() = data?.roles.orEmpty()
    val isNew: Boolean get() = selected == NEW_ROLE
    val role: RoleDef? get() = roles.firstOrNull { it.id == selected }
    val locked: Boolean get() = RoleRules.isLocked(role)
    val dirty: Boolean get() = isNew || (role != null && RoleRules.isDirty(role, draft))
    fun memberCount(id: String): Int? = RoleRules.memberCount(data?.employees, id)
}

@HiltViewModel
class RolesViewModel @Inject constructor(
    private val org: OrgRepository,
    private val auth: AuthRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(RolesUiState())
    val state: StateFlow<RolesUiState> = _state.asStateFlow()

    init { refresh() }

    fun refresh() {
        _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch { load() }
    }

    private suspend fun load(): RolesData? {
        val (roles, employees) = coroutineScope {
            val r = async { org.roles() }
            val e = async { org.employees() }
            r.await() to e.await()
        }
        return when (roles) {
            is AppResult.Success -> {
                val data = RolesData(roles.value, (employees as? AppResult.Success)?.value)
                _state.update { s ->
                    // Keep the draft in sync with the stored role when nothing is being edited.
                    val sel = s.selected
                    val keep = sel == NEW_ROLE || (sel != null && roles.value.any { it.id == sel })
                    s.copy(load = Loadable.Content(data), selected = if (keep) sel else null)
                }
                data
            }
            is AppResult.Failure -> {
                val hadData = _state.value.data != null
                _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it) } ?: Loadable.Failed(roles.error)) }
                if (hadData) messenger.error(roles.error)
                null
            }
        }
    }

    fun select(id: String?) = _state.update { s ->
        val role = s.roles.firstOrNull { it.id == id }
        s.copy(
            selected = id,
            draft = when { id == NEW_ROLE -> RoleRules.NEW_DRAFT; role != null -> RoleRules.toDraft(role); else -> s.draft },
            errors = emptyMap(), confirmDelete = false,
        )
    }

    fun startNew() = select(NEW_ROLE)
    fun reset() = select(_state.value.selected)

    private fun editDraft(field: String? = null, f: (RoleDraft) -> RoleDraft) = _state.update { s ->
        if (s.locked) s else s.copy(draft = f(s.draft), errors = if (field != null) s.errors - field else s.errors)
    }

    fun onName(v: String) = editDraft("name") { it.copy(name = v) }
    fun onDescription(v: String) = editDraft { it.copy(description = v) }
    fun onBaseRole(r: SystemRole) = editDraft { it.copy(baseRole = r) }
    fun togglePermission(p: String) = editDraft("permissions") { RoleRules.toggle(it, p) }
    fun toggleGroup(keys: Collection<String>, on: Boolean) = editDraft("permissions") { RoleRules.toggleGroup(it, keys, on) }

    fun save() {
        val s = _state.value
        if (s.saving || s.locked) return
        val errors = RoleRules.validate(s.draft)
        if (errors.isNotEmpty()) { _state.update { it.copy(errors = errors) }; return }
        _state.update { it.copy(saving = true, errors = emptyMap()) }
        viewModelScope.launch {
            val role = s.role
            val result = if (s.isNew || role == null) org.createRole(RoleRules.createRequest(s.draft)) else org.updateRole(role.id, RoleRules.updatePatch(s.draft))
            when (result) {
                is AppResult.Success -> {
                    val saved = result.value
                    messenger.success(if (s.isNew) tr("Role created") else tr("Role updated"), if (s.isNew) null else tr("Changes apply immediately to everyone with this role."))
                    load()
                    _state.update { it.copy(saving = false) }
                    select(saved.id)
                    // If the current user holds this role, their permissions changed too.
                    if (session.currentUser?.roleId == saved.id) auth.refreshProfile()
                }
                is AppResult.Failure -> {
                    _state.update { it.copy(saving = false, errors = result.error.fields) }
                    messenger.error(tr("Could not save role"), result.error.message)
                }
            }
        }
    }

    fun askDelete() = _state.update { it.copy(confirmDelete = true) }
    fun cancelDelete() = _state.update { it.copy(confirmDelete = false) }

    fun confirmDelete() {
        val s = _state.value
        val role = s.role ?: return
        if (s.saving) return
        _state.update { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = org.deleteRole(role.id)) {
                is AppResult.Success -> {
                    messenger.success(tr("Role \"{name}\" deleted", "name" to role.name))
                    _state.update { it.copy(confirmDelete = false, saving = false, selected = null) }
                    load()
                }
                is AppResult.Failure -> {
                    // e.g. 409 "Reassign members before deleting this role": the server decides.
                    _state.update { it.copy(confirmDelete = false, saving = false) }
                    messenger.error(tr("Could not delete role"), r.error.message)
                }
            }
        }
    }
}
