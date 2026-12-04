package co.tay.app.feature.tasks.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.AssignTaskRequest
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.Team
import co.tay.app.feature.tasks.logic.DialogLogic
import com.composables.icons.lucide.Camera
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Upload
import java.time.LocalDateTime
import co.tay.app.core.i18n.tr

// Stateless-from-the-outside dialogs: each keeps its own field state, validates with DialogLogic, and reports the result
// through one callback. The caller owns busy / server error state.

@Composable
fun SnoozeDialog(
    task: Task,
    canMoveDeadline: Boolean,
    busy: Boolean,
    error: String?,
    onConfirm: (target: String, until: LocalDateTime, reason: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var target by rememberSaveable { mutableStateOf("reminder") }
    var until by rememberSaveable { mutableStateOf<LocalDateTime?>(DialogLogic.tomorrowNineAm()) }
    var reason by rememberSaveable { mutableStateOf("") }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    val presets = remember { DialogLogic.snoozePresets() }
    TayDialog(
        title = tr("Snooze or reschedule"), onDismiss = onDismiss, confirmLabel = if (target == "deadline") tr("Reschedule") else tr("Snooze"), loading = busy,
        onConfirm = {
            localError = DialogLogic.validateFuture(until)
            if (localError == null) onConfirm(target, until!!, reason)
        },
    ) {
        Text(task.title, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted, maxLines = 2)
        if (canMoveDeadline) {
            ChoiceChips(
                options = listOf(Option("reminder", tr("Reminder")), Option("deadline", tr("Deadline"))),
                selected = setOf(target), onToggle = { target = it },
            )
        } else {
            InfoBanner(tr("The deadline is set by your manager. You can snooze the reminder here, or request an extension to move the deadline."))
        }
        ChoiceChips(options = presets.mapIndexed { i, p -> Option(i, p.label) }, selected = emptySet(), onToggle = { until = presets[it].at; localError = null })
        DateTimeField(until, { until = it; localError = null }, label = tr("Until"), error = localError ?: error, clearable = false)
        if (target == "deadline" && task.dueAt != null) {
            Text(tr("Current deadline: {date}. The change is recorded in the deadline history.", "date" to Format.date(task.dueAt, true)), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
        }
        TayTextField(reason, { reason = it }, label = tr("Reason (optional)"), placeholder = tr("e.g. Waiting on inputs from finance"), singleLine = false, minLines = 2)
    }
}

@Composable
fun ExtensionDialog(
    task: Task,
    busy: Boolean,
    errors: Map<String, String>,
    onConfirm: (requested: LocalDateTime, reason: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var date by rememberSaveable { mutableStateOf<LocalDateTime?>(DialogLogic.defaultExtensionDate(task.dueAt)) }
    var reason by rememberSaveable { mutableStateOf("") }
    var local by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    val shown = local + errors
    TayDialog(
        title = tr("Request more time"), onDismiss = onDismiss, confirmLabel = tr("Send request"), loading = busy,
        onConfirm = {
            local = DialogLogic.validateExtension(task.dueAt, date, reason)
            if (local.isEmpty()) onConfirm(date!!, reason)
        },
    ) {
        Text(tr("Your request is routed to your manager or admin for approval."), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
        Text(tr("Current deadline: {date}", "date" to Format.date(task.dueAt, true)), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.fg)
        DateTimeField(date, { date = it }, label = tr("New deadline requested"), required = true, error = shown["requestedDueAt"], clearable = false)
        TayTextField(reason, { reason = it }, label = tr("Reason"), required = true, error = shown["reason"], singleLine = false, minLines = 3, placeholder = tr("Explain what is blocking you and what the extra time is for"))
    }
}

@Composable
fun CompleteDialog(
    task: Task,
    uploads: List<UploadItem>,
    online: Boolean,
    pickers: AttachmentPickers,
    busy: Boolean,
    onRemoveUpload: (String) -> Unit,
    onConfirm: (note: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var note by rememberSaveable { mutableStateOf("") }
    val uploading = uploads.any { it.status == UploadStatus.Uploading }
    TayDialog(title = tr("Mark as complete"), onDismiss = onDismiss, confirmLabel = tr("Complete task"), loading = busy, confirmEnabled = !uploading, onConfirm = { onConfirm(note) }) {
        Text(task.title, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted, maxLines = 2)
        TayTextField(note, { note = it }, label = tr("Completion notes (optional)"), placeholder = tr("What was done, links, references…"), singleLine = false, minLines = 3)
        FieldFrame(tr("Proof / attachments (optional)"), hint = if (online) tr("Images, PDFs or documents up to 20 MB.") else tr("File uploads need a connection.")) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Choose file"), pickers.pickFiles, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = online, leadingIcon = Lucide.Upload)
                TayButton(tr("Take photo"), pickers.takePhoto, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = online, leadingIcon = Lucide.Camera)
            }
        }
        UploadRows(uploads, onRemoveUpload, showDone = true)
    }
}

@Composable
fun AssignDialog(
    task: Task,
    people: List<DirectoryEntry>,
    teams: List<Team>,
    busy: Boolean,
    error: String?,
    onConfirm: (AssignTaskRequest) -> Unit,
    onDismiss: () -> Unit,
) {
    var escalate by rememberSaveable { mutableStateOf(false) }
    var ids by rememberSaveable { mutableStateOf<List<String>>(ArrayList(task.assigneeIds)) }
    var teamId by rememberSaveable { mutableStateOf(task.teamId) }
    var note by rememberSaveable { mutableStateOf("") }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    val options = remember(people, ids) { people.filter { it.active || it.id in ids }.map { Option(it.id, it.name, hint = it.email.ifBlank { null }) } }
    TayDialog(
        title = if (escalate) tr("Escalate task") else tr("Reassign task"), onDismiss = onDismiss, confirmLabel = if (escalate) tr("Escalate") else tr("Reassign"), loading = busy,
        onConfirm = {
            localError = DialogLogic.validateAssign(ids, escalate, note)
            if (localError == null) onConfirm(AssignTaskRequest(ids, teamId, if (escalate) "escalate" else "reassign", note.trim().ifEmpty { null }))
        },
    ) {
        Text(task.title, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted, maxLines = 2)
        ChoiceChips(options = listOf(Option(false, tr("Reassign")), Option(true, tr("Escalate"))), selected = setOf(escalate), onToggle = { escalate = it })
        if (escalate) InfoBanner(tr("Escalation flags the task and notifies the people you pick (usually a manager or senior colleague)."), tone = Tone.Warning)
        if (teams.isNotEmpty()) {
            TayDropdown(
                options = teams.map { Option(it.id, "${it.name} (${it.memberIds.size})") }, selected = teamId,
                onSelected = { id -> teamId = id; teams.firstOrNull { it.id == id }?.let { t -> ids = (ids + t.memberIds).distinct() } },
                label = tr("Team (optional)"), placeholder = tr("No team"), hint = tr("Picking a team adds its members."),
            )
        }
        TayPickerField(options, ids.toSet(), { ids = it.toList(); localError = null }, label = tr("People"), placeholder = tr("Choose people"), sheetTitle = tr("People"), error = localError ?: error)
        TayTextField(note, { note = it }, label = if (escalate) tr("Reason for escalation") else tr("Note (optional)"), required = escalate, singleLine = false, minLines = 2)
    }
}

/** Create or edit a follow-up (note, when, urgency). [initial] non-null = edit. */
@Composable
fun FollowUpDialog(
    initialNote: String?,
    initialDue: String?,
    initialUrgency: Priority?,
    busy: Boolean,
    errors: Map<String, String>,
    onConfirm: (note: String, due: LocalDateTime, urgency: Priority) -> Unit,
    onDismiss: () -> Unit,
) {
    val isEdit = initialNote != null
    var note by rememberSaveable { mutableStateOf(initialNote.orEmpty()) }
    var due by rememberSaveable { mutableStateOf<LocalDateTime?>(Format.toLocalDateTime(initialDue) ?: DialogLogic.tomorrowNineAm()) }
    var urgency by rememberSaveable { mutableStateOf(initialUrgency ?: Priority.Medium) }
    var local by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    val shown = local + errors
    TayDialog(
        title = if (isEdit) tr("Edit follow-up") else tr("Add follow-up"), onDismiss = onDismiss, confirmLabel = tr("Save"), loading = busy,
        onConfirm = {
            local = DialogLogic.validateFollowUp(note, due)
            if (local.isEmpty()) onConfirm(note, due!!, urgency)
        },
    ) {
        TayTextField(note, { note = it }, label = tr("What to follow up on"), required = true, error = shown["note"], singleLine = false, minLines = 2, placeholder = tr("e.g. Check whether finance approved the budget"))
        DateTimeField(due, { due = it }, label = tr("When"), required = true, error = shown["dueAt"], clearable = false)
        FieldFrame(tr("Urgency")) { ChoiceChips(options = Priority.entries.map { Option(it, it.label) }, selected = setOf(urgency), onToggle = { urgency = it }) }
    }
}

/** Reschedule a follow-up's due time, or a task's deadline: one date-time with an optional reason. */
@Composable
fun RescheduleDialog(
    title: String,
    subtitle: String?,
    current: String?,
    busy: Boolean,
    error: String?,
    confirmLabel: String = tr("Reschedule"),
    requireFuture: Boolean = true,
    onConfirm: (LocalDateTime) -> Unit,
    onDismiss: () -> Unit,
) {
    val initial = remember(current) { Format.toLocalDateTime(current)?.takeIf { it.isAfter(LocalDateTime.now()) } ?: DialogLogic.tomorrowNineAm() }
    var value by rememberSaveable { mutableStateOf<LocalDateTime?>(initial) }
    var localError by rememberSaveable { mutableStateOf<String?>(null) }
    TayDialog(
        title = title, onDismiss = onDismiss, confirmLabel = confirmLabel, loading = busy,
        onConfirm = {
            localError = if (requireFuture) DialogLogic.validateFuture(value) else if (value == null) tr("Pick a date and time") else null
            if (localError == null) onConfirm(value!!)
        },
    ) {
        subtitle?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted, maxLines = 3) }
        DateTimeField(value, { value = it; localError = null }, label = tr("New time"), error = localError ?: error, clearable = false)
        if (current != null) Text(tr("Currently {date}", "date" to Format.date(current, true)), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
    }
}
