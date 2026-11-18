package co.tay.app.feature.capture

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.Tone
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.TriangleAlert

enum class ConfidenceLevel(val word: String, val spoken: String) {
    High("High", "High confidence"), Check("Check", "Check this"), Low("Low", "Low confidence");

    companion object {
        const val LOW_THRESHOLD = 0.6
        const val HIGH_THRESHOLD = 0.8
        fun of(value: Double): ConfidenceLevel = when {
            value >= HIGH_THRESHOLD -> High
            value >= LOW_THRESHOLD -> Check
            else -> Low
        }
    }
}

/** "High · 92%" with an icon as well as colour (doc 03 §4.1), so confidence never relies on colour alone. */
@Composable
fun ConfidencePill(value: Double, modifier: Modifier = Modifier) {
    val level = ConfidenceLevel.of(value)
    val pct = Math.round(value * 100)
    TayBadge(
        text = "${level.word} · $pct%",
        modifier = modifier.semantics { contentDescription = "AI ${level.spoken}, $pct percent" },
        tone = when (level) { ConfidenceLevel.High -> Tone.Success; ConfidenceLevel.Check -> Tone.Warning; ConfidenceLevel.Low -> Tone.Danger },
        icon = when (level) { ConfidenceLevel.High -> Lucide.CircleCheck; ConfidenceLevel.Check -> Lucide.TriangleAlert; ConfidenceLevel.Low -> Lucide.CircleAlert },
    )
}
