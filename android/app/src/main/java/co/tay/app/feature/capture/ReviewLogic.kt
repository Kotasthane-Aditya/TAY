package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.feature.tasks.logic.Audience
import co.tay.app.feature.tasks.logic.AudienceInfo
import co.tay.app.data.remote.dto.AiFeedbackRequest
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.ExtractionLink
import co.tay.app.data.remote.dto.FollowUpInput
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskSource
import co.tay.app.feature.celebrations.CelebrationDraft
import co.tay.app.feature.celebrations.MyCelebrationRules
import co.tay.app.feature.expenses.ExpenseDraft
import co.tay.app.feature.expenses.ExpenseField
import co.tay.app.feature.expenses.ExpenseRules
import java.time.DayOfWeek
import java.time.Instant
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/** Fields recorded as corrections (docs/03 §11). The wire names are what the API accepts. */
enum class EditableField(val wire: String) {
    Title("title"), Description("description"), DueAt("dueAt"), CategoryId("categoryId"), Tags("tags"), Priority("priority"),
    FollowUp("followUp"), AssigneeIds("assigneeIds"),
}

/** Editable copy of a [TaskCandidate]. Nothing is saved until the user confirms the review. */
data class CandidateDraft(
    val candidateId: String,
    val include: Boolean = true,
    val sourceText: String,
    val title: String,
    val description: String,
    val dueAt: String?,
    val categoryId: String?,
    val tags: List<String>,
    val priority: Priority,
    val assigneeIds: List<String>,
    /** Individual accounts only: file the task as Individual or Organizational (not an AI field, never a correction). */
    val kind: TaskKind = TaskKind.Individual,
    val followUpEnabled: Boolean,
    val followUpNote: String,
    val followUpDueAt: String?,
    val followUpUrgency: Priority,
    /** An ambiguous deadline must be explicitly confirmed before saving. */
    val deadlineConfirmed: Boolean,
    /** Fields the user changed from the AI suggestion (sent as correction feedback). */
    val corrections: List<EditableField> = emptyList(),
    val original: TaskCandidate,
    /** Set once this candidate was created (a retry after a partial failure never saves it twice). */
    val savedTaskId: String? = null,
    /** True when the user turned another kind of item into this task: it is not the assistant's suggestion any more. */
    val converted: Boolean = false,
    /** The AI's pick of who the task is for (organisation tasks). */
    val audience: AudienceInfo = AudienceInfo(),
    /** Set while the mode cannot be read from the assignees (others wanted, nobody chosen yet). */
    val audienceMode: AudienceMode? = null,
    /** Identifies the latest question to the AI, so a late answer never overwrites what the person decided. */
    val audienceToken: Int = 0,
) {
    fun edited(field: EditableField) = field in corrections
    fun modeFor(meId: String): AudienceMode = audienceMode ?: Audience.modeOf(assigneeIds, meId)
}

enum class IssueKind { Title, Deadline, People, FollowUpDate, FollowUpAfter, Expense, Celebration }

/** A blocking problem listed in the review footer; tapping it scrolls to [candidateId]'s card. */
data class ReviewIssue(val key: String, val kind: IssueKind, val label: String, val candidateId: String, val taskIndex: Int)

data class QuickDeadline(val label: String, val iso: String?)

data class TranscriptSpan(val start: Int, val end: Int, val candidateId: String?, val index: Int, val discarded: Boolean)

object ReviewLogic {
    const val MAX_TITLE = 200
    const val MAX_TAGS = 10
    const val MAX_TAG_LENGTH = 30

    fun toDraft(c: TaskCandidate, userId: String, kind: TaskKind = TaskKind.Individual) = CandidateDraft(
        candidateId = c.candidateId,
        sourceText = c.sourceText,
        title = c.actionItem.value,
        description = c.description.orEmpty(),
        dueAt = c.deadline.value,
        categoryId = c.category.categoryId,
        tags = c.tags.value,
        priority = c.priority.value,
        assigneeIds = listOf(userId),
        kind = kind,
        followUpEnabled = c.followUp.required,
        followUpNote = c.followUp.note.orEmpty(),
        followUpDueAt = c.followUp.dueAt,
        followUpUrgency = c.followUp.urgency ?: Priority.Medium,
        deadlineConfirmed = !c.deadline.ambiguous,
        original = c,
    )

