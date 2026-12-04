package co.tay.app.feature.admin.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.AvatarPerson
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TaskCard
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.export.ExportFileSheet
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.Team
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.FileSpreadsheet
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.ShieldAlert
import com.composables.icons.lucide.SlidersHorizontal
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.UserPlus
import com.composables.icons.lucide.Users
import com.composables.icons.lucide.X
import co.tay.app.core.i18n.tr

@Composable
fun AdminTasksScreen(
    onOpenTask: (String) -> Unit,
    onAssign: () -> Unit,
    onBulk: () -> Unit,
    vm: AdminTasksViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val categories by vm.categories.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    val teams by vm.teams.collectAsStateWithLifecycle()
    val user = LocalCurrentUser.current
    var exported by remember { mutableStateOf<ExportedFile?>(null) }
    LaunchedEffect(vm) {
        vm.effects.collect { e -> if (e is AdminTasksEffect.Exported) exported = e.file }
    }
    AdminTasksContent(
        state = state, categories = categories, people = people, teams = teams,
        canAssign = user?.can(Perm.TASK_ASSIGN) == true, canBulk = user?.can(Perm.TASK_BULK) == true, canDelete = user?.can(Perm.TASK_DELETE_ANY) == true,
        vm = vm, onOpenTask = onOpenTask, onAssign = onAssign, onBulk = onBulk,
    )
    exported?.let { f ->
        val messenger = vm
        ExportFileSheet(f, { vm.openIntent(f) }, { vm.shareIntent(f) }, { uri -> vm.saveTo(f, uri) }, { msg -> messenger.notify(msg) }, { exported = null })
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AdminTasksContent(
    state: AdminTasksState,
    categories: List<Category>,
    people: List<DirectoryEntry>,
    teams: List<Team>,
    canAssign: Boolean,
    canBulk: Boolean,
    canDelete: Boolean,
    vm: AdminTasksViewModel,
    onOpenTask: (String) -> Unit,
    onAssign: () -> Unit,
    onBulk: () -> Unit,
) {
    val c = TayTheme.colors
    val selecting = state.selected.isNotEmpty()
    ScreenScaffold(
        title = tr("Task manager"),
        actions = {
            TayIconButton(Lucide.Download, tr("Export tasks as CSV"), vm::exportCsv, enabled = state.items.isNotEmpty() && !state.exporting)
            if (canBulk) TayIconButton(Lucide.FileSpreadsheet, tr("Bulk upload"), onBulk)
        },
        floatingActionButton = {
            if (canAssign && !selecting) {
                ExtendedFloatingActionButton(
                    onClick = onAssign, containerColor = c.brand, contentColor = c.brandFg,
                    icon = { Icon(Lucide.UserPlus, null) }, text = { Text(tr("Assign task")) },
                )
            }
        },
        bottomBar = {
            if (selecting) BulkActionBar(state, canAssign, canDelete, vm)
        },
    ) { padding ->
        PullRefreshBox(state.refreshing, vm::refresh, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                when {
                    state.error != null && state.items.isEmpty() -> ErrorState(state.error, onRetry = vm::retry)
                    state.loading && state.items.isEmpty() -> Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        repeat(6) { Skeleton(Modifier.fillMaxWidth(), 72.dp) }
                    }
                    else -> TaskGrid(state, categories, people, vm, onOpenTask)
                }
            }
        }
    }

    when (val d = state.dialog) {
        is AdminTasksDialog.Assign -> AssignActionSheet(d.action, people, teams, state.busy, vm::dismissDialog) { ids, note -> vm.assign(ids, note) }
        AdminTasksDialog.ConfirmComplete -> ConfirmDialog(
            title = tr("{count, plural, one {Mark # task complete?} other {Mark # tasks complete?}}", "count" to state.selected.size), message = tr("Completed tasks are closed for all assignees. They will see \"Marked complete by admin\" as the note."),
            confirmLabel = tr("Mark complete"), onConfirm = vm::completeSelected, onDismiss = vm::dismissDialog, loading = state.busy,
        )
        AdminTasksDialog.ConfirmDelete -> ConfirmDialog(
            title = tr("{count, plural, one {Delete # task?} other {Delete # tasks?}}", "count" to state.selected.size), message = tr("Deleted tasks are removed for everyone, including assignees. This cannot be undone."),
            confirmLabel = tr("Delete"), destructive = true, onConfirm = vm::deleteSelected, onDismiss = vm::dismissDialog, loading = state.busy,
        )
        null -> Unit
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskGrid(
    state: AdminTasksState,
    categories: List<Category>,
    people: List<DirectoryEntry>,
    vm: AdminTasksViewModel,
    onOpenTask: (String) -> Unit,
) {
    val c = TayTheme.colors
    val personById = remember(people) { people.associateBy { it.id } }
    val categoryById = remember(categories) { categories.associateBy { it.id } }
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 340.dp),
        modifier = Modifier.fillMaxSize().alpha(if (state.loading) 0.7f else 1f),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) { FiltersCard(state.filters, categories, people, state.items, vm) }
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    if (state.loading) tr("Loading…") else tr("Showing {shown} of {total, plural, one {# task} other {# tasks}}", "shown" to state.items.size, "total" to state.total),
                    style = MaterialTheme.typography.bodySmall, color = c.muted, modifier = Modifier.weight(1f),
                )
                if (state.filters.activeCount > 0) TayButton(tr("Clear filters"), vm::clearFilters, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.X)
            }
        }
        if (state.fromCache) item(span = { GridItemSpan(maxLineSpan) }) { InfoBanner(tr("Showing cached tasks — you appear to be offline."), tone = Tone.Warning) }
        if (state.items.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
            val all = TaskSelection.allSelected(state.items.map { it.id }, state.selected)
            Row(
                Modifier.fillMaxWidth().semantics { contentDescription = if (all) tr("Deselect all tasks") else tr("Select all loaded tasks") },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(all, { vm.toggleAll() }, colors = CheckboxDefaults.colors(checkedColor = c.brand, checkmarkColor = c.brandFg))
                Text(tr("Select all loaded"), style = MaterialTheme.typography.bodyMedium, color = c.fg)
            }
        }
        if (state.items.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
            TayCard { EmptyState(tr("No tasks found"), body = if (state.filters.activeCount > 0) tr("Try clearing some filters.") else tr("Assign a task to get started.")) }
        }
        items(state.items, key = { it.id }) { task ->
            SelectableTaskRow(
                task = task, selected = task.id in state.selected, category = categoryById[task.categoryId],
                assignees = task.assigneeIds.map { id -> personById[id].let { AvatarPerson(it?.name, it?.avatarColor) } },
                onToggle = { vm.toggleSelected(task.id) }, onOpen = { onOpenTask(task.id) },
            )
        }
        if (state.hasMore && state.items.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
            LaunchedEffect(state.items.size) { vm.loadMore() }
            InlineLoader()
        }
    }
}

