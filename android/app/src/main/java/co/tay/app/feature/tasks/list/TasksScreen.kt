package co.tay.app.feature.tasks.list

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import co.tay.app.feature.tasks.logic.TaskDateGroups
import co.tay.app.core.designsystem.AppShapes
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.size
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Eye
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.datastore.TaskViewMode
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.CompactSearchField
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ReportsToField
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SegmentedControl
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.logic.TaskFilterState
import co.tay.app.feature.tasks.logic.TaskPermissions
import co.tay.app.feature.tasks.logic.TaskSort
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.CalendarOff
import com.composables.icons.lucide.CheckCheck
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Columns3
import com.composables.icons.lucide.List
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.SlidersHorizontal
import com.composables.icons.lucide.X
import co.tay.app.core.i18n.tr

@Composable
fun TasksScreen(
    onOpenTask: (String) -> Unit,
    onNewTask: () -> Unit,
    vm: TasksViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val lookups by vm.lookups.collectAsStateWithLifecycle()
    val reportSuggestions by vm.reportSuggestions.collectAsStateWithLifecycle()
    // A dashboard tile can ask for a filtered list while this screen is open (only the live screen may take the request).
    LaunchedEffect(vm) { vm.collectHandoff() }
    TasksContent(state, lookups, LocalCurrentUser.current, vm, onOpenTask, onNewTask, reportSuggestions)
}

@Composable
fun TasksContent(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    onNewTask: () -> Unit,
    reportSuggestions: List<String> = emptyList(),
) {
    val c = TayTheme.colors
    var filterSheet by rememberSaveable { mutableStateOf(false) }
    var showCalendar by rememberSaveable { mutableStateOf(true) }
    val list = state.view == TaskViewMode.List
    ScreenScaffold(
        title = tr("Tasks"),
        actions = {
            // Multi-select ("double tick") lives in the top bar; it only applies to the list view.
            if (list && state.items.isNotEmpty()) {
                TayIconButton(
                    if (state.selecting) Lucide.X else Lucide.CheckCheck, if (state.selecting) tr("Cancel selection") else tr("Select tasks"),
                    { actions.setSelecting(!state.selecting) }, tint = if (state.selecting) c.brand else c.muted,
                )
            }
        },
        bottomBar = {
            if (state.selecting) SelectionBar(state.selected.size, state.bulkBusy, { actions.setSelecting(false) }, actions::completeSelected)
        },
    ) { padding ->
        val header: @Composable () -> Unit = {
            TasksHeader(
                state, lookups, user, actions,
                onOpenFilters = { filterSheet = true },
                showCalendar = showCalendar,
                onToggleCalendar = { showCalendar = !showCalendar },
            )
        }
        Box(Modifier.fillMaxSize().padding(padding)) {
            PullRefreshBox(state.refreshing, actions::refresh, Modifier.fillMaxSize()) {
                when {
                    state.error != null && state.items.isEmpty() && !state.loading ->
                        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                            ContentWidth { Column { Box(Modifier.padding(horizontal = AppDimensions.gutter, vertical = 8.dp)) { header() }; ErrorState(state.error, onRetry = actions::retry) } }
                        }
                    state.view == TaskViewMode.Calendar -> TaskCalendarPane(state, lookups, user, actions, onOpenTask, header, showCalendar = showCalendar)
                    state.view == TaskViewMode.Board -> TaskBoardPane(state, lookups, user, actions, onOpenTask, header)
                    else -> TaskListPane(state, lookups, user, actions, onOpenTask, header, onNewTask)
                }
            }
        }
    }
    if (filterSheet) FilterSheet(state, lookups, user, actions, onDismiss = { filterSheet = false })
    if (user != null && user.jobRole.isNullOrBlank() && user.reportsTo.isNullOrBlank() && !state.rolePromptDismissed) {
        RoleReportingDialog(saving = state.savingRole, suggestions = reportSuggestions, onDismiss = actions::dismissRolePrompt, onSave = actions::saveRole)
    }
}

