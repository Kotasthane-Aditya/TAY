package co.tay.app.feature.tasks.logic

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

/** Month grid maths for the Tasks calendar view (web `CalendarView`: Monday-first weeks). */
object CalendarLogic {
    /** First and last day of the visible grid (whole Mon–Sun weeks around [month]). */
    fun range(month: YearMonth): Pair<LocalDate, LocalDate> {
        val start = month.atDay(1).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        val end = month.atEndOfMonth().with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY))
        return start to end
    }

    fun gridDays(month: YearMonth): List<LocalDate> {
        val (from, to) = range(month)
        return generateSequence(from) { it.plusDays(1) }.takeWhile { !it.isAfter(to) }.toList()
    }

    /** Tasks with a deadline grouped by local calendar day, each day ordered by time. */
    fun groupByDay(tasks: List<Task>, zone: ZoneId = ZoneId.systemDefault()): Map<LocalDate, List<Task>> =
        tasks.mapNotNull { t -> Format.parse(t.dueAt)?.withZoneSameInstant(zone)?.let { it.toLocalDate() to t } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, list) -> list.sortedBy { it.dueAt } }

    /** Days of [month] that have at least one task (used by the phone agenda). */
    fun daysWithTasks(month: YearMonth, byDay: Map<LocalDate, List<Task>>): List<LocalDate> =
        byDay.keys.filter { YearMonth.from(it) == month }.sorted()

    /** Moves a deadline to [day] keeping its time of day (web calendar reschedule). */
    fun moveToDay(dueIso: String, day: LocalDate, zone: ZoneId = ZoneId.systemDefault()): LocalDateTime? {
        val old = Format.parse(dueIso)?.withZoneSameInstant(zone) ?: return null
        return LocalDateTime.of(day, old.toLocalTime().withSecond(0).withNano(0))
    }
}
