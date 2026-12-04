package co.tay.app.feature.celebrations

import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.tr
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.admin.people.CelebrationRules
import java.time.LocalDate
import java.time.Month
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

// Pure rules for "My birthdays & anniversaries": the user's own list of dates (typed, or heard by the voice assistant).

/** Editable form of one date, used by the manual form, the voice/typing review and the capture review. Day and year are text while typing. */
data class CelebrationDraft(
    val candidateId: String,
    val kind: CelebrationKind = CelebrationKind.Birthday,
    val name: String = "",
    val day: String = "",
    val month: Int? = null,
    val year: String = "",
    val note: String = "",
    /** The review checkbox: included drafts are saved. */
    val include: Boolean = true,
    /** The assistant's own confidence (0..1), when it gave one. */
    val confidence: Double? = null,
    /** "manual" | "ai": what the server records as the source. */
    val source: String = "manual",
    /** What the assistant heard, shown as a quote on the review card. */
    val heard: String = "",
    /** True when the user turned another kind of item (a task, an expense) into this date in the capture review. */
    val converted: Boolean = false,
)

/** Today / This week / Later, like the team list. */
data class CelebrationGroups(val today: List<MyCelebration>, val week: List<MyCelebration>, val later: List<MyCelebration>) {
    val isEmpty: Boolean get() = today.isEmpty() && week.isEmpty() && later.isEmpty()
}

object MyCelebrationRules {
    const val MAX_NAME = 200
    const val MAX_NOTE = 300
    const val MIN_YEAR = 1900

    fun kindOf(wire: String?): CelebrationKind = if (wire.equals("anniversary", ignoreCase = true)) CelebrationKind.Anniversary else CelebrationKind.Birthday
    fun wire(kind: CelebrationKind): String = if (kind == CelebrationKind.Anniversary) "anniversary" else "birthday"

    /** Days in [month]; 29 February is allowed unless a non-leap [year] was typed. */
    fun daysIn(month: Int, year: Int? = null): Int = when (month) {
        2 -> if (year != null && !java.time.Year.isLeap(year.toLong())) 28 else 29
        4, 6, 9, 11 -> 30
        else -> 31
    }

    /** Next date first; ties by name. The server already sorts, this keeps the list right after a local edit. */
    fun sorted(items: List<MyCelebration>): List<MyCelebration> = items.sortedWith(compareBy<MyCelebration>({ it.daysAway }, { it.name.lowercase() }))

    fun group(items: List<MyCelebration>): CelebrationGroups {
        val s = sorted(items)
        return CelebrationGroups(s.filter { it.daysAway == 0 }, s.filter { it.daysAway in 1..6 }, s.filter { it.daysAway >= 7 })
    }

    fun monthName(month: Int, locale: Locale = I18n.formatLocale()): String = Month.of(month).getDisplayName(TextStyle.FULL, locale)

    /** "31 Dec" (never a year: the year is only used to say "turns 33"). */
    fun dayMonth(month: Int, day: Int, locale: Locale = I18n.formatLocale()): String =
        // 2000 is a leap year, so 29 Feb formats too.
        runCatching { LocalDate.of(2000, month, day).format(DateTimeFormatter.ofPattern("d MMM", locale)) }.getOrDefault("$day/$month")

    /** "Today", "Tomorrow", "In 27 days". */
    fun whenLabel(item: MyCelebration) = CelebrationRules.whenLabel(item.daysAway)

    /** "Turns 33" (birthday) / "5 years" (anniversary); null when no year was saved. */
    fun yearsLabel(item: MyCelebration): String? {
        val y = item.years ?: return null
        return if (kindOf(item.kind) == CelebrationKind.Birthday) tr("Turns {years}", "years" to y)
        else tr("{years, plural, one {# year} other {# years}}", "years" to y)
    }

    fun kindLabel(kind: CelebrationKind) = if (kind == CelebrationKind.Birthday) tr("Birthday") else tr("Anniversary")

    // ------------------------------------------------------------------ drafts

    fun blank(id: String = "manual", kind: CelebrationKind = CelebrationKind.Birthday) = CelebrationDraft(candidateId = id, kind = kind, source = "manual")

    fun fromEntry(e: MyCelebration) = CelebrationDraft(
        candidateId = e.id, kind = kindOf(e.kind), name = e.name, day = e.day.toString(), month = e.month.takeIf { it in 1..12 },
        year = e.year?.toString().orEmpty(), note = e.note.orEmpty(), source = e.source,
    )

    /** What the assistant heard becomes an editable, included draft. A blank id (older/odd server) gets a stable fallback. */
    fun fromCandidate(c: CelebrationCandidate, index: Int) = CelebrationDraft(
        candidateId = c.candidateId.ifBlank { "cel-$index" }, kind = kindOf(c.kind), name = c.name.trim(),
        day = c.day.takeIf { it in 1..31 }?.toString().orEmpty(), month = c.month.takeIf { it in 1..12 },
        year = c.year?.toString().orEmpty(), note = c.note.orEmpty(), confidence = c.confidence, source = "ai", heard = c.sourceText,
    )

    /** Field → message (name, month, day, year, note); empty when the draft can be saved. */
    fun issues(d: CelebrationDraft, thisYear: Int = LocalDate.now().year): Map<String, String> {
        val e = linkedMapOf<String, String>()
        val name = d.name.trim()
        if (name.isEmpty()) e["name"] = tr("Enter a name")
        else if (name.length > MAX_NAME) e["name"] = tr("Keep the name under {max} characters", "max" to MAX_NAME)
        if (d.month == null) e["month"] = tr("Pick a month")
        val day = d.day.trim().toIntOrNull()
        if (day == null || day !in 1..31) e["day"] = tr("Enter a day from 1 to 31")
        val yearText = d.year.trim()
        val year = yearText.toIntOrNull()
        if (yearText.isNotEmpty() && (year == null || year < MIN_YEAR || year > thisYear)) e["year"] = tr("Use a year from {from} to {to}", "from" to MIN_YEAR, "to" to thisYear)
        if (d.month != null && day != null && day in 1..31 && "year" !in e && day > daysIn(d.month, year)) e["day"] = tr("That day does not exist in that month")
        if (d.note.trim().length > MAX_NOTE) e["note"] = tr("Keep the note under {max} characters", "max" to MAX_NOTE)
        return e
    }

    /** The POST body. Call only when [issues] is empty. */
    fun toRequest(d: CelebrationDraft): SaveCelebrationRequest = SaveCelebrationRequest(
        kind = wire(d.kind), name = d.name.trim(), month = d.month ?: 1, day = d.day.trim().toInt(),
        year = d.year.trim().toIntOrNull(), note = d.note.trim().ifEmpty { null }, source = d.source,
    )

    /** Everything an edit may change. `year` and `note` go as explicit nulls when cleared. */
    fun toPatch(d: CelebrationDraft) = co.tay.app.core.utilities.patch {
        set("kind", wire(d.kind)); set("name", d.name.trim()); set("month", d.month); set("day", d.day.trim().toIntOrNull())
        set("year", d.year.trim().toIntOrNull()); set("note", d.note.trim().ifEmpty { null })
    }

    /** Server field errors (422 `fields`) onto the draft's field names; unknown keys are dropped. */
    fun serverErrors(fields: Map<String, String>): Map<String, String> = fields.filterKeys { it in FIELDS }

    private val FIELDS = setOf("kind", "name", "month", "day", "year", "note")

    // ------------------------------------------------------------------ messages

    fun savedMessage(count: Int) = tr("{count, plural, one {# date saved} other {# dates saved}}", "count" to count)
}
