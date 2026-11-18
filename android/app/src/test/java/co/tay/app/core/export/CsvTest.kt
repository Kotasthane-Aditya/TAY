package co.tay.app.core.export

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.StringReader
import java.io.StringWriter
import java.time.LocalDate

class CsvTest {
    @Test fun `plain fields are not quoted`() {
        assertEquals("a,b,c\r\n", CsvWriter.toString(listOf(listOf("a", "b", "c"))))
    }

    @Test fun `fields with commas quotes and newlines are quoted and doubled`() {
        val text = CsvWriter.toString(listOf(listOf("x,y", "say \"hi\"", "line1\nline2", "cr\rcr")))
        assertEquals("\"x,y\",\"say \"\"hi\"\"\",\"line1\nline2\",\"cr\rcr\"\r\n", text)
    }

    @Test fun `round trip keeps awkward values`() {
        val rows = listOf(
            listOf("Title", "Notes", "Tags"),
            listOf("Plan, review", "He said \"go\"", "a; b"),
            listOf("Multi\nline", "", " padded "),
            listOf("Ünïcödé ✓", "tab\there", "emoji 😀"),
        )
        val parsed = CsvParser.parseAll(CsvWriter.toString(rows))
        assertEquals(rows, parsed)
    }

    @Test fun `parser accepts bom lf crlf and cr endings and missing final newline`() {
        assertEquals(listOf(listOf("a", "b"), listOf("c", "d")), CsvParser.parseAll("﻿a,b\nc,d"))
        assertEquals(listOf(listOf("a", "b"), listOf("c", "d")), CsvParser.parseAll("a,b\r\nc,d\r\n"))
        assertEquals(listOf(listOf("a", "b"), listOf("c", "d")), CsvParser.parseAll("a,b\rc,d\r"))
    }

    @Test fun `empty fields and trailing delimiters are kept`() {
        assertEquals(listOf(listOf("a", "", "c", "")), CsvParser.parseAll("a,,c,\n"))
    }

    @Test fun `blank line is reported as a single empty cell and numbering counts it`() {
        val rows = ArrayList<TabularRow>()
        CsvParser.parse(StringReader("h1,h2\n\nx,y\n")) { rows += it; true }
        assertEquals(listOf(1, 2, 3), rows.map { it.number })
        assertTrue(rows[1].isBlank)
    }

    @Test fun `quoted newline stays inside one record`() {
        val rows = CsvParser.parseAll("\"a\nb\",c\nd,e")
        assertEquals(2, rows.size)
        assertEquals("a\nb", rows[0][0])
    }

    @Test fun `unterminated quote is accepted leniently`() {
        assertEquals(listOf(listOf("a", "b,c")), CsvParser.parseAll("a,\"b,c"))
    }

    @Test fun `parser can stop early`() {
        var seen = 0
        CsvParser.parse(StringReader("1\n2\n3\n4\n")) { seen++; seen < 2 }
        assertEquals(2, seen)
    }

    @Test fun `semicolon delimiter is supported when asked for`() {
        assertEquals(listOf(listOf("a", "b,c", "d")), CsvParser.parseAll("a;b,c;d", ';'))
    }

    @Test fun `numbers dates and nulls are formatted`() {
        val text = CsvWriter.toString(listOf(listOf(3, 2.50, 1e-7, true, LocalDate.of(2026, 3, 5), null)))
        assertEquals("3,2.5,0.0000001,true,2026-03-05,\r\n", text)
    }

    @Test fun `bom is written when requested`() {
        val w = StringWriter()
        CsvWriter.write(w, listOf(listOf("x")), bom = true)
        assertTrue(w.toString().startsWith("﻿"))
        assertEquals(listOf(listOf("x")), CsvParser.parseAll(w.toString()))
    }

    @Test fun `formula neutralisation prefixes risky strings only`() {
        assertEquals("'=SUM(A1)", CsvWriter.neutralize("=SUM(A1)"))
        assertEquals("'@cmd", CsvWriter.neutralize("@cmd"))
        assertEquals("'- fix bug", CsvWriter.neutralize("- fix bug"))
        assertEquals("-5", CsvWriter.neutralize("-5"))
        assertEquals("normal", CsvWriter.neutralize("normal"))
        val text = CsvWriter.toString(listOf(listOf("=1+1", -5)), neutralizeFormulas = true)
        assertEquals("'=1+1,-5\r\n", text)
        assertFalse(CsvWriter.toString(listOf(listOf("=1+1")), neutralizeFormulas = false).startsWith("'"))
    }
}
