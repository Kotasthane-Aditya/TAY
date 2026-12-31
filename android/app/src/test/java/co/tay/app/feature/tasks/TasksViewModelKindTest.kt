package co.tay.app.feature.tasks

import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.datastore.TaskViewMode
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskList
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.list.TaskFilterHandoff
import co.tay.app.feature.tasks.list.TaskListRequest
import co.tay.app.feature.tasks.list.TasksViewModel
import co.tay.app.feature.tasks.logic.TaskFilterState
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

/** Default, persistence and query building of the Individual / Organizational control. */
@OptIn(ExperimentalCoroutinesApi::class)
class TasksViewModelKindTest {
    @Before fun setUp() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun tearDown() { Dispatchers.resetMain() }

    private val queries = mutableListOf<TaskQuery>()
    private val repo: TaskRepository = mockk(relaxed = true) {
        every { revision } returns MutableStateFlow(0)
        coEvery { list(any()) } answers { queries += firstArg<TaskQuery>(); AppResult.Success(TaskList(emptyList<Task>(), 0, false)) }
        coEvery { listAll(any()) } answers { queries += firstArg<TaskQuery>(); AppResult.Success(TaskList(emptyList<Task>(), 0, false)) }
    }
    private val lookup = mockk<LookupRepository>(relaxed = true).also {
        every { it.categories } returns MutableStateFlow(emptyList())
        every { it.people } returns MutableStateFlow(emptyList())
        every { it.teams } returns MutableStateFlow(emptyList())
    }

    private fun prefs(stored: TaskKind? = null) = mockk<UserPreferences>(relaxed = true) {
        every { flow } returns flowOf(UiPrefs())
        coEvery { taskKind(any()) } returns stored
    }

    private fun vm(user: co.tay.app.domain.model.User, prefs: UserPreferences = prefs(), handoff: TaskFilterHandoff = TaskFilterHandoff()): TasksViewModel {
        val session = mockk<SessionManager>(relaxed = true) { every { currentUser } returns user }
        return TasksViewModel(repo, mockk<co.tay.app.domain.repository.AuthRepository>(relaxed = true), mockk<TaskActions>(relaxed = true), prefs, session, mockk<ReminderScheduler>(relaxed = true), AppMessenger(), handoff, lookup)
    }

    private val employee = user("e1")
    private val admin = user("a1", perms = listOf(Perm.TASK_VIEW_ALL))
    private val solo = user("s1", business = false)

    @Test fun `business account defaults to Organizational and sends the matching kind and scope`() {
        val m = vm(employee)
        assertEquals(TaskKind.Organizational, m.state.value.filters.kind)
        assertEquals("organizational", queries.last().kind); assertEquals("mine", queries.last().scope)
    }

    @Test fun `admin organizational uses scope org`() {
        vm(admin)
        assertEquals("organizational", queries.last().kind); assertEquals("org", queries.last().scope)
    }

    @Test fun `individual account has the same two lists and starts on Individual`() {
        val m = vm(solo)
        assertEquals(TaskKind.Individual, m.state.value.filters.kind)
        assertEquals("individual", queries.last().kind); assertEquals("mine", queries.last().scope)
        m.setKind(TaskKind.Organizational)
        assertEquals(TaskKind.Organizational, m.state.value.filters.kind)
        assertEquals("organizational", queries.last().kind); assertEquals("mine", queries.last().scope) // no task.view_all: never org
    }

    @Test fun `individual account restores its last choice and saves a new one`() {
        val p = prefs(stored = TaskKind.Organizational)
        val m = vm(solo, p)
        assertEquals(TaskKind.Organizational, m.state.value.filters.kind)
        m.setKind(TaskKind.Individual)
        coVerify { p.setTaskKind("s1", TaskKind.Individual) }
    }

    @Test fun `last choice is restored on start`() {
        val m = vm(employee, prefs(stored = TaskKind.Individual))
        assertEquals(TaskKind.Individual, m.state.value.filters.kind)
        assertEquals("individual", queries.last().kind); assertEquals("mine", queries.last().scope)
    }

    @Test fun `choosing a kind reloads with it and persists it for this user`() {
        val p = prefs()
        val m = vm(admin, p)
        m.setKind(TaskKind.Individual)
        assertEquals(TaskKind.Individual, m.state.value.filters.kind)
        assertEquals("individual", queries.last().kind); assertEquals("mine", queries.last().scope)
        coVerify { p.setTaskKind("a1", TaskKind.Individual) }
    }

    @Test fun `kind applies to board and calendar queries too`() {
        val m = vm(employee, prefs(stored = TaskKind.Individual))
        m.setView(TaskViewMode.Board); assertEquals("individual", queries.last().kind)
        m.setView(TaskViewMode.Calendar); assertEquals("individual", queries.last().kind)
        assertEquals(true, queries.last().dueFrom != null) // calendar window
    }

    @Test fun `clear filters keeps the chosen kind`() {
        val m = vm(employee, prefs(stored = TaskKind.Individual))
        m.setSearch("x"); m.clearFilters()
        assertEquals(TaskKind.Individual, m.state.value.filters.kind); assertEquals("individual", queries.last().kind)
    }

    @Test fun `dashboard hand off without a kind keeps the saved choice and its filters`() {
        val handoff = TaskFilterHandoff().also { it.post(TaskListRequest(TaskFilterState(statuses = setOf(co.tay.app.domain.model.TaskStatus.Overdue)))) }
        val m = vm(employee, prefs(stored = TaskKind.Individual), handoff)
        assertEquals(TaskKind.Individual, m.state.value.filters.kind)
        assertEquals(listOf(co.tay.app.domain.model.TaskStatus.Overdue), queries.last().status)
    }

    @Test fun `dashboard hand off with a suggested kind shows it without overwriting the saved choice`() {
        val p = prefs(stored = TaskKind.Individual)
        val handoff = TaskFilterHandoff().also { it.post(TaskListRequest(TaskFilterState(kind = TaskKind.Organizational))) }
        val m = vm(employee, p, handoff)
        assertEquals(TaskKind.Organizational, m.state.value.filters.kind); assertEquals("organizational", queries.last().kind)
        coVerify(exactly = 0) { p.setTaskKind(any(), any()) }
    }

    @Test fun `a hand off posted while the screen is open applies the kind and keeps the current one when none is given`() = runBlocking {
        val handoff = TaskFilterHandoff()
        val m = vm(employee, prefs(), handoff)
        val job = launch(Dispatchers.Unconfined) { m.collectHandoff() }
        m.setKind(TaskKind.Individual)
        handoff.post(TaskListRequest(TaskFilterState(statuses = setOf(co.tay.app.domain.model.TaskStatus.Overdue))))
        assertEquals(TaskKind.Individual, m.state.value.filters.kind)
        assertEquals(listOf(co.tay.app.domain.model.TaskStatus.Overdue), queries.last().status); assertEquals("individual", queries.last().kind)
        handoff.post(TaskListRequest(TaskFilterState(kind = TaskKind.Organizational)))
        assertEquals(TaskKind.Organizational, m.state.value.filters.kind); assertEquals("organizational", queries.last().kind)
        assertNull(handoff.take()) // consumed
        job.cancel()
    }

    @Test fun `a ViewModel whose screen is gone does not swallow the request meant for the next screen`() {
        val handoff = TaskFilterHandoff()
        vm(employee, prefs(), handoff) // the old one: nobody collects its hand off any more
        handoff.post(TaskListRequest(TaskFilterState(kind = TaskKind.Individual)))
        val next = vm(employee, prefs(), handoff)
        assertEquals(TaskKind.Individual, next.state.value.filters.kind)
    }
}
