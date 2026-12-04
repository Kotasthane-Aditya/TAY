package co.tay.app.feature.dashboard

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.adaptiveColumns
import co.tay.app.core.designsystem.charts.ChartLegend
import co.tay.app.core.designsystem.charts.ChartPoint
import co.tay.app.core.designsystem.charts.DonutChart
import co.tay.app.core.designsystem.charts.LineSeries
import co.tay.app.core.designsystem.charts.TrendChart
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.DueLabel
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FullScreenLoader
import co.tay.app.core.designsystem.components.PriorityBadge
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TaskFlags
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.isCompactWidth
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.data.remote.dto.PersonalDashboardResponse
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User
import co.tay.app.core.datastore.TaskViewMode
import co.tay.app.feature.tasks.components.RescheduleDialog
import co.tay.app.feature.tasks.detail.ExtensionStatusBadge
import co.tay.app.feature.tasks.list.TaskListRequest
import co.tay.app.feature.tasks.logic.TaskFilterState
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.CalendarCheck
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Gauge
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.TriangleAlert
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import co.tay.app.core.i18n.tr

/** Where the dashboard can send the user. */
class DashboardNav(
    val openTask: (String) -> Unit,
    val openTasks: () -> Unit,
    val openFollowUps: () -> Unit,
    val openExtensions: () -> Unit,
    val openInsights: () -> Unit,
    val openVoice: () -> Unit,
    val newTask: () -> Unit,
)

@Composable
fun DashboardScreen(nav: DashboardNav, vm: DashboardViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    DashboardContent(state, LocalCurrentUser.current, vm, nav)
}

private fun greeting(hour: Int = java.time.LocalTime.now().hour) = if (hour < 12) tr("Good morning") else if (hour < 17) tr("Good afternoon") else tr("Good evening")

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DashboardContent(state: DashboardUiState, user: User?, actions: DashboardActions, nav: DashboardNav) {
    val c = TayTheme.colors
    ScreenScaffold(tr("Dashboard")) { padding ->
        PullRefreshBox(state.refreshing, actions::refresh, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column {
                        Text(LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", co.tay.app.core.i18n.I18n.formatLocale())), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        Text(tr("{greeting}, {name}", "greeting" to greeting(), "name" to user?.name?.trim()?.split(" ")?.firstOrNull().orEmpty()), style = MaterialTheme.typography.headlineSmall, color = c.fg)
                    }
                    QuickCapture(nav)
                    when (val content = state.content) {
                        Loadable.Loading -> { StatSkeletons(); }
                        is Loadable.Failed -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            ErrorState(content.error, onRetry = if (state.online) actions::retry else null)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                                if (!state.online) Icon(Lucide.CloudOff, null, Modifier.size(16.dp), tint = c.muted)
                                Text(tr("Your saved tasks are still available."), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.bodySmall, color = c.muted)
                            }
                            TayButton(tr("Open your task list"), nav.openTasks, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary)
                        }
                        is Loadable.Content -> DashboardData(content.data, state, user, actions, nav)
                    }
                }
            }
        }
    }
    state.confirmingComplete?.let { t ->
        ConfirmDialog(
            title = tr("Mark task as complete?"),
            message = tr("“{title}” will be moved to your completed tasks.", "title" to ((t.number?.let { "$it  " } ?: "") + t.title)),
            confirmLabel = tr("Mark complete"),
            onConfirm = actions::confirmComplete, onDismiss = actions::cancelComplete,
            loading = state.busyTaskId == t.id,
        )
    }
    state.rescheduling?.let { f ->
        RescheduleDialog(
            title = tr("Reschedule follow-up"), subtitle = f.note, current = f.dueAt, busy = state.rescheduleBusy, error = state.rescheduleError,
            onConfirm = actions::reschedule, onDismiss = { actions.startReschedule(null) },
        )
    }
}

@Composable
private fun StatSkeletons() {
    val cols = adaptiveColumns(2, 4, 4)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        (0 until 4).chunked(cols).forEach { row -> Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { row.forEach { Skeleton(Modifier.weight(1f), 80.dp) } } }
    }
}

