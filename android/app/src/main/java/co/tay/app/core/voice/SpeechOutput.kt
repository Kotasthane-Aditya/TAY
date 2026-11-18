package co.tay.app.core.voice

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.Locale

/**
 * Optional read-aloud over [TextToSpeech]. The engine is created lazily on the first [speak] and must be released with
 * [release] (ViewModel `onCleared`). Thread-safe: callbacks arrive on binder threads and only touch StateFlows.
 */
class SpeechOutput(context: Context) {
    private val appContext = context.applicationContext
    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private var queued: Pair<String, String?>? = null

    private val _speaking = MutableStateFlow(false)
    private val _notice = MutableStateFlow<String?>(null)
    val speaking: StateFlow<Boolean> = _speaking.asStateFlow()
    /** Non-fatal problems (missing voice data, engine unavailable) for a snackbar or inline note. */
    val notice: StateFlow<String?> = _notice.asStateFlow()

    fun speak(text: String, languageTag: String? = null) {
        if (text.isBlank()) return
        if (failed) { _notice.value = "Read aloud isn't available on this device."; return }
        val engine = tts
        if (engine == null) {
            queued = text to languageTag
            tts = TextToSpeech(appContext) { status ->
                if (status == TextToSpeech.SUCCESS) { ready = true; queued?.let { (t, l) -> queued = null; speakNow(t, l) } }
                else { failed = true; queued = null; _speaking.value = false; _notice.value = "Read aloud isn't available on this device." }
            }
        } else if (ready) speakNow(text, languageTag) else queued = text to languageTag
    }

    fun stop() {
        queued = null
        runCatching { tts?.stop() }
        _speaking.value = false
    }

    fun clearNotice() { _notice.value = null }

    fun release() {
        queued = null
        val engine = tts
        tts = null
        ready = false
        _speaking.value = false
        runCatching { engine?.stop() }
        runCatching { engine?.shutdown() }
    }

    private fun speakNow(text: String, languageTag: String?) {
        val engine = tts ?: return
        if (languageTag != null) {
            val result = engine.setLanguage(Locale.forLanguageTag(languageTag))
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                engine.setLanguage(Locale.getDefault())
                _notice.value = "A voice for that language isn't installed, so it is read in your device language."
            }
        }
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) { _speaking.value = true }
            override fun onDone(utteranceId: String?) { if (utteranceId?.endsWith(LAST_SUFFIX) == true) _speaking.value = false }
            @Deprecated("Deprecated in Java") override fun onError(utteranceId: String?) { _speaking.value = false }
            override fun onError(utteranceId: String?, errorCode: Int) { _speaking.value = false }
            override fun onStop(utteranceId: String?, interrupted: Boolean) { _speaking.value = false }
        })
        val chunks = chunkForSpeech(text, (TextToSpeech.getMaxSpeechInputLength() - 100).coerceAtLeast(500))
        chunks.forEachIndexed { i, chunk ->
            val id = "tay-$i" + if (i == chunks.lastIndex) LAST_SUFFIX else ""
            engine.speak(chunk, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, Bundle(), id)
        }
    }

    companion object {
        private const val LAST_SUFFIX = "-last"

        /** Splits on sentence ends so every chunk stays under the engine's input limit. */
        fun chunkForSpeech(text: String, max: Int): List<String> {
            val clean = text.trim()
            if (clean.length <= max) return listOf(clean)
            val out = mutableListOf<String>()
            var current = StringBuilder()
            for (sentence in clean.split(Regex("(?<=[.!?])\\s+"))) {
                var s = sentence
                while (s.length > max) { // a single run-on sentence: hard split on a space
                    val cut = s.lastIndexOf(' ', max).takeIf { it > 0 } ?: max
                    if (current.isNotEmpty()) { out += current.toString(); current = StringBuilder() }
                    out += s.substring(0, cut).trim()
                    s = s.substring(cut).trim()
                }
                if (current.length + s.length + 1 > max && current.isNotEmpty()) { out += current.toString(); current = StringBuilder() }
                if (current.isNotEmpty()) current.append(' ')
                current.append(s)
            }
            if (current.isNotEmpty()) out += current.toString()
            return out.filter { it.isNotBlank() }
        }
    }
}
