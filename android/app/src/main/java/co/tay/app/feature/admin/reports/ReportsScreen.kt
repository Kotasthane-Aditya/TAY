package co.tay.app.feature.admin.reports

import androidx.compose.foundation.background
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.adaptiveColumns
import co.tay.app.core.designsystem.charts.ChartLegend
import co.tay.app.core.designsystem.charts.ChartPoint
import co.tay.app.core.designsystem.charts.LineSeries
import co.tay.app.core.designsystem.charts.SimpleBarChart
import co.tay.app.core.designsystem.charts.TrendChart
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PriorityBadge
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.StatusBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.export.ExportFileSheet
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.data.remote.dto.ReportResponse
import co.tay.app.data.remote.dto.ReportRow
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import co.tay.app.core.utilities.Format
import co.tay.app.feature.admin.tasks.GridRows
import co.tay.app.feature.admin.tasks.SectionCard
import co.tay.app.feature.admin.tasks.fmtHours
import co.tay.app.feature.admin.tasks.pct
import co.tay.app.feature.admin.tasks.pctOrDash
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.FileSpreadsheet
import com.composables.icons.lucide.FileText
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Play
import co.tay.app.core.i18n.tr

@Composable
fun ReportsScreen(vm: ReportsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val categories by vm.categories.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    val canExport = LocalCurrentUser.current?.can(Perm.REPORT_EXPORT) == true
    var exported by remember { mutableStateOf<ExportedFile?>(null) }
    LaunchedEffect(vm) { vm.effects.collect { if (it is ReportsEffect.Exported) exported = it.file } }

    ScreenScaffold(title = tr("Reports & analytics")) { padding ->
        PullRefreshBox(state.running && state.result is Loadable.Content, vm::retry, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth { ReportsContent(state, categories, people, canExport, vm) }
        }
    }
    exported?.let { f -> ExportFileSheet(f, { vm.openIntent(f) }, { vm.shareIntent(f) }, { vm.saveTo(f, it) }, vm::notifyError) { exported = null } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReportsContent(state: ReportsState, categories: List<Category>, people: List<DirectoryEntry>, canExport: Boolean, vm: ReportsViewModel) {
    val c = TayTheme.colors
    val result = state.result
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item { Text(tr("Completion, turnaround and overdue trends across your organisation"), style = MaterialTheme.typography.bodyMedium, color = c.muted) }
        item { FiltersCard(state, categories, people, vm) }
        if (canExport) item {
            SectionCard(tr("Export"), subtitle = tr("Uses the filters applied above")) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val ready = result is Loadable.Content
                    TayButton("PDF", { vm.export(ExportKind.Pdf) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.FileText, loading = state.exporting == ExportKind.Pdf, enabled = ready && state.exporting == null)
                    TayButton(tr("Excel"), { vm.export(ExportKind.Excel) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.FileSpreadsheet, loading = state.exporting == ExportKind.Excel, enabled = ready && state.exporting == null)
                    TayButton("CSV", { vm.export(ExportKind.Csv) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, loading = state.exporting == ExportKind.Csv, enabled = ready && state.exporting == null)
                }
            }
        }
        when (result) {
            Loadable.Loading -> item { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { repeat(3) { Skeleton(Modifier.fillMaxWidth(), 80.dp) }; Skeleton(Modifier.fillMaxWidth(), 220.dp) } }
            is Loadable.Failed -> item { ErrorState(result.error, onRetry = vm::retry) }
            is Loadable.Content -> {
                val data = result.data
                item { Text(tr("Showing: {let}", "let" to state.applied?.let(vm::filterSummary).orEmpty()), style = MaterialTheme.typography.bodySmall, color = c.subtle) }
                item { Kpis(data) }
                if (data.summary.total == 0) item { TayCard { EmptyState(tr("No tasks in this range"), body = tr("Try a wider date range or fewer filters.")) } }
                else {
                    item { TurnaroundChart(data) }
                    item { TrendCard(data) }
                    item { EmployeeSection(data) }
                    item { CategorySection(data, categories) }
                    item { Text(tr("Task details · {count, plural, one {# task} other {# tasks}}", "count" to data.rows.size), style = MaterialTheme.typography.titleSmall, color = c.fg) }
                    items(data.rows.take(state.rowsShown)) { r -> RowCard(r) }
                    if (data.rows.size > state.rowsShown) item {
                        TayButton(tr("Show more ({rowsShown} remaining)", "rowsShown" to data.rows.size - state.rowsShown), vm::showMoreRows, variant = ButtonVariant.Secondary, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FiltersCard(state: ReportsState, categories: List<Category>, people: List<DirectoryEntry>, vm: ReportsViewModel) {
    val f = state.filters
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            FieldFrame(tr("Date range")) {
                ChoiceChips(RangePreset.entries.map { Option(it, it.label) }, setOf(f.preset), { p -> vm.edit { it.copy(preset = p) } }, scrollable = true)
            }
            if (f.preset == RangePreset.Custom) {
                DateField(f.from, { v -> vm.edit { it.copy(from = v) } }, label = tr("From"), maxDate = f.to)
                DateField(f.to, { v -> vm.edit { it.copy(to = v) } }, label = tr("To"), minDate = f.from, error = state.rangeError)
            }
            FieldFrame(tr("Group by")) {
                ChoiceChips(GroupBy.entries.map { Option(it, it.label) }, setOf(f.groupBy), { g -> vm.edit { it.copy(groupBy = g) } })
            }
            TayPickerField(
                categories.map { Option(it.id, it.name) }, f.categoryIds, { v -> vm.edit { it.copy(categoryIds = v) } },
                label = tr("Categories"), placeholder = tr("All"),
            )
            TayPickerField(
                people.map { Option(it.id, if (it.active) it.name else tr("{name} (deactivated)", "name" to it.name)) }, f.assigneeIds, { v -> vm.edit { it.copy(assigneeIds = v) } },
                label = tr("Employees"), placeholder = tr("All"),
            )
            FieldFrame(tr("Priority")) {
                ChoiceChips(listOf(Priority.High, Priority.Medium, Priority.Low).map { Option(it, it.label) }, setOfNotNull(f.priority), { p -> vm.edit { it.copy(priority = if (it.priority == p) null else p) } })
            }
            FieldFrame(tr("Status")) {
                ChoiceChips(
                    listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue, TaskStatus.Completed).map { Option(it, it.label) },
                    setOfNotNull(f.status), { s -> vm.edit { it.copy(status = if (it.status == s) null else s) } },
                )
            }
            if (f.preset != RangePreset.Custom) state.rangeError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.danger) }
            TayButton(tr("Run report"), vm::run, Modifier.fillMaxWidth(), leadingIcon = Lucide.Play, loading = state.running && state.result is Loadable.Content)
        }
    }
}

@Composable
private fun Kpis(data: ReportResponse) {
    val s = data.summary
    val tiles = listOf(
        Triple(tr("Total tasks"), s.total.toString(), Tone.Neutral), Triple(tr("Completed"), s.completed.toString(), Tone.Success),
        Triple(tr("Completion rate"), pct(s.completionRate), Tone.Info), Triple(tr("Avg turnaround"), fmtHours(s.avgTurnaroundHours), Tone.Neutral),
        Triple(tr("Overdue"), s.overdue.toString(), Tone.Danger), Triple(tr("On-time rate"), pctOrDash(s.onTimeRate, s.completed), if (s.completed == 0) Tone.Neutral else if (s.onTimeRate >= 80) Tone.Success else Tone.Warning),
    )
    GridRows(tiles, adaptiveColumns(compact = 2, medium = 3, expanded = 6)) { (l, v, t) -> StatTile(l, v, tone = t) }
}

@Composable
private fun TurnaroundChart(data: ReportResponse) {
    val c = TayTheme.colors
    val pts = data.turnaround
    SectionCard(tr("Turnaround time"), subtitle = tr("Average hours from creation to completion")) {
        if (pts.none { it.avgHours > 0 }) EmptyState(tr("No completed tasks in this range"))
        else {
            TrendChart(pts.map { it.period }, listOf(LineSeries(tr("Avg hours"), c.brand, pts.map { it.avgHours.toDouble() })), description = tr("Average turnaround per period in hours"), valueFormatter = { fmtHours(it.toDouble()) })
            val best = pts.filter { it.avgHours > 0 }.minByOrNull { it.avgHours }
            val worst = pts.filter { it.avgHours > 0 }.maxByOrNull { it.avgHours }
            if (best != null && worst != null) Text(tr("Fastest: {period} ({hours}). Slowest: {period2} ({hours2}).", "period" to best.period, "hours" to fmtHours(best.avgHours), "period2" to worst.period, "hours2" to fmtHours(worst.avgHours)), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}

@Composable
private fun TrendCard(data: ReportResponse) {
    val c = TayTheme.colors
    val t = data.overdueTrend
    SectionCard(tr("Overdue trend"), subtitle = tr("Created vs completed vs overdue by period")) {
        TrendChart(
            t.map { it.period },
            listOf(LineSeries(tr("Created"), c.info, t.map { it.created.toDouble() }), LineSeries(tr("Completed"), c.success, t.map { it.completed.toDouble() }), LineSeries(tr("Overdue"), c.danger, t.map { it.overdue.toDouble() })),
            description = tr("Created, completed and overdue tasks per period"), filled = false,
        )
        ChartLegend(listOf(tr("Created") to c.info, tr("Completed") to c.success, tr("Overdue") to c.danger))
        Text(tr("Across {periods} periods: {created} created, {completed} completed, {overdue} overdue.", "periods" to t.size, "created" to t.sumOf { it.created }, "completed" to t.sumOf { it.completed }, "overdue" to t.sumOf { it.overdue }), style = MaterialTheme.typography.bodySmall, color = c.subtle)
    }
}

@Composable
private fun EmployeeSection(data: ReportResponse) {
    val c = TayTheme.colors
    SectionCard(tr("By employee"), subtitle = tr("Completion and on-time rate")) {
        if (data.byEmployee.isEmpty()) EmptyState(tr("No assigned tasks"))
        else Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            data.byEmployee.forEach { r ->
                val completion = if (r.assigned > 0) Math.round(r.completed * 100.0 / r.assigned).toInt() else 0
                Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = tr("{name}: {assigned} assigned, {completed} completed, {overdue} overdue, completion {completion}%, on-time {pctOrDash}", "name" to r.name, "assigned" to r.assigned, "completed" to r.completed, "overdue" to r.overdue, "completion" to completion, "pctOrDash" to pctOrDash(r.onTimeRate, r.completed)) }, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(r.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(tr("{assigned} assigned · {completed} completed · {overdue} overdue · avg {hours}", "assigned" to r.assigned, "completed" to r.completed, "overdue" to r.overdue, "hours" to fmtHours(r.avgTurnaroundHours)), style = MaterialTheme.typography.bodySmall, color = if (r.overdue > 0) c.danger else c.muted)
                    RateBar(tr("Completion"), completion.toDouble(), c.brand)
                    RateBar(tr("On-time"), r.onTimeRate, c.success, hasData = r.completed > 0)
                }
            }
            ChartLegend(listOf(tr("Completion %") to c.brand, tr("On-time %") to c.success))
        }
    }
}

@Composable
private fun RateBar(label: String, value: Double, color: androidx.compose.ui.graphics.Color, hasData: Boolean = true) {
    val c = TayTheme.colors
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, Modifier.weight(0.32f), style = MaterialTheme.typography.labelSmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Box(Modifier.weight(0.5f).height(8.dp).clip(CircleShape).background(c.surface2)) {
            Box(Modifier.fillMaxWidth(if (hasData) (value / 100.0).coerceIn(0.0, 1.0).toFloat() else 0f).fillMaxHeight().background(color))
        }
        Text(if (hasData) pct(value) else "—", Modifier.weight(0.18f), style = MaterialTheme.typography.labelMedium, color = c.fg)
    }
}

@Composable
private fun CategorySection(data: ReportResponse, categories: List<Category>) {
    val c = TayTheme.colors
    val rows = data.byCategory.map { it to parseHexColor(categories.firstOrNull { x -> x.id == it.categoryId }?.color) }
    SectionCard(tr("By category"), subtitle = tr("Completion rate per category")) {
        if (rows.isEmpty()) EmptyState(tr("No categorised tasks"))
        else {
            SimpleBarChart(
                rows.map { (r, col) -> ChartPoint(r.name, r.completionRate.toDouble(), col) }, description = tr("Completion rate by category (percent)"),
                valueFormatter = { "${Math.round(it)}%" }, axisFormatter = { "${Math.round(it)}%" },
            )
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                rows.forEach { (r, col) ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(col))
                        Column(Modifier.weight(1f)) {
                            Text(r.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(tr("{assigned} assigned · {completed} completed · {overdue} overdue", "assigned" to r.assigned, "completed" to r.completed, "overdue" to r.overdue), style = MaterialTheme.typography.bodySmall, color = if (r.overdue > 0) c.danger else c.muted)
                        }
                        Text(pct(r.completionRate), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RowCard(r: ReportRow) {
    val c = TayTheme.colors
    TayCard {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            r.number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle) }
            Text(r.title, style = MaterialTheme.typography.titleSmall, color = c.fg)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { PriorityBadge(r.priority); StatusBadge(r.status) }
            Text(listOfNotNull(r.category, r.assignees.takeIf { it.isNotBlank() }).joinToString(" · ").ifEmpty { "—" }, style = MaterialTheme.typography.bodySmall, color = c.muted)
            Text(tr("Due {date} · Completed {date2}", "date" to Format.date(r.dueAt), "date2" to Format.date(r.completedAt)), style = MaterialTheme.typography.bodySmall, color = c.muted)
        }
    }
}
