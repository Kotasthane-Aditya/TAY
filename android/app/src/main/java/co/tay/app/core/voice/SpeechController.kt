package co.tay.app.core.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/** Hilt entry point: ViewModels inject this and create their own controller / TTS, then release them in `onCleared`. */
@Singleton
class VoiceFactory @Inject constructor(@dagger.hilt.android.qualifiers.ApplicationContext private val context: Context) {
    fun speechController(): SpeechController = SpeechController(context)
    fun speechOutput(): SpeechOutput = SpeechOutput(context)
    /** In-memory WAV recorder for server transcription. Release it in `onCleared`. */
    fun audioRecorder(): AudioRecorder = AudioRecorderController(context)
    fun recognitionAvailable(): Boolean = SpeechRecognizer.isRecognitionAvailable(context)
}

/**
 * Continuous on-device dictation over `android.speech.SpeechRecognizer` (the server has no speech-to-text).
 *
 * `SpeechRecognizer` only supports one utterance per session, so the controller keeps restarting sessions while the user
 * wants to listen (see [SpeechLogic]). Everything touching the recognizer runs on the main thread: public methods may
 * be called from any thread and are marshalled. Call [release] from `ViewModel.onCleared` (and [stop] on `ON_STOP`).
 */
class SpeechController(context: Context) {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())

    private val model = MutableStateFlow(SpeechModel())
    private val _level = MutableStateFlow(0f)
    private val _finals = MutableSharedFlow<String>(extraBufferCapacity = 32, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val _transcript = MutableStateFlow("")

    private var recognizer: SpeechRecognizer? = null
    private var released = false
    private var language = "en-IN"

    private val _state = MutableStateFlow(SpeechState.Idle)
    private val _partial = MutableStateFlow("")
    private val _issue = MutableStateFlow<SpeechIssue?>(null)

    val state: StateFlow<SpeechState> = _state.asStateFlow()
    /** Interim text of the sentence being spoken. */
    val partial: StateFlow<String> = _partial.asStateFlow()
    val issue: StateFlow<SpeechIssue?> = _issue.asStateFlow()
    /** Microphone level 0..1 for the visualizer (0 while not listening). */
    val level: StateFlow<Float> = _level.asStateFlow()
    /** Every finalized phrase, once. Append these to your editable transcript. */
    val finals: SharedFlow<String> = _finals.asSharedFlow()
    /** All finalized phrases since the last [clearTranscript], joined with spaces. */
    val transcript: StateFlow<String> = _transcript.asStateFlow()

    val isAvailable: Boolean get() = SpeechRecognizer.isRecognitionAvailable(appContext)

    /** [languageTag] is a BCP-47 tag such as `hi-IN`. Set [preferOffline] when the device has no connection. */
    fun start(languageTag: String, preferOffline: Boolean) = onMain {
        if (released) return@onMain
        language = languageTag
        if (!isAvailable) { dispatch(SpeechEvent.ServiceMissing); return@onMain }
        dispatch(SpeechEvent.Start(preferOffline))
    }

    /** Ends dictation; what was just said is still delivered through [finals]. */
    fun stop() = onMain { if (!released) dispatch(SpeechEvent.Stop) }

    fun pause() = onMain { if (!released) dispatch(SpeechEvent.Pause) }

    fun clearIssue() = onMain { if (!released) dispatch(SpeechEvent.ClearIssue) }

    fun clearTranscript() { _transcript.value = "" }

    /** Reports a missing RECORD_AUDIO permission (the UI asks for it before calling [start]). */
    fun permissionMissing() = onMain { if (!released) dispatch(SpeechEvent.PermissionMissing) }

    fun release() = onMain {
        if (released) return@onMain
        released = true
        main.removeCallbacksAndMessages(null)
        destroyRecognizer()
        model.value = SpeechModel()
        _state.value = SpeechState.Idle
        _partial.value = ""
        _level.value = 0f
    }

    // ---------------------------------------------------------------- internals

    private fun dispatch(event: SpeechEvent) {
        val (next, effects) = SpeechLogic.reduce(model.value, event)
        model.value = next
        _state.value = next.state
        _partial.value = next.partial
        _issue.value = next.issue
        if (next.state != SpeechState.Listening || !next.sessionActive) _level.value = 0f
        effects.forEach(::perform)
    }

    private fun perform(effect: SpeechEffect) {
        when (effect) {
            is SpeechEffect.StartSession -> startSession(effect.preferOffline)
            SpeechEffect.StopSession -> runCatching { recognizer?.stopListening() }
            SpeechEffect.CancelSession -> destroyRecognizer()
            is SpeechEffect.ScheduleRestart -> {
                main.removeCallbacks(restart)
                main.postDelayed(restart, effect.delayMs)
            }
            is SpeechEffect.ScheduleFlush -> {
                main.removeCallbacks(flush)
                main.postDelayed(flush, effect.delayMs)
            }
            is SpeechEffect.EmitFinal -> {
                _transcript.value = SpeechLogic.appendText(_transcript.value, effect.text)
                _finals.tryEmit(effect.text)
            }
        }
    }

    private val restart = Runnable { if (!released) dispatch(SpeechEvent.RestartDue) }
    private val flush = Runnable { if (!released) dispatch(SpeechEvent.FlushTimeout) }

    private fun startSession(preferOffline: Boolean) {
        destroyRecognizer()
        try {
            val r = SpeechRecognizer.createSpeechRecognizer(appContext)
            r.setRecognitionListener(listener)
            recognizer = r
            r.startListening(recognizerIntent(preferOffline))
        } catch (e: SecurityException) {
            dispatch(SpeechEvent.PermissionMissing)
        } catch (e: Exception) {
            dispatch(SpeechEvent.Error(SpeechErrors.CLIENT))
        }
    }

    private fun recognizerIntent(preferOffline: Boolean) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, appContext.packageName)
        // Long pauses are normal while someone thinks about the next task.
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
        if (preferOffline) putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
    }

    private fun destroyRecognizer() {
        val r = recognizer ?: return
        recognizer = null
        runCatching { r.setRecognitionListener(null) }
        runCatching { r.cancel() }
        runCatching { r.destroy() }
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
        override fun onRmsChanged(rmsdB: Float) {
            if (model.value.state == SpeechState.Listening) _level.value = SpeechLogic.smoothRms(rmsdB, _level.value)
        }
        override fun onPartialResults(partialResults: Bundle?) = dispatch(SpeechEvent.Partial(firstResult(partialResults)))
        override fun onResults(results: Bundle?) = dispatch(SpeechEvent.Final(firstResult(results)))
        override fun onError(error: Int) = dispatch(SpeechEvent.Error(error))
    }

    private fun firstResult(bundle: Bundle?): String =
        bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }
}
