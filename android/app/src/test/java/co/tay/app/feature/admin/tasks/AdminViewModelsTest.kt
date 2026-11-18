package co.tay.app.feature.admin.tasks

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.files.FileRepository
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.AssignTaskRequest
import co.tay.app.data.remote.dto.ExtensionWithTask
import co.tay.app.domain.model.ExtensionRequest
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskList
import co.tay.app.domain.repository.TaskRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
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
class AdminViewModelsTest {
    @Before fun setUp() { Dispatchers.setMain(UnconfinedTestDispatcher()) }
    @After fun tearDown() { Dispatchers.resetMain() }

    private val messenger = AppMessenger()
    private fun lookup() = mockk<LookupRepository>(relaxed = true).also {
        every { it.categories } returns MutableStateFlow(emptyList())
        every { it.people } returns MutableStateFlow(emptyList())
        every { it.teams } returns MutableStateFlow(emptyList())
    }

    private fun task(id: String, status: TaskStatus = TaskStatus.Pending) = Task(id = id, title = "T$id", status = status)

    private fun taskRepo(items: List<Task>): TaskRepository = mockk(relaxed = true) {
        every { revision } returns MutableStateFlow(0)
        coEvery { list(any()) } returns AppResult.Success(TaskList(items, items.size, false))
        coEvery { listAll(any()) } returns AppResult.Success(TaskList(items, items.size, false))
    }

    private fun tasksVm(repo: TaskRepository, handoff: AdminTaskFilterHandoff = AdminTaskFilterHandoff()) =
        AdminTasksViewModel(repo, lookup(), mockk<FileRepository>(relaxed = true), messenger, handoff, mockk<SessionManager>(relaxed = true))

    @Test fun `first page loads with org scope and dashboard hand off status`() {
        val repo = taskRepo(listOf(task("1"), task("2")))
        val q = slot<co.tay.app.data.remote.dto.TaskQuery>()
        coEvery { repo.list(capture(q)) } returns AppResult.Success(TaskList(listOf(task("1"), task("2")), 2, false))
        val handoff = AdminTaskFilterHandoff().also { it.offer(TaskStatus.Overdue) }
        val vm = tasksVm(repo, handoff)
        assertEquals(2, vm.state.value.items.size)
        assertEquals("org", q.captured.scope); assertEquals(listOf(TaskStatus.Overdue), q.captured.status); assertEquals(1, q.captured.page)
        assertNull(handoff.consume()) // consumed once
    }

    @Test fun `load error without items shows the error state`() {
        val repo = taskRepo(emptyList())
        coEvery { repo.list(any()) } returns AppResult.Failure(ApiError(ErrorKind.Offline, "You're offline"))
        val vm = tasksVm(repo)
        assertEquals("You're offline", vm.state.value.error?.message)
    }

    @Test fun `mark complete skips completed tasks, clears selection and reports`() {
        val a = task("1"); val b = task("2", TaskStatus.Completed)
        val repo = taskRepo(listOf(a, b))
        coEvery { repo.complete(any(), any(), any()) } returns AppResult.Success(QueuedResult(a, false))
        val vm = tasksVm(repo)
        vm.toggleAll()
        assertEquals(setOf("1", "2"), vm.state.value.selected)
        vm.completeSelected()
        coVerify(exactly = 1) { repo.complete(a, "Marked complete by admin", null) }
        coVerify(exactly = 0) { repo.complete(b, any(), any()) }
        assertTrue(vm.state.value.selected.isEmpty()); assertNull(vm.state.value.dialog)
    }

