package co.tay.app.feature.capture

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Ids
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.DraftStatus
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.domain.repository.AiRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import java.util.TimeZone
import javax.inject.Inject

enum class CaptureMode { Voice, Type }

data class CaptureUiState(
    val mode: CaptureMode = CaptureMode.Voice,
    val language: String = "en-IN",
    val transcript: String = "",
    val interim: String = "",
    val speech: SpeechState = SpeechState.Idle,
    val level: Float = 0f,
    val elapsedMs: Long = 0,
    val extracting: Boolean = false,
    val error: String? = null,
    /** True when the error means "AI is down": the screen offers the task form. */
    val aiUnavailable: Boolean = false,
    val speechIssue: SpeechIssue? = null,
    val speechAvailable: Boolean = true,
    val online: Boolean = true,
    /** Saved as an offline draft: the "Saved on this device" screen. */
    val queued: Boolean = false,
    val drafts: List<DraftSummary> = emptyList(),
    /** An extraction is waiting in the review session ("Continue reviewing"). */
    val resumeTasks: Int = 0,
    val resumeExpenses: Int = 0,
) {
    val isActive: Boolean get() = speech != SpeechState.Idle
    val listening: Boolean get() = speech == SpeechState.Listening
    val hasText: Boolean get() = CaptureDrafts.canQueue(transcript)
    val reviewDrafts: List<DraftSummary> get() = drafts.filter { it.readyForReview }
    val awaitingDrafts: Int get() = drafts.count { it.awaiting }
    val hasResume: Boolean get() = resumeTasks + resumeExpenses > 0
}

sealed interface CaptureEvent {
    data object OpenReview : CaptureEvent
}

