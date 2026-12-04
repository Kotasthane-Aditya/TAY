package co.tay.app.feature.tasks

import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.PolishFollowUp
import co.tay.app.data.remote.dto.PolishTaskResponse
import co.tay.app.domain.model.*
import co.tay.app.feature.tasks.logic.*
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDateTime

class TaskFormLogicTest {
    private val due = LocalDateTime.of(2030, 5, 1, 17, 0)

    @Test fun titleIsRequired() {
        assertEquals(setOf("title"), TaskFormLogic.validate(TaskFormState(title = "  "), false).keys)
        assertTrue(TaskFormLogic.validate(TaskFormState(title = "Ship it"), false).isEmpty())
    }

    @Test fun followUpNeedsADateAndDeadlineChangeNeedsAReason() {
        val f = TaskFormState(title = "x", followUpEnabled = true, changeReason = " ")
        assertEquals(setOf("followUpDueAt", "changeReason"), TaskFormLogic.validate(f, needsReason = true).keys)
        assertTrue(TaskFormLogic.validate(f.copy(followUpDueAt = due, changeReason = "client moved"), true).isEmpty())
        assertEquals(setOf("followUpDueAt"), TaskFormLogic.validate(f, needsReason = false).keys)
    }

    @Test fun warnings() {
        assertTrue(TaskFormLogic.reminderAfterDue(TaskFormState(dueAt = due, reminderAt = due)))
        assertFalse(TaskFormLogic.reminderAfterDue(TaskFormState(dueAt = due, reminderAt = due.minusHours(1))))
        assertFalse(TaskFormLogic.reminderAfterDue(TaskFormState(reminderAt = due)))
        assertTrue(TaskFormLogic.followUpAfterDue(TaskFormState(dueAt = due, followUpEnabled = true, followUpDueAt = due.plusDays(1))))
        assertFalse(TaskFormLogic.followUpAfterDue(TaskFormState(dueAt = due, followUpEnabled = false, followUpDueAt = due.plusDays(1))))
    }

    @Test fun tagsAreNormalisedDedupedAndCapped() {
        assertEquals("q3-report", TaskFormLogic.normalizeTag("  #Q3 Report "))
        assertEquals(listOf("a", "b"), TaskFormLogic.addTags(listOf("a"), "A, b ,, #a"))
        val many = (1..25).joinToString(",") { "t$it" }
        assertEquals(TaskFormLogic.MAX_TAGS, TaskFormLogic.addTags(emptyList(), many).size)
    }

    @Test fun createRequestHonoursAssignPermission() {
        val f = TaskFormState(
            title = " Plan ", description = " ", categoryId = "c1", priority = Priority.High, dueAt = due, tags = listOf("x"), assigneeIds = listOf("u1", "u2"), teamId = "t1",
            numberOverride = " PRJ-9 ", followUpEnabled = true, followUpNote = "", followUpDueAt = due.minusDays(1), files = listOf(FileRef("f1", "a.pdf", 1), FileRef("f2", "b.pdf", 1, existing = true)),
        )
        val withAssign = TaskFormLogic.buildCreate(f, showAssign = true, clientId = "cid")
        assertEquals("Plan", withAssign.title); assertNull(withAssign.description)
        assertEquals("PRJ-9", withAssign.numberOverride); assertEquals(listOf("u1", "u2"), withAssign.assigneeIds); assertEquals("t1", withAssign.teamId)
        assertEquals("Follow up", withAssign.followUp?.note); assertEquals(listOf("f1"), withAssign.attachmentIds); assertEquals("cid", withAssign.clientId)
        assertEquals(Format.toIso(due), withAssign.dueAt)
        val plain = TaskFormLogic.buildCreate(f, showAssign = false)
        assertNull(plain.numberOverride); assertNull(plain.assigneeIds); assertNull(plain.teamId)
    }

    @Test fun individualAccountsSendTheChosenKindOthersDoNot() {
        val f = TaskFormState(title = "Plan", kind = TaskKind.Organizational)
        assertEquals(TaskKind.Organizational, TaskFormLogic.buildCreate(f, showAssign = false, showKind = true).kind)
        assertNull(TaskFormLogic.buildCreate(f, showAssign = true, showKind = false).kind) // organisation accounts derive it
        assertEquals(TaskKind.Individual, TaskFormLogic.buildCreate(TaskFormState(title = "Plan"), showAssign = false, showKind = true).kind)
        assertEquals(TaskKind.Organizational, TaskFormLogic.emptyForm("me", TaskKind.Organizational).kind)
    }

    private val base = Task(
        id = "t", title = "Old", description = "d", categoryId = "c1", priority = Priority.Medium, dueAt = Format.toIso(due), tags = listOf("a"),
        createdBy = "u1", assigneeIds = listOf("u1", "u2"), version = 3,
    )

