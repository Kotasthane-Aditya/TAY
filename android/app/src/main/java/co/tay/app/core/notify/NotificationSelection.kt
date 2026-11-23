package co.tay.app.core.notify

import co.tay.app.domain.model.AppNotification

/** Decides which feed items become system notifications (kept pure so it can be unit tested). */
object NotificationSelection {
    /** [overflow] = fresh items beyond [MAX_INDIVIDUAL]: they are summarised in one notification instead of being dropped silently. */
    data class Result(val toShow: List<AppNotification>, val nextShown: Set<String>, val overflow: Int = 0)

    const val MAX_INDIVIDUAL = 5

    /**
     * Unread items that were not raised before. At most [maxIndividual] (newest first) become notifications; older fresh
     * items are remembered as shown so a first sync on a busy account does not flood the shade. The remembered set only keeps
     * ids still present in the feed, so it cannot grow without bound.
     */
    fun select(all: List<AppNotification>, alreadyShown: Set<String>, maxIndividual: Int = MAX_INDIVIDUAL): Result {
        val fresh = all.filter { !it.read && it.id !in alreadyShown }.sortedByDescending { it.at }
        val present = all.mapTo(HashSet()) { it.id }
        val next = alreadyShown.filterTo(HashSet()) { it in present } + fresh.map { it.id }
        return Result(fresh.take(maxIndividual), next, (fresh.size - maxIndividual).coerceAtLeast(0))
    }

    /** Where tapping the notification goes: tasks open the task, everything else opens the notification list. */
    fun targetUri(n: AppNotification, taskUri: (String) -> String): String {
        val route = co.tay.app.core.navigation.DeepLinks.fromWebPath(n.link)
        return if (route is co.tay.app.core.navigation.TaskDetail) taskUri(route.id) else NOTIFICATIONS_URI
    }

    const val NOTIFICATIONS_URI = "tay://notifications"
}
