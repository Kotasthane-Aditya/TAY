package co.tay.app.feature.tasks.list

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.isCompactWidth
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User
import co.tay.app.feature.tasks.components.Lookups
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

private val BOARD_COLUMNS = listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue, TaskStatus.Completed)

@Composable
private fun accentFor(s: TaskStatus): Color = with(TayTheme.colors) {
    when (s) { TaskStatus.Pending -> subtle; TaskStatus.InProgress -> info; TaskStatus.Overdue -> danger; TaskStatus.Completed -> success }
}

/**
 * Status board. Phones: one status column per screen width that snaps while swiping sideways. Wide windows: all four columns
 * side by side. Cards have a "Move to…" menu instead of drag-and-drop.
 */
@Composable
fun TaskBoardPane(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    header: @Composable () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        co.tay.app.core.designsystem.ContentWidth {
            Box(Modifier.fillMaxWidth().padding(horizontal = AppDimensions.gutter, vertical = 8.dp)) { header() }
        }
        when {
            state.isEmptyAndLoading -> SkeletonList(3)
            state.items.isEmpty() -> {
                val filtered = state.filters.activeCount > 0
                EmptyState(
                    title = if (filtered) tr("No tasks match these filters") else tr("No tasks yet"),
                    body = if (filtered) tr("Try clearing a filter or searching for something else.") else tr("Capture your first task by voice or with the form."),
                    icon = Lucide.ListChecks,
                )
            }
            else -> BoardColumns(state, lookups, user, actions, onOpenTask)
        }
    }
}

@Composable
private fun BoardColumns(state: TasksUiState, lookups: Lookups, user: User?, actions: TasksActions, onOpenTask: (String) -> Unit) {
    val byStatus = BOARD_COLUMNS.associateWith { s -> state.items.filter { it.status == s } }
    if (isCompactWidth) {
        val listState = rememberLazyListState()
        LazyRow(
            Modifier.fillMaxSize(), state = listState, flingBehavior = rememberSnapFlingBehavior(listState),
            contentPadding = PaddingValues(horizontal = AppDimensions.gutter), horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(BOARD_COLUMNS, key = { it.name }) { s ->
                BoardColumn(s, byStatus[s].orEmpty(), state, lookups, user, actions, onOpenTask, Modifier.fillParentMaxWidth(0.88f).fillMaxHeight().padding(bottom = 12.dp))
            }
        }
    } else {
        Row(Modifier.fillMaxSize().padding(horizontal = AppDimensions.gutter), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            BOARD_COLUMNS.forEach { s ->
                BoardColumn(s, byStatus[s].orEmpty(), state, lookups, user, actions, onOpenTask, Modifier.weight(1f).fillMaxHeight().padding(bottom = 12.dp))
            }
        }
    }
}

@Composable
private fun BoardColumn(
    status: TaskStatus,
    tasks: List<Task>,
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    modifier: Modifier,
) {
    val c = TayTheme.colors
    Column(modifier.clip(AppShapes.card).background(c.surface2).border(1.dp, c.border, AppShapes.card).semantics { contentDescription = tr("{label} column, {size} tasks", "label" to status.label, "size" to tasks.size) }) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(accentFor(status)))
            Text(status.label, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = c.fg)
            Text("${tasks.size}", Modifier.clip(AppShapes.chip).background(c.surface).padding(horizontal = 8.dp), style = MaterialTheme.typography.labelMedium, color = c.muted)
        }
        if (tasks.isEmpty()) {
            Box(Modifier.fillMaxWidth().padding(8.dp).border(1.dp, c.border, AppShapes.control).padding(20.dp), contentAlignment = Alignment.Center) {
                Text(if (status == TaskStatus.Overdue) tr("Nothing overdue") else tr("No tasks here"), style = MaterialTheme.typography.bodySmall, color = c.subtle, textAlign = TextAlign.Center)
            }
        } else {
            LazyColumn(Modifier.fillMaxWidth().weight(1f), contentPadding = PaddingValues(start = 8.dp, end = 8.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(tasks, key = { it.id }) { t ->
                    TaskRowCard(
                        task = t, lookups = lookups, canChangeStatus = co.tay.app.feature.tasks.logic.TaskPermissions.canChangeStatus(user, t), busy = t.id in state.busyIds,
                        meId = user?.id, meName = user?.name, onOpen = { onOpenTask(t.id) }, onMove = { actions.moveTo(t, it) }, showStatus = false, compact = true,
                    )
                }
            }
        }
    }
}
