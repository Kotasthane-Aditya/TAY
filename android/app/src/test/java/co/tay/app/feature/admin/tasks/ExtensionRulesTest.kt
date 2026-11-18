package co.tay.app.feature.admin.tasks

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class ExtensionRulesTest {
    private val utc = ZoneId.of("UTC")
    private val current = "2026-11-20T12:00:00Z"

    @Test fun `reject needs a reason`() {
        assertEquals("Explain why the request is rejected", ExtensionRules.validate(false, null, "  ", current, utc)["note"])
        assertTrue(ExtensionRules.validate(false, null, "Too late", current, utc).isEmpty())
    }

    @Test fun `approve needs a date after the current deadline`() {
        assertEquals("Pick a deadline", ExtensionRules.validate(true, null, "", current, utc)["approvedDueAt"])
        assertEquals("Must be after the current deadline", ExtensionRules.validate(true, LocalDateTime.of(2026, 11, 20, 12, 0), "", current, utc)["approvedDueAt"])
        assertEquals("Must be after the current deadline", ExtensionRules.validate(true, LocalDateTime.of(2026, 11, 19, 12, 0), "", current, utc)["approvedDueAt"])
        assertTrue(ExtensionRules.validate(true, LocalDateTime.of(2026, 11, 20, 12, 1), "", current, utc).isEmpty())
        // no current deadline: any date is fine
        assertTrue(ExtensionRules.validate(true, LocalDateTime.of(2020, 1, 1, 0, 0), "", null, utc).isEmpty())
    }

    @Test fun `extra days are whole calendar days`() {
        assertEquals(3L, ExtensionRules.extraDays("2026-11-20T10:00:00Z", "2026-11-23T08:00:00Z"))
        assertNull(ExtensionRules.extraDays(null, "2026-11-23T08:00:00Z"))
    }
}
