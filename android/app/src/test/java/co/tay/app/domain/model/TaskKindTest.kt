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

    @Test fun `default is Organizational for business accounts and Individual for individual accounts`() {
        assertEquals(TaskKind.Organizational, TaskKind.resolve(null, null, isBusiness = true))
        assertEquals(TaskKind.Individual, TaskKind.resolve(null, TaskKind.Individual, isBusiness = true)) // remembered choice
        assertEquals(TaskKind.Organizational, TaskKind.resolve(null, TaskKind.Organizational, isBusiness = true))
        assertEquals(TaskKind.Individual, TaskKind.resolve(TaskKind.Individual, TaskKind.Organizational, isBusiness = true)) // an explicit request wins
        assertEquals(TaskKind.Individual, TaskKind.resolve(null, null, isBusiness = false))
        assertEquals(TaskKind.Organizational, TaskKind.resolve(null, TaskKind.Organizational, isBusiness = false)) // remembered choice
        assertEquals(TaskKind.Organizational, TaskKind.resolve(TaskKind.Organizational, TaskKind.Individual, isBusiness = false))
    }

    @Test fun `a stored kind (individual accounts) wins over the derived rule`() {
        val orgFiled = task("o", createdBy = me, assignees = listOf(me)).copy(kind = TaskKind.Organizational)
        val indFiled = task("i", createdBy = me, assignees = listOf(me)).copy(kind = TaskKind.Individual)
        assertFalse(TaskKind.isIndividual(orgFiled, me))
        assertTrue(TaskKind.isIndividual(indFiled, me))
        assertEquals(listOf("i"), TaskKind.filter(listOf(orgFiled, indFiled), TaskKind.Individual, me).map { it.id })
        assertEquals(listOf("o"), TaskKind.filter(listOf(orgFiled, indFiled), TaskKind.Organizational, me).map { it.id })
        assertEquals(TaskKind.Organizational, TaskKind.suggest(listOf(orgFiled), me))
        // no stored kind (organisation accounts, older cached copies): the derived rule still applies
        assertTrue(TaskKind.isIndividual(task("n", createdBy = me, assignees = listOf(me)), me))
    }

    @Test fun `the kind survives JSON (the offline cache and the API)`() {
        val json = co.tay.app.core.network.TayJson
        val back = json.decodeFromString<co.tay.app.domain.model.Task>(json.encodeToString(task("x", createdBy = me, assignees = listOf(me)).copy(kind = TaskKind.Organizational)))
        assertEquals(TaskKind.Organizational, back.kind)
        assertNull(json.decodeFromString<co.tay.app.domain.model.Task>("{\"id\":\"y\",\"title\":\"t\"}").kind)
        assertEquals(TaskKind.Individual, json.decodeFromString<co.tay.app.domain.model.Task>("{\"id\":\"y\",\"title\":\"t\",\"kind\":\"individual\"}").kind)
        val req = json.encodeToString(co.tay.app.data.remote.dto.CreateTaskRequest(title = "t", kind = TaskKind.Organizational))
        assertTrue(req, "\"kind\":\"organizational\"" in req)
        assertTrue("\"kind\"" !in json.encodeToString(co.tay.app.data.remote.dto.CreateTaskRequest(title = "t")))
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
