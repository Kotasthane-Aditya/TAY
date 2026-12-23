package co.tay.app.feature.tasks.list

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TaskCard
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.tr
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.RescheduleDialog
import co.tay.app.feature.tasks.logic.CalendarLogic
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.ChevronLeft
import com.composables.icons.lucide.ChevronRight
import com.composables.icons.lucide.Clock
import com.composables.icons.lucide.Lucide
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle

/** Horizontal scrollable date strip + timeline of tasks for the selected day. */
@Composable
fun TaskCalendarPane(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    header: @Composable () -> Unit,
) {
    val today = remember { LocalDate.now() }
    var selected by rememberSaveable { mutableStateOf(today) }
    var rescheduling by remember { mutableStateOf<Task?>(null) }
    val month = state.month
    val locale = I18n.formatLocale()
    val days = remember(month) { CalendarLogic.stripDays(month) }
    val dayTasks = remember(state.items, selected, today) { CalendarLogic.tasksForDay(state.items, selected, today) }
    val daysWithTasks = remember(state.items, days, today) {
        days.filterTo(HashSet()) { d -> CalendarLogic.tasksForDay(state.items, d, today).isNotEmpty() }
    }

    ContentWidth {
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 8.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item { header() }
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(selected.format(DateTimeFormatter.ofPattern("MMMM yyyy", locale)), style = MaterialTheme.typography.titleMedium, color = TayTheme.colors.fg)
                        Text(
                            if (dayTasks.size == 1) tr("1 task") else tr("{count} tasks", "count" to dayTasks.size),
                            style = MaterialTheme.typography.bodySmall,
                            color = TayTheme.colors.subtle,
                        )
                    }
                    TayIconButton(Lucide.ChevronLeft, tr("Previous month"), {
                        val prev = month.minusMonths(1)
                        actions.setMonth(prev)
                        selected = prev.atDay(1)
                    })
                    TayButton(
                        tr("Today"),
                        { selected = today; actions.setMonth(YearMonth.from(today)) },
                        variant = if (selected == today) ButtonVariant.Primary else ButtonVariant.Secondary,
                        size = ButtonSize.Sm,
                    )
                    TayIconButton(Lucide.ChevronRight, tr("Next month"), {
                        val next = month.plusMonths(1)
                        actions.setMonth(next)
                        selected = next.atDay(1)
                    })
                }
            }
            item {
                ScrollableDateStrip(
                    days = days,
                    selected = selected,
                    today = today,
                    daysWithTasks = daysWithTasks,
                    onSelect = { d ->
                        selected = d
                        val ym = YearMonth.from(d)
                        if (ym != month) actions.setMonth(ym)
                    },
                )
            }
            item {
                val dateLabel = selected.format(DateTimeFormatter.ofPattern("EEEE, d MMM", locale))
                Text(
                    if (selected == today) tr("Today · {date}", "date" to dateLabel) else dateLabel,
                    style = MaterialTheme.typography.titleSmall,
                    color = TayTheme.colors.fg,
                )
            }
            when {
                state.isEmptyAndLoading -> item { SkeletonList(3) }
                dayTasks.isEmpty() -> item {
                    EmptyState(
                        tr("Nothing due on this day"),
                        body = tr("Tasks scheduled for this date or carried forward will appear here."),
                        icon = Lucide.CalendarDays,
                    )
                }
                else -> items(dayTasks.size, key = { "cal-${dayTasks[it].id}" }) { i ->
                    val t = dayTasks[i]
                    TimelineTaskRow(
                        task = t,
                        lookups = lookups,
                        user = user,
                        state = state,
                        showConnector = i < dayTasks.lastIndex,
                        onOpen = onOpenTask,
                        onReschedule = { rescheduling = it },
                    )
                }
            }
        }
    }

    rescheduling?.let { t ->
        RescheduleDialog(
            title = tr("Reschedule task"),
            subtitle = t.title,
            current = t.dueAt,
            busy = false,
            error = null,
            requireFuture = false,
            onConfirm = { actions.reschedule(t, it); rescheduling = null },
            onDismiss = { rescheduling = null },
        )
    }
}

