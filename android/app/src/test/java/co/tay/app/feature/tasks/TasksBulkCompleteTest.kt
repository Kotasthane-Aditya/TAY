package co.tay.app.feature.tasks

import app.cash.turbine.test
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.MessageKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.session.SessionManager
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskList
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.auth.MainDispatcherRule
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.list.TaskFilterHandoff
import co.tay.app.feature.tasks.list.TasksViewModel
import co.tay.app.feature.tasks.logic.TaskPermissions
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/**
 * The Tasks list's "select tasks, then Mark complete": only tasks that can still be completed, and that the person may
 * complete, can be ticked, so the button is never offered for something it cannot do (it used to do nothing, silently).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class TasksBulkCompleteTest {
    @get:Rule val main = MainDispatcherRule()

    private val me = user("me")
    private val mine = task("mine", createdBy = "boss", assignees = listOf("me"), status = TaskStatus.Pending)
    private val mine2 = task("mine2", createdBy = "boss", assignees = listOf("me"), status = TaskStatus.InProgress)
    private val overdue = task("late", createdBy = "boss", assignees = listOf("me"), status = TaskStatus.Overdue)
    private val done = task("done", createdBy = "boss", assignees = listOf("me"), status = TaskStatus.Completed)
    private val others = task("others", createdBy = "boss", assignees = listOf("karan"), status = TaskStatus.Pending)

    private val repo: TaskRepository = mockk(relaxed = true) {
        every { revision } returns MutableStateFlow(0)
        coEvery { list(any()) } answers { AppResult.Success(TaskList(listOf(mine, mine2, overdue, done, others), 5, false)) }
        coEvery { listAll(any()) } answers { AppResult.Success(TaskList(listOf(mine, mine2, overdue, done, others), 5, false)) }
    }
    private val lookup = mockk<LookupRepository>(relaxed = true) {
        every { categories } returns MutableStateFlow(emptyList())
        every { people } returns MutableStateFlow(emptyList())
        every { teams } returns MutableStateFlow(emptyList())
    }
    private val actions = mockk<TaskActions>(relaxed = true) { coEvery { completeMany(any()) } returns Triple(1, 0, 0) }
    private val messenger = AppMessenger()

    private fun vm(): TasksViewModel {
        val session = mockk<SessionManager>(relaxed = true) { every { currentUser } returns me }
        val prefs = mockk<UserPreferences>(relaxed = true) { every { flow } returns flowOf(UiPrefs()) }
        return TasksViewModel(repo, mockk<co.tay.app.domain.repository.AuthRepository>(relaxed = true), actions, prefs, session, mockk<ReminderScheduler>(relaxed = true), messenger, TaskFilterHandoff(), lookup)
            .also { it.setSelecting(true) }
    }

    // ---- who can be ticked

    @Test fun `only open tasks the person may change can be selected`() {
        assertTrue(TaskPermissions.canSelectForCompletion(me, mine))
        assertTrue(TaskPermissions.canSelectForCompletion(me, mine2))
        assertTrue(TaskPermissions.canSelectForCompletion(me, overdue))
        assertFalse("already completed", TaskPermissions.canSelectForCompletion(me, done))
        assertFalse("someone else's task", TaskPermissions.canSelectForCompletion(me, others))
        assertFalse(TaskPermissions.canSelectForCompletion(null, mine))
    }

    @Test fun `ticking a completed task does nothing`() {
        val v = vm()
        v.toggleSelected("done")
        assertTrue(v.state.value.selected.isEmpty())
    }

    @Test fun `ticking a task you may not change does nothing`() {
        val v = vm()
        v.toggleSelected("others")
        assertTrue(v.state.value.selected.isEmpty())
    }

    @Test fun `open tasks tick and untick`() {
        val v = vm()
        v.toggleSelected("mine"); v.toggleSelected("late")
        assertEquals(setOf("mine", "late"), v.state.value.selected)
        v.toggleSelected("mine")
        assertEquals(setOf("late"), v.state.value.selected)
    }

    @Test fun `an unknown id cannot be ticked`() {
        val v = vm()
        v.toggleSelected("nope")
        assertTrue(v.state.value.selected.isEmpty())
    }

    // ---- Mark complete

    @Test fun `mark complete completes exactly the ticked tasks and leaves selection mode`() {
        coEvery { actions.completeMany(any()) } returns Triple(2, 0, 0)
        val v = vm()
        v.toggleSelected("mine"); v.toggleSelected("mine2")
        v.completeSelected()
        coVerify(exactly = 1) { actions.completeMany(match { l -> l.map { it.id }.toSet() == setOf("mine", "mine2") }) }
        assertFalse(v.state.value.selecting)
        assertTrue(v.state.value.selected.isEmpty())
        assertFalse(v.state.value.bulkBusy)
    }

    @Test fun `with nothing ticked the user is told what to do and nothing is sent`() = runTest {
        val v = vm()
        messenger.messages.test {
            v.completeSelected()
            val m = awaitItem()
            assertEquals(MessageKind.Info, m.kind)
            assertEquals("Pick at least one task that is not completed yet", m.title)
        }
        coVerify(exactly = 0) { actions.completeMany(any()) }
        assertTrue("still in selection mode", v.state.value.selecting)
    }

    @Test fun `a second press while the first is running is ignored`() {
        val gate = CompletableDeferred<Triple<Int, Int, Int>>()
        coEvery { actions.completeMany(any()) } coAnswers { gate.await() }
        val v = vm()
        v.toggleSelected("mine")
        v.completeSelected()
        assertTrue(v.state.value.bulkBusy)
        v.completeSelected()
        coVerify(exactly = 1) { actions.completeMany(any()) }
        gate.complete(Triple(1, 0, 0))
        assertFalse(v.state.value.bulkBusy)
        assertFalse(v.state.value.selecting)
    }
}
