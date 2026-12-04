package co.tay.app.feature.dashboard

import co.tay.app.core.common.AppResult
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.PersonalDashboardResponse
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.tasks.components.FollowUpActions
import co.tay.app.feature.tasks.components.TaskActions
import co.tay.app.feature.tasks.list.TaskFilterHandoff
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

/**
 * The dashboard checkbox must never complete a task on its own: tapping it only opens the confirmation dialog; the task is
 * completed after "Mark complete" and left untouched by "Cancel" / dismissing the dialog.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class DashboardCompleteConfirmTest {
    @Before fun setUp() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun tearDown() { Dispatchers.resetMain() }

    private val bill = Task(id = "t1", number = "GEN-0008", title = "pay light bill", status = TaskStatus.Pending)
    private val other = Task(id = "t2", title = "call vendor", status = TaskStatus.Pending)

    private val taskActions = mockk<TaskActions>(relaxed = true) { coEvery { changeStatus(any(), any()) } returns true }
    private val dashboard = mockk<DashboardRepository>(relaxed = true) {
        coEvery { personal() } returns AppResult.Success(mockk<PersonalDashboardResponse>(relaxed = true))
    }

    private fun vm(): DashboardViewModel {
        val monitor = mockk<NetworkMonitor> { every { isOnline } returns MutableStateFlow(true) }
        val repo = mockk<TaskRepository>(relaxed = true) { every { revision } returns MutableStateFlow(0) }
        return DashboardViewModel(
            dashboard, mockk<ExtensionRepository>(relaxed = true), repo, taskActions, mockk<FollowUpActions>(relaxed = true),
            TaskFilterHandoff(), mockk<SessionManager>(relaxed = true), monitor,
        )
    }

    @Test fun `tapping the checkbox only opens the dialog and completes nothing`() {
        val m = vm()
        m.askComplete(bill)
        assertEquals(bill, m.state.value.confirmingComplete)
        assertNull(m.state.value.busyTaskId)
        coVerify(exactly = 0) { taskActions.changeStatus(any(), any()) }
    }

    @Test fun `cancel closes the dialog and leaves the task untouched`() {
        val m = vm()
        m.askComplete(bill)
        m.cancelComplete()
        assertNull(m.state.value.confirmingComplete)
        assertNull(m.state.value.busyTaskId)
        coVerify(exactly = 0) { taskActions.changeStatus(any(), any()) }
    }

    @Test fun `confirm completes exactly the tapped task and closes the dialog`() {
        val m = vm()
        m.askComplete(bill)
        m.confirmComplete()
        coVerify(exactly = 1) { taskActions.changeStatus(bill, TaskStatus.Completed) }
        assertNull(m.state.value.confirmingComplete)
        assertNull(m.state.value.busyTaskId)
    }

    @Test fun `confirm without an open dialog does nothing`() {
        val m = vm()
        m.confirmComplete()
        coVerify(exactly = 0) { taskActions.changeStatus(any(), any()) }
    }

    @Test fun `a failed completion closes the dialog and the task stays pending`() {
        coEvery { taskActions.changeStatus(any(), any()) } returns false
        val m = vm()
        m.askComplete(bill)
        m.confirmComplete()
        assertNull(m.state.value.confirmingComplete)
        assertNull(m.state.value.busyTaskId)
    }

    @Test fun `while the completion is being saved the dialog stays, cancel and a second tap are ignored`() {
        val gate = CompletableDeferred<Boolean>()
        coEvery { taskActions.changeStatus(any(), any()) } coAnswers { gate.await() }
        val m = vm()
        m.askComplete(bill)
        m.confirmComplete()
        assertEquals("t1", m.state.value.busyTaskId)
        assertEquals(bill, m.state.value.confirmingComplete)

        m.cancelComplete()           // ignored: it is already being saved
        m.askComplete(other)         // ignored: no second dialog
        m.confirmComplete()          // ignored: no second write
        assertEquals(bill, m.state.value.confirmingComplete)
        coVerify(exactly = 1) { taskActions.changeStatus(any(), any()) }

        gate.complete(true)
        assertNull(m.state.value.busyTaskId)
        assertNull(m.state.value.confirmingComplete)
    }

    @Test fun `asking about another task replaces the one waiting for confirmation`() {
        val m = vm()
        m.askComplete(bill)
        m.askComplete(other)
        assertEquals(other, m.state.value.confirmingComplete)
        coVerify(exactly = 0) { taskActions.changeStatus(any(), any()) }
    }
}
