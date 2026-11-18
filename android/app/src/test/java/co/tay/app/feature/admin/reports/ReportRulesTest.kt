package co.tay.app.feature.admin.reports

import co.tay.app.core.export.CsvParser
import co.tay.app.core.export.CsvWriter
import co.tay.app.core.export.PdfTextMeasurer
import co.tay.app.core.export.XlsxReader
import co.tay.app.core.export.XlsxWriter
import co.tay.app.data.remote.dto.ReportByCategory
import co.tay.app.data.remote.dto.ReportByEmployee
import co.tay.app.data.remote.dto.ReportResponse
import co.tay.app.data.remote.dto.ReportRow
import co.tay.app.data.remote.dto.ReportSummary
import co.tay.app.data.remote.dto.OverdueTrendPoint
import co.tay.app.data.remote.dto.TurnaroundPoint
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class ReportRulesTest {
    private val today = LocalDate.of(2026, 11, 17)

    @Test fun `preset ranges end today and include today`() {
        assertEquals(today.minusDays(6) to today, ReportRules.rangeFor(RangePreset.Days7, null, null, today))
        assertEquals(today.minusDays(29) to today, ReportRules.rangeFor(RangePreset.Days30, null, null, today))
        assertEquals(today.minusDays(89) to today, ReportRules.rangeFor(RangePreset.Days90, null, null, today))
        assertEquals(LocalDate.of(2026, 11, 1) to today, ReportRules.rangeFor(RangePreset.Month, null, null, today))
    }

    @Test fun `custom range needs both dates and from before to`() {
        assertEquals("Pick both dates", ReportRules.buildQuery(ReportFilters(RangePreset.Custom, from = today), today).rangeError)
        val bad = ReportRules.buildQuery(ReportFilters(RangePreset.Custom, from = today, to = today.minusDays(1)), today)
        assertNull(bad.query); assertEquals("\"From\" must be before \"To\"", bad.rangeError)
        val same = ReportRules.buildQuery(ReportFilters(RangePreset.Custom, from = today, to = today), today)
        assertNotNull(same.query); assertNull(same.rangeError)
    }

    @Test fun `query carries every filter and the group by`() {
        val q = ReportRules.buildQuery(
            ReportFilters(RangePreset.Days7, groupBy = GroupBy.Day, categoryIds = setOf("c1"), assigneeIds = setOf("u1", "u2"), priority = Priority.High, status = TaskStatus.Overdue), today,
        ).query!!
        assertEquals("2026-11-11", q.from); assertEquals("2026-11-17", q.to); assertEquals("day", q.groupBy)
        assertEquals(listOf("c1"), q.categoryId); assertEquals(listOf("u1", "u2"), q.assigneeId)
        assertEquals(listOf(Priority.High), q.priority); assertEquals(listOf(TaskStatus.Overdue), q.status)
    }

    @Test fun `default query is the last 30 days by week with no filters`() {
        val q = ReportRules.defaultQuery(today)
        assertEquals("week", q.groupBy); assertEquals("2026-10-19", q.from)
        assertTrue(q.categoryId.isEmpty() && q.assigneeId.isEmpty() && q.priority.isEmpty() && q.status.isEmpty())
    }

    @Test fun `filter summary lists only the active filters`() {
        val q = ReportRules.buildQuery(ReportFilters(RangePreset.Days7, categoryIds = setOf("c1"), priority = Priority.Low), today).query!!
        assertEquals(
            "11 Nov 2026 - 17 Nov 2026 · grouped by week · Categories: HR · Priority: Low",
            ReportRules.filterSummary(q, { "HR" }, { it }),
        )
        assertEquals("11 Nov 2026 - 17 Nov 2026 · grouped by week", ReportRules.filterSummary(ReportRules.buildQuery(ReportFilters(RangePreset.Days7), today).query!!, { it }, { it }))
    }
}

private object FakeMeasurer : PdfTextMeasurer { override fun width(text: String, size: Float, bold: Boolean) = text.length * size * 0.5f }

