package co.tay.app.feature.capture

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.NetworkMonitor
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
import co.tay.app.data.remote.dto.SpeechConfig
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.data.remote.dto.TranscribeResponse
import co.tay.app.domain.repository.AiRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Everything the embedded voice box shows and decides, independent of what the text is used for. The Accounts quick-add and
 * the Assign tasks page both render it with [VoiceCaptureBox], so the voice control looks and behaves the same everywhere.
 */
data class VoiceInputState(
    val text: String = "",
    /** Words recognised so far by on-device dictation (not yet final). */
    val interim: String = "",
    /** The current text came (at least partly) from the microphone rather than the keyboard. */
    val usedVoice: Boolean = false,
    /** On-device dictation state. */
    val speechState: SpeechState = SpeechState.Idle,
    /** On-device dictation is running. */
    val dictating: Boolean = false,
    val speechIssue: SpeechIssue? = null,
    val speechAvailable: Boolean = true,
    val online: Boolean = true,
    /** `auto` or a BCP-47 tag: the same persisted preference as the Capture screen and Settings. */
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
    /** Language of the current voice text (detected ?? requested). */
    val transcriptLanguage: String? = null,
) {
    val plan: VoiceMode get() = VoicePlanner.plan(speechConfig, language, online, serverBypassed)
    val isRecording: Boolean get() = recorder != RecorderState.Idle
    val paused: Boolean get() = speechState == SpeechState.Paused || recorder == RecorderState.Paused
    /** Recording or dictating right now (the mic button then means "stop"). */
    val listening: Boolean get() = speechState == SpeechState.Listening || recorder == RecorderState.Recording
    val isActive: Boolean get() = speechState != SpeechState.Idle || recorder != RecorderState.Idle
    /** Auto-detect without server transcription never defaults to English: the mic is off then, and while transcribing. */
    val micAllowed: Boolean get() = plan != VoiceMode.BlockedAutoOnDevice && !transcribing
    /** Whether any voice input can work at all (server recording needs no platform recogniser). */
    val micUsable: Boolean get() = plan == VoiceMode.Server || plan == VoiceMode.ConsentNeeded || speechAvailable
    /** The language to tell the text parser: the voice language for dictated text, the profile language for typed text. */
    val parseLanguage: String
        get() = if (usedVoice) VoiceLanguages.extractionLanguage(transcriptLanguage, language, profileLanguage)
        else profileLanguage?.takeIf { it.isNotBlank() && it != VoiceLanguages.AUTO } ?: VoiceLanguages.FALLBACK
}

sealed interface VoiceInputEvent {
    /** Consent was just settled (or dictation became the plan): the screen asks for the mic permission, then calls `startCapture`. */
    data object StartCapture : VoiceInputEvent
}

/**
 * The multilingual voice pipeline for a text box: on-device dictation, server transcription (consent, quota, retry) and
 * the language choice, exactly as on the Capture screen and the Accounts quick-add. Not a ViewModel: the owner supplies its
 * [scope] and calls [release] from `onCleared`.
 */
