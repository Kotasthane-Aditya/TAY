package co.tay.app.feature.tasks

import co.tay.app.domain.model.*

fun user(id: String = "u1", perms: List<String> = emptyList(), business: Boolean = true, role: SystemRole = SystemRole.Employee) =
    User(id = id, name = "User $id", email = "$id@x.com", accountType = if (business) AccountType.Business else AccountType.Individual, role = role, permissions = perms, orgId = if (business) "org" else null)

fun task(
    id: String = "t1", createdBy: String = "u1", assignees: List<String> = listOf("u1"), orgId: String? = "org", status: TaskStatus = TaskStatus.Pending,
    dueAt: String? = null, reminderAt: String? = null, priority: Priority = Priority.Medium, title: String = "Task",
) = Task(id = id, title = title, createdBy = createdBy, assigneeIds = assignees, orgId = orgId, status = status, dueAt = dueAt, reminderAt = reminderAt, priority = priority)
