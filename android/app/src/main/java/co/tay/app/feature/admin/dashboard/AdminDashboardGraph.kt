package co.tay.app.feature.admin.dashboard

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm

fun NavGraphBuilder.adminDashboardGraph(nav: NavHostController) {
    composable<AdminDashboard> {
        PermissionGate(perms = listOf(Perm.TASK_VIEW_ALL), accountType = AccountType.Business) {
            AdminDashboardScreen(
                onOpenTask = { nav.navigate(TaskDetail(it)) },
                onOpenTasks = { nav.navigate(AdminTasks) },
                onAssign = { nav.navigate(AdminAssign) },
                onBulk = { nav.navigate(AdminBulk) },
                onReports = { nav.navigate(AdminReports) },
                onExtensions = { nav.navigate(AdminExtensions) },
            )
        }
    }
}
