package co.tay.app.feature.sync

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.sync.OutboxItem
import co.tay.app.core.sync.OutboxState
import co.tay.app.core.utilities.Format
import co.tay.app.feature.capture.CaptureSource
import co.tay.app.feature.capture.reviewSummary
import com.composables.icons.lucide.Cloud
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.GitMerge
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.RefreshCw
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Server
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.UserRound
import java.time.Instant
import co.tay.app.core.i18n.tr

@Composable
fun SyncScreen(onOpenReview: () -> Unit, vm: SyncViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.events.collect { if (it == SyncEvent.OpenReview) onOpenReview() } }
    SyncContent(state, vm)
    state.confirm?.let { c ->
        ConfirmDialog(
            title = if (c is SyncConfirm.DeleteDraft) tr("Delete this capture?") else tr("Discard this change?"),
            message = when (c) {
                is SyncConfirm.DiscardOutbox -> tr("“{label}” will be removed from the queue and never sent to the server.", "label" to c.label)
                is SyncConfirm.DeleteDraft -> tr("The captured transcript will be deleted from this device.")
            },
            confirmLabel = if (c is SyncConfirm.DeleteDraft) tr("Delete") else tr("Discard"), destructive = true,
            onConfirm = vm::confirm, onDismiss = vm::dismissConfirm,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SyncContent(state: SyncUiState, vm: SyncViewModel) {
    val c = TayTheme.colors
    ScreenScaffold(tr("Sync Center")) { padding ->
        ContentWidth {
            LazyColumn(
                Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(AppDimensions.gutter, padding.calculateTopPadding() + 4.dp, AppDimensions.gutter, padding.calculateBottomPadding() + 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item { Text(tr("Changes made offline wait here until they reach the server."), style = MaterialTheme.typography.bodyMedium, color = c.muted) }
                item { StatusCard(state, vm) }
                if (state.conflicts.isNotEmpty()) item { ConflictsCard(state, vm) }
                item { OutboxCard(state, vm) }
                item { DraftsCard(state, vm) }
                item { PolicyCard() }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatusCard(state: SyncUiState, vm: SyncViewModel) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            // With large text the status and the button no longer fit side by side (the word "Online" broke in two): stack them.
            val stacked = androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.3f
            val statusRow: @Composable (Modifier) -> Unit = { m ->
                Row(m.semantics { liveRegion = LiveRegionMode.Polite }, horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (state.online) Lucide.Cloud else Lucide.CloudOff, null, Modifier.size(40.dp).clip(AppShapes.card).background(if (state.online) c.successSoft else c.warningSoft).padding(9.dp), tint = if (state.online) c.success else c.warning)
                    Column {
                        Text(
                            if (state.online) (if (state.flushing) tr("Online · Syncing…") else tr("Online")) else (if (state.flushing) tr("Offline · Syncing…") else tr("Offline")),
                            style = MaterialTheme.typography.titleSmall, color = c.fg,
                        )
                        Text(
                            state.lastSyncAtMillis?.let { tr("Last synced {relative}", "relative" to Format.relative(Instant.ofEpochMilli(it).toString())) } ?: tr("Not synced this session"),
                            style = MaterialTheme.typography.bodySmall, color = c.subtle,
                        )
                    }
                }
            }
            val syncButton: @Composable () -> Unit = {
                TayButton(tr("Sync now"), vm::syncNow, enabled = state.online, loading = state.flushing, leadingIcon = Lucide.RefreshCw)
            }
            if (stacked) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { statusRow(Modifier.fillMaxWidth()); syncButton() }
            else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) { statusRow(Modifier.weight(1f)); syncButton() }
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                StatTile(tr("Queued"), "${state.queue.size}", Modifier.weight(1f).widthIn(min = 120.dp))
                StatTile(tr("Conflicts"), "${state.conflicts.size}", Modifier.weight(1f).widthIn(min = 120.dp), tone = if (state.conflicts.isNotEmpty()) Tone.Warning else Tone.Neutral)
                StatTile(tr("Awaiting AI"), "${state.awaiting.size}", Modifier.weight(1f).widthIn(min = 120.dp))
                StatTile(tr("To review"), "${state.ready.size}", Modifier.weight(1f).widthIn(min = 120.dp), tone = if (state.ready.isNotEmpty()) Tone.Brand else Tone.Neutral)
            }
            TayDivider()
            TaySwitchRow(
                state.simulatedOffline, vm::setSimulatedOffline, tr("Simulate offline (testing)"),
                description = tr("Queue changes locally as if the network were down."),
            )
        }
    }
}

@Composable
private fun ConflictsCard(state: SyncUiState, vm: SyncViewModel) {
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("Conflicts ({size})", "size" to state.conflicts.size), Modifier.padding(16.dp), subtitle = tr("The task changed on the server after you edited it offline. Choose which version wins."))
            state.conflicts.forEachIndexed { i, item ->
                if (i > 0) TayDivider()
                val server = item.serverCopy
                val rows = ConflictDiff.rows(item.op, server)
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Lucide.TriangleAlert, null, Modifier.size(16.dp), tint = c.warning)
                        Text(item.label, style = MaterialTheme.typography.labelLarge, color = c.fg, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(Format.relative(item.createdAt), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    }
                    DiffSection(tr("Your change"), Lucide.UserRound, c.brandSoftOpaque) {
                        if (rows.isEmpty()) Text(tr("No field details available."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        rows.forEach { r ->
                            DiffLine(r.label, r.mine, highlight = r.differs && server != null)
                            if (server != null && r.differs && r.key != "delete") Text(tr("Server has: {server}", "server" to r.server), style = MaterialTheme.typography.bodySmall, color = c.subtle, modifier = Modifier.padding(start = 4.dp, bottom = 4.dp))
                        }
                    }
                    DiffSection(tr("Current on server"), Lucide.Server, c.surface2) {
                        if (server == null) Text(tr("Server copy unavailable."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        else ConflictDiff.serverFacts(server).forEach { (k, v) -> DiffLine(k, v, highlight = false) }
                    }
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(tr("Use server version"), { vm.resolve(item.seq, false) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = state.busySeq != item.seq, leadingIcon = Lucide.Server)
                        TayButton(tr("Keep my change"), { vm.resolve(item.seq, true) }, size = ButtonSize.Sm, loading = state.busySeq == item.seq, enabled = state.online, leadingIcon = Lucide.GitMerge)
                    }
                }
            }
        }
    }
}

@Composable
private fun DiffSection(title: String, icon: androidx.compose.ui.graphics.vector.ImageVector, bg: androidx.compose.ui.graphics.Color, content: @Composable () -> Unit) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth().clip(AppShapes.control).background(bg).border(1.dp, c.border, AppShapes.control).padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, Modifier.size(16.dp), tint = c.fg)
            Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg)
        }
        content()
    }
}

