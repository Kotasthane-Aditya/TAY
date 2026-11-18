package co.tay.app.core.designsystem.charts

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import co.tay.app.core.designsystem.TayTheme
import kotlin.math.max
import kotlin.math.min

// Compose-Canvas charts (replaces Recharts). Theme-aware, resize to any width, thin labels so they never overlap,
// support tap-to-inspect, and expose a text summary to screen readers.

data class ChartPoint(val label: String, val value: Float, val color: Color? = null)
data class LineSeries(val name: String, val color: Color, val values: List<Float>)

private fun niceMax(v: Float): Float {
    if (v <= 0f) return 1f
    val exp = Math.pow(10.0, Math.floor(Math.log10(v.toDouble()))).toFloat()
    val f = v / exp
    val nice = when { f <= 1f -> 1f; f <= 2f -> 2f; f <= 5f -> 5f; else -> 10f }
    return nice * exp
}

private fun fmtNum(v: Float): String = if (v >= 1000) "${(v / 100).toInt() / 10f}k".replace(".0k", "k") else if (v % 1f == 0f) v.toInt().toString() else "%.1f".format(v)

@Composable
fun ChartLegend(items: List<Pair<String, Color>>, modifier: Modifier = Modifier) {
    @OptIn(ExperimentalLayoutApi::class)
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        items.forEach { (name, color) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).background(color, CircleShape))
                Spacer(Modifier.width(6.dp))
                Text(name, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
            }
        }
    }
}