class ReportExportTest {
    private val data = ReportResponse(
        summary = ReportSummary(total = 3, completed = 2, completionRate = 66.7, avgTurnaroundHours = 12.0, overdue = 1, onTimeRate = 50.0),
        turnaround = listOf(TurnaroundPoint("Wk 03 Nov", 10.0), TurnaroundPoint("Wk 10 Nov", 14.0)),
        overdueTrend = listOf(OverdueTrendPoint("Wk 03 Nov", 1, 1, 2), OverdueTrendPoint("Wk 10 Nov", 0, 1, 1)),
        byEmployee = listOf(ReportByEmployee("u1", "Asha", 2, 1, 1, 50.0, 12.0)),
        byCategory = listOf(ReportByCategory("c1", "HR", 3, 2, 1, 66.7)),
        rows = listOf(
            ReportRow("HR-0001", "Prepare, \"quoted\" kit", "HR", "Asha; Ben", Priority.High, TaskStatus.Completed, "2026-11-10T12:30:00Z", "2026-11-09T08:00:00Z"),
            ReportRow(null, "=cmd()", null, "", Priority.Low, TaskStatus.Pending, null, null),
        ),
    )
    private val zone = ZoneId.of("UTC")
    private val meta = ReportMeta("Acme", 0xFF4F46E5.toInt(), "filters here", LocalDateTime.of(2026, 11, 17, 9, 5), zone)

    @Test fun `pdf has the four sections landscape and every task`() {
        val b = ReportExport.pdf(data, meta, FakeMeasurer)
        assertTrue(b.isLandscape)
        val pages = b.build()
        val texts = pages.flatMap { it.texts }.map { it.text }
        for (t in listOf("Summary", "By employee", "By category", "Tasks", "Task performance report", "Acme", "filters here", "Asha", "HR-0001")) assertTrue("missing $t", t in texts)
        assertTrue("Generated 17 Nov 2026, 09:05" in texts)
        assertTrue("10 Nov 2026" in texts)
        assertTrue("Page 1 of ${pages.size}" in texts)
    }

    @Test fun `excel workbook has the five sheets and typed cells that read back`() {
        val out = ByteArrayOutputStream().also { XlsxWriter.write(it, ReportExport.sheets(data, meta)) }.toByteArray()
        assertEquals(listOf("Summary", "Tasks", "By employee", "By category", "Trend"), XlsxReader.sheetNames { ByteArrayInputStream(out) })
        val tasks = XlsxReader.read({ ByteArrayInputStream(out) }, "Tasks")
        assertEquals(3, tasks.rows.size)
        assertEquals(listOf("HR-0001", "Prepare, \"quoted\" kit", "HR", "Asha; Ben", "High", "Completed", "2026-11-10T12:30", "2026-11-09T08:00"), tasks.rows[1].cells)
        val summary = XlsxReader.read({ ByteArrayInputStream(out) }, "Summary")
        assertEquals(listOf("Total tasks", "3"), summary.rows.first { it.cells[0] == "Total tasks" }.cells)
        val trend = XlsxReader.read({ ByteArrayInputStream(out) }, "Trend")
        assertEquals(listOf("Wk 10 Nov", "1", "1", "0", "14"), trend.rows[2].cells)
    }

    @Test fun `csv holds one row per task and neutralises formulas`() {
        val text = CsvWriter.toString(ReportExport.csv(data, meta), neutralizeFormulas = true)
        val rows = CsvParser.parseAll(text)
        assertEquals(3, rows.size)
        assertEquals("Prepare, \"quoted\" kit", rows[1][1])
        assertEquals("'=cmd()", rows[2][1])
        assertEquals("2026-11-10 12:30", rows[1][6])
    }

    @Test fun `brand colour parsing falls back for bad input`() {
        assertEquals(0xFF112233.toInt(), ReportExport.brandColor("#112233"))
        assertEquals(0xFF4F46E5.toInt(), ReportExport.brandColor("red"))
        assertEquals(0xFF4F46E5.toInt(), ReportExport.brandColor(null))
    }
}
