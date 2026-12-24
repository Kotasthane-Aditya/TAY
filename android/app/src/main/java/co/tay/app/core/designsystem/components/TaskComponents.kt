package co.tay.app.core.designsystem.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskSource
import co.tay.app.domain.model.TaskStatus
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.Clock
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Paperclip
import com.composables.icons.lucide.Repeat2
import com.composables.icons.lucide.ShieldAlert
import co.tay.app.core.i18n.tr

// Task-related display pieces shared by Tasks, Dashboards, Follow-ups and the Admin portal (web `TaskBits.tsx`).

@Composable
fun PriorityBadge(priority: Priority, modifier: Modifier = Modifier) {
    val tone = when (priority) { Priority.High -> Tone.Danger; Priority.Medium -> Tone.Warning; Priority.Low -> Tone.Neutral }
    TayBadge(priority.label, modifier.semantics { contentDescription = tr("Priority: {label}", "label" to priority.label) }, tone)
}

@Composable
fun StatusBadge(status: TaskStatus, modifier: Modifier = Modifier) {
    val tone = when (status) { TaskStatus.Completed -> Tone.Success; TaskStatus.Overdue -> Tone.Danger; TaskStatus.InProgress -> Tone.Info; TaskStatus.Pending -> Tone.Neutral }
    TayBadge(status.label, modifier, tone)
}

@Composable
fun CategoryChip(category: Category?, modifier: Modifier = Modifier) {
    if (category != null) TayBadge(category.name, modifier, dot = parseHexColor(category.color))
}

/** The deadline ("Today, 5:00 pm"). With [timeOnly] just the clock time ("5:00 pm"), for lists that already group by day. */
@Composable
fun DueLabel(dueAt: String?, status: TaskStatus, modifier: Modifier = Modifier, timeOnly: Boolean = false, compactYear: Boolean = false) {
    val c = TayTheme.colors
    if (dueAt == null) { Text(tr("No deadline"), modifier, style = MaterialTheme.typography.bodySmall, color = c.subtle); return }
    val color = when (Format.dueTone(dueAt, status)) { Format.DueTone.Danger -> c.danger; Format.DueTone.Warning -> c.warning; Format.DueTone.Muted -> c.muted }
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Icon(if (timeOnly) Lucide.Clock else Lucide.CalendarClock, null, Modifier.size(14.dp), tint = color)
        Text(if (timeOnly) Format.time(dueAt) else Format.date(dueAt, withTime = true, compactYear = compactYear), style = MaterialTheme.typography.bodySmall, color = color, maxLines = 1)
    }
}

/** Whether [TaskFlags] would draw anything for this task. */
fun hasTaskFlags(task: Task): Boolean =
    task.pendingSync || task.source == TaskSource.Voice || (task.followUp != null && task.followUp.status.name != "Done") ||
        task.carryForwardCount > 0 || task.attachments.isNotEmpty() || (task.escalated == true && task.status != TaskStatus.Completed)

@Composable
fun TaskFlags(task: Task, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (task.pendingSync) Icon(Lucide.CloudOff, tr("Waiting to sync"), Modifier.size(14.dp), tint = c.warning)
        if (task.source == TaskSource.Voice) Icon(Lucide.Mic, tr("Captured by voice"), Modifier.size(14.dp), tint = c.subtle)
        if (task.followUp != null && task.followUp.status.name != "Done") Icon(Lucide.AlarmClock, tr("Has follow-up"), Modifier.size(14.dp), tint = c.subtle)
        if (task.carryForwardCount > 0) {
            Icon(Lucide.Repeat2, null, Modifier.size(14.dp), tint = c.subtle)
            Text("${task.carryForwardCount}", style = MaterialTheme.typography.bodySmall, color = c.subtle, modifier = Modifier.semantics { contentDescription = tr("Carried forward {carryForwardCount} times", "carryForwardCount" to task.carryForwardCount) })
        }
        if (task.attachments.isNotEmpty()) Icon(Lucide.Paperclip, tr("Has attachments"), Modifier.size(14.dp), tint = c.subtle)
        if (task.escalated == true && task.status != TaskStatus.Completed) Icon(Lucide.ShieldAlert, tr("Escalated"), Modifier.size(14.dp), tint = c.danger)
    }
}