@Composable
private fun SelectableTaskRow(task: Task, selected: Boolean, category: Category?, assignees: List<AvatarPerson>, onToggle: () -> Unit, onOpen: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(if (selected) c.brandSoft else androidx.compose.ui.graphics.Color.Transparent),
        verticalAlignment = Alignment.Top,
    ) {
        Checkbox(
            selected, { onToggle() },
            modifier = Modifier.semantics { contentDescription = tr("Select {name}", "name" to (task.number ?: task.title)) },
            colors = CheckboxDefaults.colors(checkedColor = c.brand, checkmarkColor = c.brandFg),
        )
        TaskCard(task, onOpen, Modifier.weight(1f).padding(end = 4.dp), category = category, assignees = assignees)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FiltersCard(f: AdminTaskFilters, categories: List<Category>, people: List<DirectoryEntry>, tasks: List<Task>, vm: AdminTasksViewModel) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SearchField(f.search, vm::setSearch, placeholder = tr("Search number, title, tag…"))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TayButton(
                    tr("Filters") + if (f.activeCount - (if (f.search.isNotBlank()) 1 else 0) > 0) " (${f.activeCount - (if (f.search.isNotBlank()) 1 else 0)})" else "",
                    { expanded = !expanded }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.SlidersHorizontal,
                )
                TayDropdown(
                    options = SORTS, selected = f.sort, onSelected = vm::setSort, modifier = Modifier.weight(1f), placeholder = tr("Sort by"),
                )
            }
            if (expanded) {
                Text(tr("Status"), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.fg)
                ChoiceChips(STATUSES, setOfNotNull(f.status), { s -> vm.setStatus(if (f.status == s) null else s) })
                Text(tr("Priority"), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.fg)
                ChoiceChips(PRIORITIES, setOfNotNull(f.priority), { p -> vm.setPriority(if (f.priority == p) null else p) })
                val catOptions = remember(categories) { listOf(Option("", tr("All categories"))) + categories.map { Option(it.id, "${it.name} (${it.prefix})") } }
                TayPickerField(catOptions, setOf(f.categoryId.orEmpty()), { vm.setCategory(it.firstOrNull()?.ifEmpty { null }) }, label = tr("Category"), multi = false, placeholder = tr("All categories"))
                val assignable = remember(people, tasks) { people.filter { p -> p.active || tasks.any { p.id in it.assigneeIds } } }
                val personOptions = remember(assignable) { listOf(Option("", tr("All assignees"))) + assignable.map { Option(it.id, it.name) } }
                TayPickerField(personOptions, setOf(f.assigneeId.orEmpty()), { vm.setAssignee(it.firstOrNull()?.ifEmpty { null }) }, label = tr("Assignee"), multi = false, placeholder = tr("All assignees"))
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BulkActionBar(state: AdminTasksState, canAssign: Boolean, canDelete: Boolean, vm: AdminTasksViewModel) {
    val c = TayTheme.colors
    Surface(color = c.surface, shadowElevation = 8.dp, tonalElevation = 0.dp) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(tr("{count} selected", "count" to state.selected.size), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = c.fg)
                TayIconButton(Lucide.X, tr("Clear selection"), vm::clearSelection)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (canAssign) {
                    TayButton(tr("Reassign"), { vm.openAssign(false) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Users, enabled = !state.busy)
                    TayButton(tr("Escalate"), { vm.openAssign(true) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.ShieldAlert, enabled = !state.busy)
                }
                TayButton(tr("Mark complete"), vm::confirmComplete, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.CircleCheck, enabled = !state.busy)
                if (canDelete) TayButton(tr("Delete"), vm::confirmDelete, variant = ButtonVariant.Danger, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2, enabled = !state.busy)
            }
        }
    }
}

private val STATUSES get() = listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue, TaskStatus.Completed).map { Option(it, it.label) }
private val PRIORITIES get() = listOf(Priority.High, Priority.Medium, Priority.Low).map { Option(it, it.label) }
private val SORTS get() = listOf(
    Option("dueAt", tr("Due date (soonest)")), Option("-dueAt", tr("Due date (latest)")), Option("priority", tr("Priority")),
    Option("-updatedAt", tr("Recently updated")), Option("createdAt", tr("Created (oldest)")),
)
