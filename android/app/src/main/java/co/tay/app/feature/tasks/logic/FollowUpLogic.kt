package co.tay.app.feature.tasks.logic

import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.FollowUpWithTask
import co.tay.app.domain.model.FollowUpStatus
import java.time.Instant
import java.time.ZoneId
import co.tay.app.core.i18n.tr

enum class FollowUpGroup {
    Overdue, Today, Upcoming;

    val title: String get() = when (this) { Overdue -> tr("Overdue"); Today -> tr("Today"); Upcoming -> tr("Upcoming") }
}

/** Grouping of open follow-ups, as on the web Follow-ups page. */
object FollowUpLogic {
    fun counts(all: List<FollowUpWithTask>): Map<FollowUpStatus, Int> = FollowUpStatus.entries.associateWith { s -> all.count { it.status == s } }

    /** Overdue (due time passed), Today (rest of today), Upcoming (after today). Empty groups are dropped. */
    fun group(items: List<FollowUpWithTask>, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): List<Pair<FollowUpGroup, List<FollowUpWithTask>>> {
        val endOfToday = now.atZone(zone).toLocalDate().plusDays(1).atStartOfDay(zone).toInstant()
        fun due(f: FollowUpWithTask) = Format.parse(f.dueAt)?.toInstant() ?: Instant.MAX
        val sorted = items.sortedBy(::due)
        return listOf(
            FollowUpGroup.Overdue to sorted.filter { due(it).isBefore(now) },
            FollowUpGroup.Today to sorted.filter { !due(it).isBefore(now) && due(it).isBefore(endOfToday) },
            FollowUpGroup.Upcoming to sorted.filter { !due(it).isBefore(endOfToday) },
        ).filter { it.second.isNotEmpty() }
    }
}
