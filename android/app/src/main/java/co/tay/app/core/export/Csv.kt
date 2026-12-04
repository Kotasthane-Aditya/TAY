package co.tay.app.core.export

import java.io.OutputStream
import java.io.Reader
import java.io.StringReader
import java.io.StringWriter
import java.io.Writer
import java.math.BigDecimal
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import co.tay.app.core.i18n.tr

/** One non-empty record read from a CSV/XLSX file. [number] is the 1-based record (CSV) or sheet row (XLSX) number. */
class TabularRow(val number: Int, val cells: List<String>) {
    val isBlank: Boolean get() = cells.all { it.isBlank() }
    override fun toString() = "TabularRow($number, $cells)"
}

class CsvFormatException(message: String) : IllegalArgumentException(message)

/** RFC 4180 writer. Fields containing the delimiter, a quote, CR or LF are quoted; quotes are doubled; records end with CRLF. */
object CsvWriter {
    private val DATE_TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
    private val NUMBER = Regex("[-+]?\\d+([.,]\\d+)?")

    /** Converts a cell value to its CSV text (before quoting). */
    fun format(value: Any?, zone: ZoneId = ZoneId.systemDefault()): String = when (value) {
        null -> ""
        is String -> value
        is Boolean -> value.toString()
        is Int, is Long, is Short, is Byte -> value.toString()
        is Float -> plain(value.toDouble())
        is Double -> plain(value)
        is BigDecimal -> value.stripTrailingZeros().toPlainString()
        is LocalDate -> value.toString()
        is LocalDateTime -> value.format(DATE_TIME)
        is Instant -> LocalDateTime.ofInstant(value, zone).format(DATE_TIME)
        else -> value.toString()
    }

    private fun plain(d: Double): String = if (d.isNaN() || d.isInfinite()) "" else BigDecimal.valueOf(d).stripTrailingZeros().toPlainString()

    /**
     * Spreadsheet applications execute text starting with = + - @ as a formula (CSV injection). When [neutralizeFormulas] is on,
     * such *string* cells get a leading apostrophe; genuine numbers are left alone.
     */
    fun neutralize(text: String): String {
        if (text.isEmpty()) return text
        val c = text[0]
        if (c == '=' || c == '+' || c == '-' || c == '@' || c == '\t' || c == '\r') {
            if (NUMBER.matches(text)) return text
            return "'$text"
        }
        return text
    }

    fun escape(field: String, delimiter: Char = ','): String {
        val needsQuotes = field.any { it == delimiter || it == '"' || it == '\n' || it == '\r' } || field.startsWith(" ") || field.endsWith(" ")
        return if (needsQuotes) "\"" + field.replace("\"", "\"\"") + "\"" else field
    }

    fun write(
        out: Writer,
        rows: Iterable<List<Any?>>,
        delimiter: Char = ',',
        bom: Boolean = false,
        neutralizeFormulas: Boolean = false,
        zone: ZoneId = ZoneId.systemDefault(),
    ) {
        if (bom) out.write('\uFEFF'.code)
        for (row in rows) {
            row.forEachIndexed { i, v ->
                if (i > 0) out.write(delimiter.code)
                var text = format(v, zone)
                if (neutralizeFormulas && v is String) text = neutralize(text)
                out.write(escape(text, delimiter))
            }
            out.write("\r\n")
        }
        out.flush()
    }

    /** UTF-8 stream with BOM (so Excel detects the encoding). */
    fun write(
        out: OutputStream,
        rows: Iterable<List<Any?>>,
        delimiter: Char = ',',
        bom: Boolean = true,
        neutralizeFormulas: Boolean = false,
    ) {
        val w = out.bufferedWriter(Charsets.UTF_8)
        write(w, rows, delimiter, bom, neutralizeFormulas)
        w.flush()
    }

    fun toString(rows: Iterable<List<Any?>>, delimiter: Char = ',', neutralizeFormulas: Boolean = false): String =
        StringWriter().also { write(it, rows, delimiter, false, neutralizeFormulas) }.toString()
}

/**
 * Streaming RFC 4180 reader: quoted fields (embedded delimiters, doubled quotes, line breaks), CR / LF / CRLF endings, a leading
 * UTF-8 BOM, and a missing final newline. Lenient with stray quotes. Never holds more than one record in memory.
 */
object CsvParser {
    private const val MAX_FIELD = 1_000_000

    /** Calls [onRow] for each record; return false from it to stop early. A blank line is reported as a single empty cell. */
    fun parse(reader: Reader, delimiter: Char = ',', onRow: (TabularRow) -> Boolean) {
        val input = if (reader.markSupported()) reader else java.io.BufferedReader(reader)
        var first = true
        val cells = ArrayList<String>()
        val field = StringBuilder()
        var inQuotes = false
        var afterQuote = false // just closed a quoted section
        var hasContent = false // anything seen since the record started
        var number = 0

        fun endField() { cells += field.toString(); field.setLength(0); afterQuote = false }
        fun endRecord(): Boolean {
            endField()
            number++
            val row = TabularRow(number, ArrayList(cells))
            cells.clear()
            hasContent = false
            return onRow(row)
        }

        while (true) {
            val ch = input.read()
            if (ch == -1) break
            var c = ch.toChar()
            if (first) {
                first = false
                if (c == '\uFEFF') continue
            }
            if (inQuotes) {
                if (c == '"') {
                    input.mark(1)
                    val next = input.read()
                    if (next == '"'.code) field.append('"')
                    else {
                        inQuotes = false; afterQuote = true
                        if (next != -1) input.reset()
                    }
                } else field.append(c)
                if (field.length > MAX_FIELD) throw CsvFormatException(tr("A field is longer than {max} characters", "max" to MAX_FIELD))
                continue
            }
            when {
                c == '"' && field.isEmpty() && !afterQuote -> { inQuotes = true; hasContent = true }
                c == delimiter -> { endField(); hasContent = true }
                c == '\r' || c == '\n' -> {
                    if (c == '\r') {
                        input.mark(1)
                        val next = input.read()
                        if (next != '\n'.code && next != -1) input.reset()
                    }
                    if (!endRecord()) return
                }
                else -> {
                    field.append(c); hasContent = true
                    if (field.length > MAX_FIELD) throw CsvFormatException(tr("A field is longer than {max} characters", "max" to MAX_FIELD))
                }
            }
        }
        if (hasContent || field.isNotEmpty() || cells.isNotEmpty() || inQuotes) endRecord()
    }

    fun parseAll(text: String, delimiter: Char = ','): List<List<String>> {
        val out = ArrayList<List<String>>()
        parse(StringReader(text), delimiter) { out += it.cells; true }
        return out
    }
}
