package co.tay.app.feature.tasks

import androidx.lifecycle.SavedStateHandle
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.data.remote.dto.AudienceSuggestion
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.SuggestAssigneesRequest
import co.tay.app.data.remote.dto.SuggestAssigneesResponse
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.form.TaskFormViewModel
import co.tay.app.feature.tasks.logic.Audience
import co.tay.app.feature.tasks.logic.AudienceStatus
import co.tay.app.feature.tasks.voice.TaskFill
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** New task: only me / only others / me and others, with the people picked by the AI. */
@OptIn(ExperimentalCoroutinesApi::class)
class TaskFormAudienceTest {
    private val dispatcher = StandardTestDispatcher()
    @Before fun setUp() { Dispatchers.setMain(dispatcher) }
    @After fun tearDown() { Dispatchers.resetMain() }

    private val asked = mutableListOf<SuggestAssigneesRequest>()
    private val created = mutableListOf<CreateTaskRequest>()
    private var answer: (SuggestAssigneesRequest) -> AudienceSuggestion? = { backend }
    private val backend = AudienceSuggestion("form", AudienceMode.MeAndOthers, listOf("u1", "b1", "b2"), "Backend", confidence = 0.9)
    private val nobody = AudienceSuggestion("form", AudienceMode.MeAndOthers, listOf("u1"), "Design", needsPeople = true, confidence = 0.9)

    private val ai = mockk<AiRepository>(relaxed = true) {
        coEvery { suggestAssignees(any()) } coAnswers {
            val r = firstArg<SuggestAssigneesRequest>()
            asked += r
            delay(300)
            answer(r)?.let { AppResult.Success(SuggestAssigneesResponse(suggestions = listOf(it))) } ?: AppResult.Failure(ApiError(ErrorKind.AiUnavailable, "down"))
        }
    }
    private val repo = mockk<TaskRepository>(relaxed = true) {
        coEvery { create(any()) } answers { created += firstArg<CreateTaskRequest>(); AppResult.Success(QueuedResult(Task(id = "t1", title = "x"), queued = false)) }
    }

    private fun vm(me: User = user(perms = listOf(Perm.TASK_ASSIGN)), people: List<DirectoryEntry> = emptyList(), online: Boolean = true): TaskFormViewModel {
        val lookup = mockk<LookupRepository>(relaxed = true) {
            every { categories } returns MutableStateFlow(emptyList())
            every { this@mockk.people } returns MutableStateFlow(people)
            every { teams } returns MutableStateFlow(emptyList())
            every { designations } returns MutableStateFlow(emptyList())
        }
        val session = mockk<SessionManager> { every { currentUser } returns me }
        return TaskFormViewModel(
            SavedStateHandle(), repo, ai, mockk(relaxed = true), session, mockk(relaxed = true), mockk(relaxed = true),
            mockk(relaxed = true) { coEvery { taskKind(any()) } returns if (me.isBusiness) TaskKind.Organizational else TaskKind.Individual }, FakeNetworkMonitor(online), lookup,
        )
    }

    private fun run(body: suspend TestScope.() -> Unit) = runTest(dispatcher) { body() }
    private fun TaskFormViewModel.write(title: String) = edit { it.copy(title = title) }

    @Test fun modesFollowTheAssignees() {
        assertEquals(AudienceMode.Me, Audience.modeOf(listOf("me"), "me"))
        assertEquals(AudienceMode.Others, Audience.modeOf(listOf("a"), "me"))
        assertEquals(AudienceMode.MeAndOthers, Audience.modeOf(listOf("a", "me"), "me"))
        assertEquals(listOf("me", "a"), Audience.apply(listOf("a"), AudienceMode.MeAndOthers, "me"))
        assertEquals(listOf("a"), Audience.apply(listOf("me", "a"), AudienceMode.Others, "me"))
        assertEquals(listOf("me"), Audience.apply(listOf("a"), AudienceMode.Me, "me"))
        assertTrue(Audience.lacksPeople(listOf("me"), AudienceMode.MeAndOthers, "me"))
        assertFalse(Audience.lacksPeople(listOf("me"), AudienceMode.Me, "me"))
    }

    @Test fun writingATaskPicksThePeopleOnceAndSavesThem() = run {
        val vm = vm(); advanceUntilIdle()
        vm.write("Discuss backend"); vm.write("Discuss backend things with backend team")
        advanceUntilIdle()
        assertEquals(1, asked.size)
        assertNull(asked[0].mode)
        assertEquals(listOf("u1", "b1", "b2"), vm.state.value.form.assigneeIds)
        assertEquals(AudienceMode.MeAndOthers, vm.state.value.audienceMode)
        assertEquals("Backend", vm.state.value.audience.group)
        vm.save(); advanceUntilIdle()
        assertEquals(listOf("u1", "b1", "b2"), created.single().assigneeIds)
        assertEquals(1, asked.size)
    }

    @Test fun savingBeforeTheAnswerShowsThePickFirst() = run {
        val vm = vm(); advanceUntilIdle()
        vm.write("Discuss backend things with backend team")
        vm.save(); advanceUntilIdle()
        assertTrue(created.isEmpty())
        assertNotNull(vm.state.value.formError)
        assertEquals(listOf("u1", "b1", "b2"), vm.state.value.form.assigneeIds)
        vm.save(); advanceUntilIdle()
        assertEquals(1, created.size)
    }

