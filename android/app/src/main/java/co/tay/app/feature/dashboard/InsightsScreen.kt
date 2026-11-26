package co.tay.app.feature.dashboard

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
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
import co.tay.app.core.designsystem.charts.SimpleBarChart
import co.tay.app.core.designsystem.charts.TrendChart
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.domain.model.Priority
import co.tay.app.feature.tasks.components.Lookups
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Lucide
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import co.tay.app.core.i18n.tr

@Composable
fun InsightsScreen(vm: InsightsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val lookups by vm.lookups.collectAsStateWithLifecycle()
    InsightsContent(state, lookups, vm::refresh, vm::retry)
}

@Composable
private fun ChartCardBox(title: String, subtitle: String? = null, content: @Composable () -> Unit) {
    TayCard { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { CardHeader(title, subtitle = subtitle); content() } }
}

@Composable
fun InsightsContent(state: Loadable<InsightsData>, lookups: Lookups, onRefresh: () -> Unit, onRetry: () -> Unit) {
    val c = TayTheme.colors
    ScreenScaffold(tr("Productivity")) { padding ->
        PullRefreshBox(false, onRefresh, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(tr("How you’re tracking on your own work."), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    when (state) {
                        Loadable.Loading -> repeat(3) { Skeleton(Modifier.fillMaxWidth(), 120.dp) }
                        is Loadable.Failed -> ErrorState(state.error, onRetry = onRetry)
                        is Loadable.Content -> InsightsBody(state.data, lookups)
                    }
                }
            }
        }
    }
}

@Composable
private fun InsightsBody(d: InsightsData, lookups: Lookups) {
    val c = TayTheme.colors
    val s = d.stats
    if (d.fromCache) InfoBanner(tr("Showing saved data (offline)"), tone = Tone.Warning, icon = Lucide.CloudOff)
    val cols = adaptiveColumns(2, 4, 4)
    val tiles: List<@Composable (Modifier) -> Unit> = listOf(
        { m -> StatTile(tr("Completed"), "${s.completed}", m, Tone.Success) },
        { m -> StatTile(tr("Pending"), "${s.pending + s.inProgress}", m, Tone.Info, caption = tr("{inProgress} in progress", "inProgress" to s.inProgress)) },
        { m -> StatTile(tr("Overdue"), "${s.overdue}", m, if (s.overdue > 0) Tone.Danger else Tone.Success) },
        { m ->
            StatTile(
                tr("On-time rate"), d.onTimeRate?.let { "$it%" } ?: "—", m, when { d.onTimeRate == null -> Tone.Neutral; d.onTimeRate >= 80 -> Tone.Success; d.onTimeRate >= 60 -> Tone.Warning; else -> Tone.Danger },
                caption = d.turnaround.avgHours.takeIf { it > 0 }?.let { tr("Avg turnaround {hours}", "hours" to InsightsLogic.formatHours(it)) },
            )
        },
    )
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        tiles.chunked(cols).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { it(Modifier.weight(1f)) }
                repeat(cols - row.size) { Box(Modifier.weight(1f)) }
            }
        }
    }

    val statusPoints = listOf(ChartPoint(tr("Completed"), s.completed.toDouble(), c.success), ChartPoint(tr("Pending"), s.pending.toDouble(), c.subtle), ChartPoint(tr("In progress"), s.inProgress.toDouble(), c.info), ChartPoint(tr("Overdue"), s.overdue.toDouble(), c.danger))
    val byCat = InsightsLogic.categoryCounts(d.tasks, { id -> lookups.category(id)?.name }).map { cc ->
        ChartPoint(cc.name, cc.count.toDouble(), cc.categoryId?.let { id -> lookups.category(id)?.color?.let { parseHexColor(it) } } ?: c.subtle)
    }
    val priorityPoints = Priority.entries.map { p -> ChartPoint(p.label, d.tasks.count { it.priority == p }.toDouble(), when (p) { Priority.High -> c.danger; Priority.Medium -> c.warning; Priority.Low -> c.info }) }

    val wide = !co.tay.app.core.designsystem.isCompactWidth
    val blocks: List<@Composable () -> Unit> = listOf(
        { ChartCardBox(tr("Completed vs pending"), tr("All your tasks by status")) { SimpleBarChart(statusPoints, description = tr("Tasks by status")) } },
        {
            ChartCardBox(tr("14-day trend"), tr("Tasks completed vs created per day")) {
                val labels = s.trend.map { runCatching { LocalDate.parse(it.date).format(DateTimeFormatter.ofPattern("d MMM", co.tay.app.core.i18n.I18n.formatLocale())) }.getOrDefault(it.date) }
                TrendChart(labels, listOf(LineSeries(tr("Completed"), c.success, s.trend.map { it.completed.toDouble() }), LineSeries(tr("Created"), c.brand, s.trend.map { it.created.toDouble() })), description = tr("Tasks completed and created per day"))
                ChartLegend(listOf(tr("Completed {count}", "count" to s.trend.sumOf { it.completed }) to c.success, tr("Created {count}", "count" to s.trend.sumOf { it.created }) to c.brand))
            }
        },
        { ChartCardBox(tr("Tasks by category")) { if (byCat.isEmpty()) Text(tr("No tasks yet."), style = MaterialTheme.typography.bodyMedium, color = c.subtle) else {
            SimpleBarChart(byCat, description = tr("Tasks by category"))
            // Names are cut to fit under the bars, so list them in full with their counts.
            ChartLegend(byCat.map { "${it.label} ${it.value.toInt()}" to (it.color ?: c.subtle) })
        } } },
        {
            ChartCardBox(tr("Tasks by priority")) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) { DonutChart(priorityPoints, size = 160.dp, centerValue = "${d.tasks.size}", centerLabel = tr("tasks"), description = tr("Tasks by priority")) }
                ChartLegend(priorityPoints.map { "${it.label} ${it.value.toInt()}" to (it.color ?: Color.Gray) })
            }
        },
        {
            ChartCardBox(tr("Turnaround time"), tr("Average hours from creation to completion, by week (last 30 days)")) {
                SimpleBarChart(d.turnaround.series.map { ChartPoint(it.period, it.avgHours.toDouble()) }, valueFormatter = { tr("{hours}h", "hours" to it.toInt()) }, description = tr("Average turnaround {hours} by week", "hours" to InsightsLogic.formatHours(d.turnaround.avgHours)))
            }
        },
    )
    if (wide) blocks.chunked(2).forEach { row -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) { row.forEach { Box(Modifier.weight(1f)) { it() } }; if (row.size == 1) Box(Modifier.weight(1f)) } }
    else blocks.forEach { it() }
}
