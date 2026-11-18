package co.tay.app.feature.tasks

import co.tay.app.feature.tasks.logic.CalendarLogic
import org.junit.Assert.*
import org.junit.Test
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId

class CalendarLogicTest {
    private val utc = ZoneId.of("UTC")

    @Test fun gridCoversWholeMondayFirstWeeks() {
        for (m in listOf(YearMonth.of(2026, 11), YearMonth.of(2026, 2), YearMonth.of(2027, 5))) {
            val days = CalendarLogic.gridDays(m)
            assertEquals(0, days.size % 7)
            assertEquals(DayOfWeek.MONDAY, days.first().dayOfWeek)
            assertEquals(DayOfWeek.SUNDAY, days.last().dayOfWeek)
            assertTrue(days.contains(m.atDay(1)) && days.contains(m.atEndOfMonth()))
        }
        assertEquals(LocalDate.of(2026, 10, 26), CalendarLogic.range(YearMonth.of(2026, 11)).first)
        assertEquals(LocalDate.of(2026, 12, 6), CalendarLogic.range(YearMonth.of(2026, 11)).second)
    }

    @Test fun groupsByLocalDayAndOrdersByTime() {
        val a = task("a", dueAt = "2026-11-17T15:00:00Z")
        val b = task("b", dueAt = "2026-11-17T09:00:00Z")
        val c = task("c", dueAt = "2026-11-18T09:00:00Z")
        val none = task("n", dueAt = null)
        val g = CalendarLogic.groupByDay(listOf(a, b, c, none), utc)
        assertEquals(2, g.size)
        assertEquals(listOf("b", "a"), g.getValue(LocalDate.of(2026, 11, 17)).map { it.id })
        assertEquals(listOf("c"), g.getValue(LocalDate.of(2026, 11, 18)).map { it.id })
    }

    @Test fun groupingUsesTheGivenTimeZone() {
        val t = task("t", dueAt = "2026-11-17T23:30:00Z")
        assertEquals(setOf(LocalDate.of(2026, 11, 18)), CalendarLogic.groupByDay(listOf(t), ZoneId.of("Asia/Kolkata")).keys)
    }

    @Test fun daysWithTasksOnlyReturnsTheMonth() {
        val g = CalendarLogic.groupByDay(listOf(task("a", dueAt = "2026-10-30T10:00:00Z"), task("b", dueAt = "2026-11-02T10:00:00Z")), utc)
        assertEquals(listOf(LocalDate.of(2026, 11, 2)), CalendarLogic.daysWithTasks(YearMonth.of(2026, 11), g))
    }

    @Test fun moveToDayKeepsTimeOfDay() {
        val moved = CalendarLogic.moveToDay("2026-11-17T15:45:00Z", LocalDate.of(2026, 11, 20), utc)
        assertEquals(LocalDateTime.of(2026, 11, 20, 15, 45), moved)
        assertNull(CalendarLogic.moveToDay("bad", LocalDate.now(), utc))
    }
}
