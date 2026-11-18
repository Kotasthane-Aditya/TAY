package co.tay.app.core.export

import java.io.OutputStream
import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * One worksheet. Cell values may be String, Int/Long/Double/BigDecimal, Boolean, LocalDate, LocalDateTime, Instant or null (empty cell).
 * With [headerRow] the first row is bold on a light fill and frozen. [columnWidths] are in characters (Excel units).
 */
data class XlsxSheet(
    val name: String,
    val rows: Iterable<List<Any?>>,
    val columnWidths: List<Double> = emptyList(),
    val headerRow: Boolean = true,
)

/**
 * Minimal, valid SpreadsheetML (.xlsx) writer using only java.util.zip: [Content_Types].xml, _rels/.rels, xl/workbook.xml (+rels),
 * xl/styles.xml, one xl/worksheets/sheetN.xml per sheet and xl/sharedStrings.xml. Dates/times are real numeric cells with a date
 * format (so Excel can sort and filter them). Strings are XML-escaped and stripped of characters XML 1.0 forbids.
 */
object XlsxWriter {
    const val MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    private const val MAX_ROWS = 1_048_576
    private const val MAX_COLS = 16_384
    private const val MAX_CELL_CHARS = 32_767

    private const val STYLE_DEFAULT = 0
    private const val STYLE_HEADER = 1
    private const val STYLE_DATE = 2
    private const val STYLE_DATETIME = 3

    fun write(out: OutputStream, sheets: List<XlsxSheet>, zone: ZoneId = ZoneId.systemDefault()) {
        require(sheets.isNotEmpty()) { "A workbook needs at least one sheet" }
        val names = uniqueSheetNames(sheets.map { it.name })
        val zip = ZipOutputStream(out.buffered())
        fun entry(path: String, body: (java.io.Writer) -> Unit) {
            zip.putNextEntry(ZipEntry(path))
            val w = zip.writer(Charsets.UTF_8)
            body(w)
            w.flush()
            zip.closeEntry()
        }

        entry("[Content_Types].xml") { w ->
            w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            w.write("""<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">""")
            w.write("""<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>""")
            w.write("""<Default Extension="xml" ContentType="application/xml"/>""")
            w.write("""<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>""")
            sheets.indices.forEach { i ->
                w.write("""<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>""")
            }
            w.write("""<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>""")
            w.write("""<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>""")
            w.write("</Types>")
        }
        entry("_rels/.rels") { w ->
            w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            w.write("""<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">""")
            w.write("""<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>""")
            w.write("</Relationships>")
        }
        entry("xl/workbook.xml") { w ->
            w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            w.write("""<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">""")
            w.write("""<bookViews><workbookView/></bookViews><sheets>""")
            names.forEachIndexed { i, n -> w.write("""<sheet name="${escapeAttr(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>""") }
            w.write("</sheets></workbook>")
        }
        entry("xl/_rels/workbook.xml.rels") { w ->
            w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            w.write("""<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">""")
            sheets.indices.forEach { i ->
                w.write("""<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>""")
            }
            w.write("""<Relationship Id="rId${sheets.size + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>""")
            w.write("""<Relationship Id="rId${sheets.size + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>""")
            w.write("</Relationships>")
        }
        entry("xl/styles.xml") { w -> w.write(STYLES) }

        val shared = LinkedHashMap<String, Int>()
        var sharedRefs = 0
        sheets.forEachIndexed { index, sheet ->
            entry("xl/worksheets/sheet${index + 1}.xml") { w ->
                w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
                w.write("""<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">""")
                w.write("""<sheetViews><sheetView workbookViewId="0"${if (index == 0) " tabSelected=\"1\"" else ""}>""")
                if (sheet.headerRow) w.write("""<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>""")
                w.write("</sheetView></sheetViews>")
                w.write("""<sheetFormatPr defaultRowHeight="15"/>""")
                if (sheet.columnWidths.isNotEmpty()) {
                    w.write("<cols>")
                    sheet.columnWidths.take(MAX_COLS).forEachIndexed { i, width ->
                        w.write("""<col min="${i + 1}" max="${i + 1}" width="${width.coerceIn(2.0, 255.0)}" customWidth="1"/>""")
                    }
                    w.write("</cols>")
                }
                w.write("<sheetData>")
                var rowNo = 0
                for (row in sheet.rows) {
                    rowNo++
                    if (rowNo > MAX_ROWS) break
                    w.write("""<row r="$rowNo">""")
                    val isHeader = sheet.headerRow && rowNo == 1
                    row.take(MAX_COLS).forEachIndexed { c, value ->
                        val ref = columnName(c) + rowNo
                        val cell = encodeCell(value, zone)
                        when (cell) {
                            is Cell.Empty -> if (isHeader) w.write("""<c r="$ref" s="$STYLE_HEADER"/>""")
                            is Cell.Str -> {
                                val id = shared.getOrPut(cell.text) { shared.size }
                                sharedRefs++
                                w.write("""<c r="$ref" t="s"${if (isHeader) " s=\"$STYLE_HEADER\"" else ""}><v>$id</v></c>""")
                            }
                            is Cell.Num -> w.write("""<c r="$ref"${styleAttr(isHeader, cell.style)}><v>${cell.text}</v></c>""")
                            is Cell.Bool -> w.write("""<c r="$ref" t="b"${styleAttr(isHeader, STYLE_DEFAULT)}><v>${if (cell.value) 1 else 0}</v></c>""")
                        }
                    }
                    w.write("</row>")
                }
                w.write("</sheetData></worksheet>")
            }
        }
        entry("xl/sharedStrings.xml") { w ->
            w.write("""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""")
            w.write("""<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="$sharedRefs" uniqueCount="${shared.size}">""")
            for (s in shared.keys) {
                val preserve = s.isNotEmpty() && (s.first().isWhitespace() || s.last().isWhitespace() || s.contains('\n') || s.contains("  "))
                w.write("<si><t${if (preserve) " xml:space=\"preserve\"" else ""}>${escapeText(s)}</t></si>")
            }
            w.write("</sst>")
        }
        zip.finish()
        zip.flush()
    }

