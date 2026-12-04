package co.tay.app.feature.capture

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechOutput
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.ExpenseRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ReviewViewModelTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val session = ReviewSession(TayJson)
    private val tasks = mockk<TaskRepository>()
    private val expenses = mockk<ExpenseRepository>(relaxed = true)
    private val ai = mockk<AiRepository>(relaxed = true)
    private val created = mutableListOf<CreateTaskRequest>()

    private fun candidate(id: String, title: String) = TaskCandidate(id, title.lowercase(), actionItem = ScoredString(title, 0.9), deadline = CandidateDeadline("2026-12-01T12:30:00Z", "dec 1", 0.9))

    private fun vm(): ReviewViewModel {
        val lookup = mockk<LookupRepository>(relaxed = true) {
            every { categories } returns MutableStateFlow(emptyList())
            every { people } returns MutableStateFlow(emptyList())
        }
        val auth = mockk<SessionManager> { every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in") }
        val output = mockk<SpeechOutput>(relaxed = true) {
            every { speaking } returns MutableStateFlow(false)
            every { notice } returns MutableStateFlow(null)
        }
        val voice = mockk<VoiceFactory> { every { speechOutput() } returns output }
        return ReviewViewModel(session, tasks, expenses, ai, lookup, auth, mockk<co.tay.app.core.datastore.UserPreferences>(relaxed = true), FakeNetworkMonitor(true), voice, CoroutineScope(SupervisorJob() + dispatcher))
    }

    @Before fun setUp() {
        Dispatchers.setMain(dispatcher)
        coEvery { tasks.create(any()) } answers {
            val r = firstArg<CreateTaskRequest>(); created += r
            AppResult.Success(QueuedResult(Task(id = "srv-${created.size}", title = r.title), queued = false))
        }
        coEvery { ai.feedback(any()) } returns AppResult.Success(Unit)
    }

    @After fun tearDown() { Dispatchers.resetMain() }

    private fun open(vararg c: TaskCandidate, draftId: String? = null) =
        session.open(ReviewPayload(ExtractResponse(extractionId = "ex-1", candidates = c.toList()), "t", "en-IN", CaptureSource.Voice, draftId))

    @Test fun nothingToReviewWithoutAPayload() {
        assertEquals(ReviewStatus.Empty, vm().state.value.status)
    }

    @Test fun savingCreatesOnlyIncludedTasksWithCorrectionsAndSendsFeedbackForAll() {
        open(candidate("c1", "Send report"), candidate("c2", "Call Priya"), draftId = "draft-1")
        val vm = vm()
        vm.editCandidate("c1", EditableField.Title) { it.copy(title = "Send the report") }
        vm.editCandidate("c2", null) { it.copy(include = false) }
        vm.save()
        val s = vm.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(1, created.size)
        assertEquals("Send the report", created[0].title)
        assertEquals(listOf("title"), created[0].extraction?.corrections)
        coVerify(exactly = 1) { ai.feedback(match { it.candidateId == "c1" && it.accepted && it.corrections == listOf("title") }) }
        coVerify(exactly = 1) { ai.feedback(match { it.candidateId == "c2" && !it.accepted }) }
        coVerify { ai.deleteDraft("draft-1") }
        assertNull(session.payload.value)
    }

    @Test fun blockedReviewIsNeverSaved() {
        open(candidate("c1", "x"))
        val vm = vm()
        vm.editCandidate("c1", EditableField.Title) { it.copy(title = " ") }
        vm.save()
        assertTrue(created.isEmpty()); assertEquals(ReviewStatus.Review, vm.state.value.status); assertTrue(vm.state.value.showErrors)
        coVerify(exactly = 0) { tasks.create(any()) }
    }

    @Test fun partialFailureKeepsSavedTasksAndRetryNeverDuplicates() {
        open(candidate("c1", "First"), candidate("c2", "Second"))
        var fail = true
        coEvery { tasks.create(match { it.title == "Second" }) } answers {
            if (fail) AppResult.Failure(ApiError(ErrorKind.Validation, "Pick a valid date", fields = mapOf("dueAt" to "Invalid")))
            else AppResult.Success(QueuedResult(Task(id = "srv-2", title = "Second"), false))
        }
        val vm = vm()
        vm.save()
        var s = vm.state.value
        assertEquals(ReviewStatus.Review, s.status)
        assertTrue(s.error!!.startsWith("Couldn't save"))
        assertEquals("Invalid", s.taskErrors["c2"]?.get("dueAt"))
        assertEquals("srv-1", s.candidates.first { it.candidateId == "c1" }.savedTaskId)
        coVerify(exactly = 0) { ai.feedback(any()) } // feedback only after everything is saved
        fail = false
        vm.save()
        s = vm.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(listOf("First", "Second"), s.savedTasks.map { it.title })
        coVerify(exactly = 1) { tasks.create(match { it.title == "First" }) }
    }

    @Test fun queuedSavesAreReportedForTheOfflineMessage() {
        open(candidate("c1", "Offline task"))
        coEvery { tasks.create(any()) } returns AppResult.Success(QueuedResult(Task(id = "local_x", title = "Offline task"), queued = true))
        val vm = vm()
        vm.save()
        assertEquals(1, vm.state.value.queuedSaves)
    }

    @Test fun discardClearsTheSessionAndDeletesTheDraft() {
        open(candidate("c1", "x"), draftId = "d9")
        val vm = vm()
        vm.discard()
        assertNull(session.payload.value); assertEquals(ReviewStatus.Empty, vm.state.value.status)
        coVerify { ai.deleteDraft("d9") }
    }
}
