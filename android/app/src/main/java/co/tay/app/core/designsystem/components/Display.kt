package co.tay.app.core.designsystem.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.utilities.Format
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Inbox
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.RefreshCw
import com.composables.icons.lucide.ShieldOff
import com.composables.icons.lucide.TriangleAlert
import co.tay.app.core.i18n.tr

@Composable
fun TayCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    contentPadding: Dp = 16.dp,
    content: @Composable () -> Unit,
) {
    val c = TayTheme.colors
    val base = modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface).border(BorderStroke(1.dp, c.border), AppShapes.card)
    Box((if (onClick != null) base.clickable(onClick = onClick) else base).padding(contentPadding)) { content() }
}

@Composable
fun CardHeader(title: String, modifier: Modifier = Modifier, subtitle: String? = null, action: @Composable (() -> Unit)? = null) {
    val c = TayTheme.colors
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.semantics { heading() })
            subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
        }
        action?.invoke()
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text.uppercase(), modifier.semantics { heading() }, style = MaterialTheme.typography.labelSmall, color = TayTheme.colors.subtle)
}

enum class Tone { Neutral, Brand, Danger, Success, Warning, Info }

/** Pill badge (web `Badge`). Status is always conveyed by text, never by colour alone. */
@Composable
fun TayBadge(text: String, modifier: Modifier = Modifier, tone: Tone = Tone.Neutral, dot: Color? = null, icon: ImageVector? = null) {
    val c = TayTheme.colors
    val (bg, fg) = when (tone) {
        Tone.Neutral -> c.surface2 to c.muted
        Tone.Brand -> c.brandSoftOpaque to c.brandStrong
        Tone.Danger -> c.dangerSoft to c.danger
        Tone.Success -> c.successSoft to c.success
        Tone.Warning -> c.warningSoft to c.warning
        Tone.Info -> c.infoSoft to c.info
    }
    Row(
        modifier.clip(AppShapes.chip).background(bg).then(if (tone == Tone.Neutral) Modifier.border(1.dp, c.border, AppShapes.chip) else Modifier)
            .padding(horizontal = 8.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        dot?.let { Box(Modifier.size(6.dp).clip(CircleShape).background(it)) }
        icon?.let { Icon(it, null, Modifier.size(12.dp), tint = fg) }
        Text(text, style = MaterialTheme.typography.labelMedium, color = fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun Avatar(name: String?, colorHex: String?, modifier: Modifier = Modifier, size: Dp = 34.dp) {
    val color = parseHexColor(colorHex)
    Box(
        modifier.size(size).clip(CircleShape).background(color).semantics { contentDescription = name ?: tr("Unassigned") },
        contentAlignment = Alignment.Center,
    ) { Text(Format.initials(name), color = Color.White, fontSize = (size.value * 0.38f).sp, style = MaterialTheme.typography.labelLarge) }
}

data class AvatarPerson(val name: String?, val colorHex: String?)

@Composable
fun AvatarStack(people: List<AvatarPerson>, modifier: Modifier = Modifier, max: Int = 3, size: Dp = 24.dp) {
    val c = TayTheme.colors
    Row(modifier.semantics { contentDescription = people.joinToString { it.name ?: tr("Unknown") } }) {
        people.take(max).forEachIndexed { i, p ->
            Avatar(p.name, p.colorHex, Modifier.offset(x = (-6 * i).dp).border(2.dp, c.surface, CircleShape), size)
        }
        if (people.size > max) {
            Box(
                Modifier.offset(x = (-6 * max).dp).size(size).clip(CircleShape).background(c.surface3).border(2.dp, c.surface, CircleShape),
                contentAlignment = Alignment.Center,
            ) { Text("+${people.size - max}", fontSize = (size.value * 0.4f).sp, color = c.muted, style = MaterialTheme.typography.labelMedium) }
        }
    }
}

@Composable
fun FullScreenLoader(modifier: Modifier = Modifier, label: String = tr("Loading")) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(Modifier.semantics { contentDescription = label }, color = TayTheme.colors.brand)
    }
}

@Composable
fun InlineLoader(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(Modifier.size(28.dp).semantics { contentDescription = tr("Loading") }, strokeWidth = 3.dp, color = TayTheme.colors.brand)
    }
}

/** Shimmering placeholder block for loading states. */
@Composable
fun Skeleton(modifier: Modifier = Modifier, height: Dp = 16.dp) {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(0.45f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "alpha")
    Box(modifier.height(height).alpha(alpha).clip(AppShapes.control).background(TayTheme.colors.surface3))
}

@Composable
fun SkeletonList(count: Int = 5, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(16.dp).semantics { contentDescription = tr("Loading") }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        repeat(count) {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Skeleton(Modifier.fillMaxWidth(0.4f), 12.dp)
                    Skeleton(Modifier.fillMaxWidth(0.9f), 16.dp)
                    Skeleton(Modifier.fillMaxWidth(0.6f), 12.dp)
                }
            }
        }
    }
}

