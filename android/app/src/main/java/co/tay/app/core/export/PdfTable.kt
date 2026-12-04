package co.tay.app.core.export

import kotlin.math.max
import kotlin.math.min
import co.tay.app.core.i18n.tr

// Generic paginating table renderer. Layout is pure Kotlin (a page model of draw commands) so it is unit-testable on the JVM;
// PdfPageRenderer (Android) paints the model into an android.graphics.pdf.PdfDocument.

enum class PdfAlign { Start, End }

data class PdfColumn(val title: String, val weight: Float = 1f, val align: PdfAlign = PdfAlign.Start)

data class PdfSection(val title: String?, val columns: List<PdfColumn>, val rows: List<List<String>>, val note: String? = null)

/** Text metrics supplied by the platform (Paint.measureText on Android, a fixed-advance fake in tests). */
interface PdfTextMeasurer {
    fun width(text: String, size: Float, bold: Boolean): Float
}

sealed interface PdfDraw {
    data class Rect(val x: Float, val y: Float, val w: Float, val h: Float, val color: Int) : PdfDraw
    data class Line(val x1: Float, val y1: Float, val x2: Float, val y2: Float, val color: Int, val strokeWidth: Float) : PdfDraw
    /** [baseline] is the text baseline; for [PdfAlign.End] [x] is the right edge. */
    data class Text(val x: Float, val baseline: Float, val text: String, val size: Float, val bold: Boolean, val color: Int, val align: PdfAlign = PdfAlign.Start) : PdfDraw
}

class PdfPageModel(val width: Float, val height: Float) {
    val draws = ArrayList<PdfDraw>()
    val texts: List<PdfDraw.Text> get() = draws.filterIsInstance<PdfDraw.Text>()
}

data class PdfStyle(
    val portrait: Pair<Float, Float> = 595.28f to 841.89f, // A4 in points
    val margin: Float = 36f,
    val bodySize: Float = 8.5f,
    val titleSize: Float = 18f,
    val sectionSize: Float = 12f,
    val smallSize: Float = 8f,
    val cellPadX: Float = 4f,
    val cellPadY: Float = 3.5f,
    val lineSpacing: Float = 1.28f,
    val minColumnWidth: Float = 30f,
    /** Tables with at least this many columns switch the whole document to landscape. */
    val landscapeColumns: Int = 6,
    val brand: Int = 0xFF4F46E5.toInt(),
    val text: Int = 0xFF111827.toInt(),
    val muted: Int = 0xFF6B7280.toInt(),
    val stripe: Int = 0xFFF6F7FB.toInt(),
    val rule: Int = 0xFFE3E6EE.toInt(),
)

object PdfText {
    /** Greedy word wrap that also breaks words longer than [maxWidth] by character, so nothing is ever clipped. */
    fun wrap(text: String, maxWidth: Float, size: Float, bold: Boolean, m: PdfTextMeasurer): List<String> {
        val lines = ArrayList<String>()
        val paragraphs = text.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        for (para in paragraphs) {
            if (para.isBlank()) { lines += ""; continue }
            var current = StringBuilder()
            fun flush() { lines += current.toString().trimEnd(); current = StringBuilder() }
            for (word in para.trim().split(Regex("[ \\t]+"))) {
                if (word.isEmpty()) continue
                val candidate = if (current.isEmpty()) word else "$current $word"
                if (m.width(candidate, size, bold) <= maxWidth) { current = StringBuilder(candidate); continue }
                if (current.isNotEmpty()) flush()
                if (m.width(word, size, bold) <= maxWidth) { current = StringBuilder(word); continue }
                // break a long word by code points
                var chunk = StringBuilder()
                var i = 0
                while (i < word.length) {
                    val cp = word.codePointAt(i)
                    val ch = String(Character.toChars(cp))
                    if (chunk.isNotEmpty() && m.width(chunk.toString() + ch, size, bold) > maxWidth) { lines += chunk.toString(); chunk = StringBuilder() }
                    chunk.append(ch)
                    i += Character.charCount(cp)
                }
                current = chunk
            }
            if (current.isNotEmpty()) flush()
        }
        return if (lines.isEmpty()) listOf("") else lines
    }

    /** Truncates with an ellipsis; used for single-line footer text only. */
    fun ellipsize(text: String, maxWidth: Float, size: Float, bold: Boolean, m: PdfTextMeasurer): String {
        if (m.width(text, size, bold) <= maxWidth) return text
        var end = text.length
        while (end > 0 && m.width(text.substring(0, end) + "…", size, bold) > maxWidth) end--
        return text.substring(0, end).trimEnd() + "…"
    }
}

/**
 * Lays tables out over A4 pages: a title block on the first page, then each section (title, repeated header row, wrapped rows
 * that never split across pages), and "Page i of N" footers. Wide tables (>= [PdfStyle.landscapeColumns] columns) make the
 * document landscape. Column widths follow the column weights; long text wraps instead of being cut.
 */
