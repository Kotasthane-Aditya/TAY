package co.tay.app.feature.tasks

import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.logic.*
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

class TaskFilterStateTest {
    private val utc = ZoneId.of("UTC")

    @Test fun defaultQueryIsMineSortedByDueDate() {
        val q = TaskFilterState().toQuery(zone = utc)
        assertEquals("mine", q.scope)
        assertEquals("dueAt", q.sort)
        assertNull(q.q)
        assertTrue(q.status.isEmpty() && q.priority.isEmpty() && q.categoryId.isEmpty() && q.assigneeId.isEmpty())
        assertNull(q.dueFrom); assertNull(q.dueTo)
    }

    @Test fun queryCarriesEveryFilterAndPaging() {
        val f = TaskFilterState(
            q = "  budget ", statuses = setOf(TaskStatus.Overdue, TaskStatus.Pending), priorities = setOf(Priority.Low, Priority.High), categoryId = "c1", assigneeId = "u2",
            scope = TaskScope.Org, dueFrom = LocalDate.of(2026, 3, 1), dueTo = LocalDate.of(2026, 3, 2), sort = TaskSort.Priority,
        )
        val q = f.toQuery(page = 2, pageSize = 30, zone = utc)
        assertEquals("budget", q.q)
        assertEquals(listOf(TaskStatus.Pending, TaskStatus.Overdue), q.status)
        assertEquals(listOf(Priority.High, Priority.Low), q.priority)
        assertEquals(listOf("c1"), q.categoryId); assertEquals(listOf("u2"), q.assigneeId)
        assertEquals("org", q.scope); assertEquals("priority", q.sort)
        assertEquals("2026-03-01T00:00:00Z", q.dueFrom)
        assertEquals("2026-03-02T23:59:59.999Z", q.dueTo)
        assertEquals(2, q.page); assertEquals(30, q.pageSize)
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
        val f = TaskFilterState(q = "x", statuses = setOf(TaskStatus.Pending, TaskStatus.Completed), scope = TaskScope.Assigned, dueFrom = LocalDate.now())
        assertEquals(4, f.activeCount)
        assertEquals(2, f.sheetCount)
        assertEquals(0, f.cleared().activeCount)
        assertEquals(TaskSort.Priority, f.copy(sort = TaskSort.Priority).cleared().sort)
    }

    @Test fun togglesAddAndRemove() {
        val f = TaskFilterState().toggleStatus(TaskStatus.Pending).togglePriority(Priority.High)
        assertEquals(setOf(TaskStatus.Pending), f.statuses)
        assertEquals(emptySet<TaskStatus>(), f.toggleStatus(TaskStatus.Pending).statuses)
        assertEquals(emptySet<Priority>(), f.togglePriority(Priority.High).priorities)
    }
}
