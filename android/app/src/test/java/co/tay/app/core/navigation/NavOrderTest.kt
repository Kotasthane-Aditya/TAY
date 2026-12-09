package co.tay.app.core.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class NavOrderTest {
    @Test fun tasksComesFirstInMyWorkThenDashboard() {
        val routes = NavCatalog.workspace.items.map { it.route }
        assertEquals(Tasks, routes[0])
        assertEquals(Dashboard, routes[1])
    }

    @Test fun myWorkIsTasksDashboardBirthdaysAccountsAndTheRestLivesUnderSettings() {
        assertEquals(listOf(Tasks, Dashboard, Celebrations, Expenses), NavCatalog.workspace.items.map { it.route })
        val settings = NavCatalog.account.items.single()
        assertEquals(Settings, settings.route)
        assertEquals(listOf(Capture, FollowUps, MyExtensions, Insights, Notifications, SyncCenter), settings.children.map { it.route })
    }
}
