package co.tay.app.feature.staticpages

import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme

/** Opens `https:`, `mailto:` and `tel:` links; silently ignores devices that have no handler (no mail app, no dialer). */
@Composable
fun rememberUriOpener(): (String) -> Unit {
    val handler = LocalUriHandler.current
    return remember(handler) { { uri -> runCatching { handler.openUri(uri) }; Unit } }
}

/** Renders [RichText] markup with bold runs and tappable document / mail links. */
@Composable
fun rememberRich(text: String, onDoc: (DocKey) -> Unit, onUri: (String) -> Unit): AnnotatedString {
    val c = TayTheme.colors
    val link = TextLinkStyles(SpanStyle(color = c.brandStrong, textDecoration = TextDecoration.Underline))
    return remember(text, c, onDoc, onUri) {
        buildAnnotatedString {
            RichText.parse(text).forEach { seg ->
                when (seg) {
                    is RichSegment.Plain -> append(seg.text)
                    is RichSegment.Bold -> withStyle(SpanStyle(fontWeight = FontWeight.Medium, color = c.fg)) { append(seg.text) }
                    is RichSegment.DocLink -> withLink(LinkAnnotation.Clickable("doc-${seg.doc.key}", link) { onDoc(seg.doc) }) { append(seg.label) }
                    is RichSegment.MailLink -> withLink(LinkAnnotation.Clickable("mail-${seg.address}", link) { onUri("mailto:${seg.address}") }) { append(seg.address) }
                }
            }
        }
    }
}

@Composable
fun RichParagraph(text: String, onDoc: (DocKey) -> Unit, onUri: (String) -> Unit, modifier: Modifier = Modifier) {
    Text(rememberRich(text, onDoc, onUri), modifier, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
}

@Composable
fun BulletList(items: List<String>, onDoc: (DocKey) -> Unit, onUri: (String) -> Unit, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        items.forEach { item ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 8.dp).size(6.dp).clip(CircleShape).background(c.brand))
                Text(rememberRich(item, onDoc, onUri), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            }
        }
    }
}

@Composable
fun SectionHeading(text: String, modifier: Modifier = Modifier) {
    Text(
        text, modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleMedium, color = TayTheme.colors.fg,
    )
}

/** Lays [items] out in [columns] equal-width columns with equal-height rows (cards stay aligned). */
fun <T> LazyListScope.gridRows(items: List<T>, columns: Int, key: String, content: @Composable (T) -> Unit) {
    val rows = items.chunked(columns.coerceAtLeast(1))
    rows.forEachIndexed { i, row ->
        item(key = "$key-$i") {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { Box(Modifier.weight(1f).fillMaxHeight()) { content(it) } }
                repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/** A tappable detail row (icon, small label, value). [onClick] null → plain text. */
@Composable
fun DetailRow(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, value: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val c = TayTheme.colors
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp).let { if (onClick != null) it.clickable(role = Role.Button, onClick = onClick) else it },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, null, Modifier.size(16.dp), tint = c.subtle)
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = c.subtle)
            Text(value, style = MaterialTheme.typography.bodyMedium, color = if (onClick != null) c.brandStrong else c.fg)
        }
    }
}
