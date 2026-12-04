package co.tay.app.feature.admin.tasks

import co.tay.app.core.export.CsvFormatException
import co.tay.app.core.export.CsvParser
import co.tay.app.core.export.TabularRow
import co.tay.app.core.export.XlsxFormatException
import co.tay.app.core.export.XlsxReader
import co.tay.app.core.export.XlsxSheet
import co.tay.app.core.i18n.tr
import co.tay.app.data.remote.dto.BulkCreateRow
import co.tay.app.domain.model.Category
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.InputStreamReader
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.time.LocalDate

/** Columns the importer understands, with the aliases the web template accepts (web `BulkUploadPage.FIELDS`). */
enum class BulkField(val label: String, val required: Boolean, val aliases: List<String>) {
    Title("Title", true, listOf("title", "task", "task title", "task name", "name", "subject", "action item")),
    Description("Description", false, listOf("description", "desc", "details", "detail", "notes", "note")),
    Category("Category", false, listOf("category", "category prefix", "prefix", "department", "dept", "project", "client")),
    Priority("Priority", false, listOf("priority", "prio", "urgency", "importance")),
    DueDate("Due Date", false, listOf("due date", "due", "deadline", "duedate", "due on", "due at", "date")),
    AssigneeEmails("Assignee Emails", false, listOf("assignee emails", "assignee email", "assignees", "assignee", "emails", "email", "assigned to", "owner", "owner email")),
    Tags("Tags", false, listOf("tags", "tag", "labels", "label", "keywords"));

    /** [label] is the column header written to / matched in files (always English); this is the translated name shown in the app. */
    val title: String get() = when (this) {
        Title -> tr("Title"); Description -> tr("Description"); Category -> tr("Category"); Priority -> tr("Priority")
        DueDate -> tr("Due Date"); AssigneeEmails -> tr("Assignee Emails"); Tags -> tr("Tags")
    }
}

/** A spreadsheet read into memory: the header cells and the non-empty data rows (capped at [BulkImport.MAX_ROWS]). */
class ParsedSheet(val fileName: String, val sizeBytes: Long, val headers: List<String>, val rows: List<TabularRow>)

class BulkFileException(message: String) : Exception(message)

/** One data row after column mapping. [rowNumber] is the row in the original file (what the server echoes back in errors). */
data class BulkDraft(val rowNumber: Int, val values: Map<BulkField, String>) {
    operator fun get(f: BulkField) = values[f].orEmpty()
}

object BulkImport {
    const val MAX_BYTES = 5L * 1024 * 1024
    const val MAX_ROWS = 1000
    const val PREVIEW_ROWS = 50

    val CSV_MIME = "text/csv"
    val OPEN_MIME_TYPES = arrayOf(
        "text/csv", "text/comma-separated-values", "application/csv", "text/plain",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel",
    )

    fun norm(s: String): String = s.lowercase().replace(Regex("[_\\-.]+"), " ").replace(Regex("\\s+"), " ").trim()

    /** Header index per field (-1 = not found); each header column is used at most once, aliases in priority order. */
    fun autoMap(headers: List<String>): Map<BulkField, Int> {
        val n = headers.map { norm(it) }
        val used = HashSet<Int>()
        val m = LinkedHashMap<BulkField, Int>()
        for (f in BulkField.entries) {
            var idx = -1
            for (a in f.aliases) {
                idx = n.indices.firstOrNull { n[it] == a && it !in used } ?: -1
                if (idx >= 0) break
            }
            if (idx >= 0) used += idx
            m[f] = idx
        }
        return m
    }

    /** The mapping panel opens by itself when the Title column is missing or some header is not understood. */
    fun needsMapping(headers: List<String>, mapping: Map<BulkField, Int>): Boolean {
        val known = mapping.values.filter { it >= 0 }.toSet()
        return (mapping[BulkField.Title] ?: -1) < 0 || headers.withIndex().any { (i, h) -> h.isNotBlank() && i !in known }
    }

    fun drafts(sheet: ParsedSheet, mapping: Map<BulkField, Int>): List<BulkDraft> = sheet.rows.map { r ->
        BulkDraft(r.number, BulkField.entries.associateWith { f ->
            val idx = mapping[f] ?: -1
            if (idx >= 0) r.cells.getOrNull(idx).orEmpty().trim() else ""
        })
    }

    fun toRequest(d: BulkDraft) = BulkCreateRow(
        rowNumber = d.rowNumber,
        title = d[BulkField.Title],
        description = d[BulkField.Description].ifEmpty { null },
        category = d[BulkField.Category].ifEmpty { null },
        priority = d[BulkField.Priority].ifEmpty { null },
        dueDate = d[BulkField.DueDate].ifEmpty { null },
        assigneeEmails = d[BulkField.AssigneeEmails].ifEmpty { null },
        tags = d[BulkField.Tags].ifEmpty { null },
    )

