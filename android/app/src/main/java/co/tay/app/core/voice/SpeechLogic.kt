package co.tay.app.core.voice

/**
 * Pure state machine behind [SpeechController]. Android's `SpeechRecognizer` is not continuous: every session ends after
 * a pause, with a result or an error. Dictation therefore works by restarting sessions while the user still wants to
 * listen. All decisions (restart, give up, fall back to typing) live here as a reducer so they can be unit tested
 * without Android; the controller only performs the returned [SpeechEffect]s.
 */
enum class SpeechState { Idle, Listening, Paused }

enum class SpeechFailure { PermissionDenied, ServiceUnavailable, Network, LanguageUnsupported, AudioUnavailable, Busy, NoSpeech, Other }

/** [fallbackToTyping] tells the UI to offer the typing mode: dictation cannot work until the user changes something. */
data class SpeechIssue(val failure: SpeechFailure, val message: String, val fallbackToTyping: Boolean = true)

/** `android.speech.SpeechRecognizer.ERROR_*` values (copied so the logic runs on a plain JVM). */
object SpeechErrors {
    const val NETWORK_TIMEOUT = 1
    const val NETWORK = 2
    const val AUDIO = 3
    const val SERVER = 4
    const val CLIENT = 5
    const val SPEECH_TIMEOUT = 6
    const val NO_MATCH = 7
    const val RECOGNIZER_BUSY = 8
    const val INSUFFICIENT_PERMISSIONS = 9
    const val TOO_MANY_REQUESTS = 10
    const val SERVER_DISCONNECTED = 11
    const val LANGUAGE_NOT_SUPPORTED = 12
    const val LANGUAGE_UNAVAILABLE = 13
}

data class SpeechModel(
    val state: SpeechState = SpeechState.Idle,
    /** Interim text of the running session (not yet final). */
    val partial: String = "",
    /** True from startListening until the session reports a result or an error. */
    val sessionActive: Boolean = false,
    val preferOffline: Boolean = false,
    val silentRestarts: Int = 0,
    val busyRetries: Int = 0,
    val clientRetries: Int = 0,
    val issue: SpeechIssue? = null,
)

sealed interface SpeechEvent {
    data class Start(val preferOffline: Boolean) : SpeechEvent
    data object Stop : SpeechEvent
    data object Pause : SpeechEvent
    data class Partial(val text: String) : SpeechEvent
    /** `onResults`; [text] is empty when the session returned nothing. */
    data class Final(val text: String) : SpeechEvent
    data class Error(val code: Int) : SpeechEvent
    data object RestartDue : SpeechEvent
    /** The grace period after a stop request elapsed without the engine answering. */
    data object FlushTimeout : SpeechEvent
    data object ServiceMissing : SpeechEvent
    data object PermissionMissing : SpeechEvent
    data object ClearIssue : SpeechEvent
}

sealed interface SpeechEffect {
    data class StartSession(val preferOffline: Boolean) : SpeechEffect
    /** Graceful stop: the engine still delivers what it heard. */
    data object StopSession : SpeechEffect
    /** Hard cancel / destroy the recognizer. */
    data object CancelSession : SpeechEffect
    data class ScheduleRestart(val delayMs: Long) : SpeechEffect
    data class ScheduleFlush(val delayMs: Long) : SpeechEffect
    data class EmitFinal(val text: String) : SpeechEffect
}

object SpeechLogic {
    const val RESTART_DELAY_MS = 150L
    const val FLUSH_GRACE_MS = 1500L
    /** Consecutive empty sessions (≈5-10 s each) before dictation stops by itself to save battery. */
    const val MAX_SILENT_RESTARTS = 8
    const val MAX_BUSY_RETRIES = 3
    const val MAX_CLIENT_RETRIES = 2

