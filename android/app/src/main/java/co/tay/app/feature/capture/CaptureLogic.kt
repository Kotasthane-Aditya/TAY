package co.tay.app.feature.capture

import co.tay.app.core.network.TayJson
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.DraftStatus
import co.tay.app.data.remote.dto.ExtractResponse
import kotlinx.serialization.json.Json

/**
 * One entry of the voice-language selector. [serverCapable] languages can be transcribed by the server (contract §1);
 * the others are on-device dictation only and the UI says so.
 */
data class VoiceLanguage(val code: String, val label: String, val serverCapable: Boolean = false) {
    val isAuto: Boolean get() = code == VoiceLanguages.AUTO
}

object VoiceLanguages {
    const val AUTO = "auto"
    const val DEFAULT_PREFERENCE = AUTO
    const val FALLBACK = "en-IN"

    /** Server-capable first (Auto, English, Hindi, Marathi, English US), then the "On this device only" group. */
    val all = listOf(
        VoiceLanguage(AUTO, "Auto-detect", serverCapable = true),
        VoiceLanguage("en-IN", "English (India)", serverCapable = true),
        VoiceLanguage("hi-IN", "हिन्दी (Hindi)", serverCapable = true),
        VoiceLanguage("mr-IN", "मराठी (Marathi)", serverCapable = true),
        VoiceLanguage("en-US", "English (US)", serverCapable = true),
        VoiceLanguage("gu-IN", "ગુજરાતી (Gujarati)"),
        VoiceLanguage("ta-IN", "தமிழ் (Tamil)"),
        VoiceLanguage("te-IN", "తెలుగు (Telugu)"),
        VoiceLanguage("bn-IN", "বাংলা (Bengali)"),
        VoiceLanguage("es-ES", "Español"),
        VoiceLanguage("fr-FR", "Français"),
    )

    /** Concrete languages only (no Auto): what a profile / onboarding "preferred language" can be. */
    val concrete: List<VoiceLanguage> = all.filterNot { it.isAuto }

    const val ON_DEVICE_ONLY_HINT = "On this device only"

    fun label(code: String): String = all.firstOrNull { it.code == code }?.label ?: code

    fun isServerCapable(code: String): Boolean = all.firstOrNull { it.code == code }?.serverCapable ?: false

    /** Short label for "Transcribe as …" buttons and the detected-language chip. */
    fun shortLabel(code: String): String = when (code) {
        "mr-IN" -> "मराठी"
        "hi-IN" -> "हिन्दी"
        "en-IN", "en-US" -> "English"
        AUTO -> "Auto-detect"
        else -> label(code)
    }

    /**
     * The value shown by the voice-language selector for a saved preference. A missing, blank or unknown value is
     * [AUTO] (the migration for installs that predate the selector): never silently English or the profile language.
     */
    fun selection(saved: String?): String = saved?.takeIf { c -> all.any { it.code == c } } ?: DEFAULT_PREFERENCE

    /**
     * A concrete BCP-47 language for places that cannot take `auto` (on-device dictation fallbacks and extraction
     * defaults): saved choice → profile language → English (India). Not used by the selector.
     */
    fun resolve(saved: String?, profile: String?): String =
        listOfNotNull(saved, profile).firstOrNull { c -> c != AUTO && concrete.any { it.code == c } } ?: FALLBACK

    /**
     * Language sent to extraction (contract §1): detected ?? selected (unless auto) ?? profile ?? English (India).
     * The server maps a literal `auto` to the profile language, but we always send a concrete code.
     */
    fun extractionLanguage(detected: String?, selected: String?, profile: String?): String =
        detected?.takeIf { it.isNotBlank() && it != AUTO }
            ?: selected?.takeIf { it.isNotBlank() && it != AUTO }
            ?: profile?.takeIf { it.isNotBlank() && it != AUTO }
            ?: FALLBACK
}

enum class CaptureSource(val wire: String) { Voice("voice"), Text("text");
    companion object { fun of(wire: String) = if (wire == "voice") Voice else Text }
}

/** Everything the review screen needs: the server's extraction plus the capture it came from. */
data class ReviewPayload(
    val extraction: ExtractResponse,
    val transcript: String,
    val language: String,
    val source: CaptureSource,
    /** Set when it came from an offline [DraftEntity]; the draft is deleted once the review is saved. */
    val draftId: String? = null,
    /** ISO time of the original capture (offline drafts only), for the "Captured offline on …" banner. */
    val capturedAt: String? = null,
) {
    val taskCount: Int get() = extraction.candidates.size
    val expenseCount: Int get() = extraction.expenses.size
    /** Birthdays and anniversaries heard in the text (older servers send none). */
    val celebrationCount: Int get() = extraction.celebrations.size
}

/** A draft as listed on the capture and sync screens. */
data class DraftSummary(
    val id: String,
    val transcript: String,
    val source: CaptureSource,
    val createdAt: String,
    val status: String,
    val tasks: Int,
    val expenses: Int,
    val error: String?,
    val celebrations: Int = 0,
) {
    val readyForReview: Boolean get() = status == DraftStatus.READY
    val awaiting: Boolean get() = status == DraftStatus.AWAITING
    val failed: Boolean get() = status == DraftStatus.FAILED
}

object CaptureDrafts {
    /** Decodes the stored extraction of a draft; null when it has none or the JSON is unreadable. */
    fun extraction(draft: DraftEntity, json: Json = TayJson): ExtractResponse? =
        draft.extractionJson?.let { runCatching { json.decodeFromString<ExtractResponse>(it) }.getOrNull() }

    /** A draft that is ready for review becomes a [ReviewPayload]; anything else (still waiting, failed, corrupt) is null. */
    fun toPayload(draft: DraftEntity, json: Json = TayJson): ReviewPayload? {
        if (draft.status != DraftStatus.READY) return null
        val extraction = extraction(draft, json) ?: return null
        return ReviewPayload(extraction, draft.transcript, draft.language, CaptureSource.of(draft.source), draft.id, draft.createdAt)
    }

    fun summary(draft: DraftEntity, json: Json = TayJson): DraftSummary {
        val e = extraction(draft, json)
        return DraftSummary(draft.id, draft.transcript, CaptureSource.of(draft.source), draft.createdAt, draft.status, e?.candidates?.size ?: 0, e?.expenses?.size ?: 0, draft.error, e?.celebrations?.size ?: 0)
    }

    /** Only text may be queued: an audio-only capture can never become a draft (the server has no speech-to-text). */
    fun canQueue(transcript: String) = transcript.trim().length >= MIN_TEXT

    const val MIN_TEXT = 3
}

/** "2 tasks & 1 expense" (web `reviewSummary`); birthdays and anniversaries count as "dates": "2 tasks, 1 expense & 1 date". */
fun reviewSummary(tasks: Int, expenses: Int, celebrations: Int = 0): String {
    val parts = listOfNotNull(
        if (tasks > 0) "$tasks task${if (tasks == 1) "" else "s"}" else null,
        if (expenses > 0) "$expenses expense${if (expenses == 1) "" else "s"}" else null,
        if (celebrations > 0) "$celebrations date${if (celebrations == 1) "" else "s"}" else null,
    )
    return when (parts.size) {
        0 -> "0 tasks"
        1 -> parts[0]
        else -> parts.dropLast(1).joinToString(", ") + " & " + parts.last()
    }
}
