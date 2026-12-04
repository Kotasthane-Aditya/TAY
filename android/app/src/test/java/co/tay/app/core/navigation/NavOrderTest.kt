package co.tay.app.core.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class NavOrderTest {
    @Test fun tasksComesFirstInMyWorkThenDashboard() {
        val routes = NavCatalog.workspace.items.map { it.route }
        assertEquals(Tasks, routes[0])
        assertEquals(Dashboard, routes[1])
    }
}