@Composable
private fun QuickCapture(nav: DashboardNav) {
    val c = TayTheme.colors
    TayCard(contentPadding = 12.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Lucide.Sparkles, null, Modifier.size(20.dp), tint = c.brand)
                Column(Modifier.weight(1f)) {
                    Text(tr("Tell me what you need to do"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    Text(tr("Try “Send the Q3 report to Priya by Friday 5pm and follow up Monday”."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Speak or type"), nav.openVoice, Modifier.weight(1f), leadingIcon = Lucide.Mic)
                TayButton(tr("New task"), nav.newTask, Modifier.weight(1f), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Plus)
            }
        }
    }
}

@Composable
private fun StatsGrid(data: PersonalDashboardResponse, user: User?, actions: DashboardActions, nav: DashboardNav) {
    val s = data.stats
    val today = LocalDate.now()
    val rate = InsightsLogic.onTimePercent(s)
    // Opens the list on the kind the tile's own tasks belong to (personal to-dos -> Individual, anything else -> Organizational).
    fun open(filters: TaskFilterState, view: TaskViewMode? = null, tasks: List<Task> = emptyList()) =
        actions.openTaskList(TaskListRequest(filters.copy(kind = TaskKind.suggest(tasks, user?.id)), view), nav.openTasks)
    val tiles: List<@Composable (Modifier) -> Unit> = listOf(
        { m -> StatTile(tr("Due today"), "${data.today.size}", m.clickable { open(TaskFilterState(statuses = setOf(TaskStatus.Pending, TaskStatus.InProgress), dueFrom = today, dueTo = today), tasks = data.today) }, Tone.Brand) },
        { m -> StatTile(tr("Overdue"), "${data.overdue.size}", m.clickable { open(TaskFilterState(statuses = setOf(TaskStatus.Overdue)), tasks = data.overdue) }, if (data.overdue.isNotEmpty()) Tone.Danger else Tone.Success) },
        { m -> StatTile(tr("Follow-ups"), "${data.followUps.size}", m.clickable { nav.openFollowUps() }, Tone.Info, caption = tr("pending")) },
        { m -> StatTile(tr("On-time rate"), rate?.let { "$it%" } ?: "—", m.clickable { open(TaskFilterState(statuses = setOf(TaskStatus.Completed))) }, when { rate == null -> Tone.Neutral; rate >= 80 -> Tone.Success; rate >= 60 -> Tone.Warning; else -> Tone.Danger }, caption = if (rate == null) tr("none completed yet") else tr("all completed tasks")) },
    )
    val cols = adaptiveColumns(2, 4, 4)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        tiles.chunked(cols).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { t -> t(Modifier.weight(1f)) }
                repeat(cols - row.size) { Box(Modifier.weight(1f)) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DashboardData(data: PersonalDashboardResponse, state: DashboardUiState, user: User?, actions: DashboardActions, nav: DashboardNav) {
    val c = TayTheme.colors
    val today = LocalDate.now()
    StatsGrid(data, user, actions, nav)
    val s = data.stats
    // Opens the list on the kind the tile's own tasks belong to (personal to-dos -> Individual, anything else -> Organizational).
    fun open(filters: TaskFilterState, view: TaskViewMode? = null, tasks: List<Task> = emptyList()) =
        actions.openTaskList(TaskListRequest(filters.copy(kind = TaskKind.suggest(tasks, user?.id)), view), nav.openTasks)

    val main: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Section(tr("Today"), subtitle = data.today.size.takeIf { it > 0 }?.let { tr("{count, plural, one {# task due today} other {# tasks due today}}", "count" to it) }, action = tr("View all") to { open(TaskFilterState(dueFrom = today, dueTo = today), tasks = data.today) }) {
                if (data.today.isEmpty()) Empty(tr("Nothing due today. Enjoy the breathing room.")) else QuickList(data.today, state, actions, nav)
            }
            if (data.overdue.isNotEmpty()) {
                Section(tr("Overdue"), subtitle = tr("These have slipped past their deadline"), titleColor = c.danger, action = tr("View all") to { open(TaskFilterState(statuses = setOf(TaskStatus.Overdue)), tasks = data.overdue) }) {
                    QuickList(data.overdue, state, actions, nav)
                }
            }
            Section(tr("Upcoming deadlines"), subtitle = tr("Next 7 days"), action = tr("Calendar") to { open(TaskFilterState(), TaskViewMode.Calendar, data.upcoming) }) {
                if (data.upcoming.isEmpty()) Empty(tr("No deadlines in the next week.")) else UpcomingByDay(data.upcoming, nav)
            }
        }
    }
    val side: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Section(tr("Pending follow-ups"), action = tr("All") to nav.openFollowUps) {
                if (data.followUps.isEmpty()) Empty(tr("No follow-ups pending.")) else {
                    data.followUps.sortedBy { it.dueAt }.take(5).forEachIndexed { i, f ->
                        if (i > 0) TayDivider()
                        FollowUpRow(f, busy = state.busyFollowUpId == f.id, actions, nav)
                    }
                }
            }
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader(tr("Last 14 days"), subtitle = tr("Completed and created per day"), action = { TayButton(tr("Insights"), nav.openInsights, variant = ButtonVariant.Ghost, size = ButtonSize.Sm) })
                    val labels = s.trend.map { runCatching { LocalDate.parse(it.date).format(DateTimeFormatter.ofPattern("d MMM", co.tay.app.core.i18n.I18n.formatLocale())) }.getOrDefault(it.date) }
                    val doneTotal = s.trend.sumOf { it.completed }
                    val createdTotal = s.trend.sumOf { it.created }
                    TrendChart(
                        labels, listOf(LineSeries(tr("Completed"), c.success, s.trend.map { it.completed.toDouble() }), LineSeries(tr("Created"), c.brand, s.trend.map { it.created.toDouble() })),
                        height = 160.dp, description = tr("Over the last 14 days you completed {doneTotal} tasks and created {createdTotal}", "doneTotal" to doneTotal, "createdTotal" to createdTotal),
                    )
                    ChartLegend(listOf(tr("Completed {doneTotal}", "doneTotal" to doneTotal) to c.success, tr("Created {createdTotal}", "createdTotal" to createdTotal) to c.brand))
                }
            }
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader(tr("Status mix"))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                        DonutChart(
                            listOf(ChartPoint(tr("Completed"), s.completed.toDouble(), c.success), ChartPoint(tr("Pending"), s.pending.toDouble(), c.subtle), ChartPoint(tr("In progress"), s.inProgress.toDouble(), c.info), ChartPoint(tr("Overdue"), s.overdue.toDouble(), c.danger)),
                            size = 150.dp, centerValue = InsightsLogic.onTimePercent(s)?.let { "$it%" } ?: "—", centerLabel = tr("on time"),
                            description = tr("{completed} completed, {pending} pending, {inProgress} in progress, {overdue} overdue", "completed" to s.completed, "pending" to s.pending, "inProgress" to s.inProgress, "overdue" to s.overdue),
                        )
                    }
                    ChartLegend(listOf(tr("Completed {completed}", "completed" to s.completed) to c.success, tr("Pending {pending}", "pending" to s.pending) to c.subtle, tr("In progress {inProgress}", "inProgress" to s.inProgress) to c.info, tr("Overdue {overdue}", "overdue" to s.overdue) to c.danger))
                }
            }
            if (user?.isBusiness == true && user.role == co.tay.app.domain.model.SystemRole.Employee) {
                Section(tr("My extension requests"), action = tr("All") to nav.openExtensions) {
                    val ext = state.extensions
                    when {
                        ext == null -> Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Skeleton(Modifier.fillMaxWidth(), 36.dp); Skeleton(Modifier.fillMaxWidth(), 36.dp) }
                        ext.isEmpty() -> Empty(tr("No requests yet."))
                        else -> ext.take(3).forEachIndexed { i, e ->
                            if (i > 0) TayDivider()
                            Row(Modifier.fillMaxWidth().clickable { nav.openTask(e.task?.id ?: e.taskId) }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Column(Modifier.weight(1f)) {
                                    Text(e.task?.title.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(tr("to {date}", "date" to Format.date(e.requestedDueAt, true)), style = MaterialTheme.typography.bodySmall, color = c.muted)
                                }
                                ExtensionStatusBadge(e.status)
                            }
                        }
                    }
                }
            }
        }
    }
    if (isCompactWidth) { main(); side() } else {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(2f)) { main() }
            Column(Modifier.weight(1f)) { side() }
        }
    }
}

