package co.tay.app.feature.tasks.list

import androidx.compose.foundation.clickable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpOffset
import co.tay.app.domain.model.TaskKind
import com.composables.icons.lucide.ArrowRightLeft
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.CirclePlay
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.Clock
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.AvatarPerson
import co.tay.app.core.designsystem.components.StatusBadge
import co.tay.app.core.designsystem.components.TaskCard
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.logic.TaskPermissions
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

/** Avatars for a task's assignees (falls back to the signed-in user's own name when the directory has not loaded). */
fun avatarPeople(task: Task, lookups: Lookups, meId: String?, meName: String?): List<AvatarPerson> = task.assigneeIds.map { id ->
    val p = lookups.person(id)
    AvatarPerson(p?.name ?: if (id == meId) meName else null, p?.avatarColor)
}

/** Icon and tint that go with a status in the "Move to…" menu. */
private data class StatusLook(val icon: androidx.compose.ui.graphics.vector.ImageVector, val tint: Color)

@Composable
private fun statusLook(s: TaskStatus): StatusLook {
    val c = TayTheme.colors
    return when (s) {
        TaskStatus.Pending -> StatusLook(Lucide.Clock, c.muted)
        TaskStatus.InProgress -> StatusLook(Lucide.CirclePlay, c.info)
        TaskStatus.Completed -> StatusLook(Lucide.CircleCheck, c.success)
        TaskStatus.Overdue -> StatusLook(Lucide.CircleAlert, c.danger)
    }
}

/**
 * "Move to…" control replacing drag-and-drop: a soft brand pill that opens a rounded menu of the valid manual targets, each
 * with its own status icon (Overdue is derived by the server, so it is never offered).
 */
@Composable
fun MoveToMenu(task: Task, busy: Boolean, onMove: (TaskStatus) -> Unit, modifier: Modifier = Modifier, showCurrent: Boolean = false) {
    var open by remember { mutableStateOf(false) }
    val c = TayTheme.colors
    val chevron by animateFloatAsState(if (open) 180f else 0f, label = "moveToChevron")
    Box(modifier) {
        Row(
            Modifier.heightIn(min = if (showCurrent) 28.dp else 32.dp)
                .clip(AppShapes.chip)
                .background(c.brandSoftOpaque)
                .border(1.dp, c.brand.copy(alpha = 0.35f), AppShapes.chip)
                .clickable(enabled = !busy, role = Role.Button) { open = true }
                .padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (busy) CircularProgressIndicator(Modifier.size(14.dp), color = c.brandStrong, strokeWidth = 2.dp)
            else Icon(Lucide.ArrowRightLeft, null, Modifier.size(14.dp), tint = c.brandStrong)
            // showCurrent (dense list): the pill names the current status and still opens the "Move to" menu, so one control does both jobs.
            Text(if (busy) tr("Updating…") else if (showCurrent) task.status.label else tr("Move to…"), style = MaterialTheme.typography.labelMedium, color = c.brandStrong, maxLines = 1)
            Icon(Lucide.ChevronDown, null, Modifier.size(16.dp).rotate(chevron), tint = c.brandStrong)
        }
        DropdownMenu(
            expanded = open, onDismissRequest = { open = false },
            offset = DpOffset(0.dp, 6.dp), shape = RoundedCornerShape(14.dp), containerColor = c.surface,
            tonalElevation = 0.dp, shadowElevation = 8.dp, border = BorderStroke(1.dp, c.border),
        ) {
            Text(
                tr("Move to").uppercase(), Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp),
                style = MaterialTheme.typography.labelSmall, color = c.subtle,
            )
            TaskPermissions.statusTargets(task.status).forEach { s ->
                val look = statusLook(s)
                DropdownMenuItem(
                    text = { Text(s.label, style = MaterialTheme.typography.bodyMedium, color = c.fg) },
                    leadingIcon = {
                        Box(Modifier.size(28.dp).clip(CircleShape).background(look.tint.copy(alpha = 0.14f)), contentAlignment = Alignment.Center) {
                            Icon(look.icon, null, Modifier.size(16.dp), tint = look.tint)
                        }
                    },
                    onClick = { open = false; onMove(s) },
                    modifier = Modifier.heightIn(min = 48.dp).widthIn(min = 180.dp),
                )
            }
        }
    }
}

/**
 * A task card with its status and the "Move to…" control underneath. [showStatus] is false on the board, where the column
 * already says the status. The control is only offered to people who may change the status.
 */
@Composable
fun TaskRowCard(
    task: Task,
    lookups: Lookups,
    canChangeStatus: Boolean,
    busy: Boolean,
    meId: String?,
    meName: String?,
    onOpen: () -> Unit,
    onMove: (TaskStatus) -> Unit,
    modifier: Modifier = Modifier,
    showStatus: Boolean = true,
    compact: Boolean = false,
    /** True: the list groups by day, so the card shows only the time (left of the priority). */
    timeOnly: Boolean = false,
    /** True: the space-saving two-row card (see [TaskCard]); the status and "Move to" control share one pill. */
    dense: Boolean = false,
) {
    val footer: (@Composable () -> Unit)? = if (dense && showStatus) {
        {
            if (canChangeStatus) MoveToMenu(task, busy, onMove, showCurrent = true) else StatusBadge(task.status)
        }
    } else if (showStatus || canChangeStatus) {
        {
            // Day lists give the footer its own full-width line: status on the left, the "Move to…" pill on the right.
            Row(
                if (timeOnly) Modifier.fillMaxWidth() else Modifier, verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = if (timeOnly) Arrangement.SpaceBetween else Arrangement.spacedBy(2.dp),
            ) {
                if (showStatus) StatusBadge(task.status) else Spacer(Modifier.size(0.dp))
                if (canChangeStatus) MoveToMenu(task, busy, onMove)
            }
        }
    } else null
    TaskCard(
        task, onOpen, modifier.fillMaxWidth().semantics { contentDescription = "${task.title}, ${task.status.label}" },
        category = lookups.category(task.categoryId), assignees = avatarPeople(task, lookups, meId, meName), compact = compact, footer = footer,
        // Task ids are for organisational tasks; a personal to-do (made by me, for me alone) has no id on screen.
        showNumber = meId == null || !TaskKind.isIndividual(task, meId), timeOnly = timeOnly, dense = dense,
    )
}