@Composable
fun EmptyState(
    title: String,
    modifier: Modifier = Modifier,
    body: String? = null,
    icon: ImageVector = Lucide.Inbox,
    action: @Composable (() -> Unit)? = null,
) {
    val c = TayTheme.colors
    Column(modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(48.dp).clip(CircleShape).background(c.surface2), contentAlignment = Alignment.Center) { Icon(icon, null, Modifier.size(24.dp), tint = c.subtle) }
        Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg, textAlign = TextAlign.Center)
        body?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = c.muted, textAlign = TextAlign.Center) }
        action?.let { Box(Modifier.padding(top = 8.dp)) { it() } }
    }
}

/** A failed load, with the right icon/title for the cause and a Retry button. */
@Composable
fun ErrorState(error: ApiError, modifier: Modifier = Modifier, onRetry: (() -> Unit)? = null) {
    val (icon, title) = when (error.kind) {
        ErrorKind.Offline, ErrorKind.Network -> Lucide.CloudOff to tr("You're offline")
        ErrorKind.Forbidden -> Lucide.ShieldOff to tr("You don't have access")
        ErrorKind.NotFound -> Lucide.CircleAlert to tr("Not found")
        else -> Lucide.TriangleAlert to tr("Something went wrong")
    }
    EmptyState(
        title = title, body = error.message, icon = icon, modifier = modifier.semantics { liveRegion = LiveRegionMode.Polite },
        action = if (onRetry != null && error.kind != ErrorKind.Forbidden) ({ TayButton(tr("Try again"), onRetry, variant = ButtonVariant.Secondary, leadingIcon = Lucide.RefreshCw) }) else null,
    )
}

/** Inline banner for form-level and page-level messages. */
@Composable
fun InfoBanner(text: String, modifier: Modifier = Modifier, tone: Tone = Tone.Info, icon: ImageVector? = null, action: @Composable (() -> Unit)? = null) {
    val c = TayTheme.colors
    val (bg, fg) = when (tone) {
        Tone.Danger -> c.dangerSoft to c.danger
        Tone.Success -> c.successSoft to c.success
        Tone.Warning -> c.warningSoft to c.warning
        Tone.Brand -> c.brandSoftOpaque to c.brandStrong
        else -> c.infoSoft to c.info
    }
    Row(
        modifier.fillMaxWidth().clip(AppShapes.control).background(bg).padding(12.dp).semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        icon?.let { Icon(it, null, Modifier.size(18.dp), tint = fg) }
        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = fg)
        action?.invoke()
    }
}

@Composable
fun KeyValueRow(label: String, value: String, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(label, Modifier.width(112.dp), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
        Text(value, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.fg)
    }
}

@Composable
fun TayDivider(modifier: Modifier = Modifier) = HorizontalDivider(modifier, color = TayTheme.colors.border)

/** Big number with a caption (dashboards, admin totals). */
@Composable
fun StatTile(label: String, value: String, modifier: Modifier = Modifier, tone: Tone = Tone.Neutral, caption: String? = null) {
    val c = TayTheme.colors
    val valueColor = when (tone) { Tone.Danger -> c.danger; Tone.Success -> c.success; Tone.Warning -> c.warning; Tone.Info -> c.info; Tone.Brand -> c.brandStrong; else -> c.fg }
    TayCard(modifier, contentPadding = 14.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(value, style = MaterialTheme.typography.headlineMedium, color = valueColor)
            caption?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.muted) }
        }
    }
}
