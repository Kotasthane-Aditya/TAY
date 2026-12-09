package co.tay.app.core.navigation

import androidx.compose.ui.graphics.vector.ImageVector
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import com.composables.icons.lucide.*
import co.tay.app.core.i18n.tr

enum class BadgeKey { Notifications, Sync, Extensions, JoinRequests }

/** One navigation entry. `perms` is any-of, like the web `NavItem`; the server enforces the same rules. */
data class NavEntry(
    val route: Any,
    val label: String,
    val icon: ImageVector,
    val perms: List<String> = emptyList(),
    val accountTypes: List<AccountType> = emptyList(),
    val roles: List<SystemRole> = emptyList(),
    val badge: BadgeKey? = null,
    /** Sub-items shown in a dropdown under this entry (the entry itself stays a link), like the web `NavItem.children`. */
    val children: List<NavEntry> = emptyList(),
)

/** `collapsible`: the section header opens and closes it (Organisation, Setup), like the web `NavSection.collapsible`. */
data class NavSection(val title: String?, val items: List<NavEntry>, val collapsible: Boolean = false)

/** Single source of truth for navigation (port of web/src/routes/nav.ts). Drawer, rail and route guards all use it. */
object NavCatalog {
    /** Everything that is not a main-menu item: shown in the Settings dropdown. */
    val more = listOf(
        NavEntry(Capture, tr("Voice assistant"), Lucide.Mic),
        NavEntry(FollowUps, tr("Follow-ups"), Lucide.CalendarClock),
        NavEntry(MyExtensions, tr("My extension requests"), Lucide.Hourglass, accountTypes = listOf(AccountType.Business), roles = listOf(SystemRole.Employee, SystemRole.Manager)),
        NavEntry(Insights, tr("Productivity"), Lucide.TrendingUp),
        NavEntry(Notifications, tr("Notifications"), Lucide.Bell, badge = BadgeKey.Notifications),
        NavEntry(SyncCenter, tr("Offline & sync"), Lucide.RefreshCw, badge = BadgeKey.Sync),
    )

    val workspace = NavSection(
        tr("My work"),
        listOf(
            NavEntry(Tasks, tr("Tasks"), Lucide.ListChecks),
            NavEntry(Dashboard, tr("Dashboard"), Lucide.LayoutDashboard),
            NavEntry(Celebrations, tr("Birthdays & anniversaries"), Lucide.Cake),
            // Appointments and Meetings go here (between Birthdays and Accounts) once those screens exist.
            NavEntry(Expenses, tr("Accounts"), Lucide.Wallet),
        ),
    )

    val admin = listOf(
        NavSection(
            tr("Organisation"),
            collapsible = true,
            items = listOf(
                NavEntry(AdminDashboard, tr("Admin dashboard"), Lucide.ChartColumn, perms = listOf(Perm.TASK_VIEW_ALL)),
                NavEntry(AdminTasks, tr("Task manager"), Lucide.ClipboardCheck, perms = listOf(Perm.TASK_VIEW_ALL)),
                NavEntry(AdminAssign, tr("Assign tasks"), Lucide.UserPlus, perms = listOf(Perm.TASK_ASSIGN)),
                NavEntry(AdminBulk, tr("Bulk upload"), Lucide.FileSpreadsheet, perms = listOf(Perm.TASK_BULK)),
                NavEntry(AdminExtensions, tr("Extension approvals"), Lucide.Hourglass, perms = listOf(Perm.EXTENSION_APPROVE), badge = BadgeKey.Extensions),
                NavEntry(AdminReports, tr("Reports & analytics"), Lucide.TrendingUp, perms = listOf(Perm.REPORT_VIEW)),
                NavEntry(AdminCelebrations, tr("Birthdays & anniversaries"), Lucide.Cake, perms = listOf(Perm.EMPLOYEE_MANAGE, Perm.TASK_VIEW_ALL), accountTypes = listOf(AccountType.Business)),
            ),
        ),
        NavSection(
            tr("Setup"),
            collapsible = true,
            items = listOf(
                NavEntry(AdminEmployees, tr("Employees"), Lucide.Users, perms = listOf(Perm.EMPLOYEE_MANAGE)),
                NavEntry(AdminTeams, tr("Teams"), Lucide.UsersRound, perms = listOf(Perm.EMPLOYEE_MANAGE)),
                NavEntry(AdminHierarchy, tr("Hierarchy & join link"), Lucide.Network, perms = listOf(Perm.ROLE_MANAGE, Perm.EMPLOYEE_MANAGE), badge = BadgeKey.JoinRequests),
                NavEntry(AdminRoles, tr("Roles & permissions"), Lucide.ShieldCheck, perms = listOf(Perm.ROLE_MANAGE)),
                NavEntry(AdminCategories, tr("Categories & numbering"), Lucide.FolderTree, perms = listOf(Perm.CATEGORY_MANAGE)),
                NavEntry(AdminNotificationRules, tr("Notification rules"), Lucide.BellRing, perms = listOf(Perm.NOTIFICATION_RULES_MANAGE)),
                NavEntry(AdminOrganization, tr("Organisation & branding"), Lucide.Building2, perms = listOf(Perm.ORG_MANAGE, Perm.BRANDING_MANAGE)),
            ),
        ),
    )

    val account = NavSection(null, listOf(NavEntry(Settings, tr("Settings"), Lucide.Settings, children = more)))

    fun visible(user: User?, e: NavEntry): Boolean {
        if (user == null) return false
        if (e.accountTypes.isNotEmpty() && user.accountType !in e.accountTypes) return false
        if (e.roles.isNotEmpty() && user.role !in e.roles) return false
        if (e.perms.isNotEmpty() && !user.canAny(e.perms)) return false
        return true
    }

    fun sectionsFor(user: User?): List<NavSection> =
        (listOf(workspace) + (if (user?.canUseAdminPortal == true) admin else emptyList()) + account)
            .map { s -> s.copy(items = s.items.filter { visible(user, it) }.map { e -> if (e.children.isEmpty()) e else e.copy(children = e.children.filter { visible(user, it) }) }) }
            .filter { it.items.isNotEmpty() }

    /** Compact-window bottom bar: Home, Tasks, Capture, Notifications (the web `MOBILE_TABS`) + a "More" button. */
    fun bottomTabs(user: User?): List<NavEntry> {
        val home = Routes.homeFor(user)
        val homeEntry = if (home is AdminDashboard) NavEntry(AdminDashboard, tr("Home"), Lucide.House) else NavEntry(Dashboard, tr("Home"), Lucide.House)
        return listOf(
            homeEntry,
            NavEntry(Tasks, tr("Tasks"), Lucide.ListChecks),
            NavEntry(Capture, tr("Capture"), Lucide.Mic),
            NavEntry(Notifications, tr("Alerts"), Lucide.Bell, badge = BadgeKey.Notifications),
        )
    }
}
