package co.tay.app.domain.model

import co.tay.app.feature.tasks.task
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TaskKindTest {
    private val me = "me"

    @Test fun `own task assigned to nobody else is individual`() {
        assertTrue(TaskKind.isIndividual(task(createdBy = me, assignees = listOf(me)), me))
        assertTrue(TaskKind.isIndividual(task(createdBy = me, assignees = emptyList()), me))
    }

    @Test fun `delegated, assigned-to-me and shared tasks are organizational`() {
        assertFalse(TaskKind.isIndividual(task(createdBy = me, assignees = listOf("bob")), me)) // I delegated it
        assertFalse(TaskKind.isIndividual(task(createdBy = me, assignees = listOf(me, "bob")), me)) // shared
        assertFalse(TaskKind.isIndividual(task(createdBy = "boss", assignees = listOf(me)), me)) // assigned to me by others
        assertFalse(TaskKind.isIndividual(task(createdBy = "boss", assignees = listOf("bob")), me)) // someone else's task I can see
        assertFalse(TaskKind.isIndividual(task(createdBy = "bob", assignees = listOf("bob")), me)) // another person's personal task (admin view)
    }

    @Test fun `every task is in exactly one kind`() {
        val tasks = listOf(
            task("a", createdBy = me, assignees = listOf(me)), task("b", createdBy = me, assignees = listOf("x")),
            task("c", createdBy = "x", assignees = listOf(me)), task("d", createdBy = "x", assignees = listOf("y")), task("e", createdBy = me, assignees = emptyList()),
        )
        val ind = TaskKind.filter(tasks, TaskKind.Individual, me).map { it.id }
        val org = TaskKind.filter(tasks, TaskKind.Organizational, me).map { it.id }
        assertEquals(listOf("a", "e"), ind)
        assertEquals(listOf("b", "c", "d"), org)
        assertEquals(tasks.map { it.id }.sorted(), (ind + org).sorted())
    }

    @Test fun `filtering is idempotent and a no-op without a kind or user`() {
        val tasks = listOf(task("a", createdBy = me, assignees = listOf(me)), task("c", createdBy = "x", assignees = listOf(me)))
        val once = TaskKind.filter(tasks, TaskKind.Organizational, me)
        assertEquals(once, TaskKind.filter(once, TaskKind.Organizational, me))
        assertEquals(tasks, TaskKind.filter(tasks, null, me))
        assertEquals(tasks, TaskKind.filter(tasks, TaskKind.Individual, null))
    }

    @Test fun `default is Organizational for business accounts and nothing for individual accounts`() {
        assertEquals(TaskKind.Organizational, TaskKind.resolve(null, null, isBusiness = true))
        assertEquals(TaskKind.Individual, TaskKind.resolve(null, TaskKind.Individual, isBusiness = true)) // remembered choice
        assertEquals(TaskKind.Organizational, TaskKind.resolve(null, TaskKind.Organizational, isBusiness = true))
        assertEquals(TaskKind.Individual, TaskKind.resolve(TaskKind.Individual, TaskKind.Organizational, isBusiness = true)) // an explicit request wins
        assertNull(TaskKind.resolve(null, null, isBusiness = false))
        assertNull(TaskKind.resolve(TaskKind.Individual, TaskKind.Individual, isBusiness = false))
    }

    @Test fun `wire values round trip and unknown values are ignored`() {
        TaskKind.entries.forEach { assertEquals(it, TaskKind.fromWire(it.wire)) }
        assertNull(TaskKind.fromWire("mine")); assertNull(TaskKind.fromWire(null))
        assertEquals("Individual tasks", TaskKind.Individual.label); assertEquals("Organizational tasks", TaskKind.Organizational.label)
    }

    @Test fun `legacy scope per kind and permission`() {
        assertEquals("mine", TaskKind.legacyScope(TaskKind.Individual, canViewAll = false))
        assertEquals("mine", TaskKind.legacyScope(TaskKind.Individual, canViewAll = true))
        assertEquals("mine", TaskKind.legacyScope(TaskKind.Organizational, canViewAll = false))
        assertEquals("org", TaskKind.legacyScope(TaskKind.Organizational, canViewAll = true))
    }

    @Test fun `dashboard tiles open the kind their tasks belong to`() {
        val personal = task("a", createdBy = me, assignees = listOf(me))
        val assigned = task("c", createdBy = "boss", assignees = listOf(me))
        assertEquals(TaskKind.Organizational, TaskKind.suggest(listOf(assigned), me)) // assigned tasks are organizational
        assertEquals(TaskKind.Individual, TaskKind.suggest(listOf(personal), me))
        assertEquals(TaskKind.Organizational, TaskKind.suggest(listOf(personal, assigned), me))
        assertNull(TaskKind.suggest(emptyList(), me)) // keep the user's own choice
        assertNull(TaskKind.suggest(listOf(personal), null))
    }
}
