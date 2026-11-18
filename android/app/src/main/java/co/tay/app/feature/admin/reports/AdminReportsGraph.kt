package co.tay.app.feature.admin.reports

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm

fun NavGraphBuilder.adminReportsGraph(nav: NavHostController) {
    composable<AdminReports> {
        PermissionGate(perms = listOf(Perm.REPORT_VIEW), accountType = AccountType.Business) {
            ReportsScreen()
        }
    }
}
