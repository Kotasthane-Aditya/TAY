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
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import co.tay.app.core.designsystem.TayTheme
import kotlin.math.max
import kotlin.math.min
import co.tay.app.core.i18n.tr

// Compose-Canvas charts (replaces Recharts). Theme-aware, resize to any width, thin labels so they never overlap,
// support tap-to-inspect, and expose a text summary to screen readers.

data class ChartPoint(val label: String, val value: Double, val color: Color? = null)
data class LineSeries(val name: String, val color: Color, val values: List<Double>)

private fun fmtNum(v: Double): String = ChartMath.format(v)

/** [ChartMath.frame] for a chart [height] tall, measured with the real (font-scaled) axis-label and tap read-out text. */
@Composable
private fun rememberFrame(measurer: TextMeasurer, labelStyle: TextStyle, tipStyle: TextStyle, height: Dp): ChartMath.Frame {
    val density = LocalDensity.current
    return remember(measurer, labelStyle, tipStyle, height, density) {
        with(density) {
            val labelH = measurer.measure("0", labelStyle, maxLines = 1).size.height.toFloat()
            val tipH = measurer.measure("0", tipStyle, maxLines = 1).size.height.toFloat()
            ChartMath.frame(height.toPx(), labelH, tipH, 1.dp.toPx())
        }
    }
}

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
    valueFormatter: (Double) -> String = ::fmtNum,
    description: String = tr("Bar chart"),
    axisFormatter: (Double) -> String = ::fmtNum,
) {
    val c = TayTheme.colors
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    var selected by remember(points) { mutableIntStateOf(-1) }
    val values = points.map { ChartMath.sane(it.value) }
    val summary = description + ": " + points.indices.joinToString("; ") { "${points[it].label} ${valueFormatter(values[it])}" }
    val labelStyle = TextStyle(fontSize = 11.sp, color = c.subtle)
    val tipStyle = TextStyle(fontSize = 12.sp, color = c.fg)
    val frame = rememberFrame(measurer, labelStyle, tipStyle, height)
    val axis = remember(values, frame.maxIntervals) { ChartMath.axis(values.maxOrNull() ?: 0.0, ChartMath.isWhole(values), frame.maxIntervals) }
    val left = remember(axis, axisFormatter, density) { axisGutter(measurer, labelStyle, axis, axisFormatter, density) }
    val labelSteps = remember(points, labelStyle, density) { mutableMapOf<Int, Int>() } // slot width (px) -> label step
    Canvas(
        modifier.fillMaxWidth().height(height).semantics { contentDescription = summary }
            .pointerInput(points, left) {
                detectTapGestures { pos ->
                    if (points.isEmpty()) return@detectTapGestures
                    val slot = (size.width - left) / points.size
                    val idx = Math.floor(((pos.x - left) / slot).toDouble()).toInt()
                    selected = if (idx in points.indices && idx != selected) idx else -1
                }
            },
    ) {
        if (points.isEmpty()) return@Canvas
        val bottom = frame.bottom; val top = frame.top
        val chartH = size.height - bottom - top
        val maxV = axis.max
        axis.ticks.forEach { tick ->
            val y = top + chartH * (1 - (tick / axis.max).toFloat())
            drawLine(c.border, Offset(left, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
            val t = measurer.measure(axisFormatter(tick), labelStyle, maxLines = 1)
            drawText(t, topLeft = Offset(left - t.size.width - 6.dp.toPx(), y - t.size.height / 2f))
        }
        val slot = (size.width - left) / points.size
        val barW = min(slot * 0.6f, 40.dp.toPx())
        // Every label gets its own slot and is cut with an ellipsis when too long, as long as the cut labels still tell the bars
        // apart; otherwise (or with very narrow slots) only every n-th label is drawn, with more room.
        val every = labelSteps.getOrPut(slot.toInt()) {
            ChartMath.barLabelStep(points.map { it.label }, slot, 4.dp.toPx(), ChartMath.labelStep(slot, 28.dp.toPx(), 0f)) { l, room -> fitChars(measurer, l, labelStyle, room) }
        }
        points.forEachIndexed { i, p ->
            val v = values[i]
            val h = chartH * (v / maxV).toFloat()
            val x = left + slot * i + (slot - barW) / 2f
            val color = (p.color ?: c.brand).let { if (selected == -1 || selected == i) it else it.copy(alpha = 0.45f) }
            drawRoundRect(color, Offset(x, top + chartH - h), Size(barW, max(h, 1f)), CornerRadius(4.dp.toPx()))
            if (i % every == 0) {
                val room = max(slot * every - 4.dp.toPx(), 1f)
                val t = measurer.measure(p.label, labelStyle, overflow = TextOverflow.Ellipsis, maxLines = 1, constraints = Constraints(maxWidth = room.toInt()))
                val cx = left + slot * i + slot / 2f
                drawText(t, topLeft = Offset((cx - t.size.width / 2f).coerceIn(0f, size.width - t.size.width), top + chartH + frame.xLabelTop))
            }
            if (selected == i) {
                val t = measurer.measure(valueFormatter(v), tipStyle)
                drawText(t, topLeft = Offset((x + barW / 2f - t.size.width / 2f).coerceIn(0f, size.width - t.size.width), top + chartH - h - t.size.height - 2.dp.toPx()))
            }
        }
    }
}

/** How many leading characters of [text] fit in [room] px when the rest becomes "…" (all of them when the whole text fits). */
private fun fitChars(measurer: TextMeasurer, text: String, style: TextStyle, room: Float): Int {
    fun width(s: String) = measurer.measure(s, style, softWrap = false, maxLines = 1).size.width
    if (width(text) <= room) return text.length
    var lo = 0; var hi = text.length - 1
    while (lo < hi) { val mid = (lo + hi + 1) / 2; if (width(text.take(mid) + "…") <= room) lo = mid else hi = mid - 1 }
    return lo
}

/** Width of the y-axis label column: the widest tick label plus a gap, so large numbers never run out of the chart. */
private fun axisGutter(measurer: TextMeasurer, style: TextStyle, axis: ChartMath.Axis, fmt: (Double) -> String, density: Density): Float {
    val widest = axis.ticks.maxOf { measurer.measure(fmt(it), style, maxLines = 1).size.width }
    return max(widest + with(density) { 10.dp.toPx() }, with(density) { 28.dp.toPx() })
}

/** Multi-series line chart over shared x labels (productivity trend, overdue trend, daily spend). */
@Composable
fun TrendChart(
    labels: List<String>,
    series: List<LineSeries>,
    modifier: Modifier = Modifier,
    height: Dp = 200.dp,
    valueFormatter: (Double) -> String = ::fmtNum,
    description: String = tr("Trend chart"),
    filled: Boolean = true,
    axisFormatter: (Double) -> String = ::fmtNum,
) {
    val c = TayTheme.colors
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    var selected by remember(labels, series) { mutableIntStateOf(-1) }
    val clean = remember(series) { series.map { s -> s.copy(values = s.values.map { ChartMath.sane(it) }) } }
    val summary = description + ": " + clean.joinToString("; ") { s -> "${s.name}: " + labels.zip(s.values).joinToString(", ") { (l, v) -> "$l ${valueFormatter(v)}" } }
    val labelStyle = TextStyle(fontSize = 11.sp, color = c.subtle)
    val tipStyle = TextStyle(fontSize = 12.sp, color = c.fg)
    val frame = rememberFrame(measurer, labelStyle, tipStyle, height)
    val all = clean.flatMap { it.values }
    val axis = remember(clean, frame.maxIntervals) { ChartMath.axis(all.maxOrNull() ?: 0.0, ChartMath.isWhole(all), frame.maxIntervals) }
    val left = remember(axis, axisFormatter, density) { axisGutter(measurer, labelStyle, axis, axisFormatter, density) }
    // Thin the x labels by their real measured width (not a guess), and keep room at the right edge for half of the last label.
    val widest = remember(labels, measurer) { labels.maxByOrNull { it.length }?.let { measurer.measure(it, labelStyle, maxLines = 1).size.width } ?: 0 }
    val rightPad = max(with(density) { 12.dp.toPx() }, widest / 2f)
    Canvas(
        modifier.fillMaxWidth().height(height).semantics { contentDescription = summary }
            .pointerInput(labels, left) {
                detectTapGestures { pos ->
                    if (labels.size < 2) return@detectTapGestures
                    val step = (size.width - left - rightPad) / (labels.size - 1)
                    val idx = Math.round((pos.x - left) / step)
                    selected = if (idx in labels.indices && idx != selected) idx else -1
                }
            },
    ) {
        if (labels.isEmpty() || clean.isEmpty()) return@Canvas
        val bottom = frame.bottom; val top = frame.top
        val chartH = size.height - bottom - top
        val chartW = size.width - left - rightPad
        axis.ticks.forEach { tick ->
            val y = top + chartH * (1 - (tick / axis.max).toFloat())
            drawLine(c.border, Offset(left, y), Offset(size.width - rightPad, y), strokeWidth = 1.dp.toPx())
            val t = measurer.measure(axisFormatter(tick), labelStyle, maxLines = 1)
            drawText(t, topLeft = Offset(left - t.size.width - 6.dp.toPx(), y - t.size.height / 2f))
        }
        val n = labels.size
        fun x(i: Int) = if (n == 1) left + chartW / 2f else left + chartW * i / (n - 1)
        fun y(v: Double) = top + chartH * (1 - (v / axis.max).toFloat())
        val every = ChartMath.labelStep(if (n > 1) chartW / (n - 1) else chartW, widest.toFloat(), 8.dp.toPx())
        labels.forEachIndexed { i, l ->
            if (i % every == 0) {
                val t = measurer.measure(l, labelStyle, maxLines = 1)
                drawText(t, topLeft = Offset((x(i) - t.size.width / 2f).coerceIn(0f, size.width - t.size.width), top + chartH + frame.xLabelTop))
            }
        }
        clean.forEach { s ->
            if (s.values.isEmpty()) return@forEach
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
            val text = labels[selected] + "  " + clean.joinToString("  ") { "${it.name} ${valueFormatter(it.values.getOrElse(selected) { 0.0 })}" }
            val t = measurer.measure(text, tipStyle)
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
    description: String = tr("Donut chart"),
) {
    val c = TayTheme.colors
    val clean = slices.map { it.copy(value = ChartMath.sane(it.value)) }
    val total = clean.sumOf { it.value }
    val summary = description + ": " + clean.joinToString("; ") { "${it.label} ${fmtNum(it.value)}" }
    Box(modifier.size(size).semantics { contentDescription = summary }, contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size)) {
            val stroke = size.toPx() * 0.16f
            val inset = stroke / 2f
            val arcSize = Size(this.size.width - stroke, this.size.height - stroke)
            if (total <= 0.0) {
                drawArc(c.surface3, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
            } else {
                var start = -90f
                val shown = clean.filter { it.value > 0.0 }
                val gap = if (shown.size > 1) 1.5f else 0f
                shown.forEach { s ->
                    val sweep = (360.0 * s.value / total).toFloat()
                    drawArc(s.color ?: c.brand, start, max(sweep - gap, 0.5f), false, Offset(inset, inset), arcSize, style = Stroke(stroke, cap = StrokeCap.Butt))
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
