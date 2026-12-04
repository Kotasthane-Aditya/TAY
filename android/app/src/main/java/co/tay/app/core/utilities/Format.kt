package co.tay.app.core.utilities

import co.tay.app.domain.model.TaskStatus
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import co.tay.app.core.i18n.tr

/** Date/number formatting, ported from web `lib/format.ts`. All inputs are ISO-8601 strings (UTC) from the API. */
object Format {
    private val zone: ZoneId get() = ZoneId.systemDefault()
    /** Dates and numbers follow the interface language chosen in Settings (not only the device language). */
    private val locale: Locale get() = co.tay.app.core.i18n.I18n.formatLocale()
    private fun fmt(pattern: String) = DateTimeFormatter.ofPattern(pattern, locale)

    fun parse(iso: String?): ZonedDateTime? =
        iso?.takeIf { it.isNotBlank() }?.let { runCatching { Instant.parse(it).atZone(zone) }.getOrNull() ?: runCatching { LocalDate.parse(it.take(10)).atStartOfDay(zone) }.getOrNull() }

    /** "Today, 5:00 PM", "Tomorrow", "Friday", "3 Mar 2026, 9:30 AM" (web `fmtDate`). */
    fun date(iso: String?, withTime: Boolean = false, now: ZonedDateTime = ZonedDateTime.now(zone), compactYear: Boolean = false): String {
        val d = parse(iso) ?: return "—"
        val time = if (withTime) ", ${d.format(fmt("h:mm a"))}" else ""
        val diff = ChronoUnit.DAYS.between(now.toLocalDate(), d.toLocalDate())
        return when {
            diff == 0L -> tr("Today{time}", "time" to time)
            diff == 1L -> tr("Tomorrow{time}", "time" to time)
            diff == -1L -> tr("Yesterday{time}", "time" to time)
            diff in 2..6 -> "${d.format(fmt("EEEE"))}$time"
            // compactYear: dense lists leave the year out for dates in the current year ("26 Nov, 5:00 pm").
            compactYear && d.year == now.year -> d.format(fmt(if (withTime) "d MMM, h:mm a" else "d MMM"))
            else -> d.format(fmt(if (withTime) "d MMM yyyy, h:mm a" else "d MMM yyyy"))
        }
    }

    /** Just the clock time of an instant, e.g. "5:00 pm" (the date is shown by the day header the task sits under). */
    fun time(iso: String?): String = parse(iso)?.format(fmt("h:mm a")) ?: "—"

    /**
     * Chat-style day heading, like WhatsApp: "Today", "Tomorrow", "Yesterday", the weekday name within a week either way
     * ("Friday") and the full date otherwise ("3 Mar 2026").
     */
    fun dayHeader(date: LocalDate, today: LocalDate = LocalDate.now(zone)): String {
        val diff = ChronoUnit.DAYS.between(today, date)
        return when {
            diff == 0L -> tr("Today{time}", "time" to "")
            diff == 1L -> tr("Tomorrow{time}", "time" to "")
            diff == -1L -> tr("Yesterday{time}", "time" to "")
            diff in 2..6 || diff in -6..-2 -> date.format(fmt("EEEE"))
            else -> date.format(fmt("d MMM yyyy"))
        }
    }

    fun dateOnly(date: LocalDate): String = date.format(fmt("d MMM yyyy"))
    fun dayMonth(date: LocalDate): String = date.format(fmt("d MMM"))

    /** "3 hours ago", "in 2 days" (web `fmtRelative`). */
    fun relative(iso: String?, now: Instant = Instant.now()): String {
        val t = runCatching { Instant.parse(iso) }.getOrNull() ?: return ""
        val d = Duration.between(now, t)
        val abs = d.abs()
        val (n, unit) = when {
            abs.toMinutes() < 1 -> return tr("just now")
            abs.toMinutes() < 60 -> abs.toMinutes() to "minute"
            abs.toHours() < 24 -> abs.toHours() to "hour"
            abs.toDays() < 30 -> abs.toDays() to "day"
            abs.toDays() < 365 -> abs.toDays() / 30 to "month"
            else -> abs.toDays() / 365 to "year"
        }
        val label = "$n $unit${if (n == 1L) "" else "s"}"
        return if (d.isNegative) "$label ago" else "in $label"
    }

    fun bytes(n: Long): String = when {
        n < 1024 -> "$n B"
        n < 1024 * 1024 -> "${n / 1024} KB"
        else -> String.format(locale, "%.1f MB", n / 1024.0 / 1024.0)
    }

    fun initials(name: String?): String =
        (name ?: "?").trim().split(Regex("\\s+")).filter { it.isNotEmpty() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }

    enum class DueTone { Danger, Warning, Muted }

    fun dueTone(iso: String?, status: TaskStatus?, now: ZonedDateTime = ZonedDateTime.now(zone)): DueTone {
        val d = parse(iso) ?: return DueTone.Muted
        if (status == TaskStatus.Completed) return DueTone.Muted
        if (d.isBefore(now)) return DueTone.Danger
        return if (ChronoUnit.DAYS.between(now.toLocalDate(), d.toLocalDate()) <= 1) DueTone.Warning else DueTone.Muted
    }

    fun money(amount: Double, currency: String): String = runCatching {
        java.text.NumberFormat.getCurrencyInstance(locale).apply { this.currency = java.util.Currency.getInstance(currency) }.format(amount)
    }.getOrElse { String.format(locale, "%s %.2f", currency, amount) }

    fun percent(value: Double): String = "${Math.round(value * if (value <= 1.0) 100 else 1)}%"
    fun hours(h: Double): String = if (h < 1) "${Math.round(h * 60)} min" else if (h < 48) String.format(locale, "%.1f h", h) else String.format(locale, "%.1f d", h / 24)

    // ---- conversions between ISO instants and picker values ----
    fun toLocalDateTime(iso: String?): LocalDateTime? = parse(iso)?.toLocalDateTime()
    fun toIso(local: LocalDateTime): String = local.atZone(zone).toInstant().toString()
    fun endOfDayIso(date: LocalDate): String = date.atTime(17, 0).atZone(zone).toInstant().toString()
    fun todayIso(): String = LocalDate.now(zone).toString()
    fun nowIso(): String = Instant.now().toString()
}
