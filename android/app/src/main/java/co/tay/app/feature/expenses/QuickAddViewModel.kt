package co.tay.app.feature.expenses

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.voice.AudioRecorder
import co.tay.app.core.voice.RecordedAudio
import co.tay.app.core.voice.RecorderEvent
import co.tay.app.core.voice.RecorderState
import co.tay.app.core.voice.RecordingQuality
import co.tay.app.core.voice.SpeechFailure
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.StopReason
import co.tay.app.core.voice.WavFormat
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.data.remote.dto.TranscribeResponse
import co.tay.app.feature.capture.TranscribeLogic
import co.tay.app.feature.capture.TranscribeNotice
import co.tay.app.feature.capture.VoiceChips
import co.tay.app.feature.capture.VoiceInputState
import co.tay.app.feature.capture.VoiceLanguages
import co.tay.app.feature.capture.VoiceMode
import co.tay.app.feature.capture.VoicePlanner
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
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
    /** On-device dictation is running. */
    val dictating: Boolean = false,
    val speechIssue: SpeechIssue? = null,
    val speechAvailable: Boolean = true,
    val online: Boolean = true,
    // ---- multilingual voice (same model as the Capture screen) ----
    /** `auto` or a BCP-47 tag. The same persisted preference as Capture and Settings. */
    val language: String = VoiceLanguages.DEFAULT_PREFERENCE,
    val profileLanguage: String? = null,
    /** Server-mode audio recording state (mutually exclusive with dictation). */
    val recorder: RecorderState = RecorderState.Idle,
    val level: Float = 0f,
    val elapsedMs: Long = 0,
    /** Cached `GET /ai/speech/config`; null (not loaded / failed / 404) behaves as "server transcription off". */
    val speechConfig: SpeechConfig? = null,
    /** Consent declined, quota spent or "Dictate on this device" chosen. */
    val serverBypassed: Boolean = false,
    val consentDialog: Boolean = false,
    val consentBusy: Boolean = false,
    val consentError: String? = null,
    val transcribing: Boolean = false,
    /** A recording is kept in memory for Retry. */
    val hasAudio: Boolean = false,
    val transcribeNotice: TranscribeNotice? = null,
    val recordingNotice: String? = null,
    val detectedLanguage: String? = null,
    /** Language of the current voice text (detected ?? requested), sent to the parser. */
    val transcriptLanguage: String? = null,
) {
    val plan: VoiceMode get() = VoicePlanner.plan(speechConfig, language, online, serverBypassed)
    val isRecording: Boolean get() = recorder != RecorderState.Idle
    /** Recording or dictating right now (the mic button then means "stop"). */
    val listening: Boolean get() = dictating || recorder == RecorderState.Recording
    val isActive: Boolean get() = dictating || recorder != RecorderState.Idle
    /** Mic is disabled for auto-detect without server transcription (never defaults to English), while transcribing and while busy. */
    val micEnabled: Boolean get() = plan != VoiceMode.BlockedAutoOnDevice && !transcribing && busy == QuickBusy.None
    /** Whether any voice input can work at all (server recording needs no platform recogniser). */
    val micUsable: Boolean get() = plan == VoiceMode.Server || plan == VoiceMode.ConsentNeeded || speechAvailable
    /** Language sent to `/ai/parse-expense`. */
    val parseLanguage: String get() = QuickVoice.parseLanguage(usedVoice, transcriptLanguage, language, profileLanguage)
}

/** The voice part of the quick-add state, in the shape the shared voice box (`VoiceCaptureBox`) renders. */
fun QuickAddState.voiceInput() = VoiceInputState(
    text = text, interim = interim, usedVoice = usedVoice, dictating = dictating, speechIssue = speechIssue, speechAvailable = speechAvailable,
    online = online, language = language, profileLanguage = profileLanguage, recorder = recorder, level = level, elapsedMs = elapsedMs,
    speechConfig = speechConfig, serverBypassed = serverBypassed, consentDialog = consentDialog, consentBusy = consentBusy,
    consentError = consentError, transcribing = transcribing, hasAudio = hasAudio, transcribeNotice = transcribeNotice,
    recordingNotice = recordingNotice, detectedLanguage = detectedLanguage, transcriptLanguage = transcriptLanguage,
)

sealed interface QuickAddEvent {
    /** Consent was just settled (or dictation became the plan): the screen asks for the mic permission, then calls `startCapture`. */
    data object StartCapture : QuickAddEvent
}

