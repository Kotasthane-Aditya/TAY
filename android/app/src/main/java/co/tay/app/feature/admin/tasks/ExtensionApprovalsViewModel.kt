package co.tay.app.feature.admin.tasks

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.LookupRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** The approve / reject dialog (web `DecisionModal`). */
data class ExtensionDecision(
    val ext: ExtensionWithTask,
    val approve: Boolean,
    val date: LocalDateTime? = null,
    val note: String = "",
    val errors: Map<String, String> = emptyMap(),
    val busy: Boolean = false,
)

data class ExtensionsState(
    val tab: ExtensionStatus = ExtensionStatus.Pending,
    val items: List<ExtensionWithTask>? = null,
    val error: ApiError? = null,
    val refreshing: Boolean = false,
    val decision: ExtensionDecision? = null,
) {
    fun count(s: ExtensionStatus) = items.orEmpty().count { it.status == s }
    val visible: List<ExtensionWithTask> get() = items.orEmpty().filter { it.status == tab }
}

object ExtensionRules {
    /** Same checks as the web dialog. [zone] interprets the picked local time against the current deadline. */
    fun validate(approve: Boolean, date: LocalDateTime?, note: String, currentDueAt: String?, zone: ZoneId): Map<String, String> {
        val e = LinkedHashMap<String, String>()
        if (!approve && note.isBlank()) e["note"] = tr("Explain why the request is rejected")
        if (approve && date == null) e["approvedDueAt"] = tr("Pick a deadline")
        if (approve && date != null) {
            val current = Format.parse(currentDueAt)?.toInstant()
            if (current != null && !date.atZone(zone).toInstant().isAfter(current)) e["approvedDueAt"] = tr("Must be after the current deadline")
        }
        return e
    }

    /** Whole calendar days between the current and the requested deadline (null when there is no current deadline). */
    fun extraDays(currentDueAt: String?, requestedDueAt: String): Long? {
        val a = Format.parse(currentDueAt) ?: return null
        val b = Format.parse(requestedDueAt) ?: return null
        return ChronoUnit.DAYS.between(a.toLocalDate(), b.toLocalDate())
    }
}

@HiltViewModel
class ExtensionApprovalsViewModel @Inject constructor(
    private val repo: ExtensionRepository,
    private val lookup: LookupRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(ExtensionsState())
    val state: StateFlow<ExtensionsState> = _state.asStateFlow()
    val people: StateFlow<List<DirectoryEntry>> = lookup.people
    private var zone: ZoneId = ZoneId.systemDefault()

    init {
        viewModelScope.launch { lookup.load() }
        load()
    }

    fun load(refresh: Boolean = false) {
        viewModelScope.launch {
            _state.update { it.copy(refreshing = refresh, error = null) }
            when (val r = repo.list(listOf(ExtensionStatus.Pending, ExtensionStatus.Approved, ExtensionStatus.Rejected))) {
                is AppResult.Success -> _state.update { it.copy(items = r.value, refreshing = false) }
                is AppResult.Failure -> _state.update { if (it.items == null) it.copy(error = r.error, refreshing = false) else { messenger.error(r.error); it.copy(refreshing = false) } }
            }
        }
    }

    fun setTab(t: ExtensionStatus) = _state.update { it.copy(tab = t) }

    fun startDecision(ext: ExtensionWithTask, approve: Boolean) =
        _state.update { it.copy(decision = ExtensionDecision(ext, approve, date = Format.toLocalDateTime(ext.requestedDueAt))) }

    fun editDecision(change: (ExtensionDecision) -> ExtensionDecision) = _state.update { s -> s.decision?.let { s.copy(decision = change(it).copy(errors = emptyMap())) } ?: s }

    fun dismissDecision() { if (_state.value.decision?.busy != true) _state.update { it.copy(decision = null) } }

    fun submitDecision() {
        val d = _state.value.decision ?: return
        if (d.busy) return
        val errors = ExtensionRules.validate(d.approve, d.date, d.note, d.ext.currentDueAt, zone)
        if (errors.isNotEmpty()) { _state.update { it.copy(decision = d.copy(errors = errors)) }; return }
        viewModelScope.launch {
            _state.update { it.copy(decision = d.copy(busy = true)) }
            val iso = if (d.approve) d.date?.let { Format.toIso(it) } else null
            when (val r = repo.decide(d.ext.id, d.approve, d.note.trim().ifEmpty { null }, iso)) {
                is AppResult.Success -> {
                    messenger.success(if (d.approve) tr("Extension approved") else tr("Extension rejected"), tr("{requesterName} has been notified.", "requesterName" to d.ext.requesterName))
                    _state.update { it.copy(decision = null) }
                    load()
                }
                is AppResult.Failure -> {
                    _state.update { it.copy(decision = d.copy(busy = false, errors = r.error.fields.mapKeys { (k, _) -> if (k == "decision") "note" else k })) }
                    messenger.error(tr("Could not save decision"), r.error.message)
                }
            }
        }
    }
}
