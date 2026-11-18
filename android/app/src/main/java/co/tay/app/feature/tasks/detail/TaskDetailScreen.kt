package co.tay.app.feature.tasks.detail

import android.content.ActivityNotFoundException
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.CategoryChip
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.DueLabel
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FullScreenLoader
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PriorityBadge
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.StatusBadge
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.TaskFlags
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.isCompactWidth
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.ActivityType
import co.tay.app.domain.model.Attachment
import co.tay.app.domain.model.AttachmentKind
import co.tay.app.domain.model.ExtensionRequest
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskSource
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.TaskDetail
import co.tay.app.feature.tasks.components.ActivityTimeline
import co.tay.app.feature.tasks.components.AssignDialog
import co.tay.app.feature.tasks.components.AttachmentPickers
import co.tay.app.feature.tasks.components.CompleteDialog
import co.tay.app.feature.tasks.components.ExtensionDialog
import co.tay.app.feature.tasks.components.FollowUpDialog
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.RescheduleDialog
import co.tay.app.feature.tasks.components.SnoozeDialog
import co.tay.app.feature.tasks.components.UploadItem
import co.tay.app.feature.tasks.components.UploadRows
import co.tay.app.feature.tasks.components.rememberAttachmentPickers
import co.tay.app.feature.tasks.logic.TaskPermissions
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.Camera
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.ExternalLink
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Paperclip
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Play
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Share2
import com.composables.icons.lucide.ShieldAlert
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.Upload
import com.composables.icons.lucide.UserPlus

