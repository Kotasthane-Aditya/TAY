package co.tay.app.feature.tasks.list

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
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
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TaskCard
import co.tay.app.domain.model.Priority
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
import com.composables.icons.lucide.Lucide
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale
import co.tay.app.core.i18n.tr

/** Month grid with priority dots + the tasks of the selected day (or the whole month as an agenda). */
@Composable
fun TaskCalendarPane(
    state: TasksUiState,
    lookups: Lookups,
    user: User?,
    actions: TasksActions,
    onOpenTask: (String) -> Unit,
    header: @Composable () -> Unit,
) {
    var selected by rememberSaveable { mutableStateOf<LocalDate?>(null) }
    var rescheduling by remember { mutableStateOf<Task?>(null) }
    val byDay = remember(state.items) { CalendarLogic.groupByDay(state.items) }
    val month = state.month
    val today = LocalDate.now()

    ContentWidth {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 8.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { header() }
            item {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(month.format(DateTimeFormatter.ofPattern("MMMM yyyy", co.tay.app.core.i18n.I18n.formatLocale())), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, color = TayTheme.colors.fg)
                    TayIconButton(Lucide.ChevronLeft, tr("Previous month"), { selected = null; actions.setMonth(month.minusMonths(1)) })
                    TayButton(tr("Today"), { selected = today.takeIf { YearMonth.from(it) == YearMonth.now() }; actions.setMonth(YearMonth.now()) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                    TayIconButton(Lucide.ChevronRight, tr("Next month"), { selected = null; actions.setMonth(month.plusMonths(1)) })
                }
            }
            item { MonthGrid(month, byDay, selected, today) { d -> selected = if (selected == d) null else d } }
            when {
                state.isEmptyAndLoading -> item { SkeletonList(2) }
                selected != null -> {
                    val day = selected!!
                    item {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(day.format(DateTimeFormatter.ofPattern("EEEE, d MMM", co.tay.app.core.i18n.I18n.formatLocale())), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = TayTheme.colors.fg)
                            TextButton({ selected = null }) { Text(tr("Whole month")) }
                        }
                    }
                    val list = byDay[day].orEmpty()
                    if (list.isEmpty()) item { Text(tr("Nothing due this day."), Modifier.fillMaxWidth().padding(vertical = 16.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.subtle) }
                    else items(list.size, key = { "d-${list[it].id}" }) { i -> CalendarTaskItem(list[i], lookups, user, state, onOpenTask) { rescheduling = it } }
                }
                else -> {
                    val days = CalendarLogic.daysWithTasks(month, byDay)
                    if (days.isEmpty()) item { EmptyState(tr("Nothing due this month"), body = tr("Tasks with a deadline in this month will appear here."), icon = Lucide.CalendarDays) }
                    days.forEach { d ->
                        item(key = "h-$d") {
                            Text(
                                d.format(DateTimeFormatter.ofPattern("EEEE d MMM", co.tay.app.core.i18n.I18n.formatLocale())).uppercase(co.tay.app.core.i18n.I18n.formatLocale()).let { day -> if (d == today) tr("Today · {date}", "date" to day) else day },
                                style = MaterialTheme.typography.labelMedium, color = if (d == today) TayTheme.colors.brand else TayTheme.colors.subtle,
                            )
                        }
                        val list = byDay[d].orEmpty()
                        items(list.size, key = { "a-$d-${list[it].id}" }) { i -> CalendarTaskItem(list[i], lookups, user, state, onOpenTask) { rescheduling = it } }
                    }
                }
            }
        }
    }
    rescheduling?.let { t ->
        RescheduleDialog(
            title = tr("Reschedule task"), subtitle = t.title, current = t.dueAt, busy = false, error = null, requireFuture = false,
            onConfirm = { actions.reschedule(t, it); rescheduling = null }, onDismiss = { rescheduling = null },
        )
    }
}

