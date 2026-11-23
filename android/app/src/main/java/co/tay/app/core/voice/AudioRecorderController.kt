package co.tay.app.core.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class RecorderState { Idle, Recording, Paused }

sealed interface RecorderEvent {
    /** A recording ended. [audio] holds whatever was captured; check [quality] before uploading it. */
    data class Finished(val audio: RecordedAudio, val reason: StopReason, val quality: RecordingQuality) : RecorderEvent
    /** Nothing usable was captured (permission, microphone busy, hardware error). Audio recorded before the failure arrives in a [Finished]. */
    data class Failed(val failure: SpeechFailure, val message: String) : RecorderEvent
}

/** What a ViewModel needs from the recorder, so tests can fake it. */
interface AudioRecorder {
    val state: StateFlow<RecorderState>
    /** Microphone level 0..1 for [AudioVisualizer]. */
    val level: StateFlow<Float>
    /** Length of the current recording (paused time excluded). */
    val elapsedMs: StateFlow<Long>
    val events: SharedFlow<RecorderEvent>
    /** Call only after RECORD_AUDIO was granted. */
    fun start()
    fun pause()
    fun resume()
    /** Ends the recording and keeps what was captured (delivered through [events]). */
    fun stop(reason: StopReason = StopReason.User)
    /** Frees the microphone without delivering anything. Call from `ViewModel.onCleared`. */
    fun release()
}

/**
 * Records 16 kHz mono 16-bit PCM from the microphone into memory and hands it over as WAV (see [PcmRecording]).
 * Everything except the read loop runs on the main thread; the loop runs on [io] and is the only place that touches
 * the `AudioRecord` (so pause/resume/stop are just flags it honours between 100 ms reads).
 *
 * Ends by itself at 120 s (`StopReason.TimeLimit`) and when another app or a phone call takes audio focus
 * (`StopReason.Interrupted`); in both cases the audio recorded so far is kept.
 */