@Composable
fun TaskDetailScreen(onBack: () -> Unit, onEdit: (String) -> Unit, vm: TaskDetailViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val lookups by vm.lookups.collectAsStateWithLifecycle()
    val attachUploads by vm.attachUploads.collectAsStateWithLifecycle()
    val proofUploads by vm.proofUploads.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(vm) {
        vm.effects.collect { e ->
            when (e) {
                DetailEffect.Close -> onBack()
                is DetailEffect.Launch -> try { context.startActivity(e.intent) } catch (_: ActivityNotFoundException) {
                    android.widget.Toast.makeText(context, "No app can open this file", android.widget.Toast.LENGTH_SHORT).show()
                }
            }
        }
    }
    val attachPickers = rememberAttachmentPickers(vm::newCameraTarget, vm::uploadAttachments)
    val proofPickers = rememberAttachmentPickers(vm::newCameraTarget, vm::addProof)
    TaskDetailContent(
        state, lookups, LocalCurrentUser.current, attachUploads, proofUploads, attachPickers, proofPickers, vm,
        onBack = onBack, onEdit = onEdit, onRemoveAttachUpload = vm::removeAttachUpload,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TaskDetailContent(
    state: TaskDetailUiState,
    lookups: Lookups,
    user: User?,
    attachUploads: List<UploadItem>,
    proofUploads: List<UploadItem>,
    attachPickers: AttachmentPickers,
    proofPickers: AttachmentPickers,
    actions: TaskDetailActions,
    onBack: () -> Unit,
    onEdit: (String) -> Unit,
    onRemoveAttachUpload: (String) -> Unit,
) {
    val detail = state.detail
    ScreenScaffold(title = detail?.task?.number ?: "Task", onBack = onBack) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            when (val c = state.content) {
                Loadable.Loading -> FullScreenLoader()
                is Loadable.Failed -> {
                    if (c.error.kind == ErrorKind.NotFound || c.error.kind == ErrorKind.Forbidden) {
                        EmptyState("Task not found", body = "It may have been deleted, or you don’t have access to it.", action = { TayButton("Back to tasks", onBack, variant = ButtonVariant.Secondary) })
                    } else ErrorState(c.error, onRetry = actions::retry)
                }
                is Loadable.Content -> PullRefreshBox(false, actions::refresh, Modifier.fillMaxSize()) {
                    DetailBody(c.data, state, lookups, user, attachUploads, attachPickers, actions, onEdit, onRemoveAttachUpload)
                }
            }
        }
    }
    if (detail != null) DetailDialogs(detail, state, lookups, user, proofUploads, proofPickers, actions)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailBody(
    detail: TaskDetail,
    state: TaskDetailUiState,
    lookups: Lookups,
    user: User?,
    attachUploads: List<UploadItem>,
    attachPickers: AttachmentPickers,
    actions: TaskDetailActions,
    onEdit: (String) -> Unit,
    onRemoveAttachUpload: (String) -> Unit,
) {
    val task = detail.task
    val c = TayTheme.colors
    val live = state.online && !detail.fromCache
    val serverActions = live && !TaskPermissions.isLocal(task)
    val done = task.status == TaskStatus.Completed
    val canManage = TaskPermissions.canManage(user, task)
    val pendingExt = TaskPermissions.hasPendingExtension(detail.extensions)
    val offlineBanner = detail.fromCache || !state.online || task.pendingSync

    val main: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            DetailsCard(task, lookups, user, state.agingThreshold)
            ActivityCard(detail, state, lookups, serverActions, actions)
        }
    }
    val side: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            FollowUpCard(task, lookups, state, serverActions, actions)
            AttachmentsCard(task, state, serverActions, attachUploads, attachPickers, actions, onRemoveAttachUpload)
            ExtensionsCard(detail.extensions, lookups)
        }
    }

    ContentWidth {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = AppDimensions.gutter, vertical = 8.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            // Header
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                task.number?.let { Text(it, style = MaterialTheme.typography.labelMedium, color = c.subtle) }
                Text(
                    task.title, style = MaterialTheme.typography.headlineSmall, color = if (done) c.muted else c.fg,
                    textDecoration = if (done) TextDecoration.LineThrough else null,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                    StatusBadge(task.status)
                    PriorityBadge(task.priority)
                    CategoryChip(lookups.category(task.categoryId))
                    if (task.escalated == true && !done) TayBadge("Escalated", tone = Tone.Danger, icon = Lucide.ShieldAlert)
                    if (pendingExt) TayBadge("Extension pending", tone = Tone.Warning, icon = Lucide.Hourglass)
                    TaskFlags(task)
                }
            }
            if (offlineBanner) {
                InfoBanner(
                    if (detail.fromCache || !state.online) "You’re offline — showing the saved copy of this task. Activity, attachments and follow-up changes need a connection."
                    else "This task has changes waiting to sync.",
                    tone = Tone.Warning, icon = Lucide.CloudOff,
                )
            }
            // Actions
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val canStatus = TaskPermissions.canChangeStatus(user, task)
                if ((task.status == TaskStatus.Pending || task.status == TaskStatus.Overdue) && canStatus) {
                    TayButton("Start", actions::start, variant = ButtonVariant.Secondary, loading = state.busy == "start", leadingIcon = Lucide.Play)
                }
                if (!done) TayButton("Mark complete", { actions.showDialog(DetailDialog.Complete) }, variant = ButtonVariant.Success, leadingIcon = Lucide.CircleCheck)
                if (done && canStatus) TayButton("Reopen", actions::reopen, variant = ButtonVariant.Secondary, loading = state.busy == "reopen", leadingIcon = Lucide.RotateCcw)
                if (!done) TayButton("Snooze / reschedule", { actions.showDialog(DetailDialog.Snooze) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.AlarmClock)
                if (TaskPermissions.canRequestExtension(user, task, detail.extensions)) {
                    TayButton("Request extension", { actions.showDialog(DetailDialog.Extension) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Hourglass)
                }
                if (canManage) TayButton("Edit", { onEdit(task.id) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Pencil)
                if (TaskPermissions.canAssign(user, task) && serverActions) {
                    TayButton("Reassign / Escalate", { actions.showDialog(DetailDialog.Assign) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.UserPlus)
                }
                if (TaskPermissions.canDelete(user, task)) TayButton("Delete", { actions.showDialog(DetailDialog.Delete) }, variant = ButtonVariant.Ghost, leadingIcon = Lucide.Trash2)
            }
            if (isCompactWidth) { main(); side() } else {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column(Modifier.weight(2f)) { main() }
                    Column(Modifier.weight(1f)) { side() }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- details

@Composable
private fun DetailItem(label: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = TayTheme.colors.subtle)
        content()
    }
}

@Composable
private fun Value(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.fg)

private fun sourceLabel(s: TaskSource) = when (s) { TaskSource.Voice -> "Voice capture"; TaskSource.Form -> "Form"; TaskSource.Bulk -> "Bulk upload"; TaskSource.Integration -> "Integration" }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailsCard(task: Task, lookups: Lookups, user: User?, agingThreshold: Int) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            CardHeader("Details")
            if (!task.description.isNullOrBlank()) Text(task.description, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            else Text("No description.", style = MaterialTheme.typography.bodyMedium, color = c.subtle, fontStyle = androidx.compose.ui.text.font.FontStyle.Italic)
            DetailItem("Due") { DueLabel(task.dueAt, task.status) }
            DetailItem("Reminder") { Value(if (task.reminderAt != null) Format.date(task.reminderAt, true) else "—") }
            task.snoozedUntil?.takeIf { (Format.parse(it)?.toInstant() ?: java.time.Instant.EPOCH).isAfter(java.time.Instant.now()) }?.let { DetailItem("Snoozed until") { Value(Format.date(it, true)) } }
            DetailItem("Created") {
                val creator = lookups.person(task.createdBy)?.name ?: if (task.createdBy == user?.id) user.name else "Unknown"
                Value("$creator · ${Format.relative(task.createdAt)}")
            }
            DetailItem("Assignees") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    task.assigneeIds.forEach { id ->
                        val p = lookups.person(id)
                        val name = p?.name ?: if (id == user?.id) user.name else "Unknown"
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Avatar(name, p?.avatarColor ?: user?.avatarColor.takeIf { id == user?.id }, size = 24.dp)
                            Text(name + if (id == user?.id) " (you)" else "", style = MaterialTheme.typography.bodyMedium, color = c.fg)
                        }
                    }
                    if (task.assigneeIds.isEmpty()) Value("—")
                }
            }
            lookups.team(task.teamId)?.let { DetailItem("Team") { Value(it.name) } }
            DetailItem("Source") { Value(sourceLabel(task.source)) }
            DetailItem("Tags") {
                if (task.tags.isEmpty()) Value("—") else FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { task.tags.forEach { TayBadge("#$it") } }
            }
            if (task.carryForwardCount > 0) {
                val aging = task.carryForwardCount >= agingThreshold
                DetailItem("Carried forward") {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (aging) Icon(Lucide.TriangleAlert, null, Modifier.size(16.dp), tint = c.warning)
                        Text("${task.carryForwardCount}×" + if (aging) " — this task is aging" else "", style = MaterialTheme.typography.bodyMedium, color = if (aging) c.warning else c.fg)
                    }
                }
            }
            if (task.status == TaskStatus.Completed) {
                DetailItem("Completed") { Value(Format.date(task.completedAt, true)) }
                task.completionNote?.takeIf { it.isNotBlank() }?.let { DetailItem("Completion note") { Value(it) } }
            }
        }
    }
}

