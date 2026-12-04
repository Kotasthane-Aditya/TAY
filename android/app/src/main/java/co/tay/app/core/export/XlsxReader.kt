package co.tay.app.core.export

import java.io.FilterInputStream
import java.io.InputStream
import java.math.BigDecimal
import java.math.MathContext
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.zip.ZipInputStream
import co.tay.app.core.i18n.tr

class XlsxFormatException(message: String) : IllegalArgumentException(message)

/** Result of reading one worksheet. [truncated] = more non-empty rows existed beyond the requested maximum. */
class XlsxSheetData(val sheetName: String, val rows: List<TabularRow>, val truncated: Boolean)

/**
 * Streaming .xlsx reader (java.util.zip + the tiny pull tokenizer, so it also runs in plain JVM tests). It never inflates the whole
 * workbook into memory: shared strings / styles / workbook metadata are read first (small parts), then the chosen worksheet is
 * streamed row by row and reading stops at [maxRows] non-empty rows. Supports shared strings, inline strings, rich text, formula
 * string results, booleans, numbers and Excel date serials (1900 and 1904 systems). Dates are returned as `yyyy-MM-dd` or
 * `yyyy-MM-ddTHH:mm`, whole numbers without a decimal point.
 *
 * The source is passed as an opener because a ZIP stream is sequential and the worksheet usually precedes sharedStrings.xml.
 */
object XlsxReader {
    private const val MAX_PART_BYTES = 64L * 1024 * 1024
    private const val MAX_COLUMNS = 256

    fun read(open: () -> InputStream, preferredSheet: String? = null, maxRows: Int = Int.MAX_VALUE): XlsxSheetData {
        val book = readBookParts(open)
        val target = chooseSheet(book, preferredSheet)
        return open().use { raw ->
            val zip = ZipInputStream(raw.buffered())
            var entry = zip.nextEntry
            while (entry != null) {
                if (normalize(entry.name) == target.path) {
                    return@use readSheet(BoundedInputStream(zip, MAX_PART_BYTES), book, target.name, maxRows)
                }
                entry = zip.nextEntry
            }
            throw XlsxFormatException(tr("The workbook has no worksheet data"))
        }
    }

    /** Sheet names in workbook order (for pickers). */
    fun sheetNames(open: () -> InputStream): List<String> = readBookParts(open).sheets.map { it.name }

    // ---------- workbook parts ----------

    private class SheetRef(val name: String, val path: String)

    private class Book(
        val sheets: List<SheetRef>,
        val sharedStrings: List<String>,
        val dateStyles: BooleanArray,
        val date1904: Boolean,
        val fallbackSheetPath: String?,
    )

    private fun normalize(path: String) = path.trimStart('/').replace('\\', '/')

    private fun readBookParts(open: () -> InputStream): Book {
        var workbookSheets = emptyList<Pair<String, String>>() // name to rId
        var rels = emptyMap<String, String>()
        var shared = emptyList<String>()
        var dateStyles = BooleanArray(0)
        var date1904 = false
        var firstSheetPath: String? = null
        var sawZipEntry = false
        open().use { raw ->
            val zip = ZipInputStream(raw.buffered())
            var entry = zip.nextEntry
            while (entry != null) {
                sawZipEntry = true
                val name = normalize(entry.name)
                val part = BoundedInputStream(zip, MAX_PART_BYTES)
                when {
                    name == "xl/workbook.xml" -> {
                        val (s, d) = parseWorkbook(part)
                        workbookSheets = s; date1904 = d
                    }
                    name == "xl/_rels/workbook.xml.rels" -> rels = parseRels(part)
                    name == "xl/sharedstrings.xml" || name == "xl/sharedStrings.xml" -> shared = parseSharedStrings(part)
                    name == "xl/styles.xml" -> dateStyles = parseStyles(part)
                    firstSheetPath == null && name.startsWith("xl/worksheets/") && name.endsWith(".xml") -> firstSheetPath = name
                }
                entry = zip.nextEntry
            }
        }
        if (!sawZipEntry) throw XlsxFormatException(tr("This is not a valid .xlsx file"))
        val sheets = workbookSheets.mapNotNull { (n, rid) ->
            val target = rels[rid] ?: return@mapNotNull null
            val path = if (target.startsWith("/")) normalize(target) else normalize("xl/$target")
            SheetRef(n, path)
        }
        return Book(sheets, shared, dateStyles, date1904, firstSheetPath)
    }

    private fun chooseSheet(book: Book, preferred: String?): SheetRef {
        if (book.sheets.isNotEmpty()) {
            return book.sheets.firstOrNull { preferred != null && it.name.equals(preferred, ignoreCase = true) } ?: book.sheets.first()
        }
        val path = book.fallbackSheetPath ?: throw XlsxFormatException(tr("The workbook has no worksheets"))
        return SheetRef("Sheet1", path)
    }

