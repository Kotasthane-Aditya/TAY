package co.tay.app.feature.capture

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.AvatarPerson
import co.tay.app.core.designsystem.components.AvatarStack
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.PriorityBadge
import co.tay.app.core.designsystem.components.StatusBadge
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.domain.model.TaskStatus
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.X
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.SegmentedControl
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import com.composables.icons.lucide.Cpu
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.X
import java.time.Instant
import java.time.ZonedDateTime

// ---------------------------------------------------------------- shared bits

/** The colour cycle linking a transcript span to its card (docs/03: brand, info, success, warning, danger). */
@Composable
fun candidateColor(index: Int): Color = with(TayTheme.colors) { listOf(brand, info, success, warning, danger)[Math.floorMod(index, 5)] }

@Composable
fun CandidateMarker(index: Int, modifier: Modifier = Modifier) {
    val color = candidateColor(index)
    val c = TayTheme.colors
    val onSolid = if (Math.floorMod(index, 5) == 0) c.brandFg else c.surface
    Box(
        modifier.heightIn(min = 20.dp).widthIn(min = 20.dp).clip(CircleShape).background(color).padding(horizontal = 5.dp),
        contentAlignment = Alignment.Center,
    ) { Text("${index + 1}", style = MaterialTheme.typography.labelSmall, color = onSolid) }
}

@Composable
fun ProviderBadge(provider: String?, modifier: Modifier = Modifier) {
    if (provider == null) return
    val gemini = provider == "gemini"
    TayBadge(
        if (gemini) "Gemini" else "Basic extraction", modifier.semantics {
            contentDescription = if (gemini) "Understood by Google Gemini" else "Gemini is not configured or unavailable, so built-in rules were used"
        },
        tone = if (gemini) Tone.Brand else Tone.Neutral, icon = if (gemini) Lucide.Sparkles else Lucide.Cpu,
    )
}

