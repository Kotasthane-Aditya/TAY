package co.tay.app.core.designsystem

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb

/**
 * The web design tokens (web/src/index.css) as a Compose palette. Names match the Tailwind utilities used on the web
 * (`bg-surface`, `text-muted`, `bg-brand-soft`…) so a web component and its Android twin read the same.
 */
@Immutable
data class TayColors(
    val bg: Color, val surface: Color, val surface2: Color, val surface3: Color,
    val border: Color, val borderStrong: Color,
    val fg: Color, val muted: Color, val subtle: Color,
    val brand: Color, val brandFg: Color, val brandSoft: Color, val brandStrong: Color,
    val danger: Color, val dangerSoft: Color,
    val success: Color, val successSoft: Color,
    val warning: Color, val warningSoft: Color,
    val info: Color, val infoSoft: Color,
    /** The tay.co.in product colour (wordmark). Independent of the organisation's brand override. */
    val tay: Color,
    val isDark: Boolean,
    val expense: Map<String, Color>,
) {
    /** `brandSoft` over the surface, for places that need an opaque colour (Material containers). */
    val brandSoftOpaque: Color get() = brandSoft.compositeOver(surface)
}

val DefaultBrand = Color(0xFF4F46E5)

private val ExpenseLight = mapOf(
    "travel" to Color(0xFF2563EB), "food" to Color(0xFFEA580C), "fuel" to Color(0xFFB45309), "office" to Color(0xFF7C3AED),
    "utilities" to Color(0xFF0891B2), "client" to Color(0xFFDB2777), "medical" to Color(0xFFDC2626), "shopping" to Color(0xFF059669),
    "other" to Color(0xFF64748B),
    // Income categories (greens/teals/blues so income never reads as spend)
    "salary" to Color(0xFF15803D), "business" to Color(0xFF0F766E), "freelance" to Color(0xFF0284C7), "investment" to Color(0xFF4F46E5),
    "refund" to Color(0xFFB45309), "gift" to Color(0xFFBE185D),
)
private val ExpenseDark = mapOf(
    "travel" to Color(0xFF60A5FA), "food" to Color(0xFFFB923C), "fuel" to Color(0xFFFBBF24), "office" to Color(0xFFA78BFA),
    "utilities" to Color(0xFF22D3EE), "client" to Color(0xFFF472B6), "medical" to Color(0xFFF87171), "shopping" to Color(0xFF34D399),
    "other" to Color(0xFF94A3B8),
    "salary" to Color(0xFF4ADE80), "business" to Color(0xFF2DD4BF), "freelance" to Color(0xFF38BDF8), "investment" to Color(0xFFA5B4FC),
    "refund" to Color(0xFFFBBF24), "gift" to Color(0xFFF472B6),
)

/** Picks black or white text for a brand colour (WCAG relative luminance, same 0.4 threshold as `contrastText`). */
fun contrastOn(brand: Color): Color = if (brand.luminance() > 0.4f) Color(0xFF111827) else Color.White

fun lightTayColors(brand: Color = DefaultBrand) = TayColors(
    bg = Color(0xFFF6F7FB), surface = Color(0xFFFFFFFF), surface2 = Color(0xFFF2F4F8), surface3 = Color(0xFFE8EBF2),
    border = Color(0xFFE3E6EE), borderStrong = Color(0xFFCDD2DE),
    fg = Color(0xFF111827), muted = Color(0xFF5B6475), subtle = Color(0xFF8A93A5),
    brand = brand, brandFg = contrastOn(brand), brandSoft = brand.copy(alpha = 0.12f),
    brandStrong = lerp(brand, Color.Black, 0.18f),
    danger = Color(0xFFDC2626), dangerSoft = Color(0xFFFDECEC),
    success = Color(0xFF15803D), successSoft = Color(0xFFE7F6EC),
    warning = Color(0xFFB45309), warningSoft = Color(0xFFFDF3E2),
    info = Color(0xFF0369A1), infoSoft = Color(0xFFE5F3FB),
    tay = Color(0xFF4F46E5), isDark = false, expense = ExpenseLight,
)

fun darkTayColors(brand: Color = DefaultBrand) = TayColors(
    bg = Color(0xFF0B0E14), surface = Color(0xFF131722), surface2 = Color(0xFF1A1F2C), surface3 = Color(0xFF232A3A),
    border = Color(0xFF262D3D), borderStrong = Color(0xFF364055),
    fg = Color(0xFFE8EBF2), muted = Color(0xFFA1A9BA), subtle = Color(0xFF737C8F),
    brand = brand, brandFg = contrastOn(brand), brandSoft = brand.copy(alpha = 0.22f),
    brandStrong = lerp(brand, Color.White, 0.25f),
    danger = Color(0xFFF87171), dangerSoft = Color(0xFF3A1618),
    success = Color(0xFF4ADE80), successSoft = Color(0xFF11291A),
    warning = Color(0xFFFBBF24), warningSoft = Color(0xFF33250C),
    info = Color(0xFF38BDF8), infoSoft = Color(0xFF0C2533),
    tay = Color(0xFFA5B4FC), isDark = true, expense = ExpenseDark,
)

/** Parses `#rrggbb` (the only format the server accepts for branding). Falls back to the default brand. */
fun parseHexColor(hex: String?): Color {
    val h = hex?.trim() ?: return DefaultBrand
    if (!Regex("^#[0-9a-fA-F]{6}$").matches(h)) return DefaultBrand
    return Color(0xFF000000 or h.substring(1).toLong(16))
}

fun Color.toHex(): String = "#%06x".format(0xFFFFFF and toArgbCompat())
private fun Color.toArgbCompat(): Int = this.toArgb()

val LocalTayColors = staticCompositionLocalOf { lightTayColors() }
