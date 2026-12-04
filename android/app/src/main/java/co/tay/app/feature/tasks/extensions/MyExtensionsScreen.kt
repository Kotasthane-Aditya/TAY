package co.tay.app.feature.tasks.extensions

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.detail.ExtensionStatusBadge
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

@Composable
fun MyExtensionsScreen(onOpenTask: (String) -> Unit, vm: MyExtensionsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val lookups by vm.lookups.collectAsStateWithLifecycle()
    MyExtensionsContent(state, lookups, vm::setFilter, vm::refresh, vm::retry, onOpenTask)
}

private fun label(s: ExtensionStatus) = when (s) { ExtensionStatus.Pending -> tr("Pending"); ExtensionStatus.Approved -> tr("Approved"); ExtensionStatus.Rejected -> tr("Rejected") }

@Composable
fun MyExtensionsContent(
    state: MyExtensionsUiState,
    lookups: Lookups,
    onFilter: (ExtensionStatus?) -> Unit,
    onRefresh: () -> Unit,
    onRetry: () -> Unit,
    onOpenTask: (String) -> Unit,
) {
    val c = TayTheme.colors
    ScreenScaffold(tr("My extension requests")) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                Column(Modifier.padding(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("Requests for more time on tasks assigned to you."), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    val loaded = state.content is Loadable.Content
                    ChoiceChips(
                        options = listOf<Pair<ExtensionStatus?, String>>(null to tr("All"), *ExtensionStatus.entries.map { it to label(it) }.toTypedArray()).map { (s, l) ->
                            Option(s, if (!loaded) l else tr("{label} ({count})", "label" to l, "count" to (if (s == null) state.all.size else state.count(s))))
                        },
                        selected = setOf(state.filter), onToggle = onFilter, scrollable = true,
                    )
                }
            }
            PullRefreshBox(false, onRefresh, Modifier.weight(1f).fillMaxWidth()) {
                when (val content = state.content) {
                    Loadable.Loading -> if (!state.online) OfflineNote() else SkeletonList(3)
                    is Loadable.Failed -> if (!state.online) OfflineNote() else ErrorState(content.error, onRetry = onRetry)
                    is Loadable.Content -> ContentWidth {
                        val list = state.visible
                        if (list.isEmpty()) {
                            EmptyState(
                                title = if (state.filter == null) tr("No extension requests yet") else when (state.filter) { ExtensionStatus.Pending -> tr("No pending requests"); ExtensionStatus.Approved -> tr("No approved requests"); else -> tr("No rejected requests") },
                                body = tr("When a deadline set by your manager isn’t realistic, open the task and choose “Request extension”."), icon = Lucide.Hourglass,
                            )
                        } else {
                            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                items(list, key = { it.id }) { e -> ExtensionCard(e, lookups, onOpenTask) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OfflineNote() = EmptyState(
    title = tr("You’re offline"), body = tr("Extension requests load when you reconnect. Requests you make offline are queued and sent automatically."), icon = Lucide.CloudOff,
)

@Composable
private fun ExtensionCard(e: ExtensionWithTask, lookups: Lookups, onOpenTask: (String) -> Unit) {
    val c = TayTheme.colors
    TayCard(onClick = e.task?.let { t -> { onOpenTask(t.id) } } ?: { onOpenTask(e.taskId) }) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Column(Modifier.weight(1f)) {
                    e.task?.number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle) }
                    Text(e.task?.title.orEmpty(), style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 3)
                    Text(tr("Requested {relative}", "relative" to Format.relative(e.createdAt)), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
                ExtensionStatusBadge(e.status)
            }
            Text("${Format.date(e.currentDueAt, true)} → ${Format.date(e.requestedDueAt, true)}", style = MaterialTheme.typography.bodyMedium, color = c.fg)
            Text("“${e.reason}”", style = MaterialTheme.typography.bodyMedium, color = c.muted)
            if (e.decidedAt != null) {
                Text(
                    (if (e.status == ExtensionStatus.Approved) tr("Approved by {name} · {date}", "name" to (lookups.person(e.decidedBy)?.name ?: tr("manager")), "date" to Format.date(e.decidedAt, true))
                    else tr("Rejected by {name} · {date}", "name" to (lookups.person(e.decidedBy)?.name ?: tr("manager")), "date" to Format.date(e.decidedAt, true))) + (e.decisionNote?.let { "\n“$it”" } ?: ""),
                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                )
            } else Text(tr("Awaiting decision"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}
