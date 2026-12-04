package co.tay.app.feature.admin.tasks

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.model.Team
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class AdminTasksLogicTest {
    @Test fun `filters build an org scope query`() {
        val q = AdminTaskFilters(search = "  budget ", status = TaskStatus.Overdue, priority = Priority.High, categoryId = "c1", assigneeId = "u1", sort = "-updatedAt").toQuery(2, 30)
        assertEquals("org", q.scope); assertEquals("budget", q.q); assertEquals(listOf(TaskStatus.Overdue), q.status)
        assertEquals(listOf(Priority.High), q.priority); assertEquals(listOf("c1"), q.categoryId); assertEquals(listOf("u1"), q.assigneeId)
        assertEquals("-updatedAt", q.sort); assertEquals(2, q.page); assertEquals(30, q.pageSize)
    }

    @Test fun `empty filters send no lists and a blank search becomes null`() {
        val q = AdminTaskFilters(search = "   ").toQuery()
        assertNull(q.q); assertTrue(q.status.isEmpty() && q.priority.isEmpty() && q.categoryId.isEmpty() && q.assigneeId.isEmpty()); assertEquals("dueAt", q.sort); assertNull(q.page)
    }

    @Test fun `active filter count and clearing keep the sort`() {
        val f = AdminTaskFilters(search = "x", status = TaskStatus.Pending, sort = "priority")
        assertEquals(2, f.activeCount)
        val c = f.cleared()
        assertEquals(0, c.activeCount); assertEquals("priority", c.sort)
    }

    @Test fun `selection toggles selects all and prunes`() {
        val visible = listOf("a", "b", "c")
        var sel = TaskSelection.toggle(emptySet(), "a")
        assertEquals(setOf("a"), sel)
        assertEquals(emptySet<String>(), TaskSelection.toggle(sel, "a"))
        assertFalse(TaskSelection.allSelected(visible, sel))
        sel = TaskSelection.toggleAll(visible, sel)
        assertEquals(setOf("a", "b", "c"), sel); assertTrue(TaskSelection.allSelected(visible, sel))
        assertEquals(emptySet<String>(), TaskSelection.toggleAll(visible, sel))
        assertEquals(setOf("a"), TaskSelection.prune(setOf("a", "gone"), visible))
        assertFalse(TaskSelection.allSelected(emptyList(), emptySet()))
    }

    @Test fun `bulk run counts successes failures queued and keeps the first error`() = runBlocking {
        val o = runBulk(listOf(1, 2, 3, 4, 5)) { n ->
            when (n) {
                2 -> AppResult.Failure(ApiError(ErrorKind.Validation, "bad two"))
                4 -> AppResult.Failure(ApiError(ErrorKind.Server, "bad four"))
                5 -> AppResult.Success(true)
                else -> AppResult.Success(false)
            }
        }
        assertEquals(BulkOutcome(ok = 3, failed = 2, firstError = "bad two", queued = 1), o)
        assertEquals(BulkOutcome(0, 0, null, 0), runBulk(emptyList<Int>()) { AppResult.Success(false) })
    }

    private fun person(id: String, active: Boolean = true, role: SystemRole = SystemRole.Employee) = DirectoryEntry(id, "Person $id", "$id@x.test", active = active, role = role)

    @Test fun `team selection adds only active members and the team id lasts while the team is whole`() {
        val people = listOf(person("a"), person("b", active = false), person("c"))
        val team = Team("t1", name = "Ops", memberIds = listOf("a", "b", "c"))
        val sel = AssigneeSelection.applyTeam(setOf("z"), team, people)
        assertEquals(setOf("z", "a", "c"), sel)
        // team contains an inactive member so it is never "whole" once only active people are selected
        assertNull(AssigneeSelection.effectiveTeamId("t1", listOf(team), sel))
        val whole = Team("t2", name = "Core", memberIds = listOf("a", "c"))
        assertEquals("t2", AssigneeSelection.effectiveTeamId("t2", listOf(whole), sel))
        assertNull(AssigneeSelection.effectiveTeamId("t2", listOf(whole), setOf("a")))
        assertNull(AssigneeSelection.effectiveTeamId(null, listOf(whole), sel))
    }

    @Test fun `people filter hides inactive matches name or email and sorts`() {
        val people = listOf(person("zed"), person("amy"), person("old", active = false), person("mgr", role = SystemRole.Manager))
        assertEquals(listOf("amy", "mgr", "zed"), AssigneeSelection.filter(people, "").map { it.id })
        assertEquals(listOf("amy"), AssigneeSelection.filter(people, "AMY@X").map { it.id })
        assertEquals(listOf("mgr"), AssigneeSelection.filter(people, "") { it.role == SystemRole.Manager }.map { it.id })
        assertEquals(setOf("a"), AssigneeSelection.toggle(setOf("b"), "a", single = true))
        assertEquals(emptySet<String>(), AssigneeSelection.toggle(setOf("a"), "a", single = true))
        assertEquals(setOf("a", "b"), AssigneeSelection.toggle(setOf("a"), "b", single = false))
    }

    @Test fun `task csv uses the web columns and lookups`() {
        val t = Task(
            id = "1", number = "HR-0001", title = "Plan, \"q4\"", categoryId = "c1", priority = Priority.High, status = TaskStatus.Overdue,
            dueAt = "2026-11-10T12:30:00Z", assigneeIds = listOf("u1", "u2"), tags = listOf("a", "b"), escalated = true, carryForwardCount = 2,
        )
        val rows = taskCsvRows(listOf(t), { if (it == "c1") "HR" else "" }, { if (it == "u1") "Asha" else it }, ZoneId.of("UTC"))
        assertEquals(listOf("Number", "Title", "Category", "Assignees", "Priority", "Status", "Due date", "Tags", "Escalated", "Carried forward"), rows[0])
        assertEquals(listOf<Any?>("HR-0001", "Plan, \"q4\"", "HR", "Asha; u2", "High", "Overdue", "2026-11-10 12:30", "a; b", "Yes", 2), rows[1])
    }

    @Test fun `formatting helpers match the web`() {
        assertEquals("—", fmtHours(0.0)); assertEquals("5.5 h", fmtHours(5.5)); assertEquals("12 h", fmtHours(12.0)); assertEquals("3.0 days", fmtHours(72.0))
        assertEquals("67%", pct(66.7))
    }

    @Test fun `plural sentences read correctly in English`() {
        val key = "{count, plural, one {Mark # task complete?} other {Mark # tasks complete?}}"
        assertEquals("Mark 1 task complete?", co.tay.app.core.i18n.tr(key, "count" to 1))
        assertEquals("Mark 3 tasks complete?", co.tay.app.core.i18n.tr(key, "count" to 3))
        assertEquals("Showing 30 of 1 task", co.tay.app.core.i18n.tr("Showing {shown} of {total, plural, one {# task} other {# tasks}}", "shown" to 30, "total" to 1))
    }

    @Test fun `report and alert labels follow the language at read time`() {
        assertEquals("Overdue", co.tay.app.feature.admin.dashboard.AlertFilter.Overdue.label)
        assertEquals("7 days", co.tay.app.feature.admin.reports.RangePreset.Days7.label)
        assertEquals("Week", co.tay.app.feature.admin.reports.GroupBy.Week.label)
        assertEquals("Title", BulkField.Title.title); assertEquals("Title", BulkField.Title.label)
        assertEquals("Excel", co.tay.app.feature.admin.reports.ExportKind.Excel.label)
    }
}
}