@Composable
private fun CalendarTaskItem(t: Task, lookups: Lookups, user: User?, state: TasksUiState, onOpen: (String) -> Unit, onReschedule: (Task) -> Unit) {
    val busy = t.id in state.busyIds
    val footer: (@Composable () -> Unit)? = if (t.status != TaskStatus.Completed) {
        {
            // On its own line (the day list shows only times), right-aligned like the "Move to…" pill on the list.
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                Row(
                    Modifier.heightIn(min = 32.dp).clip(AppShapes.chip).clickable(enabled = !busy, role = Role.Button) { onReschedule(t) }.padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) { Text(if (busy) tr("Updating…") else tr("Reschedule"), style = MaterialTheme.typography.labelMedium, color = TayTheme.colors.muted) }
            }
        }
    } else null
    TaskCard(t, { onOpen(t.id) }, Modifier.fillMaxWidth(), category = lookups.category(t.categoryId), assignees = avatarPeople(t, lookups, user?.id, user?.name), compact = true, footer = footer,
        // The day is the heading above; task ids are for organisational tasks only (never a personal to-do).
        showNumber = user?.id == null || !TaskKind.isIndividual(t, user.id), timeOnly = true,
    )
}

@Composable
private fun MonthGrid(month: YearMonth, byDay: Map<LocalDate, List<Task>>, selectedDay: LocalDate?, today: LocalDate, onSelect: (LocalDate) -> Unit) {
    val c = TayTheme.colors
    val days = remember(month) { CalendarLogic.gridDays(month) }
    Column(Modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface).border(1.dp, c.border, AppShapes.card).padding(4.dp)) {
        Row(Modifier.fillMaxWidth()) {
            (0..6).map { DayOfWeek.MONDAY.plus(it.toLong()) }.forEach { d ->
                Text(d.getDisplayName(TextStyle.SHORT, co.tay.app.core.i18n.I18n.formatLocale()), Modifier.weight(1f).padding(vertical = 6.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = c.subtle, maxLines = 1)
            }
        }
        days.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth()) {
                week.forEach { d ->
                    val list = byDay[d].orEmpty()
                    val inMonth = YearMonth.from(d) == month
                    val isSel = d == selectedDay
                    Column(
                        Modifier.weight(1f).heightIn(min = 48.dp).padding(1.dp).clip(AppShapes.control)
                            .background(if (isSel) c.brandSoftOpaque else c.surface)
                            .clickable(role = Role.Button) { onSelect(d) }
                            .semantics { contentDescription = tr("{date}, {count, plural, one {# task} other {# tasks}}", "date" to d.format(DateTimeFormatter.ofPattern("EEEE d MMMM", co.tay.app.core.i18n.I18n.formatLocale())), "count" to list.size); this.selected = isSel },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                    ) {
                        Box(Modifier.size(26.dp).clip(CircleShape).background(if (d == today) c.brand else androidx.compose.ui.graphics.Color.Transparent), contentAlignment = Alignment.Center) {
                            Text(
                                "${d.dayOfMonth}", style = MaterialTheme.typography.labelMedium,
                                color = when { d == today -> c.brandFg; inMonth -> c.fg; else -> c.subtle },
                            )
                        }
                        Row(Modifier.padding(top = 2.dp).heightIn(min = 6.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            list.take(3).forEach { t ->
                                Box(Modifier.size(6.dp).clip(CircleShape).background(when (t.priority) { Priority.High -> c.danger; Priority.Medium -> c.warning; Priority.Low -> c.info }))
                            }
                        }
                    }
                }
            }
        }
    }
}

/** "1 task" / "5 tasks": the shown count is the larger of the server total and what is already loaded, and the plural follows that same number. */
object TasksCountText {
    fun of(total: Int, loaded: Int): String = total.coerceAtLeast(loaded).let { tr("{count, plural, one {# task} other {# tasks}}", "count" to it) }
}
