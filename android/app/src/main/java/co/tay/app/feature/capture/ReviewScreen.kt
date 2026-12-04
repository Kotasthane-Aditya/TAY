package co.tay.app.feature.capture

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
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
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.isExpandedWidth
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Ownership
import co.tay.app.feature.celebrations.CelebrationCardMode
import co.tay.app.feature.celebrations.CelebrationDraft
import co.tay.app.feature.celebrations.CelebrationDraftCard
import co.tay.app.feature.expenses.DraftCardMode
import co.tay.app.feature.expenses.ExpenseDraftCard
import co.tay.app.feature.expenses.ExpenseRules
import com.composables.icons.lucide.Banknote
import com.composables.icons.lucide.Cake
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.ChevronUp
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.Volume2
import com.composables.icons.lucide.VolumeOff
import com.composables.icons.lucide.Wallet
import kotlinx.coroutines.launch

data class ReviewNav(val toCapture: () -> Unit, val back: () -> Unit, val toTasks: () -> Unit, val toExpenses: () -> Unit, val toTask: (String) -> Unit, val toSync: () -> Unit, val toCelebrations: () -> Unit = {})

@Composable
fun ReviewScreen(nav: ReviewNav, vm: ReviewViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    var confirmDiscard by rememberSaveable { mutableStateOf(false) }
    var confirmLeave by rememberSaveable { mutableStateOf(false) }
    // Everything went to one place (and nothing waits to sync): go straight there. Several places: the done screen offers a button for each.
    val destination = state.autoDestination
    androidx.compose.runtime.LaunchedEffect(destination) {
        val d = destination ?: return@LaunchedEffect
        vm.destinationHandled()
        when (d) {
            Destination.Tasks -> nav.toTasks()
            Destination.Accounts -> nav.toExpenses()
            Destination.Dates -> nav.toCelebrations()
        }
    }
    // Unsaved-changes guard (docs/03 §7): leaving with edits asks first.
    BackHandler(enabled = state.status == ReviewStatus.Review && state.editCount > 0) { confirmLeave = true }
    ReviewContent(
        state = state,
        nav = nav,
        onBack = { if (state.status == ReviewStatus.Review && state.editCount > 0) confirmLeave = true else nav.back() },
        actions = ReviewActions(
            editCandidate = vm::editCandidate, reset = vm::resetField, pickAlternative = vm::pickAlternative, setDeadline = vm::setDeadline,
            chipDeadline = vm::chipDeadline, editExpense = vm::editExpense, editCelebration = vm::editCelebration, changeKind = vm::changeKind, acceptAll = vm::acceptAll, save = vm::save,
            editTranscript = { vm.editTranscript(); nav.toCapture() }, askDiscard = { confirmDiscard = true }, readAloud = vm::toggleReadAloud,
        ),
    )
    if (confirmDiscard) {
        val onlyExpenses = state.candidates.isEmpty() && state.celebrations.isEmpty() && state.expenses.isNotEmpty()
        val onlyDates = state.candidates.isEmpty() && state.expenses.isEmpty() && state.celebrations.isNotEmpty()
        val onlyTasks = state.expenses.isEmpty() && state.celebrations.isEmpty()
        ConfirmDialog(
            title = if (onlyExpenses) "Discard these entries?" else if (onlyDates) "Discard these dates?" else if (onlyTasks) "Discard these tasks?" else "Discard these items?",
            message = "Everything extracted and the transcript will be thrown away. Nothing has been saved yet.",
            confirmLabel = "Discard", destructive = true,
            onConfirm = { confirmDiscard = false; vm.discard(); nav.toCapture() }, onDismiss = { confirmDiscard = false },
        )
    }
    if (confirmLeave) {
        ConfirmDialog(
            title = "Leave this review?",
            message = "Your ${state.editCount} edit${if (state.editCount == 1) "" else "s"} will be lost. The extracted items stay available on the voice assistant screen until you discard them.",
            confirmLabel = "Leave", dismissLabel = "Keep reviewing", destructive = true,
            onConfirm = { confirmLeave = false; vm.stopSpeaking(); nav.back() }, onDismiss = { confirmLeave = false },
        )
    }
}