/** A form field wrapper showing AI provenance: sparkle, confidence, "Edited" and "Reset to AI suggestion" (docs/03 §4.1). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AiField(
    label: String,
    edited: Boolean,
    modifier: Modifier = Modifier,
    confidence: Double? = null,
    aiSuggested: Boolean = true,
    onReset: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val c = TayTheme.colors
    val low = confidence != null && confidence < ConfidenceLevel.LOW_THRESHOLD && !edited
    Column(
        modifier.fillMaxWidth().then(if (low) Modifier.border(1.dp, c.warning, AppShapes.control).padding(10.dp) else Modifier),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = c.fg)
            if (aiSuggested && !edited) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                    Icon(Lucide.Sparkles, null, Modifier.size(13.dp), tint = c.brandStrong)
                    Text("AI suggested", style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
                }
            }
            if (aiSuggested && !edited && confidence != null) ConfidencePill(confidence)
            if (edited) TayBadge("Edited", tone = Tone.Info)
            if (edited && onReset != null) {
                Row(
                    Modifier.heightIn(min = 32.dp).clickable(onClickLabel = "Reset $label to the AI suggestion", role = Role.Button, onClick = onReset),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Icon(Lucide.RotateCcw, null, Modifier.size(12.dp), tint = c.brandStrong)
                    Text("Reset to AI suggestion", style = MaterialTheme.typography.labelMedium, color = c.brandStrong, textDecoration = TextDecoration.Underline)
                }
            }
        }
        content()
        if (low) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Lucide.TriangleAlert, null, Modifier.size(14.dp), tint = c.warning)
                Text("Please check. The assistant isn't sure.", style = MaterialTheme.typography.labelMedium, color = c.warning)
            }
        }
    }
}

// ---------------------------------------------------------------- tags

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TagInput(tags: List<String>, onChange: (List<String>) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val c = TayTheme.colors
    var draft by remember { mutableStateOf("") }
    fun commit(raw: String = draft) {
        val next = ReviewLogic.addTags(tags, raw)
        if (next != tags) onChange(next)
        draft = ""
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (tags.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                tags.forEach { t ->
                    Row(
                        Modifier.heightIn(min = 36.dp).clip(AppShapes.chip).background(c.brandSoftOpaque)
                            .clickable(enabled = enabled, onClickLabel = "Remove tag $t", role = Role.Button) { onChange(tags - t) }
                            .padding(start = 12.dp, end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text("#$t", style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
                        Icon(Lucide.X, null, Modifier.size(14.dp), tint = c.brandStrong)
                    }
                }
            }
        }
        TayTextField(
            value = draft,
            onValueChange = { v -> if (v.contains(',')) commit(v) else draft = v },
            placeholder = if (tags.size >= ReviewLogic.MAX_TAGS) "Tag limit reached" else "Add a tag…",
            enabled = enabled && tags.size < ReviewLogic.MAX_TAGS,
            imeAction = androidx.compose.ui.text.input.ImeAction.Done,
            onImeAction = { commit() },
            hint = "Comma or Done adds a tag. Tap a tag to remove it.",
        )
    }
}

// ---------------------------------------------------------------- deadline

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DeadlineEditor(
    draft: CandidateDraft,
    onPickAlternative: (String) -> Unit,
    onSet: (String?) -> Unit,
    onChip: (String?) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    now: ZonedDateTime = ZonedDateTime.now(),
) {
    val c = TayTheme.colors
    val o = draft.original.deadline
    val detected = o.value != null
    val needsChoice = o.ambiguous && !draft.deadlineConfirmed
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        DateTimeField(
            value = Format.toLocalDateTime(draft.dueAt),
            onChange = { onSet(it?.let(Format::toIso)) },
            placeholder = "No deadline",
            error = if (needsChoice) "Choose what “${o.phrase ?: "the deadline"}” means" else null,
        )
        Text(
            when {
                detected && !o.phrase.isNullOrBlank() -> "Detected from “${o.phrase}”"
                detected -> "Suggested from the follow-up. No deadline was mentioned."
                draft.dueAt != null -> "Set manually · ${Format.date(draft.dueAt, withTime = true)}"
                else -> "No deadline found. Pick one:"
            },
            style = MaterialTheme.typography.bodySmall, color = c.subtle,
        )
        if (ReviewLogic.isPast(draft.dueAt, now.toInstant())) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Lucide.TriangleAlert, null, Modifier.size(14.dp), tint = c.warning)
                Text("This date is in the past.", style = MaterialTheme.typography.labelMedium, color = c.warning)
            }
        }
        if (needsChoice) {
            Column(
                Modifier.fillMaxWidth().clip(AppShapes.control).background(c.warningSoft).padding(12.dp).selectableGroup()
                    .semantics { contentDescription = "Choose what the deadline phrase means" },
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Lucide.TriangleAlert, null, Modifier.size(16.dp), tint = c.warning)
                    Text("“${o.phrase ?: "This deadline"}” can mean:", style = MaterialTheme.typography.labelLarge, color = c.warning)
                }
                o.alternatives.forEach { alt ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected = false, enabled = enabled, role = Role.RadioButton) { onPickAlternative(alt.value) },
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        RadioButton(false, null, colors = RadioButtonDefaults.colors(unselectedColor = c.muted))
                        Text(alt.label, style = MaterialTheme.typography.bodyMedium, color = c.fg)
                    }
                }
                Text("Or pick another date above.", style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
        }
        if (!detected) {
            val quick = remember(now.toLocalDate()) { ReviewLogic.quickDeadlines(now) }
            ChoiceChips(
                options = quick.map { Option(it.label, it.label) },
                selected = quick.filter { q -> if (q.iso == null) draft.dueAt == null else q.iso == draft.dueAt }.map { it.label }.toSet(),
                onToggle = { label -> onChip(quick.first { it.label == label }.iso) },
                modifier = Modifier.semantics { contentDescription = "Quick deadlines" },
            )
        }
    }
}

// ---------------------------------------------------------------- candidate card

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CandidateCard(
    draft: CandidateDraft,
    index: Int,
    total: Int,
    active: Boolean,
    categories: List<Category>,
    people: List<DirectoryEntry>,
    canAssign: Boolean,
    serverErrors: Map<String, String>,
    sourceQuote: Boolean,
    disabled: Boolean,
    showKind: Boolean = false,
    onEdit: (EditableField?, (CandidateDraft) -> CandidateDraft) -> Unit,
    onReset: (EditableField) -> Unit,
    onPickAlternative: (String) -> Unit,
    onSetDeadline: (String?) -> Unit,
    onChipDeadline: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = TayTheme.colors
    val o = draft.original
    val color = candidateColor(index)
    val attention = draft.include && ReviewLogic.needsAttention(draft)
    val borderColor = when { active -> color; attention -> c.warning; else -> c.border }
    val fieldsEnabled = !disabled && draft.include
    val titleMissing = draft.include && draft.title.isBlank()
    val now = remember { Instant.now() }
    var editing by rememberSaveable(draft.candidateId) { mutableStateOf(false) }
    var quickField by rememberSaveable(draft.candidateId) { mutableStateOf<String?>(null) }
    var prioMenu by remember { mutableStateOf(false) }

    if (!editing) {
        val assignees = draft.assigneeIds.mapNotNull { id -> people.firstOrNull { it.id == id } }.map { AvatarPerson(it.name, it.avatarColor) }
        Column(
            modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface).border(if (active) 2.dp else 1.dp, borderColor, AppShapes.card)
                .padding(16.dp).alpha(if (draft.include) 1f else 0.5f),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                Text(
                    draft.title.trim().ifBlank { "Untitled task" },
                    style = MaterialTheme.typography.titleSmall,
                    color = c.fg,
                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Box {
                    Box(Modifier.clip(AppShapes.chip).clickable(enabled = !disabled) { prioMenu = true }) {
                        PriorityBadge(draft.priority)
                    }
                    DropdownMenu(expanded = prioMenu, onDismissRequest = { prioMenu = false }) {
                        Priority.entries.forEach { p ->
                            DropdownMenuItem(
                                text = { Text(p.label) },
                                onClick = {
                                    prioMenu = false
                                    onEdit(EditableField.Priority) { it.copy(priority = p) }
                                },
                            )
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.clip(AppShapes.chip)
                        .background(if (quickField == "deadline") c.brandSoft else c.surface2)
                        .border(1.dp, if (quickField == "deadline") c.brand else c.border, AppShapes.chip)
                        .clickable(enabled = !disabled) { quickField = if (quickField == "deadline") null else "deadline" }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Lucide.CalendarClock, null, Modifier.size(14.dp), tint = if (draft.dueAt != null) c.fg else c.muted)
                    Text(
                        if (draft.dueAt != null) Format.date(draft.dueAt, withTime = true) else "No deadline",
                        style = MaterialTheme.typography.labelMedium,
                        color = if (draft.dueAt != null) c.fg else c.muted,
                    )
                    Icon(Lucide.ChevronDown, null, Modifier.size(13.dp), tint = c.subtle)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (canAssign) {
                        Box(
                            Modifier.clip(CircleShape).clickable(enabled = !disabled) { quickField = if (quickField == "assignee") null else "assignee" }.padding(2.dp),
                        ) {
                            if (assignees.isNotEmpty()) AvatarStack(assignees)
                            else Text("Assign", style = MaterialTheme.typography.labelMedium, color = c.brand)
                        }
                    } else if (assignees.isNotEmpty()) {
                        AvatarStack(assignees)
                    }
                    StatusBadge(TaskStatus.Pending)
                }
            }
            if (quickField == "deadline") {
                Box(Modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface2).padding(12.dp)) {
                    DeadlineEditor(draft, onPickAlternative, onSetDeadline, onChipDeadline, enabled = !disabled)
                }
            }
            if (quickField == "assignee" && canAssign) {
                TayPickerField(
                    options = people.map { Option(it.id, it.name, hint = it.email.ifBlank { null }) },
                    selected = draft.assigneeIds.toSet(),
                    onChange = { s -> onEdit(EditableField.AssigneeIds) { it.copy(assigneeIds = s.toList()) } },
                    placeholder = "Defaults to you",
                    sheetTitle = "Assign to",
                    enabled = !disabled,
                )
            }
            if (!draft.include) Text("Discarded — this task won't be saved.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            TayDivider()
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TayButton(
                    "Edit",
                    { if (!draft.include) onEdit(null) { it.copy(include = true) }; quickField = null; editing = true },
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Sm,
                    enabled = !disabled,
                    leadingIcon = Lucide.Pencil,
                )
                if (draft.include) {
                    TayButton(
                        "Discard",
                        { onEdit(null) { it.copy(include = false) } },
                        variant = ButtonVariant.Ghost,
                        size = ButtonSize.Sm,
                        enabled = !disabled,
                        leadingIcon = Lucide.Trash2,
                    )
                } else {
                    TayButton(
                        "Restore",
                        { onEdit(null) { it.copy(include = true) } },
                        variant = ButtonVariant.Ghost,
                        size = ButtonSize.Sm,
                        enabled = !disabled,
                        leadingIcon = Lucide.RotateCcw,
                    )
                }
            }
        }
        return
    }

    Column(modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface).border(if (active) 2.dp else 1.dp, borderColor, AppShapes.card)) {
        Row(
            Modifier.fillMaxWidth().background(color.copy(alpha = 0.12f)).padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CandidateMarker(index)
                Column {
                    Text("Task ${index + 1} of $total", style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.semantics { heading() })
                    if (attention) Text("Please check", style = MaterialTheme.typography.labelMedium, color = c.warning)
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TayCheckboxRow(draft.include, { v -> onEdit(null) { it.copy(include = v) } }, "Include", Modifier.widthIn(max = 120.dp), enabled = !disabled)
                TayButton("Close", { editing = false }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.X)
            }
        }
        Column(Modifier.fillMaxWidth().padding(16.dp).alpha(if (draft.include) 1f else 0.5f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (!draft.include) Text("Excluded. This task won't be saved.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            if (sourceQuote && draft.sourceText.isNotBlank()) Text("Heard: “${draft.sourceText}”", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            serverErrors.filterKeys { it !in HANDLED_FIELDS }.values.firstOrNull()?.let { InfoBanner(it, tone = Tone.Danger) }

            AiField("Action item", draft.edited(EditableField.Title), confidence = o.actionItem.confidence.takeIf { !draft.converted }, aiSuggested = !draft.converted, onReset = { onReset(EditableField.Title) }) {
                TayTextField(
                    draft.title, { v -> onEdit(EditableField.Title) { it.copy(title = v) } }, required = true, enabled = fieldsEnabled, maxLength = ReviewLogic.MAX_TITLE,
                    error = if (titleMissing) "A title is required" else serverErrors["title"],
                    modifier = Modifier.semantics { contentDescription = "Action item, task ${index + 1}" },
                )
            }
            AiField("Description", draft.edited(EditableField.Description), aiSuggested = false, onReset = { onReset(EditableField.Description) }) {
                TayTextField(
                    draft.description, { v -> onEdit(EditableField.Description) { it.copy(description = v) } }, singleLine = false, minLines = 2, maxLines = 6,
                    enabled = fieldsEnabled, error = serverErrors["description"],
                )
            }
            AiField(
                "Deadline", draft.edited(EditableField.DueAt), confidence = o.deadline.confidence.takeIf { o.deadline.value != null },
                aiSuggested = o.deadline.value != null, onReset = { onReset(EditableField.DueAt) },
            ) {
                DeadlineEditor(draft, onPickAlternative, onSetDeadline, onChipDeadline, enabled = fieldsEnabled)
                serverErrors["dueAt"]?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.danger) }
            }
            AiField(
                "Category", draft.edited(EditableField.CategoryId), confidence = o.category.confidence.takeIf { it > 0 }, aiSuggested = o.category.categoryId != null,
                onReset = { onReset(EditableField.CategoryId) },
            ) {
                val options = listOf(Option<String?>(null, "No category")) +
                    categories.filter { it.active || it.id == draft.categoryId }.map { Option<String?>(it.id, "${it.name} (${it.prefix})") }
                TayDropdown(options, draft.categoryId, { v -> onEdit(EditableField.CategoryId) { it.copy(categoryId = v) } }, enabled = fieldsEnabled, error = serverErrors["categoryId"])
                val chosen = categories.firstOrNull { it.id == draft.categoryId }
                when {
                    chosen != null -> Text("Number will be generated on save (e.g. ${chosen.prefix}-${chosen.nextSequence.toString().padStart(4, '0')})", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    o.category.categoryId == null && !o.category.label.isNullOrBlank() ->
                        Text("Suggested: “${o.category.label}”. No matching category.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
            AiField("Priority", draft.edited(EditableField.Priority), confidence = o.priority.confidence.takeIf { !draft.converted }, aiSuggested = !draft.converted, onReset = { onReset(EditableField.Priority) }) {
                PrioritySelector(draft.priority, fieldsEnabled, "Priority") { p -> onEdit(EditableField.Priority) { it.copy(priority = p) } }
            }
            AiField(
                "Tags", draft.edited(EditableField.Tags), confidence = o.tags.confidence.takeIf { o.tags.value.isNotEmpty() }, aiSuggested = o.tags.value.isNotEmpty(),
                onReset = { onReset(EditableField.Tags) },
            ) { TagInput(draft.tags, { t -> onEdit(EditableField.Tags) { it.copy(tags = t) } }, enabled = fieldsEnabled) }

            FollowUpSection(draft, fieldsEnabled, serverErrors, now, onEdit, onReset)

            if (showKind) {
                AiField("Task kind", false, aiSuggested = false) {
                    ChoiceChips(
                        options = TaskKind.entries.map { Option(it, it.label, enabled = fieldsEnabled) }, selected = setOf(draft.kind),
                        onToggle = { k -> onEdit(null) { it.copy(kind = k) } },
                    )
                }
            }
            if (canAssign) {
                val meId = co.tay.app.core.navigation.LocalCurrentUser.current?.id
                AiField("Assign to", draft.edited(EditableField.AssigneeIds), aiSuggested = false) {
                    TayPickerField(
                        options = people.map { Option(it.id, it.name, hint = it.email.ifBlank { null }) }, selected = draft.assigneeIds.toSet(),
                        onChange = { s -> onEdit(EditableField.AssigneeIds) { it.copy(assigneeIds = s.toList()) } },
                        placeholder = "Defaults to you", sheetTitle = "Assign to", enabled = fieldsEnabled, error = serverErrors["assigneeIds"],
                    )
                }
                if (draft.kind == TaskKind.Organizational && meId != null) {
                    val meUser = co.tay.app.core.navigation.LocalCurrentUser.current
                    FieldFrame("Show in your Organizational tab") {
                        SegmentedControl(
                            options = listOf(
                                Option(false, "Others only"),
                                Option(true, "Me & others"),
                            ),
                            selected = meId in draft.assigneeIds,
                            onSelect = { includeMe ->
                                onEdit(EditableField.AssigneeIds) { d ->
                                    val existingOthers = d.assigneeIds.filterNot { it == meId }
                                    val myName = meUser?.name?.trim()?.lowercase().orEmpty()
                                    val myPhone = meUser?.phone?.filter { it.isDigit() }?.takeLast(10).orEmpty()
                                    val myRoles = listOfNotNull(meUser?.jobRole, meUser?.designationName).map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
                                    val autoReports = people
                                        .filter { it.active && it.id != meId && !it.reportsTo.isNullOrBlank() }
                                        .filter { p ->
                                            p.reportsTo!!.split(",").map { it.trim().lowercase() }.filter { it.isNotEmpty() }.any { token ->
                                                val tDigits = token.filter { it.isDigit() }
                                                when {
                                                    myPhone.isNotEmpty() && tDigits.length >= 7 && tDigits.takeLast(10) == myPhone -> true
                                                    myName.isNotEmpty() && token.contains(" — ") && token.substringAfter(" — ").substringBefore("·").trim() == myName -> true
                                                    myName.isNotEmpty() && token == myName -> true
                                                    else -> token in myRoles
                                                }
                                            }
                                        }
                                        .map { it.id }
                                    val others = if (existingOthers.isNotEmpty()) existingOthers else autoReports
                                    d.copy(assigneeIds = if (includeMe) listOf(meId) + others else others)
                                }
                            },
                        )
                    }
                }
            }
            TayDivider()
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TayButton("Close", { editing = false }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
            }
        }
    }
}

private val HANDLED_FIELDS = setOf("title", "description", "dueAt", "categoryId", "assigneeIds", "followUp")

@Composable
fun PrioritySelector(value: Priority, enabled: Boolean, label: String, onChange: (Priority) -> Unit) {
    ChoiceChips(
        options = Priority.entries.map { Option(it, it.label, enabled = enabled) }, selected = setOf(value), onToggle = onChange,
        modifier = Modifier.semantics { contentDescription = label },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FollowUpSection(
    d: CandidateDraft,
    enabled: Boolean,
    serverErrors: Map<String, String>,
    now: Instant,
    onEdit: (EditableField?, (CandidateDraft) -> CandidateDraft) -> Unit,
    onReset: (EditableField) -> Unit,
) {
    val c = TayTheme.colors
    val o = d.original.followUp
    AiField(
        "Follow-up", d.edited(EditableField.FollowUp), confidence = o.confidence.takeIf { o.required }, aiSuggested = o.required,
        onReset = { onReset(EditableField.FollowUp) },
    ) {
        TaySwitchRow(d.followUpEnabled, { v -> onEdit(EditableField.FollowUp) { it.copy(followUpEnabled = v) } }, "Schedule a follow-up", enabled = enabled)
        if (o.required && !o.cue.isNullOrBlank()) Text("Detected: “${o.cue}”", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        if (d.followUpEnabled) {
            val after = ReviewLogic.followUpAfterDeadline(d)
            Column(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TayTextField(
                    d.followUpNote, { v -> onEdit(EditableField.FollowUp) { it.copy(followUpNote = v) } }, label = "What to follow up on",
                    placeholder = "e.g. Chase legal for sign-off", enabled = enabled,
                )
                DateTimeField(
                    value = Format.toLocalDateTime(d.followUpDueAt),
                    onChange = { ldt -> onEdit(EditableField.FollowUp) { it.copy(followUpDueAt = ldt?.let(Format::toIso)) } },
                    label = "Follow up on", clearable = true,
                    error = if (d.followUpDueAt == null) "Pick a date or the follow-up won't be scheduled" else serverErrors["followUp"],
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Urgency", style = MaterialTheme.typography.labelLarge, color = c.fg)
                    PrioritySelector(d.followUpUrgency, enabled, "Follow-up urgency") { p -> onEdit(EditableField.FollowUp) { it.copy(followUpUrgency = p) } }
                }
                if (after) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Icon(Lucide.TriangleAlert, null, Modifier.size(16.dp), tint = c.warning)
                        Text("Follow-up is after the deadline. Move it earlier so it's useful.", style = MaterialTheme.typography.labelMedium, color = c.warning)
                    }
                    ReviewLogic.halfway(now, d.dueAt)?.let { half ->
                        TayButton("Set to halfway", { onEdit(EditableField.FollowUp) { it.copy(followUpDueAt = half) } }, size = ButtonSize.Sm, variant = ButtonVariant.Secondary, enabled = enabled)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- transcript

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TranscriptPanel(
    transcript: String,
    candidates: List<CandidateDraft>,
    discardedText: String?,
    sourceLabel: String,
    activeId: String?,
    onActivate: (String) -> Unit,
    modifier: Modifier = Modifier,
    spans: List<TranscriptSpan> = remember(transcript, candidates.map { it.candidateId to it.sourceText }, discardedText) {
        ReviewLogic.computeSpans(transcript, candidates.map { it.candidateId to it.sourceText }, discardedText).first
    },
) {
    val c = TayTheme.colors
    val colors = (0 until candidates.size.coerceAtLeast(1)).map { candidateColor(it) }
    val text: AnnotatedString = remember(transcript, spans, candidates, activeId, colors, c) {
        buildAnnotatedString {
            var pos = 0
            for (s in spans) {
                if (s.start > pos) append(transcript.substring(pos, s.start))
                val piece = transcript.substring(s.start, s.end)
                if (s.discarded) {
                    withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough, color = c.subtle)) { append(piece) }
                } else {
                    val color = colors.getOrElse(s.index) { c.brand }
                    val excluded = candidates.getOrNull(s.index)?.include == false
                    val bg = color.copy(alpha = if (s.candidateId == activeId) 0.34f else 0.16f)
                    val style = SpanStyle(background = bg, color = if (excluded) c.muted else c.fg, fontStyle = if (excluded) FontStyle.Italic else null)
                    withLink(LinkAnnotation.Clickable(s.candidateId.orEmpty(), TextLinkStyles(style)) { onActivate(s.candidateId.orEmpty()) }) {
                        withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = color)) { append("[${s.index + 1}] ") }
                        append(piece)
                    }
                }
                pos = s.end
            }
            if (pos < transcript.length) append(transcript.substring(pos))
        }
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (transcript.isBlank()) Text("No transcript", style = MaterialTheme.typography.bodyMedium, color = c.subtle, fontStyle = FontStyle.Italic)
        else Text(text, style = MaterialTheme.typography.bodyMedium.copy(lineHeight = 26.sp), color = c.muted)
        if (!discardedText.isNullOrBlank()) {
            val inline = spans.any { it.discarded }
            Text("Ignored as small talk", style = MaterialTheme.typography.labelMedium, color = c.subtle)
            if (!inline) Text(discardedText, style = MaterialTheme.typography.bodySmall, color = c.subtle, textDecoration = TextDecoration.LineThrough)
        }
        if (candidates.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                candidates.forEachIndexed { i, _ ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        CandidateMarker(i)
                        Text("Task ${i + 1}", style = MaterialTheme.typography.labelMedium, color = c.subtle)
                    }
                }
            }
        }
        Text("$sourceLabel · ${ReviewLogic.wordCount(transcript)} words", style = MaterialTheme.typography.labelMedium, color = c.subtle)
    }
}