class PdfTableBuilder(private val measurer: PdfTextMeasurer, private val style: PdfStyle = PdfStyle()) {
    var organisation: String? = null
    var title: String? = null
    var subtitle: String? = null
    /** Left footer text, e.g. "Generated 17 Nov 2026, 10:30". */
    var footer: String? = null

    private val sections = ArrayList<PdfSection>()

    fun addSection(section: PdfSection): PdfTableBuilder { sections += section; return this }

    fun addSection(title: String?, columns: List<PdfColumn>, rows: List<List<String>>, note: String? = null) =
        addSection(PdfSection(title, columns, rows, note))

    val isLandscape: Boolean get() = sections.any { it.columns.size >= style.landscapeColumns }

    fun build(): List<PdfPageModel> {
        val (pw, ph) = if (isLandscape) style.portrait.second to style.portrait.first else style.portrait
        val s = style
        val footerBand = 22f
        val contentW = pw - 2 * s.margin
        val bottom = ph - s.margin - footerBand + 6f
        val pages = ArrayList<PdfPageModel>()
        lateinit var page: PdfPageModel
        var y = 0f

        fun newPage() { page = PdfPageModel(pw, ph); pages += page; y = s.margin }
        fun lineH(size: Float) = size * s.lineSpacing

        fun drawLines(lines: List<String>, x: Float, size: Float, bold: Boolean, color: Int) {
            for (l in lines) {
                y += lineH(size)
                if (l.isNotEmpty()) page.draws += PdfDraw.Text(x, y - lineH(size) * 0.22f, l, size, bold, color)
            }
        }

        newPage()
        // ---- title block ----
        organisation?.takeIf { it.isNotBlank() }?.let { drawLines(PdfText.wrap(it, contentW, s.smallSize + 1.5f, false, measurer), s.margin, s.smallSize + 1.5f, false, s.muted) }
        title?.takeIf { it.isNotBlank() }?.let { drawLines(PdfText.wrap(it, contentW, s.titleSize, true, measurer), s.margin, s.titleSize, true, s.text) }
        subtitle?.takeIf { it.isNotBlank() }?.let { y += 2f; drawLines(PdfText.wrap(it, contentW, s.smallSize, false, measurer), s.margin, s.smallSize, false, s.muted) }
        if (y > s.margin) y += 14f

        for (section in sections) {
            val cols = section.columns
            if (cols.isEmpty()) continue
            val widths = columnWidths(cols, contentW)
            val xs = FloatArray(cols.size).also { var acc = s.margin; for (i in cols.indices) { it[i] = acc; acc += widths[i] } }
            val headLines = cols.mapIndexed { i, c -> PdfText.wrap(c.title, widths[i] - 2 * s.cellPadX, s.bodySize, true, measurer) }
            val headH = headLines.maxOf { it.size } * lineH(s.bodySize) + 2 * s.cellPadY

            fun sectionTitle(cont: Boolean) {
                val t = section.title ?: return
                val text = if (cont) tr("{title} (continued)", "title" to t) else t
                val lines = PdfText.wrap(text, contentW, s.sectionSize, true, measurer)
                drawLines(lines, s.margin, s.sectionSize, true, s.text)
                y += 4f
            }

            fun drawHeader() {
                page.draws += PdfDraw.Rect(s.margin, y, contentW, headH, s.brand)
                val fg = contrastColor(s.brand)
                cols.forEachIndexed { i, c ->
                    var ty = y + s.cellPadY
                    for (l in headLines[i]) {
                        ty += lineH(s.bodySize)
                        if (l.isNotEmpty()) {
                            val base = ty - lineH(s.bodySize) * 0.22f
                            page.draws += if (c.align == PdfAlign.End) PdfDraw.Text(xs[i] + widths[i] - s.cellPadX, base, l, s.bodySize, true, fg, PdfAlign.End)
                            else PdfDraw.Text(xs[i] + s.cellPadX, base, l, s.bodySize, true, fg)
                        }
                    }
                }
                y += headH
            }

            val firstRowH = section.rows.firstOrNull()?.let { rowHeight(it, cols, widths) } ?: lineH(s.bodySize) + 2 * s.cellPadY
            val titleH = if (section.title != null) lineH(s.sectionSize) + 4f else 0f
            if (y > s.margin && y + titleH + headH + min(firstRowH, 60f) > bottom) newPage()
            sectionTitle(false)
            section.note?.takeIf { it.isNotBlank() }?.let { drawLines(PdfText.wrap(it, contentW, s.smallSize, false, measurer), s.margin, s.smallSize, false, s.muted); y += 3f }
            drawHeader()

            if (section.rows.isEmpty()) {
                y += lineH(s.bodySize) + s.cellPadY
                page.draws += PdfDraw.Text(s.margin + s.cellPadX, y - lineH(s.bodySize) * 0.22f, tr("No data"), s.bodySize, false, s.muted)
                y += s.cellPadY + 8f
                continue
            }

            section.rows.forEachIndexed { index, row ->
                var cellLines = cols.indices.map { i -> PdfText.wrap(row.getOrElse(i) { "" }, widths[i] - 2 * s.cellPadX, s.bodySize, false, measurer) }
                var h = cellLines.maxOf { it.size } * lineH(s.bodySize) + 2 * s.cellPadY
                if (y + h > bottom) {
                    newPage(); sectionTitle(true); drawHeader()
                    if (h > bottom - y) {
                        // a single row taller than a whole page: keep as many lines as fit, ending with an ellipsis
                        val maxLines = max(1, ((bottom - y - 2 * s.cellPadY) / lineH(s.bodySize)).toInt())
                        cellLines = cellLines.map { l -> if (l.size <= maxLines) l else l.take(maxLines - 1) + (l[maxLines - 1].trimEnd() + "…") }
                        h = maxLines * lineH(s.bodySize) + 2 * s.cellPadY
                    }
                }
                if (index % 2 == 1) page.draws += PdfDraw.Rect(s.margin, y, contentW, h, s.stripe)
                cols.forEachIndexed { i, c ->
                    var ty = y + s.cellPadY
                    for (l in cellLines[i]) {
                        ty += lineH(s.bodySize)
                        if (l.isNotEmpty()) {
                            val base = ty - lineH(s.bodySize) * 0.22f
                            page.draws += if (c.align == PdfAlign.End) PdfDraw.Text(xs[i] + widths[i] - s.cellPadX, base, l, s.bodySize, false, s.text, PdfAlign.End)
                            else PdfDraw.Text(xs[i] + s.cellPadX, base, l, s.bodySize, false, s.text)
                        }
                    }
                }
                page.draws += PdfDraw.Line(s.margin, y + h, s.margin + contentW, y + h, s.rule, 0.5f)
                y += h
            }
            y += 18f
        }

        // ---- footers ----
        val total = pages.size
        pages.forEachIndexed { i, p ->
            val base = ph - s.margin + 4f
            val label = tr("Page {value} of {total}", "value" to i + 1, "total" to total)
            p.draws += PdfDraw.Text(pw - s.margin, base, label, s.smallSize, false, s.muted, PdfAlign.End)
            footer?.takeIf { it.isNotBlank() }?.let {
                val avail = contentW - measurer.width(label, s.smallSize, false) - 12f
                p.draws += PdfDraw.Text(s.margin, base, PdfText.ellipsize(it, avail, s.smallSize, false, measurer), s.smallSize, false, s.muted)
            }
            p.draws += PdfDraw.Line(s.margin, base - s.smallSize - 3f, pw - s.margin, base - s.smallSize - 3f, s.rule, 0.5f)
        }
        return pages
    }

