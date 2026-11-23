package co.tay.app.feature.dashboard

import co.tay.app.data.remote.dto.ProductivityStats
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.task
import co.tay.app.feature.tasks.list.TasksCountText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class InsightsAuditTest {
    private val kolkata = ZoneId.of("Asia/Kolkata")
    private val utc = ZoneId.of("UTC")

    private fun done(id: String, created: String, completed: String, due: String?) =
        task(id, status = TaskStatus.Completed, dueAt = due).copy(createdAt = created, completedAt = completed)

    @Test fun onTimeRateIsHiddenUntilSomethingIsCompleted() {
        assertNull(InsightsLogic.onTimePercent(ProductivityStats(completed = 0, onTimeRate = 100.0)))
        assertEquals(67, InsightsLogic.onTimePercent(ProductivityStats(completed = 3, onTimeRate = 66.7)))
        assertEquals(1, InsightsLogic.onTimePercent(ProductivityStats(completed = 100, onTimeRate = 1.0))) // 1 %, not "100 %"
        assertEquals(0, InsightsLogic.onTimePercent(ProductivityStats(completed = 2, onTimeRate = 0.0)))
    }

    @Test fun trendBucketsByTheDeviceDayNotByUtc() {
        // 20:00 UTC on the 16th is 01:30 on the 17th in India
        val t = done("a", "2026-11-16T20:00:00Z", "2026-11-16T20:00:00Z", null)
        val today = LocalDate.of(2026, 11, 17)
        val ist = InsightsLogic.computeStats(listOf(t), today, kolkata).trend
        val gmt = InsightsLogic.computeStats(listOf(t), today, utc).trend
        assertEquals(1, ist.last().completed); assertEquals(1, ist.last().created); assertEquals(0, ist[12].completed)
        assertEquals(0, gmt.last().completed); assertEquals(1, gmt[12].completed); assertEquals(1, gmt[12].created)
    }

    @Test fun trendCoversExactlyFourteenDaysEndingToday() {
        val s = InsightsLogic.computeStats(emptyList(), LocalDate.of(2026, 3, 2), utc)
        assertEquals(14, s.trend.size); assertEquals("2026-02-17", s.trend.first().date); assertEquals("2026-03-02", s.trend.last().date)
        assertTrue(s.trend.all { it.completed == 0 && it.created == 0 })
        // a task created 14 days ago is outside the window
        val old = task("o").copy(createdAt = "2026-02-16T10:00:00Z")
        assertEquals(0, InsightsLogic.computeStats(listOf(old), LocalDate.of(2026, 3, 2), utc).trend.sumOf { it.created })
    }

    @Test fun onTimeCountsTasksWithoutADueDateAsOnTime() {
        val s = InsightsLogic.computeStats(
            listOf(done("a", "2026-11-01T00:00:00Z", "2026-11-05T10:00:00Z", "2026-11-05T09:00:00Z"), done("b", "2026-11-01T00:00:00Z", "2026-11-05T10:00:00Z", null)),
            LocalDate.of(2026, 11, 17), utc,
        )
        assertEquals(50.0, s.onTimeRate, 0.0)
    }

    @Test fun turnaroundWeeksStartOnMondayLikeTheServerReports() {
        val now = Instant.parse("2026-11-23T12:00:00Z") // a Monday
        val t = InsightsLogic.computeTurnaround(listOf(done("a", "2026-11-22T00:00:00Z", "2026-11-22T10:00:00Z", null)), now, utc)
        // Sunday 22 Nov is the last day of the week that started on Monday 16 Nov (the server's reports and the Accounts cards agree)
        assertEquals("Wk 16 Nov", t.series.first { it.avgHours > 0 }.period); assertEquals(10, t.series.first { it.avgHours > 0 }.avgHours)
        assertEquals(10, t.avgHours)
        assertEquals(t.series.map { it.period }.distinct(), t.series.map { it.period })
    }

    @Test fun turnaroundWindowIsThirtyDays() {
        val now = Instant.parse("2026-11-23T12:00:00Z")
        val inside = done("in", "2026-10-24T00:00:00Z", "2026-10-25T00:00:00Z", null)
        val outside = done("out", "2026-10-01T00:00:00Z", "2026-10-20T00:00:00Z", null)
        assertEquals(24, InsightsLogic.computeTurnaround(listOf(inside, outside), now, utc).avgHours)
        assertEquals(0, InsightsLogic.computeTurnaround(emptyList(), now, utc).avgHours)
    }

    @Test fun categoryBarsAddUpToTheTasksAndFoldTheTail() {
        val names = mapOf("c1" to "Finance", "c2" to "Ops")
        val tasks = List(5) { task("a$it").copy(categoryId = "c1") } + List(2) { task("b$it").copy(categoryId = "c2") } + List(3) { task("u$it") }
        val rows = InsightsLogic.categoryCounts(tasks, { names[it] })
        assertEquals(listOf("Finance" to 5, "Uncategorised" to 3, "Ops" to 2), rows.map { it.name to it.count })
        assertEquals(10, rows.sumOf { it.count })
        // 12 categories of 1 task each -> 7 shown + "Others (5)"
        val many = (1..12).map { task("m$it").copy(categoryId = "k$it") }
        val folded = InsightsLogic.categoryCounts(many, { "Cat $it" })
        assertEquals(8, folded.size); assertEquals("Others (5)", folded.last().name); assertEquals(5, folded.last().count); assertTrue(folded.last().isOthers)
        assertEquals(12, folded.sumOf { it.count })
        assertEquals(emptyList<InsightsLogic.CategoryCount>(), InsightsLogic.categoryCounts(emptyList(), { null }))
    }

    @Test fun taskCountPluralFollowsTheShownNumber() {
        assertEquals("1 task", TasksCountText.of(1, 1)); assertEquals("0 tasks", TasksCountText.of(0, 0))
        assertEquals("1 task", TasksCountText.of(0, 1)) // was "1 tasks" while the total had not arrived
        assertEquals("25 tasks", TasksCountText.of(25, 20)); assertEquals("20 tasks", TasksCountText.of(5, 20))
    }
}