class AssignTaskRulesTest {
    private val now = LocalDateTime.of(2026, 11, 17, 10, 0)
    private val utc = ZoneId.of("UTC")
    private fun form(change: AssignTaskForm.() -> AssignTaskForm = { this }) = AssignTaskForm(title = "Ship it", assignees = setOf("u1")).change()

    @Test fun `valid form has no errors`() = assertTrue(AssignTaskRules.validate(form(), now).isEmpty())

    @Test fun `title and assignees are required`() {
        val e = AssignTaskRules.validate(AssignTaskForm(title = "  "), now)
        assertEquals("Title is required", e["title"]); assertEquals("Pick at least one person", e["assigneeIds"])
    }

    @Test fun `manual number format only matters for shared tasks`() {
        assertEquals(1, AssignTaskRules.validate(form { copy(numberOverride = "hr-1") }, now).size)
        assertTrue(AssignTaskRules.validate(form { copy(numberOverride = "HR-0420") }, now).isEmpty())
        assertTrue(AssignTaskRules.validate(form { copy(numberOverride = "bad", mode = AssignMode.Separate) }, now).isEmpty())
        assertTrue(AssignTaskRules.validate(form { copy(numberOverride = "ABCDEF-1") }, now).containsKey("numberOverride"))
    }

    @Test fun `deadline in the past and reminder after deadline are rejected`() {
        assertEquals("Deadline is in the past", AssignTaskRules.validate(form { copy(due = now.minusMinutes(1)) }, now)["dueAt"])
        assertEquals("Reminder should be before the deadline", AssignTaskRules.validate(form { copy(due = now.plusDays(1), reminder = now.plusDays(2)) }, now)["reminderAt"])
        assertTrue(AssignTaskRules.validate(form { copy(due = now.plusDays(1), reminder = now.plusHours(2)) }, now).isEmpty())
    }