    /** Applies [change] and records [field] as corrected (once). */
    fun edit(d: CandidateDraft, field: EditableField?, change: (CandidateDraft) -> CandidateDraft): CandidateDraft {
        val next = change(d)
        return if (field == null || field in d.corrections) next else next.copy(corrections = d.corrections + field)
    }

    /** "Reset to AI suggestion": restores the original value and removes the field from the corrections (undoes it for the KPI). */
    fun reset(d: CandidateDraft, field: EditableField): CandidateDraft {
        val o = d.original
        val restored = when (field) {
            EditableField.Title -> d.copy(title = o.actionItem.value)
            EditableField.Description -> d.copy(description = o.description.orEmpty())
            EditableField.DueAt -> d.copy(dueAt = o.deadline.value, deadlineConfirmed = !o.deadline.ambiguous)
            EditableField.CategoryId -> d.copy(categoryId = o.category.categoryId)
            EditableField.Tags -> d.copy(tags = o.tags.value)
            EditableField.Priority -> d.copy(priority = o.priority.value)
            EditableField.FollowUp -> d.copy(
                followUpEnabled = o.followUp.required, followUpNote = o.followUp.note.orEmpty(),
                followUpDueAt = o.followUp.dueAt, followUpUrgency = o.followUp.urgency ?: Priority.Medium,
            )
            EditableField.AssigneeIds -> d
        }
        return restored.copy(corrections = d.corrections - field)
    }

    /** The user picked one of the AI's own readings of an ambiguous phrase: that confirms rather than corrects. */
    fun pickAlternative(d: CandidateDraft, iso: String): CandidateDraft =
        if (iso == d.original.deadline.value) d.copy(dueAt = iso, deadlineConfirmed = true)
        else edit(d, EditableField.DueAt) { it.copy(dueAt = iso, deadlineConfirmed = true) }

    /** A manually entered date. */
    fun setDeadline(d: CandidateDraft, iso: String?): CandidateDraft = edit(d, EditableField.DueAt) { it.copy(dueAt = iso, deadlineConfirmed = true) }

    /** Quick chip: "No deadline" keeps the field empty and records nothing; any date counts as a correction. */
    fun chipDeadline(d: CandidateDraft, iso: String?): CandidateDraft =
        if (iso == null) d.copy(dueAt = null, deadlineConfirmed = true) else setDeadline(d, iso)

    /** Include toggles are not corrections; they only decide what is saved (and `accepted` in the feedback). */
    fun acceptAllDates(celebrations: List<CelebrationDraft>) = celebrations.map { it.copy(include = true) }

    fun acceptAll(candidates: List<CandidateDraft>, expenses: List<ExpenseDraft>) =
        candidates.map { it.copy(include = true) } to expenses.map { it.copy(include = true) }

    fun normalizeTag(raw: String): String = raw.trim().lowercase().replace(Regex("\\s+"), "-").removePrefix("#").take(MAX_TAG_LENGTH)

    /** Adds the comma/space separated tags in [raw] (lowercase, de-duplicated, max [MAX_TAGS]). */
    fun addTags(existing: List<String>, raw: String): List<String> {
        val out = existing.toMutableList()
        for (part in raw.split(',').map(::normalizeTag).filter { it.isNotEmpty() }) if (part !in out && out.size < MAX_TAGS) out += part
        return out
    }

