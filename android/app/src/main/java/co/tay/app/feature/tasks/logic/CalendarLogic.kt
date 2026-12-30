package co.tay.app.feature.tasks.logic

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters

/** Month grid maths for the Tasks calendar view (web `CalendarView`: Monday-first weeks). */
object CalendarLogic {
    /** Visible query range around [month] (includes prior 30 days so incomplete/overdue tasks carry forward). */
    fun range(month: YearMonth): Pair<LocalDate, LocalDate> {
        val start = month.atDay(1).minusDays(30)
        val end = month.atEndOfMonth().plusDays(7)
        return start to end
    }

    /** Days shown in the horizontal scrollable date strip for [month]. */
    fun stripDays(month: YearMonth): List<LocalDate> {
        val from = month.atDay(1).minusDays(7)
        val to = month.atEndOfMonth().plusDays(7)
        return generateSequence(from) { it.plusDays(1) }.takeWhile { !it.isAfter(to) }.toList()
    }

    /**
     * Tasks shown for [selectedDay]:
     * - Past day (< today): tasks due on that day (or completed on that day if undated).
     * - Today (== today): tasks due today + incomplete/overdue tasks from earlier days.
     * - Future day (> today): only tasks due on that day.
     * Completed tasks from previous days never carry forward into today or future days.
     */
    fun tasksForDay(
        tasks: List<Task>,
        selectedDay: LocalDate,
        today: LocalDate = LocalDate.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): List<Task> = tasks.filter { t ->
        val dueDay = Format.parse(t.dueAt)?.withZoneSameInstant(zone)?.toLocalDate()
        val completedDay = Format.parse(t.completedAt)?.withZoneSameInstant(zone)?.toLocalDate()
        val done = t.status == TaskStatus.Completed
        when {
            selectedDay.isBefore(today) -> dueDay == selectedDay || (dueDay == null && completedDay == selectedDay)
            selectedDay == today -> dueDay == today || (dueDay != null && dueDay.isBefore(today) && !done) || (dueDay == null && !done)
            else -> dueDay == selectedDay
        }
    }.sortedWith(
        compareByDescending<Task> { it.dueAt ?: it.createdAt ?: "" }
            .thenByDescending { it.createdAt ?: "" },
    )

    fun gridDays(month: YearMonth): List<LocalDate> {
        val (from, to) = range(month)
        return generateSequence(from) { it.plusDays(1) }.takeWhile { !it.isAfter(to) }.toList()
    }

    /** Tasks with a deadline grouped by local calendar day, each day ordered by time. */
    fun groupByDay(tasks: List<Task>, zone: ZoneId = ZoneId.systemDefault()): Map<LocalDate, List<Task>> =
        tasks.mapNotNull { t -> Format.parse(t.dueAt)?.withZoneSameInstant(zone)?.let { it.toLocalDate() to t } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, list) -> list.sortedByDescending { it.dueAt ?: it.createdAt ?: "" } }

    /** Days of [month] that have at least one task (used by the phone agenda). */
    fun daysWithTasks(month: YearMonth, byDay: Map<LocalDate, List<Task>>): List<LocalDate> =
        byDay.keys.filter { YearMonth.from(it) == month }.sorted()

    /** Moves a deadline to [day] keeping its time of day (web calendar reschedule). */
    fun moveToDay(dueIso: String, day: LocalDate, zone: ZoneId = ZoneId.systemDefault()): LocalDateTime? {
        val old = Format.parse(dueIso)?.withZoneSameInstant(zone) ?: return null
        return LocalDateTime.of(day, old.toLocalTime().withSecond(0).withNano(0))
    }
}
