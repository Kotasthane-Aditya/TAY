package co.tay.app.feature.tasks.voice

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechController
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ScoredNumber
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Ownership
import co.tay.app.domain.model.Team
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.feature.capture.CaptureSource
import co.tay.app.feature.capture.FakeAudioRecorder
import co.tay.app.feature.capture.ReviewSession
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/** The routing rule of smart capture on New task: one task fills the form, anything else goes to the review, nothing is a friendly message. */
class SmartCaptureRouteTest {
    private fun task(id: String) = TaskCandidate(candidateId = id, sourceText = id, actionItem = ScoredString("Do $id", 0.9))
    private fun money(id: String, type: EntryType = EntryType.Expense, ownership: Ownership? = null) =
        ExpenseCandidate(candidateId = id, sourceText = id, amount = ScoredNumber(450.0, 0.9), type = type, ownership = ownership)
    private fun date(id: String) = CelebrationCandidate(candidateId = id, kind = "birthday", name = "Priya", month = 3, day = 12)

    @Test fun `exactly one task and nothing else fills the form`() {
        val r = SmartCapture.route(ExtractResponse(candidates = listOf(task("t1"))))
        assertEquals("t1", (r as SmartRoute.FillForm).candidate.candidateId)
    }

    @Test fun `two tasks go to the review`() {
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(candidates = listOf(task("t1"), task("t2")))))
    }

    @Test fun `an expense alone goes to the review`() {
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(expenses = listOf(money("e1")))))
    }

    @Test fun `income alone goes to the review`() {
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(expenses = listOf(money("e1", EntryType.Income)))))
    }

    @Test fun `a birthday or anniversary alone goes to the review`() {
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(celebrations = listOf(date("d1")))))
    }

    @Test fun `one task plus anything else goes to the review`() {
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(candidates = listOf(task("t1")), expenses = listOf(money("e1")))))
        assertEquals(SmartRoute.Review, SmartCapture.route(ExtractResponse(candidates = listOf(task("t1")), celebrations = listOf(date("d1")))))
    }

    @Test fun `nothing recognised is its own route`() {
        assertEquals(SmartRoute.NothingFound, SmartCapture.route(ExtractResponse()))
        // Small talk the assistant discarded is still nothing to file.
        assertEquals(SmartRoute.NothingFound, SmartCapture.route(ExtractResponse(discardedText = "hello there")))
    }

    @Test fun `the summary tells the kinds and falls back to the account type for ownership`() {
        val r = ExtractResponse(
            candidates = listOf(task("t1"), task("t2")),
            expenses = listOf(money("e1"), money("e2", EntryType.Income, Ownership.Organizational)),
            celebrations = listOf(date("d1")),
        )
        assertEquals("2 tasks, 1 personal expense, 1 organizational income & 1 date", SmartCapture.summary(r, Ownership.Personal))
        assertEquals("2 tasks, 1 organizational expense, 1 organizational income & 1 date", SmartCapture.summary(r, Ownership.Organizational))
    }
}

/** The New task box end to end through [TaskVoiceViewModel] with `smart = true`: what it asks for, what it opens, what it keeps. */
@OptIn(ExperimentalCoroutinesApi::class)
class TaskVoiceSmartViewModelTest {
    @get:Rule val main = MainDispatcherRule()

