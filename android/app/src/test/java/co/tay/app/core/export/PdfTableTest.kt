package co.tay.app.core.export

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Fixed-advance font: every character is 0.5 em wide, so the layout is deterministic. */
private object FakeMeasurer : PdfTextMeasurer {
    override fun width(text: String, size: Float, bold: Boolean) = text.length * size * 0.5f
}

class PdfTableTest {
    private val columns = listOf(
        PdfColumn("Number", 1f), PdfColumn("Title", 4f), PdfColumn("Category", 1.5f), PdfColumn("Assignees", 2f),
        PdfColumn("Priority", 1f), PdfColumn("Status", 1.2f), PdfColumn("Due", 1.2f), PdfColumn("Completed", 1.2f, PdfAlign.End),
    )

    private fun builder() = PdfTableBuilder(FakeMeasurer).apply { organisation = "Acme"; title = "Task report"; subtitle = "1 Jan - 30 Jan"; footer = "Generated today" }

    private fun rows(n: Int, titleLen: Int = 20) = (1..n).map { listOf("T-$it", "Title $it " + "word ".repeat(titleLen / 5), "Cat", "Asha, Ben", "High", "Pending", "5 Mar 2026", "-") }

    @Test fun `wrap breaks on words and never exceeds the width`() {
        val lines = PdfText.wrap("the quick brown fox jumps over the lazy dog", 60f, 10f, false, FakeMeasurer)
        assertTrue(lines.size > 1)
        lines.forEach { assertTrue("'$it' too wide", FakeMeasurer.width(it, 10f, false) <= 60f) }
        assertEquals("the quick brown fox jumps over the lazy dog", lines.joinToString(" "))
    }

    @Test fun `a long unbroken word is split by characters not clipped`() {
        val word = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
        val lines = PdfText.wrap(word, 40f, 10f, false, FakeMeasurer)
        assertEquals(word, lines.joinToString(""))
        lines.forEach { assertTrue(FakeMeasurer.width(it, 10f, false) <= 40f) }
    }

    @Test fun `explicit newlines are kept and blank text yields one empty line`() {
        assertEquals(listOf("a", "b"), PdfText.wrap("a\nb", 100f, 10f, false, FakeMeasurer))
        assertEquals(listOf(""), PdfText.wrap("", 100f, 10f, false, FakeMeasurer))
    }

    @Test fun `ellipsize shortens only when needed`() {
        assertEquals("short", PdfText.ellipsize("short", 100f, 10f, false, FakeMeasurer))
        val e = PdfText.ellipsize("a very long footer line indeed", 50f, 10f, false, FakeMeasurer)
        assertTrue(e.endsWith("…")); assertTrue(FakeMeasurer.width(e, 10f, false) <= 50f)
    }

    @Test fun `wide tables switch the document to landscape`() {
        val wide = builder().addSection("Tasks", columns, rows(3)).build()
        assertTrue(wide[0].width > wide[0].height)
        val narrow = builder().addSection("By category", columns.take(4), rows(3).map { it.take(4) }).build()
        assertTrue(narrow[0].width < narrow[0].height)
    }

    @Test fun `long tables paginate with repeated header and page numbers`() {
        val pages = builder().addSection("Tasks", columns, rows(120)).build()
        assertTrue(pages.size > 2)
        pages.forEachIndexed { i, p ->
            val texts = p.texts.map { it.text }
            assertTrue("header missing on page ${i + 1}", "Title" in texts && "Status" in texts)
            assertTrue("Page ${i + 1} of ${pages.size}" in texts)
            assertTrue("Generated today" in texts)
        }
        assertTrue(pages.drop(1).all { p -> p.texts.any { it.text == "Tasks (continued)" } })
    }

    @Test fun `no row is lost and nothing is drawn outside the page`() {
        val data = rows(60, titleLen = 80)
        val pages = builder().addSection("Tasks", columns, data).build()
        val all = pages.flatMap { it.texts }
        for (r in data) assertTrue("row ${r[0]} missing", all.any { it.text == r[0] })
        // all words of every long title are present across wrapped lines
        for (r in data) r[1].split(" ").filter { it.isNotBlank() }.forEach { w -> assertTrue("$w missing", all.any { t -> t.text.split(" ").contains(w) }) }
        for (p in pages) for (t in p.texts) {
            val w = FakeMeasurer.width(t.text, t.size, t.bold)
            val left = if (t.align == PdfAlign.End) t.x - w else t.x
            assertTrue("text starts left of page: $t", left >= 0f)
            assertTrue("text overflows page: $t", left + w <= p.width + 0.01f)
            assertTrue("baseline below page: $t", t.baseline <= p.height)
        }
    }

    @Test fun `cell text stays inside its column`() {
        val b = builder()
        val pages = b.addSection("Tasks", columns, rows(5, titleLen = 120)).build()
        val widths = b.columnWidths(columns, pages[0].width - 72f)
        val xs = widths.runningFold(36f) { acc, w -> acc + w }
        val body = pages[0].texts.filter { it.size == 8.5f && !it.bold && it.align == PdfAlign.Start }
        for (t in body) {
            val col = xs.indexOfLast { it <= t.x + 0.01f }.coerceAtMost(columns.size - 1)
            assertTrue("'${t.text}' overflows column $col", t.x + FakeMeasurer.width(t.text, t.size, false) <= xs[col + 1] + 0.01f)
        }
    }

    @Test fun `rows are never split across pages`() {
        val pages = builder().addSection("Tasks", columns, rows(80, 60)).build()
        // every row id appears exactly once, therefore on exactly one page
        val ids = pages.flatMap { it.texts }.map { it.text }.filter { Regex("T-\\d+").matches(it) }
        assertEquals(80, ids.size); assertEquals(80, ids.toSet().size)
    }

    @Test fun `empty section says no data and several sections flow`() {
        val pages = builder().addSection("Empty", columns.take(2), emptyList()).addSection("Two", columns.take(2), listOf(listOf("a", "b"))).build()
        val texts = pages.flatMap { it.texts }.map { it.text }
        assertTrue("No data" in texts); assertTrue("Two" in texts); assertTrue("a" in texts)
    }

    @Test fun `column widths add up and respect the minimum`() {
        val b = builder()
        val w = b.columnWidths(listOf(PdfColumn("a", 0.01f), PdfColumn("b", 10f), PdfColumn("c", 10f)), 300f)
        assertEquals(300f, w.sum(), 0.01f)
        assertTrue(w[0] >= 30f)
    }

    @Test fun `a row taller than a page is truncated with an ellipsis instead of looping`() {
        val huge = listOf(listOf("x", "word ".repeat(5000)))
        val pages = PdfTableBuilder(FakeMeasurer).addSection("T", listOf(PdfColumn("a", 1f), PdfColumn("b", 3f)), huge).build()
        assertTrue(pages.size in 1..3)
        assertTrue(pages.flatMap { it.texts }.any { it.text.endsWith("…") })
    }

    @Test fun `right aligned header and cells use the right edge`() {
        val pages = builder().addSection("Tasks", columns, rows(2)).build()
        val end = pages[0].texts.filter { it.align == PdfAlign.End && it.text == "Completed" }
        assertEquals(1, end.size)
    }
}
