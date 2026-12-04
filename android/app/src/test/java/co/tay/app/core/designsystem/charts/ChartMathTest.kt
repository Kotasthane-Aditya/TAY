package co.tay.app.core.designsystem.charts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ChartMathTest {
    private fun ticks(max: Double, whole: Boolean = false) = ChartMath.axis(max, whole).ticks

    @Test fun countAxesUseWholeNumbers() {
        // the old axis showed 0, 2.5, 5, 7.5, 10 for a chart whose tallest bar is 6 tasks
        assertEquals(listOf(0.0, 2.0, 4.0, 6.0), ticks(6.0, true))
        assertEquals(listOf(0.0, 1.0, 2.0, 3.0), ticks(3.0, true))
        assertEquals(listOf(0.0, 1.0), ticks(1.0, true))
        assertEquals(listOf(0.0, 2.0, 4.0, 6.0, 8.0), ticks(7.0, true))
        for (max in 1..400) assertTrue("max $max", ticks(max.toDouble(), true).all { it == Math.rint(it) })
    }

    @Test fun axisAlwaysCoversTheMaximumWithAtMostFourIntervals() {
        for (max in listOf(0.3, 1.0, 3.0, 7.0, 9.99, 10.0, 99.0, 100.0, 101.0, 1234.0, 9_999_999.99, 10_000_120.49, 4.2e9)) {
            val a = ChartMath.axis(max)
            assertTrue("max $max -> ${a.max}", a.max >= max - 1e-9)
            assertTrue(a.ticks.size in 2..5)
            assertEquals(0.0, a.ticks.first(), 0.0); assertEquals(a.max, a.ticks.last(), 1e-6)
            // equal spacing
            val step = a.ticks[1] - a.ticks[0]
            a.ticks.zipWithNext().forEach { (x, y) -> assertEquals(step, y - x, step * 1e-9) }
        }
    }

    @Test fun axisForNothingToDraw() {
        assertEquals(listOf(0.0, 1.0), ticks(0.0)); assertEquals(listOf(0.0, 1.0), ticks(-5.0))
        assertEquals(listOf(0.0, 1.0), ticks(Double.NaN)); assertEquals(listOf(0.0, 1.0), ticks(Double.POSITIVE_INFINITY))
    }

    @Test fun niceDecimalSteps() {
        assertEquals(listOf(0.0, 25.0, 50.0, 75.0, 100.0), ticks(100.0))
        assertEquals(listOf(0.0, 250.0, 500.0, 750.0, 1000.0), ticks(1000.0))
        assertEquals(0.6, ChartMath.axis(0.5).max, 1e-9)
    }

    @Test fun compactNumbers() {
        assertEquals("0", ChartMath.format(0.0)); assertEquals("950", ChartMath.format(950.0)); assertEquals("2.5", ChartMath.format(2.5))
        assertEquals("1k", ChartMath.format(1000.0)); assertEquals("1.25k", ChartMath.format(1250.0)); assertEquals("1.5k", ChartMath.format(1500.0))
        assertEquals("12k", ChartMath.format(12000.0)); assertEquals("10M", ChartMath.format(10_000_000.0)); assertEquals("1.2B", ChartMath.format(1.2e9))
        // a thousand-and-something is rounded, not truncated (1999 used to read 1.9k)
        assertEquals("2k", ChartMath.format(1999.0))
        assertEquals("0", ChartMath.format(Double.NaN)); assertEquals("0", ChartMath.format(Double.POSITIVE_INFINITY))
        assertEquals("-3", ChartMath.format(-3.0))
    }

    @Test fun badValuesNeverReachTheCanvas() {
        assertEquals(0.0, ChartMath.sane(Double.NaN), 0.0); assertEquals(0.0, ChartMath.sane(Double.NEGATIVE_INFINITY), 0.0); assertEquals(0.0, ChartMath.sane(-1.0), 0.0)
        assertEquals(4.0, ChartMath.sane(4.0), 0.0)
        assertTrue(ChartMath.isWhole(listOf(0.0, 3.0, 12.0))); assertTrue(!ChartMath.isWhole(listOf(1.0, 2.5))); assertTrue(!ChartMath.isWhole(listOf(Double.NaN)))
    }

    @Test fun labelThinningUsesTheRealLabelWidth() {
        // 12 labels of 40px over 360px: spacing 32px -> show every 2nd (1 would overlap)
        assertEquals(1, ChartMath.labelStep(100f, 40f, 8f))
        assertEquals(2, ChartMath.labelStep(32f, 40f, 8f))
        assertEquals(3, ChartMath.labelStep(20f, 40f, 8f))
        assertEquals(1, ChartMath.labelStep(0f, 40f, 8f)); assertEquals(1, ChartMath.labelStep(Float.NaN, 40f, 8f))
    }

    @Test fun xLabelsStartBelowTheZeroLabel() {
        // the "0" y label is centred on the baseline; x labels used to start 4dp below it and ran into it ("₹0" on top of "1 Nov")
        for (scale in listOf(1f, 1.3f, 2f)) {
            val dp = 2.75f; val labelH = 15f * dp * scale; val tipH = 16f * dp * scale
            val f = ChartMath.frame(200f * dp, labelH, tipH, dp)
            assertTrue("scale $scale", f.xLabelTop > labelH / 2f)
            // the x labels fit inside the canvas, so they never spill into the legend below it
            assertTrue("scale $scale", f.bottom >= f.xLabelTop + labelH)
            // the tap read-out drawn at y=0 ends above the top y label
            assertTrue("scale $scale", f.top - labelH / 2f >= tipH)
        }
    }

    @Test fun fewerTicksWhenLabelsWouldTouch() {
        assertEquals(4, ChartMath.maxIntervals(300f, 40f))
        assertEquals(2, ChartMath.maxIntervals(100f, 40f))
        assertEquals(1, ChartMath.maxIntervals(10f, 40f)); assertEquals(1, ChartMath.maxIntervals(-5f, 40f))
        assertEquals(4, ChartMath.maxIntervals(Float.NaN, 40f))
        // and the axis honours the limit
        assertTrue(ChartMath.axis(6.0, true, maxIntervals = 2).ticks.size <= 3)
    }

    // 10px per character, 10px for the ellipsis
    private val mono: (String, Float) -> Int = { l, room -> if (l.length * 10f <= room) l.length else ((room - 10f) / 10f).toInt().coerceAtLeast(0) }

    @Test fun barLabelsThatWouldAllReadTheSameAreThinnedInstead() {
        val weeks = listOf("Wk 19 Oct", "Wk 26 Oct", "Wk 02 Nov", "Wk 09 Nov", "Wk 16 Nov", "Wk 23 Nov")
        // 44px slots: every label would be cut to "Wk …" -> label every 2nd bar ("Wk 19 O…", "Wk 02 N…", …)
        assertEquals(2, ChartMath.barLabelStep(weeks, 44f, 4f, 1, mono))
        // wide slots: every label whole
        assertEquals(1, ChartMath.barLabelStep(weeks, 100f, 4f, 1, mono))
    }

    @Test fun cutCategoryNamesThatStayDistinctKeepOneLabelPerBar() {
        val cats = listOf("Human Resources", "Operations", "Finance", "Website Revamp", "Globex Corp")
        // "Huma…", "Oper…", "Fina…", "Webs…", "Glob…" still tell the bars apart
        assertEquals(1, ChartMath.barLabelStep(cats, 54f, 4f, 1, mono))
        // the narrow-slot minimum still applies, and identical names do not force thinning
        assertEquals(3, ChartMath.barLabelStep(cats, 54f, 4f, 3, mono))
        assertEquals(1, ChartMath.barLabelStep(listOf("Same", "Same"), 100f, 4f, 1, mono))
        assertEquals(1, ChartMath.barLabelStep(emptyList(), 50f, 4f, 1, mono))
    }

    @Test fun bigAmountsKeepTheirCents() {
        // a Float chart value turned 9,876,893.21 into 9,876,893.00 in the tap tooltip
        assertEquals("9.88M", ChartMath.format(9_876_893.21))
        assertEquals(9_876_893.21, ChartMath.sane(9_876_893.21), 0.0)
    }
}
