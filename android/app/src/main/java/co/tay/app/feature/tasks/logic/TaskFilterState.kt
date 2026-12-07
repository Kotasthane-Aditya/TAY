package co.tay.app.feature.tasks.logic

import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import java.time.LocalDate
import java.time.ZoneId
import co.tay.app.core.i18n.tr

enum class TaskSort(val wire: String) {
    DueDate("dueAt"), Newest("-createdAt"), Priority("priority"), RecentlyUpdated("-updatedAt");

    val label: String get() = when (this) { DueDate -> tr("Due date"); Newest -> tr("Newest first"); Priority -> tr("Priority"); RecentlyUpdated -> tr("Recently updated") }
}

/** The filters of the Tasks screen (web `TaskFilters` URL params). */
data class TaskFilterState(
    val q: String = "",
    val statuses: Set<TaskStatus> = emptySet(),
    val priorities: Set<Priority> = emptySet(),
    val categoryId: String? = null,
    val assigneeId: String? = null,
    /**
     * Individual / Organizational mode (organisation accounts). It is a mode, not an applied filter: it is not counted by
     * [activeCount]/[sheetCount] and [cleared] keeps it. Null means "no choice yet": the screen resolves it to the last
     * choice, else Organizational (see [TaskKind.resolve]); dashboard tiles leave it null or suggest one.
     */
    val kind: TaskKind? = null,
    val dueFrom: LocalDate? = null,
    val dueTo: LocalDate? = null,
    /** The Tasks list opens by what is due next (earliest first), grouped by due day. */
    val sort: TaskSort = TaskSort.DueDate,
) {
    /** Number of applied filters, as the web counts them (search, status, priority, category, assignee, each date; the kind is a mode and does not count). */
    val activeCount: Int
        get() = listOf(
            q.isNotBlank(), statuses.isNotEmpty(), priorities.isNotEmpty(), categoryId != null, assigneeId != null,
            dueFrom != null, dueTo != null,
        ).count { it }

    /** Filters shown inside the filter sheet (everything but search, kind and sort, which are always visible). */
    val sheetCount: Int
        get() = listOf(statuses.isNotEmpty(), priorities.isNotEmpty(), categoryId != null, assigneeId != null, dueFrom != null, dueTo != null).count { it }

    /** True while only completed tasks are chosen: what the double-tick button of the Tasks screen shows. */
    val completedOnly: Boolean get() = statuses == setOf(TaskStatus.Completed)

    fun cleared(): TaskFilterState = TaskFilterState(kind = kind, sort = sort)

    fun toggleStatus(s: TaskStatus) = copy(statuses = if (s in statuses) statuses - s else statuses + s)
    fun togglePriority(p: Priority) = copy(priorities = if (p in priorities) priorities - p else priorities + p)

    /**
     * Builds the API query. [calendar] replaces the due range with the visible month grid (the web hides the due filter in
     * calendar view and uses `calendarRange`). With a [kind] both `kind` and the legacy `scope` are sent (see
     * [TaskKind.legacyScope]; [canViewAll] = the user has `task.view_all`); without one the plain "mine" list is requested.
     * With [hideCompleted] and no status chosen, completed tasks are left out (the list shows what is still open).
     */
    fun toQuery(
        page: Int? = null,
        pageSize: Int? = null,
        calendar: Pair<LocalDate, LocalDate>? = null,
        zone: ZoneId = ZoneId.systemDefault(),
        canViewAll: Boolean = false,
        hideCompleted: Boolean = false,
    ): TaskQuery {
        val from = calendar?.first ?: dueFrom
        val to = calendar?.second ?: dueTo
        return TaskQuery(
            q = q.trim().ifEmpty { null },
            status = TaskStatus.entries.filter { if (statuses.isEmpty()) hideCompleted && it != TaskStatus.Completed else it in statuses },
            priority = Priority.entries.filter { it in priorities },
            categoryId = listOfNotNull(categoryId),
            assigneeId = listOfNotNull(assigneeId),
            scope = kind?.let { TaskKind.legacyScope(it, canViewAll) } ?: "mine",
            kind = kind?.wire,
            dueFrom = from?.atStartOfDay(zone)?.toInstant()?.toString(),
            dueTo = to?.atTime(23, 59, 59, 999_000_000)?.atZone(zone)?.toInstant()?.toString(),
            sort = sort.wire,
            page = page,
            pageSize = pageSize,
        )
    }
}
