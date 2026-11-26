package co.tay.app.core.designsystem.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonColors
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.i18n.tr

enum class ButtonVariant { Primary, Secondary, Outline, Ghost, Danger, Success }
enum class ButtonSize { Sm, Md, Lg }

@Composable
private fun variantColors(v: ButtonVariant): Pair<ButtonColors, BorderStroke?> {
    val c = TayTheme.colors
    val disabledContainer = c.surface3
    val disabledContent = c.subtle
    @Composable fun colors(container: Color, content: Color) = ButtonDefaults.buttonColors(container, content, disabledContainer, disabledContent)
    return when (v) {
        ButtonVariant.Primary -> colors(c.brand, c.brandFg) to null
        ButtonVariant.Secondary -> colors(c.surface2, c.fg) to BorderStroke(1.dp, c.border)
        ButtonVariant.Outline -> colors(Color.Transparent, c.fg) to BorderStroke(1.dp, c.borderStrong)
        ButtonVariant.Ghost -> colors(Color.Transparent, c.muted) to null
        ButtonVariant.Danger -> colors(c.danger, Color.White) to null
        ButtonVariant.Success -> colors(c.success, Color.White) to null
    }
}

/** The app's button (web `Button`). While [loading] it shows a spinner and ignores taps. */
@Composable
fun TayButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: ButtonVariant = ButtonVariant.Primary,
    size: ButtonSize = ButtonSize.Md,
    enabled: Boolean = true,
    loading: Boolean = false,
    leadingIcon: ImageVector? = null,
) {
    val (colors, border) = variantColors(variant)
    val height = when (size) { ButtonSize.Sm -> AppDimensions.controlHeightSm; ButtonSize.Md -> AppDimensions.controlHeight; ButtonSize.Lg -> AppDimensions.controlHeightLg }
    val hPad = when (size) { ButtonSize.Sm -> 12.dp; ButtonSize.Md -> 16.dp; ButtonSize.Lg -> 24.dp }
    Button(
        onClick = { if (!loading) onClick() },
        modifier = modifier.heightIn(min = height),
        enabled = enabled && !loading,
        shape = AppShapes.control,
        colors = colors,
        border = border,
        contentPadding = PaddingValues(horizontal = hPad, vertical = 0.dp),
        elevation = null,
    ) {
        ButtonContent(text, loading, leadingIcon, if (size == ButtonSize.Sm) 16.dp else 18.dp)
    }
}

@Composable
private fun RowScope.ButtonContent(text: String, loading: Boolean, icon: ImageVector?, iconSize: androidx.compose.ui.unit.Dp) {
    if (loading) {
        CircularProgressIndicator(Modifier.size(iconSize).semantics { contentDescription = tr("Loading") }, strokeWidth = 2.dp, color = androidx.compose.material3.LocalContentColor.current)
        Spacer(Modifier.width(8.dp))
    } else if (icon != null) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(iconSize))
        Spacer(Modifier.width(8.dp))
    }
    Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
}

@Composable
fun TayIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = TayTheme.colors.muted,
    filled: Boolean = false,
) {
    val c = TayTheme.colors
    IconButton(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        colors = IconButtonDefaults.iconButtonColors(
            containerColor = if (filled) c.brand else Color.Transparent,
            contentColor = if (filled) c.brandFg else tint,
            disabledContentColor = c.subtle,
        ),
    ) { Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(22.dp)) }
}