    private fun parseWorkbook(input: InputStream): Pair<List<Pair<String, String>>, Boolean> {
        val x = MiniXml(input.reader(Charsets.UTF_8))
        val sheets = ArrayList<Pair<String, String>>()
        var date1904 = false
        while (true) {
            when (x.next()) {
                MiniXml.Event.START -> when (x.name) {
                    "sheet" -> sheets += (x.attr("name") ?: "Sheet${sheets.size + 1}") to (x.attr("id") ?: "")
                    "workbookPr" -> date1904 = x.attr("date1904").let { it == "1" || it.equals("true", true) }
                }
                MiniXml.Event.EOF -> return sheets to date1904
                else -> Unit
            }
        }
    }

    private fun parseRels(input: InputStream): Map<String, String> {
        val x = MiniXml(input.reader(Charsets.UTF_8))
        val map = HashMap<String, String>()
        while (true) {
            when (x.next()) {
                MiniXml.Event.START -> if (x.name == "Relationship") {
                    val id = x.attr("Id"); val target = x.attr("Target")
                    if (id != null && target != null) map[id] = target
                }
                MiniXml.Event.EOF -> return map
                else -> Unit
            }
        }
    }

    private fun parseSharedStrings(input: InputStream): List<String> {
        val x = MiniXml(input.reader(Charsets.UTF_8))
        val out = ArrayList<String>()
        val sb = StringBuilder()
        var inSi = false
        var inT = false
        var skipDepth = 0 // inside <rPh> phonetic runs
        while (true) {
            when (x.next()) {
                MiniXml.Event.START -> when (x.name) {
                    "si" -> { inSi = true; sb.setLength(0) }
                    "rPh", "phoneticPr" -> if (x.name == "rPh") skipDepth++
                    "t" -> if (inSi && skipDepth == 0) inT = true
                }
                MiniXml.Event.END -> when (x.name) {
                    "si" -> { out += sb.toString(); inSi = false }
                    "rPh" -> skipDepth = (skipDepth - 1).coerceAtLeast(0)
                    "t" -> inT = false
                }
                MiniXml.Event.TEXT -> if (inT) sb.append(x.text)
                MiniXml.Event.EOF -> return out
            }
        }
    }

    /** Which cell style indexes (cellXfs) are date/time formats. */
    private fun parseStyles(input: InputStream): BooleanArray {
        val x = MiniXml(input.reader(Charsets.UTF_8))
        val customDate = HashMap<Int, Boolean>()
        val xfIsDate = ArrayList<Boolean>()
        var inCellXfs = false
        while (true) {
            when (x.next()) {
                MiniXml.Event.START -> when (x.name) {
                    "numFmt" -> {
                        val id = x.attr("numFmtId")?.toIntOrNull()
                        if (id != null) customDate[id] = isDateFormatCode(x.attr("formatCode").orEmpty())
                    }
                    "cellXfs" -> inCellXfs = true
                    "xf" -> if (inCellXfs) {
                        val id = x.attr("numFmtId")?.toIntOrNull() ?: 0
                        xfIsDate += customDate[id] ?: isBuiltinDateFormat(id)
                    }
                }
                MiniXml.Event.END -> if (x.name == "cellXfs") inCellXfs = false
                MiniXml.Event.EOF -> return xfIsDate.toBooleanArray()
                else -> Unit
            }
        }
    }

    internal fun isBuiltinDateFormat(id: Int) = id in 14..22 || id in 27..36 || id in 45..47 || id in 50..58

    internal fun isDateFormatCode(code: String): Boolean {
        if (code.equals("general", ignoreCase = true)) return false
        var i = 0
        var found = false
        while (i < code.length) {
            val c = code[i]
            when {
                c == '"' -> { i = code.indexOf('"', i + 1).let { if (it < 0) code.length else it } }
                c == '[' -> {
                    val end = code.indexOf(']', i).let { if (it < 0) code.length - 1 else it }
                    val inner = code.substring(i + 1, end).lowercase()
                    // elapsed-time brackets count as time formats
                    if (inner.startsWith("h") || inner.startsWith("m") || inner.startsWith("s")) found = true
                    i = end
                }
                c == '\\' || c == '_' || c == '*' -> i++ // next char is a literal / padding
                c.lowercaseChar() in "ymdhs" -> found = true
            }
            i++
        }
        return found
    }

    // ---------- worksheet ----------

