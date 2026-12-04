package co.tay.app.core.navigation

import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import co.tay.app.feature.admin.people.CelebrationRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CelebrationsNavTest {
    private val individual = User(id = "i", name = "Indi", email = "i@x.in", accountType = AccountType.Individual, role = SystemRole.Individual)
    private val employee = User(id = "e", name = "Emp", email = "e@x.in", accountType = AccountType.Business, role = SystemRole.Employee)
    private val manager = employee.copy(id = "m", role = SystemRole.Manager, permissions = listOf(Perm.TASK_VIEW_ALL))
    private val hr = employee.copy(id = "h", role = SystemRole.Manager, permissions = listOf(Perm.EMPLOYEE_MANAGE))

    private fun entry(route: Any) = (listOf(NavCatalog.workspace) + NavCatalog.admin).flatMap { it.items }.first { it.route == route }

    @Test fun everyAccountSeesTheBirthdaysPageInItsWorkMenuButOnlyAdminsSeeTheAdminEntry() {
        val mine = entry(Celebrations)
        listOf(individual, employee, manager, hr).forEach { assertTrue(NavCatalog.visible(it, mine)) }
        val admin = entry(AdminCelebrations)
        assertFalse(NavCatalog.visible(individual, admin)); assertFalse(NavCatalog.visible(employee, admin))
        assertTrue(NavCatalog.visible(manager, admin)); assertTrue(NavCatalog.visible(hr, admin))
    }

    @Test fun theWebPathsOpenTheMatchingScreen() {
        assertEquals(Celebrations, DeepLinks.fromWebPath("/app/celebrations"))
        assertEquals(Celebrations, DeepLinks.fromWebPath("/app/celebrations/"))
        assertEquals(AdminCelebrations, DeepLinks.fromWebPath("/admin/celebrations"))
        assertNull(DeepLinks.fromWebPath("/app/celebrations/extra"))
    }

    @Test fun onlyBusinessAdminsMayViewTheTeamSections() {
        assertFalse(CelebrationRules.canViewTeam(null))
        assertFalse(CelebrationRules.canViewTeam(individual))
        assertFalse(CelebrationRules.canViewTeam(employee))
        assertTrue(CelebrationRules.canViewTeam(manager)); assertTrue(CelebrationRules.canViewTeam(hr))
        // permissions alone are not enough on an individual account
        assertFalse(CelebrationRules.canViewTeam(individual.copy(permissions = listOf(Perm.TASK_VIEW_ALL, Perm.EMPLOYEE_MANAGE))))
    }
}
