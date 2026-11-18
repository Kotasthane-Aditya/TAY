package co.tay.app.feature.admin.org

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm

/**
 * Organisation setup: categories & numbering, notification rules, organisation profile & branding.
 * Every route is gated exactly like the web router (`web/src/routes/router.tsx`) and `NavCatalog`.
 */
fun NavGraphBuilder.adminOrgGraph(nav: NavHostController) {
    composable<AdminCategories> {
        PermissionGate(listOf(Perm.CATEGORY_MANAGE), AccountType.Business) { CategoriesScreen() }
    }
    composable<AdminNotificationRules> {
        PermissionGate(listOf(Perm.NOTIFICATION_RULES_MANAGE), AccountType.Business) { NotificationRulesScreen() }
    }
    composable<AdminOrganization> {
        PermissionGate(listOf(Perm.ORG_MANAGE, Perm.BRANDING_MANAGE), AccountType.Business) { OrganizationScreen() }
    }
}
