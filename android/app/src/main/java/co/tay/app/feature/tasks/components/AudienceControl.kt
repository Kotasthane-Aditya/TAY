package co.tay.app.feature.tasks.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.SegmentedControl
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.i18n.tr
import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.feature.tasks.logic.AudienceInfo
import co.tay.app.feature.tasks.logic.AudienceStatus
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.TriangleAlert

/** Only me / Only others / Me & others, with the AI's pick underneath (web `AudienceControl`). */
@Composable
fun AudienceControl(mode: AudienceMode, onMode: (AudienceMode) -> Unit, info: AudienceInfo, onSuggest: () -> Unit, canSuggest: Boolean, modifier: Modifier = Modifier, enabled: Boolean = true) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        FieldFrame(tr("Who is this task for?")) {
            SegmentedControl(
                options = listOf(
                    Option(AudienceMode.Me, tr("Only me"), enabled = enabled),
                    Option(AudienceMode.Others, tr("Only others"), enabled = enabled),
                    Option(AudienceMode.MeAndOthers, tr("Me & others"), enabled = enabled),
                ),
                selected = mode, onSelect = onMode,
            )
        }
        AudienceNote(info)
        TayButton(tr("Suggest people with AI"), onSuggest, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = enabled && canSuggest && !info.thinking, leadingIcon = Lucide.Sparkles)
    }
}

/** One line: what the AI is doing or picked. Shows nothing when there is nothing to say. */
@Composable
fun AudienceNote(info: AudienceInfo, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    when {
        info.status == AudienceStatus.Idle -> Unit
        info.thinking -> NoteLine(tr("AI is choosing who this is for…"), c.subtle, null, modifier)
        info.status == AudienceStatus.Failed -> NoteLine(tr("Couldn’t suggest people. Choose them yourself."), c.warning, Lucide.TriangleAlert, modifier)
        info.needsPeople -> NoteLine(
            info.group?.let { tr("Nobody under you matches “{group}”. Choose people yourself.", "group" to it) } ?: tr("Choose at least one person"),
            c.warning, Lucide.TriangleAlert, modifier,
        )
        info.group != null -> NoteLine(
            tr("AI picked: {group}", "group" to info.group) + if (info.unsure) " · ${tr("Please check")}" else "",
            if (info.unsure) c.warning else c.brandStrong, Lucide.Sparkles, modifier,
        )
    }
}

@Composable
private fun NoteLine(text: String, color: Color, icon: ImageVector?, modifier: Modifier) {
    Row(modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (icon == null) CircularProgressIndicator(Modifier.size(14.dp), color = color, strokeWidth = 2.dp) else Icon(icon, null, Modifier.size(14.dp), tint = color)
        Text(text, style = MaterialTheme.typography.bodySmall, color = color)
    }
}