/**
 * Compact task card used by lists, Kanban and dashboards. Three tight rows so more tasks fit on screen:
 * title + priority; due date + flags + assignees; then "number · category" with an optional [footer] (status, "Move to…").
 */
@Composable
fun TaskCard(
    task: Task,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    category: Category? = null,
    assignees: List<AvatarPerson> = emptyList(),
    compact: Boolean = false,
    footer: (@Composable () -> Unit)? = null,
    /** False hides the task id (e.g. "TSK-001"): ids are only meaningful for organisational tasks. */
    showNumber: Boolean = true,
    /** True drops the date and puts just the time left of the priority badge (the list shows the day as a heading above). */
    timeOnly: Boolean = false,
    /** True: two tight rows (title + priority, then deadline, id, category, flags, people and the footer) so a screen holds 5-6 tasks. */
    dense: Boolean = false,
) {
    val c = TayTheme.colors
    val showCategory = !compact && category != null
    val number = task.number?.takeIf { showNumber }
    if (dense) {
        TayCard(modifier, onClick = onClick, contentPadding = 8.dp) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                    Text(
                        task.title, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall,
                        color = if (task.status == TaskStatus.Completed) c.muted else c.fg,
                        textDecoration = if (task.status == TaskStatus.Completed) TextDecoration.LineThrough else null,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                    PriorityBadge(task.priority)
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        DueLabel(task.dueAt, task.status, timeOnly = timeOnly, compactYear = true)
                        number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle, maxLines = 1) }
                        if (!compact) {
                            val isPersonal = task.kind == TaskKind.Individual || !showNumber
                            val catLabel = category?.name ?: tr(if (isPersonal) "Personal" else "Work")
                            val catColor = category?.color ?: if (isPersonal) "#d97706" else "#0891b2"
                            Row(Modifier.weight(1f, fill = false), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(parseHexColor(catColor)))
                                Text(catLabel, style = MaterialTheme.typography.labelSmall, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        TaskFlags(task)
                    }
                    if (!compact && assignees.isNotEmpty()) AvatarStack(assignees, size = 22.dp)
                    footer?.invoke()
                }
            }
        }
        return
    }
    TayCard(modifier, onClick = onClick, contentPadding = 10.dp) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Text(
                    task.title, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall,
                    color = if (task.status == TaskStatus.Completed) c.muted else c.fg,
                    textDecoration = if (task.status == TaskStatus.Completed) TextDecoration.LineThrough else null,
                    maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
                if (timeOnly && task.dueAt != null) DueLabel(task.dueAt, task.status, Modifier.padding(top = 2.dp), timeOnly = true)
                PriorityBadge(task.priority)
            }
            if (timeOnly) {
                // Day lists: [id · category · flags .......... avatars] then [status .......... Move to…], no empty line.
                val showRow2 = number != null || showCategory || hasTaskFlags(task) || (!compact && assignees.isNotEmpty())
                if (showRow2) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle, maxLines = 1) }
                            if (showCategory && category != null) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(parseHexColor(category.color)))
                                Text(category.name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.labelSmall, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            TaskFlags(task)
                        }
                        if (!compact && assignees.isNotEmpty()) AvatarStack(assignees, size = 22.dp)
                    }
                }
                footer?.invoke()
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    DueLabel(task.dueAt, task.status, Modifier.weight(1f, fill = false))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TaskFlags(task)
                        if (!compact && assignees.isNotEmpty()) AvatarStack(assignees, size = 22.dp)
                    }
                }
                if (number != null || showCategory || footer != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle, maxLines = 1) }
                            if (showCategory && category != null) {
                                Box(Modifier.size(6.dp).clip(CircleShape).background(parseHexColor(category.color)))
                                Text(category.name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.labelSmall, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        footer?.invoke()
                    }
                }
            }
        }
    }
}