    @Test fun `reassign and escalate use the right mode and note`() {
        val repo = taskRepo(listOf(task("1"), task("2")))
        val reqs = mutableListOf<AssignTaskRequest>()
        coEvery { repo.assign(any(), capture(reqs)) } returns AppResult.Success(task("1"))
        val vm = tasksVm(repo)
        vm.toggleAll(); vm.openAssign(escalate = true)
        vm.assign(listOf("boss"), "urgent")
        assertEquals(listOf("escalate", "escalate"), reqs.map { it.mode })
        assertEquals(listOf("boss"), reqs[0].assigneeIds); assertEquals("urgent", reqs[0].note)
        reqs.clear()
        vm.toggleAll(); vm.openAssign(escalate = false); vm.assign(listOf("u9"), null)
        assertEquals(listOf("reassign", "reassign"), reqs.map { it.mode })
    }

    @Test fun `delete failures keep going and are counted`() {
        val repo = taskRepo(listOf(task("1"), task("2")))
        coEvery { repo.remove(match { it.id == "1" }) } returns AppResult.Failure(ApiError(ErrorKind.Forbidden, "no"))
        coEvery { repo.remove(match { it.id == "2" }) } returns AppResult.Success(QueuedResult(true, false))
        val vm = tasksVm(repo)
        vm.toggleAll(); vm.deleteSelected()
        coVerify(exactly = 2) { repo.remove(any()) }
        assertTrue(vm.state.value.selected.isEmpty())
    }

    @Test fun `selection is pruned when the list reloads without the selected task`() {
        val repo = taskRepo(listOf(task("1"), task("2")))
        val vm = tasksVm(repo)
        vm.toggleSelected("2")
        coEvery { repo.list(any()) } returns AppResult.Success(TaskList(listOf(task("1")), 1, false))
        vm.setStatus(TaskStatus.Pending)
        assertTrue(vm.state.value.selected.isEmpty())
    }

    // ---------- extensions ----------

    private fun ext(id: String, current: String? = "2026-11-20T12:00:00Z") =
        ExtensionWithTask(id = id, taskId = "t", requesterName = "Asha", currentDueAt = current, requestedDueAt = "2026-11-25T12:00:00Z", reason = "r")

    private fun extVm(repo: ExtensionRepository) = ExtensionApprovalsViewModel(repo, lookup(), messenger)

    @Test fun `extensions load all statuses and tabs filter them`() {
        val repo = mockk<ExtensionRepository>()
        coEvery { repo.list(any(), any()) } returns AppResult.Success(listOf(ext("1"), ext("2").copy(status = ExtensionStatus.Approved)))
        val vm = extVm(repo)
        assertEquals(1, vm.state.value.count(ExtensionStatus.Pending)); assertEquals(listOf("1"), vm.state.value.visible.map { it.id })
        vm.setTab(ExtensionStatus.Approved)
        assertEquals(listOf("2"), vm.state.value.visible.map { it.id })
    }

    @Test fun `approving defaults to the requested date and sends it`() {
        val repo = mockk<ExtensionRepository>()
        coEvery { repo.list(any(), any()) } returns AppResult.Success(listOf(ext("1")))
        coEvery { repo.decide(any(), any(), any(), any()) } returns AppResult.Success(ExtensionRequest("1"))
        val vm = extVm(repo)
        vm.startDecision(ext("1"), approve = true)
        assertTrue(vm.state.value.decision?.date != null)
        vm.submitDecision()
        coVerify { repo.decide("1", true, null, match { it != null }) }
        assertNull(vm.state.value.decision)
    }

    @Test fun `rejecting without a note shows the error and does not call the server`() {
        val repo = mockk<ExtensionRepository>()
        coEvery { repo.list(any(), any()) } returns AppResult.Success(listOf(ext("1")))
        val vm = extVm(repo)
        vm.startDecision(ext("1"), approve = false)
        vm.submitDecision()
        assertEquals("Explain why the request is rejected", vm.state.value.decision?.errors?.get("note"))
        coVerify(exactly = 0) { repo.decide(any(), any(), any(), any()) }
        vm.editDecision { it.copy(note = "Not now") }
        coEvery { repo.decide(any(), any(), any(), any()) } returns AppResult.Success(ExtensionRequest("1"))
        vm.submitDecision()
        coVerify { repo.decide("1", false, "Not now", null) }
    }
}
