package co.tay.app.feature.admin.tasks

import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskSource
import co.tay.app.feature.tasks.voice.TaskFill
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDateTime

/** What the voice box puts into the Assign tasks form. */
class AssignFormFillTest {
    private val due = LocalDateTime.of(2026, 11, 27, 17, 0)
    private val fill = TaskFill(
        title = "Quarterly compliance checklist", priority = Priority.High, due = due,
        assigneeIds = setOf("karan", "sneha"), viaVoice = true, filled = listOf("Title"),
    )

    @Test fun `only what was heard changes and the form is marked as voice`() {
        val form = AssignTaskForm(title = "old", description = "keep me", priority = Priority.Low, tags = "a, b", assignees = setOf("anita"), categoryId = "cat-fin")
        val out = form.withFill(fill)
        assertEquals("Quarterly compliance checklist", out.title)
        assertEquals("keep me", out.description)
        assertEquals("cat-fin", out.categoryId)
        assertEquals("a, b", out.tags)
        assertEquals(setOf("karan", "sneha"), out.assignees)
        assertEquals(Priority.High, out.priority)
        assertEquals(due, out.due)
        assertEquals(TaskSource.Voice, out.source)
    }

    @Test fun `typed text stays a form task and keeps the people when none were named`() {
        val out = AssignTaskForm(assignees = setOf("anita")).withFill(TaskFill(title = "Prepare slides", viaVoice = false))
        assertEquals(setOf("anita"), out.assignees)
        assertEquals(TaskSource.Form, out.source)
    }

    @Test fun `a team keeps its id only when people were found`() {
        val withPeople = AssignTaskForm().withFill(TaskFill(assigneeIds = setOf("karan"), teamId = "t-fin"))
        assertEquals("t-fin", withPeople.teamId)
        val without = AssignTaskForm(teamId = "t-old").withFill(TaskFill(title = "x", teamId = "t-fin"))
        assertEquals("t-old", without.teamId)
    }

    @Test fun `follow-up is switched on with its days and note`() {
        val out = AssignTaskForm().withFill(TaskFill(followUpDays = 2, followUpNote = "Check progress"))
        assertEquals(true, out.followUp); assertEquals("2", out.followUpDays); assertEquals("Check progress", out.followUpNote)
    }
}
