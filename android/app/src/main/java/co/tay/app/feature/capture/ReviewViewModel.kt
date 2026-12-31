package co.tay.app.feature.capture

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Ids
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Ownership
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.ExpenseSource
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.repository.AiRepository
import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.data.remote.dto.AudienceTask
import co.tay.app.data.remote.dto.SuggestAssigneesRequest
import co.tay.app.feature.tasks.logic.Audience
import co.tay.app.feature.tasks.logic.AudienceInfo
import co.tay.app.feature.tasks.logic.AudienceStatus
import co.tay.app.feature.tasks.logic.TaskPermissions
import co.tay.app.domain.repository.CelebrationRepository
import co.tay.app.domain.repository.ExpenseRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.celebrations.CelebrationDraft
import co.tay.app.feature.celebrations.MyCelebrationRules
import co.tay.app.feature.expenses.ExpenseDraft
import co.tay.app.feature.expenses.ExpenseField
import co.tay.app.feature.expenses.ExpenseRules
import co.tay.app.feature.expenses.toDraft
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

enum class ReviewStatus { Empty, Review, Saving, Done }

data class SavedTask(val candidateId: String, val id: String, val title: String, val queued: Boolean)
data class SavedExpenseItem(
    val candidateId: String, val id: String, val description: String, val amount: Double, val currency: String, val queued: Boolean,
    /** Expense or income, personal or organizational: the done screen says where each one went. */
    val type: EntryType = EntryType.Expense, val ownership: Ownership = Ownership.Personal,
)

data class SavedCelebrationItem(val candidateId: String, val id: String, val name: String)

data class ReviewUiState(
    val status: ReviewStatus = ReviewStatus.Empty,
    val payload: ReviewPayload? = null,
    val candidates: List<CandidateDraft> = emptyList(),
    val expenses: List<ExpenseDraft> = emptyList(),
    /** Birthdays and anniversaries the assistant heard; saved to "My dates". */
    val celebrations: List<CelebrationDraft> = emptyList(),
    /** The assistant's own version of each date, to tell what the user changed. */
    val celebrationOriginals: List<CelebrationDraft> = emptyList(),
    val celebrationErrors: Map<String, Map<String, String>> = emptyMap(),
    val savedCelebrations: List<SavedCelebrationItem> = emptyList(),
    val error: String? = null,
    /** After the first save attempt, expense validation errors become visible. */
    val showErrors: Boolean = false,
    val taskErrors: Map<String, Map<String, String>> = emptyMap(),
    val expenseErrors: Map<String, Map<String, String>> = emptyMap(),
    val savedTasks: List<SavedTask> = emptyList(),
    val savedExpenses: List<SavedExpenseItem> = emptyList(),
    val online: Boolean = true,
    val userId: String = "",
    val canAssign: Boolean = false,
    /** Individual accounts choose Individual / Organizational per task; [defaultKind] is the list they were last looking at. */
    val showKind: Boolean = false,
    val defaultKind: TaskKind = TaskKind.Individual,
    val categories: List<Category> = emptyList(),
    val people: List<DirectoryEntry> = emptyList(),
    val speaking: Boolean = false,
    val speechNotice: String? = null,
    /** Personal for individual accounts, organizational for business ones: what a money card starts with when the sentence did not say. */
    val defaultOwnership: Ownership = Ownership.Personal,
    /** Set once the screen has gone to [autoDestination], so coming back to the done screen never bounces the user out again. */
    val destinationHandled: Boolean = false,
) {
    val queuedSaves: Int get() = savedTasks.count { it.queued } + savedExpenses.count { it.queued }
    /** "2 tasks, 1 personal expense & 1 organizational income" for what is ticked (the header and the save button). */
    val selectedSummary: String get() = detailedSummary(selectedTasks, expenses.filter { it.include }.kinds(), selectedCelebrations)
    /** The same for what was saved (the done screen). */
    val savedSummary: String get() = detailedSummary(savedTasks.size, savedExpenses.map { MoneyKind(it.type, it.ownership) }, savedCelebrations.size)
    /** The places the saved items went to, in a fixed order. */
    val destinations: List<Destination> get() = Destination.of(savedTasks.size, savedExpenses.size, savedCelebrations.size)
    /**
     * Where to go straight after saving: the one place everything went to, or null when the items went to several places (the done
     * screen then offers a button for each) or something is still waiting to sync (the screen has to say so).
     */
    val autoDestination: Destination? get() = if (status == ReviewStatus.Done && queuedSaves == 0 && !destinationHandled) destinations.singleOrNull() else null
    val issues: List<ReviewIssue> get() = ReviewLogic.issues(candidates, expenses, celebrations, savedCelebrations.map { it.candidateId }.toSet(), userId.takeIf { canAssign })
    /** The AI is still choosing who an included task is for. */
    val choosingPeople: Boolean get() = candidates.any { it.include && it.savedTaskId == null && it.audience.thinking }
    val selectedTasks: Int get() = candidates.count { it.include }
    val selectedExpenses: Int get() = expenses.count { it.include }
    val selectedCelebrations: Int get() = celebrations.count { it.include }
    val saving: Boolean get() = status == ReviewStatus.Saving
    val blocked: Boolean get() = choosingPeople || issues.isNotEmpty() || selectedTasks + selectedExpenses + selectedCelebrations == 0
    val editCount: Int get() = ReviewLogic.editCount(candidates, expenses, celebrations, celebrationOriginals)
}

