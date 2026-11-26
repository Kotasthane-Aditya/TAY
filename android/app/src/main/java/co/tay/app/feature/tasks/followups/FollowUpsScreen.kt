package co.tay.app.feature.tasks.followups

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Priority
import co.tay.app.feature.tasks.components.RescheduleDialog
import co.tay.app.feature.tasks.logic.FollowUpGroup
import co.tay.app.feature.tasks.logic.FollowUpLogic
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.ArrowUpRight
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles
import co.tay.app.core.i18n.tr

@Composable
fun FollowUpsScreen(onOpenTask: (String) -> Unit, onOpenTasks: () -> Unit, vm: FollowUpsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    FollowUpsContent(state, LocalCurrentUser.current?.can(Perm.TASK_VIEW_ALL) == true, vm, onOpenTask, onOpenTasks)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FollowUpsContent(state: FollowUpsUiState, canViewAll: Boolean, actions: FollowUpsActions, onOpenTask: (String) -> Unit, onOpenTasks: () -> Unit) {
    val c = TayTheme.colors
    ScreenScaffold(tr("Follow-ups")) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                Column(Modifier.padding(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("Things you promised to check back on."), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    if (canViewAll) {
                        ChoiceChips(options = listOf(Option(false, tr("Mine")), Option(true, tr("Organisation"))), selected = setOf(state.orgScope), onToggle = actions::setOrgScope)
                    }
                    val counts = FollowUpLogic.counts(state.all)
                    val loaded = state.content is Loadable.Content
                    ChoiceChips(
                        options = listOf(FollowUpStatus.Pending to tr("Pending"), FollowUpStatus.Rescheduled to tr("Rescheduled"), FollowUpStatus.Done to tr("Done"))
                            .map { (s, l) -> Option(s, if (loaded) tr("{label} ({count})", "label" to l, "count" to (counts[s] ?: 0)) else l) },
                        selected = setOf(state.status), onToggle = actions::setStatus, scrollable = true,
                    )
                }
            }
            PullRefreshBox(false, actions::refresh, Modifier.weight(1f).fillMaxWidth()) {
                val list = state.all.filter { it.status == state.status }
                when (val content = state.content) {
                    Loadable.Loading -> if (!state.online) OfflineState(onOpenTasks) else SkeletonList(4)
                    is Loadable.Failed -> if (!state.online) OfflineState(onOpenTasks) else ErrorState(content.error, onRetry = actions::retry)
                    is Loadable.Content -> ContentWidth {
                        if (list.isEmpty()) {
                            EmptyState(
                                title = if (state.status == FollowUpStatus.Done) tr("No completed follow-ups yet") else if (state.status == FollowUpStatus.Pending) tr("No pending follow-ups") else tr("No rescheduled follow-ups"),
                                body = tr("Follow-ups are created from tasks — the assistant suggests them when you say things like “check back with Priya on Monday”."),
                                icon = Lucide.AlarmClock,
                            )
                        } else {
                            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (state.status == FollowUpStatus.Done) {
                                    items(list, key = { it.id }) { FollowUpCard(it, state, actions, onOpenTask, overdue = false) }
                                } else {
                                    FollowUpLogic.group(list).forEach { (group, items) ->
                                        item(key = "g-${group.name}") {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                                                Text(group.title, style = MaterialTheme.typography.titleSmall, color = if (group == FollowUpGroup.Overdue) c.danger else c.fg)
                                                Text("${items.size}", style = MaterialTheme.typography.labelMedium, color = c.muted)
                                            }
                                        }
                                        items(items, key = { it.id }) { FollowUpCard(it, state, actions, onOpenTask, overdue = group == FollowUpGroup.Overdue) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    state.rescheduling?.let { f ->
        RescheduleDialog(
            title = tr("Reschedule follow-up"), subtitle = f.note, current = f.dueAt, busy = state.rescheduleBusy, error = state.rescheduleError,
            onConfirm = actions::reschedule, onDismiss = { actions.startReschedule(null) },
        )
    }
}

@Composable
private fun OfflineState(onOpenTasks: () -> Unit) = EmptyState(
    title = tr("Follow-ups need a connection"), body = tr("Reconnect to see and update your follow-ups. Your tasks are still available offline."), icon = Lucide.CloudOff,
    action = { TayButton(tr("Go to tasks"), onOpenTasks, variant = ButtonVariant.Secondary) },
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FollowUpCard(f: FollowUpWithTask, state: FollowUpsUiState, actions: FollowUpsActions, onOpenTask: (String) -> Unit, overdue: Boolean) {
    val c = TayTheme.colors
    TayCard(onClick = { onOpenTask(f.taskId) }) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(f.note, style = MaterialTheme.typography.titleSmall, color = if (f.status == FollowUpStatus.Done) c.muted else c.fg, textDecoration = if (f.status == FollowUpStatus.Done) TextDecoration.LineThrough else null)
            Text(listOfNotNull(f.taskNumber, f.taskTitle).joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = c.muted, maxLines = 2)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Lucide.AlarmClock, null, Modifier.size(14.dp), tint = if (overdue) c.danger else c.muted)
                    Text(Format.date(f.dueAt, true) + if (overdue) " (${Format.relative(f.dueAt)})" else "", style = MaterialTheme.typography.bodySmall, color = if (overdue) c.danger else c.muted)
                }
                TayBadge(f.urgency.label, tone = when (f.urgency) { Priority.High -> Tone.Danger; Priority.Medium -> Tone.Warning; Priority.Low -> Tone.Neutral })
                if (f.aiGenerated) TayBadge(tr("AI suggested"), tone = Tone.Brand, icon = Lucide.Sparkles)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (f.status != FollowUpStatus.Done) {
                    TayButton(tr("Done"), { actions.markDone(f) }, variant = ButtonVariant.Success, size = ButtonSize.Sm, loading = state.busyId == f.id, enabled = state.online, leadingIcon = Lucide.CircleCheck)
                    TayButton(tr("Reschedule"), { actions.startReschedule(f) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = state.online)
                }
                TayButton(tr("Open"), { onOpenTask(f.taskId) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.ArrowUpRight)
            }
        }
    }
}
