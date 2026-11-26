package co.tay.app.feature.dashboard

import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ProductivityStats
import co.tay.app.data.remote.dto.ProductivityTrendPoint
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.time.DayOfWeek
import co.tay.app.core.i18n.tr

data class TurnaroundPoint(val period: String, val avgHours: Int)
data class Turnaround(val series: List<TurnaroundPoint>, val avgHours: Int)

/**
 * Productivity numbers computed on the device from cached tasks, mirroring the server's ProductivityStats so the Insights
 * screen keeps working offline (web `InsightsPage.computeStats` / `computeTurnaround`).
 */
object InsightsLogic {
    private fun day(iso: String?, zone: ZoneId): LocalDate? = Format.parse(iso)?.withZoneSameInstant(zone)?.toLocalDate()

    fun computeStats(tasks: List<Task>, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): ProductivityStats {
        val completed = tasks.filter { it.status == TaskStatus.Completed }
        val onTime = completed.filter { t ->
            t.dueAt == null || (t.completedAt != null && Format.parse(t.completedAt)!!.toInstant() <= Format.parse(t.dueAt)!!.toInstant())
        }
        val trend = (13 downTo 0).map { back ->
            val d = today.minusDays(back.toLong())
            ProductivityTrendPoint(d.toString(), completed.count { day(it.completedAt, zone) == d }, tasks.count { day(it.createdAt, zone) == d })
        }
        return ProductivityStats(
            completed = completed.size,
            pending = tasks.count { it.status == TaskStatus.Pending },
            overdue = tasks.count { it.status == TaskStatus.Overdue },
            inProgress = tasks.count { it.status == TaskStatus.InProgress },
            onTimeRate = if (completed.isEmpty()) 100.0 else Math.round(onTime.size * 100.0 / completed.size).toDouble(),
            trend = trend,
        )
    }

    /** Weekly average turnaround (created → completed, at least 1 h) over the last 30 days. */
    fun computeTurnaround(tasks: List<Task>, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): Turnaround {
        val since = now.minus(30, ChronoUnit.DAYS)
        val done = tasks.filter { t -> t.completedAt != null && Format.parse(t.completedAt)!!.toInstant() >= since }
        fun weekStart(iso: String): LocalDate = day(iso, zone)!!.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        fun hours(t: Task): Long = maxOf(Duration.between(Format.parse(t.createdAt)?.toInstant() ?: Instant.EPOCH, Format.parse(t.completedAt)!!.toInstant()).toHours(), 1)
        fun avg(xs: List<Long>) = if (xs.isEmpty()) 0 else Math.round(xs.sum().toDouble() / xs.size).toInt()
        val startDay = since.atZone(zone).toLocalDate()
        val endDay = now.atZone(zone).toLocalDate()
        val weeks = generateSequence(startDay) { it.plusDays(1) }.takeWhile { !it.isAfter(endDay) }
            .map { it.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)) }.distinct().toList()
        val fmt = java.time.format.DateTimeFormatter.ofPattern("dd MMM", co.tay.app.core.i18n.I18n.formatLocale())
        return Turnaround(
            series = weeks.map { w -> TurnaroundPoint(tr("Wk {format}", "format" to w.format(fmt)), avg(done.filter { weekStart(it.completedAt!!) == w }.map(::hours))) },
            avgHours = avg(done.map(::hours)),
        )
    }

    /** Whole on-time percent over all completed tasks, null while nothing is completed (the server then reports a meaningless 100). */
    fun onTimePercent(stats: ProductivityStats): Int? = if (stats.completed <= 0) null else Math.round(stats.onTimeRate).toInt()

    data class CategoryCount(val categoryId: String?, val name: String, val count: Int, val isOthers: Boolean = false)

    /**
     * Tasks per category (uncategorised ones included), largest first. More than [maxBars] categories: the biggest ones are kept and the
     * rest are summed into one "Others" bar, so the bars always add up to the number of tasks.
     */
    fun categoryCounts(tasks: List<Task>, nameOf: (String?) -> String?, maxBars: Int = 8): List<CategoryCount> {
        val all = tasks.groupBy { it.categoryId?.takeIf { id -> id.isNotEmpty() } }
            .map { (id, list) -> CategoryCount(id, nameOf(id) ?: tr("Uncategorised"), list.size) }
            .sortedWith(compareByDescending<CategoryCount> { it.count }.thenBy { it.name.lowercase() })
        if (all.size <= maxBars) return all
        val rest = all.drop(maxBars - 1)
        return all.take(maxBars - 1) + CategoryCount(null, tr("Others ({size})", "size" to rest.size), rest.sumOf { it.count }, isOthers = true)
    }

    fun formatHours(h: Int): String = if (h >= 48) tr("{days}d", "days" to Math.round(h / 24.0)) else tr("{hours}h", "hours" to h)

    fun tone(rate: Double): Int = when { rate >= 80 -> 2; rate >= 60 -> 1; else -> 0 }
}