@Composable
private fun DiffLine(label: String, value: String, highlight: Boolean) {
    val c = TayTheme.colors
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, Modifier.widthIn(min = 72.dp, max = 112.dp), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        Text(value, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = if (highlight) c.warning else c.fg, fontWeight = if (highlight) FontWeight.SemiBold else null)
        if (highlight) Text(tr("changed"), style = MaterialTheme.typography.labelSmall, color = c.warning)
    }
}

@Composable
private fun OutboxCard(state: SyncUiState, vm: SyncViewModel) {
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("Outbox"), Modifier.padding(16.dp), subtitle = tr("Processed in order, oldest first."))
            if (state.queue.isEmpty()) EmptyState(tr("Everything is synced"), icon = Lucide.CircleCheck, body = tr("Changes you make offline will appear here until they reach the server."))
            state.queue.forEachIndexed { i, item ->
                if (i > 0) TayDivider()
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(item.label, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        TayBadge(
                            when (item.state) { OutboxState.Queued -> tr("Queued"); OutboxState.Syncing -> tr("Syncing"); OutboxState.Failed -> tr("Failed"); OutboxState.Conflict -> tr("Conflict") },
                            tone = when (item.state) { OutboxState.Queued -> Tone.Neutral; OutboxState.Syncing -> Tone.Info; OutboxState.Failed -> Tone.Danger; OutboxState.Conflict -> Tone.Warning },
                        )
                    }
                    Text(tr("{relative} · {count, plural, one {# attempt} other {# attempts}}", "relative" to Format.relative(item.createdAt), "count" to item.attempts), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    item.lastError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.danger) }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(tr("Retry"), { vm.retry(item) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = state.online && !state.flushing && item.state != OutboxState.Syncing, leadingIcon = Lucide.RotateCcw)
                        TayButton(tr("Discard"), { vm.askDiscard(item) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = item.state != OutboxState.Syncing, leadingIcon = Lucide.Trash2)
                    }
                }
            }
        }
    }
}

@Composable
private fun DraftsCard(state: SyncUiState, vm: SyncViewModel) {
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("Voice & text captures"), Modifier.padding(16.dp), subtitle = tr("AI output is never saved without your review."))
            if (state.drafts.isEmpty()) EmptyState(tr("No pending captures"), icon = Lucide.Mic, body = tr("Captures made offline are extracted when you reconnect, then wait here for review."))
            state.orderedDrafts.forEachIndexed { i, d ->
                if (i > 0) TayDivider()
                Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("“${d.transcript}”", style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                        Text(if (d.source == CaptureSource.Voice) tr("Voice · {relative}", "relative" to Format.relative(d.createdAt)) else tr("Text · {relative}", "relative" to Format.relative(d.createdAt)), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        when {
                            d.awaiting -> TayBadge(tr("Will process when online"))
                            d.readyForReview -> TayBadge(tr("{reviewSummary} ready for review", "reviewSummary" to reviewSummary(d.tasks, d.expenses)), tone = Tone.Brand)
                            d.failed -> TayBadge(tr("Failed"), tone = Tone.Danger)
                        }
                    }
                    if (d.failed && d.error != null) Text(d.error, style = MaterialTheme.typography.bodySmall, color = c.danger)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (d.readyForReview) TayButton(tr("Review"), { vm.review(d.id) }, size = ButtonSize.Sm)
                        if (d.failed) TayButton(tr("Delete"), { vm.askDeleteDraft(d.id) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2)
                    }
                }
            }
        }
    }
}

@Composable
private fun PolicyCard() {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Lucide.ShieldCheck, null, Modifier.size(16.dp), tint = c.info)
                Text(tr("How conflicts are handled"), style = MaterialTheme.typography.titleSmall, color = c.fg)
            }
            listOf(
                tr("New tasks carry a client id, so retrying a create never makes a duplicate."),
                tr("Edits include the version you started from; the server rejects them if the task has changed since."),
                tr("Conflicts are never overwritten silently. You choose which version wins."),
            ).forEach {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Lucide.Info, null, Modifier.size(16.dp).padding(top = 2.dp), tint = c.subtle)
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = c.muted)
                }
            }
        }
    }
}
