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
import co.tay.app.core.i18n.tr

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
        b.title = tr("Task performance report")
        b.subtitle = meta.filters
        b.footer = tr("Generated {format}", "format" to meta.generatedAt.format(STAMP))
        val s = data.summary
        val right = PdfAlign.End
        b.addSection(
            tr("Summary"),
            listOf(tr("Total tasks"), tr("Completed"), tr("Completion rate"), tr("Avg turnaround"), tr("Overdue"), tr("On-time rate")).map { PdfColumn(it, 1f, right) },
            listOf(listOf(s.total.toString(), s.completed.toString(), rate(s.completionRate), fmtHours(s.avgTurnaroundHours), s.overdue.toString(), onTime(s.onTimeRate, s.completed))),
        )
        b.addSection(
            tr("By employee"),
            listOf(PdfColumn(tr("Employee"), 3f), PdfColumn(tr("Assigned"), 1f, right), PdfColumn(tr("Completed"), 1f, right), PdfColumn(tr("Overdue"), 1f, right), PdfColumn(tr("On-time"), 1f, right), PdfColumn(tr("Avg turnaround"), 1.4f, right)),
            data.byEmployee.map { listOf(it.name, it.assigned.toString(), it.completed.toString(), it.overdue.toString(), onTime(it.onTimeRate, it.completed), fmtHours(it.avgTurnaroundHours)) },
        )
        b.addSection(
            tr("By category"),
            listOf(PdfColumn(tr("Category"), 3f), PdfColumn(tr("Assigned"), 1f, right), PdfColumn(tr("Completed"), 1f, right), PdfColumn(tr("Overdue"), 1f, right), PdfColumn(tr("Completion rate"), 1.4f, right)),
            data.byCategory.map { listOf(it.name, it.assigned.toString(), it.completed.toString(), it.overdue.toString(), rate(it.completionRate)) },
        )
        b.addSection(
            tr("Tasks"),
            listOf(PdfColumn(tr("Number"), 1f), PdfColumn(tr("Title"), 4f), PdfColumn(tr("Category"), 1.5f), PdfColumn(tr("Assignees"), 2.2f), PdfColumn(tr("Priority"), 1f), PdfColumn(tr("Status"), 1.2f), PdfColumn(tr("Due"), 1.3f), PdfColumn(tr("Completed"), 1.3f)),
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
                tr("Summary"),
                listOf(
                    listOf(tr("Organisation"), meta.orgName), listOf(tr("Report"), tr("Task performance report")), listOf(tr("Filters"), meta.filters),
                    listOf(tr("Generated"), meta.generatedAt), listOf<Any?>(), listOf(tr("Total tasks"), s.total), listOf(tr("Completed"), s.completed),
                    listOf(tr("Completion rate (%)"), s.completionRate), listOf(tr("Avg turnaround (hours)"), s.avgTurnaroundHours), listOf(tr("Overdue"), s.overdue),
                    listOf(tr("On-time rate (%)"), if (s.completed > 0) s.onTimeRate else null),
                ),
                columnWidths = listOf(24.0, 60.0), headerRow = false,
            ),
            XlsxSheet(tr("Tasks"), taskRows(data, z), columnWidths = listOf(12.0, 44.0, 18.0, 28.0, 10.0, 12.0, 18.0, 18.0)),
            XlsxSheet(
                tr("By employee"),
                listOf(listOf<Any?>(tr("Employee"), tr("Assigned"), tr("Completed"), tr("Overdue"), tr("On-time rate (%)"), tr("Avg turnaround (hours)"))) +
                    data.byEmployee.map { listOf<Any?>(it.name, it.assigned, it.completed, it.overdue, if (it.completed > 0) it.onTimeRate else null, it.avgTurnaroundHours) },
                columnWidths = listOf(28.0, 10.0, 11.0, 10.0, 16.0, 22.0),
            ),
            XlsxSheet(
                tr("By category"),
                listOf(listOf<Any?>(tr("Category"), tr("Assigned"), tr("Completed"), tr("Overdue"), tr("Completion rate (%)"))) +
                    data.byCategory.map { listOf<Any?>(it.name, it.assigned, it.completed, it.overdue, it.completionRate) },
                columnWidths = listOf(28.0, 10.0, 11.0, 10.0, 20.0),
            ),
            XlsxSheet(
                tr("Trend"),
                listOf(listOf<Any?>(tr("Period"), tr("Created"), tr("Completed"), tr("Overdue"), tr("Avg turnaround (hours)"))) +
                    data.overdueTrend.map { p -> listOf<Any?>(p.period, p.created, p.completed, p.overdue, data.turnaround.firstOrNull { it.period == p.period }?.avgHours ?: 0.0) },
                columnWidths = listOf(16.0, 10.0, 11.0, 10.0, 22.0),
            ),
        )
    }

    private fun taskRows(data: ReportResponse, zone: ZoneId): List<List<Any?>> =
        listOf(listOf<Any?>(tr("Number"), tr("Title"), tr("Category"), tr("Assignees"), tr("Priority"), tr("Status"), tr("Due date"), tr("Completed at"))) +
            data.rows.map { listOf<Any?>(it.number.orEmpty(), it.title, it.category.orEmpty(), it.assignees, it.priority.label, it.status.label, local(it.dueAt, zone), local(it.completedAt, zone)) }

    // ---------- CSV ----------

    /** The task rows (the detailed table), one record per task. */
    fun csv(data: ReportResponse, meta: ReportMeta): List<List<Any?>> = taskRows(data, meta.zone)
}
