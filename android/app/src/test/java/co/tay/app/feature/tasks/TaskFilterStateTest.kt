package co.tay.app.feature.tasks

import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.logic.*
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

class TaskFilterStateTest {
    private val utc = ZoneId.of("UTC")

    @Test fun defaultQueryWithoutKindIsMineDueDateFirst() {
        val q = TaskFilterState().toQuery(zone = utc)
        assertEquals("mine", q.scope); assertNull(q.kind) // individual accounts / no choice: nothing new is sent
        assertEquals("dueAt", q.sort) // earliest deadline first; newest-first is one tap away
        assertNull(q.q)
        assertTrue(q.status.isEmpty() && q.priority.isEmpty() && q.categoryId.isEmpty() && q.assigneeId.isEmpty())
        assertNull(q.dueFrom); assertNull(q.dueTo)
    }

    @Test fun queryCarriesEveryFilterAndPaging() {
        val f = TaskFilterState(
            q = "  budget ", statuses = setOf(TaskStatus.Overdue, TaskStatus.Pending), priorities = setOf(Priority.Low, Priority.High), categoryId = "c1", assigneeId = "u2",
            kind = TaskKind.Organizational, dueFrom = LocalDate.of(2026, 3, 1), dueTo = LocalDate.of(2026, 3, 2), sort = TaskSort.Priority,
        )
        val q = f.toQuery(page = 2, pageSize = 30, zone = utc, canViewAll = true)
        assertEquals("budget", q.q)
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.Overdue), q.status)
        assertEquals(listOf(Priority.High, Priority.Low), q.priority)
        assertEquals(listOf("c1"), q.categoryId); assertEquals(listOf("u2"), q.assigneeId)
        assertEquals("org", q.scope); assertEquals("organizational", q.kind); assertEquals("priority", q.sort)
        assertEquals("2026-03-01T00:00:00Z", q.dueFrom)
        assertEquals("2026-03-02T23:59:59.999Z", q.dueTo)
        assertEquals(2, q.page); assertEquals(30, q.pageSize)
    }

    @Test fun theListHidesCompletedTasksUnlessAStatusIsChosen() {
        assertTrue(TaskFilterState().toQuery(zone = utc).status.isEmpty()) // board and calendar still see every status
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.InProgress, TaskStatus.Overdue), TaskFilterState().toQuery(zone = utc, hideCompleted = true).status)
        val done = TaskFilterState(statuses = setOf(TaskStatus.Completed))
        assertTrue(done.completedOnly)
        assertEquals(listOf(TaskStatus.Completed), done.toQuery(zone = utc, hideCompleted = true).status) // the double tick
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.Completed), TaskFilterState(statuses = setOf(TaskStatus.Pending, TaskStatus.Completed)).toQuery(zone = utc, hideCompleted = true).status)
        assertTrue(!TaskFilterState(statuses = setOf(TaskStatus.Completed, TaskStatus.Pending)).completedOnly && !TaskFilterState().completedOnly)
    }

    @Test fun calendarRangeReplacesDueFilter() {
        val f = TaskFilterState(dueFrom = LocalDate.of(2020, 1, 1))
        val range = CalendarLogic.range(YearMonth.of(2026, 11))
        val q = f.toQuery(calendar = range, zone = utc)
        assertEquals("2026-10-26T00:00:00Z", q.dueFrom)
        assertEquals("2026-12-06T23:59:59.999Z", q.dueTo)
    }

    @Test fun activeCountMatchesWebRules() {
        assertEquals(0, TaskFilterState().activeCount)
        assertEquals(0, TaskFilterState(sort = TaskSort.Priority).activeCount)
        val f = TaskFilterState(q = "x", statuses = setOf(TaskStatus.Pending, TaskStatus.Completed), kind = TaskKind.Individual, dueFrom = LocalDate.now())
        assertEquals(3, f.activeCount) // search, status, due date: the kind is a mode, not a filter
        assertEquals(2, f.sheetCount)
        assertEquals(0, f.cleared().activeCount)
        assertEquals(TaskSort.Priority, f.copy(sort = TaskSort.Priority).cleared().sort)
        assertEquals(TaskKind.Individual, f.cleared().kind) // "Clear filters" keeps the chosen kind
        assertEquals(0, TaskFilterState(kind = TaskKind.Organizational).activeCount)
        assertEquals(0, TaskFilterState(kind = TaskKind.Organizational).sheetCount)
    }

    @Test fun kindQueryCarriesKindAndLegacyScopeForEachRole() {
        val ind = TaskFilterState(kind = TaskKind.Individual)
        // Individual is "mine" for everyone.
        for (viewAll in listOf(false, true)) ind.toQuery(zone = utc, canViewAll = viewAll).let { assertEquals("individual", it.kind); assertEquals("mine", it.scope) }
        val org = TaskFilterState(kind = TaskKind.Organizational)
        org.toQuery(zone = utc, canViewAll = false).let { assertEquals("organizational", it.kind); assertEquals("mine", it.scope) } // employee
        org.toQuery(zone = utc, canViewAll = true).let { assertEquals("organizational", it.kind); assertEquals("org", it.scope) } // admin / manager
    }

    @Test fun kindSurvivesPagingAndCalendarQueries() {
        val f = TaskFilterState(kind = TaskKind.Individual)
        assertEquals("individual", f.toQuery(page = 3, pageSize = 30, zone = utc).kind)
        assertEquals("individual", f.toQuery(calendar = CalendarLogic.range(YearMonth.of(2026, 11)), zone = utc).kind)
    }

    @Test fun togglesAddAndRemove() {
        val f = TaskFilterState().toggleStatus(TaskStatus.Pending).togglePriority(Priority.High)
        assertEquals(setOf(TaskStatus.Pending), f.statuses)
        assertEquals(emptySet<TaskStatus>(), f.toggleStatus(TaskStatus.Pending).statuses)
        assertEquals(emptySet<Priority>(), f.togglePriority(Priority.High).priorities)
    }
}