// ---------------------------------------------------------------- activity / comments

@Composable
private fun ActivityCard(detail: TaskDetail, state: TaskDetailUiState, lookups: Lookups, serverActions: Boolean, actions: TaskDetailActions) {
    val deadlineEntries = detail.activity.filter { it.type == ActivityType.DeadlineChanged || it.type.name.startsWith("Extension") }
    val comments = detail.activity.filter { it.type == ActivityType.Comment }
    val counts = mapOf(DetailTab.Activity to detail.activity.size, DetailTab.Deadlines to deadlineEntries.size, DetailTab.Comments to comments.size)
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ChoiceChips(
                options = DetailTab.entries.map { Option(it, "${it.label} (${counts[it]})") }, selected = setOf(state.tab), onToggle = actions::selectTab, scrollable = true,
            )
            val actor: (String) -> String? = { id -> lookups.person(id)?.name }
            when {
                detail.fromCache -> Text("History is available when you’re back online.", Modifier.fillMaxWidth().padding(vertical = 24.dp), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.subtle)
                state.tab == DetailTab.Activity -> ActivityTimeline(detail.activity, actor)
                state.tab == DetailTab.Deadlines -> ActivityTimeline(deadlineEntries, actor, empty = "The deadline has not changed.")
                else -> {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayTextField(
                            state.commentText, actions::setComment, label = "Add a comment", error = state.commentError, enabled = serverActions, singleLine = false, minLines = 3,
                            placeholder = if (serverActions) "Share an update, ask a question…" else "Comments need a connection", maxLength = 4000,
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TayButton("Post comment", actions::postComment, size = ButtonSize.Sm, loading = state.commentBusy, enabled = serverActions && state.commentText.isNotBlank())
                        }
                    }
                    ActivityTimeline(comments, actor, empty = "No comments yet.")
                }
            }
        }
    }
}