@Composable
private fun Section(
    title: String,
    subtitle: String? = null,
    titleColor: Color = Color.Unspecified,
    action: Pair<String, () -> Unit>? = null,
    content: @Composable () -> Unit,
) {
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CardHeader(
                title, subtitle = subtitle,
                action = action?.let { (label, onClick) -> { TayButton(label, onClick, variant = ButtonVariant.Ghost, size = ButtonSize.Sm) } },
            )
            content()
        }
    }
}

@Composable
private fun Empty(text: String) = Text(text, Modifier.fillMaxWidth().padding(vertical = 20.dp), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.subtle, textAlign = TextAlign.Center)

@Composable
private fun QuickList(tasks: List<Task>, state: DashboardUiState, actions: DashboardActions, nav: DashboardNav) {
    val c = TayTheme.colors
    tasks.forEachIndexed { i, t ->
        if (i > 0) TayDivider()
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Checkbox(
                checked = state.busyTaskId == t.id, onCheckedChange = { actions.askComplete(t) }, enabled = state.busyTaskId == null && state.confirmingComplete == null,
                modifier = Modifier.semantics { contentDescription = tr("Mark “{title}” complete", "title" to t.title) }, colors = CheckboxDefaults.colors(checkedColor = c.success),
            )
            Column(Modifier.weight(1f).clickable { nav.openTask(t.id) }.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text((t.number?.let { "$it  " } ?: "") + t.title, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 3, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { DueLabel(t.dueAt, t.status); TaskFlags(t) }
            }
            Box(Modifier.padding(top = 12.dp)) { PriorityBadge(t.priority) }
        }
    }
}

