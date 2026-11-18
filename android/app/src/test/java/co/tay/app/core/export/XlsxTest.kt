package co.tay.app.core.export

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

class XlsxTest {
    private fun write(vararg sheets: XlsxSheet): ByteArray = ByteArrayOutputStream().also { XlsxWriter.write(it, sheets.toList()) }.toByteArray()
    private fun read(bytes: ByteArray, sheet: String? = null, max: Int = Int.MAX_VALUE) = XlsxReader.read({ ByteArrayInputStream(bytes) }, sheet, max)

    private fun zipOf(vararg parts: Pair<String, String>): ByteArray = ByteArrayOutputStream().also { bo ->
        ZipOutputStream(bo).use { z -> parts.forEach { (n, c) -> z.putNextEntry(ZipEntry(n)); z.write(c.toByteArray()); z.closeEntry() } }
    }.toByteArray()

    @Test fun `written workbook is a well formed package with the expected parts`() {
        val bytes = write(XlsxSheet("Tasks", listOf(listOf("Title"), listOf("x"))))
        val names = ArrayList<String>()
        ZipInputStream(ByteArrayInputStream(bytes)).use { z -> var e = z.nextEntry; while (e != null) { names += e.name; e = z.nextEntry } }
        assertEquals("[Content_Types].xml", names.first())
        for (n in listOf("_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/sharedStrings.xml")) assertTrue("missing $n", n in names)
        // every part is well-formed XML for our own tokenizer (tag balance)
        ZipInputStream(ByteArrayInputStream(bytes)).use { z ->
            var e = z.nextEntry
            while (e != null) {
                val x = MiniXml(z.readBytes().inputStream().reader())
                var depth = 0
                while (true) when (x.next()) { MiniXml.Event.START -> depth++; MiniXml.Event.END -> depth--; MiniXml.Event.EOF -> break; else -> Unit }
                assertEquals("unbalanced ${e.name}", 0, depth)
                e = z.nextEntry
            }
        }
    }

    @Test fun `round trip of strings numbers booleans and dates`() {
        val rows = listOf(
            listOf("Name", "Count", "Rate", "Done", "Due", "At"),
            listOf("Alpha & <Beta>", 42, 3.5, true, LocalDate.of(2026, 3, 5), LocalDateTime.of(2026, 3, 5, 14, 30)),
            listOf("  spaced  ", 0, -1.25, false, LocalDate.of(2024, 2, 29), LocalDateTime.of(2026, 12, 31, 0, 0)),
            listOf("multi\nline", null, 0.1 + 0.2, null, null, null),
        )
        val data = read(write(XlsxSheet("Tasks", rows)))
        assertEquals("Tasks", data.sheetName)
        assertEquals(listOf("Name", "Count", "Rate", "Done", "Due", "At"), data.rows[0].cells)
        assertEquals(listOf("Alpha & <Beta>", "42", "3.5", "true", "2026-03-05", "2026-03-05T14:30"), data.rows[1].cells)
        assertEquals(listOf("  spaced  ", "0", "-1.25", "false", "2024-02-29", "2026-12-31"), data.rows[2].cells)
        assertEquals("multi\nline", data.rows[3].cells[0])
        assertEquals("0.3", data.rows[3].cells[2]) // 15 significant digits, like Excel's display
        assertFalse(data.truncated)
    }

    @Test fun `empty cells keep column positions`() {
        val data = read(write(XlsxSheet("S", listOf(listOf("a", null, "c"), listOf(null, "b")))))
        assertEquals(listOf("a", "", "c"), data.rows[0].cells)
        assertEquals(listOf("", "b"), data.rows[1].cells)
    }

    @Test fun `illegal xml characters are stripped and surrogate pairs survive`() {
        val data = read(write(XlsxSheet("S", listOf(listOf("a\u0000b\u0007c😀d")))))
        assertEquals("abc😀d", data.rows[0].cells[0])
    }