@Composable
private fun RoleReportingDialog(
    saving: Boolean,
    suggestions: List<String>,
    onDismiss: () -> Unit,
    onSave: (String, String, (String) -> Unit) -> Unit,
) {
    var jobRole by rememberSaveable { mutableStateOf("") }
    var reportsTo by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    TayDialog(
        title = tr("Your role & reporting"),
        onDismiss = { if (!saving) onDismiss() },
        confirmLabel = tr("Save"),
        onConfirm = { onSave(jobRole, reportsTo) { error = it } },
        loading = saving,
        dismissLabel = tr("Skip for now"),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                tr("Tell us your position in the company and who you report to. You can update this anytime in Settings."),
                style = MaterialTheme.typography.bodySmall,
                color = TayTheme.colors.muted,
            )
            TayTextField(
                jobRole,
                { jobRole = it; error = null },
                label = tr("Your role / position"),
                required = true,
                placeholder = tr("e.g. Junior Developer"),
                maxLength = 120,
            )
            ReportsToField(
                value = reportsTo,
                onValueChange = { reportsTo = it; error = null },
                suggestions = suggestions,
                label = tr("Reports to"),
                required = true,
                placeholder = tr("Select or type roles (e.g. Senior Developer)"),
                maxLength = 500,
            )
            error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.danger) }
        }
    }
}

@Composable
private fun SelectionBar(count: Int, busy: Boolean, onCancel: () -> Unit, onComplete: () -> Unit) {
    val c = TayTheme.colors
    Surface(color = c.brandSoftOpaque, tonalElevation = 2.dp) {
        Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                if (count == 0) tr("Select tasks to complete") else tr("{count} selected", "count" to count), Modifier.weight(1f),
                style = MaterialTheme.typography.titleSmall, color = c.brandStrong,
            )
            TayButton(tr("Clear"), onCancel, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            TayButton(tr("Mark complete"), onComplete, variant = ButtonVariant.Success, size = ButtonSize.Sm, enabled = count > 0, loading = busy, leadingIcon = Lucide.CheckCheck)
        }
    }
}

/** Individual/Organizational switch (every account), search, filters button, view switcher and the offline banner. */
@Composable
fun TasksHeader(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenFilters: () -> Unit,
    showCalendar: Boolean = true,
    onToggleCalendar: () -> Unit = {},
) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (state.fromCache) InfoBanner(tr("Showing saved tasks (offline)"), tone = Tone.Warning, icon = Lucide.CloudOff)
        // Which tasks: mine alone (individual) or the organisation's (assigned to me, delegated, everyone's for managers).
        // Individual accounts have the same two lists; there the kind is stored on each task.
        if (user != null) {
            SegmentedControl(
                options = TaskKind.entries.map { Option(it, it.label) }, selected = state.filters.kind ?: TaskKind.Organizational,
                onSelect = actions::setKind, modifier = Modifier.padding(bottom = 2.dp),
            )
        }
        // One slim line: a small search box, the filters button, view menu, and calendar toggle together.
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CompactSearchField(state.filters.q, actions::setSearch, Modifier.weight(1f), placeholder = tr("Search tasks"))
            val n = state.filters.sheetCount
            TayButton(if (n > 0) tr("Filters ({n})", "n" to n) else tr("Filters"), onOpenFilters, Modifier.height(40.dp), variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.SlidersHorizontal)
            ViewMenu(state.view, actions::setView)
            if (state.view == TaskViewMode.Calendar) {
                TayIconButton(
                    if (showCalendar) Lucide.CalendarDays else Lucide.CalendarOff,
                    if (showCalendar) tr("Hide calendar") else tr("Show calendar"),
                    onToggleCalendar,
                    tint = if (showCalendar) c.brand else c.muted,
                )
            }
        }
        val active = state.filters.activeCount
        if (state.view == TaskViewMode.List || active > 0) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                val countText = if (state.loading && state.items.isEmpty()) tr("Loading…") else TasksCountText.of(state.total, state.items.size)
                Text(
                    if (active > 0) tr("{summary} · {n, plural, one {# filter applied} other {# filters applied}}", "summary" to countText, "n" to active) else countText,
                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                )
                if (active > 0) TayButton(tr("Clear filters"), actions::clearFilters, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
        }
        if (state.selecting && state.view == TaskViewMode.List) {
            InfoBanner(tr("Tick the tasks you want to complete. Tasks that are already completed can't be selected."), tone = Tone.Info, icon = Lucide.CheckCheck)
        }
        if (state.loading && state.items.isNotEmpty()) LinearProgressIndicator(Modifier.fillMaxWidth(), color = c.brand, trackColor = c.surface3)
    }
}

