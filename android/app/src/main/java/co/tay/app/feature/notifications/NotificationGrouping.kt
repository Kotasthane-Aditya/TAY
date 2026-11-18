package co.tay.app.feature.notifications

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.AppNotification
import java.time.LocalDate
import java.time.ZoneId

enum class NotificationGroup(val title: String) { Today("Today"), Yesterday("Yesterday"), Earlier("Earlier") }

/** Today / Yesterday / Earlier buckets of the feed (web `NotificationsPage.groupOf`). */
object NotificationGrouping {
    fun groupOf(iso: String, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): NotificationGroup {
        val d = Format.parse(iso)?.withZoneSameInstant(zone)?.toLocalDate() ?: return NotificationGroup.Earlier
        return when (d) { today -> NotificationGroup.Today; today.minusDays(1) -> NotificationGroup.Yesterday; else -> NotificationGroup.Earlier }
    }

    fun group(list: List<AppNotification>, unreadOnly: Boolean, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): List<Pair<NotificationGroup, List<AppNotification>>> =
        list.filter { !unreadOnly || !it.read }
            .groupBy { groupOf(it.at, today, zone) }
            .toSortedMap(compareBy { it.ordinal })
            .map { (g, items) -> g to items }
}
