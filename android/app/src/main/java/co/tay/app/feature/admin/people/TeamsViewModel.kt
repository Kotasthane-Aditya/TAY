package co.tay.app.feature.admin.people

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.domain.model.Team
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class TeamEditor(
    val target: Team?,
    val name: String = "",
    val memberIds: Set<String> = emptySet(),
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
) { val isNew: Boolean get() = target == null }

data class TeamsUiState(
    val load: Loadable<List<Team>> = Loadable.Loading,
    val editor: TeamEditor? = null,
    val deleting: Team? = null,
    val deleteBusy: Boolean = false,
) { val teams: List<Team>? get() = load.dataOrNull }

@HiltViewModel
class TeamsViewModel @Inject constructor(
    private val org: OrgRepository,
    private val lookup: LookupRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(TeamsUiState())
    val state: StateFlow<TeamsUiState> = _state.asStateFlow()

    /** Everyone in the organisation, for the member picker and the member lists. */
    val people = lookup.people

    init {
        viewModelScope.launch { lookup.load() }
        refresh()
    }

    fun refresh() {
        _state.update { s -> s.copy(load = s.teams?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = org.teams()) {
                is AppResult.Success -> _state.update { it.copy(load = Loadable.Content(r.value.sortedBy { t -> t.name.lowercase() })) }
                is AppResult.Failure -> {
                    val hadData = _state.value.teams != null
                    _state.update { s -> s.copy(load = s.teams?.let { Loadable.Content(it) } ?: Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    fun openNew() = _state.update { it.copy(editor = TeamEditor(null)) }
    fun openEdit(t: Team) = _state.update { it.copy(editor = TeamEditor(t, t.name, t.memberIds.toSet())) }
    fun closeEditor() = _state.update { it.copy(editor = null) }
    fun onName(v: String) = _state.update { s -> s.copy(editor = s.editor?.copy(name = v, errors = emptyMap())) }
    fun onMembers(ids: Set<String>) = _state.update { s -> s.copy(editor = s.editor?.copy(memberIds = ids, errors = s.editor.errors - "memberIds")) }

    fun save() {
        val e = _state.value.editor ?: return
        if (e.saving) return
        val errors = TeamRules.validate(e.name)
        if (errors.isNotEmpty()) { _state.update { it.copy(editor = e.copy(errors = errors)) }; return }
        _state.update { it.copy(editor = e.copy(saving = true, errors = emptyMap())) }
        viewModelScope.launch {
            val result = if (e.target == null) org.createTeam(TeamRules.request(e.name, e.memberIds)) else org.updateTeam(e.target.id, TeamRules.updatePatch(e.name, e.memberIds))
            when (result) {
                is AppResult.Success -> {
                    messenger.success(if (e.isNew) tr("Team created") else tr("Team updated"))
                    _state.update { it.copy(editor = null) }
                    refresh()
                    lookup.load(true)
                }
                is AppResult.Failure -> {
                    _state.update { s -> s.copy(editor = s.editor?.copy(saving = false, errors = result.error.fields)) }
                    messenger.error(tr("Could not save team"), result.error.message)
                }
            }
        }
    }

    fun askDelete(t: Team) = _state.update { it.copy(deleting = t) }
    fun cancelDelete() = _state.update { it.copy(deleting = null) }

    fun confirmDelete() {
        val t = _state.value.deleting ?: return
        if (_state.value.deleteBusy) return
        _state.update { it.copy(deleteBusy = true) }
        viewModelScope.launch {
            when (val r = org.deleteTeam(t.id)) {
                is AppResult.Success -> {
                    messenger.success(tr("Team \"{name}\" deleted", "name" to t.name))
                    _state.update { it.copy(deleting = null, deleteBusy = false) }
                    refresh()
                    lookup.load(true)
                }
                is AppResult.Failure -> {
                    messenger.error(tr("Could not delete team"), r.error.message)
                    _state.update { it.copy(deleteBusy = false) }
                }
            }
        }
    }
}