    fun reduce(m: SpeechModel, e: SpeechEvent): Pair<SpeechModel, List<SpeechEffect>> = when (e) {
        is SpeechEvent.Start -> start(m, e.preferOffline)
        SpeechEvent.Stop -> stop(m, SpeechState.Idle)
        SpeechEvent.Pause -> stop(m, SpeechState.Paused)
        is SpeechEvent.Partial -> {
            if (!m.sessionActive) m to emptyList()
            else m.copy(partial = e.text, silentRestarts = if (e.text.isNotBlank()) 0 else m.silentRestarts) to emptyList()
        }
        is SpeechEvent.Final -> onFinal(m, e.text.trim())
        is SpeechEvent.Error -> onError(m, e.code)
        SpeechEvent.RestartDue ->
            if (m.state == SpeechState.Listening && !m.sessionActive) m.copy(sessionActive = true) to listOf(SpeechEffect.StartSession(m.preferOffline))
            else m to emptyList()
        SpeechEvent.FlushTimeout ->
            if (m.state != SpeechState.Listening && m.sessionActive) finishSession(m) to (commit(m.partial) + SpeechEffect.CancelSession)
            else m to emptyList()
        SpeechEvent.ServiceMissing -> fatal(
            m, SpeechIssue(SpeechFailure.ServiceUnavailable, "Speech recognition isn't available on this device. Type your tasks instead."),
        )
        SpeechEvent.PermissionMissing -> fatal(
            m, SpeechIssue(SpeechFailure.PermissionDenied, "Microphone access is needed to dictate. Allow it in Settings, or type your tasks instead."),
        )
        SpeechEvent.ClearIssue -> m.copy(issue = null) to emptyList()
    }

    private fun commit(text: String): List<SpeechEffect> = text.trim().takeIf { it.isNotEmpty() }?.let { listOf(SpeechEffect.EmitFinal(it)) } ?: emptyList()

    private fun finishSession(m: SpeechModel) = m.copy(partial = "", sessionActive = false)

    private fun start(m: SpeechModel, preferOffline: Boolean): Pair<SpeechModel, List<SpeechEffect>> {
        if (m.state == SpeechState.Listening) return m to emptyList()
        // A previous stop may still be waiting for its result: keep what was heard instead of dropping it.
        val carried = if (m.sessionActive) commit(m.partial) else emptyList()
        val next = SpeechModel(state = SpeechState.Listening, sessionActive = true, preferOffline = preferOffline)
        return next to (carried + SpeechEffect.StartSession(preferOffline))
    }

    private fun stop(m: SpeechModel, target: SpeechState): Pair<SpeechModel, List<SpeechEffect>> {
        if (m.state == SpeechState.Idle && target == SpeechState.Idle && !m.sessionActive) return m.copy(issue = null) to emptyList()
        if (m.state != SpeechState.Listening) return m.copy(state = target) to emptyList()
        val effects = if (m.sessionActive) listOf(SpeechEffect.StopSession, SpeechEffect.ScheduleFlush(SpeechLogic.FLUSH_GRACE_MS)) else emptyList()
        return m.copy(state = target) to effects
    }

    private fun onFinal(m: SpeechModel, text: String): Pair<SpeechModel, List<SpeechEffect>> {
        val ended = finishSession(m)
        val emit = commit(text)
        return if (m.state == SpeechState.Listening) {
            val silent = if (text.isEmpty()) m.silentRestarts + 1 else 0
            if (silent > MAX_SILENT_RESTARTS) giveUpSilently(ended, emit)
            else ended.copy(silentRestarts = silent, busyRetries = 0, clientRetries = 0) to (emit + SpeechEffect.ScheduleRestart(RESTART_DELAY_MS))
        } else ended to emit
    }

    private fun giveUpSilently(m: SpeechModel, emit: List<SpeechEffect>) = m.copy(
        state = SpeechState.Idle,
        issue = SpeechIssue(SpeechFailure.NoSpeech, "We didn't hear anything, so dictation stopped. Tap the mic to start again.", fallbackToTyping = false),
    ) to emit

    private fun fatal(m: SpeechModel, issue: SpeechIssue, extra: List<SpeechEffect> = emptyList()): Pair<SpeechModel, List<SpeechEffect>> =
        m.copy(state = SpeechState.Idle, sessionActive = false, partial = "", issue = issue) to (extra + SpeechEffect.CancelSession)

