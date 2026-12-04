package co.tay.app.feature.tasks

import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskSource
import co.tay.app.feature.tasks.logic.TaskFormLogic
import co.tay.app.feature.tasks.logic.TaskFormState
import co.tay.app.feature.tasks.voice.TaskFill
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

/** What the voice box puts into the New task form. */
class TaskFormFillTest {
    private val due = LocalDateTime.of(2026, 11, 27, 17, 0)
    private val fill = TaskFill(
        title = "Send the Q3 budget report to finance", categoryId = "cat-fin", priority = Priority.High, due = due,
        tags = listOf("budget", "q3"), viaVoice = true,
    )
    private fun form() = TaskFormLogic.emptyForm("me")

    @Test fun `title deadline priority and category are filled`() {
        val out = TaskFormLogic.applyFill(form(), fill, canAssign = false)
        assertEquals("Send the Q3 budget report to finance", out.title)
        assertEquals(due, out.dueAt)
        assertEquals(Priority.High, out.priority)
        assertEquals("cat-fin", out.categoryId)
        assertEquals(listOf("budget", "q3"), out.tags)
    }

    @Test fun `only what was heard changes`() {
        val start = form().copy(title = "old", description = "keep me", priority = Priority.Low, reminderAt = LocalDateTime.of(2026, 11, 27, 9, 0), tags = listOf("keep"))
        val out = TaskFormLogic.applyFill(start, TaskFill(title = "New title"), canAssign = true)
        assertEquals("New title", out.title)
        assertEquals("keep me", out.description)
        assertEquals(Priority.Low, out.priority)
        assertEquals(LocalDateTime.of(2026, 11, 27, 9, 0), out.reminderAt)
        assertEquals(listOf("keep"), out.tags)
    }

    @Test fun `tags are added to existing ones without repeats`() {
        val out = TaskFormLogic.applyFill(form().copy(tags = listOf("Budget", "x")), fill, canAssign = false)
        assertEquals(listOf("Budget", "x", "q3"), out.tags)
    }

    @Test fun `a task filled from dictated words is marked as voice, typed words stay a form task`() {
        assertEquals(TaskSource.Voice, TaskFormLogic.applyFill(form(), fill, false).source)
        assertEquals(TaskSource.Form, TaskFormLogic.applyFill(form(), fill.copy(viaVoice = false), false).source)
    }

    @Test fun `people are only taken when the person may assign`() {
        val withPeople = fill.copy(assigneeIds = setOf("karan", "sneha"), teamId = "t-fin")
        val assigner = TaskFormLogic.applyFill(form(), withPeople, canAssign = true)
        assertEquals(listOf("karan", "sneha"), assigner.assigneeIds); assertEquals("t-fin", assigner.teamId)
        val other = TaskFormLogic.applyFill(form(), withPeople, canAssign = false)
        assertEquals(listOf("me"), other.assigneeIds); assertEquals(null, other.teamId)
    }

    @Test fun `follow-up is switched on, due the given number of days before the deadline`() {
        val out = TaskFormLogic.applyFill(form(), fill.copy(followUpDays = 2, followUpNote = "Check progress"), false)
        assertTrue(out.followUpEnabled)
        assertEquals(due.minusDays(2), out.followUpDueAt)
        assertEquals("Check progress", out.followUpNote)
        assertEquals(Priority.High, out.followUpUrgency)
    }

    @Test fun `no follow-up heard leaves it alone`() {
        val out = TaskFormLogic.applyFill(form(), fill, false)
        assertEquals(false, out.followUpEnabled)
    }

    @Test fun `the title is kept within its limit`() {
        val out = TaskFormLogic.applyFill(form(), TaskFill(title = "x".repeat(300)), false)
        assertEquals(TaskFormLogic.TITLE_MAX, out.title.length)
    }

    @Test fun `the create request carries the voice source`() {
        val req = TaskFormLogic.buildCreate(TaskFormLogic.applyFill(form(), fill, false), showAssign = false)
        assertEquals(TaskSource.Voice, req.source)
        assertEquals(TaskSource.Form, TaskFormLogic.buildCreate(form().copy(title = "x"), showAssign = false).source)
    }
}
