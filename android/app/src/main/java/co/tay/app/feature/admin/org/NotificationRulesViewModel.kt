package co.tay.app.feature.admin.org

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.domain.model.EscalateTo
import co.tay.app.domain.model.NotificationChannel
import co.tay.app.domain.model.NotificationRule
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** One editable rule card: the stored rule plus the unsaved draft. */
data class RuleCardState(
    val rule: NotificationRule,
    val draft: RuleDraft,
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
) { val dirty: Boolean get() = RuleRules.isDirty(rule, draft) }

data class NotificationRulesUiState(val load: Loadable<List<RuleCardState>> = Loadable.Loading) {
    val cards: List<RuleCardState>? get() = load.dataOrNull
}

@HiltViewModel
class NotificationRulesViewModel @Inject constructor(
    private val org: OrgRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(NotificationRulesUiState())
    val state: StateFlow<NotificationRulesUiState> = _state.asStateFlow()

    init { refresh() }

    fun refresh() {
        _state.update { s -> s.cards?.let { NotificationRulesUiState(Loadable.Content(it, refreshing = true)) } ?: NotificationRulesUiState(Loadable.Loading) }
        viewModelScope.launch {
            when (val r = org.notificationRules()) {
                is AppResult.Success -> _state.update { s ->
                    // Keep unsaved drafts of rules that did not change on the server.
                    val old = s.cards.orEmpty().associateBy { it.rule.id }
                    NotificationRulesUiState(Loadable.Content(RuleRules.sorted(r.value).map { rule -> old[rule.id]?.takeIf { it.rule == rule && it.dirty } ?: RuleCardState(rule, RuleRules.draftOf(rule)) }))
                }
                is AppResult.Failure -> {
                    val hadData = _state.value.cards != null
                    _state.update { s -> s.cards?.let { NotificationRulesUiState(Loadable.Content(it)) } ?: NotificationRulesUiState(Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    private fun edit(id: String, clearError: Boolean = true, f: (RuleCardState) -> RuleCardState) = _state.update { s ->
        val cards = s.cards ?: return@update s
        NotificationRulesUiState(Loadable.Content(cards.map { if (it.rule.id == id) f(it).let { n -> if (clearError) n.copy(errors = emptyMap()) else n } else it }))
    }

    fun setEnabled(id: String, v: Boolean) = edit(id) { it.copy(draft = it.draft.copy(enabled = v)) }
    fun toggleChannel(id: String, c: NotificationChannel) = edit(id) { it.copy(draft = RuleRules.toggleChannel(it.draft, c)) }
    fun setLead(id: String, minutes: Int) = edit(id) { it.copy(draft = it.draft.copy(leadMinutes = minutes)) }
    fun setEscalateHours(id: String, h: Int) = edit(id) { it.copy(draft = it.draft.copy(escalateAfterHours = h)) }
    fun setEscalateTo(id: String, to: EscalateTo) = edit(id) { it.copy(draft = it.draft.copy(escalateTo = to)) }
    fun reset(id: String) = edit(id) { it.copy(draft = RuleRules.draftOf(it.rule)) }

    fun save(id: String) {
        val card = _state.value.cards?.firstOrNull { it.rule.id == id } ?: return
        if (card.saving) return
        val errors = RuleRules.validate(card.draft)
        if (errors.isNotEmpty()) { edit(id, clearError = false) { it.copy(errors = errors) }; return }
        edit(id) { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = org.updateNotificationRule(id, RuleRules.request(card.rule, card.draft))) {
                is AppResult.Success -> {
                    messenger.success(tr("{label} rule saved", "label" to RuleRules.label(card.rule.event)))
                    edit(id) { RuleCardState(r.value, RuleRules.draftOf(r.value)) }
                }
                is AppResult.Failure -> {
                    edit(id, clearError = false) { it.copy(saving = false, errors = r.error.fields) }
                    messenger.error(tr("Could not save rule"), r.error.message)
                }
            }
        }
    }
}