class AudioRecorderController(
    context: Context,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) : AudioRecorder {
    private val appContext = context.applicationContext
    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + io)

    private val _state = MutableStateFlow(RecorderState.Idle)
    private val _level = MutableStateFlow(0f)
    private val _elapsed = MutableStateFlow(0L)
    private val _events = MutableSharedFlow<RecorderEvent>(extraBufferCapacity = 8, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    override val state: StateFlow<RecorderState> = _state.asStateFlow()
    override val level: StateFlow<Float> = _level.asStateFlow()
    override val elapsedMs: StateFlow<Long> = _elapsed.asStateFlow()
    override val events: SharedFlow<RecorderEvent> = _events.asSharedFlow()

    @Volatile private var released = false
    @Volatile private var stopRequested = false
    @Volatile private var paused = false
    @Volatile private var stopReason = StopReason.User
    private var focusRequest: AudioFocusRequest? = null

    private val audioManager get() = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    override fun start() = onMain {
        if (released || _state.value != RecorderState.Idle) return@onMain
        if (ContextCompat.checkSelfPermission(appContext, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            _events.tryEmit(RecorderEvent.Failed(SpeechFailure.PermissionDenied, "Microphone access is needed to record. Allow it in Settings, or type your tasks instead."))
            return@onMain
        }
        val opened = openRecord()
        if (opened == null) {
            _events.tryEmit(RecorderEvent.Failed(SpeechFailure.AudioUnavailable, "Couldn't use the microphone. Another app may be using it."))
            return@onMain
        }
        stopRequested = false; paused = false; stopReason = StopReason.User
        _elapsed.value = 0; _level.value = 0f
        _state.value = RecorderState.Recording
        requestFocus()
        val (record, rate) = opened
        scope.launch { readLoop(record, PcmRecording(rate)) }
    }

    override fun pause() = onMain { if (_state.value == RecorderState.Recording) { paused = true; _state.value = RecorderState.Paused; _level.value = 0f } }

    override fun resume() = onMain { if (_state.value == RecorderState.Paused) { paused = false; _state.value = RecorderState.Recording } }

    override fun stop(reason: StopReason) = onMain {
        if (_state.value == RecorderState.Idle) return@onMain
        stopReason = reason
        stopRequested = true
        paused = false
    }

    override fun release() = onMain {
        if (released) return@onMain
        released = true
        stopRequested = true
        abandonFocus()
        scope.cancel() // the loop's finally block releases the AudioRecord
        _state.value = RecorderState.Idle
        _level.value = 0f
    }

    // ---------------------------------------------------------------- internals

    @Suppress("MissingPermission")
    private fun openRecord(): Pair<AudioRecord, Int>? {
        for (rate in intArrayOf(WavFormat.SAMPLE_RATE, 44_100, 48_000)) {
            val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) continue
            val bytes = maxOf(min * 2, rate / 10 * 2 * 4)
            val r = try {
                AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, bytes)
            } catch (e: SecurityException) { return null } catch (e: Exception) { continue }
            if (r.state == AudioRecord.STATE_INITIALIZED) return r to rate
            runCatching { r.release() }
        }
        return null
    }

    private suspend fun readLoop(ar: AudioRecord, rec: PcmRecording) {
        val buf = ShortArray(rec.sampleRate / 10)
        var level = 0f
        var reason = StopReason.User
        var failure: RecorderEvent.Failed? = null
        try {
            ar.startRecording()
            if (ar.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
                failure = RecorderEvent.Failed(SpeechFailure.AudioUnavailable, "Couldn't use the microphone. Another app may be using it.")
            }
            while (failure == null && scope.isActive && !stopRequested) {
                if (paused) {
                    runCatching { ar.stop() }
                    while (paused && !stopRequested && scope.isActive) delay(40)
                    if (stopRequested || !scope.isActive) break
                    ar.startRecording()
                    continue
                }
                val n = ar.read(buf, 0, buf.size)
                if (n < 0) {
                    failure = RecorderEvent.Failed(SpeechFailure.AudioUnavailable, "The microphone stopped working. What was recorded has been kept.")
                    break
                }
                if (n > 0) {
                    level = AudioLevel.level(buf, n, level)
                    rec.append(buf, n)
                    _level.value = level
                    _elapsed.value = rec.durationMs
                    if (rec.isFull) { reason = StopReason.TimeLimit; break }
                }
            }
        } catch (e: SecurityException) {
            failure = RecorderEvent.Failed(SpeechFailure.PermissionDenied, "Microphone access was turned off. Allow it in Settings, or type your tasks instead.")
        } catch (e: IllegalStateException) {
            failure = RecorderEvent.Failed(SpeechFailure.AudioUnavailable, "Couldn't use the microphone. Another app may be using it.")
        } finally {
            runCatching { ar.stop() }
            runCatching { ar.release() }
        }
        if (released) return
        if (reason != StopReason.TimeLimit) reason = stopReason
        val wav = rec.toWav()
        val audio = RecordedAudio(wav, rec.durationMs)
        val quality = RecordingAssessment.assess(rec.durationMs, rec.isDigitalSilence)
        main.post {
            abandonFocus()
            _state.value = RecorderState.Idle
            _level.value = 0f
            if (!released) {
                // Audio captured before a failure is still handed over, then the failure is reported.
                if (failure == null || rec.sampleCount > 0) _events.tryEmit(RecorderEvent.Finished(audio, reason, quality))
                failure?.let { _events.tryEmit(it) }
            }
        }
    }

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        // A phone call, alarm or another recorder took over: end the recording and keep the audio.
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (_state.value != RecorderState.Idle) { stopReason = StopReason.Interrupted; stopRequested = true; paused = false }
        }
    }

    private fun requestFocus() {
        val am = audioManager ?: return
        val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setOnAudioFocusChangeListener(focusListener, main)
            .build()
        focusRequest = req
        // Denial is not fatal: a call in progress yields digital silence, which the quality check reports.
        runCatching { am.requestAudioFocus(req) }
    }

    private fun abandonFocus() {
        val req = focusRequest ?: return
        focusRequest = null
        runCatching { audioManager?.abandonAudioFocusRequest(req) }
    }

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }
}
