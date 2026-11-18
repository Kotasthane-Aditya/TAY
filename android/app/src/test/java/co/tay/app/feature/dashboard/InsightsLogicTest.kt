package co.tay.app.feature.dashboard

import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.task
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class InsightsLogicTest {
    private val utc = ZoneId.of("UTC")
    private val today = LocalDate.of(2026, 11, 17)

    private fun done(id: String, created: String, completed: String, due: String?) =
        task(id, status = TaskStatus.Completed, dueAt = due).copy(createdAt = created, completedAt = completed)

    @Test fun statsCountStatusesAndOnTimeRate() {
        val tasks = listOf(
            done("a", "2026-11-10T08:00:00Z", "2026-11-16T08:00:00Z", "2026-11-16T12:00:00Z"),
            done("b", "2026-11-10T08:00:00Z", "2026-11-17T08:00:00Z", "2026-11-16T12:00:00Z"),
            done("c", "2026-11-10T08:00:00Z", "2026-11-17T08:00:00Z", null),
            task("d", status = TaskStatus.Pending), task("e", status = TaskStatus.Overdue), task("f", status = TaskStatus.InProgress),
        )
        val s = InsightsLogic.computeStats(tasks, today, utc)
        assertEquals(3, s.completed); assertEquals(1, s.pending); assertEquals(1, s.overdue); assertEquals(1, s.inProgress)
        assertEquals(67.0, s.onTimeRate, 0.0)
        assertEquals(14, s.trend.size)
        assertEquals("2026-11-04", s.trend.first().date); assertEquals("2026-11-17", s.trend.last().date)
        assertEquals(2, s.trend.last().completed)
        assertEquals(1, s.trend[s.trend.size - 2].completed)
    }

    @Test fun onTimeRateIs100WithNothingCompleted() {
        assertEquals(100.0, InsightsLogic.computeStats(listOf(task("a")), today, utc).onTimeRate, 0.0)
    }

    @Test fun turnaroundAveragesHoursWithMinimumOfOne() {
        val now = Instant.parse("2026-11-17T12:00:00Z")
        val tasks = listOf(
            done("a", "2026-11-16T00:00:00Z", "2026-11-17T00:00:00Z", null),
            done("b", "2026-11-17T00:00:00Z", "2026-11-17T00:10:00Z", null),
            done("old", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", null),
        )
        val t = InsightsLogic.computeTurnaround(tasks, now, utc)
        assertEquals(13, t.avgHours)
        assertTrue(t.series.isNotEmpty())
        assertTrue(t.series.any { it.avgHours > 0 })
    }

    @Test fun hoursFormatting() {
        assertEquals("5h", InsightsLogic.formatHours(5))
        assertEquals("3d", InsightsLogic.formatHours(72))
    }
}