    // ---------- reading files (streaming; at most MAX_ROWS rows are ever held) ----------

    /**
     * Reads a .csv or .xlsx. [open] may be called more than once (xlsx needs two passes; CSV retries with a legacy encoding).
     * Throws [BulkFileException] with a user-facing message.
     */
    fun parse(fileName: String, sizeBytes: Long, open: () -> InputStream): ParsedSheet {
        if (sizeBytes > MAX_BYTES) throw BulkFileException(tr("File is {size}. The limit is {limit}.", "size" to co.tay.app.core.utilities.Format.bytes(sizeBytes), "limit" to co.tay.app.core.utilities.Format.bytes(MAX_BYTES)))
        val limited = { LimitedInputStream(open(), MAX_BYTES) }
        val kind = kindOf(fileName, open)
        try {
            return when (kind) {
                Kind.Xlsx -> parseXlsx(fileName, sizeBytes, limited)
                Kind.Csv -> parseCsv(fileName, sizeBytes, limited)
                Kind.LegacyXls -> throw BulkFileException(tr("Old .xls files can't be read. Save the sheet as .xlsx or .csv and try again."))
                Kind.Unknown -> throw BulkFileException(tr("Upload a .csv or .xlsx file."))
            }
        } catch (e: BulkFileException) {
            throw e
        } catch (e: XlsxFormatException) {
            throw BulkFileException(e.message ?: tr("Could not read this file."))
        } catch (e: CsvFormatException) {
            throw BulkFileException(e.message ?: tr("Could not read this file."))
        } catch (e: LimitedInputStream.TooLarge) {
            throw BulkFileException(tr("File is larger than {limit}.", "limit" to co.tay.app.core.utilities.Format.bytes(MAX_BYTES)))
        } catch (e: IOException) {
            throw BulkFileException(tr("Could not read this file."))
        }
    }

    private enum class Kind { Csv, Xlsx, LegacyXls, Unknown }

    private fun kindOf(name: String, open: () -> InputStream): Kind {
        val lower = name.lowercase()
        val magic = runCatching { open().use { s -> ByteArray(4).also { s.read(it) } } }.getOrNull()
        val isZip = magic != null && magic[0] == 'P'.code.toByte() && magic[1] == 'K'.code.toByte()
        val isOle = magic != null && magic[0] == 0xD0.toByte() && magic[1] == 0xCF.toByte()
        return when {
            lower.endsWith(".xlsx") || (isZip && !lower.endsWith(".csv")) -> Kind.Xlsx
            lower.endsWith(".xls") || isOle -> Kind.LegacyXls
            lower.endsWith(".csv") || lower.endsWith(".txt") || lower.endsWith(".tsv") || !lower.contains('.') -> Kind.Csv
            else -> Kind.Unknown
        }
    }

    private fun parseXlsx(fileName: String, size: Long, open: () -> InputStream): ParsedSheet {
        val data = XlsxReader.read(open, preferredSheet = "tasks", maxRows = MAX_ROWS + 2)
        return build(fileName, size, data.rows)
    }

    private fun parseCsv(fileName: String, size: Long, open: () -> InputStream): ParsedSheet {
        val delimiter = sniffDelimiter(open)
        fun read(charset: java.nio.charset.Charset, strict: Boolean): List<TabularRow> {
            val decoder = charset.newDecoder().apply {
                if (strict) { onMalformedInput(CodingErrorAction.REPORT); onUnmappableCharacter(CodingErrorAction.REPORT) }
                else { onMalformedInput(CodingErrorAction.REPLACE); onUnmappableCharacter(CodingErrorAction.REPLACE) }
            }
            val rows = ArrayList<TabularRow>()
            open().use { stream ->
                CsvParser.parse(InputStreamReader(stream, decoder).buffered(), delimiter) { row ->
                    if (!row.isBlank) rows += row
                    rows.size <= MAX_ROWS + 1
                }
            }
            return rows
        }
        val rows = try {
            read(Charsets.UTF_8, strict = true)
        } catch (_: CharacterCodingException) {
            read(charset("windows-1252"), strict = false) // Excel on Windows saves "CSV" in the legacy code page
        }
        return build(fileName, size, rows)
    }

    /** Picks `,` `;` or tab from the header line (Excel in many locales writes `;`). */
    fun sniffDelimiter(open: () -> InputStream): Char = runCatching {
        open().use { s ->
            val buf = ByteArray(4096)
            val n = s.read(buf).coerceAtLeast(0)
            sniffDelimiter(String(buf, 0, n, Charsets.ISO_8859_1))
        }
    }.getOrDefault(',')

