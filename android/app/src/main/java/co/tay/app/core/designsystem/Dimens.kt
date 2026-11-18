package co.tay.app.core.designsystem

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

object AppDimensions {
    val space1: Dp = 4.dp
    val space2: Dp = 8.dp
    val space3: Dp = 12.dp
    val space4: Dp = 16.dp
    val space5: Dp = 20.dp
    val space6: Dp = 24.dp
    val space8: Dp = 32.dp

    /** Horizontal page gutter; wide windows centre content within [ContentMaxWidth] instead of stretching it. */
    val gutter: Dp = 16.dp
    val ContentMaxWidth: Dp = 840.dp
    val FormMaxWidth: Dp = 560.dp

    /** Minimum touch target (Android accessibility guideline). */
    val minTouch: Dp = 48.dp
    val controlHeight: Dp = 44.dp
    val controlHeightSm: Dp = 36.dp
    val controlHeightLg: Dp = 52.dp
    val sidebarWidth: Dp = 280.dp
    val railWidth: Dp = 80.dp
}

/** Radii from the web: `--radius-card` 14px, controls `rounded-lg` 8px, badges pill, sheets 20px. */
object AppShapes {
    val card = RoundedCornerShape(14.dp)
    val control = RoundedCornerShape(8.dp)
    val chip = RoundedCornerShape(percent = 50)
    val sheet = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
    val dialog = RoundedCornerShape(16.dp)
}

val TayShapes = Shapes(
    extraSmall = RoundedCornerShape(4.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(14.dp),
    extraLarge = RoundedCornerShape(20.dp),
)
