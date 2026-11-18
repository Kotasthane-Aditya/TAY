package co.tay.app.feature.admin.people

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm

/**
 * People administration: birthdays & anniversaries, employees, teams, roles & permissions and the hierarchy / join link.
 * Every route is gated exactly like the web router (`web/src/routes/router.tsx`) and `NavCatalog`.
 */
fun NavGraphBuilder.adminPeopleGraph(nav: NavHostController) {
    composable<AdminCelebrations> {
        PermissionGate(listOf(Perm.EMPLOYEE_MANAGE, Perm.TASK_VIEW_ALL), AccountType.Business) { CelebrationsScreen() }
    }
    composable<AdminEmployees> {
        PermissionGate(listOf(Perm.EMPLOYEE_MANAGE), AccountType.Business) { EmployeesScreen(nav) }
    }
    composable<AdminTeams> {
        PermissionGate(listOf(Perm.EMPLOYEE_MANAGE), AccountType.Business) { TeamsScreen() }
    }
    composable<AdminRoles> {
        PermissionGate(listOf(Perm.ROLE_MANAGE), AccountType.Business) { RolesScreen() }
    }
    composable<AdminHierarchy> {
        PermissionGate(listOf(Perm.ROLE_MANAGE, Perm.EMPLOYEE_MANAGE), AccountType.Business) { HierarchyScreen() }
    }
}