class VoiceInputSession(
    private val scope: CoroutineScope,
    voice: VoiceFactory,
    private val ai: AiRepository,
    private val monitor: NetworkMonitor,
    private val prefs: UserPreferences,
    profileLanguage: String?,
    private val maxChars: Int = 500,
) {
    private val speech = voice.speechController()
    private val recorder: AudioRecorder = voice.audioRecorder()
    private val _state = MutableStateFlow(VoiceInputState(speechAvailable = voice.recognitionAvailable(), online = monitor.isOnline.value, profileLanguage = profileLanguage))
    val state: StateFlow<VoiceInputState> = _state.asStateFlow()
    private val _events = Channel<VoiceInputEvent>(Channel.BUFFERED)
    val events: Flow<VoiceInputEvent> = _events.receiveAsFlow()

    private var configJob: Job? = null
    private var transcribeJob: Job? = null
    /** The recording kept in memory for Retry. Never persisted. */
    private var audio: RecordedAudio? = null
    private var lastChunk: String? = null
    private var consentForPendingAudio = false

    init {
        scope.launch { _state.update { it.copy(language = VoiceLanguages.selection(prefs.flow.first().voiceLanguage)) } }
        scope.launch { speech.finals.collect { t -> _state.update { it.copy(text = SpeechLogic.appendText(it.text, t).take(maxChars), interim = "") } } }
        scope.launch { speech.partial.collect { p -> _state.update { it.copy(interim = p) } } }
        scope.launch { speech.state.collect { s -> _state.update { it.copy(speechState = s, dictating = s != SpeechState.Idle) } } }
        scope.launch { speech.level.collect { l -> if (!_state.value.isRecording) _state.update { it.copy(level = l) } } }
        scope.launch { speech.issue.collect { i -> _state.update { it.copy(speechIssue = i) } } }
        scope.launch { recorder.state.collect { r -> _state.update { it.copy(recorder = r) } } }
        scope.launch { recorder.level.collect { l -> if (_state.value.isRecording) _state.update { it.copy(level = l) } } }
        scope.launch { recorder.elapsedMs.collect { e -> if (_state.value.isRecording || e > 0) _state.update { it.copy(elapsedMs = e) } } }
        scope.launch { recorder.events.collect(::onRecorderEvent) }
        scope.launch {
            monitor.isOnline.collect { o ->
                _state.update { it.copy(online = o) }
                if (o && _state.value.speechConfig == null) refreshSpeechConfig()
            }
        }
    }

    // ---------------------------------------------------------------- text

    fun setText(v: String) = _state.update { it.copy(text = v.take(maxChars)) }

    /** The text was used (or discarded): empty the box and forget where it came from. */
    fun reset() {
        discardAudio()
        _state.update { it.copy(text = "", interim = "", usedVoice = false, transcriptLanguage = null, detectedLanguage = null, transcribeNotice = null, recordingNotice = null) }
    }

    // ---------------------------------------------------------------- language, config & consent

    fun setLanguage(code: String) {
        if (_state.value.isActive || _state.value.transcribing) return
        val selection = VoiceLanguages.selection(code)
        _state.update { it.copy(language = selection) }
        scope.launch { prefs.setVoiceLanguage(selection) }
    }

    /** `GET /ai/speech/config` (online only). A failure, 404 included, behaves as "server transcription off". */
    fun refreshSpeechConfig() {
        if (!monitor.isOnline.value || configJob?.isActive == true) return
        configJob = scope.launch {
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
        if (!pendingAudio && VoicePlanner.onDeviceCapable(_state.value.language)) scope.launch { _events.send(VoiceInputEvent.StartCapture) }
    }

    fun allowConsent() {
        val s = _state.value
        val consent = s.speechConfig?.consent ?: return
        if (s.consentBusy) return
        _state.update { it.copy(consentBusy = true, consentError = null) }
        scope.launch {
            when (val r = ai.setSpeechConsent(true, consent.version)) {
                is AppResult.Success -> {
                    val pending = consentForPendingAudio
                    consentForPendingAudio = false
                    _state.update { it.copy(speechConfig = it.speechConfig?.copy(consent = r.value), consentDialog = false, consentBusy = false, serverBypassed = false, transcribeNotice = null) }
                    val kept = audio
                    if (pending && kept != null) transcribe(kept, _state.value.language) else _events.send(VoiceInputEvent.StartCapture)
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
        if (s.isActive || s.transcribing) return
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
            it.copy(usedVoice = true, interim = "", speechIssue = null, transcribeNotice = null, recordingNotice = null, elapsedMs = 0, hasAudio = false, detectedLanguage = null)
        }
        recorder.start()
    }

    private fun startDictation() {
        speech.clearIssue()
        _state.update { it.copy(usedVoice = true, interim = "", transcribeNotice = null, recordingNotice = null) }
        speech.start(_state.value.language, preferOffline = !monitor.isOnline.value)
    }

    /** "Dictate on this device instead" after a server failure (explicit language only). */
    fun dictateOnDevice() {
        if (!VoicePlanner.onDeviceCapable(_state.value.language)) return
        _state.update { it.copy(serverBypassed = true, transcribeNotice = null) }
        scope.launch { _events.send(VoiceInputEvent.StartCapture) }
    }

    fun pause() {
        if (recorder.state.value == RecorderState.Recording) recorder.pause() else speech.pause()
    }

    fun resumeCapture() {
        if (recorder.state.value == RecorderState.Paused) recorder.resume() else startCapture()
    }

    fun stopListening() = stopCapture(StopReason.User)

    /** ON_STOP / leaving the screen: the microphone cannot be used in the background. What was captured is kept. */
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
        _state.update { it.copy(transcribing = true, transcribeNotice = null) }
        transcribeJob = scope.launch {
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
                text = TranscribeLogic.merge(it.text, previous, text).take(maxChars),
                detectedLanguage = detected,
                transcriptLanguage = detected ?: r.language.takeIf { l -> l.isNotBlank() && l != VoiceLanguages.AUTO } ?: it.transcriptLanguage,
                transcribeNotice = null,
            )
        }
    }

    private fun onTranscribeFailed(error: ApiError) {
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

    /** Owner's `onCleared`. */
    fun release() {
        speech.release()
        recorder.release()
        audio = null
    }
}
