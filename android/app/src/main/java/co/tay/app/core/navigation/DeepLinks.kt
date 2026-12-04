package co.tay.app.core.navigation

import androidx.navigation.NavDeepLink
import androidx.navigation.navDeepLink

/** Deep-link patterns. Register them on the matching `composable<…>(deepLinks = …)`. */
object DeepLinks {
    const val WEB_HOST = "https://tay.co.in"

    /** Company join link: `https://tay.co.in/join/<token>` (verified app link) or `tay://join/<token>`. */
    val join: List<NavDeepLink> = listOf(
        navDeepLink<Join>(basePath = "$WEB_HOST/join"),
        navDeepLink<Join>(basePath = "tay://join"),
    )

    /** Used by local notifications: `tay://tasks/<id>`. */
    val task: List<NavDeepLink> = listOf(navDeepLink<TaskDetail>(basePath = "tay://tasks"))

    fun taskUri(id: String) = "tay://tasks/$id"

    /**
     * Maps the web path stored in `AppNotification.link` (e.g. `/app/tasks/<id>`, `/admin/extensions`) to an Android route.
     * Returns null for links that have no Android equivalent.
     */
    fun fromWebPath(link: String?): Any? {
        val path = link?.substringBefore('?')?.trimEnd('/') ?: return null
        val parts = path.split('/').filter { it.isNotEmpty() }
        return when {
            parts.size >= 3 && parts[0] == "app" && parts[1] == "tasks" && parts[2] != "new" -> if (parts.size >= 4 && parts[3] == "edit") TaskEdit(parts[2]) else TaskDetail(parts[2])
            parts == listOf("app", "tasks") -> Tasks
            parts == listOf("app", "follow-ups") -> FollowUps
            // `/app/expenses` is the original path (old notifications); `/app/accounts` is the page's new name. Both open Accounts.
            parts == listOf("app", "expenses") || parts == listOf("app", "accounts") -> Expenses
            parts == listOf("app", "extensions") -> MyExtensions
            parts == listOf("app", "celebrations") -> Celebrations
            parts == listOf("app", "notifications") -> Notifications
            parts == listOf("app", "sync") -> SyncCenter
            parts == listOf("app") -> Dashboard
            parts == listOf("admin") -> AdminDashboard
            parts == listOf("admin", "tasks") -> AdminTasks
            parts == listOf("admin", "extensions") -> AdminExtensions
            parts == listOf("admin", "reports") -> AdminReports
            parts == listOf("admin", "hierarchy") -> AdminHierarchy
            parts == listOf("admin", "employees") -> AdminEmployees
            // Birthday / anniversary notifications (type "system") link here.
            parts == listOf("admin", "celebrations") -> AdminCelebrations
            else -> null
        }
    }
}
