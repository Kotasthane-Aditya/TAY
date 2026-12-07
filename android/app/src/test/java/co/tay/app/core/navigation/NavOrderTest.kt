package co.tay.app.core.navigation

import org.junit.Assert.assertEquals
import org.junit.Test

class NavOrderTest {
    @Test fun tasksComesFirstInMyWorkThenDashboard() {
        val routes = NavCatalog.workspace.items.map { it.route }
        assertEquals(Tasks, routes[0])
        assertEquals(Dashboard, routes[1])
    }

    private fun user(onboarded: Boolean = true, business: Boolean = false) = co.tay.app.domain.model.User(
        id = "u", name = "U", email = "u@x.in", onboarded = onboarded,
        accountType = if (business) co.tay.app.domain.model.AccountType.Business else co.tay.app.domain.model.AccountType.Individual,
        permissions = if (business) listOf(co.tay.app.domain.model.Perm.TASK_VIEW_ALL) else emptyList(),
    )

    @Test fun everyoneLandsOnTasksAfterSigningIn() {
        assertEquals(Tasks, Routes.homeFor(user()))
        assertEquals(Tasks, Routes.homeFor(user(business = true)))
        assertEquals(Login, Routes.homeFor(null))
        assertEquals(Onboarding, Routes.homeFor(user(onboarded = false)))
    }

    @Test fun theHomeTabStillOpensTheDashboard() {
        assertEquals(Dashboard, Routes.dashboardFor(user()))
        assertEquals(AdminDashboard, Routes.dashboardFor(user(business = true)))
    }
}
