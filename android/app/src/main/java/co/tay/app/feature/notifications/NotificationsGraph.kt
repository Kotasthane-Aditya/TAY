package co.tay.app.feature.notifications

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import androidx.navigation.navDeepLink
import co.tay.app.core.navigation.Notifications
import co.tay.app.core.navigation.Routes
import co.tay.app.core.navigation.navigateTopLevel

fun NavGraphBuilder.notificationsGraph(nav: NavHostController) {
    // `tay://notifications` is the tap target of non-task system notifications (see core/notify).
    composable<Notifications>(deepLinks = listOf(navDeepLink<Notifications>(basePath = "tay://notifications"))) {
        NotificationsScreen(onNavigate = { route -> if (route::class in Routes.detail) nav.navigate(route) else nav.navigateTopLevel(route) })
    }
}