/** Pure rules of the quick-add voice control. */
object QuickVoice {
    /** The compact selector: Auto / English / Hindi / Marathi, plus the saved language when it is something else (so it is never hidden). */
    fun languageOptions(selected: String): List<String> = VoiceChips.languageOptions(selected)

    fun chipLabel(code: String): String = VoiceChips.chipLabel(code)

    /**
     * Language for the expense parser. Voice text: detected ?? chosen (unless auto) ?? profile ?? English (India), exactly
     * like the Capture screen. Typed text keeps the profile language, as it always did.
     */
    fun parseLanguage(usedVoice: Boolean, transcriptLanguage: String?, selected: String?, profile: String?): String =
        if (usedVoice) VoiceLanguages.extractionLanguage(transcriptLanguage, selected, profile)
        else profile?.takeIf { it.isNotBlank() && it != VoiceLanguages.AUTO } ?: VoiceLanguages.FALLBACK

    /** The line under the mic: what will happen when it is tapped. Null when a banner already says it. */
    fun hint(state: QuickAddState): String? = when {
        state.listening -> null
        state.plan == VoiceMode.BlockedAutoOnDevice -> null
        else -> VoicePlanner.hint(state.plan, state.language)
    }
}

/** "Rough book" quick add: type or dictate "Spent 450 on a cab", confirm the parsed entries, save. */
@HiltViewModel
class QuickAddViewModel @Inject constructor(
    private val ai: AiRepository,
    private val expenses: ExpenseRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val messenger: AppMessenger,
    private val prefs: UserPreferences,
    voice: VoiceFactory,
) : ViewModel() {
    private val speech = voice.speechController()
    private val recorder: AudioRecorder = voice.audioRecorder()
    private val _state = MutableStateFlow(
        QuickAddState(speechAvailable = voice.recognitionAvailable(), online = monitor.isOnline.value, profileLanguage = session.currentUser?.language),
    )
    val state: StateFlow<QuickAddState> = _state.asStateFlow()
    private val _events = Channel<QuickAddEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    private val currency get() = session.organizationFlow.value?.currency ?: "INR"
    private var configJob: Job? = null
    private var transcribeJob: Job? = null
    /** The recording kept in memory for Retry. Never persisted. */
    private var audio: RecordedAudio? = null
    private var lastChunk: String? = null
    private var consentForPendingAudio = false

    init {
        viewModelScope.launch { _state.update { it.copy(language = VoiceLanguages.selection(prefs.flow.first().voiceLanguage)) } }
        viewModelScope.launch { speech.finals.collect { t -> _state.update { it.copy(text = SpeechLogic.appendText(it.text, t).take(500), interim = "") } } }
        viewModelScope.launch { speech.partial.collect { p -> _state.update { it.copy(interim = p) } } }
        viewModelScope.launch { speech.state.collect { s -> _state.update { it.copy(dictating = s != SpeechState.Idle) } } }
        viewModelScope.launch { speech.level.collect { l -> if (!_state.value.isRecording) _state.update { it.copy(level = l) } } }
        viewModelScope.launch { speech.issue.collect { i -> _state.update { it.copy(speechIssue = i) } } }
        viewModelScope.launch { recorder.state.collect { r -> _state.update { it.copy(recorder = r) } } }
        viewModelScope.launch { recorder.level.collect { l -> if (_state.value.isRecording) _state.update { it.copy(level = l) } } }
        viewModelScope.launch { recorder.elapsedMs.collect { e -> if (_state.value.isRecording || e > 0) _state.update { it.copy(elapsedMs = e) } } }
        viewModelScope.launch { recorder.events.collect(::onRecorderEvent) }
        viewModelScope.launch {
            monitor.isOnline.collect { o ->
                _state.update { it.copy(online = o) }
                if (o && _state.value.speechConfig == null) refreshSpeechConfig()
            }
        }
    }

    fun setText(v: String) = _state.update { it.copy(text = v.take(500), message = null) }

    // ---------------------------------------------------------------- language, config & consent

    fun setLanguage(code: String) {
        if (_state.value.isActive || _state.value.transcribing) return
        val selection = VoiceLanguages.selection(code)
        _state.update { it.copy(language = selection) }
        viewModelScope.launch { prefs.setVoiceLanguage(selection) }
    }

    /** `GET /ai/speech/config` (online only). A failure, 404 included, behaves as "server transcription off". */
    fun refreshSpeechConfig() {
        if (!monitor.isOnline.value || configJob?.isActive == true) return
        configJob = viewModelScope.launch {
            val r = ai.speechConfig()
            _state.update { it.copy(speechConfig = (r as? AppResult.Success)?.value) }
        }
    }

    fun showConsent() = _state.update { it.copy(consentDialog = true, consentError = null) }

    /** "Not now": on-device dictation in the chosen language (impossible for Auto, which then shows its blocked message). */
    fun declineConsent() {
        val pendingAudio = consentForPendingAudio
        consentForPendingAudio = false
        _state.update { it.copy(consentDialog = false, consentError = null, serverBypassed = true) }
        if (!pendingAudio && VoicePlanner.onDeviceCapable(_state.value.language)) viewModelScope.launch { _events.send(QuickAddEvent.StartCapture) }
    }

    fun allowConsent() {
        val s = _state.value
        val consent = s.speechConfig?.consent ?: return
        if (s.consentBusy) return
        _state.update { it.copy(consentBusy = true, consentError = null) }
        viewModelScope.launch {
            when (val r = ai.setSpeechConsent(true, consent.version)) {
                is AppResult.Success -> {
                    val pending = consentForPendingAudio
                    consentForPendingAudio = false
                    _state.update { it.copy(speechConfig = it.speechConfig?.copy(consent = r.value), consentDialog = false, consentBusy = false, serverBypassed = false, transcribeNotice = null) }
                    val kept = audio
                    if (pending && kept != null) transcribe(kept, _state.value.language) else _events.send(QuickAddEvent.StartCapture)
                }
                is AppResult.Failure -> _state.update {
                    it.copy(
                        consentBusy = false,
                        consentError = if (r.error.isConnectivity) "You're offline. Connect to the internet to allow transcription, or dictate on this device."
                        else r.error.fieldError("version")?.let { "The terms changed. Close this and try again." } ?: r.error.message,
                    )
                }
            }
        }
    }

    // ---------------------------------------------------------------- capture

    /** Mic tapped and the microphone permission granted: server recording, on-device dictation, the consent dialog, or nothing (Auto without server). */
    fun startCapture() {
        val s = _state.value
        if (s.isActive || s.transcribing || s.busy != QuickBusy.None) return
        when (s.plan) {
            VoiceMode.Server -> startRecording()
            VoiceMode.OnDevice -> startDictation()
            VoiceMode.ConsentNeeded -> showConsent()
            VoiceMode.BlockedAutoOnDevice -> Unit
        }
    }

    private fun startRecording() {
        speech.clearIssue()
        lastChunk = null
        audio = null
        _state.update {
            it.copy(
                usedVoice = true, message = null, interim = "", speechIssue = null, transcribeNotice = null, recordingNotice = null, elapsedMs = 0,
                hasAudio = false, detectedLanguage = null,
            )
        }
        recorder.start()
    }

    private fun startDictation() {
        speech.clearIssue()
        _state.update { it.copy(usedVoice = true, message = null, interim = "", transcribeNotice = null, recordingNotice = null) }
        speech.start(_state.value.language, preferOffline = !monitor.isOnline.value)
    }

    /** "Dictate on this device instead" after a server failure (explicit language only). */
    fun dictateOnDevice() {
        if (!VoicePlanner.onDeviceCapable(_state.value.language)) return
        _state.update { it.copy(serverBypassed = true, transcribeNotice = null) }
        viewModelScope.launch { _events.send(QuickAddEvent.StartCapture) }
    }

    fun stopListening() = stopCapture(StopReason.User)

    /** ON_STOP / leaving the expense view: the microphone cannot be used in the background. What was captured is kept. */
    fun onBackgrounded() { if (_state.value.isActive) stopCapture(StopReason.Lifecycle) }

    private fun stopCapture(reason: StopReason) {
        speech.stop()
        recorder.stop(reason)
    }

    fun permissionDenied() = speech.permissionMissing()
    fun dismissSpeechIssue() { speech.clearIssue(); _state.update { it.copy(speechIssue = null) } }
    fun dismissNotices() = _state.update { it.copy(transcribeNotice = null, recordingNotice = null) }

    private fun onRecorderEvent(e: RecorderEvent) {
        when (e) {
            is RecorderEvent.Finished -> {
                _state.update { it.copy(recordingNotice = TranscribeLogic.stopNotice(e.reason)) }
                when (e.quality) {
                    RecordingQuality.TooShort -> _state.update { it.copy(transcribeNotice = TranscribeNotice("That recording was too short. Tap the mic and speak for a little longer.", canRetry = false)) }
                    RecordingQuality.Silent -> _state.update { it.copy(transcribeNotice = TranscribeNotice("No sound was recorded. The microphone may be muted or in use by another app. Try again, or type instead.", canRetry = false)) }
                    RecordingQuality.Ok -> {
                        audio = e.audio
                        _state.update { it.copy(hasAudio = true) }
                        transcribe(e.audio, _state.value.language)
                    }
                }
            }
            is RecorderEvent.Failed -> _state.update { it.copy(speechIssue = SpeechIssue(e.failure, e.message, fallbackToTyping = e.failure == SpeechFailure.PermissionDenied)) }
        }
    }

    fun retryTranscription() {
        val kept = audio ?: return
        if (_state.value.transcribing) return
        transcribe(kept, _state.value.language)
    }

    private fun discardAudio() {
        audio = null
        lastChunk = null
        _state.update { it.copy(hasAudio = false) }
    }

    private fun transcribe(recording: RecordedAudio, requestLanguage: String) {
        transcribeJob?.cancel()
        _state.update { it.copy(transcribing = true, transcribeNotice = null, message = null) }
        transcribeJob = viewModelScope.launch {
            when (val r = ai.transcribe(recording.wav, requestLanguage, recording.durationMs.coerceAtMost(WavFormat.MAX_DURATION_MS))) {
                is AppResult.Success -> onTranscribed(r.value)
                is AppResult.Failure -> onTranscribeFailed(r.error)
            }
        }
    }

    private fun onTranscribed(r: TranscribeResponse) {
        val text = r.transcript.trim()
        if (text.isEmpty()) {
            discardAudio()
            _state.update { it.copy(transcribing = false, transcribeNotice = TranscribeNotice("No speech was detected in that recording. Try again, or type instead.", canRetry = false)) }
            return
        }
        val detected = r.detectedLanguage?.takeIf { it.isNotBlank() }
        val previous = lastChunk
        lastChunk = text
        _state.update {
            it.copy(
                transcribing = false,
                text = TranscribeLogic.merge(it.text, previous, text).take(500),
                detectedLanguage = detected,
                transcriptLanguage = detected ?: r.language.takeIf { l -> l.isNotBlank() && l != VoiceLanguages.AUTO } ?: it.transcriptLanguage,
                transcribeNotice = null,
            )
        }
    }

    private fun onTranscribeFailed(error: co.tay.app.core.common.ApiError) {
        val notice = TranscribeLogic.noticeFor(error, _state.value.language)
        if (!notice.canRetry) discardAudio()
        if (notice.consentRequired) {
            consentForPendingAudio = true
            _state.update {
                it.copy(
                    transcribing = false, transcribeNotice = notice, consentDialog = true, consentError = null,
                    speechConfig = it.speechConfig?.let { c -> c.copy(consent = c.consent.copy(status = SpeechConsent.NOT_GRANTED)) },
                )
            }
            return
        }
        _state.update { it.copy(transcribing = false, transcribeNotice = notice, serverBypassed = it.serverBypassed || notice.quotaExceeded) }
    }

    fun cancelParsed() = _state.update { it.copy(parsed = null, message = null, showErrors = false) }

    fun remove(id: String) = _state.update { s -> s.copy(parsed = s.parsed?.let { p -> p.copy(drafts = p.drafts.filterNot { it.candidateId == id }) }?.takeIf { it.drafts.isNotEmpty() }) }

    fun edit(id: String, field: ExpenseField?, change: (ExpenseDraft) -> ExpenseDraft) = _state.update { s ->
        s.copy(parsed = s.parsed?.let { p -> p.copy(drafts = p.drafts.map { if (it.candidateId == id) it.edited(field, change) else it }) })
    }

    fun parse() {
        val s = _state.value
        val t = s.text.trim()
        if (t.length < 2) { _state.update { it.copy(message = "Type or say what you spent, e.g. “Spent 450 on a cab to the client office”.") }; return }
        if (s.isActive || s.transcribing) return
        _state.update { it.copy(busy = QuickBusy.Parsing, message = null) }
        val source = if (s.usedVoice) ExpenseSource.Voice else ExpenseSource.Text
        viewModelScope.launch {
            val result: ParsedExpenses? = if (!monitor.isOnline.value) local(t, source) else {
                when (val r = ai.parseExpense(ParseExpenseRequest(t, s.parseLanguage, session.currentUser?.timezone ?: TimeZone.getDefault().id, Format.nowIso(), if (s.usedVoice) "voice" else "text"))) {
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
            discardAudio()
            _state.update { it.copy(busy = QuickBusy.None, parsed = null, text = "", usedVoice = false, interim = "", transcriptLanguage = null, detectedLanguage = null, transcribeNotice = null, recordingNotice = null) }
        }
    }

    override fun onCleared() {
        speech.release()
        recorder.release()
        audio = null
    }
}
