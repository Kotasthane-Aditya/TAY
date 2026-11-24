package co.tay.app.core.designsystem.charts

import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow

/** Pure helpers behind the Canvas charts (axis ticks, number formatting, label thinning) so they can be unit tested. */
object ChartMath {
    /** [ticks] run from 0 to [max] in equal steps (always at least two: 0 and [max]). */
    data class Axis(val max: Double, val ticks: List<Double>)

    private val STEPS = doubleArrayOf(1.0, 2.0, 2.5, 5.0, 10.0)

    /** Non-finite or negative values never reach the drawing code. */
    fun sane(v: Double): Double = if (v.isFinite() && v > 0.0) v else 0.0

    fun isWhole(values: List<Double>): Boolean = values.all { it.isFinite() && it == Math.rint(it) }

    /**
     * A "nice" 0..max axis with at most [maxIntervals] intervals. With [integerOnly] (counts) every tick is a whole number, so a
     * chart of 3 tasks reads 0, 1, 2, 3 and not 0, 1.25, 2.5, 3.75.
     */
    fun axis(maxValue: Double, integerOnly: Boolean = false, maxIntervals: Int = 4): Axis {
        val v = if (maxValue.isFinite() && maxValue > 0) maxValue else 0.0
        if (v == 0.0) return Axis(1.0, listOf(0.0, 1.0))
        val k0 = floor(log10(v / maxIntervals)).toInt() - 1
        for (k in k0..k0 + 3) {
            val base = 10.0.pow(k)
            for (s in STEPS) {
                val step = s * base
                if (integerOnly && (step < 1.0 || step != Math.rint(step))) continue
                val n = ceil(v / step - 1e-9).toInt().coerceAtLeast(1)
                if (n <= maxIntervals) return Axis(step * n, (0..n).map { it * step })
            }
        }
        return Axis(v, listOf(0.0, v))
    }

    private fun trim(d: Double, decimals: Int): String = String.format(Locale.US, "%.${decimals}f", d).let { if (it.contains('.')) it.trimEnd('0').trimEnd('.') else it }

    /** Short axis number: 950, 1.25k, 12k, 3.4M. Never NaN or Infinity. */
    fun format(v: Double): String {
        if (!v.isFinite()) return "0"
        val a = abs(v)
        val sign = if (v < 0) "-" else ""
        return sign + when {
            a >= 1e9 -> trim(a / 1e9, 2) + "B"
            a >= 1e6 -> trim(a / 1e6, 2) + "M"
            a >= 1e3 -> trim(a / 1e3, 2) + "k"
            a == Math.rint(a) -> a.toLong().toString()
            else -> trim(a, 2)
        }
    }

    /**
     * Vertical layout of a chart, in px. [top] leaves room for the tap read-out above the highest y label; [xLabelTop] is the gap from
     * the baseline to the x labels, so they start below the "0" y label (which is centred on the baseline) instead of running into it;
     * [bottom] fits one row of x labels. Everything follows the measured text height, so it still holds at a large system font size.
     */
    data class Frame(val top: Float, val bottom: Float, val xLabelTop: Float, val maxIntervals: Int)

    fun frame(heightPx: Float, labelHeightPx: Float, tooltipHeightPx: Float, dp: Float): Frame {
        val top = max(20f * dp, tooltipHeightPx + labelHeightPx / 2f + 2f * dp)
        val xLabelTop = labelHeightPx / 2f + 3f * dp
        val bottom = xLabelTop + labelHeightPx + 2f * dp
        return Frame(top, bottom, xLabelTop, maxIntervals(heightPx - top - bottom, labelHeightPx + 4f * dp))
    }

    /** At most 4 y intervals, fewer when the plot is too short for the labels to sit [minGapPx] apart (short charts, large fonts). */
    fun maxIntervals(plotHeightPx: Float, minGapPx: Float, cap: Int = 4): Int {
        if (!plotHeightPx.isFinite() || !minGapPx.isFinite() || minGapPx <= 0f) return cap
        return floor((plotHeightPx / minGapPx).toDouble()).toInt().coerceIn(1, cap)
    }

    /**
     * Bar-chart x labels: the smallest n (from [minStep]) such that, labelling every n-th bar with n slots of room each, every drawn
     * label is either whole or cut ("Huma…") to a stub that still tells the bars apart (at least 3 characters, no two stubs alike).
     * Cutting "Wk 19 Oct", "Wk 26 Oct", … to the same "Wk…" made every label useless; those now thin out instead.
     * [visibleChars] says how many leading characters of a label fit in a width (the rest is replaced by an ellipsis).
     */
    fun barLabelStep(labels: List<String>, slotPx: Float, gapPx: Float, minStep: Int, visibleChars: (String, Float) -> Int): Int {
        if (labels.isEmpty() || !slotPx.isFinite() || slotPx <= 0f) return 1
        for (n in minStep.coerceAtLeast(1)..labels.size) {
            val room = slotPx * n - gapPx
            val shown = labels.filterIndexed { i, _ -> i % n == 0 }
            val stubs = shown.map { l -> l.take(visibleChars(l, room).coerceIn(0, l.length)).trimEnd() }
            val readable = shown.indices.all { i -> stubs[i].length == shown[i].trimEnd().length || stubs[i].length >= 3 }
            val distinct = stubs.toSet().size == shown.toSet().size
            if (readable && distinct) return n
        }
        return labels.size
    }

    /** Draw every n-th label so that labels at [spacingPx] distance, each up to [labelWidthPx] wide, never overlap. */
    fun labelStep(spacingPx: Float, labelWidthPx: Float, gapPx: Float): Int {
        if (spacingPx <= 0f || !spacingPx.isFinite()) return 1
        return ceil(((labelWidthPx + gapPx) / spacingPx).toDouble()).toInt().coerceAtLeast(1)
    }
}
