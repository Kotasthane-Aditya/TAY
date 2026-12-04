package co.tay.app.feature.tasks.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.ActivityEntry
import co.tay.app.domain.model.ActivityType
import co.tay.app.domain.model.TaskStatus
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.ArrowRightLeft
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CircleDot
import com.composables.icons.lucide.CirclePlus
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.MessageSquare
import com.composables.icons.lucide.Paperclip
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Repeat2
import com.composables.icons.lucide.ShieldAlert
import com.composables.icons.lucide.ThumbsDown
import com.composables.icons.lucide.ThumbsUp
import com.composables.icons.lucide.UserPlus
import co.tay.app.core.i18n.tr

private data class ActivityStyle(val icon: ImageVector, val bg: Color, val fg: Color)

@Composable
private fun styleFor(type: ActivityType): ActivityStyle {
    val c = TayTheme.colors
    return when (type) {
        ActivityType.Created -> ActivityStyle(Lucide.CirclePlus, c.brandSoftOpaque, c.brandStrong)
        ActivityType.Updated -> ActivityStyle(Lucide.Pencil, c.surface2, c.muted)
        ActivityType.StatusChanged -> ActivityStyle(Lucide.ArrowRightLeft, c.infoSoft, c.info)
        ActivityType.DeadlineChanged -> ActivityStyle(Lucide.CalendarClock, c.warningSoft, c.warning)
        ActivityType.Snoozed -> ActivityStyle(Lucide.AlarmClock, c.surface2, c.muted)
        ActivityType.Assigned -> ActivityStyle(Lucide.UserPlus, c.brandSoftOpaque, c.brandStrong)
        ActivityType.ExtensionRequested -> ActivityStyle(Lucide.Hourglass, c.warningSoft, c.warning)
        ActivityType.ExtensionApproved -> ActivityStyle(Lucide.ThumbsUp, c.successSoft, c.success)
        ActivityType.ExtensionRejected -> ActivityStyle(Lucide.ThumbsDown, c.dangerSoft, c.danger)
        ActivityType.Completed -> ActivityStyle(Lucide.CircleCheck, c.successSoft, c.success)
        ActivityType.CarriedForward -> ActivityStyle(Lucide.Repeat2, c.warningSoft, c.warning)
        ActivityType.Escalated -> ActivityStyle(Lucide.ShieldAlert, c.dangerSoft, c.danger)
        ActivityType.FollowUpEvent -> ActivityStyle(Lucide.AlarmClock, c.infoSoft, c.info)
        ActivityType.Comment -> ActivityStyle(Lucide.MessageSquare, c.surface2, c.fg)
        ActivityType.AttachmentEvent -> ActivityStyle(Lucide.Paperclip, c.surface2, c.muted)
    }
}

/** Status keys become labels, ISO dates become friendly dates (web `metaValue`). */
internal fun metaValue(v: String?): String {
    if (v.isNullOrEmpty()) return "—"
    TaskStatus.entries.firstOrNull { it.wire == v }?.let { return it.label }
    if (Regex("^\\d{4}-\\d{2}-\\d{2}T").containsMatchIn(v)) return Format.date(v, true)
    return v
}

/** Vertical activity feed (web `ActivityTimeline`). [actorName] resolves a user id to a display name. */
@Composable
fun ActivityTimeline(
    entries: List<ActivityEntry>,
    actorName: (String) -> String?,
    modifier: Modifier = Modifier,
    empty: String = tr("No activity yet."),
) {
    val c = TayTheme.colors
    if (entries.isEmpty()) {
        Text(empty, modifier.fillMaxWidth().padding(vertical = 24.dp), style = MaterialTheme.typography.bodyMedium, color = c.subtle, textAlign = TextAlign.Center)
        return
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        entries.forEach { a ->
            val s = styleFor(a.type)
            val actor = actorName(a.actorId) ?: if (a.actorId == "system" || a.actorId.isEmpty()) tr("System") else tr("Someone")
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(32.dp).clip(CircleShape).background(s.bg), contentAlignment = Alignment.Center) { Icon(s.icon, null, Modifier.size(16.dp), tint = s.fg) }
                Column(Modifier.weight(1f)) {
                    Text(
                        if (a.type == ActivityType.Comment) tr("{actor} commented", "actor" to actor) else "$actor ${a.message}",
                        style = MaterialTheme.typography.bodyMedium, color = if (a.type == ActivityType.Comment) c.fg else c.muted,
                    )
                    if (a.type == ActivityType.Comment) {
                        Text(a.message, Modifier.padding(top = 4.dp).fillMaxWidth().clip(AppShapes.control).background(c.surface2).padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                    }
                    val meta = a.meta
                    if (a.type != ActivityType.Comment && meta != null && (meta.from != null || meta.to != null || meta.reason != null)) {
                        Column(Modifier.padding(top = 2.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            if (meta.from != null || meta.to != null) {
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(metaValue(meta.from), style = MaterialTheme.typography.bodySmall, color = c.subtle, textDecoration = TextDecoration.LineThrough)
                                    Text("→ ${metaValue(meta.to)}", style = MaterialTheme.typography.bodySmall, color = c.fg)
                                }
                            }
                            meta.reason?.let { Text("“$it”", style = MaterialTheme.typography.bodySmall, color = c.muted, fontStyle = FontStyle.Italic) }
                        }
                    }
                    Text(Format.relative(a.at), Modifier.padding(top = 2.dp), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
        }
    }
}
