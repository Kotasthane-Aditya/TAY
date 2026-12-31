package co.tay.app.feature.tasks.logic

import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.ExtensionRequest
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.User

/**
 * Client-side mirror of the backend's task permission rules (`backend/src/domain/tasks.js canEdit`, `routes/tasks.js`,
 * web `taskActions.canManageTask`). The server stays the authority; these only decide which controls to show.
 */
object TaskPermissions {
    /** Owner or `task.assign` holder: may edit every field, deadline included. Assignees may only change status. */
    fun canManage(user: User?, task: Task): Boolean = user != null && (task.createdBy == user.id || user.can(Perm.TASK_ASSIGN))

    /** Owner, task.assign holder or assignee may move the status (PATCH `status`). */
    fun canChangeStatus(user: User?, task: Task): Boolean = user != null && (canManage(user, task) || user.id in task.assigneeIds)

    /**
     * Whether a task can be ticked in the Tasks list's "select to mark complete" mode: it must not be completed already (there is
     * nothing to do for it) and the person must be allowed to change its status. Without this the "Mark complete" button was offered
     * for tasks it could not do anything to, and pressing it appeared to do nothing.
     */
    fun canSelectForCompletion(user: User?, task: Task): Boolean = task.status != TaskStatus.Completed && canChangeStatus(user, task)

    /**
     * True when [person] reports to [user]: an admin set the manager, or the person's own "Reports to" names the user. That is a
     * comma-separated list of `Post`, `Name`, `Post — Name` or `Post — Name · mobile` (same rule as `backend/src/domain/reporting.js`).
     */
    fun isDirectReport(user: User?, person: DirectoryEntry): Boolean {
        if (user == null || person.id == user.id) return false
        if (person.managerId == user.id) return true
        val myName = user.name.trim().lowercase()
        val myPhone = user.phone.orEmpty().filter { it.isDigit() }.takeLast(10)
        val mine = listOfNotNull(user.jobRole, user.designationName, user.name)
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
        return person.reportsTo.orEmpty().split(',').map { it.trim().lowercase() }.filter { it.isNotEmpty() }.any { token ->
            val digits = token.filter { it.isDigit() }
            token in mine ||
                (myPhone.length >= 7 && digits.length >= 7 && digits.takeLast(10) == myPhone) ||
                (myName.isNotEmpty() && " — " in token && token.substringAfter(" — ").substringBefore('·').trim() == myName)
        }
    }

    fun hasDirectReports(user: User?, people: List<DirectoryEntry>): Boolean = people.any { isDirectReport(user, it) }

    /** Reassign / escalate: needs `task.assign` (or direct reports) and an organisation task. */
    fun canAssign(user: User?, task: Task, people: List<DirectoryEntry> = emptyList()): Boolean =
        user != null && task.orgId != null && (user.can(Perm.TASK_ASSIGN) || hasDirectReports(user, people))

    fun canDelete(user: User?, task: Task): Boolean = user != null && (task.createdBy == user.id || user.can(Perm.TASK_DELETE_ANY))

    fun hasPendingExtension(extensions: List<ExtensionRequest>): Boolean = extensions.any { it.status == ExtensionStatus.Pending }

    /** Assignees of a manager-owned organisation task can ask for more time instead of moving the deadline. */
    fun canRequestExtension(user: User?, task: Task, extensions: List<ExtensionRequest>): Boolean =
        user != null && task.orgId != null && task.createdBy != user.id && user.id in task.assigneeIds &&
            !hasPendingExtension(extensions) && task.status != TaskStatus.Completed

    /** Snooze target "deadline" is refused by the server for assignees of managed tasks. */
    fun canMoveDeadline(user: User?, task: Task): Boolean =
        user != null && (task.orgId == null || task.createdBy == user.id || user.can(Perm.TASK_ASSIGN))

    /** Assignee picker / number override are shown to business users holding `task.assign` or having direct reports. */
    fun canPickAssignees(user: User?, people: List<DirectoryEntry> = emptyList()): Boolean =
        user != null && user.isBusiness && (user.can(Perm.TASK_ASSIGN) || hasDirectReports(user, people))

    /** Changing the deadline of a task that other people work on needs a reason (server: 422 `changeReason`). */
    fun needsChangeReason(userId: String?, task: Task?, dueChanged: Boolean): Boolean =
        dueChanged && task != null && task.assigneeIds.any { it != userId }

    /** Valid manual status targets. "Overdue" is derived by the server and never selectable. */
    fun statusTargets(current: TaskStatus): List<TaskStatus> =
        listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Completed).filter { it != current }

    fun isLocal(task: Task): Boolean = co.tay.app.core.common.Ids.isLocal(task.id)
}