    private fun onError(m: SpeechModel, code: Int): Pair<SpeechModel, List<SpeechEffect>> {
        val listening = m.state == SpeechState.Listening
        val pending = commit(m.partial)
        // After a stop request the engine often answers with NO_MATCH/CLIENT: only keep what was heard.
        if (!listening) return finishSession(m) to pending
        return when (code) {
            SpeechErrors.NO_MATCH, SpeechErrors.SPEECH_TIMEOUT -> {
                val silent = m.silentRestarts + 1
                val ended = finishSession(m)
                if (silent > MAX_SILENT_RESTARTS) giveUpSilently(ended, pending)
                else ended.copy(silentRestarts = if (pending.isEmpty()) silent else 0) to (pending + SpeechEffect.ScheduleRestart(RESTART_DELAY_MS))
            }
            SpeechErrors.RECOGNIZER_BUSY -> {
                val tries = m.busyRetries + 1
                if (tries > MAX_BUSY_RETRIES) fatal(m, SpeechIssue(SpeechFailure.Busy, "The speech service is busy. Try again in a moment.", fallbackToTyping = false), pending)
                else finishSession(m).copy(busyRetries = tries) to (pending + listOf(SpeechEffect.CancelSession, SpeechEffect.ScheduleRestart(600L * tries)))
            }
            SpeechErrors.TOO_MANY_REQUESTS ->
                fatal(m, SpeechIssue(SpeechFailure.Busy, "The speech service is rate limited right now. Wait a moment and try again.", fallbackToTyping = false), pending)
            SpeechErrors.INSUFFICIENT_PERMISSIONS ->
                fatal(m, SpeechIssue(SpeechFailure.PermissionDenied, "Microphone access is needed to dictate. Allow it in Settings, or type your tasks instead."), pending)
            SpeechErrors.NETWORK, SpeechErrors.NETWORK_TIMEOUT, SpeechErrors.SERVER ->
                if (!m.preferOffline) finishSession(m).copy(preferOffline = true) to (pending + listOf(SpeechEffect.CancelSession, SpeechEffect.ScheduleRestart(RESTART_DELAY_MS)))
                else fatal(m, SpeechIssue(SpeechFailure.Network, "Speech recognition needs an internet connection or an offline language pack for this language. Type your tasks instead."), pending)
            SpeechErrors.AUDIO ->
                fatal(m, SpeechIssue(SpeechFailure.AudioUnavailable, "Couldn't use the microphone. Another app may be using it."), pending)
            SpeechErrors.CLIENT, SpeechErrors.SERVER_DISCONNECTED -> {
                val tries = m.clientRetries + 1
                if (tries > MAX_CLIENT_RETRIES) fatal(m, SpeechIssue(SpeechFailure.Other, "Speech recognition stopped unexpectedly. Tap the mic to try again.", fallbackToTyping = false), pending)
                else finishSession(m).copy(clientRetries = tries) to (pending + listOf(SpeechEffect.CancelSession, SpeechEffect.ScheduleRestart(400L)))
            }
            SpeechErrors.LANGUAGE_NOT_SUPPORTED, SpeechErrors.LANGUAGE_UNAVAILABLE ->
                fatal(m, SpeechIssue(SpeechFailure.LanguageUnsupported, "This language isn't available for speech recognition on this device. Pick another language or type instead."), pending)
            else -> fatal(m, SpeechIssue(SpeechFailure.Other, "Speech recognition error ($code). Tap the mic to try again.", fallbackToTyping = false), pending)
        }
    }

    // ---- helpers shared with the UI ----

    /**
     * Maps the recognizer's RMS (dB, roughly -2..10) to 0..1 with a fast attack and a slow decay, so the bars rise
     * quickly with the voice and fall smoothly.
     */
    fun smoothRms(rmsDb: Float, previous: Float): Float {
        val target = ((rmsDb + 2f) / 12f).coerceIn(0f, 1f)
        val k = if (target > previous) 0.6f else 0.25f
        return (previous + (target - previous) * k).coerceIn(0f, 1f)
    }

    /** Appends dictated [addition] to [existing] with a single separating space. */
    fun appendText(existing: String, addition: String): String {
        val add = addition.trim()
        if (add.isEmpty()) return existing
        val base = existing.trimEnd()
        return if (base.isEmpty()) add else "$base $add"
    }

    /** `mm:ss` for the dictation timer. */
    fun clock(ms: Long): String {
        val s = (ms / 1000).coerceAtLeast(0)
        return "%02d:%02d".format(s / 60, s % 60)
    }
}
