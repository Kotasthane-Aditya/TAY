package co.tay.app.feature.tasks

import co.tay.app.feature.tasks.logic.DialogLogic
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDateTime

class DialogLogicTest {
    private val now = LocalDateTime.of(2026, 11, 17, 10, 30)

    @Test fun snoozePresets() {
        val p = DialogLogic.snoozePresets(now)
        assertEquals(listOf("1 hour", "3 hours", "Tomorrow 9 AM", "In 2 days", "Next week"), p.map { it.label })
        assertEquals(now.plusHours(1), p[0].at)
        assertEquals(LocalDateTime.of(2026, 11, 18, 9, 0), p[2].at)
        assertEquals(LocalDateTime.of(2026, 11, 24, 9, 0), p[4].at)
    }

    @Test fun futureValidation() {
        assertNotNull(DialogLogic.validateFuture(null, now))
        assertNotNull(DialogLogic.validateFuture(now, now))
        assertNull(DialogLogic.validateFuture(now.plusMinutes(1), now))
    }

    @Test fun extensionRules() {
        val due = "2026-11-20T12:00:00Z"
        val tooEarly = DialogLogic.validateExtension(due, LocalDateTime.of(2020, 1, 1, 0, 0), "because I need it")
        assertTrue("requestedDueAt" in tooEarly)
        val shortReason = DialogLogic.validateExtension(due, LocalDateTime.of(2099, 1, 1, 0, 0), "no")
        assertEquals(setOf("reason"), shortReason.keys)
        assertTrue(DialogLogic.validateExtension(due, LocalDateTime.of(2099, 1, 1, 0, 0), "  valid reason ").isEmpty())
        assertTrue("requestedDueAt" in DialogLogic.validateExtension(due, null, "valid reason"))
    }

    @Test fun defaultExtensionDateIsTwoDaysAfterFutureDeadline() {
        val d = DialogLogic.defaultExtensionDate("2099-01-01T00:00:00Z", now)
        assertTrue(d.isAfter(now.plusDays(2)))
        assertEquals(now.plusDays(2), DialogLogic.defaultExtensionDate(null, now))
    }

    @Test fun assignRules() {
        assertEquals("Pick at least one person", DialogLogic.validateAssign(emptyList(), false, ""))
        assertNull(DialogLogic.validateAssign(listOf("a"), false, ""))
        assertNotNull(DialogLogic.validateAssign(listOf("a"), true, "ab"))
        assertNull(DialogLogic.validateAssign(listOf("a"), true, "needs help"))
    }

    @Test fun followUpRules() {
        assertEquals(setOf("note", "dueAt"), DialogLogic.validateFollowUp(" ", null).keys)
        assertTrue(DialogLogic.validateFollowUp("chase", now).isEmpty())
    }
}
