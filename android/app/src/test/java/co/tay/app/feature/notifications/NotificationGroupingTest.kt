package co.tay.app.feature.notifications

import co.tay.app.domain.model.AppNotification
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class NotificationGroupingTest {
    private val utc = ZoneId.of("UTC")
    private val today = LocalDate.of(2026, 11, 17)
    private fun n(id: String, at: String, read: Boolean = false) = AppNotification(id = id, at = at, read = read)

    @Test fun bucketsAreOrderedTodayYesterdayEarlier() {
        val g = NotificationGrouping.group(listOf(n("old", "2026-11-01T10:00:00Z"), n("y", "2026-11-16T23:00:00Z"), n("t", "2026-11-17T01:00:00Z")), false, today, utc)
        assertEquals(listOf(NotificationGroup.Today, NotificationGroup.Yesterday, NotificationGroup.Earlier), g.map { it.first })
        assertEquals(listOf("t"), g[0].second.map { it.id })
    }

    @Test fun unreadFilterDropsReadAndEmptyGroups() {
        val g = NotificationGrouping.group(listOf(n("r", "2026-11-17T01:00:00Z", read = true), n("u", "2026-11-16T01:00:00Z")), true, today, utc)
        assertEquals(listOf(NotificationGroup.Yesterday), g.map { it.first })
    }

    @Test fun badDateFallsBackToEarlier() {
        assertEquals(NotificationGroup.Earlier, NotificationGrouping.groupOf("", today, utc))
    }
}
