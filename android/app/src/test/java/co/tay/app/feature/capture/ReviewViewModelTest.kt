package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.data.remote.dto.AudienceSuggestion
import co.tay.app.data.remote.dto.SuggestAssigneesResponse
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechOutput
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.CelebrationRepository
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
    private var me = User(id = "me", name = "Me", email = "m@x.in")
    private val session = ReviewSession(TayJson)
    private val tasks = mockk<TaskRepository>()
    private val expenses = mockk<ExpenseRepository>(relaxed = true)
    private val celebrations = mockk<CelebrationRepository>()
    private val ai = mockk<AiRepository>(relaxed = true)
    private val savedDates = mutableListOf<SaveCelebrationRequest>()
    private val created = mutableListOf<CreateTaskRequest>()

    private fun candidate(id: String, title: String) = TaskCandidate(id, title.lowercase(), actionItem = ScoredString(title, 0.9), deadline = CandidateDeadline("2026-12-01T12:30:00Z", "dec 1", 0.9))

    private fun vm(): ReviewViewModel {
        val lookup = mockk<LookupRepository>(relaxed = true) {
            every { categories } returns MutableStateFlow(emptyList())
            every { people } returns MutableStateFlow(emptyList())
        }
        val auth = mockk<SessionManager> { every { currentUser } returns me }
        val output = mockk<SpeechOutput>(relaxed = true) {
            every { speaking } returns MutableStateFlow(false)
            every { notice } returns MutableStateFlow(null)
        }
        val voice = mockk<VoiceFactory> { every { speechOutput() } returns output }
        return ReviewViewModel(session, tasks, expenses, celebrations, ai, lookup, auth, mockk<co.tay.app.core.datastore.UserPreferences>(relaxed = true) { coEvery { taskKind(any()) } returns null }, FakeNetworkMonitor(true), voice, CoroutineScope(SupervisorJob() + dispatcher))
    }

    @Before fun setUp() {
        Dispatchers.setMain(dispatcher)
        coEvery { tasks.create(any()) } answers {
            val r = firstArg<CreateTaskRequest>(); created += r
            AppResult.Success(QueuedResult(Task(id = "srv-${created.size}", title = r.title), queued = false))
        }
        coEvery { ai.feedback(any()) } returns AppResult.Success(Unit)
        coEvery { celebrations.create(any()) } answers {
            val r = firstArg<SaveCelebrationRequest>(); savedDates += r
            AppResult.Success(MyCelebration(id = "cel-srv-${savedDates.size}", kind = r.kind, name = r.name, month = r.month, day = r.day, source = r.source))
        }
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

    private fun date(id: String, name: String, month: Int = 12, day: Int = 31, kind: String = "birthday") =
        CelebrationCandidate(candidateId = id, kind = kind, name = name, month = month, day = day, sourceText = "remind me on 31 dec")

    private fun openDates(vararg d: CelebrationCandidate, tasks: List<TaskCandidate> = emptyList()) =
        session.open(ReviewPayload(ExtractResponse(extractionId = "ex-1", candidates = tasks, celebrations = d.toList()), "t", "en-IN", CaptureSource.Voice))

    @Test fun aCaptureWithOnlyADateIsReviewableAndSavesToMyDates() {
        openDates(date("d1", "Aditya"))
        val vm = vm()
        assertEquals(ReviewStatus.Review, vm.state.value.status)
        assertEquals(1, vm.state.value.selectedCelebrations)
        assertEquals(false, vm.state.value.blocked)
        vm.save()
        val s = vm.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(1, savedDates.size)
        assertEquals(SaveCelebrationRequest("birthday", "Aditya", 12, 31, null, null, "ai"), savedDates[0])
        assertEquals(listOf("Aditya"), s.savedCelebrations.map { it.name })
        coVerify(exactly = 0) { tasks.create(any()) }
        coVerify(exactly = 1) { ai.feedback(match { it.candidateId == "d1" && it.accepted && it.corrections.isEmpty() }) }
        assertNull(session.payload.value)
    }

    @Test fun editedAndExcludedDatesAreRespectedAndTasksStillSave() {
        openDates(date("d1", "Aditya"), date("d2", "Priya", 2, 14, "anniversary"), tasks = listOf(candidate("c1", "Send report")))
        val vm = vm()
        vm.editCelebration("d1") { it.copy(name = "Aditya K", year = "1993") }
        vm.editCelebration("d2") { it.copy(include = false) }
        assertEquals(2, vm.state.value.editCount) // one changed date + one excluded date
        vm.save()
        assertEquals(ReviewStatus.Done, vm.state.value.status)
        assertEquals(1, created.size)
        assertEquals(listOf(SaveCelebrationRequest("birthday", "Aditya K", 12, 31, 1993, null, "ai")), savedDates)
        coVerify(exactly = 1) { ai.feedback(match { it.candidateId == "d2" && !it.accepted }) }
    }

    @Test fun anIncompleteDateBlocksSavingUntilFixed() {
        openDates(date("d1", "Aditya", month = 0, day = 0))
        val vm = vm()
        assertTrue(vm.state.value.blocked)
        assertEquals(IssueKind.Celebration, vm.state.value.issues.first().kind)
        vm.save()
        assertTrue(savedDates.isEmpty()); assertTrue(vm.state.value.showErrors)
        vm.editCelebration("d1") { it.copy(day = "31", month = 12) }
        assertEquals(false, vm.state.value.blocked)
    }

    @Test fun aFailedDateKeepsEarlierSavesAndRetryNeverDuplicates() {
        openDates(date("d1", "Aditya"), date("d2", "Priya", 2, 14, "anniversary"))
        var fail = true
        coEvery { celebrations.create(match { it.name == "Priya" }) } answers {
            if (fail) AppResult.Failure(ApiError(ErrorKind.Validation, "Bad day", fields = mapOf("day" to "No such day", "bogus" to "x")))
            else AppResult.Success(MyCelebration(id = "cel-p", name = "Priya", kind = "anniversary", month = 2, day = 14, source = "ai"))
        }
        val vm = vm()
        vm.save()
        var s = vm.state.value
        assertEquals(ReviewStatus.Review, s.status)
        assertTrue(s.error!!.startsWith("Couldn't save"))
        assertEquals(mapOf("day" to "No such day"), s.celebrationErrors["d2"])
        assertEquals(listOf("d1"), s.savedCelebrations.map { it.candidateId })
        fail = false
        vm.save()
        s = vm.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(listOf("d1", "d2"), s.savedCelebrations.map { it.candidateId })
        coVerify(exactly = 1) { celebrations.create(match { it.name == "Aditya" }) }
    }

    @Test fun aServerWithoutCelebrationsStillWorks() {
        open(candidate("c1", "Send report"))
        val vm = vm()
        assertTrue(vm.state.value.celebrations.isEmpty())
        vm.save()
        assertEquals(ReviewStatus.Done, vm.state.value.status)
        coVerify(exactly = 0) { celebrations.create(any()) }
    }

    // ---------------------------------------------------------------- who the tasks are for

    private val manager = User(id = "me", name = "Me", email = "m@x.in", accountType = co.tay.app.domain.model.AccountType.Business, orgId = "org", permissions = listOf(co.tay.app.domain.model.Perm.TASK_ASSIGN))

    private fun answers(vararg s: AudienceSuggestion) = coEvery { ai.suggestAssignees(any()) } returns AppResult.Success(SuggestAssigneesResponse(suggestions = s.toList()))

    @Test fun organisationTasksGetTheirPeopleInOneRequest() {
        me = manager
        answers(AudienceSuggestion("c1", AudienceMode.MeAndOthers, listOf("me", "b1"), "Backend"), AudienceSuggestion("c2", AudienceMode.Others, listOf("d1"), "Design"))
        open(candidate("c1", "Discuss backend"), candidate("c2", "Share the logo"))
        val vm = vm()
        coVerify(exactly = 1) { ai.suggestAssignees(match { r -> r.tasks.map { it.key } == listOf("c1", "c2") && r.mode == null }) }
        vm.save()
        assertEquals(listOf(listOf("me", "b1"), listOf("d1")), created.map { it.assigneeIds })
        // The AI's own pick is not a correction.
        assertEquals(emptyList<String>(), created[0].extraction?.corrections)
    }

    @Test fun nobodyFoundBlocksSavingUntilSomebodyIsChosen() {
        me = manager
        answers(AudienceSuggestion("c1", AudienceMode.MeAndOthers, listOf("me"), "Design", needsPeople = true))
        open(candidate("c1", "Discuss design"))
        val vm = vm()
        assertEquals(IssueKind.People, vm.state.value.issues.single().kind)
        vm.save()
        assertTrue(created.isEmpty())
        vm.chooseAudience("c1", AudienceMode.Me)
        assertTrue(vm.state.value.issues.isEmpty())
        vm.save()
        assertEquals(listOf("me"), created.single().assigneeIds)
    }

    @Test fun aLateAnswerDoesNotReplacePeopleChosenByHand() {
        me = manager
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        coEvery { ai.suggestAssignees(any()) } coAnswers { gate.await(); AppResult.Success(SuggestAssigneesResponse(suggestions = listOf(AudienceSuggestion("c1", AudienceMode.Others, listOf("b1"))))) }
        open(candidate("c1", "Discuss backend"))
        val vm = vm()
        assertTrue(vm.state.value.blocked)
        vm.chooseAssignees("c1", listOf("z"))
        gate.complete(Unit)
        assertEquals(listOf("z"), vm.state.value.candidates.single().assigneeIds)
        assertTrue(!vm.state.value.blocked)
    }

    @Test fun individualsAreNeverAsked() {
        open(candidate("c1", "Discuss backend"))
        vm()
        coVerify(exactly = 0) { ai.suggestAssignees(any()) }
    }
}
