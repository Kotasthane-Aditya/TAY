package co.tay.app.feature.auth

import java.time.Instant
import java.time.ZoneId
import java.util.TimeZone

/** Common IANA zones offered in onboarding (web `timezones.ts`). The device's own zone is always listed first. */
object Timezones {
    val COMMON: List<String> = listOf(
        "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Asia/Shanghai", "Asia/Dhaka", "Asia/Karachi", "Asia/Kathmandu", "Asia/Colombo",
        "Europe/London", "Europe/Berlin", "Europe/Paris", "Europe/Madrid", "Africa/Johannesburg", "Africa/Nairobi",
        "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo",
        "Australia/Sydney", "Pacific/Auckland", "UTC",
    )

    fun device(): String = runCatching { TimeZone.getDefault().id }.getOrNull()?.takeIf { it.isNotBlank() } ?: "UTC"

    /** Device zone, then [extra] zones (e.g. a saved one), then the common list, without duplicates. */
    fun zones(vararg extra: String?): List<String> = (listOf(device()) + extra.filterNotNull() + COMMON).distinct()

    /** "UTC+5:30", "UTC-8", "UTC+0". Empty when the zone is unknown. */
    fun offsetLabel(tz: String, at: Instant = Instant.now()): String {
        val seconds = runCatching { ZoneId.of(tz).rules.getOffset(at).totalSeconds }.getOrNull() ?: return ""
        if (seconds == 0) return "UTC+0"
        val sign = if (seconds < 0) "-" else "+"
        val abs = kotlin.math.abs(seconds)
        val h = abs / 3600
        val m = (abs % 3600) / 60
        return "UTC$sign$h" + if (m != 0) ":" + m.toString().padStart(2, '0') else ""
    }

    fun label(tz: String): String {
        val off = offsetLabel(tz)
        return tz.replace('_', ' ') + if (off.isNotEmpty()) " ($off)" else ""
    }
}

/** Voice/UI languages (web `SUPPORTED_LANGUAGES`). */
object Languages {
    class Language(val code: String, val label: String)

    val SUPPORTED: List<Language> = listOf(
        Language("en-IN", "English (India)"),
        Language("en-US", "English (US)"),
        Language("hi-IN", "हिन्दी (Hindi)"),
        Language("mr-IN", "मराठी (Marathi)"),
        Language("gu-IN", "ગુજરાતી (Gujarati)"),
        Language("ta-IN", "தமிழ் (Tamil)"),
        Language("te-IN", "తెలుగు (Telugu)"),
        Language("bn-IN", "বাংলা (Bengali)"),
        Language("es-ES", "Español"),
        Language("fr-FR", "Français"),
    )
}
