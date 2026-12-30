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
import co.tay.app.core.voice.AudioRecorder
import co.tay.app.core.voice.RecordedAudio
import co.tay.app.core.voice.RecorderEvent
import co.tay.app.core.voice.RecorderState
import co.tay.app.core.voice.RecordingQuality
import co.tay.app.core.voice.SpeechFailure
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.StopReason
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.core.voice.WavFormat
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.DraftStatus
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.TranscribeResponse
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
    /** The selector value: `auto` or a BCP-47 tag. Persisted per device; independent of the profile language. */
    val language: String = VoiceLanguages.DEFAULT_PREFERENCE,
    val transcript: String = "",
    val interim: String = "",
    /** On-device dictation state. */
    val speech: SpeechState = SpeechState.Idle,
    /** Server-mode audio recording state (mutually exclusive with dictation). */
    val recorder: RecorderState = RecorderState.Idle,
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
    val resumeCelebrations: Int = 0,
    // ---- server transcription (multilingual voice) ----
    /** Cached `GET /ai/speech/config`; null until loaded or when the request failed (treated as disabled). */
    val speechConfig: SpeechConfig? = null,
    /** Consent declined ("Not now"), quota spent or "Dictate on this device" chosen: server mode is off for this screen. */
    val serverBypassed: Boolean = false,
    val consentDialog: Boolean = false,
    val consentBusy: Boolean = false,
    val consentError: String? = null,
    val transcribing: Boolean = false,
    /** A recording is kept in memory (for Retry / re-transcribe). */
    val hasAudio: Boolean = false,
    val transcribeNotice: TranscribeNotice? = null,
    /** Auto-stop at the time limit, call interruption, background: what happened to the recording. */
    val recordingNotice: String? = null,
    /** Language the server says it detected (only when reliably determined). */
    val detectedLanguage: String? = null,
    val languageUncertain: Boolean = false,
    val suggestedLanguage: String? = null,
    val possiblyIncomplete: Boolean = false,
    /** Language of the current transcript (detected ?? requested ?? ""), used for extraction. */
    val transcriptLanguage: String? = null,
    val profileLanguage: String? = null,
) {
    val plan: VoiceMode get() = VoicePlanner.plan(speechConfig, language, online, serverBypassed)
    val isRecording: Boolean get() = recorder != RecorderState.Idle
    val isActive: Boolean get() = speech != SpeechState.Idle || recorder != RecorderState.Idle
    val listening: Boolean get() = speech == SpeechState.Listening || recorder == RecorderState.Recording
    val paused: Boolean get() = speech == SpeechState.Paused || recorder == RecorderState.Paused
    /** The mic is disabled in auto-detect without server transcription, while transcribing and while extracting. */
    val micEnabled: Boolean get() = plan != VoiceMode.BlockedAutoOnDevice && !transcribing && !extracting
    val hasText: Boolean get() = CaptureDrafts.canQueue(transcript)
    val reviewDrafts: List<DraftSummary> get() = drafts.filter { it.readyForReview }
    val awaitingDrafts: Int get() = drafts.count { it.awaiting }
    val hasResume: Boolean get() = resumeTasks + resumeExpenses + resumeCelebrations > 0
    /** Language sent with extraction (contract §1). */
    val extractionLanguage: String get() = VoiceLanguages.extractionLanguage(transcriptLanguage, language, profileLanguage)
}

sealed interface CaptureEvent {
    data object OpenReview : CaptureEvent
    data class OpenMeeting(val text: String) : CaptureEvent
    data class OpenAppointment(val text: String) : CaptureEvent
    /** Consent was just settled (or dictation became the plan): the screen asks for the mic permission, then calls `startCapture`. */
    data object StartCapture : CaptureEvent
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
    private val recorder: AudioRecorder = voice.audioRecorder()
    private val _state = MutableStateFlow(
        CaptureUiState(
            profileLanguage = auth.currentUser?.language,
            speechAvailable = voice.recognitionAvailable(), online = monitor.isOnline.value,
        ),
    )
    val state: StateFlow<CaptureUiState> = _state.asStateFlow()
    private val _events = Channel<CaptureEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()
    private var timer: Job? = null
    private var configJob: Job? = null
    private var transcribeJob: Job? = null

