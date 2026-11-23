package co.tay.app.feature.admin.reports

import co.tay.app.core.export.PdfAlign
import co.tay.app.core.export.PdfColumn
import co.tay.app.core.export.PdfStyle
import co.tay.app.core.export.PdfTableBuilder
import co.tay.app.core.export.PdfTextMeasurer
import co.tay.app.core.export.XlsxSheet
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ReportResponse
import co.tay.app.feature.admin.tasks.fmtHours
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Context printed on every export. */
data class ReportMeta(val orgName: String, val brandArgb: Int, val filters: String, val generatedAt: LocalDateTime, val zone: ZoneId = ZoneId.systemDefault())

/** Builds the PDF / Excel / CSV content of a report (web `buildPdf` / `buildWorkbook`). Pure data, no Android classes. */
object ReportExport {
    private val PDF_DATE = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH)
    private val STAMP = DateTimeFormatter.ofPattern("dd MMM yyyy, HH:mm", Locale.ENGLISH)

    private fun local(iso: String?, zone: ZoneId): LocalDateTime? = Format.parse(iso)?.withZoneSameInstant(zone)?.toLocalDateTime()
    private fun pdfDate(iso: String?, zone: ZoneId) = local(iso, zone)?.format(PDF_DATE) ?: "-"
    private fun num(d: Double): String = if (d % 1.0 == 0.0) d.toLong().toString() else String.format(Locale.US, "%.1f", d)
    private fun rate(d: Double) = "${num(d)}%"
    /** On-time % is only meaningful when something was completed. */
    private fun onTime(d: Double, completed: Int) = if (completed <= 0) "-" else rate(d)

    fun brandColor(hex: String?): Int {
        val h = hex?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) } ?: "#4f46e5"
        return (0xFF000000L or h.substring(1).toLong(16)).toInt()
    }

    fun fileName(ext: String, today: java.time.LocalDate = java.time.LocalDate.now()) = "tasks-report-${today.format(DateTimeFormatter.BASIC_ISO_DATE)}.$ext"

    // ---------- PDF ----------

    fun pdf(data: ReportResponse, meta: ReportMeta, measurer: PdfTextMeasurer): PdfTableBuilder {
        val b = PdfTableBuilder(measurer, PdfStyle(brand = meta.brandArgb))
        b.organisation = meta.orgName
        b.title = "Task performance report"
        b.subtitle = meta.filters
        b.footer = "Generated ${meta.generatedAt.format(STAMP)}"
        val s = data.summary
        val right = PdfAlign.End
        b.addSection(
            "Summary",
            listOf("Total tasks", "Completed", "Completion rate", "Avg turnaround", "Overdue", "On-time rate").map { PdfColumn(it, 1f, right) },
            listOf(listOf(s.total.toString(), s.completed.toString(), rate(s.completionRate), fmtHours(s.avgTurnaroundHours), s.overdue.toString(), onTime(s.onTimeRate, s.completed))),
        )
        b.addSection(
            "By employee",
            listOf(PdfColumn("Employee", 3f), PdfColumn("Assigned", 1f, right), PdfColumn("Completed", 1f, right), PdfColumn("Overdue", 1f, right), PdfColumn("On-time", 1f, right), PdfColumn("Avg turnaround", 1.4f, right)),
            data.byEmployee.map { listOf(it.name, it.assigned.toString(), it.completed.toString(), it.overdue.toString(), onTime(it.onTimeRate, it.completed), fmtHours(it.avgTurnaroundHours)) },
        )
        b.addSection(
            "By category",
            listOf(PdfColumn("Category", 3f), PdfColumn("Assigned", 1f, right), PdfColumn("Completed", 1f, right), PdfColumn("Overdue", 1f, right), PdfColumn("Completion rate", 1.4f, right)),
            data.byCategory.map { listOf(it.name, it.assigned.toString(), it.completed.toString(), it.overdue.toString(), rate(it.completionRate)) },
        )
        b.addSection(
            "Tasks",
            listOf(PdfColumn("Number", 1f), PdfColumn("Title", 4f), PdfColumn("Category", 1.5f), PdfColumn("Assignees", 2.2f), PdfColumn("Priority", 1f), PdfColumn("Status", 1.2f), PdfColumn("Due", 1.3f), PdfColumn("Completed", 1.3f)),
            data.rows.map { listOf(it.number ?: "-", it.title, it.category ?: "-", it.assignees, it.priority.label, it.status.label, pdfDate(it.dueAt, meta.zone), pdfDate(it.completedAt, meta.zone)) },
        )
        return b
    }

    // ---------- Excel ----------

    fun sheets(data: ReportResponse, meta: ReportMeta): List<XlsxSheet> {
        val s = data.summary
        val z = meta.zone
        return listOf(
            XlsxSheet(
                "Summary",
                listOf(
                    listOf("Organisation", meta.orgName), listOf("Report", "Task performance report"), listOf("Filters", meta.filters),
                    listOf("Generated", meta.generatedAt), listOf<Any?>(), listOf("Total tasks", s.total), listOf("Completed", s.completed),
                    listOf("Completion rate (%)", s.completionRate), listOf("Avg turnaround (hours)", s.avgTurnaroundHours), listOf("Overdue", s.overdue),
                    listOf("On-time rate (%)", if (s.completed > 0) s.onTimeRate else null),
                ),
                columnWidths = listOf(24.0, 60.0), headerRow = false,
            ),
            XlsxSheet("Tasks", taskRows(data, z), columnWidths = listOf(12.0, 44.0, 18.0, 28.0, 10.0, 12.0, 18.0, 18.0)),
            XlsxSheet(
                "By employee",
                listOf(listOf<Any?>("Employee", "Assigned", "Completed", "Overdue", "On-time rate (%)", "Avg turnaround (hours)")) +
                    data.byEmployee.map { listOf<Any?>(it.name, it.assigned, it.completed, it.overdue, if (it.completed > 0) it.onTimeRate else null, it.avgTurnaroundHours) },
                columnWidths = listOf(28.0, 10.0, 11.0, 10.0, 16.0, 22.0),
            ),
            XlsxSheet(
                "By category",
                listOf(listOf<Any?>("Category", "Assigned", "Completed", "Overdue", "Completion rate (%)")) +
                    data.byCategory.map { listOf<Any?>(it.name, it.assigned, it.completed, it.overdue, it.completionRate) },
                columnWidths = listOf(28.0, 10.0, 11.0, 10.0, 20.0),
            ),
            XlsxSheet(
                "Trend",
                listOf(listOf<Any?>("Period", "Created", "Completed", "Overdue", "Avg turnaround (hours)")) +
                    data.overdueTrend.map { p -> listOf<Any?>(p.period, p.created, p.completed, p.overdue, data.turnaround.firstOrNull { it.period == p.period }?.avgHours ?: 0.0) },
                columnWidths = listOf(16.0, 10.0, 11.0, 10.0, 22.0),
            ),
        )
    }

    private fun taskRows(data: ReportResponse, zone: ZoneId): List<List<Any?>> =
        listOf(listOf<Any?>("Number", "Title", "Category", "Assignees", "Priority", "Status", "Due date", "Completed at")) +
            data.rows.map { listOf<Any?>(it.number.orEmpty(), it.title, it.category.orEmpty(), it.assignees, it.priority.label, it.status.label, local(it.dueAt, zone), local(it.completedAt, zone)) }

    // ---------- CSV ----------

    /** The task rows (the detailed table), one record per task. */
    fun csv(data: ReportResponse, meta: ReportMeta): List<List<Any?>> = taskRows(data, meta.zone)
}
