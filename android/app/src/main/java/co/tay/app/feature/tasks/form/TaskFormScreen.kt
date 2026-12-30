package co.tay.app.feature.tasks.form

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Ids
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.FullScreenLoader
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SegmentedControl
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.notify.rememberNotificationPermissionRequester
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import co.tay.app.feature.tasks.components.AttachmentPickers
import co.tay.app.feature.tasks.components.Lookups
import co.tay.app.feature.tasks.components.UploadItem
import co.tay.app.feature.tasks.components.UploadRows
import co.tay.app.feature.tasks.components.UploadStatus
import co.tay.app.feature.tasks.components.rememberAttachmentPickers
import co.tay.app.feature.tasks.logic.TaskFormLogic
import co.tay.app.feature.capture.rememberVoiceCapture
import co.tay.app.feature.tasks.voice.TaskVoiceCard
import co.tay.app.feature.tasks.voice.TaskVoiceEvent
import co.tay.app.feature.tasks.voice.TaskVoiceViewModel
import co.tay.app.feature.tasks.logic.TaskFormState
import com.composables.icons.lucide.Camera
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Paperclip
import com.composables.icons.lucide.RefreshCw
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.Upload
import co.tay.app.core.i18n.tr

@Composable
fun TaskFormScreen(
    onBack: () -> Unit,
    onSaved: (taskId: String?, created: Boolean) -> Unit,
    onVoice: () -> Unit,
    /** Smart capture found more than one task, or an expense, income or date: open the capture review screen. */
    onReview: () -> Unit = {},
    vm: TaskFormViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val lookups by vm.lookups.collectAsStateWithLifecycle()
    val uploads by vm.uploads.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.effects.collect { if (it is FormEffect.Saved) onSaved(it.taskId, it.created) } }
    val pickers = rememberAttachmentPickers(vm::newCameraTarget, vm::addFiles)
    val rows = remember(state.polish, lookups) { state.polish?.let { vm.polishRows(it, lookups) }.orEmpty() }
    TaskFormContent(
        state, lookups, uploads, pickers, rows, vm, onBack, onVoice,
        voiceCard = if (state.editing) null else ({ NewTaskVoiceCard(vm, state.showAssign, state.resetTick, onReview) }),
    )
}

/**
 * The smart capture card of New task (same card as Assign tasks and the Accounts quick-add): it takes a task, an expense or income,
 * or a birthday or anniversary, in any language. Exactly one task fills the title, deadline, priority, category and follow-up
 * below, as before; anything else (an expense, income, a date, or several items) opens the capture review screen, and a sentence
 * the assistant could not file gets a friendly message. For people who may pick assignees it also matches the names in the
 * sentence; for everyone else the task stays their own. Nothing is saved until the user presses Create task (or Save on the review).
 */
