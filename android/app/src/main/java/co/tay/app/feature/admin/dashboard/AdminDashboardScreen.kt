package co.tay.app.feature.admin.dashboard

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.adaptiveColumns
import co.tay.app.core.designsystem.charts.ChartLegend
import co.tay.app.core.designsystem.charts.ChartPoint
import co.tay.app.core.designsystem.charts.DonutChart
import co.tay.app.core.designsystem.charts.SimpleBarChart
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.data.remote.dto.AdminAlert
import co.tay.app.data.remote.dto.AdminDashboardResponse
import co.tay.app.data.remote.dto.AdminWorkload
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.admin.tasks.AssignActionSheet
import co.tay.app.feature.admin.tasks.GridRows
import co.tay.app.feature.admin.tasks.SectionCard
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.ChartColumn
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CirclePlay
import com.composables.icons.lucide.Clock
import com.composables.icons.lucide.FileSpreadsheet
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Repeat2
import com.composables.icons.lucide.ShieldAlert
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.UserPlus
import co.tay.app.core.i18n.tr

@Composable
fun AdminDashboardScreen(
    onOpenTask: (String) -> Unit,
    onOpenTasks: () -> Unit,
    onAssign: () -> Unit,
    onBulk: () -> Unit,
    onReports: () -> Unit,
    onExtensions: () -> Unit,
    vm: AdminDashboardViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    val teams by vm.teams.collectAsStateWithLifecycle()
    val user = LocalCurrentUser.current
    val canAssign = user?.can(Perm.TASK_ASSIGN) == true
    ScreenScaffold(title = tr("Admin dashboard")) { padding ->
        PullRefreshBox(state.refreshing, { vm.load(refresh = true) }, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                when (val d = state.data) {
                    Loadable.Loading -> Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        repeat(3) { Skeleton(Modifier.fillMaxWidth(), 80.dp) }
                        Skeleton(Modifier.fillMaxWidth(), 220.dp)
                    }
                    is Loadable.Failed -> ErrorState(d.error, onRetry = { vm.load() })
                    is Loadable.Content -> DashboardContent(
                        data = d.data, filter = state.filter, canAssign = canAssign,
                        canBulk = user?.can(Perm.TASK_BULK) == true, canReports = user?.can(Perm.REPORT_VIEW) == true, canExt = user?.can(Perm.EXTENSION_APPROVE) == true,
                        onFilter = vm::setFilter,
                        onTile = { status -> vm.offerStatus(status); onOpenTasks() },
                        onOpenTask = onOpenTask, onAssign = onAssign, onBulk = onBulk, onReports = onReports, onExtensions = onExtensions,
                        onAlertAction = vm::startAction,
                    )
                }
            }
        }
    }
    state.action?.let { a ->
        AssignActionSheet(a, people, teams, state.busy, vm::dismissAction) { ids, note -> vm.submitAction(ids, note) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DashboardContent(
    data: AdminDashboardResponse,
    filter: AlertFilter,
    canAssign: Boolean,
    canBulk: Boolean,
    canReports: Boolean,
    canExt: Boolean,
    onFilter: (AlertFilter) -> Unit,
    onTile: (TaskStatus?) -> Unit,
    onOpenTask: (String) -> Unit,
    onAssign: () -> Unit,
    onBulk: () -> Unit,
    onReports: () -> Unit,
    onExtensions: () -> Unit,
    onAlertAction: (AdminAlert, Boolean) -> Unit,
) {
    val c = TayTheme.colors
    val alerts = AlertRules.filter(data.alerts, filter)
    val counts = AlertRules.counts(data.alerts)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            Text(tr("Organisation-wide task health, workload and alerts"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
        }
        if (canAssign || canBulk || canReports) item {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (canAssign) TayButton(tr("Assign task"), onAssign, leadingIcon = Lucide.UserPlus)
                if (canBulk) TayButton(tr("Bulk upload"), onBulk, variant = ButtonVariant.Secondary, leadingIcon = Lucide.FileSpreadsheet)
                if (canReports) TayButton(tr("Reports"), onReports, variant = ButtonVariant.Secondary, leadingIcon = Lucide.ChartColumn)
            }
        }
        item { Totals(data, onTile) }
        item {
            val cols = adaptiveColumns(compact = 1, medium = 3, expanded = 3)
            GridRows(listOf(0, 1, 2), cols) { i ->
                when (i) {
                    0 -> ExtensionsCard(data.pendingExtensions, if (canExt) onExtensions else null)
                    1 -> MiniCard(tr("Follow-ups"), Lucide.AlarmClock, c.info, listOf(Triple(tr("Pending"), data.followUps.pending, c.warning), Triple(tr("Done"), data.followUps.done, c.success), Triple(tr("Rescheduled"), data.followUps.rescheduled, c.info)))
                    else -> MiniCard(tr("Carry-forward"), Lucide.Repeat2, c.brand, listOf(Triple(tr("Tasks carried"), data.carryForward.tasks, c.fg), Triple(tr("Aging (over threshold)"), data.carryForward.aging, if (data.carryForward.aging > 0) c.danger else c.fg)))
                }
            }
        }
        item {
            val cols = adaptiveColumns(compact = 1, medium = 1, expanded = 2)
            GridRows(listOf(0, 1), cols) { i -> if (i == 0) CategoryChart(data) else PriorityDonut(data) }
        }
        item { Workload(data) }
        item {
            SectionCard(tr("Alerts"), subtitle = tr("Tasks that need attention")) {
                ChoiceChips(AlertFilter.entries.map { Option(it, "${it.label} (${counts[it] ?: 0})") }, setOf(filter), { onFilter(it) })
                if (alerts.isEmpty()) EmptyState(tr("Nothing needs attention"), body = tr("No tasks match this filter."), icon = Lucide.CircleCheck)
            }
        }
        items(alerts, key = { "${it.kind}-${it.taskId}" }) { a -> AlertRow(a, canAssign, onOpenTask, onAlertAction) }
    }
}

@Composable
private fun Totals(data: AdminDashboardResponse, onTile: (TaskStatus?) -> Unit) {
    val t = data.totals
    data class Tile(val label: String, val value: Int, val tone: Tone, val status: TaskStatus?, val clickLabel: String, val clickable: Boolean = true)
    val tiles = listOf(
        Tile(tr("Total"), t.total, Tone.Brand, null, tr("Show total tasks")), Tile(tr("Pending"), t.pending, Tone.Neutral, TaskStatus.Pending, tr("Show pending tasks")),
        Tile(tr("In progress"), t.inProgress, Tone.Info, TaskStatus.InProgress, tr("Show in progress tasks")), Tile(tr("Completed"), t.completed, Tone.Success, TaskStatus.Completed, tr("Show completed tasks")),
        Tile(tr("Overdue"), t.overdue, Tone.Danger, TaskStatus.Overdue, tr("Show overdue tasks")), Tile(tr("Escalated"), t.escalated, Tone.Warning, null, tr("Show escalated tasks"), clickable = false),
    )
    GridRows(tiles, adaptiveColumns(compact = 2, medium = 3, expanded = 6)) { tile ->
        Box(
            Modifier.clip(AppShapes.card).then(
                if (tile.clickable) Modifier.clickable(onClickLabel = tile.clickLabel) { onTile(tile.status) } else Modifier,
            ),
        ) { StatTile(tile.label, tile.value.toString(), tone = tile.tone) }
    }
}

@Composable
private fun ExtensionsCard(count: Int, onOpen: (() -> Unit)?) {
    val c = TayTheme.colors
    TayCard(Modifier.fillMaxHeight(), onClick = onOpen) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(40.dp).clip(AppShapes.control).background(c.warningSoft), contentAlignment = Alignment.Center) { Icon(Lucide.Hourglass, null, tint = c.warning) }
                Column {
                    Text(tr("Pending extension requests"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    Text(count.toString(), style = MaterialTheme.typography.headlineMedium, color = c.fg)
                }
            }
            Text(if (count > 0) tr("Employees are waiting for a decision on new deadlines.") else tr("No requests waiting."), style = MaterialTheme.typography.bodySmall, color = c.muted)
            if (onOpen != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(tr("Review requests"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
                Icon(Lucide.ArrowRight, null, Modifier.size(16.dp), tint = c.brandStrong)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MiniCard(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector, iconTint: androidx.compose.ui.graphics.Color, stats: List<Triple<String, Int, androidx.compose.ui.graphics.Color>>) {
    val c = TayTheme.colors
    TayCard(Modifier.fillMaxHeight()) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(icon, null, Modifier.size(18.dp), tint = iconTint)
                Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                stats.forEach { (label, value, color) ->
                    Column(Modifier.weight(1f).clip(AppShapes.control).background(c.surface2).padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(value.toString(), style = MaterialTheme.typography.titleLarge, color = color)
                        // With a large system font a one-word label used to break mid-word ("Reschedul/ed"): it now shrinks to one line;
                        // labels with spaces ("Aging (over threshold)") still wrap, between words.
                        val labelStyle = MaterialTheme.typography.labelSmall
                        BasicText(
                            label, style = labelStyle.copy(color = c.subtle, textAlign = TextAlign.Center),
                            maxLines = if (' ' in label) 2 else 1, overflow = TextOverflow.Ellipsis,
                            autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = labelStyle.fontSize),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryChart(data: AdminDashboardResponse) {
    val c = TayTheme.colors
    val rows = DashboardStats.categoryRows(data)
    fun colorOf(r: CategorySlice) = r.color?.let { parseHexColor(it) } ?: c.subtle
    SectionCard(tr("Tasks by category"), subtitle = tr("All {total} tasks, with overdue count", "total" to data.totals.total)) {
        if (rows.isEmpty()) EmptyState(tr("No tasks yet"))
        else {
            SimpleBarChart(
                rows.map { ChartPoint(it.name, it.count.toDouble(), colorOf(it)) },
                description = tr("Tasks per category"),
            )
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                rows.forEach { r ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(colorOf(r)))
                        Text(r.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(tr("{count, plural, one {# task} other {# tasks}}", "count" to r.count), style = MaterialTheme.typography.bodySmall, color = c.muted)
                        if (r.overdue > 0) TayBadge(tr("{count} overdue", "count" to r.overdue), tone = Tone.Danger)
                    }
                }
            }
        }
    }
}

@Composable
private fun PriorityDonut(data: AdminDashboardResponse) {
    val c = TayTheme.colors
    fun color(p: Priority) = when (p) { Priority.High -> c.danger; Priority.Medium -> c.warning; Priority.Low -> c.info }
    val total = data.byPriority.sumOf { it.count }
    SectionCard(tr("Open tasks by priority")) {
        if (total == 0) EmptyState(tr("No open tasks"))
        else Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DonutChart(data.byPriority.map { ChartPoint(it.priority.label, it.count.toDouble(), color(it.priority)) }, centerValue = total.toString(), centerLabel = tr("open"), description = tr("Open tasks by priority"))
            ChartLegend(data.byPriority.map { "${it.priority.label} · ${it.count}" to color(it.priority) })
        }
    }
}

@Composable
private fun Workload(data: AdminDashboardResponse) {
    val c = TayTheme.colors
    val rows = AlertRules.workloadOrder(data)
    val max = (rows.maxOfOrNull { it.open + it.overdue } ?: 1).coerceAtLeast(1)
    SectionCard(tr("Workload by person"), subtitle = tr("Sorted by current load")) {
        if (rows.isEmpty()) EmptyState(tr("No active employees"))
        else Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            rows.forEach { r -> WorkloadRow(r, max) }
            ChartLegend(listOf(tr("Open") to c.brand, tr("Overdue") to c.danger))
        }
    }
}

@Composable
private fun WorkloadRow(r: AdminWorkload, max: Int) {
    val c = TayTheme.colors
    val load = r.open + r.overdue
    val onTimeText = DashboardStats.onTimeText(r.completed, r.onTimeRate)
    val onTimeColor = if (onTimeText == null) c.subtle else if (r.onTimeRate >= 80) c.success else if (r.onTimeRate >= 50) c.warning else c.danger
    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = tr("{name}: {open} open, {overdue} overdue, {completed} completed, {onTime}", "name" to r.name, "open" to r.open, "overdue" to r.overdue, "completed" to r.completed, "onTime" to (onTimeText ?: tr("no completed tasks yet"))) }, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(r.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(onTimeText ?: tr("No completed yet"), style = MaterialTheme.typography.labelLarge, color = onTimeColor)
        }
        Text(tr("{open} open · {overdue} overdue · {completed} completed", "open" to r.open, "overdue" to r.overdue, "completed" to r.completed), style = MaterialTheme.typography.bodySmall, color = if (r.overdue > 0) c.danger else c.muted)
        Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(c.surface2)) {
            if (load > 0) Row(Modifier.fillMaxWidth(load / max.toFloat()).fillMaxHeight()) {
                if (r.open > 0) Box(Modifier.weight(r.open.toFloat()).fillMaxHeight().background(c.brand))
                if (r.overdue > 0) Box(Modifier.weight(r.overdue.toFloat()).fillMaxHeight().background(c.danger))
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AlertRow(a: AdminAlert, canAssign: Boolean, onOpenTask: (String) -> Unit, onAction: (AdminAlert, Boolean) -> Unit) {
    val c = TayTheme.colors
    val (label, tone) = when (a.kind) { "overdue" -> tr("Overdue") to Tone.Danger; "aging" -> tr("Aging") to Tone.Warning; else -> tr("Escalated") to Tone.Info }
    TayCard(onClick = { onOpenTask(a.taskId) }) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TayBadge(label, tone = tone)
                a.number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle) }
            }
            Text(a.title, style = MaterialTheme.typography.titleSmall, color = c.fg)
            Text(a.detail + if (a.assigneeNames.isNotEmpty()) " · ${a.assigneeNames.joinToString(", ")}" else "", style = MaterialTheme.typography.bodySmall, color = c.muted)
            if (canAssign) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                TayButton(tr("Reassign"), { onAction(a, false) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                if (AlertRules.canEscalate(a)) TayButton(tr("Escalate"), { onAction(a, true) }, variant = ButtonVariant.Outline, size = ButtonSize.Sm)
            }
        }
    }
}
