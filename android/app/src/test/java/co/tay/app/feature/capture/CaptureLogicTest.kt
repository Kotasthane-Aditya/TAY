package co.tay.app.feature.capture

import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.DraftStatus
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.core.network.TayJson
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CaptureLogicTest {
    private val extraction = ExtractResponse(
        extractionId = "ex-1", provider = "gemini",
        candidates = listOf(TaskCandidate("c1", "send the report", actionItem = ScoredString("Send the report", 0.9)), TaskCandidate("c2")),
        expenses = listOf(ExpenseCandidate("e1")),
    )

    private fun draft(status: String = DraftStatus.READY, json: String? = TayJson.encodeToString(extraction)) = DraftEntity(
        id = "d1", source = "voice", transcript = "send the report and spent 450 on a cab", language = "hi-IN", durationMs = 5000,
        referenceTime = "2026-11-17T10:00:00Z", timezone = "Asia/Kolkata", createdAt = "2026-11-17T10:00:00Z", status = status, extractionJson = json,
    )

    @Test fun aReadyDraftBecomesAReviewPayload() {
        val p = CaptureDrafts.toPayload(draft())
        assertNotNull(p)
        assertEquals("d1", p!!.draftId); assertEquals("hi-IN", p.language); assertEquals(CaptureSource.Voice, p.source)
        assertEquals(2, p.taskCount); assertEquals(1, p.expenseCount); assertEquals("ex-1", p.extraction.extractionId)
        assertEquals("2026-11-17T10:00:00Z", p.capturedAt)
    }

    @Test fun draftsThatAreNotReadyOrCorruptAreNotReviewable() {
        assertNull(CaptureDrafts.toPayload(draft(status = DraftStatus.AWAITING, json = null)))
        assertNull(CaptureDrafts.toPayload(draft(status = DraftStatus.FAILED)))
        assertNull(CaptureDrafts.toPayload(draft(json = "{not json")))
        assertNull(CaptureDrafts.toPayload(draft(json = null)))
    }

    @Test fun summaryCountsWhatWasFound() {
        val s = CaptureDrafts.summary(draft())
        assertTrue(s.readyForReview); assertEquals(2, s.tasks); assertEquals(1, s.expenses)
        val waiting = CaptureDrafts.summary(draft(status = DraftStatus.AWAITING, json = null))
        assertTrue(waiting.awaiting); assertEquals(0, waiting.tasks); assertFalse(waiting.readyForReview)
    }

    @Test fun onlyTextCanBeQueuedOffline() {
        assertFalse(CaptureDrafts.canQueue("")); assertFalse(CaptureDrafts.canQueue("  a "))
        assertTrue(CaptureDrafts.canQueue("buy milk"))
    }

    @Test fun reviewSummaryWording() {
        assertEquals("1 task", reviewSummary(1, 0)); assertEquals("2 tasks", reviewSummary(2, 0))
        assertEquals("1 expense", reviewSummary(0, 1)); assertEquals("2 tasks & 1 expense", reviewSummary(2, 1))
    }

    @Test fun reviewSummaryCountsBirthdaysAndAnniversariesAsDates() {
        assertEquals("1 date", reviewSummary(0, 0, 1)); assertEquals("3 dates", reviewSummary(0, 0, 3))
        assertEquals("1 task & 1 date", reviewSummary(1, 0, 1)); assertEquals("1 expense & 2 dates", reviewSummary(0, 1, 2))
        assertEquals("2 tasks, 1 expense & 1 date", reviewSummary(2, 1, 1))
        assertEquals("0 tasks", reviewSummary(0, 0, 0))
    }

    @Test fun payloadAndDraftCountDates() {
        val e = ExtractResponse(celebrations = listOf(CelebrationCandidate("d1", name = "Aditya", month = 12, day = 31), CelebrationCandidate("d2", name = "Priya", month = 2, day = 14)))
        val p = ReviewPayload(e, "t", "en-IN", CaptureSource.Text)
        assertEquals(2, p.celebrationCount); assertEquals(0, p.taskCount); assertEquals(0, p.expenseCount)
        // an older server (or an older stored draft) has no `celebrations`
        assertEquals(0, TayJson.decodeFromString<ExtractResponse>("""{"extractionId":"x","candidates":[]}""").celebrations.size)
    }

    @Test fun languagePickerFallsBackToASupportedLanguage() {
        assertEquals("hi-IN", VoiceLanguages.resolve("hi-IN", "en-IN"))
        assertEquals("fr-FR", VoiceLanguages.resolve(null, "fr-FR"))
        assertEquals("en-IN", VoiceLanguages.resolve("xx-XX", "yy-YY"))
        assertEquals("Español", VoiceLanguages.label("es-ES"))
    }
}