@Composable
private fun NewTaskVoiceCard(actions: TaskFormActions, canAssign: Boolean, resetTick: Int, onReview: () -> Unit, voiceVm: TaskVoiceViewModel = hiltViewModel()) {
    val voiceActions = rememberVoiceCapture(voiceVm.voice)
    val assign by androidx.compose.runtime.rememberUpdatedState(canAssign)
    val openReview by androidx.compose.runtime.rememberUpdatedState(onReview)
    LaunchedEffect(voiceVm) {
        voiceVm.events.collect { e ->
            when (e) {
                is TaskVoiceEvent.Fill -> actions.edit { f -> TaskFormLogic.applyFill(f, e.fill, assign) }
                TaskVoiceEvent.OpenReview -> openReview()
            }
        }
    }
    // "Save & add another" starts a new task: the old sentence and its summary go too.
    LaunchedEffect(resetTick) { if (resetTick > 0) voiceVm.clear() }
    TaskVoiceCard(
        voiceVm, voiceActions, onFill = { voiceVm.fill(matchPeople = assign, smart = true) },
        placeholder = tr("e.g. Call the bank tomorrow, spent 450 on a cab, or Priya's birthday is 12 March"),
        fieldDescription = tr("Describe a task, an expense or income, or a birthday or anniversary"), micDescription = tr("Dictate a task, an expense or income, or a date"),
        idleHint = tr("Type or say a task, an expense or income, or a birthday or anniversary, in any language. You check everything before it is saved."),
        offlineHint = tr("You're offline. Built-in rules will read it as a task; review the form before creating it."),
        reviewHint = tr("Review the form below, then press Create task."), assigneeHints = canAssign, warnNoAssignee = false,
        fillLabel = tr("Capture"),
    )
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
fun TaskFormContent(
    state: TaskFormUiState,
    lookups: Lookups,
    uploads: List<UploadItem>,
    pickers: AttachmentPickers,
    polishRows: List<co.tay.app.feature.tasks.logic.PolishRow>,
    actions: TaskFormActions,
    onBack: () -> Unit,
    onVoice: () -> Unit,
    /** The AI voice box shown above the form on New task (null while editing). */
    voiceCard: (@Composable () -> Unit)? = null,
) {
    val c = TayTheme.colors
    val form = state.form
    val editing = state.editing
    val task = state.task
    val scroll = rememberScrollState()
    val titleFocus = remember { FocusRequester() }
    val requestNotifications = rememberNotificationPermissionRequester()
    val requesters = remember { mapOf("title" to BringIntoViewRequester(), "changeReason" to BringIntoViewRequester(), "followUpDueAt" to BringIntoViewRequester()) }
    LaunchedEffect(state.errorTick) {
        if (state.errorTick > 0) listOf("title", "changeReason", "followUpDueAt").firstOrNull { it in state.errors }?.let { requesters[it]?.bringIntoView() }
    }
    LaunchedEffect(state.resetTick) { if (state.resetTick > 0) { scroll.animateScrollTo(0); runCatching { titleFocus.requestFocus() } } }

    val uploading = uploads.any { it.status == UploadStatus.Uploading }
    val saving = state.saving != Saving.None
    val category = lookups.categories.firstOrNull { it.id == form.categoryId }
    val needsReason = state.needsReason

    ScreenScaffold(title = if (editing) tr("Edit task") else tr("New task"), onBack = onBack, actions = {
        if (!editing) TayIconButton(Lucide.Sparkles, tr("Faster: speak it"), onVoice)
    }) { padding ->
        when {
            editing && state.loading && task == null -> FullScreenLoader(Modifier.padding(padding))
            editing && state.loadError != null && task == null -> ErrorState(state.loadError, Modifier.padding(padding), onRetry = actions::retryLoad)
            else -> ContentWidth(maxWidth = AppDimensions.FormMaxWidth) {
                Column(
                    Modifier.fillMaxSize().padding(padding).verticalScroll(scroll).imePadding().navigationBarsPadding().padding(horizontal = AppDimensions.gutter, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    if (!editing) voiceCard?.invoke()
                    if (editing && task != null) Text(listOfNotNull(task.number, task.title).joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = c.muted, maxLines = 2)
                    if (state.conflict) {
                        InfoBanner(
                            tr("Someone else changed this task while you were editing. Reload the latest version and re-apply your changes."), tone = Tone.Warning, icon = Lucide.TriangleAlert,
                            action = { TayButton(tr("Reload latest"), actions::reloadLatest, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.RefreshCw) },
                        )
                    }

                    TayCard {
                        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            TayTextField(
                                form.title, { v -> actions.edit { it.copy(title = v) } }, Modifier.bringIntoViewRequester(requesters.getValue("title")).focusRequesterIf(titleFocus),
                                label = tr("Title"), required = true, error = state.errors["title"], placeholder = tr("e.g. Send Q3 budget report to finance"), maxLength = TaskFormLogic.TITLE_MAX,
                            )
                            TayButton(
                                tr("Improve with AI"), actions::improve, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, loading = state.polishing,
                                enabled = form.title.isNotBlank() && state.online && !state.polishing, leadingIcon = Lucide.Sparkles,
                            )
                            if (!state.online) Text(tr("Improve with AI needs a connection."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                            state.polish?.let { p ->
                                PolishCard(
                                    provider = p.suggestion.provider, rows = polishRows, applied = p.applied,
                                    onApply = { actions.applyPolish(listOf(it)) }, onApplyAll = { actions.applyPolish(polishRows.map { r -> r.field }) },
                                    onUndo = actions::undoPolish, onDismiss = actions::dismissPolish,
                                )
                            }
                            TayTextField(
                                form.description, { v -> actions.edit { it.copy(description = v) } }, label = tr("Description"), error = state.errors["description"],
                                singleLine = false, minLines = 3, placeholder = tr("Add context, links or acceptance criteria"),
                            )

                            TayDropdown<String?>(
                                options = buildList<Option<String?>> { add(Option(null, tr("None"))); lookups.categories.filter { it.active || it.id == form.categoryId }.forEach { add(Option(it.id, "${it.name} (${it.prefix})")) } },
                                selected = form.categoryId, onSelected = { id -> actions.edit { it.copy(categoryId = id) } }, label = tr("Category"), placeholder = tr("None"), error = state.errors["categoryId"],
                            )
                            FieldFrame(tr("Priority")) {
                                ChoiceChips(options = Priority.entries.map { Option(it, it.label) }, selected = setOf(form.priority), onToggle = { p -> actions.edit { it.copy(priority = p) } })
                            }
                            if (state.showAssign && form.categoryId != null && !editing) {
                                val preview = TaskFormLogic.numberPreview(category)
                                TayTextField(
                                    form.numberOverride, { v -> actions.edit { it.copy(numberOverride = v) } }, label = tr("Task number override"), error = state.errors["numberOverride"],
                                    placeholder = preview, hint = tr("Leave blank to use the next number automatically ({preview}).", "preview" to preview), maxLength = 40,
                                )
                            }

                            DateTimeField(form.dueAt, { v -> actions.edit { it.copy(dueAt = v) } }, label = tr("Due date & time"), error = state.errors["dueAt"])
                            val reminderAfterDue = TaskFormLogic.reminderAfterDue(form)
                            DateTimeField(
                                form.reminderAt, { v -> if (v != null && form.reminderAt == null) requestNotifications(); actions.edit { it.copy(reminderAt = v) } },
                                label = tr("Reminder"), error = state.errors["reminderAt"], hint = if (reminderAfterDue) null else tr("Optional — you’ll get a notification at this time."),
                            )
                            if (reminderAfterDue) WarningLine(tr("The reminder is at or after the due time — you may want it earlier."))

                            if (needsReason) {
                                TayTextField(
                                    form.changeReason, { v -> actions.edit { it.copy(changeReason = v) } }, Modifier.bringIntoViewRequester(requesters.getValue("changeReason")),
                                    label = tr("Reason for deadline change"), required = true, singleLine = false, minLines = 2, error = state.errors["changeReason"],
                                    hint = tr("This task is assigned to other people — they’ll see why the deadline moved."),
                                )
                            }

                            TagInput(form.tags, { v -> actions.edit { it.copy(tags = v) } })

                            if (state.showAssign) AssigneeSection(form, lookups, state.errors["assigneeIds"], { actions.edit(it) }, currentUserId = co.tay.app.core.navigation.LocalCurrentUser.current?.id)
                            if (state.showKind) {
                                FieldFrame(tr("Task kind")) {
                                    ChoiceChips(
                                        options = TaskKind.entries.map { Option(it, it.label) }, selected = setOf(form.kind),
                                        onToggle = { k -> actions.edit { it.copy(kind = k) } },
                                    )
                                }
                            }

                            AttachmentsSection(form, uploads, pickers, state.online, actions)

                            FollowUpSection(form, state, task?.followUp?.takeIf { it.status != co.tay.app.domain.model.FollowUpStatus.Done } != null, requesters.getValue("followUpDueAt")) { actions.edit(it) }

                            state.formError?.let { InfoBanner(it, tone = Tone.Danger, icon = Lucide.TriangleAlert) }
                        }
                    }

                    // Actions
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(
                            if (editing) tr("Save changes") else tr("Create task"), { actions.save(false) }, Modifier.fillMaxWidth(), size = ButtonSize.Lg,
                            loading = state.saving == Saving.Save, enabled = !saving && !uploading,
                        )
                        if (!editing) {
                            TayButton(tr("Save & add another"), { actions.save(true) }, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, loading = state.saving == Saving.Another, enabled = !saving && !uploading)
                        }
                        TayButton(tr("Cancel"), onBack, Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost, enabled = !saving)
                    }
                }
            }
        }
    }
}

private fun Modifier.focusRequesterIf(r: FocusRequester): Modifier = this.then(Modifier.focusRequester(r))

@Composable
private fun WarningLine(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        androidx.compose.material3.Icon(Lucide.TriangleAlert, null, Modifier.padding(0.dp), tint = TayTheme.colors.warning)
        Text(text, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.warning)
    }
}

@Composable
private fun AssigneeSection(form: TaskFormState, lookups: Lookups, error: String?, edit: ((TaskFormState) -> TaskFormState) -> Unit, currentUserId: String? = null) {
    val people = lookups.people.filter { it.active || it.id in form.assigneeIds }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (lookups.teams.isNotEmpty()) {
            TayDropdown<String?>(
                options = buildList<Option<String?>> { add(Option(null, tr("No team"))); lookups.teams.forEach { add(Option(it.id, "${it.name} (${it.memberIds.size})")) } },
                selected = form.teamId,
                onSelected = { id ->
                    edit { f ->
                        val members = lookups.teams.firstOrNull { it.id == id }?.memberIds.orEmpty().filter { m -> people.any { it.id == m } }
                        f.copy(teamId = id, assigneeIds = (f.assigneeIds + members).distinct())
                    }
                },
                label = tr("Team (optional)"), placeholder = tr("No team"), hint = tr("Picking a team adds all its members."),
            )
        }
        TayPickerField(
            options = people.map { Option(it.id, it.name, hint = it.email.ifBlank { null }) }, selected = form.assigneeIds.toSet(),
            onChange = { sel -> edit { it.copy(assigneeIds = sel.toList()) } }, label = tr("Assignees"), placeholder = tr("Choose people"), sheetTitle = tr("Assignees"),
            error = error, hint = tr("Add people individually or a whole team at once."),
        )
        if (form.kind == TaskKind.Organizational && currentUserId != null && form.assigneeIds.any { it != currentUserId }) {
            FieldFrame(tr("Show in your Organizational tab")) {
                SegmentedControl(
                    options = listOf(
                        Option(false, tr("Others only")),
                        Option(true, tr("Me & others")),
                    ),
                    selected = currentUserId in form.assigneeIds,
                    onSelect = { includeMe ->
                        edit { f ->
                            val others = f.assigneeIds.filterNot { it == currentUserId }
                            f.copy(assigneeIds = if (includeMe) listOf(currentUserId) + others else others)
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun AttachmentsSection(form: TaskFormState, uploads: List<UploadItem>, pickers: AttachmentPickers, online: Boolean, actions: TaskFormActions) {
    val c = TayTheme.colors
    FieldFrame(tr("Attachments"), hint = if (online) tr("Up to 20 MB per file.") else tr("Attachments need a connection — add them once you’re back online.")) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            form.files.forEach { f ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    androidx.compose.material3.Icon(Lucide.Paperclip, null, Modifier.padding(0.dp), tint = c.subtle)
                    Column(Modifier.weight(1f)) {
                        Text(f.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        Text(Format.bytes(f.size), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    }
                    if (!f.existing) TayIconButton(Lucide.Trash2, tr("Remove {name}", "name" to f.name), { actions.removeFile(f.id) })
                }
            }
            UploadRows(uploads, actions::removeUpload)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Add files"), pickers.pickFiles, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = online, leadingIcon = Lucide.Upload)
                TayButton(tr("Camera"), pickers.takePhoto, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = online, leadingIcon = Lucide.Camera)
            }
        }
    }
}

@Composable
private fun FollowUpSection(form: TaskFormState, state: TaskFormUiState, hasOpenFollowUp: Boolean, requester: BringIntoViewRequester, edit: ((TaskFormState) -> TaskFormState) -> Unit) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth().border(1.dp, c.border, co.tay.app.core.designsystem.AppShapes.control).padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TaySwitchRow(form.followUpEnabled, { v -> edit { it.copy(followUpEnabled = v) } }, tr("Follow-up needed"), description = tr("Get nudged to chase someone before the deadline."))
        if (form.followUpEnabled) {
            TayTextField(form.followUpNote, { v -> edit { it.copy(followUpNote = v) } }, label = tr("Follow-up note"), placeholder = tr("e.g. Check with legal on approval"))
            DateTimeField(
                form.followUpDueAt, { v -> edit { it.copy(followUpDueAt = v) } }, androidx.compose.ui.Modifier.bringIntoViewRequester(requester),
                label = tr("Follow up on"), required = true, error = state.errors["followUpDueAt"],
            )
            FieldFrame(tr("Urgency")) { ChoiceChips(options = Priority.entries.map { Option(it, it.label) }, selected = setOf(form.followUpUrgency), onToggle = { p -> edit { it.copy(followUpUrgency = p) } }) }
            if (TaskFormLogic.followUpAfterDue(form)) WarningLine(tr("The follow-up is on or after the due date."))
        }
        if (state.editing && !form.followUpEnabled && hasOpenFollowUp) {
            Text(tr("Turning this off marks the existing follow-up as done."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}
