package co.tay.app.feature.tasks

import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.feature.tasks.logic.FollowUpGroup
import co.tay.app.feature.tasks.logic.FollowUpLogic
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class FollowUpLogicTest {
    private val utc = ZoneId.of("UTC")
    private val now = Instant.parse("2026-11-17T10:00:00Z")
    private fun fu(id: String, due: String, status: FollowUpStatus = FollowUpStatus.Pending) = FollowUpWithTask(id = id, dueAt = due, status = status)

    @Test fun groupsOverdueTodayUpcoming() {
        val groups = FollowUpLogic.group(
            listOf(fu("up", "2026-11-18T09:00:00Z"), fu("late", "2026-11-16T09:00:00Z"), fu("today", "2026-11-17T18:00:00Z"), fu("late2", "2026-11-17T09:00:00Z")), now, utc,
        )
        assertEquals(listOf(FollowUpGroup.Overdue, FollowUpGroup.Today, FollowUpGroup.Upcoming), groups.map { it.first })
        assertEquals(listOf("late", "late2"), groups[0].second.map { it.id })
        assertEquals(listOf("today"), groups[1].second.map { it.id })
    }

    @Test fun emptyGroupsAreDropped() {
        assertEquals(listOf(FollowUpGroup.Upcoming), FollowUpLogic.group(listOf(fu("a", "2027-01-01T00:00:00Z")), now, utc).map { it.first })
        assertTrue(FollowUpLogic.group(emptyList(), now, utc).isEmpty())
    }

    @Test fun countsPerStatus() {
        val c = FollowUpLogic.counts(listOf(fu("a", "x"), fu("b", "x", FollowUpStatus.Done), fu("c", "x", FollowUpStatus.Done)))
        assertEquals(1, c[FollowUpStatus.Pending]); assertEquals(2, c[FollowUpStatus.Done]); assertEquals(0, c[FollowUpStatus.Rescheduled])
    }
}
