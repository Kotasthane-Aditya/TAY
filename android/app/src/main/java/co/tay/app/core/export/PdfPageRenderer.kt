package co.tay.app.core.export

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import java.io.OutputStream

/** Paint-based metrics so layout and drawing agree. */
class AndroidPdfTextMeasurer : PdfTextMeasurer {
    private val regular = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.DEFAULT }
    private val bold = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.DEFAULT_BOLD }
    override fun width(text: String, size: Float, bold: Boolean): Float {
        val p = if (bold) this.bold else regular
        p.textSize = size
        return p.measureText(text)
    }
}

/** Paints laid-out pages into a [PdfDocument] (android.graphics.pdf). 1 point = 1 PDF unit. */
object PdfPageRenderer {
    fun write(pages: List<PdfPageModel>, out: OutputStream) {
        val doc = PdfDocument()
        try {
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            pages.forEachIndexed { index, model ->
                val info = PdfDocument.PageInfo.Builder(Math.round(model.width), Math.round(model.height), index + 1).create()
                val page = doc.startPage(info)
                val canvas = page.canvas
                for (d in model.draws) {
                    when (d) {
                        is PdfDraw.Rect -> { paint.style = Paint.Style.FILL; paint.color = d.color; canvas.drawRect(d.x, d.y, d.x + d.w, d.y + d.h, paint) }
                        is PdfDraw.Line -> { paint.style = Paint.Style.STROKE; paint.color = d.color; paint.strokeWidth = d.strokeWidth; canvas.drawLine(d.x1, d.y1, d.x2, d.y2, paint) }
                        is PdfDraw.Text -> {
                            paint.style = Paint.Style.FILL
                            paint.color = d.color
                            paint.typeface = if (d.bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                            paint.textSize = d.size
                            paint.textAlign = if (d.align == PdfAlign.End) Paint.Align.RIGHT else Paint.Align.LEFT
                            canvas.drawText(d.text, d.x, d.baseline, paint)
                        }
                    }
                }
                doc.finishPage(page)
            }
            doc.writeTo(out)
        } finally {
            doc.close()
        }
    }

    /** Layout with real font metrics, then paint. */
    fun write(builder: (PdfTextMeasurer) -> PdfTableBuilder, out: OutputStream) = write(builder(AndroidPdfTextMeasurer()).build(), out)
}