/** "View" dropdown: List, Board or Calendar (replaces the row of chips). */
@Composable
private fun ViewMenu(selected: TaskViewMode, onSelect: (TaskViewMode) -> Unit) {
    val c = TayTheme.colors
    var open by remember { mutableStateOf(false) }
    Box {
        TayButton(tr("View"), { open = true }, Modifier.height(40.dp), variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Eye)
        DropdownMenu(
            expanded = open, onDismissRequest = { open = false }, shape = RoundedCornerShape(14.dp), containerColor = c.surface,
            tonalElevation = 0.dp, shadowElevation = 8.dp, border = BorderStroke(1.dp, c.border),
        ) {
            listOf(
                Triple(TaskViewMode.List, tr("List"), Lucide.List),
                Triple(TaskViewMode.Board, tr("Board"), Lucide.Columns3),
                Triple(TaskViewMode.Calendar, tr("Calendar"), Lucide.CalendarDays),
            ).forEach { (mode, label, icon) ->
                val on = mode == selected
                DropdownMenuItem(
                    text = { Text(label, style = MaterialTheme.typography.bodyMedium, color = if (on) c.brandStrong else c.fg) },
                    leadingIcon = { Icon(icon, null, Modifier.size(18.dp), tint = if (on) c.brandStrong else c.muted) },
                    trailingIcon = { if (on) Icon(Lucide.Check, null, Modifier.size(18.dp), tint = c.brandStrong) },
                    onClick = { open = false; onSelect(mode) },
                    modifier = Modifier.widthIn(min = 160.dp),
                )
            }
        }
    }
}

@Composable
private fun TaskListPane(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    header: @Composable () -> Unit,
    onNewTask: () -> Unit,
) {
    val gridState: LazyGridState = rememberLazyGridState()
    // Chat-style: a day heading ("Today", "Tomorrow", ...) then that day's tasks, like the dates in WhatsApp.
    // Only when sorted by due date; for the other sorts a day heading would repeat and mean nothing.
    val entries = remember(state.items, state.filters.sort) {
        if (state.filters.sort == TaskSort.DueDate) TaskDateGroups.group(state.items) else state.items.map { TaskDateGroups.Item(it) }
    }
    ContentWidth {
        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = 320.dp), state = gridState, modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 8.dp, bottom = 96.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            item(span = { GridItemSpan(maxLineSpan) }, key = "header") { header() }
            when {
                state.isEmptyAndLoading -> item(span = { GridItemSpan(maxLineSpan) }) { SkeletonList(5) }
                state.items.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                    val filtered = state.filters.activeCount > 0
                    EmptyState(
                        title = if (filtered) tr("No tasks match these filters") else tr("No tasks yet"),
                        body = if (filtered) tr("Try clearing a filter or searching for something else.") else tr("Capture your first task by voice or with the form."),
                        icon = Lucide.ListChecks,
                        action = if (filtered) { { TayButton(tr("Clear filters"), actions::clearFilters, variant = ButtonVariant.Secondary) } } else null,
                    )
                }
                else -> {
                    items(entries, key = { it.key }, span = { e -> if (e is TaskDateGroups.Header) GridItemSpan(maxLineSpan) else GridItemSpan(1) }) { e ->
                        when (e) {
                            is TaskDateGroups.Header -> DayHeading(e)
                            is TaskDateGroups.Item -> TaskListItem(e.task, state, lookups, user, actions, onOpenTask)
                        }
                    }
                    if (state.hasMore) item(span = { GridItemSpan(maxLineSpan) }, key = "more") {
                        LaunchedEffect(state.items.size) { actions.loadMore() }
                        InlineLoader()
                    }
                }
            }
        }
    }
}

@Composable
private fun TaskListItem(t: Task, state: TasksUiState, lookups: Lookups, user: User?, actions: TasksActions, onOpenTask: (String) -> Unit) {
    // In selection mode only tasks that can still be completed (and that this person may complete) can be ticked.
    val pickable = !state.selecting || TaskPermissions.canSelectForCompletion(user, t)
    Row(Modifier.fillMaxWidth().then(if (pickable) Modifier else Modifier.alpha(0.5f)), verticalAlignment = Alignment.Top) {
        if (state.selecting) {
            androidx.compose.material3.Checkbox(
                checked = t.id in state.selected, onCheckedChange = { actions.toggleSelected(t.id) }, enabled = pickable,
                modifier = Modifier.padding(top = 8.dp),
                colors = androidx.compose.material3.CheckboxDefaults.colors(checkedColor = TayTheme.colors.brand),
            )
        }
        TaskRowCard(
            task = t, lookups = lookups, canChangeStatus = !state.selecting && TaskPermissions.canChangeStatus(user, t), busy = t.id in state.busyIds,
            meId = user?.id, meName = user?.name,
            onOpen = { if (state.selecting) actions.toggleSelected(t.id) else onOpenTask(t.id) },
            onMove = { actions.moveTo(t, it) }, modifier = Modifier.weight(1f), timeOnly = state.filters.sort == TaskSort.DueDate, dense = true,
        )
    }
}

