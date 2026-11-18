package co.tay.app.feature.settings

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.AdminCategories
import co.tay.app.core.navigation.HelpDoc
import co.tay.app.core.navigation.Settings

fun NavGraphBuilder.settingsGraph(nav: NavHostController) {
    composable<Settings> {
        SettingsScreen(onOpenHelp = { nav.navigate(HelpDoc(it)) }, onManageOrgCategories = { nav.navigate(AdminCategories) })
    }
}