// ---------------------------------------------------------------- follow-up

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FollowUpCard(task: Task, lookups: Lookups, state: TaskDetailUiState, serverActions: Boolean, actions: TaskDetailActions) {
    val c = TayTheme.colors
    val fu = task.followUp
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            CardHeader("Follow-up", subtitle = if (!serverActions) "Changes need a connection" else null)
            if (fu == null) {
                Text("No follow-up set.", style = MaterialTheme.typography.bodyMedium, color = c.subtle)
                TayButton("Add follow-up", { actions.showDialog(DetailDialog.FollowUpAdd) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = serverActions, leadingIcon = Lucide.AlarmClock)
            } else {
                val overdue = fu.status != FollowUpStatus.Done && (Format.parse(fu.dueAt)?.toInstant()?.isBefore(java.time.Instant.now()) == true)
                Text(fu.note, style = MaterialTheme.typography.bodyMedium, color = c.fg)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    TayBadge(
                        when (fu.status) { FollowUpStatus.Done -> "Done"; FollowUpStatus.Rescheduled -> "Rescheduled"; FollowUpStatus.Pending -> "Pending" },
                        tone = when (fu.status) { FollowUpStatus.Done -> Tone.Success; FollowUpStatus.Rescheduled -> Tone.Info; FollowUpStatus.Pending -> Tone.Warning },
                    )
                    TayBadge("${fu.urgency.label} urgency", tone = when (fu.urgency) { Priority.High -> Tone.Danger; Priority.Medium -> Tone.Warning; Priority.Low -> Tone.Neutral })
                    if (fu.aiGenerated) TayBadge("AI", tone = Tone.Brand, icon = Lucide.Sparkles)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Lucide.AlarmClock, null, Modifier.size(14.dp), tint = if (overdue) c.danger else c.muted)
                    Text((if (overdue) "Was due " else "Due ") + Format.date(fu.dueAt, true), style = MaterialTheme.typography.bodyMedium, color = if (overdue) c.danger else c.muted)
                }
                if (fu.status != FollowUpStatus.Done) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Mark done", actions::markFollowUpDone, variant = ButtonVariant.Success, size = ButtonSize.Sm, loading = state.busy == "followup", enabled = serverActions)
                        TayButton("Reschedule", { actions.showDialog(DetailDialog.FollowUpReschedule) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = serverActions)
                        TayButton("Edit", { actions.showDialog(DetailDialog.FollowUpEdit) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = serverActions)
                    }
                } else {
                    TayButton("Set a new follow-up", { actions.showDialog(DetailDialog.FollowUpAdd) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = serverActions)
                }
                if (fu.history.isNotEmpty()) {
                    TayDivider()
                    Text("History (${fu.history.size})", style = MaterialTheme.typography.labelMedium, color = c.subtle)
                    fu.history.reversed().forEach { h ->
                        Column {
                            val verb = when (h.status) { FollowUpStatus.Done -> "Done"; FollowUpStatus.Rescheduled -> "Rescheduled"; FollowUpStatus.Pending -> "Updated" }
                            Text(
                                verb + if (h.to != null && h.from != null && h.to != h.from) " ${Format.date(h.from, true)} → ${Format.date(h.to, true)}" else "",
                                style = MaterialTheme.typography.bodySmall, color = c.fg,
                            )
                            Text("${lookups.person(h.by)?.name ?: "Someone"} · ${Format.relative(h.at)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- attachments

@Composable
private fun AttachmentsCard(
    task: Task,
    state: TaskDetailUiState,
    serverActions: Boolean,
    uploads: List<UploadItem>,
    pickers: AttachmentPickers,
    actions: TaskDetailActions,
    onRemoveUpload: (String) -> Unit,
) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CardHeader("Attachments", subtitle = if (!serverActions) "Uploads need a connection" else null)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton("Upload", pickers.pickFiles, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = serverActions && !state.attachUploading, leadingIcon = Lucide.Upload)
                TayButton("Camera", pickers.takePhoto, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = serverActions && !state.attachUploading, leadingIcon = Lucide.Camera)
            }
            UploadRows(uploads, onRemoveUpload)
            if (task.attachments.isEmpty()) {
                Text("No attachments.", Modifier.fillMaxWidth().padding(vertical = 8.dp), style = MaterialTheme.typography.bodyMedium, color = c.subtle)
            } else {
                task.attachments.forEachIndexed { i, a ->
                    if (i > 0) TayDivider()
                    AttachmentRow(a, busy = state.attachmentBusyId == a.id, enabled = state.attachmentBusyId == null && state.online, actions = actions)
                }
            }
        }
    }
}

@Composable
private fun AttachmentRow(a: Attachment, busy: Boolean, enabled: Boolean, actions: TaskDetailActions) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Lucide.Paperclip, null, Modifier.size(18.dp), tint = if (a.kind == AttachmentKind.Proof) c.success else c.subtle)
            Column(Modifier.weight(1f)) {
                Text(a.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text("${Format.bytes(a.size)} · ${Format.relative(a.uploadedAt)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            TayBadge(when (a.kind) { AttachmentKind.Proof -> "Proof"; AttachmentKind.Voice -> "Voice"; AttachmentKind.Attachment -> "File" }, tone = if (a.kind == AttachmentKind.Proof) Tone.Success else Tone.Neutral)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
            if (busy) Text("Downloading…", style = MaterialTheme.typography.bodySmall, color = c.subtle, modifier = Modifier.padding(end = 8.dp))
            if (a.url.isNotEmpty()) {
                TayIconButton(Lucide.ExternalLink, "Open ${a.name}", { actions.openAttachment(a, share = false) }, enabled = enabled)
                TayIconButton(Lucide.Share2, "Share ${a.name}", { actions.openAttachment(a, share = true) }, enabled = enabled)
            } else Text("File unavailable", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = c.brand, trackColor = c.surface3)
    }
}

// ---------------------------------------------------------------- extensions

@Composable
private fun ExtensionsCard(extensions: List<ExtensionRequest>, lookups: Lookups) {
    if (extensions.isEmpty()) return
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            CardHeader("Extension requests")
            extensions.forEachIndexed { i, e ->
                if (i > 0) TayDivider()
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        ExtensionStatusBadge(e.status)
                        Text("Requested ${Format.relative(e.createdAt)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    }
                    Text("${Format.date(e.currentDueAt, true)} → ${Format.date(e.requestedDueAt, true)}", style = MaterialTheme.typography.bodyMedium, color = c.fg)
                    Text("“${e.reason}”", style = MaterialTheme.typography.bodyMedium, color = c.fg)
                    Text("by ${lookups.person(e.requestedBy)?.name ?: "Unknown"}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    if (e.decidedAt != null) {
                        Text(
                            "${if (e.status == ExtensionStatus.Approved) "Approved" else "Rejected"} by ${lookups.person(e.decidedBy)?.name ?: "manager"} ${Format.relative(e.decidedAt)}" +
                                (e.decisionNote?.let { "\n“$it”" } ?: ""),
                            style = MaterialTheme.typography.bodySmall, color = c.muted,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun ExtensionStatusBadge(status: ExtensionStatus) = TayBadge(
    when (status) { ExtensionStatus.Pending -> "Pending"; ExtensionStatus.Approved -> "Approved"; ExtensionStatus.Rejected -> "Rejected" },
    tone = when (status) { ExtensionStatus.Pending -> Tone.Warning; ExtensionStatus.Approved -> Tone.Success; ExtensionStatus.Rejected -> Tone.Danger },
)

// ---------------------------------------------------------------- dialogs

@Composable
private fun DetailDialogs(
    detail: TaskDetail,
    state: TaskDetailUiState,
    lookups: Lookups,
    user: User?,
    proofUploads: List<UploadItem>,
    proofPickers: AttachmentPickers,
    actions: TaskDetailActions,
) {
    val task = detail.task
    val fu = task.followUp
    when (state.dialog) {
        DetailDialog.None -> Unit
        DetailDialog.Complete -> CompleteDialog(task, proofUploads, state.online, proofPickers, state.dialogBusy, actions::removeProof, actions::complete, actions::dismissDialog)
        DetailDialog.Snooze -> SnoozeDialog(task, TaskPermissions.canMoveDeadline(user, task), state.dialogBusy, state.dialogError, actions::snooze, actions::dismissDialog)
        DetailDialog.Extension -> ExtensionDialog(task, state.dialogBusy, state.dialogFields, actions::requestExtension, actions::dismissDialog)
        DetailDialog.Assign -> AssignDialog(task, lookups.people, lookups.teams, state.dialogBusy, state.dialogError, actions::assign, actions::dismissDialog)
        DetailDialog.Delete -> ConfirmDialog(
            title = "Delete this task?", message = "“${task.title}” will be removed for everyone it is shared with. This cannot be undone.",
            confirmLabel = "Delete task", onConfirm = actions::delete, onDismiss = actions::dismissDialog, destructive = true, loading = state.dialogBusy,
        )
        DetailDialog.FollowUpAdd -> FollowUpDialog(null, null, null, state.dialogBusy, state.dialogFields, actions::saveFollowUp, actions::dismissDialog)
        DetailDialog.FollowUpEdit -> FollowUpDialog(fu?.note, fu?.dueAt, fu?.urgency, state.dialogBusy, state.dialogFields, actions::saveFollowUp, actions::dismissDialog)
        DetailDialog.FollowUpReschedule -> RescheduleDialog(
            title = "Reschedule follow-up", subtitle = fu?.note, current = fu?.dueAt, busy = state.dialogBusy, error = state.dialogError,
            onConfirm = actions::rescheduleFollowUp, onDismiss = actions::dismissDialog,
        )
    }
}