    private val speech = mockk<SpeechController>(relaxed = true) {
        every { finals } returns MutableSharedFlow()
        every { partial } returns MutableStateFlow("")
        every { level } returns MutableStateFlow(0f)
        every { issue } returns MutableStateFlow<SpeechIssue?>(null)
        every { state } returns MutableStateFlow(SpeechState.Idle)
    }
    private val voice = mockk<VoiceFactory> {
        every { speechController() } returns speech
        every { audioRecorder() } returns FakeAudioRecorder()
        every { recognitionAvailable() } returns true
    }
    private val ai = mockk<AiRepository>(relaxed = true)
    private val lookup = mockk<LookupRepository>(relaxed = true) {
        every { people } returns MutableStateFlow(listOf(DirectoryEntry("karan", "Karan Mehta")))
        every { teams } returns MutableStateFlow(emptyList<Team>())
        every { designations } returns MutableStateFlow(emptyList<co.tay.app.domain.model.Designation>())
        every { categories } returns MutableStateFlow(listOf(Category("cat-fin", name = "Finance", prefix = "FIN")))
    }
    private fun session(type: AccountType) = mockk<SessionManager> { every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", language = "en-IN", accountType = type) }
    private val monitor = FakeNetworkMonitor(true)
    private val prefs = mockk<UserPreferences>(relaxed = true) { every { flow } returns flowOf(UiPrefs()) }
    private val review = ReviewSession(TayJson)

    private fun vm(online: Boolean = true, type: AccountType = AccountType.Individual): TaskVoiceViewModel {
        coEvery { ai.speechConfig() } returns AppResult.Failure(ApiError(ErrorKind.NotFound, "x", 404))
        monitor.setOnline(online)
        return TaskVoiceViewModel(ai, lookup, session(type), monitor, prefs, voice, review)
    }

    private fun task(id: String, title: String = "Call the bank") = TaskCandidate(candidateId = id, sourceText = title, actionItem = ScoredString(title, 0.9))
    private fun money(id: String, type: EntryType = EntryType.Expense) = ExpenseCandidate(candidateId = id, sourceText = id, amount = ScoredNumber(450.0, 0.9), type = type)

    @Test fun `exactly one task fills the form like before and shows what was understood`() = runTest {
        val req = slot<ExtractRequest>()
        coEvery { ai.extract(capture(req)) } returns AppResult.Success(ExtractResponse(candidates = listOf(task("t1"))))
        val v = vm()
        v.events.test {
            v.setText("Call the bank tomorrow")
            v.fill(smart = true)
            val fill = (awaitItem() as TaskVoiceEvent.Fill).fill
            assertEquals("Call the bank", fill.title)
        }
        assertTrue(req.captured.multi) // smart capture asks for everything in the sentence
        assertEquals("1 task", v.state.value.understood)
        assertNotNull(v.state.value.result)
        assertNull(review.payload.value) // nothing opened on the review screen
    }

    @Test fun `an expense opens the review with the extraction and clears the box`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(extractionId = "x1", expenses = listOf(money("e1"))))
        val v = vm()
        v.events.test {
            v.setText("Spent 450 on a cab")
            v.fill(smart = true)
            assertEquals(TaskVoiceEvent.OpenReview, awaitItem())
        }
        val payload = review.payload.value!!
        assertEquals("x1", payload.extraction.extractionId)
        assertEquals("Spent 450 on a cab", payload.transcript)
        assertEquals(CaptureSource.Text, payload.source)
        assertEquals("", v.state.value.voice.text)
        assertEquals("1 personal expense", v.state.value.understood)
        assertFalse(v.state.value.busy)
    }

    @Test fun `a business account summarises money that did not say its owner as organizational`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(expenses = listOf(money("e1", EntryType.Income))))
        val v = vm(type = AccountType.Business)
        v.events.test { v.setText("Client paid 5000"); v.fill(smart = true); awaitItem() }
        assertEquals("1 organizational income", v.state.value.understood)
    }

    @Test fun `two tasks open the review`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(candidates = listOf(task("t1"), task("t2", "Email Raj"))))
        val v = vm()
        v.events.test { v.setText("Call the bank and email Raj"); v.fill(smart = true); assertEquals(TaskVoiceEvent.OpenReview, awaitItem()) }
        assertEquals(2, review.payload.value!!.taskCount)
        assertEquals("2 tasks", v.state.value.understood)
    }

    @Test fun `nothing recognised shows a friendly message and keeps the text`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse())
        val v = vm()
        v.events.test {
            v.setText("hmm well okay then")
            v.fill(smart = true)
            expectNoEvents()
        }
        assertEquals("hmm well okay then", v.state.value.voice.text)
        assertTrue(v.state.value.message!!.contains("task") && v.state.value.message!!.contains("birthday"))
        assertNull(v.state.value.result); assertNull(v.state.value.understood)
        assertNull(review.payload.value)
        assertFalse(v.state.value.busy)
    }

    @Test fun `offline smart capture still fills the form as a task and says why`() = runTest {
        val v = vm(online = false)
        v.events.test {
            v.setText("Ask Karan to send the report")
            v.fill(smart = true)
            assertTrue((awaitItem() as TaskVoiceEvent.Fill).fill.basicRules)
        }
        coVerify(exactly = 0) { ai.extract(any()) }
        assertNotNull(v.state.value.message)
        assertNull(review.payload.value)
    }

    @Test fun `a real error is shown and the text stays`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Failure(ApiError(ErrorKind.Validation, "Text is too long", 400))
        val v = vm()
        v.events.test { v.setText("x".repeat(30)); v.fill(smart = true); expectNoEvents() }
        assertEquals("Text is too long", v.state.value.message)
        assertEquals("x".repeat(30), v.state.value.voice.text)
    }

    @Test fun `a too short sentence gets the smart hint and calls nothing`() = runTest {
        val v = vm()
        v.fill(smart = true)
        assertTrue(v.state.value.message!!.contains("expense"))
        coVerify(exactly = 0) { ai.extract(any()) }
    }

    @Test fun `the Assign tasks box is not smart - one task candidate, never the review`() = runTest {
        val req = slot<ExtractRequest>()
        coEvery { ai.extract(capture(req)) } returns AppResult.Success(ExtractResponse(candidates = listOf(task("t1")), expenses = listOf(money("e1"))))
        val v = vm()
        v.events.test { v.setText("Assign the report to Karan"); v.fill(); assertTrue(awaitItem() is TaskVoiceEvent.Fill) }
        assertFalse(req.captured.multi)
        assertNull(review.payload.value)
        assertNull(v.state.value.understood)
    }

    @Test fun `clear drops the summary too`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(candidates = listOf(task("t1"))))
        val v = vm()
        v.events.test { v.setText("Call the bank"); v.fill(smart = true); awaitItem() }
        assertNotNull(v.state.value.understood)
        v.clear()
        assertNull(v.state.value.understood); assertNull(v.state.value.result)
    }
}
