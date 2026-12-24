package co.tay.app.feature.settings

import co.tay.app.core.utilities.patch
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.NotificationPrefs
import co.tay.app.domain.model.User
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.ZoneId
import co.tay.app.core.i18n.tr

/** Profile form (web `ProfileTab`). Date of birth is `YYYY-MM-DD` or empty. */
data class ProfileForm(
    val name: String,
    val phone: String,
    val dateOfBirth: LocalDate?,
    val jobRole: String = "",
    val reportsTo: String = "",
) {
    fun dirty(user: User) =
        name != user.name ||
            phone != user.phone.orEmpty() ||
            dateOfBirth?.toString() != user.dateOfBirth ||
            jobRole != user.jobRole.orEmpty() ||
            reportsTo != user.reportsTo.orEmpty()

    fun validate(today: LocalDate = LocalDate.now()): Map<String, String> = buildMap {
        if (name.isBlank()) put("name", tr("Name is required"))
        if (dateOfBirth != null && dateOfBirth.isAfter(today)) put("dateOfBirth", tr("Date of birth can't be in the future"))
    }

    /**
     * Only changed fields. Clearing the date of birth sends an explicit `null` (omitting it would leave it unchanged); a
     * cleared phone is sent as an empty string, which the server stores as none.
     */
    fun toPatch(user: User): JsonObject = patch {
        if (name.trim() != user.name) set("name", name.trim())
        if (phone.trim() != user.phone.orEmpty()) set("phone", phone.trim())
        if (dateOfBirth?.toString() != user.dateOfBirth) set("dateOfBirth", dateOfBirth?.toString())
        if (jobRole.trim() != user.jobRole.orEmpty()) set("jobRole", jobRole.trim())
        if (reportsTo.trim() != user.reportsTo.orEmpty()) set("reportsTo", reportsTo.trim())
    }

    companion object {
        fun of(user: User) = ProfileForm(
            name = user.name,
            phone = user.phone.orEmpty(),
            dateOfBirth = user.dateOfBirth?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
            jobRole = user.jobRole.orEmpty(),
            reportsTo = user.reportsTo.orEmpty(),
        )
    }
}

fun NotificationPrefs.toJson(): JsonObject = buildJsonObject {
    put("push", push); put("email", email); put("sms", sms); put("dailyDigest", dailyDigest)
}

enum class NotificationKey {
    Push, Email, Sms, DailyDigest;

    val label: String get() = when (this) { Push -> tr("Push notifications"); Email -> tr("Email"); Sms -> "SMS"; DailyDigest -> tr("Daily digest") }
    val description: String get() = when (this) {
        Push -> tr("Assignments, approaching deadlines and follow-ups on this device.")
        Email -> tr("Important updates and extension decisions by email.")
        Sms -> tr("Urgent reminders by text message. Requires a phone number on your profile.")
        DailyDigest -> tr("A morning summary of today's tasks, overdue items and follow-ups.")
    }

    fun get(p: NotificationPrefs) = when (this) { Push -> p.push; Email -> p.email; Sms -> p.sms; DailyDigest -> p.dailyDigest }
    fun set(p: NotificationPrefs, v: Boolean) = when (this) { Push -> p.copy(push = v); Email -> p.copy(email = v); Sms -> p.copy(sms = v); DailyDigest -> p.copy(dailyDigest = v) }
}

/** Personal category form (web `CategoryModal`). */
data class CategoryForm(
    val editing: Category? = null,
    val name: String = "",
    val type: CategoryType = CategoryType.Project,
    val prefix: String = "",
    val color: String = CategoryColors.first(),
    val errors: Map<String, String> = emptyMap(),
    val error: String? = null,
    val busy: Boolean = false,
) {
    val normalizedPrefix: String get() = prefix.trim().uppercase()

    fun validate(): Map<String, String> = buildMap {
        if (name.isBlank()) put("name", tr("Name is required"))
        if (!Regex("^[A-Z]{2,5}$").matches(normalizedPrefix)) put("prefix", tr("Prefix must be 2-5 letters"))
    }

    val numberPreview: String get() = CategoryRules.numberPreview(normalizedPrefix, editing?.nextSequence ?: 1)

    companion object { fun of(c: Category) = CategoryForm(c, c.name, c.type, c.prefix, c.color) }
}

val CategoryColors = listOf("#4f46e5", "#0891b2", "#059669", "#65a30d", "#d97706", "#ea580c", "#dc2626", "#db2777", "#7c3aed", "#475569")

object CategoryRules {
    fun numberPreview(prefix: String, seq: Int) = "${prefix.ifEmpty { "PREFIX" }}-${seq.toString().padStart(4, '0')}"
    fun typeLabel(t: CategoryType) = when (t) { CategoryType.Project -> tr("Project"); CategoryType.Department -> tr("Department"); CategoryType.Client -> tr("Client") }
    fun wire(t: CategoryType) = t.name.lowercase()
}

object TimeZones {
    /** Region zones sorted by id, always including [current] so an unusual saved zone still shows up. */
    fun options(current: String): List<String> =
        (ZoneId.getAvailableZoneIds().filter { it.contains('/') && !it.startsWith("Etc/") && !it.startsWith("SystemV/") } + listOf(current, "UTC")).distinct().sorted()
}

/** Remote speech-transcription state shown in Settings → "Voice input". */
data class VoiceSettingsState(
    val config: co.tay.app.data.remote.dto.SpeechConfig? = null,
    val loading: Boolean = false,
    /** A consent change (Allow / Withdraw) is in flight. */
    val busy: Boolean = false,
    /** Config could not be loaded (offline or server error). */
    val loadFailed: Boolean = false,
    val error: String? = null,
)

object VoiceSettingsLogic {
    enum class Status { Unknown, Unavailable, Granted, NotGranted, Withdrawn }

    fun status(s: VoiceSettingsState): Status {
        val c = s.config ?: return Status.Unknown
        if (!c.enabled) return Status.Unavailable
        return when (c.consent.status) {
            co.tay.app.data.remote.dto.SpeechConsent.GRANTED -> Status.Granted
            co.tay.app.data.remote.dto.SpeechConsent.WITHDRAWN -> Status.Withdrawn
            else -> Status.NotGranted
        }
    }

    fun statusText(status: Status): String = when (status) {
        // Voice-input card text: stays English (the AI voice assistant is out of scope for the interface language).
        Status.Unknown -> "Status unavailable"
        Status.Unavailable -> "Not available"
        Status.Granted -> "Allowed"
        Status.NotGranted -> "Not allowed"
        Status.Withdrawn -> "Withdrawn"
    }

    /** Allow / Withdraw are offered only when the server feature is on and the status is known. */
    fun canAllow(s: VoiceSettingsState) = status(s).let { it == Status.NotGranted || it == Status.Withdrawn }
    fun canWithdraw(s: VoiceSettingsState) = status(s) == Status.Granted
}
