package co.tay.app.feature.tasks.list

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.tr
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.User
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.RescheduleDialog
import co.tay.app.feature.tasks.logic.CalendarLogic
import co.tay.app.feature.tasks.logic.TaskPermissions
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.EyeOff
import com.composables.icons.lucide.Lucide
import java.time.LocalDate
import java.time.YearMonth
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
    var showCalendar by rememberSaveable { mutableStateOf(true) }
    var rescheduling by remember { mutableStateOf<Task?>(null) }
    val month = state.month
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
                val locale = I18n.formatLocale()
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Spacer(Modifier.weight(1f))
                        if (showCalendar) {
                            Text(
                                month.format(DateTimeFormatter.ofPattern("MMMM yyyy", locale)),
                                style = MaterialTheme.typography.labelMedium,
                                color = TayTheme.colors.muted,
                            )
                        }
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                            TayButton(
                                text = if (showCalendar) tr("Hide calendar") else tr("Show calendar"),
                                onClick = { showCalendar = !showCalendar },
                                variant = ButtonVariant.Ghost,
                                size = ButtonSize.Sm,
                                leadingIcon = if (showCalendar) Lucide.EyeOff else Lucide.CalendarDays,
                            )
                        }
                    }
                    if (showCalendar) {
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
                }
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
                    CalendarTaskItem(dayTasks[i], lookups, user, state, actions, onOpenTask)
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
private fun CalendarTaskItem(t: Task, lookups: Lookups, user: User?, state: TasksUiState, actions: TasksActions, onOpen: (String) -> Unit) {
    TaskRowCard(
        task = t,
        lookups = lookups,
        canChangeStatus = TaskPermissions.canChangeStatus(user, t),
        busy = t.id in state.busyIds,
        meId = user?.id,
        meName = user?.name,
        onOpen = { onOpen(t.id) },
        onMove = { actions.moveTo(t, it) },
        modifier = Modifier.fillMaxWidth(),
        dense = true,
    )
}

/** "1 task" / "5 tasks": the shown count is the larger of the server total and what is already loaded, and the plural follows that same number. */
object TasksCountText {
    fun of(total: Int, loaded: Int): String = total.coerceAtLeast(loaded).let { tr("{count, plural, one {# task} other {# tasks}}", "count" to it) }
}
