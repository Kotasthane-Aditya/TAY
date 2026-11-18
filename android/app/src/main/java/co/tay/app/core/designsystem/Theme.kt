package co.tay.app.core.designsystem

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color

enum class ThemePref { Light, Dark, System }

private fun TayColors.toMaterial(): ColorScheme {
    val base = if (isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = brand, onPrimary = brandFg, primaryContainer = brandSoftOpaque, onPrimaryContainer = brandStrong,
        inversePrimary = brandStrong,
        secondary = muted, onSecondary = surface, secondaryContainer = surface2, onSecondaryContainer = fg,
        tertiary = info, onTertiary = Color.White, tertiaryContainer = infoSoft, onTertiaryContainer = info,
        background = bg, onBackground = fg,
        surface = surface, onSurface = fg, surfaceVariant = surface2, onSurfaceVariant = muted, surfaceTint = Color.Transparent,
        surfaceBright = surface, surfaceDim = bg,
        surfaceContainerLowest = surface, surfaceContainerLow = surface, surfaceContainer = surface2, surfaceContainerHigh = surface3, surfaceContainerHighest = surface3,
        inverseSurface = fg, inverseOnSurface = surface,
        outline = borderStrong, outlineVariant = border,
        error = danger, onError = Color.White, errorContainer = dangerSoft, onErrorContainer = danger,
        scrim = Color.Black,
    )
}

/**
 * Applies the tay design system. [brandHex] is the organisation's `branding.primaryColor` (or null for the product
 * default); changing it recomposes the whole app instantly, no restart.
 */
@Composable
fun TayTheme(pref: ThemePref = ThemePref.System, brandHex: String? = null, content: @Composable () -> Unit) {
    val dark = when (pref) { ThemePref.Light -> false; ThemePref.Dark -> true; ThemePref.System -> isSystemInDarkTheme() }
    val colors = remember(dark, brandHex) {
        val brand = parseHexColor(brandHex)
        if (dark) darkTayColors(brand) else lightTayColors(brand)
    }
    val scheme = remember(colors) { colors.toMaterial() }
    CompositionLocalProvider(LocalTayColors provides colors) {
        MaterialTheme(colorScheme = scheme, typography = TayTypography, shapes = TayShapes, content = content)
    }
}

/** Access the web-parity tokens: `TayTheme.colors.brandSoft`, `TayTheme.colors.muted`… */
object TayTheme {
    val colors: TayColors @Composable @ReadOnlyComposable get() = LocalTayColors.current
}