    private fun readSheet(input: InputStream, book: Book, sheetName: String, maxRows: Int): XlsxSheetData {
        val x = MiniXml(input.reader(Charsets.UTF_8))
        val rows = ArrayList<TabularRow>()
        var truncated = false

        var rowNumber = 0
        var cells = ArrayList<String>()
        var anyValue = false
        var colIndex = 0
        // current cell
        var cellType = ""
        var cellStyle = -1
        var cellCol = 0
        var inV = false
        var inIs = false
        var inT = false
        var skipDepth = 0
        val vText = StringBuilder()
        val isText = StringBuilder()

        fun setCell(col: Int, value: String) {
            if (col >= MAX_COLUMNS) return
            while (cells.size <= col) cells.add("")
            cells[col] = value
            if (value.isNotBlank()) anyValue = true
        }

        while (true) {
            when (x.next()) {
                MiniXml.Event.START -> when (x.name) {
                    "row" -> {
                        rowNumber = x.attr("r")?.toIntOrNull() ?: (rowNumber + 1)
                        cells = ArrayList(); anyValue = false; colIndex = 0
                    }
                    "c" -> {
                        cellType = x.attr("t").orEmpty()
                        cellStyle = x.attr("s")?.toIntOrNull() ?: -1
                        cellCol = x.attr("r")?.let { columnIndex(it) } ?: colIndex
                        vText.setLength(0); isText.setLength(0)
                    }
                    "v" -> inV = true
                    "is" -> inIs = true
                    "rPh" -> skipDepth++
                    "t" -> if (inIs && skipDepth == 0) inT = true
                }
                MiniXml.Event.TEXT -> {
                    if (inV) vText.append(x.text)
                    else if (inT) isText.append(x.text)
                }
                MiniXml.Event.END -> when (x.name) {
                    "v" -> inV = false
                    "t" -> inT = false
                    "is" -> inIs = false
                    "rPh" -> skipDepth = (skipDepth - 1).coerceAtLeast(0)
                    "c" -> {
                        val value = when (cellType) {
                            "s" -> vText.toString().trim().toIntOrNull()?.let { book.sharedStrings.getOrNull(it) }.orEmpty()
                            "inlineStr" -> isText.toString()
                            "str", "e" -> vText.toString()
                            "b" -> if (vText.toString().trim() == "1") "true" else "false"
                            "d" -> vText.toString().trim()
                            else -> numeric(vText.toString().trim(), cellStyle, book)
                        }
                        setCell(cellCol, value)
                        colIndex = cellCol + 1
                    }
                    "row" -> if (anyValue) {
                        if (rows.size >= maxRows) { truncated = true; return XlsxSheetData(sheetName, rows, true) }
                        rows += TabularRow(rowNumber, cells)
                    }
                }
                MiniXml.Event.EOF -> return XlsxSheetData(sheetName, rows, truncated)
            }
        }
    }

    private fun numeric(raw: String, style: Int, book: Book): String {
        if (raw.isEmpty()) return ""
        val d = raw.toDoubleOrNull() ?: return raw
        if (d.isNaN() || d.isInfinite()) return raw
        if (style in book.dateStyles.indices && book.dateStyles[style]) {
            serialToDateTime(d, book.date1904)?.let { return formatDate(it) }
        }
        return plainNumber(d)
    }

    internal fun plainNumber(d: Double): String {
        val bd = BigDecimal(d).round(MathContext(15)).stripTrailingZeros()
        return if (bd.signum() == 0) "0" else bd.toPlainString()
    }

    /** `yyyy-MM-dd`, or `yyyy-MM-ddTHH:mm` when there is a time of day (rounded to the nearest minute, like the web importer). */
    internal fun formatDate(dt: LocalDateTime): String {
        val rounded = dt.plusSeconds(30).withSecond(0).withNano(0)
        val date = rounded.toLocalDate().toString()
        return if (rounded.hour == 0 && rounded.minute == 0) date else "${date}T%02d:%02d".format(rounded.hour, rounded.minute)
    }

    /** Excel serial → date-time. Handles the 1900 system (with its phantom 29 Feb 1900) and the 1904 system. */
    fun serialToDateTime(serial: Double, date1904: Boolean = false): LocalDateTime? {
        if (serial < 0 || serial > 2_958_465) return null // 9999-12-31
        val whole = Math.floor(serial).toLong()
        val frac = serial - whole
        val date: LocalDate = if (date1904) {
            LocalDate.of(1904, 1, 1).plusDays(whole)
        } else {
            // serial 60 is the non-existent 1900-02-29; serials >= 61 map from 1899-12-30, below 60 from 1899-12-31
            if (whole < 60) LocalDate.of(1899, 12, 31).plusDays(whole) else LocalDate.of(1899, 12, 30).plusDays(whole)
        }
        val nanos = Math.round(frac * 86_400_000.0) * 1_000_000L
        return date.atStartOfDay().plusNanos(nanos)
    }

    /** `C5` → 2 (zero-based column), `AA1` → 26. */
    internal fun columnIndex(ref: String): Int {
        var n = 0
        for (ch in ref) {
            if (ch in 'A'..'Z') n = n * 26 + (ch - 'A' + 1)
            else if (ch in 'a'..'z') n = n * 26 + (ch - 'a' + 1)
            else break
        }
        return (n - 1).coerceAtLeast(0)
    }

    /** Fails instead of inflating forever (zip-bomb guard) and never closes the shared ZipInputStream. */
    private class BoundedInputStream(input: InputStream, private val limit: Long) : FilterInputStream(input) {
        private var count = 0L
        override fun read(): Int {
            val b = super.read()
            if (b >= 0 && ++count > limit) throw XlsxFormatException(tr("This spreadsheet is too large to import"))
            return b
        }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            val n = super.read(b, off, len)
            if (n > 0) { count += n; if (count > limit) throw XlsxFormatException(tr("This spreadsheet is too large to import")) }
            return n
        }
        override fun close() { /* keep the underlying zip stream open */ }
    }
}
