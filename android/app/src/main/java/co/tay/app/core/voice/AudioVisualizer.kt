package co.tay.app.core.voice

import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme

/** True when the user switched animations off (Settings → Accessibility → Remove animations). */
@Composable
fun rememberReducedMotion(): Boolean {
    val resolver = LocalContext.current.contentResolver
    return remember { runCatching { Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false) }
}

/**
 * Bars driven by the microphone level (0..1). While [active] the newest level enters on the right and scrolls left,
 * like the web analyser. With reduced motion the bars do not scroll: they show the current level as a static profile.
 */
@Composable
fun AudioVisualizer(level: Float, active: Boolean, modifier: Modifier = Modifier, bars: Int = 32) {
    val c = TayTheme.colors
    val reduced = rememberReducedMotion()
    val history = remember(bars) { mutableStateListOf<Float>().also { l -> repeat(bars) { l.add(0f) } } }
    LaunchedEffect(level, active, reduced) {
        if (!active) {
            for (i in history.indices) history[i] = 0f
        } else if (reduced) {
            for (i in history.indices) history[i] = level * PROFILE[i % PROFILE.size]
        } else {
            history.removeAt(0)
            history.add(level)
        }
    }
    val live = c.brand
    val idle = c.border
    Canvas(
        modifier.fillMaxWidth().height(48.dp)
            .semantics { contentDescription = if (active) "Microphone level" else "Microphone idle" },
    ) {
        val gap = 3.dp.toPx()
        val barW = ((size.width - gap * (bars - 1)) / bars).coerceAtLeast(1f)
        val minH = 4.dp.toPx()
        history.forEachIndexed { i, v ->
            val h = (minH + (size.height - minH) * v).coerceAtMost(size.height)
            drawRoundRect(
                color = if (active && v > 0.02f) live else idle,
                topLeft = Offset(i * (barW + gap), (size.height - h) / 2f),
                size = Size(barW, h),
                cornerRadius = CornerRadius(barW / 2f, barW / 2f),
            )
        }
    }
}

private val PROFILE = floatArrayOf(0.35f, 0.6f, 0.85f, 1f, 0.8f, 0.55f, 0.4f)
