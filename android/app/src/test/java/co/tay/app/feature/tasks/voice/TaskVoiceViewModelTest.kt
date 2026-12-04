package co.tay.app.feature.tasks.voice

import app.cash.turbine.test
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechController
import co.tay.app.core.voice.SpeechIssue
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ScoredPriority
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Team
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.feature.capture.FakeAudioRecorder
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

/** The Assign tasks voice box: type or dictate a sentence, "Fill form" reads it, the form is filled, nothing is created. */
@OptIn(ExperimentalCoroutinesApi::class)
class TaskVoiceViewModelTest {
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
        every { people } returns MutableStateFlow(listOf(DirectoryEntry("karan", "Karan Mehta"), DirectoryEntry("sneha", "Sneha Iyer"), DirectoryEntry("anita", "Anita Desai")))
        every { teams } returns MutableStateFlow(emptyList<Team>())
        every { designations } returns MutableStateFlow(emptyList<co.tay.app.domain.model.Designation>())
        every { categories } returns MutableStateFlow(listOf(Category("cat-fin", name = "Finance", prefix = "FIN")))
    }
    private val session = mockk<SessionManager> { every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", language = "hi-IN") }
    private val monitor = FakeNetworkMonitor(true)
    private val prefs = mockk<UserPreferences>(relaxed = true) { every { flow } returns flowOf(UiPrefs()) }

    private fun vm(online: Boolean = true): TaskVoiceViewModel {
        coEvery { ai.speechConfig() } returns AppResult.Failure(ApiError(ErrorKind.NotFound, "x", 404))
        monitor.setOnline(online)
        return TaskVoiceViewModel(ai, lookup, session, monitor, prefs, voice)
    }

    private val said = "Assign quarterly compliance checklist to Karan and Sneha by Friday 5pm high priority"
    private fun candidate() = TaskCandidate(
        candidateId = "c1", sourceText = said, actionItem = ScoredString("Assign quarterly compliance checklist to Karan and Sneha", 0.9),
        deadline = CandidateDeadline(value = "2026-11-27T11:30:00Z", confidence = 0.9), priority = ScoredPriority(Priority.High, 0.9),
    )

    @Test fun `fill reads the sentence, matches the people and clears the box`() = runTest {
        val req = slot<ExtractRequest>()
        coEvery { ai.extract(capture(req)) } returns AppResult.Success(ExtractResponse(provider = "gemini", candidates = listOf(candidate())))
        val v = vm()
        v.events.test {
            v.setText(said)
            v.fill()
            val fill = (awaitItem() as TaskVoiceEvent.Fill).fill
            assertEquals("Quarterly compliance checklist", fill.title)
            assertEquals(setOf("karan", "sneha"), fill.assigneeIds)
            assertEquals(Priority.High, fill.priority)
            assertNotNull(fill.due)
            assertFalse(fill.basicRules)
            assertFalse(fill.viaVoice)
        }
        assertEquals("text", req.captured.source)
        assertEquals("hi-IN", req.captured.language) // typed text uses the profile language, like the quick-add
        assertFalse(req.captured.multi)
        assertEquals(said, req.captured.text)
        assertEquals("", v.state.value.voice.text)
        assertFalse(v.state.value.busy)
        assertNotNull(v.state.value.result)
    }

    @Test fun `offline the built-in rules still fill the form without calling the assistant`() = runTest {
        val v = vm(online = false)
        v.events.test {
            v.setText("Ask Anita to submit the weekly report")
            v.fill()
            val fill = (awaitItem() as TaskVoiceEvent.Fill).fill
            assertTrue(fill.basicRules)
            assertEquals("Submit the weekly report", fill.title)
            assertEquals(setOf("anita"), fill.assigneeIds)
        }
        coVerify(exactly = 0) { ai.extract(any()) }
    }

    @Test fun `when the assistant is unavailable the built-in rules take over`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Failure(ApiError(ErrorKind.AiUnavailable, "down", 503))
        val v = vm()
        v.events.test {
            v.setText(said)
            v.fill()
            val fill = (awaitItem() as TaskVoiceEvent.Fill).fill
            assertTrue(fill.basicRules)
            assertEquals(setOf("karan", "sneha"), fill.assigneeIds)
            assertEquals(Priority.High, fill.priority) // "high priority" was said
        }
    }

    @Test fun `a real error is shown and the form is left alone`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Failure(ApiError(ErrorKind.Validation, "Text is too long", 400))
        val v = vm()
        v.events.test {
            v.setText(said)
            v.fill()
            expectNoEvents()
        }
        assertEquals("Text is too long", v.state.value.message)
        assertFalse(v.state.value.busy)
        assertEquals(said, v.state.value.voice.text) // kept, so it can be edited and tried again
    }

    @Test fun `nothing typed asks for a sentence and calls nothing`() = runTest {
        val v = vm()
        v.fill()
        assertNotNull(v.state.value.message)
        coVerify(exactly = 0) { ai.extract(any()) }
        v.setText("Ask Anita")
        assertNull(v.state.value.message) // typing dismisses the hint
    }

    @Test fun `clear empties the box the message and the summary`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(candidates = listOf(candidate())))
        val v = vm()
        v.setText(said); v.fill()
        assertNotNull(v.state.value.result)
        v.setText("again"); v.clear()
        assertEquals("", v.state.value.voice.text)
        assertNull(v.state.value.result); assertNull(v.state.value.message)
    }

    @Test fun `without assign rights the names stay in the title and nobody is assigned`() = runTest {
        coEvery { ai.extract(any()) } returns AppResult.Success(ExtractResponse(candidates = listOf(candidate())))
        val v = vm()
        v.events.test {
            v.setText(said)
            v.fill(matchPeople = false)
            val fill = (awaitItem() as TaskVoiceEvent.Fill).fill
            assertTrue(fill.assigneeIds.isEmpty())
            assertEquals("Assign quarterly compliance checklist to Karan and Sneha", fill.title)
            assertEquals(Priority.High, fill.priority)
        }
    }

    @Test fun `the empty hint for a plain task does not talk about assigning`() = runTest {
        val v = vm()
        v.fill(matchPeople = false)
        assertEquals("Type or say what the task is, e.g. “Send the Q3 report to finance by Friday 5pm”.", v.state.value.message)
    }
}
