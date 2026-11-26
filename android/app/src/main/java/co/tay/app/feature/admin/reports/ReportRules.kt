package co.tay.app.feature.admin.reports

import co.tay.app.data.remote.dto.ReportQuery
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import co.tay.app.core.i18n.tr

enum class RangePreset(val days: Long?) {
    Days7(7), Days30(30), Days90(90), Month(null), Custom(null);

    val label: String get() = when (this) { Days7 -> tr("7 days"); Days30 -> tr("30 days"); Days90 -> tr("90 days"); Month -> tr("This month"); Custom -> tr("Custom") }
}

/** `day | week | month` (web `groupBy`). */
enum class GroupBy(val wire: String) {
    Day("day"), Week("week"), Month("month");

    val label: String get() = when (this) { Day -> tr("Day"); Week -> tr("Week"); Month -> tr("Month") }
}

data class ReportFilters(
    val preset: RangePreset = RangePreset.Days30,
    val from: LocalDate? = null,
    val to: LocalDate? = null,
    val groupBy: GroupBy = GroupBy.Week,
    val categoryIds: Set<String> = emptySet(),
    val assigneeIds: Set<String> = emptySet(),
    val priority: Priority? = null,
    val status: TaskStatus? = null,
)

object ReportRules {
    private val SUMMARY_DATE = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

    /** Preset → inclusive range ending today ("30 days" = today and the 29 days before). Null when a custom range is incomplete. */
    fun rangeFor(preset: RangePreset, from: LocalDate?, to: LocalDate?, today: LocalDate): Pair<LocalDate, LocalDate>? = when (preset) {
        RangePreset.Custom -> if (from != null && to != null) from to to else null
        RangePreset.Month -> today.withDayOfMonth(1) to today
        else -> today.minusDays(preset.days!! - 1) to today
    }

    /** The query that runs on first open (last 30 days, grouped by week). */
    fun defaultQuery(today: LocalDate): ReportQuery = buildQuery(ReportFilters(), today).query!!

    class Built(val query: ReportQuery?, val rangeError: String?)

    /** Web `run()`: both dates are needed and "from" may not be after "to". */
    fun buildQuery(f: ReportFilters, today: LocalDate): Built {
        val range = rangeFor(f.preset, f.from, f.to, today) ?: return Built(null, tr("Pick both dates"))
        if (range.first.isAfter(range.second)) return Built(null, tr("\"From\" must be before \"To\""))
        return Built(
            ReportQuery(
                from = range.first.toString(), to = range.second.toString(), groupBy = f.groupBy.wire,
                categoryId = f.categoryIds.toList(), assigneeId = f.assigneeIds.toList(),
                priority = listOfNotNull(f.priority), status = listOfNotNull(f.status),
            ),
            null,
        )
    }

    fun formatDate(iso: String): String = runCatching { LocalDate.parse(iso).format(SUMMARY_DATE) }.getOrDefault(iso)

    /** "1 Nov 2026 - 17 Nov 2026 · grouped by week · Categories: …" (web `filterSummary`). */
    fun filterSummary(q: ReportQuery, categoryName: (String) -> String, personName: (String) -> String): String {
        val parts = ArrayList<String>()
        parts += "${formatDate(q.from)} - ${formatDate(q.to)}"
        parts += when (q.groupBy) { "day" -> tr("grouped by day"); "month" -> tr("grouped by month"); else -> tr("grouped by week") }
        if (q.categoryId.isNotEmpty()) parts += tr("Categories: {names}", "names" to q.categoryId.joinToString(", ") { categoryName(it) })
        if (q.assigneeId.isNotEmpty()) parts += tr("Employees: {names}", "names" to q.assigneeId.joinToString(", ") { personName(it) })
        if (q.priority.isNotEmpty()) parts += tr("Priority: {names}", "names" to q.priority.joinToString(", ") { it.label })
        if (q.status.isNotEmpty()) parts += tr("Status: {names}", "names" to q.status.joinToString(", ") { it.label })
        return parts.joinToString(" · ")
    }
}
