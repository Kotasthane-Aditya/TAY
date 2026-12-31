package co.tay.app.core.navigation

import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import org.junit.Assert.assertEquals
import org.junit.Test

class NavOrderTest {
    @Test fun tasksComesFirstInMyWorkThenDashboard() {
        val routes = NavCatalog.workspace.items.map { it.route }
        assertEquals(Tasks, routes[0])
        assertEquals(Dashboard, routes[1])
    }

    @Test fun onboardedUsersLandOnTasksWhileSignedOutAndNewUsersKeepTheirAuthRoutes() {
        assertEquals(Login, Routes.homeFor(null))
        assertEquals(Onboarding, Routes.homeFor(User("new", "New", "new@example.com")))
        assertEquals(Tasks, Routes.homeFor(User("individual", "User", "user@example.com", onboarded = true)))
        assertEquals(
            Tasks,
            Routes.homeFor(User("admin", "Admin", "admin@example.com", accountType = AccountType.Business, role = SystemRole.Admin, permissions = listOf(Perm.TASK_VIEW_ALL), onboarded = true)),
        )
    }
}