    @Test fun `multiple sheets can be read by name and fall back to the first`() {
        val bytes = write(XlsxSheet("Summary", listOf(listOf("k", "v"))), XlsxSheet("Tasks", listOf(listOf("Title"), listOf("t1"))))
        assertEquals("Tasks", read(bytes, "tasks").sheetName)
        assertEquals("t1", read(bytes, "tasks").rows[1].cells[0])
        assertEquals("Summary", read(bytes, "missing").sheetName)
        assertEquals(listOf("Summary", "Tasks"), XlsxReader.sheetNames { ByteArrayInputStream(bytes) })
    }

    @Test fun `sheet names are made valid and unique`() {
        assertEquals(listOf("A B", "a b (2)", "Sheet3"), XlsxWriter.uniqueSheetNames(listOf("A/B", "a b", "")))
        assertEquals(31, XlsxWriter.uniqueSheetNames(listOf("x".repeat(80))).first().length)
    }

    @Test fun `max rows truncates and reports it`() {
        val rows = (1..10).map { listOf("r$it") }
        val data = read(write(XlsxSheet("S", rows, headerRow = false)), max = 4)
        assertEquals(4, data.rows.size)
        assertTrue(data.truncated)
        assertFalse(read(write(XlsxSheet("S", rows, headerRow = false)), max = 10).truncated)
    }

    @Test fun `column names`() {
        assertEquals("A", XlsxWriter.columnName(0)); assertEquals("Z", XlsxWriter.columnName(25))
        assertEquals("AA", XlsxWriter.columnName(26)); assertEquals("AZ", XlsxWriter.columnName(51))
        assertEquals("BA", XlsxWriter.columnName(52)); assertEquals("XFD", XlsxWriter.columnName(16383))
        assertEquals(0, XlsxReader.columnIndex("A1")); assertEquals(26, XlsxReader.columnIndex("AA10")); assertEquals(16383, XlsxReader.columnIndex("XFD1"))
    }

    @Test fun `date serials follow the 1900 and 1904 systems`() {
        assertEquals(LocalDateTime.of(2026, 3, 5, 0, 0), XlsxReader.serialToDateTime(46086.0))
        assertEquals(46086L, XlsxWriter.dateSerial(LocalDate.of(2026, 3, 5)))
        assertEquals(LocalDateTime.of(1900, 3, 1, 0, 0), XlsxReader.serialToDateTime(61.0))
        assertEquals(LocalDateTime.of(1900, 1, 1, 0, 0), XlsxReader.serialToDateTime(1.0))
        assertEquals(LocalDateTime.of(2000, 1, 1, 12, 0), XlsxReader.serialToDateTime(36526.5))
        assertEquals(LocalDateTime.of(2026, 3, 5, 0, 0), XlsxReader.serialToDateTime(46086.0 - 1462.0, date1904 = true))
        assertEquals(null, XlsxReader.serialToDateTime(-1.0))
        assertEquals("2026-03-05T14:30", XlsxReader.formatDate(LocalDateTime.of(2026, 3, 5, 14, 29, 40)))
        assertEquals("2026-03-06", XlsxReader.formatDate(LocalDateTime.of(2026, 3, 5, 23, 59, 40)))
    }

    @Test fun `date format code detection`() {
        assertTrue(XlsxReader.isDateFormatCode("yyyy-mm-dd"))
        assertTrue(XlsxReader.isDateFormatCode("[\$-409]d-mmm-yy"))
        assertTrue(XlsxReader.isDateFormatCode("h:mm AM/PM"))
        assertTrue(XlsxReader.isDateFormatCode("[h]:mm:ss"))
        assertFalse(XlsxReader.isDateFormatCode("0.00"))
        assertFalse(XlsxReader.isDateFormatCode("General"))
        assertFalse(XlsxReader.isDateFormatCode("#,##0.00 \"days\""))
        assertFalse(XlsxReader.isDateFormatCode("0.00\\d"))
        assertTrue(XlsxReader.isBuiltinDateFormat(14)); assertFalse(XlsxReader.isBuiltinDateFormat(2))
    }

