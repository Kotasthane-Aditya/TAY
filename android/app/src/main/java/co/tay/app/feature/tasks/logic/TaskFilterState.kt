package co.tay.app.feature.tasks.logic

import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import java.time.LocalDate
import java.time.ZoneId

enum class TaskScope(val wire: String, val label: String) {
    Mine("mine", "Mine"), Assigned("assigned", "Assigned to me"), Org("org", "Organisation"),
}

enum class TaskSort(val wire: String, val label: String) {
    DueDate("dueAt", "Due date"), Priority("priority", "Priority"), RecentlyUpdated("-updatedAt", "Recently updated"),
}

/** The filters of the Tasks screen (web `TaskFilters` URL params). */
data class TaskFilterState(
    val q: String = "",
    val statuses: Set<TaskStatus> = emptySet(),
    val priorities: Set<Priority> = emptySet(),
    val categoryId: String? = null,
    val assigneeId: String? = null,
    val scope: TaskScope = TaskScope.Mine,
    val dueFrom: LocalDate? = null,
    val dueTo: LocalDate? = null,
    val sort: TaskSort = TaskSort.DueDate,
) {
    /** Number of applied filters, as the web counts them (search, status, priority, category, assignee, each date, non-default scope). */
    val activeCount: Int
        get() = listOf(
            q.isNotBlank(), statuses.isNotEmpty(), priorities.isNotEmpty(), categoryId != null, assigneeId != null,
            dueFrom != null, dueTo != null, scope != TaskScope.Mine,
        ).count { it }

    /** Filters shown inside the filter sheet (everything but search, scope and sort, which are always visible). */
    val sheetCount: Int
        get() = listOf(statuses.isNotEmpty(), priorities.isNotEmpty(), categoryId != null, assigneeId != null, dueFrom != null, dueTo != null).count { it }

    fun cleared(): TaskFilterState = TaskFilterState(sort = sort)

    fun toggleStatus(s: TaskStatus) = copy(statuses = if (s in statuses) statuses - s else statuses + s)
    fun togglePriority(p: Priority) = copy(priorities = if (p in priorities) priorities - p else priorities + p)

    /**
     * Builds the API query. [calendar] replaces the due range with the visible month grid (the web hides the due filter in
     * calendar view and uses `calendarRange`).
     */
    fun toQuery(
        page: Int? = null,
        pageSize: Int? = null,
        calendar: Pair<LocalDate, LocalDate>? = null,
        zone: ZoneId = ZoneId.systemDefault(),
    ): TaskQuery {
        val from = calendar?.first ?: dueFrom
        val to = calendar?.second ?: dueTo
        return TaskQuery(
            q = q.trim().ifEmpty { null },
            status = TaskStatus.entries.filter { it in statuses },
            priority = Priority.entries.filter { it in priorities },
            categoryId = listOfNotNull(categoryId),
            assigneeId = listOfNotNull(assigneeId),
            scope = scope.wire,
            dueFrom = from?.atStartOfDay(zone)?.toInstant()?.toString(),
            dueTo = to?.atTime(23, 59, 59, 999_000_000)?.atZone(zone)?.toInstant()?.toString(),
            sort = sort.wire,
            page = page,
            pageSize = pageSize,
        )
    }
}
