package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.CandidateFollowUp
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.feature.celebrations.MyCelebrationRules
import co.tay.app.data.remote.dto.DeadlineAlternative
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ScoredExpenseCategory
import co.tay.app.data.remote.dto.ScoredNumber
import co.tay.app.data.remote.dto.ScoredPriority
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.ScoredStrings
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskSource
import co.tay.app.feature.expenses.ExpenseField
import co.tay.app.feature.expenses.toDraft
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReviewLogicTest {
    private val candidate = TaskCandidate(
        candidateId = "c1", sourceText = "send the report by friday",
        actionItem = ScoredString("Send the report", 0.9), description = "Send the report to finance",
        deadline = CandidateDeadline("2026-11-20T12:30:00Z", "by friday", 0.84),
        tags = ScoredStrings(listOf("finance"), 0.7), priority = ScoredPriority(Priority.High, 0.9),
    )
    private fun draft(c: TaskCandidate = candidate) = ReviewLogic.toDraft(c, "me")

    @Test fun draftStartsFromTheSuggestionWithoutCorrections() {
        val d = draft()
        assertEquals("Send the report", d.title); assertEquals(listOf("me"), d.assigneeIds)
        assertTrue(d.corrections.isEmpty()); assertTrue(d.deadlineConfirmed); assertTrue(d.include)
    }

    @Test fun editingAFieldRecordsItOnce() {
        var d = draft()
        d = ReviewLogic.edit(d, EditableField.Title) { it.copy(title = "Send report") }
        d = ReviewLogic.edit(d, EditableField.Title) { it.copy(title = "Send the quarterly report") }
        d = ReviewLogic.edit(d, EditableField.Priority) { it.copy(priority = Priority.Low) }
        assertEquals(listOf(EditableField.Title, EditableField.Priority), d.corrections)
        assertEquals("Send the quarterly report", d.title)
    }

    @Test fun includeToggleIsNotACorrection() {
        val d = ReviewLogic.edit(draft(), null) { it.copy(include = false) }
        assertTrue(d.corrections.isEmpty()); assertFalse(d.include)
    }

    @Test fun resetRestoresTheSuggestionAndUndoesTheCorrection() {
        var d = ReviewLogic.edit(draft(), EditableField.Title) { it.copy(title = "x") }
        d = ReviewLogic.edit(d, EditableField.Tags) { it.copy(tags = listOf("a")) }
        d = ReviewLogic.reset(d, EditableField.Title)
        assertEquals("Send the report", d.title); assertEquals(listOf(EditableField.Tags), d.corrections)
    }

    @Test fun resetOfTheDeadlineRestoresTheAmbiguityState() {
        val amb = candidate.copy(deadline = CandidateDeadline("2026-11-24T12:30:00Z", "next tuesday", 0.55, ambiguous = true,
            alternatives = listOf(DeadlineAlternative("This coming Tuesday", "2026-11-24T12:30:00Z"), DeadlineAlternative("The week after", "2026-12-01T12:30:00Z"))))
        var d = draft(amb)
        assertFalse(d.deadlineConfirmed)
        d = ReviewLogic.pickAlternative(d, "2026-12-01T12:30:00Z")
        assertTrue(d.deadlineConfirmed); assertEquals(listOf(EditableField.DueAt), d.corrections)
        d = ReviewLogic.reset(d, EditableField.DueAt)
        assertFalse(d.deadlineConfirmed); assertTrue(d.corrections.isEmpty())
    }

    @Test fun pickingTheAisOwnReadingConfirmsWithoutCorrecting() {
        val amb = candidate.copy(deadline = CandidateDeadline("2026-11-24T12:30:00Z", "next tuesday", 0.55, ambiguous = true))
        val d = ReviewLogic.pickAlternative(draft(amb), "2026-11-24T12:30:00Z")
        assertTrue(d.deadlineConfirmed); assertTrue(d.corrections.isEmpty())
    }

    @Test fun noDeadlineChipRecordsNothingButADateDoes() {
        val none = candidate.copy(deadline = CandidateDeadline())
        val cleared = ReviewLogic.chipDeadline(draft(none), null)
        assertNull(cleared.dueAt); assertTrue(cleared.corrections.isEmpty())
        val dated = ReviewLogic.chipDeadline(draft(none), "2026-11-18T12:30:00Z")
        assertEquals(listOf(EditableField.DueAt), dated.corrections)
    }

    @Test fun acceptAllOnlyIncludesAndNeverConfirmsAmbiguousDeadlines() {
        val amb = candidate.copy(deadline = CandidateDeadline("2026-11-24T12:30:00Z", "next tuesday", 0.55, ambiguous = true))
        val (cs, _) = ReviewLogic.acceptAll(listOf(draft(amb).copy(include = false)), emptyList())
        assertTrue(cs[0].include); assertFalse(cs[0].deadlineConfirmed)
    }

    @Test fun blockingIssues() {
        val amb = candidate.copy(candidateId = "c2", deadline = CandidateDeadline("2026-11-24T12:30:00Z", "next tuesday", 0.55, ambiguous = true))
        val untitled = draft().copy(title = " ")
        val followNoDate = draft(candidate.copy(candidateId = "c3")).copy(followUpEnabled = true, followUpDueAt = null)
        val followLate = draft(candidate.copy(candidateId = "c4")).copy(followUpEnabled = true, followUpDueAt = "2026-11-25T00:00:00Z")
        val issues = ReviewLogic.issues(listOf(untitled, draft(amb), followNoDate, followLate), emptyList())
        assertEquals(listOf(IssueKind.Title, IssueKind.Deadline, IssueKind.FollowUpDate, IssueKind.FollowUpAfter), issues.map { it.kind })
        assertEquals("Task 1: add a title", issues[0].label)
        // excluded cards never block
        assertTrue(ReviewLogic.issues(listOf(untitled.copy(include = false)), emptyList()).isEmpty())
    }

    @Test fun expenseIssuesBlockToo() {
        val bad = ExpenseCandidate("e1", amount = ScoredNumber(0.0, 0.5), description = ScoredString("", 0.5), spentOn = ScoredString("2026-11-17", 0.5)).toDraft()
        val issues = ReviewLogic.issues(emptyList(), listOf(bad))
        assertEquals(1, issues.size); assertEquals(IssueKind.Expense, issues[0].kind)
    }

    @Test fun dateIssuesBlockOnlyWhenIncludedAndNotYetSaved() {
        val ok = MyCelebrationRules.fromCandidate(CelebrationCandidate("d1", name = "Aditya", month = 12, day = 31), 0)
        val noName = ok.copy(candidateId = "d2", name = " ")
        val badDay = ok.copy(candidateId = "d3", month = 2, day = "30")
        assertTrue(ReviewLogic.issues(emptyList(), emptyList(), listOf(ok)).isEmpty())
        val issues = ReviewLogic.issues(emptyList(), emptyList(), listOf(ok, noName, badDay))
        assertEquals(listOf("d2", "d3"), issues.map { it.candidateId }); assertTrue(issues.all { it.kind == IssueKind.Celebration })
        assertTrue(issues[0].label.startsWith("Date 2: "))
        assertTrue(ReviewLogic.issues(emptyList(), emptyList(), listOf(noName.copy(include = false))).isEmpty())
        assertTrue(ReviewLogic.issues(emptyList(), emptyList(), listOf(noName), savedCelebrationIds = setOf("d2")).isEmpty())
    }

    @Test fun datesCountAsEditsOnlyWhenChangedOrExcluded() {
        val a = MyCelebrationRules.fromCandidate(CelebrationCandidate("d1", name = "Aditya", month = 12, day = 31), 0)
        val b = MyCelebrationRules.fromCandidate(CelebrationCandidate("d2", name = "Priya", month = 2, day = 14), 1)
        val originals = listOf(a, b)
        assertEquals(0, ReviewLogic.editCount(emptyList(), emptyList(), originals, originals))
        assertEquals(2, ReviewLogic.editCount(emptyList(), emptyList(), listOf(a.copy(name = "Aditya K"), b.copy(include = false)), originals))
        assertEquals(listOf(true, true), ReviewLogic.acceptAllDates(listOf(a.copy(include = false), b)).map { it.include })
    }

    @Test fun datesGetFeedbackAndAreReadAloud() {
        val a = MyCelebrationRules.fromCandidate(CelebrationCandidate("d1", name = "Aditya", month = 12, day = 31), 0)
        val f = ReviewLogic.feedback("ex-1", emptyList(), emptyList(), listOf(a, a.copy(candidateId = "d2", include = false)))
        assertEquals(listOf(true, false), f.map { it.accepted }); assertTrue(f.all { it.corrections.isEmpty() })
        val text = ReviewLogic.readout(emptyList(), emptyList(), listOf(a)) { "x" }
        assertTrue("I found 1 date." in text); assertTrue("Date 1: Birthday of Aditya on" in text)
    }

    @Test fun halfwayIsMidwayBetweenNowAndTheDeadline() {
        val now = Instant.parse("2026-11-17T00:00:00Z")
        assertEquals("2026-11-17T12:00:00Z", ReviewLogic.halfway(now, "2026-11-18T00:00:00Z"))
        assertNull(ReviewLogic.halfway(now, "2026-11-16T00:00:00Z")); assertNull(ReviewLogic.halfway(now, null))
    }

    @Test fun createRequestCarriesProvenanceAndCorrections() {
        val d = ReviewLogic.edit(draft().copy(followUpEnabled = true, followUpDueAt = "2026-11-19T00:00:00Z", followUpNote = ""), EditableField.Title) { it.copy(title = " New ") }
        val r = ReviewLogic.toCreateRequest(d, "ex-1", CaptureSource.Voice, "me")
        assertEquals("New", r.title); assertEquals(TaskSource.Voice, r.source)
        assertEquals("ex-1", r.extraction?.extractionId); assertEquals("c1", r.extraction?.candidateId); assertEquals(listOf("title"), r.extraction?.corrections)
        assertEquals("Follow up", r.followUp?.note); assertTrue(r.followUp!!.aiGenerated)
        assertEquals(TaskSource.Form, ReviewLogic.toCreateRequest(d, "ex-1", CaptureSource.Text, "me").source)
    }

    @Test fun individualAccountsSendTheChosenKind() {
        val d = draft().copy(kind = co.tay.app.domain.model.TaskKind.Organizational)
        assertEquals(co.tay.app.domain.model.TaskKind.Organizational, ReviewLogic.toCreateRequest(d, "ex-1", CaptureSource.Text, "me", sendKind = true).kind)
        assertNull(ReviewLogic.toCreateRequest(d, "ex-1", CaptureSource.Text, "me").kind) // organisation accounts send none
        assertEquals(co.tay.app.domain.model.TaskKind.Individual, ReviewLogic.toDraft(candidate, "me").kind)
        assertEquals(co.tay.app.domain.model.TaskKind.Organizational, ReviewLogic.toDraft(candidate, "me", co.tay.app.domain.model.TaskKind.Organizational).kind)
    }

    @Test fun editedFollowUpIsNoLongerAiGeneratedAndDisabledFollowUpIsOmitted() {
        val edited = ReviewLogic.edit(draft().copy(followUpEnabled = true, followUpDueAt = "2026-11-19T00:00:00Z"), EditableField.FollowUp) { it }
        assertFalse(ReviewLogic.toCreateRequest(edited, "e", CaptureSource.Text, "me").followUp!!.aiGenerated)
        assertNull(ReviewLogic.toCreateRequest(draft().copy(followUpEnabled = true, followUpDueAt = null), "e", CaptureSource.Text, "me").followUp)
    }

    @Test fun feedbackIsSentForEveryCandidateWithAcceptedFlag() {
        val kept = ReviewLogic.edit(draft(), EditableField.Title) { it }
        val dropped = draft(candidate.copy(candidateId = "c2")).copy(include = false)
        val exp = ExpenseCandidate("e1").toDraft().edited(ExpenseField.Amount) { it }.edited(ExpenseField.Description) { it }
        val f = ReviewLogic.feedback("ex-1", listOf(kept, dropped), listOf(exp))
        assertEquals(listOf(true, false, true), f.map { it.accepted })
        assertEquals(listOf("title"), f[0].corrections)
        // the API only accepts task field names: expense-only corrections are filtered out
        assertEquals(listOf("description"), f[2].corrections)
    }

    @Test fun lowConfidenceNeedsAttentionUntilEdited() {
        val low = candidate.copy(actionItem = ScoredString("Do it", 0.4))
        assertTrue(ReviewLogic.needsAttention(draft(low)))
        assertFalse(ReviewLogic.needsAttention(ReviewLogic.edit(draft(low), EditableField.Title) { it }))
        assertFalse(ReviewLogic.needsAttention(draft()))
        assertEquals(0.4, ReviewLogic.lowestConfidence(low), 0.0)
    }

    @Test fun tagsAreNormalizedDeduplicatedAndCapped() {
        assertEquals(listOf("a", "b-c"), ReviewLogic.addTags(listOf("a"), "A, #b c ,"))
        assertEquals(10, ReviewLogic.addTags((1..9).map { "t$it" }, "x,y,z").size)
    }

    @Test fun transcriptSpansFollowTheSourceTextInOrder() {
        val transcript = "Um so send the report by Friday. Also call Priya. Thanks that's it"
        val (spans, inline) = ReviewLogic.computeSpans(transcript, listOf("c1" to "send the report by friday", "c2" to "call priya"), "Thanks that's it")
        assertEquals(listOf("c1", "c2", null), spans.map { it.candidateId })
        assertEquals("send the report by Friday".length, spans[0].end - spans[0].start)
        assertTrue(spans[2].discarded); assertTrue(inline)
    }

    @Test fun unmatchedOrOverlappingSourcesGetNoSpan() {
        val (spans, _) = ReviewLogic.computeSpans("buy milk today", listOf("a" to "buy milk", "b" to "milk today", "c" to "something else"), null)
        assertEquals(listOf("a"), spans.map { it.candidateId })
    }

    @Test fun quickDeadlinesAreComputedInTheUsersZone() {
        val zone = ZoneId.of("Asia/Kolkata")
        // Friday 9 AM: "this Friday" is today at 6 PM
        val fri = ZonedDateTime.of(2026, 11, 20, 9, 0, 0, 0, zone)
        val q = ReviewLogic.quickDeadlines(fri).associate { it.label to it.iso }
        assertEquals("2026-11-20T12:30:00Z", q["This Friday 6 PM"])
        assertEquals("2026-11-20T12:30:00Z", q["Today 6 PM"])
        assertEquals("2026-11-21T03:30:00Z", q["Tomorrow 9 AM"])
        assertEquals("2026-11-23T03:30:00Z", q["Next week"])
        assertNull(q["No deadline"])
        // Friday 8 PM: today 6 PM has passed -> tomorrow, and "this Friday" is next week
        val late = ReviewLogic.quickDeadlines(ZonedDateTime.of(2026, 11, 20, 20, 0, 0, 0, zone)).associate { it.label to it.iso }
        assertEquals("2026-11-21T12:30:00Z", late["Today 6 PM"]); assertEquals("2026-11-27T12:30:00Z", late["This Friday 6 PM"])
    }

    @Test fun readoutSummarisesWhatWasFound() {
        val text = ReviewLogic.readout(listOf(draft()), emptyList()) { "Friday" }
        assertTrue("I found 1 task." in text); assertTrue("Task 1: Send the report." in text)
        assertTrue("Due Friday." in text); assertTrue("High priority." in text); assertTrue(text.endsWith("Nothing is saved until you confirm."))
    }

    @Test fun editCountTracksReviewedEdits() {
        val d = ReviewLogic.edit(draft(), EditableField.Title) { it }
        assertEquals(2, ReviewLogic.editCount(listOf(d, draft(candidate.copy(candidateId = "c2")).copy(include = false)), emptyList()))
        assertEquals(0, ReviewLogic.editCount(listOf(draft()), emptyList()))
    }

    @Test fun confidenceLevels() {
        assertEquals(ConfidenceLevel.High, ConfidenceLevel.of(0.8)); assertEquals(ConfidenceLevel.Check, ConfidenceLevel.of(0.79))
        assertEquals(ConfidenceLevel.Check, ConfidenceLevel.of(0.6)); assertEquals(ConfidenceLevel.Low, ConfidenceLevel.of(0.59))
        assertNotNull(ConfidenceLevel.Low.spoken)
    }
}