@Composable
private fun ScrollableDateStrip(
    days: List<LocalDate>,
    selected: LocalDate,
    today: LocalDate,
    daysWithTasks: Set<LocalDate>,
    onSelect: (LocalDate) -> Unit,
) {
    val c = TayTheme.colors
    val listState = rememberLazyListState()
    val locale = I18n.formatLocale()
    val pillShape = RoundedCornerShape(24.dp)

    LaunchedEffect(selected, days) {
        val idx = days.indexOf(selected)
        if (idx >= 0) listState.animateScrollToItem((idx - 2).coerceAtLeast(0))
    }

    LazyRow(
        state = listState,
        modifier = Modifier
            .fillMaxWidth()
            .clip(AppShapes.card)
            .background(c.surface)
            .border(1.dp, c.border, AppShapes.card)
            .padding(vertical = 12.dp),
        contentPadding = PaddingValues(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(days, key = { it.toString() }) { d ->
            val isSel = d == selected
            val isToday = d == today
            val hasTasks = d in daysWithTasks
            val bg = when {
                isSel -> c.brand
                isToday -> c.brandSoftOpaque
                else -> c.surface2
            }
            val border = when {
                isSel -> c.brand
                isToday -> c.brand.copy(alpha = 0.45f)
                else -> c.border
            }
            Column(
                Modifier
                    .width(58.dp)
                    .height(80.dp)
                    .offset(y = if (isSel) (-3).dp else 0.dp)
                    .then(if (isSel) Modifier.shadow(6.dp, pillShape) else Modifier)
                    .clip(pillShape)
                    .background(bg)
                    .border(1.dp, border, pillShape)
                    .clickable(role = Role.Button) { onSelect(d) }
                    .semantics {
                        contentDescription = d.format(DateTimeFormatter.ofPattern("EEEE d MMMM", locale))
                        this.selected = isSel
                    }
                    .padding(vertical = 10.dp, horizontal = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    "${d.dayOfMonth}",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                    color = if (isSel) c.brandFg else c.fg,
                )
                Text(
                    d.dayOfWeek.getDisplayName(TextStyle.SHORT, locale),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (isSel) c.brandFg.copy(alpha = 0.85f) else c.muted,
                    maxLines = 1,
                )
                Box(
                    Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(
                            when {
                                !hasTasks -> androidx.compose.ui.graphics.Color.Transparent
                                isSel -> c.brandFg
                                else -> c.brand
                            },
                        ),
                )
            }
        }
    }
}

@Composable
private fun TimelineTaskRow(
    task: Task,
    lookups: Lookups,
    user: User?,
    state: TasksUiState,
    showConnector: Boolean,
    onOpen: (String) -> Unit,
    onReschedule: (Task) -> Unit,
) {
    val c = TayTheme.colors
    val zone = ZoneId.systemDefault()
    val timeLabel = remember(task.dueAt) {
        Format.parse(task.dueAt)?.withZoneSameInstant(zone)
            ?.format(DateTimeFormatter.ofPattern("hh:mm a", I18n.formatLocale()))
            ?.lowercase()
            ?: tr("Anytime")
    }

    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.width(64.dp).fillMaxHeight().padding(top = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                Icon(Lucide.Clock, null, Modifier.size(11.dp), tint = c.subtle)
                Text(timeLabel, style = MaterialTheme.typography.labelSmall, color = c.muted, maxLines = 1)
            }
            if (showConnector) {
                Box(Modifier.padding(top = 6.dp).width(1.5.dp).weight(1f).background(c.border))
            }
        }
        Box(Modifier.weight(1f)) {
            CalendarTaskItem(task, lookups, user, state, onOpen, onReschedule)
        }
    }
}

@Composable
private fun CalendarTaskItem(t: Task, lookups: Lookups, user: User?, state: TasksUiState, onOpen: (String) -> Unit, onReschedule: (Task) -> Unit) {
    val busy = t.id in state.busyIds
    val footer: (@Composable () -> Unit)? = if (t.status != TaskStatus.Completed) {
        {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                Row(
                    Modifier.heightIn(min = 32.dp).clip(AppShapes.chip).clickable(enabled = !busy, role = Role.Button) { onReschedule(t) }.padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) { Text(if (busy) tr("Updating…") else tr("Reschedule"), style = MaterialTheme.typography.labelMedium, color = TayTheme.colors.muted) }
            }
        }
    } else null
    TaskCard(
        t, { onOpen(t.id) }, Modifier.fillMaxWidth(),
        category = lookups.category(t.categoryId),
        assignees = avatarPeople(t, lookups, user?.id, user?.name),
        compact = true,
        footer = footer,
        showNumber = user?.id == null || !TaskKind.isIndividual(t, user.id),
        timeOnly = true,
    )
}

/** "1 task" / "5 tasks": the shown count is the larger of the server total and what is already loaded, and the plural follows that same number. */
object TasksCountText {
    fun of(total: Int, loaded: Int): String = total.coerceAtLeast(loaded).let { tr("{count, plural, one {# task} other {# tasks}}", "count" to it) }
}
