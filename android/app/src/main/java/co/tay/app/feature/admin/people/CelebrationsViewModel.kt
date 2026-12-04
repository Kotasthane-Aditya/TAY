package co.tay.app.feature.admin.people

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.CelebrationsResponse
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** "Fill in missing dates" flow for admins (employee.manage). */
data class MissingDatesState(
    val employees: Loadable<List<User>> = Loadable.Loading,
    val editing: User? = null,
    val dateOfBirth: LocalDate? = null,
    val joinedOn: LocalDate? = null,
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
)

data class CelebrationsUiState(
    val days: Int = 30,
    val tab: CelebrationKind = CelebrationKind.Birthday,
    val load: Loadable<CelebrationsResponse> = Loadable.Loading,
    val missing: MissingDatesState? = null,
) { val data: CelebrationsResponse? get() = load.dataOrNull }

@HiltViewModel
class CelebrationsViewModel @Inject constructor(
    private val org: OrgRepository,
    lookup: LookupRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(CelebrationsUiState())
    val state: StateFlow<CelebrationsUiState> = _state.asStateFlow()

    val canManage: Boolean = session.currentUser?.can(Perm.EMPLOYEE_MANAGE) == true

    /** The team sections (and the team endpoint) are for business accounts that may see the whole team. Everyone else sees only their own dates. */
    val showTeam: Boolean = CelebrationRules.canViewTeam(session.currentUser)
    val organization: StateFlow<Organization?> = session.organizationFlow
    val people: StateFlow<List<DirectoryEntry>> = lookup.people

    init {
        if (showTeam) {
            viewModelScope.launch { lookup.load() }
            refresh()
        }
    }

    fun refresh() {
        // Never call the team endpoint for an account that may not see the team.
        if (!showTeam) return
        val days = _state.value.days
        _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = org.celebrations(days)) {
                is AppResult.Success -> if (_state.value.days == days) _state.update { it.copy(load = Loadable.Content(r.value)) }
                is AppResult.Failure -> {
                    val hadData = _state.value.data != null
                    _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it) } ?: Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    fun setWindow(days: Int) {
        if (!showTeam) return
        if (days == _state.value.days) return
        _state.update { it.copy(days = days) }
        refresh()
    }

    fun setTab(k: CelebrationKind) = _state.update { it.copy(tab = k) }

    // ---- fill missing dates
    fun openMissing() {
        if (!canManage) return
        _state.update { it.copy(missing = MissingDatesState()) }
        loadEmployees()
    }

    private fun loadEmployees() {
        viewModelScope.launch {
            when (val r = org.employees()) {
                is AppResult.Success -> updateMissing { it.copy(employees = Loadable.Content(CelebrationRules.missingDates(r.value))) }
                is AppResult.Failure -> updateMissing { it.copy(employees = Loadable.Failed(r.error)) }
            }
        }
    }

    fun retryMissing() { updateMissing { it.copy(employees = Loadable.Loading) }; loadEmployees() }
    fun closeMissing() = _state.update { it.copy(missing = null) }

    private fun updateMissing(f: (MissingDatesState) -> MissingDatesState) = _state.update { s -> s.missing?.let { s.copy(missing = f(it)) } ?: s }

    fun pick(u: User) = updateMissing { it.copy(editing = u, dateOfBirth = u.dateOfBirth?.let(::parseYmd), joinedOn = u.joinedOn?.let(::parseYmd), errors = emptyMap()) }
    fun closeEdit() = updateMissing { it.copy(editing = null, errors = emptyMap()) }
    fun onDob(d: LocalDate?) = updateMissing { it.copy(dateOfBirth = d, errors = it.errors - "dateOfBirth") }
    fun onJoined(d: LocalDate?) = updateMissing { it.copy(joinedOn = d, errors = it.errors - "joinedOn") }

    fun saveDates(today: LocalDate = LocalDate.now()) {
        val m = _state.value.missing ?: return
        val u = m.editing ?: return
        if (m.saving) return
        val errors = CelebrationRules.validateDates(m.dateOfBirth, m.joinedOn, today)
        if (errors.isNotEmpty()) { updateMissing { it.copy(errors = errors) }; return }
        // Only fields that were filled in are sent; nothing is cleared from here.
        val patch = EmployeeRules.datesPatch(m.dateOfBirth, m.joinedOn)
        if (patch.isEmpty()) { closeEdit(); return }
        updateMissing { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = org.updateEmployee(u.id, patch)) {
                is AppResult.Success -> {
                    messenger.success(tr("{name} updated", "name" to u.name))
                    updateMissing { it.copy(saving = false, editing = null, employees = Loadable.Loading) }
                    loadEmployees()
                    refresh()
                }
                is AppResult.Failure -> {
                    updateMissing { it.copy(saving = false, errors = r.error.fields) }
                    messenger.error(tr("Could not save dates"), r.error.message)
                }
            }
        }
    }
}

/** Lightweight loader for the dashboard card (next 7 days). Errors hide the card, like the web. */
@HiltViewModel
class CelebrationsWidgetViewModel @Inject constructor(
    private val org: OrgRepository,
    session: SessionManager,
) : ViewModel() {
    private val _state = MutableStateFlow<Loadable<CelebrationsResponse>>(Loadable.Loading)
    val state: StateFlow<Loadable<CelebrationsResponse>> = _state.asStateFlow()
    val organization: StateFlow<Organization?> = session.organizationFlow

    init { refresh() }

    fun refresh() {
        viewModelScope.launch {
            _state.value = when (val r = org.celebrations(7)) {
                is AppResult.Success -> Loadable.Content(r.value)
                is AppResult.Failure -> Loadable.Failed(r.error)
            }
        }
    }
}