    fun sniffDelimiter(head: String): Char {
        val line = head.trimStart('\uFEFF', 'ï', '»', '¿').lineSequence().firstOrNull { it.isNotBlank() } ?: return ','
        var quoted = false
        val counts = HashMap<Char, Int>()
        for (ch in line) {
            if (ch == '"') quoted = !quoted
            else if (!quoted && (ch == ',' || ch == ';' || ch == '\t')) counts[ch] = (counts[ch] ?: 0) + 1
        }
        return counts.maxByOrNull { it.value }?.takeIf { it.value > 0 }?.key ?: ','
    }

    private fun build(fileName: String, size: Long, rows: List<TabularRow>): ParsedSheet {
        if (rows.isEmpty()) throw BulkFileException(tr("The file is empty."))
        val headers = rows.first().cells.map { it.trim() }
        val data = rows.drop(1)
        if (data.isEmpty()) throw BulkFileException(tr("No data rows found under the header row."))
        if (data.size > MAX_ROWS) throw BulkFileException(tr("The file has more than {maxRows} rows. The limit is {maxRows} per upload — split it into smaller files.", "maxRows" to MAX_ROWS))
        return ParsedSheet(fileName, size, headers, data)
    }

    // ---------- template ----------

    private fun instructionRowsHeader() = listOf(tr("Column"), tr("How to fill it"))

    /** First two active categories (or the preferred prefixes) for the sample rows, as in the web template. */
    private fun samplePrefix(categories: List<Category>, preferred: String, i: Int): String {
        val active = categories.filter { it.active }
        return active.firstOrNull { it.prefix == preferred }?.prefix ?: active.getOrNull(i)?.prefix ?: preferred
    }

    fun templateRows(categories: List<Category>, today: LocalDate): List<List<String>> {
        val d1 = today.plusDays(7).toString()
        val d2 = today.plusDays(10).toString()
        return listOf(
            BulkField.entries.map { it.label },
            listOf("Prepare onboarding kit for new joiners", "Laptop, ID card and welcome pack", samplePrefix(categories, "HR", 0), "High", d1, "employee@acme.test", "onboarding, q4"),
            listOf("Reconcile vendor invoices", "Match September invoices with purchase orders", samplePrefix(categories, "FIN", 1), "Medium", d2, "employee@acme.test; karan@acme.test", "finance"),
        )
    }

    fun templateSheets(categories: List<Category>, today: LocalDate): List<XlsxSheet> {
        val available = categories.filter { it.active }.joinToString(", ") { "${it.prefix} (${it.name})" }.ifEmpty { "HR, FIN" }
        return listOf(
            XlsxSheet("Tasks", templateRows(categories, today), columnWidths = listOf(36.0, 40.0, 12.0, 10.0, 14.0, 40.0, 24.0)),
            XlsxSheet(
                "Instructions",
                listOf(
                    instructionRowsHeader(),
                    listOf("Title", tr("Required. Short action, e.g. \"Submit audit report\".")),
                    listOf("Description", tr("Optional details.")),
                    listOf("Category", tr("Optional. Category prefix or name. Available: {available}. Tasks get the next number in that category (e.g. HR-0001).", "available" to available)),
                    listOf("Priority", tr("High, Medium or Low. Defaults to Medium.")),
                    listOf("Due Date", tr("yyyy-mm-dd (or a date cell). Date-only deadlines default to 6:00 PM.")),
                    listOf("Assignee Emails", tr("Emails of active employees, separated by ; or ,. Leave blank to assign to yourself.")),
                    listOf("Tags", tr("Optional, separated by commas.")),
                    listOf("", ""),
                    listOf(tr("Limits"), tr("Up to {maxRows} rows and {size} per file. Keep the header row as the first row of the \"Tasks\" sheet.", "maxRows" to MAX_ROWS, "size" to co.tay.app.core.utilities.Format.bytes(MAX_BYTES))),
                ),
                columnWidths = listOf(20.0, 90.0),
            ),
        )
    }

    /** Row, title and the server's messages for every row that failed validation or import. */
    fun errorReportRows(drafts: List<BulkDraft>, failures: Map<Int, List<String>>): List<List<Any?>> =
        listOf(listOf<Any?>(tr("Row number"), tr("Title"), tr("Errors"))) +
            drafts.filter { it.rowNumber in failures }.map { listOf<Any?>(it.rowNumber, it[BulkField.Title], failures.getValue(it.rowNumber).joinToString("; ")) }
}

/** Fails fast instead of reading an unexpectedly huge stream (the picker may not report a size). */
internal class LimitedInputStream(input: InputStream, private val limit: Long) : FilterInputStream(input) {
    class TooLarge : IOException("too large")
    private var count = 0L
    override fun read(): Int = super.read().also { if (it >= 0 && ++count > limit) throw TooLarge() }
    override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, len).also { if (it > 0) { count += it; if (count > limit) throw TooLarge() } }
}
