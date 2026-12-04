package co.tay.app.feature.admin.tasks

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.domain.model.Priority
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.feature.capture.rememberVoiceCapture
import co.tay.app.feature.tasks.voice.TaskVoiceCard
import co.tay.app.feature.tasks.voice.TaskVoiceEvent
import co.tay.app.feature.tasks.voice.TaskVoiceViewModel
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

@Composable
fun AssignTaskScreen(onDone: () -> Unit, onBack: () -> Unit, vm: AssignTaskViewModel = hiltViewModel(), voiceVm: TaskVoiceViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val categories by vm.categories.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    val teams by vm.teams.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.effects.collect { if (it is AssignTaskEffect.Done) onDone() } }
    // AI voice / typing box (same as Accounts): "Fill form" puts the title, people, deadline and priority into the form below.
    val voiceActions = rememberVoiceCapture(voiceVm.voice)
    LaunchedEffect(voiceVm) { voiceVm.events.collect { if (it is TaskVoiceEvent.Fill) vm.applyFill(it.fill) } }
    val f = state.form
    val e = state.errors
    var pickerOpen by rememberSaveable { mutableStateOf(false) }
    val activeCats = remember(categories) { categories.filter { it.active } }
    val cat = categories.firstOrNull { it.id == f.categoryId }
    val preview = AssignTaskRules.numberPreview(cat)

    ScreenScaffold(title = tr("Assign tasks"), onBack = onBack) { padding ->
        ContentWidth(maxWidth = AppDimensions.FormMaxWidth) {
            Column(
                Modifier.fillMaxWidth().padding(padding).verticalScroll(rememberScrollState()).imePadding().padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text(tr("Create a task and assign it to one or more people or a whole team"), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)

                TaskVoiceCard(
                    voiceVm, voiceActions, onFill = { voiceVm.fill(matchPeople = true) },
                    placeholder = tr("e.g. Assign Q3 report to Priya by Friday"),
                    fieldDescription = tr("Describe the task to assign"), micDescription = tr("Dictate a task"),
                    idleHint = tr("Type or dictate. The assistant fills in the title, people, deadline and priority for you to review."),
                    offlineHint = tr("You're offline. Built-in rules will read it; review the form before assigning."),
                    reviewHint = tr("Review the form below, then press Assign task."), assigneeHints = true,
                )

                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        CardHeader(tr("Assign to"), subtitle = tr("Pick people or add a whole team"))
                        FieldFrame(tr("Assignment mode"), hint = if (f.mode == AssignMode.Shared) tr("Everyone selected works on the same task and sees the same status.") else if (f.assignees.isEmpty()) tr("Creates one independent task, one per person.") else tr("Creates {count, plural, one {# independent task} other {# independent tasks}}, one per person.", "count" to f.assignees.size)) {
                            ChoiceChips(
                                listOf(Option(AssignMode.Shared, tr("One shared task")), Option(AssignMode.Separate, tr("Separate task per person"))),
                                setOf(f.mode), { m -> vm.edit { it.copy(mode = m) } },
                            )
                        }
                        AssigneeField(
                            selectedNames = f.assignees.map { id -> people.firstOrNull { it.id == id }?.name ?: id },
                            error = e["assigneeIds"], onClick = { pickerOpen = true },
                        )
                        vm.effectiveTeamId()?.let { id ->
                            Text(tr("Linked to team {name}.", "name" to teams.firstOrNull { it.id == id }?.name), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
                        }
                    }
                }

                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        CardHeader(tr("Task details"))
                        TayTextField(f.title, { v -> vm.edit("title") { it.copy(title = v) } }, label = tr("Title"), required = true, error = e["title"], placeholder = tr("e.g. Submit quarterly compliance checklist"), maxLength = 200)
                        TayTextField(f.description, { v -> vm.edit { it.copy(description = v) } }, label = tr("Description"), placeholder = tr("Context, links, acceptance criteria…"), singleLine = false, minLines = 3, maxLines = 8)
                        TayDropdown(
                            options = listOf(Option<String?>(null, tr("No category"))) + activeCats.map { Option<String?>(it.id, "${it.name} (${it.prefix})") },
                            selected = f.categoryId, onSelected = { v -> vm.edit("categoryId") { it.copy(categoryId = v) } }, label = tr("Category"), placeholder = tr("No category"), error = e["categoryId"],
                            hint = preview?.let { p -> if (f.mode == AssignMode.Shared && f.numberOverride.isNotEmpty()) tr("Will be numbered {numberOverride} (manual)", "numberOverride" to f.numberOverride) else if (f.mode == AssignMode.Separate && f.assignees.size > 1) tr("Will be numbered {p} onwards", "p" to p) else tr("Will be numbered {p}", "p" to p) },
                        )
                        if (f.mode == AssignMode.Shared) {
                            TayTextField(
                                f.numberOverride, { v -> vm.edit("numberOverride") { it.copy(numberOverride = v.uppercase().replace(Regex("\\s"), "")) } },
                                label = tr("Manual number (optional)"), placeholder = preview ?: tr("e.g. HR-0420"), error = e["numberOverride"],
                                hint = tr("Overrides the automatic number. Format PREFIX-1234."),
                            )
                        } else {
                            Text(tr("Manual numbers are only available for a single shared task. Each separate task gets the next automatic number."), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
                        }
                        FieldFrame(tr("Priority")) {
                            ChoiceChips(listOf(Priority.High, Priority.Medium, Priority.Low).map { Option(it, it.label) }, setOf(f.priority), { p -> vm.edit { it.copy(priority = p) } })
                        }
                        DateTimeField(f.due, { v -> vm.edit("dueAt") { it.copy(due = v) } }, label = tr("Deadline"), error = e["dueAt"])
                        DateTimeField(f.reminder, { v -> vm.edit("reminderAt") { it.copy(reminder = v) } }, label = tr("Reminder"), error = e["reminderAt"], hint = tr("Assignees get a reminder notification at this time."))
                        TayTextField(f.tags, { v -> vm.edit { it.copy(tags = v) } }, label = tr("Tags"), placeholder = tr("compliance, q4, audit"), hint = tr("Separate tags with commas."))
                        if (f.tagList().isNotEmpty()) {
                            @OptIn(ExperimentalLayoutApi::class)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { f.tagList().forEach { TayBadge("#$it") } }
                        }
                    }
                }

                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        CardHeader(tr("Follow-up"), subtitle = tr("Automatically remind the owner to check in before the deadline"))
                        TayCheckboxRow(f.followUp, { v -> vm.edit("followUp") { it.copy(followUp = v) } }, tr("Schedule follow-up"), description = tr("Creates a follow-up reminder linked to this task."))
                        if (f.followUp) {
                            TayTextField(f.followUpDays, { v -> vm.edit("followUp") { it.copy(followUpDays = v.filter(Char::isDigit).take(2)) } }, label = tr("Days before deadline"), error = e["followUp"], keyboardType = KeyboardType.Number)
                            TayTextField(f.followUpNote, { v -> vm.edit { it.copy(followUpNote = v) } }, label = tr("Follow-up note"), placeholder = tr("Check progress with assignee"))
                        }
                    }
                }

                Row(Modifier.fillMaxWidth().navigationBarsPadding(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                    TayButton(tr("Cancel"), onBack, variant = ButtonVariant.Ghost, enabled = !state.busy)
                    TayButton(if (f.mode == AssignMode.Separate && f.assignees.size > 1) tr("Create {size} tasks", "size" to f.assignees.size) else tr("Assign task"), vm::submit, loading = state.busy)
                }
            }
        }
    }

    if (pickerOpen) {
        PeoplePickerSheet(
            title = tr("Assignees"), people = people, selected = f.assignees, teams = teams, workload = state.workload, initialTeamId = f.teamId,
            onDismiss = { pickerOpen = false },
            onConfirm = { ids, team, _ -> vm.setAssignees(ids, team); pickerOpen = false },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AssigneeField(selectedNames: List<String>, error: String?, onClick: () -> Unit) {
    val c = TayTheme.colors
    FieldFrame(tr("Assignees"), required = true, error = error) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .clickable(role = Role.DropdownList, onClick = onClick)
                .androidxBorder(if (error != null) c.danger else c.border)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            if (selectedNames.isEmpty()) Text(tr("Choose people or a team"), Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.subtle)
            else FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { selectedNames.forEach { TayBadge(it, tone = co.tay.app.core.designsystem.components.Tone.Brand) } }
            Icon(Lucide.ChevronDown, null, Modifier.size(18.dp), tint = c.subtle)
        }
    }
}

private fun Modifier.androidxBorder(color: androidx.compose.ui.graphics.Color): Modifier =
    this.then(Modifier.border(androidx.compose.foundation.BorderStroke(1.dp, color), AppShapes.control))
