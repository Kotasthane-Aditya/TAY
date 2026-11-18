package co.tay.app.feature.sync

import co.tay.app.core.sync.OutboxOp
import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.CompleteTaskRequest
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.SnoozeTaskRequest
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConflictDiffTest {
    private val server = Task(
        id = "t1", title = "Server title", priority = Priority.High, status = TaskStatus.InProgress, dueAt = "2026-11-20T12:30:00Z",
        tags = listOf("a"), version = 7, updatedAt = "2026-11-17T10:00:00Z",
    )
    private val fmt: (String) -> String = { "D($it)" }

    @Test fun editRowsShowWhatWouldChangeAndSkipTheVersion() {
        val op = OutboxOp.TaskUpdate("t1", patch { set("version", 6); set("title", "Server title"); set("priority", "low"); set("dueAt", null as String?); setStrings("tags", listOf("a")) })
        val rows = ConflictDiff.rows(op, server, fmt).associateBy { it.key }
        assertEquals(setOf("title", "priority", "dueAt", "tags"), rows.keys)
        assertFalse(rows.getValue("title").differs); assertFalse(rows.getValue("tags").differs)
        assertTrue(rows.getValue("priority").differs); assertEquals("Low", rows.getValue("priority").mine); assertEquals("High", rows.getValue("priority").server)
        assertTrue(rows.getValue("dueAt").differs); assertEquals("(cleared)", rows.getValue("dueAt").mine); assertEquals("D(2026-11-20T12:30:00Z)", rows.getValue("dueAt").server)
    }

    @Test fun withoutAServerCopyEveryRowCountsAsChanged() {
        val rows = ConflictDiff.rows(OutboxOp.TaskUpdate("t1", patch { set("title", "x") }), null, fmt)
        assertTrue(rows.single().differs); assertEquals(null, rows.single().server)
    }

    @Test fun completeSnoozeAndDeleteDescribeTheirEffect() {
        val complete = ConflictDiff.rows(OutboxOp.TaskComplete("t1", CompleteTaskRequest(6, note = "done early")), server, fmt).associateBy { it.key }
        assertEquals("Completed", complete.getValue("status").mine); assertEquals("In progress", complete.getValue("status").server); assertTrue(complete.getValue("status").differs)
        assertEquals("done early", complete.getValue("note").mine)
        val snooze = ConflictDiff.rows(OutboxOp.TaskSnooze("t1", SnoozeTaskRequest(6, "reminder", "2026-11-18T09:00:00Z", null)), server, fmt).associateBy { it.key }
        assertEquals("D(2026-11-18T09:00:00Z)", snooze.getValue("until").mine); assertEquals("reminder", snooze.getValue("target").mine)
        val delete = ConflictDiff.rows(OutboxOp.TaskDelete("t1"), server, fmt).single()
        assertEquals("Action", delete.label); assertTrue(delete.differs)
    }

    @Test fun opsWithoutTaskFieldsHaveNoRows() {
        val op = OutboxOp.ExpenseCreate(CreateExpenseRequest(amount = 1.0, category = ExpenseCategory.Food, description = "x", spentOn = "2026-11-17"))
        assertTrue(ConflictDiff.rows(op, server, fmt).isEmpty())
    }

    @Test fun serverFactsListTheContext() {
        val facts = ConflictDiff.serverFacts(server, fmt).toMap()
        assertEquals("Server title", facts["Title"]); assertEquals("In progress", facts["Status"]); assertEquals("7", facts["Version"]); assertEquals("High", facts["Priority"])
    }
}