    @Test fun patchContainsOnlyChanges() {
        val unchanged = TaskFormLogic.fromTask(base)
        assertTrue(TaskFormLogic.buildPatch(unchanged, base, true, false).isEmpty())
        val edited = unchanged.copy(title = "New", categoryId = null, dueAt = null, tags = listOf("a", "b"), priority = Priority.High, changeReason = " moved ")
        val p = TaskFormLogic.buildPatch(edited, base, showAssign = true, needsReason = true)
        assertEquals("New", p["title"]?.jsonPrimitive?.content)
        assertEquals(JsonNull, p["categoryId"]); assertEquals(JsonNull, p["dueAt"])
        assertEquals("high", p["priority"]?.jsonPrimitive?.content)
        assertEquals(listOf("a", "b"), p["tags"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals("moved", p["changeReason"]?.jsonPrimitive?.content)
        assertFalse("description" in p); assertFalse("assigneeIds" in p)
    }

    @Test fun assigneesOnlyPatchedWhenPermitted() {
        val f = TaskFormLogic.fromTask(base).copy(assigneeIds = listOf("u1"))
        assertTrue("assigneeIds" in TaskFormLogic.buildPatch(f, base, showAssign = true, needsReason = false))
        assertFalse("assigneeIds" in TaskFormLogic.buildPatch(f, base, showAssign = false, needsReason = false))
    }

    @Test fun reasonOnlyWhenDeadlineChangesAndNeeded() {
        val f = TaskFormLogic.fromTask(base).copy(changeReason = "x")
        assertFalse("changeReason" in TaskFormLogic.buildPatch(f, base, true, true))
        assertTrue("changeReason" in TaskFormLogic.buildPatch(f.copy(dueAt = due.plusDays(1)), base, true, true))
        assertFalse("changeReason" in TaskFormLogic.buildPatch(f.copy(dueAt = due.plusDays(1)), base, true, false))
        assertTrue(TaskFormLogic.dueChanged(f.copy(dueAt = due.plusDays(1)), base))
        assertFalse(TaskFormLogic.dueChanged(f, base))
    }

    @Test fun followUpChangeDetection() {
        val withFu = base.copy(followUp = FollowUp("f", "t", "chase", Format.toIso(due), Priority.Low))
        val form = TaskFormLogic.fromTask(withFu)
        assertTrue(form.followUpEnabled)
        assertFalse(TaskFormLogic.followUpChanged(form, withFu))
        assertTrue(TaskFormLogic.followUpChanged(form.copy(followUpEnabled = false), withFu))
        assertTrue(TaskFormLogic.followUpChanged(form.copy(followUpNote = "other"), withFu))
        // A completed follow-up is not editable: the form starts with it off.
        assertFalse(TaskFormLogic.fromTask(withFu.copy(followUp = withFu.followUp!!.copy(status = FollowUpStatus.Done))).followUpEnabled)
    }

    @Test fun numberPreviewPadsSequence() {
        assertEquals("PRJ-0007", TaskFormLogic.numberPreview(Category(id = "c", name = "P", prefix = "PRJ", nextSequence = 7)))
        assertEquals("", TaskFormLogic.numberPreview(null))
    }

    // ---- Improve with AI ----

    private val cats = listOf(Category(id = "c1", name = "Finance"), Category(id = "c2", name = "Ops"))
    private val suggestion = PolishTaskResponse(
        title = "Send Q3 report to finance", description = "With charts", categoryId = "c2", priority = Priority.High, tags = listOf("a", "q3"),
        dueAt = "2030-06-01T10:00:00Z", dueAtPhrase = "next month", followUp = PolishFollowUp("Check approval", "2030-06-02T10:00:00Z", Priority.Low),
    )

    @Test fun polishRowsOnlyListDifferences() {
        val form = TaskFormState(title = "send q3 report", categoryId = "c1", priority = Priority.Medium, tags = listOf("a"))
        val rows = TaskFormLogic.polishRows(suggestion, form, cats)
        assertEquals(
            listOf(PolishField.Title, PolishField.Description, PolishField.CategoryId, PolishField.Priority, PolishField.Tags, PolishField.DueAt, PolishField.FollowUp),
            rows.map { it.field },
        )
        assertEquals("Finance", rows.first { it.field == PolishField.CategoryId }.current)
        assertEquals("a, q3", rows.first { it.field == PolishField.Tags }.suggested)
        val same = form.copy(title = suggestion.title, description = "With charts", categoryId = "c2", priority = Priority.High, tags = listOf("a", "q3"))
        assertTrue(TaskFormLogic.polishRows(suggestion.copy(dueAt = null, followUp = null), same, cats).isEmpty())
    }

    @Test fun applyNeverTouchesOtherFieldsAndUndoRestores() {
        val form = TaskFormState(title = "orig", description = "keep", tags = listOf("a"))
        val applied = TaskFormLogic.applyPolish(form, suggestion, PolishField.Title, form)
        assertEquals("Send Q3 report to finance", applied.title); assertEquals("keep", applied.description)
        val tags = TaskFormLogic.applyPolish(applied, suggestion, PolishField.Tags, form)
        assertEquals(listOf("a", "q3"), tags.tags)
        val fu = TaskFormLogic.applyPolish(tags, suggestion, PolishField.FollowUp, form)
        assertTrue(fu.followUpEnabled); assertEquals("Check approval", fu.followUpNote); assertEquals(Priority.Low, fu.followUpUrgency)
        val undone = TaskFormLogic.undoPolish(fu, form, setOf(PolishField.Title, PolishField.Tags, PolishField.FollowUp))
        assertEquals(form, undone)
    }

    @Test fun editingTheKindPatchesOnlyForIndividualAccounts() {
        val task = base.copy(assigneeIds = listOf("u1"), kind = TaskKind.Individual)
        val form = TaskFormLogic.fromTask(task)
        assertEquals(TaskKind.Individual, form.kind)
        assertTrue(TaskFormLogic.buildPatch(form, task, false, false, showKind = true).isEmpty())
        val moved = form.copy(kind = TaskKind.Organizational)
        assertEquals("organizational", TaskFormLogic.buildPatch(moved, task, false, false, showKind = true)["kind"]?.jsonPrimitive?.content)
        assertFalse("kind" in TaskFormLogic.buildPatch(moved, task, false, false, showKind = false))
        // a task cached before the kind existed counts as individual
        assertTrue(TaskFormLogic.buildPatch(TaskFormLogic.fromTask(base), base, false, false, showKind = true).isEmpty())
    }
}
