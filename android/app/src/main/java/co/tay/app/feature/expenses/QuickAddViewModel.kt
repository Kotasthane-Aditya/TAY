package co.tay.app.feature.expenses

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.ParseExpenseRequest
import co.tay.app.domain.model.ExpenseSource
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.ExpenseRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.TimeZone
import javax.inject.Inject

enum class QuickBusy { None, Parsing, Saving }

data class ParsedExpenses(val extractionId: String?, val provider: String, val drafts: List<ExpenseDraft>, val source: ExpenseSource)

data class QuickAddState(
    val text: String = "",
    val interim: String = "",
    val usedVoice: Boolean = false,
    val busy: QuickBusy = QuickBusy.None,
    val parsed: ParsedExpenses? = null,
    val message: String? = null,
    val showErrors: Boolean = false,
    val listening: Boolean = false,
    val speechIssue: SpeechIssue? = null,
    val speechAvailable: Boolean = true,
    val online: Boolean = true,
)

/** "Rough book" quick add: type or dictate "Spent 450 on a cab", confirm the parsed entries, save. */
@HiltViewModel
class QuickAddViewModel @Inject constructor(
    private val ai: AiRepository,
    private val expenses: ExpenseRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val messenger: AppMessenger,
    voice: VoiceFactory,
) : ViewModel() {
    private val speech = voice.speechController()
    private val _state = MutableStateFlow(QuickAddState(speechAvailable = voice.recognitionAvailable(), online = monitor.isOnline.value))
    val state: StateFlow<QuickAddState> = _state.asStateFlow()

    private val currency get() = session.organizationFlow.value?.currency ?: "INR"
    private val language get() = session.currentUser?.language ?: "en-IN"

    init {
        viewModelScope.launch { speech.finals.collect { t -> _state.update { it.copy(text = SpeechLogic.appendText(it.text, t), interim = "") } } }
        viewModelScope.launch { speech.partial.collect { p -> _state.update { it.copy(interim = p) } } }
        viewModelScope.launch { speech.state.collect { s -> _state.update { it.copy(listening = s == SpeechState.Listening) } } }
        viewModelScope.launch { speech.issue.collect { i -> _state.update { it.copy(speechIssue = i) } } }
        viewModelScope.launch { monitor.isOnline.collect { o -> _state.update { it.copy(online = o) } } }
    }

    fun setText(v: String) = _state.update { it.copy(text = v.take(500), message = null) }

    /** Call only after the microphone permission was granted. */
    fun startListening() {
        speech.clearIssue()
        speech.start(language, preferOffline = !monitor.isOnline.value)
        _state.update { it.copy(usedVoice = true, message = null) }
    }

    fun stopListening() = speech.stop()

    fun permissionDenied() = speech.permissionMissing()

    fun cancelParsed() = _state.update { it.copy(parsed = null, message = null, showErrors = false) }

    fun remove(id: String) = _state.update { s -> s.copy(parsed = s.parsed?.let { p -> p.copy(drafts = p.drafts.filterNot { it.candidateId == id }) }?.takeIf { it.drafts.isNotEmpty() }) }

    fun edit(id: String, field: ExpenseField?, change: (ExpenseDraft) -> ExpenseDraft) = _state.update { s ->
        s.copy(parsed = s.parsed?.let { p -> p.copy(drafts = p.drafts.map { if (it.candidateId == id) it.edited(field, change) else it }) })
    }

    fun parse() {
        val s = _state.value
        val t = s.text.trim()
        if (t.length < 2) { _state.update { it.copy(message = "Type or say what you spent, e.g. “Spent 450 on a cab to the client office”.") }; return }
        speech.stop()
        _state.update { it.copy(busy = QuickBusy.Parsing, message = null) }
        val source = if (s.usedVoice) ExpenseSource.Voice else ExpenseSource.Text
        viewModelScope.launch {
            val result: ParsedExpenses? = if (!monitor.isOnline.value) local(t, source) else {
                when (val r = ai.parseExpense(ParseExpenseRequest(t, language, session.currentUser?.timezone ?: TimeZone.getDefault().id, Format.nowIso(), if (s.usedVoice) "voice" else "text"))) {
                    is AppResult.Success -> ParsedExpenses(r.value.extractionId, r.value.provider, r.value.expenses.map { it.toDraft() }, source)
                    is AppResult.Failure ->
                        if (r.error.retryable || r.error.kind == ErrorKind.AiUnavailable) local(t, source)
                        else { _state.update { it.copy(busy = QuickBusy.None, message = r.error.message) }; return@launch }
                }
            }
            if (result == null || result.drafts.isEmpty()) {
                _state.update { it.copy(busy = QuickBusy.None, parsed = null, message = "Couldn't find an amount in that. Try “Spent 450 on a cab”, or enter it manually.") }
            } else _state.update { it.copy(busy = QuickBusy.None, parsed = result, showErrors = false) }
        }
    }

    private fun local(text: String, source: ExpenseSource) =
        ParsedExpenses(null, "heuristic", LocalExpenseParser.parse(text, defaultCurrency = currency).map { it.toDraft() }, source)

    fun save() {
        val p = _state.value.parsed ?: return
        val included = p.drafts.filter { it.include }
        if (included.any { it.issues.isNotEmpty() }) { _state.update { it.copy(showErrors = true, message = "Fix the highlighted fields before saving.") }; return }
        _state.update { it.copy(busy = QuickBusy.Saving, message = null) }
        viewModelScope.launch {
            var saved = 0
            var queued = 0
            var total = 0.0
            for (d in included) {
                val amount = ExpenseRules.parseAmount(d.amount) ?: continue
                val request = CreateExpenseRequest(
                    amount = amount, currency = d.currency, category = d.category, description = d.description.trim(),
                    spentOn = d.spentOn, paymentMethod = d.paymentMethod, merchant = d.merchant.trim().ifBlank { null },
                    source = p.source, extraction = d.extractionLink(p.extractionId),
                )
                when (val r = expenses.create(request)) {
                    is AppResult.Success -> {
                        saved++; total += amount; if (r.value.queued) queued++
                        // Drop each saved card so a retry after a failure never saves twice.
                        _state.update { s -> s.copy(parsed = s.parsed?.copy(drafts = s.parsed.drafts.filterNot { it.candidateId == d.candidateId })) }
                    }
                    is AppResult.Failure -> { _state.update { it.copy(busy = QuickBusy.None, message = r.error.message) }; return@launch }
                }
            }
            if (queued > 0) messenger.warning("Saved offline", "$saved expense${if (saved == 1) "" else "s"} will sync when you're back online.")
            else messenger.success(if (saved == 1) "Expense added" else "$saved expenses added", ExpenseRules.money(total, included.firstOrNull()?.currency ?: currency))
            _state.update { it.copy(busy = QuickBusy.None, parsed = null, text = "", usedVoice = false, interim = "") }
        }
    }

    override fun onCleared() {
        speech.release()
    }
}