/** The centred day chip between groups of tasks ("Today" is tinted so it stands out while scrolling). */
@Composable
private fun DayHeading(h: TaskDateGroups.Header) {
    val c = TayTheme.colors
    Box(Modifier.fillMaxWidth().padding(top = 4.dp), contentAlignment = Alignment.Center) {
        Text(
            h.label,
            Modifier.clip(AppShapes.chip).background(if (h.isToday) c.brandSoftOpaque else c.surface3).padding(horizontal = 12.dp, vertical = 3.dp).semantics { heading() },
            style = MaterialTheme.typography.labelMedium, color = if (h.isToday) c.brandStrong else c.muted,
        )
    }
}

@Composable
private fun FilterSheet(state: TasksUiState, lookups: Lookups, user: User?, actions: TasksActions, onDismiss: () -> Unit) {
    val f = state.filters
    TayBottomSheet(onDismiss, title = tr("Filters & sort")) {
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            FieldFrame(tr("Status")) {
                ChoiceChips(
                    options = listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue, TaskStatus.Completed).map { Option(it, it.label) },
                    selected = f.statuses, onToggle = { s -> actions.updateFilters { it.toggleStatus(s) } },
                )
            }
            FieldFrame(tr("Priority")) {
                ChoiceChips(options = Priority.entries.map { Option(it, it.label) }, selected = f.priorities, onToggle = { p -> actions.updateFilters { it.togglePriority(p) } })
            }
            TayDropdown<String?>(
                options = buildList<Option<String?>> { add(Option(null, tr("All categories"))); lookups.categories.filter { it.active || it.id == f.categoryId }.forEach { add(Option(it.id, it.name)) } },
                selected = f.categoryId, onSelected = { id -> actions.updateFilters { it.copy(categoryId = id) } }, label = tr("Category"),
            )
            if (user?.isBusiness == true && lookups.people.size > 1) {
                val people = lookups.people.filter { it.active || it.id == f.assigneeId }
                TayPickerField(
                    options = listOf(Option("", tr("Anyone"))) + people.map { Option(it.id, if (it.id == user.id) tr("{name} (me)", "name" to it.name) else it.name, hint = it.email) },
                    selected = setOf(f.assigneeId ?: ""), onChange = { sel -> actions.updateFilters { it.copy(assigneeId = sel.firstOrNull()?.takeIf { s -> s.isNotEmpty() }) } },
                    multi = false, label = tr("Assignee"), placeholder = tr("Anyone"),
                )
            }
            DateField(
                f.dueFrom?.takeIf { it == f.dueTo },
                { d -> actions.updateFilters { it.copy(dueFrom = d, dueTo = d) } },
                label = tr("Date"),
                placeholder = tr("Any"),
            )
            if (state.view != TaskViewMode.Calendar) {
                DateField(f.dueFrom, { d -> actions.updateFilters { it.copy(dueFrom = d) } }, label = tr("Due from"), placeholder = tr("Any"), maxDate = f.dueTo)
                DateField(f.dueTo, { d -> actions.updateFilters { it.copy(dueTo = d) } }, label = tr("Due to"), placeholder = tr("Any"), minDate = f.dueFrom)
            }
            TayDropdown(options = TaskSort.entries.map { Option(it, it.label) }, selected = f.sort, onSelected = { s -> actions.updateFilters { it.copy(sort = s) } }, label = tr("Sort by"))
        }
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TayButton(tr("Clear filters"), { actions.updateFilters { it.copy(statuses = emptySet(), priorities = emptySet(), categoryId = null, assigneeId = null, dueFrom = null, dueTo = null) } }, Modifier.weight(1f), variant = ButtonVariant.Outline, enabled = f.sheetCount > 0)
            TayButton(tr("Done"), onDismiss, Modifier.weight(1f))
        }
    }
}
