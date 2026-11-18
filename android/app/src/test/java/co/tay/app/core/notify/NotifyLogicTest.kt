package co.tay.app.core.notify

import co.tay.app.core.navigation.DeepLinks
import co.tay.app.domain.model.AppNotification
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.tasks.task
import org.junit.Assert.*
import org.junit.Test

class NotifyLogicTest {
    private fun n(id: String, at: String = "2026-11-17T10:00:00Z", read: Boolean = false, link: String? = null) = AppNotification(id = id, at = at, read = read, link = link)

    @Test fun onlyUnreadNotYetShownAreRaised() {
        val r = NotificationSelection.select(listOf(n("a"), n("b", read = true), n("c")), alreadyShown = setOf("c"))
        assertEquals(listOf("a"), r.toShow.map { it.id })
        assertEquals(setOf("a", "c"), r.nextShown)
    }

    @Test fun newestFirstAndCappedButAllRemembered() {
        val feed = (1..8).map { n("n$it", at = "2026-11-17T10:0$it:00Z") }
        val r = NotificationSelection.select(feed, emptySet(), maxIndividual = 3)
        assertEquals(listOf("n8", "n7", "n6"), r.toShow.map { it.id })
        assertEquals(8, r.nextShown.size)
    }

    @Test fun rememberedSetForgetsIdsThatLeftTheFeed() {
        val r = NotificationSelection.select(listOf(n("a")), alreadyShown = setOf("gone", "a"))
        assertTrue(r.toShow.isEmpty())
        assertEquals(setOf("a"), r.nextShown)
    }

    @Test fun tapTargetIsTaskOrNotificationList() {
        assertEquals("tay://tasks/abc", NotificationSelection.targetUri(n("1", link = "/app/tasks/abc"), DeepLinks::taskUri))
        assertEquals(NotificationSelection.NOTIFICATIONS_URI, NotificationSelection.targetUri(n("1", link = "/admin/extensions"), DeepLinks::taskUri))
        assertEquals(NotificationSelection.NOTIFICATIONS_URI, NotificationSelection.targetUri(n("1", link = null), DeepLinks::taskUri))
    }

    @Test fun reminderDelayRules() {
        val now = java.time.Instant.parse("2026-11-17T10:00:00Z").toEpochMilli()
        assertEquals(3_600_000L, ReminderPlan.delayMillis(task(reminderAt = "2026-11-17T11:00:00Z"), now))
        assertNull(ReminderPlan.delayMillis(task(reminderAt = "2026-11-17T09:00:00Z"), now))
        assertNull(ReminderPlan.delayMillis(task(reminderAt = null), now))
        assertNull(ReminderPlan.delayMillis(task(reminderAt = "2026-11-17T11:00:00Z", status = TaskStatus.Completed), now))
        assertNull(ReminderPlan.delayMillis(task(reminderAt = "garbage"), now))
        assertEquals("task-reminder-x", ReminderPlan.uniqueName("x"))
    }
}
