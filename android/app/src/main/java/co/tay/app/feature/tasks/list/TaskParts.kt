package co.tay.app.feature.tasks.list

import androidx.compose.foundation.clickable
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

/** "Move to…" menu replacing drag-and-drop: only valid manual targets (Overdue is derived by the server). */
@Composable
fun MoveToMenu(task: Task, busy: Boolean, onMove: (TaskStatus) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    val c = TayTheme.colors
    Box(modifier) {
        // Slimmer than a Material TextButton (which is at least 40dp tall) so the card footer stays one tight row.
        Row(
            Modifier.heightIn(min = 32.dp).clip(AppShapes.chip).clickable(enabled = !busy, role = Role.Button) { open = true }.padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(if (busy) tr("Updating…") else tr("Move to…"), style = MaterialTheme.typography.labelMedium, color = c.muted)
            Icon(Lucide.ChevronDown, null, Modifier.size(16.dp), tint = c.muted)
        }
        DropdownMenu(open, { open = false }) {
            TaskPermissions.statusTargets(task.status).forEach { s ->
                DropdownMenuItem(text = { Text(s.label) }, onClick = { open = false; onMove(s) })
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
) {
    val footer: (@Composable () -> Unit)? = if (showStatus || canChangeStatus) {
        {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                if (showStatus) StatusBadge(task.status)
                if (canChangeStatus) MoveToMenu(task, busy, onMove)
            }
        }
    } else null
    TaskCard(
        task, onOpen, modifier.fillMaxWidth().semantics { contentDescription = "${task.title}, ${task.status.label}" },
        category = lookups.category(task.categoryId), assignees = avatarPeople(task, lookups, meId, meName), compact = compact, footer = footer,
    )
}
