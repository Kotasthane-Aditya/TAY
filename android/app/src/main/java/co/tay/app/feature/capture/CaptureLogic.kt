package co.tay.app.feature.capture

import co.tay.app.core.network.TayJson
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.DraftStatus
import co.tay.app.data.remote.dto.ExtractResponse
import kotlinx.serialization.json.Json

/** Dictation / typing languages offered by the picker (web `SUPPORTED_LANGUAGES`). */
data class VoiceLanguage(val code: String, val label: String)

object VoiceLanguages {
    val all = listOf(
        VoiceLanguage("en-IN", "English (India)"),
        VoiceLanguage("en-US", "English (US)"),
        VoiceLanguage("hi-IN", "हिन्दी (Hindi)"),
        VoiceLanguage("mr-IN", "मराठी (Marathi)"),
        VoiceLanguage("gu-IN", "ગુજરાતી (Gujarati)"),
        VoiceLanguage("ta-IN", "தமிழ் (Tamil)"),
        VoiceLanguage("te-IN", "తెలుగు (Telugu)"),
        VoiceLanguage("bn-IN", "বাংলা (Bengali)"),
        VoiceLanguage("es-ES", "Español"),
        VoiceLanguage("fr-FR", "Français"),
    )

    fun label(code: String): String = all.firstOrNull { it.code == code }?.label ?: code

    /** Saved choice → profile language → English (India); unknown codes fall back so the picker always has a selection. */
    fun resolve(saved: String?, profile: String?): String =
        listOfNotNull(saved, profile).firstOrNull { c -> all.any { it.code == c } } ?: "en-IN"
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
        return DraftSummary(draft.id, draft.transcript, CaptureSource.of(draft.source), draft.createdAt, draft.status, e?.candidates?.size ?: 0, e?.expenses?.size ?: 0, draft.error)
    }

    /** Only text may be queued: an audio-only capture can never become a draft (the server has no speech-to-text). */
    fun canQueue(transcript: String) = transcript.trim().length >= MIN_TEXT

    const val MIN_TEXT = 3
}

/** "2 tasks & 1 expense" (web `reviewSummary`). */
fun reviewSummary(tasks: Int, expenses: Int): String {
    val t = "$tasks task${if (tasks == 1) "" else "s"}"
    val e = "$expenses expense${if (expenses == 1) "" else "s"}"
    return when {
        tasks > 0 && expenses > 0 -> "$t & $e"
        expenses > 0 -> e
        else -> t
    }
}
