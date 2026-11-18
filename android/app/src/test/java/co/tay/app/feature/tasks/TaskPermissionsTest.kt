package co.tay.app.feature.tasks

import co.tay.app.domain.model.*
import co.tay.app.feature.tasks.logic.TaskPermissions
import org.junit.Assert.*
import org.junit.Test

class TaskPermissionsTest {
    private val owner = user("u1")
    private val assignee = user("u2")
    private val manager = user("m1", listOf(Perm.TASK_ASSIGN, Perm.TASK_DELETE_ANY))
    private val t = task(createdBy = "u1", assignees = listOf("u2"))

    @Test fun ownerAndAssignHolderManage_assigneeDoesNot() {
        assertTrue(TaskPermissions.canManage(owner, t))
        assertTrue(TaskPermissions.canManage(manager, t))
        assertFalse(TaskPermissions.canManage(assignee, t))
        assertFalse(TaskPermissions.canManage(null, t))
    }

    @Test fun assigneeMayChangeStatusOnly() {
        assertTrue(TaskPermissions.canChangeStatus(assignee, t))
        assertFalse(TaskPermissions.canChangeStatus(user("x"), t))
    }

    @Test fun assignNeedsPermissionAndOrgTask() {
        assertTrue(TaskPermissions.canAssign(manager, t))
        assertFalse(TaskPermissions.canAssign(owner, t))
        assertFalse(TaskPermissions.canAssign(manager, t.copy(orgId = null)))
    }

    @Test fun deleteIsOwnerOrDeleteAny() {
        assertTrue(TaskPermissions.canDelete(owner, t))
        assertTrue(TaskPermissions.canDelete(manager, t))
        assertFalse(TaskPermissions.canDelete(assignee, t))
    }

    @Test fun extensionRequestOnlyForAssigneeOfManagedOpenTaskWithoutPending() {
        assertTrue(TaskPermissions.canRequestExtension(assignee, t, emptyList()))
        assertFalse(TaskPermissions.canRequestExtension(owner, t, emptyList()))
        assertFalse(TaskPermissions.canRequestExtension(assignee, t.copy(status = TaskStatus.Completed), emptyList()))
        assertFalse(TaskPermissions.canRequestExtension(assignee, t.copy(orgId = null), emptyList()))
        val pending = listOf(ExtensionRequest(id = "e", status = ExtensionStatus.Pending))
        assertFalse(TaskPermissions.canRequestExtension(assignee, t, pending))
        assertTrue(TaskPermissions.canRequestExtension(assignee, t, listOf(ExtensionRequest(id = "e", status = ExtensionStatus.Rejected))))
    }

    @Test fun deadlineMoveRules() {
        assertTrue(TaskPermissions.canMoveDeadline(owner, t))
        assertTrue(TaskPermissions.canMoveDeadline(manager, t))
        assertFalse(TaskPermissions.canMoveDeadline(assignee, t))
        assertTrue(TaskPermissions.canMoveDeadline(assignee, t.copy(orgId = null)))
    }

    @Test fun assigneePickerOnlyForBusinessWithAssign() {
        assertTrue(TaskPermissions.canPickAssignees(manager))
        assertFalse(TaskPermissions.canPickAssignees(owner))
        assertFalse(TaskPermissions.canPickAssignees(user("i", listOf(Perm.TASK_ASSIGN), business = false)))
    }

    @Test fun changeReasonNeededWhenOthersAreAssigned() {
        assertTrue(TaskPermissions.needsChangeReason("u1", t, dueChanged = true))
        assertFalse(TaskPermissions.needsChangeReason("u1", t, dueChanged = false))
        assertFalse(TaskPermissions.needsChangeReason("u1", t.copy(assigneeIds = listOf("u1")), dueChanged = true))
    }

    @Test fun statusTransitionsNeverTargetOverdueOrSelf() {
        assertEquals(listOf(TaskStatus.InProgress, TaskStatus.Completed), TaskPermissions.statusTargets(TaskStatus.Pending))
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.Completed), TaskPermissions.statusTargets(TaskStatus.InProgress))
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.InProgress), TaskPermissions.statusTargets(TaskStatus.Completed))
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Completed), TaskPermissions.statusTargets(TaskStatus.Overdue))
    }
}
