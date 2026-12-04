package co.tay.app.feature.celebrations

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.i18n.tr
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.ParseCelebrationRequest
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.CelebrationRepository
import co.tay.app.feature.capture.VoiceInputSession
import co.tay.app.feature.capture.VoiceInputState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.TimeZone
import javax.inject.Inject

enum class QuickBusy { None, Parsing, Saving }

/** What the assistant found, waiting for the user's check. */
data class CelebrationReview(
    val extractionId: String?,
    val drafts: List<CelebrationDraft>,
    /** Server field messages per draft (candidateId → field → message), after a failed save. */
    val serverErrors: Map<String, Map<String, String>> = emptyMap(),
    val showErrors: Boolean = false,
)

data class CelebrationQuickAddState(
    val voice: VoiceInputState = VoiceInputState(),
    val busy: QuickBusy = QuickBusy.None,
    val message: String? = null,
    /** True when the last try found nothing: the screen offers "Add manually". */
    val nothingFound: Boolean = false,
    val review: CelebrationReview? = null,
)

sealed interface CelebrationQuickAddEvent {
    /** At least one date was saved: the list reloads. */
    data class Saved(val count: Int) : CelebrationQuickAddEvent
}

/**
 * Quick add by typing or speaking ("remind me on 31 Dec to wish Aditya happy birthday", in any language). The words are read by
 * `POST /ai/parse-celebration`, the user checks and edits what was found, then it is saved to `/me/celebrations` (source `ai`).
 * The voice part is the app-wide [VoiceInputSession], exactly as in Accounts and the task forms.
 */
@HiltViewModel
class CelebrationQuickAddViewModel @Inject constructor(
    private val ai: AiRepository,
    private val repo: CelebrationRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val messenger: AppMessenger,
    prefs: UserPreferences,
    voiceFactory: VoiceFactory,
) : ViewModel() {
    val voice = VoiceInputSession(viewModelScope, voiceFactory, ai, monitor, prefs, session.currentUser?.language)
    private val local = MutableStateFlow(CelebrationQuickAddState())
    val state: StateFlow<CelebrationQuickAddState> = combine(voice.state, local) { v, l -> l.copy(voice = v) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, CelebrationQuickAddState(voice = voice.state.value))
    private val _events = Channel<CelebrationQuickAddEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    /** Candidate ids already saved by an earlier attempt: a retry never creates them twice. */
    private val savedIds = mutableSetOf<String>()

    fun setText(v: String) {
        voice.setText(v)
        if (local.value.message != null || local.value.nothingFound) local.update { it.copy(message = null, nothingFound = false) }
    }

    fun clear() {
        voice.reset()
        savedIds.clear()
        local.update { CelebrationQuickAddState() }
    }

    /** "Add": reads the sentence. */
    fun parse() {
        val v = voice.state.value
        val text = v.text.trim()
        if (local.value.busy != QuickBusy.None || v.isActive || v.transcribing) return
        if (text.length < 2) {
            local.update { it.copy(message = tr("Type or say whose birthday or anniversary it is and when, e.g. “Remind me on 31 Dec to wish Aditya happy birthday”."), nothingFound = false) }
            return
        }
        if (!monitor.isOnline.value) {
            local.update { it.copy(message = tr("You're offline. Connect to the internet to let the assistant read this, or add the date manually."), nothingFound = true) }
            return
        }
        local.update { it.copy(busy = QuickBusy.Parsing, message = null, nothingFound = false, review = null) }
        viewModelScope.launch {
            val request = ParseCelebrationRequest(text, v.parseLanguage, session.currentUser?.timezone ?: TimeZone.getDefault().id, Format.nowIso(), if (v.usedVoice) "voice" else "text")
            when (val r = ai.parseCelebration(request)) {
                is AppResult.Success -> {
                    val drafts = r.value.celebrations.mapIndexed { i, c -> MyCelebrationRules.fromCandidate(c, i) }
                    if (drafts.isEmpty()) {
                        local.update { it.copy(busy = QuickBusy.None, nothingFound = true, message = tr("I couldn't find a birthday or anniversary in that. Try “Priya's birthday is on 14 Feb”, or add it manually.")) }
                    } else {
                        savedIds.clear()
                        local.update { it.copy(busy = QuickBusy.None, review = CelebrationReview(r.value.extractionId.ifBlank { null }, drafts)) }
                    }
                }
                is AppResult.Failure -> {
                    // 404 = the server has no such route yet: adding by hand would fail the same way, so do not offer it.
                    val unavailable = r.error.retryable || r.error.kind == ErrorKind.AiUnavailable
                    local.update {
                        it.copy(
                            busy = QuickBusy.None, nothingFound = unavailable,
                            message = if (unavailable) tr("The assistant is unavailable right now. You can add the date manually.") else r.error.message,
                        )
                    }
                }
            }
        }
    }

    // ---- review
    fun edit(id: String, change: (CelebrationDraft) -> CelebrationDraft) = local.update { s ->
        s.copy(review = s.review?.let { rv -> rv.copy(drafts = rv.drafts.map { if (it.candidateId == id) change(it) else it }, serverErrors = rv.serverErrors - id) })
    }

    fun remove(id: String) = local.update { s ->
        s.copy(review = s.review?.let { rv -> rv.copy(drafts = rv.drafts.filterNot { it.candidateId == id }) }?.takeIf { it.drafts.isNotEmpty() })
    }

    fun cancelReview() { savedIds.clear(); local.update { it.copy(review = null, message = null) } }

    fun save() {
        val rv = local.value.review ?: return
        if (local.value.busy != QuickBusy.None) return
        val chosen = rv.drafts.filter { it.include && it.candidateId !in savedIds }
        if (rv.drafts.none { it.include }) { local.update { it.copy(message = tr("Select at least one date to save.")) }; return }
        if (chosen.any { MyCelebrationRules.issues(it).isNotEmpty() }) {
            local.update { it.copy(review = rv.copy(showErrors = true), message = tr("Fix the highlighted fields before saving.")) }
            return
        }
        local.update { it.copy(busy = QuickBusy.Saving, message = null, review = rv.copy(showErrors = true, serverErrors = emptyMap())) }
        viewModelScope.launch {
            var saved = 0
            for (d in chosen) {
                when (val r = repo.create(MyCelebrationRules.toRequest(d.copy(source = "ai")))) {
                    is AppResult.Success -> { savedIds += d.candidateId; saved++ }
                    is AppResult.Failure -> {
                        local.update { s ->
                            s.copy(
                                busy = QuickBusy.None, message = tr("Couldn't save: {message}", "message" to r.error.message),
                                review = s.review?.copy(serverErrors = s.review.serverErrors + (d.candidateId to MyCelebrationRules.serverErrors(r.error.fields))),
                            )
                        }
                        if (saved > 0) _events.send(CelebrationQuickAddEvent.Saved(saved))
                        return@launch
                    }
                }
            }
            val total = savedIds.size
            // Best effort accuracy feedback: which found items were kept (corrections are not tracked for dates).
            val extractionId = rv.extractionId
            if (extractionId != null && monitor.isOnline.value) {
                rv.drafts.forEach { runCatching { ai.feedback(co.tay.app.data.remote.dto.AiFeedbackRequest(extractionId, it.candidateId, emptyList(), it.include)) } }
            }
            messenger.success(MyCelebrationRules.savedMessage(total))
            voice.reset()
            savedIds.clear()
            local.update { CelebrationQuickAddState() }
            _events.send(CelebrationQuickAddEvent.Saved(total))
        }
    }

    override fun onCleared() { voice.release() }
}