    @Test fun `follow up needs a deadline and 0 to 60 days`() {
        assertEquals("Set a deadline to schedule a follow-up", AssignTaskRules.validate(form { copy(followUp = true) }, now)["followUp"])
        assertEquals("Enter 0–60 days", AssignTaskRules.validate(form { copy(followUp = true, due = now.plusDays(5), followUpDays = "61") }, now)["followUp"])
        assertEquals("Enter 0–60 days", AssignTaskRules.validate(form { copy(followUp = true, due = now.plusDays(5), followUpDays = "") }, now)["followUp"])
        assertTrue(AssignTaskRules.validate(form { copy(followUp = true, due = now.plusDays(5), followUpDays = "0") }, now).isEmpty())
    }

    @Test fun `shared mode makes one request with team and manual number`() {
        val reqs = AssignTaskRules.requests(
            form { copy(assignees = setOf("u1", "u2"), numberOverride = "HR-0420", tags = " a, ,b ", description = "  d ", categoryId = "c1", due = now.plusDays(2), reminder = now.plusDays(1)) },
            teamId = "t1", zone = utc, clientId = { "cid-$it" },
        )
        assertEquals(1, reqs.size)
        val r = reqs[0]
        assertEquals("cid-shared", r.clientId); assertEquals(listOf("u1", "u2"), r.assigneeIds); assertEquals("t1", r.teamId); assertEquals("HR-0420", r.numberOverride)
        assertEquals(listOf("a", "b"), r.tags); assertEquals("d", r.description); assertEquals("c1", r.categoryId)
        assertEquals("2026-11-19T10:00:00Z", r.dueAt); assertEquals("2026-11-18T10:00:00Z", r.reminderAt)
    }

    @Test fun `separate mode makes a task per person without team or manual number`() {
        val reqs = AssignTaskRules.requests(form { copy(mode = AssignMode.Separate, assignees = setOf("u1", "u2"), numberOverride = "HR-1") }, "t1", utc) { "cid-$it" }
        assertEquals(listOf(listOf("u1"), listOf("u2")), reqs.map { it.assigneeIds })
        assertEquals(listOf("cid-u1", "cid-u2"), reqs.map { it.clientId })
        assertTrue(reqs.all { it.teamId == null && it.numberOverride == null })
    }

    @Test fun `follow up is scheduled days before the deadline with the task priority`() {
        val r = AssignTaskRules.requests(form { copy(due = now.plusDays(10), followUp = true, followUpDays = "3", priority = Priority.High) }, null, utc) { it }[0]
        assertEquals("2026-11-24T10:00:00Z", r.followUp!!.dueAt)
        assertEquals(Priority.High, r.followUp!!.urgency)
        assertEquals("Follow up on \"Ship it\"", r.followUp!!.note)
        assertNull(AssignTaskRules.requests(form { copy(followUp = true) }, null, utc) { it }[0].followUp)
    }

    @Test fun `number preview pads the next sequence`() {
        assertEquals("HR-0004", AssignTaskRules.numberPreview(Category("c", name = "HR", prefix = "HR", nextSequence = 4)))
        assertNull(AssignTaskRules.numberPreview(null))
    }
}