    /** The recording kept in memory for Retry / re-transcribe. Never persisted: cleared on reset, extraction and sign-out of the screen. */
    private var audio: RecordedAudio? = null
    /** What the last server transcription appended, so a re-transcription replaces it instead of duplicating it. */
    private var lastChunk: String? = null
    /** True while the consent dialog was opened by a failed upload (the retained audio is sent once consent is granted). */
    private var consentForPendingAudio = false
    /** "Clear" while recording: the recording that is still being finalised must not be uploaded. */
    private var ignoreNextFinish = false

    init {
        viewModelScope.launch {
            val saved = prefs.flow.first().voiceLanguage
            _state.update { it.copy(language = VoiceLanguages.selection(saved)) }
        }
        viewModelScope.launch { speech.finals.collect { t -> _state.update { it.copy(transcript = SpeechLogic.appendText(it.transcript, t), interim = "") } } }
        viewModelScope.launch { speech.partial.collect { p -> _state.update { it.copy(interim = p) } } }
        viewModelScope.launch { speech.level.collect { l -> if (!_state.value.isRecording) _state.update { it.copy(level = l) } } }
        viewModelScope.launch { speech.issue.collect { i -> _state.update { it.copy(speechIssue = i, mode = if (i?.fallbackToTyping == true) CaptureMode.Type else it.mode) } } }
        viewModelScope.launch {
            speech.state.collect { s ->
                _state.update { it.copy(speech = s) }
                if (s == SpeechState.Listening) startTimer() else timer?.cancel()
            }
        }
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
        viewModelScope.launch {
            ai.observeDrafts().map { list -> list.map { CaptureDrafts.summary(it, json) } }.collect { d -> _state.update { it.copy(drafts = d) } }
        }
        viewModelScope.launch {
            session.payload.collect { p -> _state.update { it.copy(resumeTasks = p?.taskCount ?: 0, resumeExpenses = p?.expenseCount ?: 0, resumeCelebrations = p?.celebrationCount ?: 0) } }
        }
        viewModelScope.launch {
            session.editRequest.collect { r ->
                if (r != null) {
                    stopCapture(StopReason.User)
                    // The selector keeps the user's choice; the edited text keeps the language it was captured in.
                    _state.update { it.copy(transcript = r.transcript, transcriptLanguage = r.language, mode = CaptureMode.Type, queued = false, error = null, aiUnavailable = false) }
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

    // ---------------------------------------------------------------- server speech config & consent

    /** `GET /ai/speech/config`. Called when the screen starts (online only); a failure behaves as "server transcription off". */
    fun refreshSpeechConfig() {
        if (!monitor.isOnline.value || configJob?.isActive == true) return
        configJob = viewModelScope.launch {
            val r = ai.speechConfig()
            _state.update { it.copy(speechConfig = (r as? AppResult.Success)?.value) }
        }
    }

    fun showConsent() = _state.update { it.copy(consentDialog = true, consentError = null) }

    /** "Not now": fall back to on-device dictation (impossible for auto-detect, which then shows its blocked message). */
    fun declineConsent() {
        val pendingAudio = consentForPendingAudio
        consentForPendingAudio = false
        _state.update { it.copy(consentDialog = false, consentError = null, serverBypassed = true) }
        if (pendingAudio) return
        val s = _state.value
        if (s.mode == CaptureMode.Voice && VoicePlanner.onDeviceCapable(s.language)) viewModelScope.launch { _events.send(CaptureEvent.StartCapture) }
    }

    /** "Allow": PUT consent, then record (or send the audio that was waiting for consent). */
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
                    if (pending && kept != null) transcribe(kept, _state.value.language)
                    else _events.send(CaptureEvent.StartCapture)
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

    // ---------------------------------------------------------------- input

    fun setMode(m: CaptureMode) {
        if (_state.value.isActive) stopCapture(StopReason.User)
        _state.update { it.copy(mode = m, error = null) }
    }

    fun setLanguage(code: String) {
        val selection = VoiceLanguages.selection(code)
        _state.update { it.copy(language = selection) }
        viewModelScope.launch { prefs.setVoiceLanguage(selection) }
    }

    fun setTranscript(t: String) = _state.update { it.copy(transcript = t.take(20000), error = null, aiUnavailable = false) }

    /**
     * Mic tapped, microphone permission granted. Chooses the engine from the plan: server recording (AudioRecord only,
     * never together with SpeechRecognizer), on-device dictation, the consent dialog, or nothing (auto-detect blocked).
     */
    fun startCapture() {
        val s = _state.value
        if (s.extracting || s.transcribing || s.isActive) return
        when (s.plan) {
            VoiceMode.Server -> startRecording()
            VoiceMode.OnDevice -> startDictation()
            VoiceMode.ConsentNeeded -> showConsent()
            VoiceMode.BlockedAutoOnDevice -> Unit
        }
    }

    /** Resume after a pause (the permission is still held). */
    fun resumeCapture() {
        if (recorder.state.value == RecorderState.Paused) recorder.resume() else startCapture()
    }

    private fun startRecording() {
        speech.clearIssue()
        _state.update {
            it.copy(
                error = null, aiUnavailable = false, interim = "", speechIssue = null, transcribeNotice = null, recordingNotice = null, elapsedMs = 0,
                detectedLanguage = null, languageUncertain = false, suggestedLanguage = null, possiblyIncomplete = false,
            )
        }
        lastChunk = null
        audio = null
        _state.update { it.copy(hasAudio = false) }
        recorder.start()
    }

    private fun startDictation() {
        val s = _state.value
        speech.clearIssue()
        _state.update { it.copy(error = null, aiUnavailable = false, interim = "", transcribeNotice = null, recordingNotice = null) }
        speech.start(s.language, preferOffline = !monitor.isOnline.value)
    }

    /** "Dictate on this device instead" after a server failure (explicit language only). */
    fun dictateOnDevice() {
        if (!VoicePlanner.onDeviceCapable(_state.value.language)) return
        _state.update { it.copy(serverBypassed = true, transcribeNotice = null) }
        viewModelScope.launch { _events.send(CaptureEvent.StartCapture) }
    }

    fun pause() { if (recorder.state.value == RecorderState.Recording) recorder.pause() else speech.pause() }

    /** The Stop button. */
    fun stop() = stopCapture(StopReason.User)

    /** ON_STOP: the microphone cannot be used in the background. Ends dictation/recording, keeping what was captured. */
    fun onBackgrounded() = stopCapture(StopReason.Lifecycle)

    private fun stopCapture(reason: StopReason) {
        speech.stop()
        recorder.stop(reason)
    }

    fun permissionDenied() = speech.permissionMissing()
    fun dismissSpeechIssue() { speech.clearIssue(); _state.update { it.copy(speechIssue = null) } }
    fun dismissRecordingNotice() = _state.update { it.copy(recordingNotice = null) }

    /** Clears the capture (web "Clear" / "Capture another"). */
    fun reset() {
        if (recorder.state.value != RecorderState.Idle) ignoreNextFinish = true
        stopCapture(StopReason.User)
        transcribeJob?.cancel()
        speech.clearTranscript()
        discardAudio()
        _state.update {
            it.copy(
                transcript = "", interim = "", elapsedMs = 0, error = null, aiUnavailable = false, queued = false, extracting = false,
                transcribing = false, transcribeNotice = null, recordingNotice = null, speechIssue = null,
                detectedLanguage = null, languageUncertain = false, suggestedLanguage = null, possiblyIncomplete = false, transcriptLanguage = null,
            )
        }
    }

    fun startOver() {
        session.clear()
        reset()
    }

    private fun discardAudio() {
        audio = null
        lastChunk = null
        _state.update { it.copy(hasAudio = false) }
    }

    // ---------------------------------------------------------------- server transcription

    private fun onRecorderEvent(e: RecorderEvent) {
        when (e) {
            is RecorderEvent.Finished -> {
                if (ignoreNextFinish) { ignoreNextFinish = false; return }
                val notice = TranscribeLogic.stopNotice(e.reason)
                _state.update { it.copy(recordingNotice = notice) }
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
            is RecorderEvent.Failed -> _state.update {
                it.copy(
                    speechIssue = SpeechIssue(e.failure, e.message, fallbackToTyping = e.failure == SpeechFailure.PermissionDenied),
                    mode = if (e.failure == SpeechFailure.PermissionDenied) CaptureMode.Type else it.mode,
                )
            }
        }
    }

    /** Retry after a failed upload (the audio is still in memory). */
    fun retryTranscription() {
        val kept = audio ?: return
        if (_state.value.transcribing) return
        transcribe(kept, _state.value.language)
    }

    /** "Transcribe as मराठी / हिन्दी / English" and the one-tap suggestion: re-upload the retained audio with that hint. */
    fun transcribeAs(language: String) {
        val kept = audio ?: return
        if (_state.value.transcribing || !VoicePlanner.serverCapable(_state.value.speechConfig, language) || language == VoiceLanguages.AUTO) return
        transcribe(kept, language)
    }

    fun dismissSuggestion() = _state.update { it.copy(suggestedLanguage = null, languageUncertain = false) }
    fun dismissTranscribeNotice() = _state.update { it.copy(transcribeNotice = null) }

    private fun transcribe(recording: RecordedAudio, requestLanguage: String) {
        transcribeJob?.cancel()
        _state.update { it.copy(transcribing = true, transcribeNotice = null, suggestedLanguage = null, languageUncertain = false, possiblyIncomplete = false, error = null) }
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
            // The server never returns an empty 200, but an empty transcript must not reach extraction either way.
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
                transcript = TranscribeLogic.merge(it.transcript, previous, text).take(20000),
                detectedLanguage = detected,
                transcriptLanguage = detected ?: r.language.takeIf { l -> l.isNotBlank() && l != VoiceLanguages.AUTO } ?: it.transcriptLanguage,
                languageUncertain = r.languageUncertain,
                suggestedLanguage = r.suggestedLanguage?.takeIf { s -> s.isNotBlank() },
                possiblyIncomplete = r.possiblyIncomplete,
                transcribeNotice = null,
            )
        }
    }

    private fun onTranscribeFailed(error: co.tay.app.core.common.ApiError) {
        val s = _state.value
        val notice = TranscribeLogic.noticeFor(error, s.language)
        // Only a failure that can be retried keeps the audio; the rest would just fail the same way.
        if (!notice.canRetry) discardAudio()
        if (notice.consentRequired) {
            consentForPendingAudio = true
            _state.update {
                it.copy(
                    transcribing = false, transcribeNotice = notice, consentDialog = true, consentError = null,
                    speechConfig = it.speechConfig?.let { c -> c.copy(consent = c.consent.copy(status = co.tay.app.data.remote.dto.SpeechConsent.NOT_GRANTED)) },
                )
            }
            return
        }
        // Quota spent: the server stays off for this screen; typing or on-device dictation remain.
        _state.update { it.copy(transcribing = false, transcribeNotice = notice, serverBypassed = it.serverBypassed || notice.quotaExceeded) }
    }

    // ---------------------------------------------------------------- extract

    fun extract() {
        val s = _state.value
        if (s.extracting || s.isActive || s.transcribing) return
        val text = s.transcript.trim()
        if (!CaptureDrafts.canQueue(text)) {
            _state.update { it.copy(error = "Say or type a little more so the assistant can understand the task.") }
            return
        }
        val target = PendingCapturePrefill.consumeSourceTarget() ?: CaptureIntentDetector.detect(text)
        if (target != null && monitor.isOnline.value) {
            discardAudio()
            _state.update { it.copy(error = null, aiUnavailable = false) }
            viewModelScope.launch {
                when (target) {
                    CaptureTarget.Meeting -> _events.send(CaptureEvent.OpenMeeting(text))
                    CaptureTarget.Appointment -> _events.send(CaptureEvent.OpenAppointment(text))
                }
            }
            return
        }
        val source = if (s.mode == CaptureMode.Voice) CaptureSource.Voice else CaptureSource.Text
        val request = ExtractRequest(
            text = text, language = s.extractionLanguage, timezone = auth.currentUser?.timezone ?: TimeZone.getDefault().id,
            referenceTime = Format.nowIso(), source = source.wire, multi = true,
        )
        if (!monitor.isOnline.value) { queue(request, s.elapsedMs, source); return }
        _state.update { it.copy(extracting = true, error = null, aiUnavailable = false) }
        viewModelScope.launch {
            when (val r = ai.extract(request)) {
                is AppResult.Success -> {
                    val e = r.value
                    if (e.candidates.isEmpty() && e.expenses.isEmpty() && e.celebrations.isEmpty()) {
                        _state.update { it.copy(extracting = false, error = "No task, expense, birthday or anniversary found in that. Try describing the action, e.g. “Send the report to Priya by Friday”, “Spent 450 on a cab” or “Remind me on 31 Dec to wish Aditya happy birthday”.") }
                    } else {
                        session.open(ReviewPayload(e, text, s.extractionLanguage, source))
                        discardAudio()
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
        recorder.release()
        audio = null
    }
}