    private fun rowHeight(row: List<String>, cols: List<PdfColumn>, widths: FloatArray): Float {
        val lines = cols.indices.maxOf { i -> PdfText.wrap(row.getOrElse(i) { "" }, widths[i] - 2 * style.cellPadX, style.bodySize, false, measurer).size }
        return lines * style.bodySize * style.lineSpacing + 2 * style.cellPadY
    }

    /** Distributes [total] by weight; every column keeps at least [PdfStyle.minColumnWidth] (when it fits). */
    internal fun columnWidths(cols: List<PdfColumn>, total: Float): FloatArray {
        val minW = min(style.minColumnWidth, total / cols.size)
        val weights = cols.map { max(it.weight, 0.01f) }
        val fixed = BooleanArray(cols.size)
        val w = FloatArray(cols.size)
        var remaining = total
        var remainingWeight = weights.sum()
        // iterate: columns whose proportional share is below the minimum are pinned to the minimum
        repeat(cols.size) {
            var changed = false
            for (i in cols.indices) {
                if (fixed[i]) continue
                val share = remaining * weights[i] / remainingWeight
                if (share < minW) { fixed[i] = true; w[i] = minW; remaining -= minW; remainingWeight -= weights[i]; changed = true }
            }
            if (!changed) return@repeat
        }
        for (i in cols.indices) if (!fixed[i]) w[i] = if (remainingWeight > 0f) remaining * weights[i] / remainingWeight else minW
        return w
    }

    private fun contrastColor(argb: Int): Int {
        val r = (argb shr 16) and 255; val g = (argb shr 8) and 255; val b = argb and 255
        val lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0
        return if (lum > 0.6) 0xFF111827.toInt() else 0xFFFFFFFF.toInt()
    }
}
