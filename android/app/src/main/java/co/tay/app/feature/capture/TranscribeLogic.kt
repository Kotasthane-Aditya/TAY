package co.tay.app.feature.capture

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.voice.SpeechLogic

/**
 * What to show when a server transcription fails (contract §5 error table). [canRetry] means "the audio is kept in
 * memory and the same request may work later"; [offerDictation] adds "Dictate on this device instead"; typing is always
 * offered. [consentRequired] opens the consent dialog instead of showing the message.
 */
data class TranscribeNotice(
    val message: String,
    val canRetry: Boolean,
    val offerDictation: Boolean = false,
    val consentRequired: Boolean = false,
    /** The monthly cap is spent: the server stays off for the rest of this session. */
    val quotaExceeded: Boolean = false,
)

object TranscribeLogic {
    /** [language] is the selected voice language (`auto` or a BCP-47 tag); on-device dictation is only offered for an explicit one. */
    fun noticeFor(error: ApiError, language: String): TranscribeNotice {
        val dictation = VoicePlanner.onDeviceCapable(language)
        return when {
            error.kind == ErrorKind.SpeechConsentRequired ->
                TranscribeNotice("Voice transcription needs your permission first.", canRetry = true, consentRequired = true)
            error.isSpeechQuotaExceeded ->
                TranscribeNotice(
                    "You've used this month's voice transcription allowance, so recordings can't be converted to text right now." +
                        if (dictation) " Dictate on this device or type instead." else " Type instead, or choose a language to dictate on this device.",
                    canRetry = false, offerDictation = dictation, quotaExceeded = true,
                )
            error.kind == ErrorKind.Validation && error.fields.containsKey("language") ->
                TranscribeNotice(
                    "This language can't be transcribed by the server. Pick English, हिन्दी or मराठी" + if (dictation) ", or dictate on this device." else ".",
                    canRetry = false, offerDictation = dictation,
                )
            error.kind == ErrorKind.Validation ->
                // Empty, too short, too long, corrupt, unsupported or no speech: the same audio will fail again, so no Retry.
                TranscribeNotice(
                    (error.fieldError("audio") ?: error.message).ifBlank { "We couldn't use that recording. Try again, or type instead." },
                    canRetry = false,
                )
            error.kind == ErrorKind.RateLimited ->
                TranscribeNotice("Too many requests right now. Wait a moment, then retry. Your recording is kept.", canRetry = true)
            error.kind == ErrorKind.Offline ->
                TranscribeNotice("You're offline. Your recording is kept in memory: retry when you're back online, or type instead.", canRetry = true, offerDictation = dictation)
            error.kind == ErrorKind.Network ->
                TranscribeNotice("Couldn't reach the server. Your recording is kept: retry, or type instead.", canRetry = true, offerDictation = dictation)
            error.kind == ErrorKind.AiUnavailable || error.kind == ErrorKind.ServiceUnavailable || error.kind == ErrorKind.Server || error.status >= 500 ->
                TranscribeNotice("Voice transcription is unavailable right now. Your recording is kept: retry, or type instead.", canRetry = true, offerDictation = dictation)
            error.kind == ErrorKind.Unauthenticated -> TranscribeNotice(error.message, canRetry = false)
            else -> TranscribeNotice(error.message, canRetry = true)
        }
    }

    /**
     * Puts a server transcript into the editable text. Appends to [existing]; when [previousChunk] (the text a previous
     * transcription of the same audio added) is still at the end it is replaced instead, so "Transcribe as मराठी" does
     * not duplicate the sentence.
     */
    fun merge(existing: String, previousChunk: String?, newChunk: String): String {
        val prev = previousChunk?.trim().orEmpty()
        val base = existing.trimEnd()
        val without = if (prev.isNotEmpty() && base.endsWith(prev)) base.removeSuffix(prev).trimEnd() else existing
        return SpeechLogic.appendText(without, newChunk)
    }

    /** "00:12 / 02:00" for the recording timer. */
    fun clockWithLimit(ms: Long, maxMs: Long) = "${SpeechLogic.clock(ms)} / ${SpeechLogic.clock(maxMs)}"

    fun stopNotice(reason: co.tay.app.core.voice.StopReason): String? = when (reason) {
        co.tay.app.core.voice.StopReason.TimeLimit -> "Recording stopped at the 2-minute limit. We kept everything recorded."
        co.tay.app.core.voice.StopReason.Interrupted -> "Recording was interrupted (a call or another app used the microphone). We kept what was recorded."
        co.tay.app.core.voice.StopReason.Lifecycle -> "Recording ended because the app was in the background. We kept what was recorded."
        co.tay.app.core.voice.StopReason.User -> null
    }
}