@HiltViewModel
class CaptureViewModel @Inject constructor(
    private val ai: AiRepository,
    private val session: ReviewSession,
    private val auth: SessionManager,
    private val monitor: NetworkMonitor,
    private val prefs: UserPreferences,
    private val json: Json,
    voice: VoiceFactory,
) : ViewModel() {
    private val speech = voice.speechController()
    private val _state = MutableStateFlow(
        CaptureUiState(
            language = VoiceLanguages.resolve(null, auth.currentUser?.language),
            speechAvailable = voice.recognitionAvailable(), online = monitor.isOnline.value,
        ),
    )
    val state: StateFlow<CaptureUiState> = _state.asStateFlow()
    private val _events = Channel<CaptureEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()
    private var timer: Job? = null

    init {
        viewModelScope.launch {
            val saved = prefs.flow.first().voiceLanguage
            _state.update { it.copy(language = VoiceLanguages.resolve(saved, auth.currentUser?.language)) }
        }
        viewModelScope.launch { speech.finals.collect { t -> _state.update { it.copy(transcript = SpeechLogic.appendText(it.transcript, t), interim = "") } } }
        viewModelScope.launch { speech.partial.collect { p -> _state.update { it.copy(interim = p) } } }
        viewModelScope.launch { speech.level.collect { l -> _state.update { it.copy(level = l) } } }
        viewModelScope.launch { speech.issue.collect { i -> _state.update { it.copy(speechIssue = i, mode = if (i?.fallbackToTyping == true) CaptureMode.Type else it.mode) } } }
        viewModelScope.launch {
            speech.state.collect { s ->
                _state.update { it.copy(speech = s) }
                if (s == SpeechState.Listening) startTimer() else timer?.cancel()
            }
        }
        viewModelScope.launch { monitor.isOnline.collect { o -> _state.update { it.copy(online = o) } } }
        viewModelScope.launch {
            ai.observeDrafts().map { list -> list.map { CaptureDrafts.summary(it, json) } }.collect { d -> _state.update { it.copy(drafts = d) } }
        }
        viewModelScope.launch {
            session.payload.collect { p -> _state.update { it.copy(resumeTasks = p?.taskCount ?: 0, resumeExpenses = p?.expenseCount ?: 0) } }
        }
        viewModelScope.launch {
            session.editRequest.collect { r ->
                if (r != null) {
                    speech.stop()
                    _state.update { it.copy(transcript = r.transcript, language = VoiceLanguages.resolve(r.language, null), mode = CaptureMode.Type, queued = false, error = null, aiUnavailable = false) }
                    session.consumeEdit()
                }
            }
        }
    }

    private fun startTimer() {
        timer?.cancel()
        timer = viewModelScope.launch {
            var last = System.currentTimeMillis()
            while (true) {
                delay(250)
                val now = System.currentTimeMillis()
                _state.update { it.copy(elapsedMs = it.elapsedMs + (now - last)) }
                last = now
            }
        }
    }

    // ---------------------------------------------------------------- input

    fun setMode(m: CaptureMode) {
        if (_state.value.isActive) speech.stop()
        _state.update { it.copy(mode = m, error = null) }
    }

    fun setLanguage(code: String) {
        _state.update { it.copy(language = code) }
        viewModelScope.launch { prefs.setVoiceLanguage(code) }
    }

    fun setTranscript(t: String) = _state.update { it.copy(transcript = t.take(20000), error = null, aiUnavailable = false) }

    /** Call only after RECORD_AUDIO was granted. */
    fun startListening() {
        val s = _state.value
        if (s.extracting) return
        speech.clearIssue()
        _state.update { it.copy(error = null, aiUnavailable = false, interim = "") }
        speech.start(s.language, preferOffline = !monitor.isOnline.value)
    }

    fun pause() = speech.pause()
    fun stop() = speech.stop()
    fun permissionDenied() = speech.permissionMissing()
    fun dismissSpeechIssue() = speech.clearIssue()

    /** Clears the capture (web "Clear" / "Capture another"). */
    fun reset() {
        speech.stop()
        speech.clearTranscript()
        _state.update { it.copy(transcript = "", interim = "", elapsedMs = 0, error = null, aiUnavailable = false, queued = false, extracting = false) }
    }

    fun startOver() {
        session.clear()
        reset()
    }

    // ---------------------------------------------------------------- extract

    fun extract() {
        val s = _state.value
        if (s.extracting || s.isActive) return
        val text = s.transcript.trim()
        if (!CaptureDrafts.canQueue(text)) {
            _state.update { it.copy(error = "Say or type a little more so the assistant can understand the task.") }
            return
        }
        val source = if (s.mode == CaptureMode.Voice) CaptureSource.Voice else CaptureSource.Text
        val request = ExtractRequest(
            text = text, language = s.language, timezone = auth.currentUser?.timezone ?: TimeZone.getDefault().id,
            referenceTime = Format.nowIso(), source = source.wire, multi = true,
        )
        if (!monitor.isOnline.value) { queue(request, s.elapsedMs, source); return }
        _state.update { it.copy(extracting = true, error = null, aiUnavailable = false) }
        viewModelScope.launch {
            when (val r = ai.extract(request)) {
                is AppResult.Success -> {
                    val e = r.value
                    if (e.candidates.isEmpty() && e.expenses.isEmpty()) {
                        _state.update { it.copy(extracting = false, error = "No task or expense found in that. Try describing the action, e.g. “Send the report to Priya by Friday” or “Spent 450 on a cab”.") }
                    } else {
                        session.open(ReviewPayload(e, text, s.language, source))
                        _state.update { it.copy(extracting = false) }
                        _events.send(CaptureEvent.OpenReview)
                    }
                }
                is AppResult.Failure ->
                    if (r.error.retryable) queue(request, s.elapsedMs, source)
                    else _state.update {
                        it.copy(
                            extracting = false, aiUnavailable = r.error.kind == ErrorKind.AiUnavailable,
                            error = if (r.error.kind == ErrorKind.AiUnavailable) "The AI service is unavailable. Use the form instead. Your text has been kept." else r.error.message,
                        )
                    }
            }
        }
    }

    /** Offline (or transient failure): keep the *text* as a draft; it is extracted when back online, then waits for review. */
    private fun queue(request: ExtractRequest, durationMs: Long, source: CaptureSource) {
        viewModelScope.launch {
            ai.saveDraft(
                DraftEntity(
                    id = Ids.uid("draft"), source = source.wire, transcript = request.text, language = request.language, durationMs = durationMs,
                    referenceTime = request.referenceTime, timezone = request.timezone, createdAt = request.referenceTime, status = DraftStatus.AWAITING,
                ),
            )
            _state.update { it.copy(extracting = false, queued = true, error = null) }
        }
    }

    fun openDraft(id: String) {
        viewModelScope.launch {
            val d = ai.getDraft(id) ?: return@launch
            if (session.openDraft(d)) _events.send(CaptureEvent.OpenReview)
            else _state.update { it.copy(error = "That capture isn't ready for review yet.") }
        }
    }

    fun continueReview() { viewModelScope.launch { _events.send(CaptureEvent.OpenReview) } }

    override fun onCleared() {
        speech.release()
    }
}
