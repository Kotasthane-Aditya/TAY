package co.tay.app.feature.admin.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.PriorityBadge
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatusBadge
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.ExtensionStatus
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.X

@Composable
fun ExtensionApprovalsScreen(onOpenTask: (String) -> Unit, vm: ExtensionApprovalsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    ExtensionApprovalsContent(state, people, vm, onOpenTask)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ExtensionApprovalsContent(state: ExtensionsState, people: List<DirectoryEntry>, vm: ExtensionApprovalsViewModel, onOpenTask: (String) -> Unit) {
    val c = TayTheme.colors
    ScreenScaffold(title = "Extension approvals") { padding ->
        PullRefreshBox(state.refreshing, { vm.load(true) }, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                when {
                    state.error != null && state.items == null -> ErrorState(state.error, onRetry = { vm.load() })
                    state.items == null -> Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { repeat(3) { Skeleton(Modifier.fillMaxWidth(), 160.dp) } }
                    else -> LazyVerticalGrid(
                        GridCells.Adaptive(340.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Text("Review requests from employees for more time on their tasks", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                        }
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                co.tay.app.core.designsystem.components.ChoiceChips(
                                    listOf(ExtensionStatus.Pending to "Pending", ExtensionStatus.Approved to "Approved", ExtensionStatus.Rejected to "Rejected")
                                        .map { (s, l) -> co.tay.app.core.designsystem.components.Option(s, "$l (${state.count(s)})") },
                                    setOf(state.tab), { vm.setTab(it) },
                                )
                            }
                        }
                        if (state.visible.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                            TayCard {
                                EmptyState(
                                    if (state.tab == ExtensionStatus.Pending) "No pending requests" else "No ${state.tab.name.lowercase()} requests",
                                    body = if (state.tab == ExtensionStatus.Pending) "You are all caught up." else null, icon = Lucide.Hourglass,
                                )
                            }
                        }
                        items(state.visible, key = { it.id }) { e ->
                            val requester = people.firstOrNull { it.id == e.requestedBy }
                            RequestCard(
                                e, requester?.avatarColor, people.firstOrNull { it.id == e.decidedBy }?.name, onOpenTask,
                                onApprove = { vm.startDecision(e, true) }, onReject = { vm.startDecision(e, false) },
                            )
                        }
                    }
                }
            }
        }
    }
    state.decision?.let { d -> DecisionDialog(d, vm) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RequestCard(e: ExtensionWithTask, requesterColor: String?, deciderName: String?, onOpenTask: (String) -> Unit, onApprove: () -> Unit, onReject: () -> Unit) {
    val c = TayTheme.colors
    val days = ExtensionRules.extraDays(e.currentDueAt, e.requestedDueAt)
    val task = e.task
    TayCard(onClick = task?.let { { onOpenTask(it.id) } }) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (task != null) {
                task.number?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = c.subtle) }
                Text(task.title, style = MaterialTheme.typography.titleSmall, color = c.fg)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { PriorityBadge(task.priority); StatusBadge(task.status) }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Avatar(e.requesterName, requesterColor, size = 28.dp)
                Column {
                    Text(e.requesterName, style = MaterialTheme.typography.labelLarge, color = c.fg)
                    Text("requested ${Format.relative(e.createdAt)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
            FlowRow(
                Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(if (e.currentDueAt != null) Format.date(e.currentDueAt, true) else "No deadline", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                androidx.compose.material3.Icon(Lucide.ArrowRight, "to", Modifier.padding(0.dp), tint = c.subtle)
                Text(Format.date(e.requestedDueAt, true), style = MaterialTheme.typography.titleSmall, color = c.fg)
                if (days != null && days > 0) TayBadge("+$days day${if (days == 1L) "" else "s"}", tone = Tone.Warning)
            }
            Text("“${e.reason}”", style = MaterialTheme.typography.bodyMedium, fontStyle = FontStyle.Italic, color = c.muted)
            if (e.status != ExtensionStatus.Pending) {
                val ok = e.status == ExtensionStatus.Approved
                Column(Modifier.fillMaxWidth().padding(top = 2.dp)) {
                    TayBadge("${if (ok) "Approved" else "Rejected"} by ${deciderName ?: "an approver"} · ${Format.date(e.decidedAt, true)}", tone = if (ok) Tone.Success else Tone.Danger)
                    e.decisionNote?.takeIf { it.isNotBlank() }?.let { Text(it, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.bodyMedium, color = c.fg) }
                }
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                    TayButton("Reject", onReject, variant = ButtonVariant.Outline, size = ButtonSize.Sm, leadingIcon = Lucide.X)
                    TayButton("Approve", onApprove, variant = ButtonVariant.Success, size = ButtonSize.Sm, leadingIcon = Lucide.Check)
                }
            }
        }
    }
}

@Composable
private fun DecisionDialog(d: ExtensionDecision, vm: ExtensionApprovalsViewModel) {
    val c = TayTheme.colors
    TayDialog(
        title = if (d.approve) "Approve extension" else "Reject extension", onDismiss = vm::dismissDecision,
        confirmLabel = if (d.approve) "Approve" else "Reject", onConfirm = vm::submitDecision, loading = d.busy,
    ) {
        Text("${d.ext.task?.number?.let { "$it · " }.orEmpty()}${d.ext.task?.title.orEmpty()}", style = MaterialTheme.typography.bodyMedium, color = c.muted)
        if (d.approve) {
            DateTimeField(
                d.date, { v -> vm.editDecision { it.copy(date = v) } }, label = "New deadline", error = d.errors["approvedDueAt"], clearable = false,
                hint = "Requested: ${Format.date(d.ext.requestedDueAt, true)}. You can approve a different date.",
            )
        } else Text("The current deadline stays in place. The requester sees your note.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
        TayTextField(
            d.note, { v -> vm.editDecision { it.copy(note = v) } }, label = if (d.approve) "Note (optional)" else "Reason for rejection", required = !d.approve,
            error = d.errors["note"], singleLine = false, minLines = 2, maxLines = 5,
        )
    }
}