@Composable
private fun UpcomingByDay(tasks: List<Task>, nav: DashboardNav) {
    val c = TayTheme.colors
    val zone = ZoneId.systemDefault()
    val groups = tasks.filter { it.dueAt != null }.groupBy { Format.parse(it.dueAt)!!.withZoneSameInstant(zone).toLocalDate() }.toSortedMap()
    groups.entries.forEachIndexed { gi, (day, list) ->
        if (gi > 0) TayDivider()
        Column(Modifier.padding(vertical = 4.dp)) {
            Text("${Format.date(list.first().dueAt)} · ${day.format(DateTimeFormatter.ofPattern("d MMM", co.tay.app.core.i18n.I18n.formatLocale()))}".uppercase(co.tay.app.core.i18n.I18n.formatLocale()), style = MaterialTheme.typography.labelSmall, color = c.subtle)
            list.sortedBy { it.dueAt }.forEach { t ->
                Row(Modifier.fillMaxWidth().clickable { nav.openTask(t.id) }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.size(8.dp).clip(CircleShape).background(when (t.priority) { Priority.High -> c.danger; Priority.Medium -> c.warning; Priority.Low -> c.info }).semantics { contentDescription = tr("{priority} priority", "priority" to t.priority.label) })
                    Text(t.title, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(Format.parse(t.dueAt)!!.format(DateTimeFormatter.ofPattern("h:mm a", co.tay.app.core.i18n.I18n.formatLocale())), style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FollowUpRow(f: FollowUpWithTask, busy: Boolean, actions: DashboardActions, nav: DashboardNav) {
    val c = TayTheme.colors
    val overdue = Format.parse(f.dueAt)?.toInstant()?.isBefore(java.time.Instant.now()) == true
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(f.note, style = MaterialTheme.typography.bodyMedium, color = c.fg)
        Text(f.taskTitle, Modifier.clickable { nav.openTask(f.taskId) }, style = MaterialTheme.typography.bodySmall, color = c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Icon(Lucide.AlarmClock, null, Modifier.size(14.dp), tint = if (overdue) c.danger else c.muted)
            Text(Format.date(f.dueAt, true), style = MaterialTheme.typography.bodySmall, color = if (overdue) c.danger else c.muted)
            if (f.aiGenerated) TayBadge("AI", tone = Tone.Brand)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TayButton(tr("Done"), { actions.markFollowUpDone(f) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, loading = busy)
            TayButton(tr("Reschedule"), { actions.startReschedule(f) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
        }
    }
}