/** Vertical bar chart. Bars use [ChartPoint.color] or the brand colour. */
@Composable
fun SimpleBarChart(
    points: List<ChartPoint>,
    modifier: Modifier = Modifier,
    height: Dp = 200.dp,
    valueFormatter: (Float) -> String = ::fmtNum,
    description: String = "Bar chart",
) {
    val c = TayTheme.colors
    val measurer = rememberTextMeasurer()
    var selected by remember(points) { mutableIntStateOf(-1) }
    val summary = description + ": " + points.joinToString("; ") { "${it.label} ${valueFormatter(it.value)}" }
    val labelStyle = TextStyle(fontSize = 11.sp, color = c.subtle)
    Canvas(
        modifier.fillMaxWidth().height(height).semantics { contentDescription = summary }
            .pointerInput(points) {
                detectTapGestures { pos ->
                    if (points.isEmpty()) return@detectTapGestures
                    val left = 36.dp.toPx()
                    val slot = (size.width - left) / points.size
                    val idx = ((pos.x - left) / slot).toInt()
                    selected = if (idx in points.indices && idx != selected) idx else -1
                }
            },
    ) {
        if (points.isEmpty()) return@Canvas
        val left = 36.dp.toPx(); val bottom = 22.dp.toPx(); val top = 16.dp.toPx()
        val chartH = size.height - bottom - top
        val maxV = niceMax(points.maxOf { it.value })
        // gridlines + y labels
        for (i in 0..4) {
            val y = top + chartH * (1 - i / 4f)
            drawLine(c.border, Offset(left, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
            val t = measurer.measure(fmtNum(maxV * i / 4f), labelStyle)
            drawText(t, topLeft = Offset(left - t.size.width - 6.dp.toPx(), y - t.size.height / 2f))
        }
        val slot = (size.width - left) / points.size
        val barW = min(slot * 0.6f, 40.dp.toPx())
        val every = max(1, Math.ceil((points.maxOf { it.label.length } * 6.5f * points.size / (size.width - left)).toDouble()).toInt())
        points.forEachIndexed { i, p ->
            val h = chartH * (p.value / maxV)
            val x = left + slot * i + (slot - barW) / 2f
            val color = (p.color ?: c.brand).let { if (selected == -1 || selected == i) it else it.copy(alpha = 0.45f) }
            drawRoundRect(color, Offset(x, top + chartH - h), Size(barW, max(h, 1f)), CornerRadius(4.dp.toPx()))
            if (i % every == 0) {
                val t = measurer.measure(p.label, labelStyle, maxLines = 1)
                drawText(t, topLeft = Offset(left + slot * i + (slot - t.size.width) / 2f, top + chartH + 4.dp.toPx()))
            }
            if (selected == i) {
                val t = measurer.measure(valueFormatter(p.value), TextStyle(fontSize = 12.sp, color = c.fg))
                drawText(t, topLeft = Offset(x + barW / 2f - t.size.width / 2f, top + chartH - h - t.size.height - 2.dp.toPx()))
            }
        }
    }
}

/** Multi-series line chart over shared x labels (productivity trend, overdue trend, daily spend). */
@Composable
fun TrendChart(
    labels: List<String>,
    series: List<LineSeries>,
    modifier: Modifier = Modifier,
    height: Dp = 200.dp,
    valueFormatter: (Float) -> String = ::fmtNum,
    description: String = "Trend chart",
    filled: Boolean = true,
) {
    val c = TayTheme.colors
    val measurer = rememberTextMeasurer()
    var selected by remember(labels, series) { mutableIntStateOf(-1) }
    val summary = description + ": " + series.joinToString("; ") { s -> "${s.name}: " + labels.zip(s.values).joinToString(", ") { (l, v) -> "$l ${valueFormatter(v)}" } }
    val labelStyle = TextStyle(fontSize = 11.sp, color = c.subtle)
    Canvas(
        modifier.fillMaxWidth().height(height).semantics { contentDescription = summary }
            .pointerInput(labels) {
                detectTapGestures { pos ->
                    if (labels.size < 2) return@detectTapGestures
                    val left = 36.dp.toPx()
                    val step = (size.width - left - 8.dp.toPx()) / (labels.size - 1)
                    val idx = Math.round((pos.x - left) / step)
                    selected = if (idx in labels.indices && idx != selected) idx else -1
                }
            },
    ) {
        if (labels.isEmpty() || series.isEmpty()) return@Canvas
        val left = 36.dp.toPx(); val right = 8.dp.toPx(); val bottom = 22.dp.toPx(); val top = 16.dp.toPx()
        val chartH = size.height - bottom - top
        val chartW = size.width - left - right
        val maxV = niceMax(series.maxOf { s -> s.values.maxOrNull() ?: 0f })
        for (i in 0..4) {
            val y = top + chartH * (1 - i / 4f)
            drawLine(c.border, Offset(left, y), Offset(size.width - right, y), strokeWidth = 1.dp.toPx())
            val t = measurer.measure(fmtNum(maxV * i / 4f), labelStyle)
            drawText(t, topLeft = Offset(left - t.size.width - 6.dp.toPx(), y - t.size.height / 2f))
        }
        val n = labels.size
        fun x(i: Int) = if (n == 1) left + chartW / 2f else left + chartW * i / (n - 1)
        fun y(v: Float) = top + chartH * (1 - v / maxV)
        val every = max(1, Math.ceil((labels.maxOf { it.length } * 6.5f * n / chartW).toDouble()).toInt())
        labels.forEachIndexed { i, l ->
            if (i % every == 0) {
                val t = measurer.measure(l, labelStyle, maxLines = 1)
                drawText(t, topLeft = Offset((x(i) - t.size.width / 2f).coerceIn(0f, size.width - t.size.width), top + chartH + 4.dp.toPx()))
            }
        }
        series.forEach { s ->
            val path = Path()
            s.values.forEachIndexed { i, v -> if (i == 0) path.moveTo(x(i), y(v)) else path.lineTo(x(i), y(v)) }
            if (filled && s.values.size > 1) {
                val fill = Path().apply { addPath(path); lineTo(x(s.values.lastIndex), top + chartH); lineTo(x(0), top + chartH); close() }
                drawPath(fill, s.color.copy(alpha = 0.10f))
            }
            drawPath(path, s.color, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            s.values.forEachIndexed { i, v -> if (n <= 16 || i == selected) drawCircle(s.color, 3.dp.toPx(), Offset(x(i), y(v))) }
        }
        if (selected in 0 until n) {
            drawLine(c.borderStrong, Offset(x(selected), top), Offset(x(selected), top + chartH), strokeWidth = 1.dp.toPx())
            val text = labels[selected] + "  " + series.joinToString("  ") { "${it.name} ${valueFormatter(it.values.getOrElse(selected) { 0f })}" }
            val t = measurer.measure(text, TextStyle(fontSize = 12.sp, color = c.fg))
            drawText(t, topLeft = Offset((x(selected) - t.size.width / 2f).coerceIn(0f, size.width - t.size.width), 0f))
        }
    }
}

/** Donut with an optional centre label (status split, expenses by category). Slices with value 0 are skipped. */
@Composable
fun DonutChart(
    slices: List<ChartPoint>,
    modifier: Modifier = Modifier,
    size: Dp = 160.dp,
    centerValue: String? = null,
    centerLabel: String? = null,
    description: String = "Donut chart",
) {
    val c = TayTheme.colors
    val total = slices.sumOf { it.value.toDouble() }.toFloat()
    val summary = description + ": " + slices.joinToString("; ") { "${it.label} ${fmtNum(it.value)}" }
    Box(modifier.size(size).semantics { contentDescription = summary }, contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size)) {
            val stroke = size.toPx() * 0.16f
            val inset = stroke / 2f
            val arcSize = Size(this.size.width - stroke, this.size.height - stroke)
            if (total <= 0f) {
                drawArc(c.surface3, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
            } else {
                var start = -90f
                slices.filter { it.value > 0f }.forEach { s ->
                    val sweep = 360f * s.value / total
                    drawArc(s.color ?: c.brand, start, max(sweep - 1.5f, 0.5f), false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Butt))
                    start += sweep
                }
            }
        }
        if (centerValue != null) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(centerValue, style = MaterialTheme.typography.headlineMedium, color = c.fg)
                centerLabel?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
            }
        }
    }
}