    @Test fun `reads excel style workbook with sharedStrings after the sheet inline strings and sparse cells`() {
        val bytes = zipOf(
            "[Content_Types].xml" to "<Types/>",
            "xl/workbook.xml" to """<workbook xmlns="x" xmlns:r="r"><workbookPr date1904="0"/><sheets><sheet name="Data" sheetId="1" r:id="rId7"/></sheets></workbook>""",
            "xl/_rels/workbook.xml.rels" to """<Relationships><Relationship Id="rId7" Type="t" Target="/xl/worksheets/sheet9.xml"/></Relationships>""",
            "xl/worksheets/sheet9.xml" to """<?xml version="1.0"?><x:worksheet xmlns:x="m"><x:sheetData>
                <x:row r="2"><x:c r="A2" t="s"><x:v>0</x:v></x:c><x:c r="C2" s="1"><x:v>46086</x:v></x:c><x:c r="D2" t="inlineStr"><x:is><x:r><x:t>in</x:t></x:r><x:r><x:t>line</x:t></x:r></x:is></x:c></x:row>
                <x:row r="3"/><x:row r="4"><x:c r="B4" s="2"><x:v>46086.75</x:v></x:c><x:c r="E4"><x:f>A1+1</x:f><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>""",
            "xl/styles.xml" to """<styleSheet><numFmts><numFmt numFmtId="170" formatCode="yyyy-mm-dd hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/></cellXfs></styleSheet>""",
            "xl/sharedStrings.xml" to """<sst><si><t>Hello &amp; welcome</t><rPh><t>phonetic</t></rPh></si><si><t>2</t></si></sst>""",
        )
        val data = read(bytes)
        assertEquals("Data", data.sheetName)
        assertEquals(2, data.rows.size)
        assertEquals(2, data.rows[0].number)
        assertEquals(listOf("Hello & welcome", "", "2026-03-05", "inline"), data.rows[0].cells)
        assertEquals(4, data.rows[1].number)
        assertEquals(listOf("", "2026-03-05T18:00", "", "", "7"), data.rows[1].cells)
    }

    @Test fun `non zip input fails with a clear message`() {
        try { read("not a zip".toByteArray()); fail() } catch (e: XlsxFormatException) { assertNotNull(e.message) }
    }

    @Test fun `workbook without worksheets fails`() {
        try { read(zipOf("xl/workbook.xml" to "<workbook><sheets/></workbook>")); fail() } catch (e: XlsxFormatException) { assertNotNull(e.message) }
    }

    @Test fun `xml entities and cdata are decoded`() {
        assertEquals("a<b>&\"'", MiniXml.decode("a&lt;b&gt;&amp;&quot;&apos;"))
        assertEquals("A😀", MiniXml.decode("&#65;&#x1F600;"))
        assertEquals("&bogus;", MiniXml.decode("&bogus;"))
        val x = MiniXml("<a><![CDATA[<raw & text>]]><!-- c --><b x='1' y=\"2\"/></a>".reader())
        assertEquals(MiniXml.Event.START, x.next())
        assertEquals(MiniXml.Event.TEXT, x.next()); assertEquals("<raw & text>", x.text)
        assertEquals(MiniXml.Event.START, x.next()); assertEquals("b", x.name); assertEquals("1", x.attr("x")); assertEquals("2", x.attr("y"))
        assertEquals(MiniXml.Event.END, x.next()); assertEquals("b", x.name)
        assertEquals(MiniXml.Event.END, x.next()); assertEquals("a", x.name)
        assertEquals(MiniXml.Event.EOF, x.next())
    }

    @Test fun `doctype is skipped without being resolved`() {
        val x = MiniXml("<!DOCTYPE a [<!ENTITY e \"boom\">]><a>&e;</a>".reader())
        assertEquals(MiniXml.Event.START, x.next())
        assertEquals(MiniXml.Event.TEXT, x.next()); assertEquals("&e;", x.text)
    }
}