@HiltViewModel
class ReviewViewModel @Inject constructor(
    private val session: ReviewSession,
    private val tasks: TaskRepository,
    private val expenses: ExpenseRepository,
    private val celebrationRepo: CelebrationRepository,
    private val ai: AiRepository,
    private val lookup: LookupRepository,
    private val auth: SessionManager,
    private val prefs: UserPreferences,
    private val monitor: NetworkMonitor,
    voice: VoiceFactory,
    @ApplicationScope private val appScope: CoroutineScope,
) : ViewModel() {
    private val speech = voice.speechOutput()
    /** Idempotency key per money card (candidate id), so a retry never creates a second entry. */
    private val clientIds = mutableMapOf<String, String>()
    private val user = auth.currentUser
    private val _state = MutableStateFlow(
        ReviewUiState(
            userId = user?.id.orEmpty(), canAssign = TaskPermissions.canPickAssignees(user), showKind = user?.isBusiness == false, online = monitor.isOnline.value,
            defaultOwnership = Ownership.defaultFor(user?.accountType),
        ),
    )
    val state: StateFlow<ReviewUiState> = _state.asStateFlow()

    init {
        session.payload.value?.let(::load)
        viewModelScope.launch { lookup.load() }
        viewModelScope.launch {
            val stored = user?.id?.let { id -> runCatching { prefs.taskKind(id) }.getOrNull() }
            val resolved = TaskKind.resolve(null, stored, user?.isBusiness == true)
            _state.update { s -> s.copy(defaultKind = resolved, candidates = s.candidates.map { if (it.kind == s.defaultKind) it.copy(kind = resolved) else it }) }
            // Leads without the assign permission are recognised from the directory, so it has to be there before asking.
            if (!_state.value.canAssign && user?.isBusiness == true) {
                runCatching { lookup.load() }
                _state.update { it.copy(canAssign = TaskPermissions.canPickAssignees(user, lookup.people.value)) }
            }
            suggestAudience(_state.value.candidates.map { it.candidateId })
        }
        viewModelScope.launch { lookup.categories.collect { c -> _state.update { it.copy(categories = c) } } }
        viewModelScope.launch { lookup.people.collect { p -> _state.update { it.copy(people = p.filter { e -> e.active }, canAssign = TaskPermissions.canPickAssignees(user, p)) } } }
        viewModelScope.launch { monitor.isOnline.collect { o -> _state.update { it.copy(online = o) } } }
        viewModelScope.launch { speech.speaking.collect { s -> _state.update { it.copy(speaking = s) } } }
        viewModelScope.launch { speech.notice.collect { n -> _state.update { it.copy(speechNotice = n) } } }
    }

    private fun load(p: ReviewPayload) {
        val uid = user?.id.orEmpty()
        _state.update {
            it.copy(
                status = if (p.taskCount + p.expenseCount + p.celebrationCount > 0) ReviewStatus.Review else ReviewStatus.Empty,
                payload = p,
                candidates = p.extraction.candidates.map { c -> ReviewLogic.toDraft(c, uid, it.defaultKind) },
                expenses = p.extraction.expenses.map { e -> e.toDraft(it.defaultOwnership) },
                celebrations = p.extraction.celebrations.mapIndexed { i, c -> MyCelebrationRules.fromCandidate(c, i) },
                celebrationOriginals = p.extraction.celebrations.mapIndexed { i, c -> MyCelebrationRules.fromCandidate(c, i) },
            )
        }
    }

    // ---------------------------------------------------------------- editing

    fun editCandidate(id: String, field: EditableField?, change: (CandidateDraft) -> CandidateDraft) = updateCandidates { c ->
        if (c.candidateId == id) ReviewLogic.edit(c, field, change) else c
    }

    /** Only me / only others / me and others. Without anyone to keep, the AI looks for the people. */
    fun chooseAudience(id: String, mode: AudienceMode) {
        val me = _state.value.userId
        editCandidate(id, EditableField.AssigneeIds) {
            it.copy(assigneeIds = Audience.apply(it.assigneeIds, mode, me), audience = AudienceInfo(), audienceMode = mode, audienceToken = 0)
        }
        val c = _state.value.candidates.firstOrNull { it.candidateId == id } ?: return
        if (Audience.lacksPeople(c.assigneeIds, mode, me)) suggestAudience(listOf(id), mode)
    }

    fun chooseAssignees(id: String, ids: List<String>) = editCandidate(id, EditableField.AssigneeIds) {
        it.copy(assigneeIds = ids, audience = AudienceInfo(), audienceMode = null, audienceToken = 0)
    }

    private var audienceSeq = 0

    /** Asks the AI who these tasks are for (one request for all of them). */
    fun suggestAudience(ids: List<String>, mode: AudienceMode? = null) {
        val s = _state.value
        if (!s.canAssign || !s.online) return
        val asked = s.candidates.filter { it.candidateId in ids && it.kind == TaskKind.Organizational && it.savedTaskId == null && it.title.trim().length >= 2 }.take(20)
        if (asked.isEmpty()) return
        val token = ++audienceSeq
        val askedIds = asked.map { it.candidateId }.toSet()
        fun patch(match: (CandidateDraft) -> Boolean, f: (CandidateDraft) -> CandidateDraft) = _state.update { st -> st.copy(candidates = st.candidates.map { if (match(it)) f(it) else it }) }
        patch({ it.candidateId in askedIds }) { it.copy(audience = AudienceInfo(AudienceStatus.Thinking), audienceMode = mode, audienceToken = token) }
        viewModelScope.launch {
            val request = SuggestAssigneesRequest(
                asked.map { AudienceTask(it.candidateId, it.title.trim(), it.description.take(5000).ifBlank { null }, it.sourceText.take(2000).ifBlank { null }) },
                mode, user?.language?.ifEmpty { null },
            )
            val answers = (ai.suggestAssignees(request) as? AppResult.Success)?.value?.suggestions.orEmpty().associateBy { it.key }
            patch({ it.audienceToken == token }) { c ->
                val a = answers[c.candidateId] ?: return@patch c.copy(audience = AudienceInfo(AudienceStatus.Failed))
                c.copy(assigneeIds = a.assigneeIds, audience = AudienceInfo.of(a), audienceMode = a.mode.takeIf { a.needsPeople })
            }
        }
    }

    fun resetField(id: String, field: EditableField) = updateCandidates { c -> if (c.candidateId == id) ReviewLogic.reset(c, field) else c }

    fun pickAlternative(id: String, iso: String) = updateCandidates { c -> if (c.candidateId == id) ReviewLogic.pickAlternative(c, iso) else c }
    fun setDeadline(id: String, iso: String?) = updateCandidates { c -> if (c.candidateId == id) ReviewLogic.setDeadline(c, iso) else c }
    fun chipDeadline(id: String, iso: String?) = updateCandidates { c -> if (c.candidateId == id) ReviewLogic.chipDeadline(c, iso) else c }

    private fun updateCandidates(f: (CandidateDraft) -> CandidateDraft) = _state.update { it.copy(candidates = it.candidates.map(f), error = null) }

    fun editExpense(id: String, field: ExpenseField?, change: (ExpenseDraft) -> ExpenseDraft) = _state.update { s ->
        s.copy(expenses = s.expenses.map { if (it.candidateId == id) it.edited(field, change) else it }, error = null)
    }

    /** Birthday / anniversary cards: any field, or the include toggle. */
    fun editCelebration(id: String, change: (CelebrationDraft) -> CelebrationDraft) = _state.update { s ->
        s.copy(celebrations = s.celebrations.map { if (it.candidateId == id) change(it) else it }, celebrationErrors = s.celebrationErrors - id, error = null)
    }

    /** "This is not a task, it is an expense": files the item as [to] (see [ReviewKinds.change]). Saved items stay as they are. */
    fun changeKind(id: String, to: ItemKind) = _state.update { s ->
        if (s.saving || s.candidates.any { it.candidateId == id && it.savedTaskId != null } || s.savedExpenses.any { it.candidateId == id } || s.savedCelebrations.any { it.candidateId == id }) return@update s
        val ctx = KindContext(
            userId = s.userId, taskKind = s.defaultKind, ownership = s.defaultOwnership,
            currency = runCatching { auth.organizationFlow.value?.currency }.getOrNull() ?: "INR",
        )
        val next = ReviewKinds.change(ReviewDrafts(s.candidates, s.expenses, s.celebrations), id, to, ctx)
        s.copy(
            candidates = next.tasks, expenses = next.expenses, celebrations = next.dates, error = null,
            taskErrors = s.taskErrors - id, expenseErrors = s.expenseErrors - id, celebrationErrors = s.celebrationErrors - id,
        )
    }

    fun acceptAll() = _state.update { s ->
        ReviewLogic.acceptAll(s.candidates, s.expenses).let { (c, e) -> s.copy(candidates = c, expenses = e, celebrations = ReviewLogic.acceptAllDates(s.celebrations)) }
    }

    // ---------------------------------------------------------------- read aloud

    fun toggleReadAloud() {
        val s = _state.value
        if (s.speaking) { speech.stop(); return }
        val text = ReviewLogic.readout(s.candidates, s.expenses, s.celebrations) { Format.date(it, withTime = true) }
        speech.speak(text, s.payload?.language)
    }

    fun clearSpeechNotice() = speech.clearNotice()

    // ---------------------------------------------------------------- save / discard

    fun save() {
        val s = _state.value
        if (s.status != ReviewStatus.Review) return
        if (s.blocked) {
            _state.update { it.copy(showErrors = true, error = if (it.choosingPeople) "The AI is still choosing who a task is for. Wait a moment, or choose it yourself." else if (it.selectedTasks + it.selectedExpenses + it.selectedCelebrations == 0) "Select at least one item to save." else "Fix the items listed below before saving.") }
            return
        }
        val payload = s.payload ?: return
        val extractionId = payload.extraction.extractionId
        _state.update { it.copy(status = ReviewStatus.Saving, error = null, showErrors = true, taskErrors = emptyMap(), expenseErrors = emptyMap(), celebrationErrors = emptyMap()) }
        viewModelScope.launch {
            // Anything already saved (earlier attempt) is skipped, so a retry never creates a duplicate.
            for (c in _state.value.candidates.filter { it.include && it.savedTaskId == null }) {
                val request = ReviewLogic.toCreateRequest(c, extractionId, payload.source, s.userId, sendKind = true)
                when (val r = tasks.create(request)) {
                    is AppResult.Success -> _state.update { st ->
                        st.copy(
                            candidates = st.candidates.map { if (it.candidateId == c.candidateId) it.copy(savedTaskId = r.value.data.id) else it },
                            savedTasks = st.savedTasks + SavedTask(c.candidateId, r.value.data.id, c.title.trim(), r.value.queued),
                        )
                    }
                    is AppResult.Failure -> {
                        _state.update { it.copy(status = ReviewStatus.Review, error = "Couldn't save: ${r.error.message}", taskErrors = it.taskErrors + (c.candidateId to r.error.fields)) }
                        return@launch
                    }
                }
            }
            for (x in _state.value.expenses.filter { it.include && it.candidateId !in _state.value.savedExpenses.map { e -> e.candidateId } }) {
                val amount = ExpenseRules.parseAmount(x.amount) ?: continue
                val request = CreateExpenseRequest(
                    // One idempotency key per card: a retry after a failure sends the same key, so the server never records it twice.
                    clientId = clientIds.getOrPut(x.candidateId) { Ids.uid("c") },
                    amount = amount, currency = x.currency, category = x.category, description = x.description.trim(), spentOn = x.spentOn,
                    paymentMethod = x.paymentMethod, merchant = x.merchant.trim().ifBlank { null },
                    source = if (payload.source == CaptureSource.Voice) ExpenseSource.Voice else ExpenseSource.Text,
                    extraction = x.extractionLink(extractionId),
                    ownership = x.ownership,
                )
                when (val r = expenses.create(request, x.type)) {
                    is AppResult.Success -> _state.update { st ->
                        st.copy(savedExpenses = st.savedExpenses + SavedExpenseItem(x.candidateId, r.value.data.id, r.value.data.description, r.value.data.amount, r.value.data.currency, r.value.queued, x.type, x.ownership))
                    }
                    is AppResult.Failure -> {
                        _state.update { it.copy(status = ReviewStatus.Review, error = "Couldn't save: ${r.error.message}", expenseErrors = it.expenseErrors + (x.candidateId to r.error.fields)) }
                        return@launch
                    }
                }
            }
            // Birthdays and anniversaries go to "My dates" (needs a connection: there is no offline queue for them). The server ignores
            // an exact duplicate, and a date saved earlier in this review is skipped, so a retry never doubles anything.
            for (d in _state.value.celebrations.filter { it.include && it.candidateId !in _state.value.savedCelebrations.map { x -> x.candidateId } }) {
                when (val r = celebrationRepo.create(MyCelebrationRules.toRequest(d.copy(source = "ai")))) {
                    is AppResult.Success -> _state.update { st -> st.copy(savedCelebrations = st.savedCelebrations + SavedCelebrationItem(d.candidateId, r.value.id, r.value.name)) }
                    is AppResult.Failure -> {
                        _state.update { it.copy(status = ReviewStatus.Review, error = "Couldn't save: ${r.error.message}", celebrationErrors = it.celebrationErrors + (d.candidateId to MyCelebrationRules.serverErrors(r.error.fields))) }
                        return@launch
                    }
                }
            }
            // Correction feedback powers the accuracy KPI: best effort, online only, and it outlives this screen.
            val feedback = ReviewLogic.feedback(extractionId, _state.value.candidates, _state.value.expenses, _state.value.celebrations)
            if (monitor.isOnline.value) appScope.launch { feedback.forEach { runCatching { ai.feedback(it) } } }
            payload.draftId?.let { runCatching { ai.deleteDraft(it) } }
            session.clear()
            _state.update { it.copy(status = ReviewStatus.Done) }
        }
    }

    /** Throws the extraction away (and its offline draft, as the web does; the dialog warns about it). */
    fun discard() {
        speech.stop()
        val draftId = _state.value.payload?.draftId
        viewModelScope.launch {
            draftId?.let { runCatching { ai.deleteDraft(it) } }
            session.clear()
            _state.update { ReviewUiState(userId = it.userId, canAssign = it.canAssign, showKind = it.showKind, defaultKind = it.defaultKind, online = it.online, categories = it.categories, people = it.people, defaultOwnership = it.defaultOwnership) }
        }
    }

    /** Hands the transcript back to the capture screen for editing; the extraction stays available there ("Continue reviewing"). */
    fun editTranscript() {
        val p = _state.value.payload ?: return
        speech.stop()
        session.requestEdit(ReviewSession.EditRequest(p.transcript, p.language, p.source))
    }

    fun stopSpeaking() = speech.stop()

    /** The screen has moved on to the single destination: do not do it again. */
    fun destinationHandled() = _state.update { it.copy(destinationHandled = true) }

    override fun onCleared() {
        speech.release()
    }
}
