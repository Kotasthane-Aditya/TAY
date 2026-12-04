package co.tay.app.feature.admin.reports

import co.tay.app.core.export.PdfTextMeasurer
import co.tay.app.data.remote.dto.ReportByEmployee
import co.tay.app.data.remote.dto.ReportResponse
import co.tay.app.data.remote.dto.ReportSummary
import co.tay.app.feature.admin.tasks.pctOrDash
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class ReportRatesTest {
    private object M : PdfTextMeasurer { override fun width(text: String, size: Float, bold: Boolean) = text.length * size * 0.5f }

    @Test fun rateNeedsSomethingToMeasure() {
        assertEquals("—", pctOrDash(0.0, 0)); assertEquals("—", pctOrDash(100.0, 0))
        assertEquals("0%", pctOrDash(0.0, 2)); assertEquals("67%", pctOrDash(66.67, 3))
    }

    @Test fun exportsDoNotPrintAMadeUpOnTimeRate() {
        val data = ReportResponse(
            summary = ReportSummary(total = 2, completed = 0, completionRate = 0.0, avgTurnaroundHours = 0.0, overdue = 1, onTimeRate = 0.0),
            byEmployee = listOf(ReportByEmployee("u1", "Asha", 2, 0, 1, 0.0, 0.0)),
        )
        val meta = ReportMeta("Acme", 0xFF4F46E5.toInt(), "f", LocalDateTime.of(2026, 11, 17, 9, 5), ZoneId.of("UTC"))
        val texts = ReportExport.pdf(data, meta, M).build().flatMap { it.texts }.map { it.text }
        assertEquals(1, texts.count { it == "0%" }) // only the completion rate; both on-time cells are dashes
        assertTrue(texts.count { it == "-" } >= 2)
        val sheets = ReportExport.sheets(data, meta)
        val summary = sheets.first { it.name == "Summary" }.rows.toList()
        assertNull(summary.first { it.firstOrNull() == "On-time rate (%)" }[1])
        assertNull(sheets.first { it.name == "By employee" }.rows.toList()[1][4])
    }
}