data class ReviewActions(
    val editCandidate: (String, EditableField?, (CandidateDraft) -> CandidateDraft) -> Unit,
    val reset: (String, EditableField) -> Unit,
    val pickAlternative: (String, String) -> Unit,
    val setDeadline: (String, String?) -> Unit,
    val chipDeadline: (String, String?) -> Unit,
    val editExpense: (String, co.tay.app.feature.expenses.ExpenseField?, (co.tay.app.feature.expenses.ExpenseDraft) -> co.tay.app.feature.expenses.ExpenseDraft) -> Unit,
    val editCelebration: (String, (CelebrationDraft) -> CelebrationDraft) -> Unit,
    /** Files an item as another kind (task, expense, income, birthday, anniversary). */
    val changeKind: (String, ItemKind) -> Unit,
    val acceptAll: () -> Unit,
    val save: () -> Unit,
    val editTranscript: () -> Unit,
    val askDiscard: () -> Unit,
    val readAloud: () -> Unit,
)

private sealed interface ReviewRow {
    val key: String
    data object Header : ReviewRow { override val key = "header" }
    data object TranscriptRow : ReviewRow { override val key = "transcript" }
    data class Task(val c: CandidateDraft, val index: Int) : ReviewRow { override val key = "task-${c.candidateId}" }
    data object ExpensesTitle : ReviewRow { override val key = "expenses-title" }
    data class Expense(val x: co.tay.app.feature.expenses.ExpenseDraft, val index: Int) : ReviewRow { override val key = "exp-${x.candidateId}" }
    data object CelebrationsTitle : ReviewRow { override val key = "celebrations-title" }
    data class Celebration(val d: CelebrationDraft, val index: Int) : ReviewRow { override val key = "cel-${d.candidateId}" }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReviewContent(state: ReviewUiState, nav: ReviewNav, onBack: () -> Unit, actions: ReviewActions) {
    val c = TayTheme.colors
    var jump by remember { mutableStateOf<String?>(null) }
    ScreenScaffold(
        title = "Review what we found", onBack = onBack,
        actions = {
            if (state.status == ReviewStatus.Review || state.status == ReviewStatus.Saving) {
                TayIconButton(if (state.speaking) Lucide.VolumeOff else Lucide.Volume2, if (state.speaking) "Stop reading aloud" else "Read aloud", actions.readAloud)
            }
        },
        bottomBar = { if (state.status == ReviewStatus.Review || state.status == ReviewStatus.Saving) ReviewFooter(state, actions) { jump = it } },
    ) { padding ->
        when (state.status) {
            ReviewStatus.Done -> DoneState(state, nav, Modifier.padding(padding))
            ReviewStatus.Empty -> Column(Modifier.padding(padding).fillMaxSize()) {
                EmptyState(
                    "Nothing to review yet", icon = Lucide.Sparkles,
                    body = "Speak or type your tasks first. The assistant will show what it understood here before anything is saved.",
                    action = { TayButton("Go to voice assistant", nav.toCapture, leadingIcon = Lucide.Mic) },
                )
            }
            else -> ReviewBody(state, actions, padding, jump) { jump = null }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReviewBody(state: ReviewUiState, actions: ReviewActions, padding: PaddingValues, jumpRequest: String?, onJumped: () -> Unit) {
    val c = TayTheme.colors
    val payload = state.payload ?: return
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var activeId by remember { mutableStateOf<String?>(null) }
    var transcriptOpen by rememberSaveable { mutableStateOf(state.candidates.size <= 3) }
    val wide = isExpandedWidth
    val sourceMatched = remember(payload, state.candidates.size) {
        ReviewLogic.computeSpans(payload.transcript, payload.extraction.candidates.map { it.candidateId to it.sourceText }, payload.extraction.discardedText).first
            .mapNotNull { it.candidateId }.toSet()
    }
    val rows: List<ReviewRow> = remember(state.candidates, state.expenses, state.celebrations, wide) {
        buildList {
            add(ReviewRow.Header)
            if (!wide) add(ReviewRow.TranscriptRow)
            state.candidates.forEachIndexed { i, cd -> add(ReviewRow.Task(cd, i)) }
            if (state.expenses.isNotEmpty()) { add(ReviewRow.ExpensesTitle); state.expenses.forEachIndexed { i, x -> add(ReviewRow.Expense(x, i)) } }
            if (state.celebrations.isNotEmpty()) { add(ReviewRow.CelebrationsTitle); state.celebrations.forEachIndexed { i, d -> add(ReviewRow.Celebration(d, i)) } }
        }
    }
    fun jumpTo(candidateId: String) {
        val idx = rows.indexOfFirst { it.key == "task-$candidateId" || it.key == "exp-$candidateId" || it.key == "cel-$candidateId" }
        if (idx >= 0) scope.launch { listState.animateScrollToItem(idx) }
    }
    androidx.compose.runtime.LaunchedEffect(jumpRequest) { jumpRequest?.let { jumpTo(it); onJumped() } }
    val transcript: @Composable () -> Unit = {
        TranscriptPanel(
            payload.transcript, state.candidates, payload.extraction.discardedText,
            sourceLabel = if (payload.source == CaptureSource.Voice) "Spoken in ${VoiceLanguages.label(payload.language)}" else "Typed",
            activeId = activeId, onActivate = { id -> activeId = id; jumpTo(id) },
            modifier = Modifier.semantics { contentDescription = "Transcript with highlighted tasks" },
        )
    }

    Row(Modifier.fillMaxSize().padding(padding)) {
        if (wide) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(AppDimensions.gutter)) {
                TayCard(contentPadding = 0.dp) { Column { CardHeader("Transcript", subtitle = "Highlights show where each task came from"); Column(Modifier.padding(16.dp)) { transcript() } } }
            }
        }
        ContentWidth(Modifier.weight(if (wide) 2f else 1f)) {
            LazyColumn(
                Modifier.fillMaxSize(), state = listState,
                contentPadding = PaddingValues(horizontal = AppDimensions.gutter, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                itemsIndexed(rows, key = { _, r -> r.key }) { _, row ->
                    when (row) {
                        ReviewRow.Header -> Header(state, payload, actions)
                        ReviewRow.TranscriptRow -> TayCard(contentPadding = 0.dp) {
                            Column {
                                Row(
                                    Modifier.fillMaxWidth().clickable(onClickLabel = if (transcriptOpen) "Collapse transcript" else "Expand transcript") { transcriptOpen = !transcriptOpen }.padding(16.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text("Transcript · ${ReviewLogic.wordCount(payload.transcript)} words", style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.semantics { heading() })
                                    Icon(if (transcriptOpen) Lucide.ChevronUp else Lucide.ChevronDown, null, tint = c.subtle)
                                }
                                if (transcriptOpen) { TayDivider(); Column(Modifier.padding(16.dp)) { transcript() } }
                            }
                        }
                        is ReviewRow.Task -> {
                            val cd = row.c
                            if (cd.savedTaskId != null) SavedRow(cd.title.trim().ifBlank { "Task ${row.index + 1}" })
                            else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                              KindBar(ItemKind.Task, { actions.changeKind(cd.candidateId, it) }, enabled = !state.saving)
                              CandidateCard(
                                draft = cd, index = row.index, total = state.candidates.size, active = activeId == cd.candidateId,
                                categories = state.categories, people = state.people, canAssign = state.canAssign, showKind = state.showKind,
                                serverErrors = state.taskErrors[cd.candidateId].orEmpty(), sourceQuote = cd.candidateId !in sourceMatched, disabled = state.saving,
                                onEdit = { f, ch -> actions.editCandidate(cd.candidateId, f, ch) }, onReset = { actions.reset(cd.candidateId, it) },
                                onPickAlternative = { actions.pickAlternative(cd.candidateId, it) }, onSetDeadline = { actions.setDeadline(cd.candidateId, it) },
                                onChipDeadline = { actions.chipDeadline(cd.candidateId, it) },
                              )
                            }
                        }
                        ReviewRow.ExpensesTitle -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Lucide.Wallet, null, Modifier.size(20.dp), tint = c.brand)
                                Text("Expenses and income detected", style = MaterialTheme.typography.titleMedium, color = c.fg, modifier = Modifier.semantics { heading() })
                            }
                            Text("Saved to your Accounts, as personal or organizational", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                        is ReviewRow.Expense -> {
                            val x = row.x
                            if (state.savedExpenses.any { it.candidateId == x.candidateId }) SavedRow(x.description.ifBlank { "${if (x.type == EntryType.Income) "Income" else "Expense"} ${row.index + 1}" })
                            else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                KindBar(ReviewKinds.kindOf(x), { actions.changeKind(x.candidateId, it) }, enabled = !state.saving)
                                ExpenseDraftCard(
                                    x, row.index, state.expenses.size, onEdit = { f, ch -> actions.editExpense(x.candidateId, f, ch) }, mode = DraftCardMode.Include,
                                    serverErrors = state.expenseErrors[x.candidateId].orEmpty(), disabled = state.saving, showErrors = state.showErrors, showOwnership = true,
                                )
                            }
                        }
                        ReviewRow.CelebrationsTitle -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Lucide.Cake, null, Modifier.size(20.dp), tint = c.danger)
                                Text("Birthdays & anniversaries detected", style = MaterialTheme.typography.titleMedium, color = c.fg, modifier = Modifier.semantics { heading() })
                            }
                            Text("Saved to your private list of dates", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                        is ReviewRow.Celebration -> {
                            val d = row.d
                            if (state.savedCelebrations.any { it.candidateId == d.candidateId }) SavedRow(d.name.trim().ifBlank { "Date ${row.index + 1}" })
                            else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                KindBar(ReviewKinds.kindOf(d), { actions.changeKind(d.candidateId, it) }, enabled = !state.saving)
                                CelebrationDraftCard(
                                    d, row.index, state.celebrations.size, onChange = { ch -> actions.editCelebration(d.candidateId, ch) }, mode = CelebrationCardMode.Include,
                                    serverErrors = state.celebrationErrors[d.candidateId].orEmpty(), disabled = state.saving, showErrors = state.showErrors,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SavedRow(title: String) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().clip(AppShapes.card).background(c.successSoft).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Lucide.CircleCheck, null, Modifier.size(18.dp), tint = c.success)
        Text("Saved: $title", style = MaterialTheme.typography.bodyMedium, color = c.success, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Header(state: ReviewUiState, payload: ReviewPayload, actions: ReviewActions) {
    val c = TayTheme.colors
    val e = payload.extraction
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            "We found ${detailedSummary(state.candidates.size, state.expenses.kinds(), state.celebrations.size)} in ${if (payload.source == CaptureSource.Voice) "what you said" else "your text"}. Check each one (you can change what it is), then save. Nothing is saved until you confirm.",
            style = MaterialTheme.typography.bodyMedium, color = c.muted,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            ProviderBadge(e.provider ?: "heuristic")
            Text("Model ${e.modelVersion} · Prompt ${e.promptVersion} · ${e.latencyMs} ms", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
        if (payload.draftId != null && payload.capturedAt != null) {
            InfoBanner("Captured offline on ${Format.date(payload.capturedAt, withTime = true)}. The assistant extracted these when you reconnected.", icon = Lucide.CloudOff)
        }
        if (!state.online) InfoBanner(
            if (state.celebrations.isNotEmpty()) "You're offline. Tasks and expenses will be stored on this device and synced later; birthdays and anniversaries can only be saved once you're back online."
            else "You're offline. Saving will store the items on this device and sync later.",
            tone = Tone.Warning, icon = Lucide.CloudOff,
        )
        if (state.candidates.isNotEmpty() && state.candidates.all { it.include && ReviewLogic.lowestConfidence(it.original) < ConfidenceLevel.LOW_THRESHOLD }) {
            InfoBanner("The assistant wasn't confident about these. Please review each one.", tone = Tone.Warning, icon = Lucide.TriangleAlert)
        }
        state.speechNotice?.let { InfoBanner(it, icon = Lucide.Volume2) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            TayButton("Accept all suggestions", actions.acceptAll, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !state.saving, leadingIcon = Lucide.Sparkles)
            TayButton("Edit transcript", actions.editTranscript, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !state.saving, leadingIcon = Lucide.PencilLine)
            TayButton("Discard", actions.askDiscard, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !state.saving, leadingIcon = Lucide.Trash2)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReviewFooter(state: ReviewUiState, actions: ReviewActions, onJump: (String) -> Unit) {
    val c = TayTheme.colors
    val n = state.candidates.size
    val m = state.expenses.size
    val k = state.celebrations.size
    val selection = listOfNotNull(
        if (n > 0) "${state.selectedTasks} of $n task${if (n == 1) "" else "s"}" else null,
        if (m > 0) "${state.selectedExpenses} of $m money entr${if (m == 1) "y" else "ies"}" else null,
        if (k > 0) "${state.selectedCelebrations} of $k date${if (k == 1) "" else "s"}" else null,
    ).joinToString(" · ") + " selected"
    Column(
        Modifier.fillMaxWidth().background(c.surface).border(1.dp, c.border).navigationBarsPadding().padding(horizontal = AppDimensions.gutter, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        state.error?.let { InfoBanner(it, tone = Tone.Danger, icon = Lucide.TriangleAlert) }
        Text(selection, style = MaterialTheme.typography.labelLarge, color = c.fg, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        val issues = state.issues
        if (issues.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.semantics { contentDescription = "Needs attention before saving" }) {
                issues.forEach { iss ->
                    Row(
                        Modifier.heightIn(min = 36.dp).clip(AppShapes.chip).background(c.warningSoft)
                            .clickable(onClickLabel = "Go to ${iss.label}") { onJump(iss.candidateId) }.padding(horizontal = 10.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Lucide.TriangleAlert, null, Modifier.size(12.dp), tint = c.warning)
                        Text(iss.label, style = MaterialTheme.typography.labelMedium, color = c.warning)
                    }
                }
            }
        }
        if (state.selectedTasks + state.selectedExpenses + state.selectedCelebrations == 0) Text("Select at least one item to save.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        TayButton(
            if (state.saving) "Saving…" else "Save ${state.selectedSummary}", actions.save, Modifier.fillMaxWidth(),
            size = ButtonSize.Lg, loading = state.saving, enabled = !state.blocked && !state.saving,
        )
    }
}

@Composable
private fun DoneState(state: ReviewUiState, nav: ReviewNav, modifier: Modifier) {
    val c = TayTheme.colors
    val queued = state.queuedSaves > 0
    val tasks = state.savedTasks
    val exps = state.savedExpenses
    val dates = state.savedCelebrations
    val destinations = state.destinations
    val onlyOne = destinations.size == 1
    ContentWidth(maxWidth = AppDimensions.FormMaxWidth) {
        Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(AppDimensions.gutter), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            TayCard {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(if (queued) Lucide.CloudOff else Lucide.CircleCheck, null, Modifier.size(40.dp), tint = if (queued) c.warning else c.success)
                    Text(
                        "${state.savedSummary} ${if (queued) "saved on this device" else "saved"}",
                        style = MaterialTheme.typography.titleLarge, color = c.fg, textAlign = TextAlign.Center,
                        modifier = Modifier.semantics { heading(); liveRegion = LiveRegionMode.Polite },
                    )
                    if (queued) Text("${state.queuedSaves} will be sent to the server when you're back online.", style = MaterialTheme.typography.bodyMedium, color = c.muted, textAlign = TextAlign.Center)
                }
            }
            if (tasks.isNotEmpty()) DoneGroup(Destination.Tasks) {
                tasks.forEachIndexed { i, t ->
                    if (i > 0) TayDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(t.title.ifBlank { "Task ${i + 1}" }, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (t.queued) TayButton("Waiting to sync", nav.toSync, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                        else TayButton("Open", { nav.toTask(t.id) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                    }
                }
            }
            if (exps.isNotEmpty()) DoneGroup(Destination.Accounts) {
                exps.forEachIndexed { i, x ->
                    if (i > 0) TayDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (x.type == EntryType.Income) Lucide.Banknote else Lucide.Wallet, null, Modifier.size(16.dp), tint = c.subtle)
                        Column(Modifier.weight(1f)) {
                            Text(x.description, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(
                                "${if (x.type == EntryType.Income) "Income" else "Expense"} · ${if (x.ownership == Ownership.Organizational) "Organizational" else "Personal"}",
                                style = MaterialTheme.typography.labelMedium, color = c.subtle,
                            )
                        }
                        Text((if (x.type == EntryType.Income) "+" else "") + ExpenseRules.money(x.amount, x.currency), style = MaterialTheme.typography.labelLarge, color = c.fg)
                    }
                    if (x.queued) Text("Waiting to sync", Modifier.padding(start = 40.dp, bottom = 8.dp), style = MaterialTheme.typography.labelMedium, color = c.warning)
                }
            }
            if (dates.isNotEmpty()) DoneGroup(Destination.Dates) {
                dates.forEachIndexed { i, d ->
                    if (i > 0) TayDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Lucide.Cake, null, Modifier.size(16.dp), tint = c.subtle)
                        Text(d.name.ifBlank { "Date ${i + 1}" }, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            // One button per place the items went to; the first of them is the main action.
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton("Capture more", nav.toCapture, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Mic)
                destinations.forEachIndexed { i, d ->
                    val variant = if (i == 0 || onlyOne) ButtonVariant.Primary else ButtonVariant.Secondary
                    when (d) {
                        Destination.Dates -> TayButton("Go to Birthdays & anniversaries", nav.toCelebrations, variant = variant, leadingIcon = Lucide.Cake)
                        Destination.Accounts -> TayButton("Go to Accounts", nav.toExpenses, variant = variant, leadingIcon = Lucide.Wallet)
                        Destination.Tasks -> TayButton("Go to Tasks", nav.toTasks, variant = variant, leadingIcon = Lucide.ListChecks)
                    }
                }
            }
        }
    }
}

/** A saved group on the done screen, headed by where it went ("Saved to Accounts"). */
@Composable
private fun DoneGroup(destination: Destination, content: @Composable () -> Unit) {
    val c = TayTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Saved to ${destination.label}", style = MaterialTheme.typography.labelLarge, color = c.muted, modifier = Modifier.semantics { heading() })
        TayCard(contentPadding = 0.dp) { Column { content() } }
    }
}
