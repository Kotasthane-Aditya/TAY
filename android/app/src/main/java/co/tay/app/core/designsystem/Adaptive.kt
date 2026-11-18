package co.tay.app.core.designsystem

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.windowsizeclass.WindowSizeClass
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp

/** Provided once at the root. Everything adaptive reads it instead of measuring screens itself. */
val LocalWindowWidth = compositionLocalOf { WindowWidthSizeClass.Compact }

val isCompactWidth: Boolean @Composable get() = LocalWindowWidth.current == WindowWidthSizeClass.Compact
val isExpandedWidth: Boolean @Composable get() = LocalWindowWidth.current == WindowWidthSizeClass.Expanded

fun WindowSizeClass.widthClass(): WindowWidthSizeClass = widthSizeClass

/**
 * Centres page content and caps its width so forms/lists don't stretch edge-to-edge on tablets and unfolded foldables.
 * On phones it is a no-op (content fills the width).
 */
@Composable
fun ContentWidth(
    modifier: Modifier = Modifier,
    maxWidth: Dp = AppDimensions.ContentMaxWidth,
    content: @Composable () -> Unit,
) {
    Box(modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        Box(Modifier.widthIn(max = maxWidth).fillMaxWidth()) { content() }
    }
}

/** Number of columns for card grids: 1 on phones, 2 on medium windows, 3 on expanded. */
@Composable
fun adaptiveColumns(compact: Int = 1, medium: Int = 2, expanded: Int = 3): Int = when (LocalWindowWidth.current) {
    WindowWidthSizeClass.Compact -> compact
    WindowWidthSizeClass.Medium -> medium
    else -> expanded
}