    /** One-tap deadlines shown when the AI found none (docs/03 §4.1), in [now]'s time zone. */
    fun quickDeadlines(now: ZonedDateTime): List<QuickDeadline> {
        fun at(date: java.time.LocalDate, hour: Int) = date.atTime(hour, 0).atZone(now.zone)
        val today = now.toLocalDate()
        val todaySix = at(today, 18)
        val friday = if (today.dayOfWeek == DayOfWeek.FRIDAY && now.isBefore(todaySix)) todaySix else at(today.with(TemporalAdjusters.next(DayOfWeek.FRIDAY)), 18)
        return listOf(
            QuickDeadline("Today 6 PM", (if (todaySix.isAfter(now)) todaySix else at(today.plusDays(1), 18)).toInstant().toString()),
            QuickDeadline("Tomorrow 9 AM", at(today.plusDays(1), 9).toInstant().toString()),
            QuickDeadline("This Friday 6 PM", friday.toInstant().toString()),
            QuickDeadline("Next week", at(today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)), 9).toInstant().toString()),
            QuickDeadline("No deadline", null),
        )
    }

    // ---------------------------------------------------------------- validation (docs/03 §5.1)

    fun parse(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

    /** Follow-up due after the deadline (V4). Equal times are allowed. */
    fun followUpAfterDeadline(d: CandidateDraft): Boolean {
        if (!d.followUpEnabled) return false
        val f = parse(d.followUpDueAt) ?: return false
        val due = parse(d.dueAt) ?: return false
        return f.isAfter(due)
    }

    fun isPast(iso: String?, now: Instant): Boolean = parse(iso)?.isBefore(now) == true

    /** The server's own rule: halfway between now and the deadline. */
    fun halfway(now: Instant, dueAt: String?): String? {
        val due = parse(dueAt) ?: return null
        if (!due.isAfter(now)) return null
        return now.plusMillis(ChronoUnit.MILLIS.between(now, due) / 2).truncatedTo(ChronoUnit.MINUTES).toString()
    }

    /** [assignerId]: the user, when they may assign tasks to others (their organisation tasks then need somebody to be for). */
    fun issues(candidates: List<CandidateDraft>, expenses: List<ExpenseDraft>, celebrations: List<CelebrationDraft> = emptyList(), savedCelebrationIds: Set<String> = emptySet(), assignerId: String? = null): List<ReviewIssue> {
        val out = mutableListOf<ReviewIssue>()
        candidates.forEachIndexed { i, c ->
            if (!c.include || c.savedTaskId != null) return@forEachIndexed
            val n = i + 1
            if (c.title.isBlank()) out += ReviewIssue("${c.candidateId}-t", IssueKind.Title, "Task $n: add a title", c.candidateId, i)
            else if (c.title.trim().length > MAX_TITLE) out += ReviewIssue("${c.candidateId}-t", IssueKind.Title, "Task $n: title is too long (max $MAX_TITLE)", c.candidateId, i)
            if (!c.deadlineConfirmed) out += ReviewIssue("${c.candidateId}-d", IssueKind.Deadline, "Task $n: choose a deadline", c.candidateId, i)
            if (assignerId != null && c.kind == TaskKind.Organizational && !c.audience.thinking && Audience.lacksPeople(c.assigneeIds, c.modeFor(assignerId), assignerId))
                out += ReviewIssue("${c.candidateId}-p", IssueKind.People, "Task $n: choose who it is for", c.candidateId, i)
            if (c.followUpEnabled && c.followUpDueAt == null) out += ReviewIssue("${c.candidateId}-f", IssueKind.FollowUpDate, "Task $n: pick a follow-up date or turn it off", c.candidateId, i)
            else if (followUpAfterDeadline(c)) out += ReviewIssue("${c.candidateId}-fa", IssueKind.FollowUpAfter, "Task $n: follow-up is after the deadline", c.candidateId, i)
        }
        expenses.forEachIndexed { i, x ->
            if (!x.include) return@forEachIndexed
            val first = x.issues.entries.firstOrNull() ?: return@forEachIndexed
            out += ReviewIssue("${x.candidateId}-x", IssueKind.Expense, "${if (x.type == EntryType.Income) "Income" else "Expense"} ${i + 1}: ${first.value.replaceFirstChar { it.lowercase() }}", x.candidateId, -1)
        }
        celebrations.forEachIndexed { i, d ->
            if (!d.include || d.candidateId in savedCelebrationIds) return@forEachIndexed
            val first = MyCelebrationRules.issues(d).values.firstOrNull() ?: return@forEachIndexed
            out += ReviewIssue("${d.candidateId}-c", IssueKind.Celebration, "Date ${i + 1}: ${first.replaceFirstChar { it.lowercase() }}", d.candidateId, -1)
        }
        return out
    }

    // ---------------------------------------------------------------- confidence

    /** Lowest confidence among the fields the AI actually filled in (title, deadline, category, priority). */
    fun lowestConfidence(c: TaskCandidate): Double = listOfNotNull(
        c.actionItem.confidence,
        c.deadline.confidence.takeIf { c.deadline.value != null },
        c.category.confidence.takeIf { c.category.categoryId != null },
        c.priority.confidence,
    ).min()

    /** Card outline + "Please check": a field below 0.6 that the user has not edited, or an unresolved ambiguity. */
    fun needsAttention(d: CandidateDraft): Boolean {
        val o = d.original
        val low = (o.actionItem.confidence < ConfidenceLevel.LOW_THRESHOLD && !d.edited(EditableField.Title)) ||
            (o.deadline.value != null && o.deadline.confidence < ConfidenceLevel.LOW_THRESHOLD && !d.edited(EditableField.DueAt)) ||
            (o.category.categoryId != null && o.category.confidence < ConfidenceLevel.LOW_THRESHOLD && !d.edited(EditableField.CategoryId)) ||
            (o.priority.confidence < ConfidenceLevel.LOW_THRESHOLD && !d.edited(EditableField.Priority))
        return low || !d.deadlineConfirmed
    }

    // ---------------------------------------------------------------- saving

    fun toCreateRequest(d: CandidateDraft, extractionId: String, source: CaptureSource, userId: String, sendKind: Boolean = false): CreateTaskRequest = CreateTaskRequest(
        title = d.title.trim(),
        description = d.description.trim().ifEmpty { null },
        categoryId = d.categoryId,
        tags = d.tags,
        priority = d.priority,
        dueAt = d.dueAt,
        assigneeIds = d.assigneeIds.ifEmpty { listOf(userId) },
        kind = d.kind.takeIf { sendKind },
        source = if (source == CaptureSource.Voice) TaskSource.Voice else TaskSource.Form,
        followUp = if (d.followUpEnabled && d.followUpDueAt != null)
            FollowUpInput(d.followUpNote.trim().ifEmpty { "Follow up" }, d.followUpDueAt, d.followUpUrgency, aiGenerated = EditableField.FollowUp !in d.corrections)
        else null,
        // A task made from another kind of item was never suggested as a task: no link to the extraction.
        extraction = if (d.converted) null else ExtractionLink(extractionId, d.candidateId, d.corrections.map { it.wire }),
    )

    /**
     * One feedback event per candidate (included or not). Expense corrections are limited to names the endpoint accepts. An item the
     * user turned into another kind was not what the assistant suggested, so it is reported as not accepted.
     */
    fun feedback(extractionId: String, candidates: List<CandidateDraft>, expenses: List<ExpenseDraft>, celebrations: List<CelebrationDraft> = emptyList()): List<AiFeedbackRequest> =
        candidates.map { AiFeedbackRequest(extractionId, it.candidateId, it.corrections.map { f -> f.wire }, it.include && !it.converted) } +
            expenses.map { AiFeedbackRequest(extractionId, it.candidateId, ExpenseRules.feedbackCorrections(it.corrections), it.include && !it.converted) } +
            // The corrections list only knows task and expense fields, so a date reports just whether it was kept.
            celebrations.map { AiFeedbackRequest(extractionId, it.candidateId, emptyList(), it.include && !it.converted) }

    /** Number of reviewed edits, for the "unsaved changes" guard. */
    fun editCount(candidates: List<CandidateDraft>, expenses: List<ExpenseDraft>, celebrations: List<CelebrationDraft> = emptyList(), celebrationOriginals: List<CelebrationDraft> = emptyList()): Int =
        candidates.count { it.corrections.isNotEmpty() || !it.include || it.converted } + expenses.count { it.corrections.isNotEmpty() || !it.include || it.converted } +
            celebrations.count { d -> !d.include || d.converted || celebrationOriginals.firstOrNull { it.candidateId == d.candidateId }?.let { it != d.copy(include = true) } == true }

    // ---------------------------------------------------------------- transcript highlights (web TranscriptPanel)

    private fun findRange(haystack: String, needle: String, from: Int): Int {
        val n = needle.trim().lowercase()
        if (n.isEmpty()) return -1
        val h = haystack.lowercase()
        val i = h.indexOf(n, from.coerceAtMost(h.length))
        return if (i >= 0) i else h.indexOf(n)
    }

    private fun overlaps(spans: List<TranscriptSpan>, s: Int, e: Int) = spans.any { s < it.end && e > it.start }

    /**
     * Where each candidate's source text sits in the transcript (first unused occurrence, case-insensitive), plus the
     * ignored small talk. Candidates that cannot be found get no span (the card then quotes them instead).
     */
    fun computeSpans(transcript: String, sources: List<Pair<String, String>>, discardedText: String?): Pair<List<TranscriptSpan>, Boolean> {
        val out = mutableListOf<TranscriptSpan>()
        var cursor = 0
        sources.forEachIndexed { index, (id, text) ->
            val start = findRange(transcript, text, cursor)
            if (start < 0) return@forEachIndexed
            val end = start + text.trim().length
            if (overlaps(out, start, end)) return@forEachIndexed
            out += TranscriptSpan(start, end, id, index, discarded = false)
            cursor = end
        }
        var inline = false
        if (!discardedText.isNullOrBlank()) {
            val whole = discardedText.trim()
            val pieces = (listOf(whole) + discardedText.split(Regex("(?<=[.!?,])\\s+|\\s{2,}"))).map { it.trim() }.filter { it.isNotEmpty() }
            for (p in pieces) {
                val s = findRange(transcript, p, 0)
                if (s >= 0 && !overlaps(out, s, s + p.length)) {
                    out += TranscriptSpan(s, s + p.length, null, -1, discarded = true)
                    inline = true
                    if (p == whole) break
                }
            }
        }
        return out.sortedBy { it.start } to inline
    }

    fun wordCount(text: String) = text.trim().split(Regex("\\s+")).count { it.isNotEmpty() }

    // ---------------------------------------------------------------- read aloud

    /** What "Read aloud" says: a short, listenable summary of the tasks and expenses found. */
    fun readout(candidates: List<CandidateDraft>, expenses: List<ExpenseDraft>, celebrations: List<CelebrationDraft> = emptyList(), formatDue: (String) -> String): String {
        val parts = mutableListOf("I found ${detailedSummary(candidates.size, expenses.kinds(), celebrations.size)}.")
        candidates.forEachIndexed { i, c ->
            val bits = mutableListOf("Task ${i + 1}: ${c.title.ifBlank { "untitled" }}.")
            c.dueAt?.let { bits += "Due ${formatDue(it)}." }
            bits += "${c.priority.label} priority."
            if (c.followUpEnabled) bits += "With a follow-up."
            if (!c.include) bits += "Not included."
            parts += bits.joinToString(" ")
        }
        expenses.forEachIndexed { i, x ->
            parts += "${if (x.type == EntryType.Income) "Income" else "Expense"} ${i + 1}: ${x.description.ifBlank { "untitled" }}, ${x.amount} ${x.currency}, ${x.ownership.wire}."
        }
        celebrations.forEachIndexed { i, d ->
            val day = d.month?.let { m -> d.day.toIntOrNull()?.let { MyCelebrationRules.dayMonth(m, it) } }
            parts += "Date ${i + 1}: ${MyCelebrationRules.kindLabel(d.kind)} of ${d.name.ifBlank { "someone" }}${day?.let { " on $it" }.orEmpty()}.${if (d.include) "" else " Not included."}"
        }
        parts += "Nothing is saved until you confirm."
        return parts.joinToString(" ")
    }
}