    @Test fun peopleChosenByHandAreKeptEvenFromALateAnswer() = run {
        val vm = vm(); advanceUntilIdle()
        vm.write("Discuss backend things")
        testScheduler.advanceTimeBy(1000); testScheduler.runCurrent()
        assertTrue(vm.state.value.audience.thinking)
        vm.chooseAssignees(listOf("z"), null); advanceUntilIdle()
        vm.write("Discuss backend things again"); advanceUntilIdle()
        assertEquals(1, asked.size)
        assertEquals(listOf("z"), vm.state.value.form.assigneeIds)
        assertEquals(AudienceMode.Others, vm.state.value.audienceMode)
        vm.suggestAudience(); advanceUntilIdle()
        assertEquals(listOf("u1", "b1", "b2"), vm.state.value.form.assigneeIds)
    }

    @Test fun onlyMeStopsTheAiAndOnlyOthersAsksForPeople() = run {
        val vm = vm(); advanceUntilIdle()
        vm.write("Discuss backend things"); advanceUntilIdle()
        vm.chooseAudience(AudienceMode.Me)
        vm.write("Discuss backend things later"); advanceUntilIdle()
        assertEquals(1, asked.size)
        assertEquals(listOf("u1"), vm.state.value.form.assigneeIds)
        answer = { backend.copy(mode = AudienceMode.Others, assigneeIds = listOf("b1", "b2")) }
        vm.chooseAudience(AudienceMode.Others); advanceUntilIdle()
        assertEquals(2, asked.size)
        assertEquals(AudienceMode.Others, asked.last().mode)
        assertEquals(listOf("b1", "b2"), vm.state.value.form.assigneeIds)
        // Switching to both keeps the people and asks nobody.
        vm.chooseAudience(AudienceMode.MeAndOthers); advanceUntilIdle()
        assertEquals(2, asked.size)
        assertEquals(listOf("u1", "b1", "b2"), vm.state.value.form.assigneeIds)
    }

    @Test fun nobodyFitsBlocksSavingUntilTheTextOrThePeopleChange() = run {
        answer = { nobody }
        val vm = vm(); advanceUntilIdle()
        vm.write("Review the design with the design team"); advanceUntilIdle()
        assertEquals(AudienceMode.MeAndOthers, vm.state.value.audienceMode)
        vm.save(); advanceUntilIdle()
        assertTrue("assigneeIds" in vm.state.value.errors)
        assertTrue(created.isEmpty())
        assertEquals(1, asked.size)
        answer = { AudienceSuggestion("form", AudienceMode.Me, listOf("u1")) }
        vm.write("Buy a new notebook"); advanceUntilIdle()
        assertNull(asked.last().mode)
        assertEquals(AudienceMode.Me, vm.state.value.audienceMode)
        vm.save(); advanceUntilIdle()
        assertEquals(listOf("u1"), created.single().assigneeIds)
    }

    @Test fun aFailureLeavesTheFormUsable() = run {
        answer = { null }
        val vm = vm(); advanceUntilIdle()
        vm.write("Discuss backend things"); advanceUntilIdle()
        assertEquals(AudienceStatus.Failed, vm.state.value.audience.status)
        vm.save(); advanceUntilIdle()
        assertEquals(listOf("u1"), created.single().assigneeIds)
    }

    @Test fun spokenWordsAreSentAndNamesHeardSurviveAnEmptyAnswer() = run {
        answer = { AudienceSuggestion("form", AudienceMode.Me, listOf("u1")) }
        val vm = vm(); advanceUntilIdle()
        vm.fill(TaskFill(title = "Send the report", assigneeIds = setOf("priya"), sourceText = "Ask Priya to send the report")); advanceUntilIdle()
        assertEquals("Ask Priya to send the report", asked.single().tasks.single().sourceText)
        assertEquals(listOf("priya"), vm.state.value.form.assigneeIds)
        vm.write("Send the final report"); advanceUntilIdle()
        assertNull(asked.last().tasks.single().sourceText)
    }

    @Test fun nothingIsAskedOfflineOrForPeopleWhoCannotAssign() = run {
        val offline = vm(online = false); advanceUntilIdle()
        offline.write("Discuss backend things"); advanceUntilIdle()
        val employee = vm(me = user()); advanceUntilIdle()
        employee.write("Discuss backend things"); advanceUntilIdle()
        val individual = vm(me = user(business = false)); advanceUntilIdle()
        individual.write("Discuss backend things"); advanceUntilIdle()
        assertTrue(asked.isEmpty())
        assertTrue(offline.state.value.showAudience)
        assertFalse(employee.state.value.showAudience)
        assertFalse(individual.state.value.showAudience)
    }

    @Test fun aLeadWithoutTheAssignPermissionGetsTheChoice() = run {
        val vm = vm(me = user().copy(name = "Asha Rane"), people = listOf(DirectoryEntry("b1", "Neha", reportsTo = "Lead — Asha Rane · 98765 43210"))); advanceUntilIdle()
        assertTrue(vm.state.value.showAudience)
    }
}
