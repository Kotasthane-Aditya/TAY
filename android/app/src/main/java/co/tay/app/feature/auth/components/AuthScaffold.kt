package co.tay.app.feature.auth.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import co.tay.app.R
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayIconButton
import com.composables.icons.lucide.ArrowLeft
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

/** The widest the auth card gets, on any screen. */
val AuthCardMaxWidth = 440.dp

/** "tay" in the foreground colour, ".co.in" in the product colour (web `TayWordmark`). */
@Composable
fun TayWordmark(modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(color = c.fg, fontWeight = FontWeight.ExtraBold)) { append("tay") }
            withStyle(SpanStyle(color = c.tay, fontWeight = FontWeight.Medium)) { append(".co.in") }
        },
        modifier, style = MaterialTheme.typography.titleLarge, maxLines = 1,
    )
}

/**
 * The product logo (two check marks above "TAY") used on every auth screen. It is a vector (sharp at any density) and sits on a
 * white chip so the blue artwork stays readable in the dark theme too.
 */
@Composable
fun TayBrandHeader(modifier: Modifier = Modifier) {
    Box(modifier.background(Color.White, RoundedCornerShape(14.dp)).padding(horizontal = 10.dp, vertical = 8.dp)) {
        Image(painterResource(R.drawable.ic_tay_logo), contentDescription = "tay.co.in", modifier = Modifier.height(64.dp))
    }
}

/**
 * Frame for the auth flow: brand header, one centred card (max 440 dp) and the public footer links. Scrolls, respects the
 * keyboard and system bars, and is usable in landscape and on 360x640 phones.
 *
 * [onBack] adds a back arrow above the header; [footerLinks] shows About / Contact / Terms / Privacy / Support.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AuthScaffold(
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = null,
    onOpenLink: ((AuthLink) -> Unit)? = null,
    maxWidth: androidx.compose.ui.unit.Dp = AuthCardMaxWidth,
    footer: @Composable (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val c = TayTheme.colors
    Box(modifier.fillMaxSize().background(c.bg).windowInsetsPadding(WindowInsets.safeDrawing)) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val minHeight = maxHeight
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).heightIn(min = minHeight).padding(horizontal = AppDimensions.gutter, vertical = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Column(Modifier.widthIn(max = maxWidth).fillMaxWidth(), horizontalAlignment = Alignment.Start) {
                    if (onBack != null) {
                        TayIconButton(Lucide.ArrowLeft, tr("Back"), onBack, tint = c.fg, modifier = Modifier.padding(start = 0.dp))
                    }
                    TayBrandHeader(Modifier.padding(vertical = 8.dp))
                    Spacer(Modifier.height(12.dp))
                    TayCard(contentPadding = 20.dp) { Column(verticalArrangement = Arrangement.spacedBy(0.dp)) { content() } }
                    footer?.let { Box(Modifier.padding(top = 20.dp).fillMaxWidth()) { it() } }
                    if (onOpenLink != null) {
                        FlowRow(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.Center) {
                            AuthLink.entries.forEach { link ->
                                TextButton(onClick = { onOpenLink(link) }) { Text(link.label, style = MaterialTheme.typography.labelMedium, color = c.subtle) }
                            }
                        }
                    }
                }
            }
        }
    }
}

enum class AuthLink {
    About, Contact, Terms, Privacy, Support;

    val label: String get() = when (this) { About -> tr("About"); Contact -> tr("Contact"); Terms -> tr("Terms"); Privacy -> tr("Privacy"); Support -> tr("Support") }
}

/** Page heading inside the card (web `AuthHeader`). */
@Composable
fun AuthHeading(title: String, modifier: Modifier = Modifier, subtitle: String? = null, icon: androidx.compose.ui.graphics.vector.ImageVector? = null) {
    val c = TayTheme.colors
    Column(modifier.fillMaxWidth().padding(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (icon != null) {
            Box(Modifier.size(44.dp).background(c.brand, co.tay.app.core.designsystem.AppShapes.card), contentAlignment = Alignment.Center) {
                androidx.compose.material3.Icon(icon, null, Modifier.size(22.dp), tint = c.brandFg)
            }
            Spacer(Modifier.height(6.dp))
        }
        Text(title, style = MaterialTheme.typography.headlineSmall, color = c.fg, modifier = Modifier.semantics { heading() })
        subtitle?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = c.muted) }
    }
}