    private fun styleAttr(header: Boolean, style: Int) = if (header) " s=\"$STYLE_HEADER\"" else if (style != STYLE_DEFAULT) " s=\"$style\"" else ""

    private sealed interface Cell {
        data object Empty : Cell
        data class Str(val text: String) : Cell
        data class Num(val text: String, val style: Int) : Cell
        data class Bool(val value: Boolean) : Cell
    }

    private fun encodeCell(value: Any?, zone: ZoneId): Cell = when (value) {
        null -> Cell.Empty
        is String -> if (value.isEmpty()) Cell.Empty else Cell.Str(sanitize(value).take(MAX_CELL_CHARS))
        is Boolean -> Cell.Bool(value)
        is Int, is Long, is Short, is Byte -> Cell.Num(value.toString(), STYLE_DEFAULT)
        is Double -> if (value.isNaN() || value.isInfinite()) Cell.Empty else Cell.Num(BigDecimal.valueOf(value).toPlainString(), STYLE_DEFAULT)
        is Float -> if (value.isNaN() || value.isInfinite()) Cell.Empty else Cell.Num(BigDecimal.valueOf(value.toDouble()).toPlainString(), STYLE_DEFAULT)
        is BigDecimal -> Cell.Num(value.toPlainString(), STYLE_DEFAULT)
        is LocalDate -> Cell.Num(dateSerial(value).toString(), STYLE_DATE)
        is LocalDateTime -> Cell.Num(BigDecimal.valueOf(dateTimeSerial(value)).toPlainString(), STYLE_DATETIME)
        is ZonedDateTime -> Cell.Num(BigDecimal.valueOf(dateTimeSerial(value.withZoneSameInstant(zone).toLocalDateTime())).toPlainString(), STYLE_DATETIME)
        is Instant -> Cell.Num(BigDecimal.valueOf(dateTimeSerial(LocalDateTime.ofInstant(value, zone))).toPlainString(), STYLE_DATETIME)
        else -> Cell.Str(sanitize(value.toString()).take(MAX_CELL_CHARS))
    }

    /** Excel serial for a date in the 1900 system (includes Excel's fictional 29 Feb 1900, so serials >= 61 line up with real dates). */
    fun dateSerial(d: LocalDate): Long = java.time.temporal.ChronoUnit.DAYS.between(EPOCH, d)

    fun dateTimeSerial(dt: LocalDateTime): Double {
        val days = dateSerial(dt.toLocalDate()).toDouble()
        val secs = dt.toLocalTime().toSecondOfDay() + dt.nano / 1e9
        return days + secs / 86_400.0
    }

    private val EPOCH: LocalDate = LocalDate.of(1899, 12, 30)

    /** A, B, … Z, AA, AB … for a zero-based column index. */
    fun columnName(index: Int): String {
        var n = index
        val sb = StringBuilder()
        do {
            sb.append(('A' + n % 26)); n = n / 26 - 1
        } while (n >= 0)
        return sb.reverse().toString()
    }

    /** Excel rules: ≤31 chars, none of []:*?/\\, not blank, unique case-insensitively. */
    fun uniqueSheetNames(raw: List<String>): List<String> {
        val used = HashSet<String>()
        return raw.mapIndexed { i, r ->
            var base = r.replace(Regex("[\\[\\]:*?/\\\\]"), " ").trim().trim('\'').take(31).ifBlank { "Sheet${i + 1}" }
            var candidate = base
            var n = 2
            while (!used.add(candidate.lowercase())) {
                val suffix = " ($n)"
                candidate = base.take(31 - suffix.length) + suffix
                n++
            }
            candidate
        }
    }

    /** Removes characters that are illegal in XML 1.0 (control characters other than tab/CR/LF, lone surrogates, U+FFFE/FFFF). */
    private fun sanitize(s: String): String {
        var clean = true
        for (ch in s) if (!legal(ch)) { clean = false; break }
        if (clean) return s
        val sb = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            if (Character.isHighSurrogate(ch) && i + 1 < s.length && Character.isLowSurrogate(s[i + 1])) { sb.append(ch).append(s[i + 1]); i += 2; continue }
            if (legal(ch) && !Character.isSurrogate(ch)) sb.append(ch)
            i++
        }
        return sb.toString()
    }

    private fun legal(ch: Char): Boolean = ch == '\t' || ch == '\n' || ch == '\r' || (ch >= ' ' && ch != '￾' && ch != '￿')

    private fun escapeText(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\r", "&#13;")
    private fun escapeAttr(s: String) = escapeText(s).replace("\"", "&quot;")

    private const val STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>""" +
        """<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">""" +
        """<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\-mm\-dd"/><numFmt numFmtId="165" formatCode="yyyy\-mm\-dd\ hh:mm"/></numFmts>""" +
        """<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>""" +
        """<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>""" +
        """<fill><patternFill patternType="solid"><fgColor rgb="FFE8EBF2"/><bgColor indexed="64"/></patternFill></fill></fills>""" +
        """<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>""" +
        """<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>""" +
        """<cellXfs count="4">""" +
        """<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>""" +
        """<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>""" +
        """<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>""" +
        """<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>""" +
        """</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"""
}
