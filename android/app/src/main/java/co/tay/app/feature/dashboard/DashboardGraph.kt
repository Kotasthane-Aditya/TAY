package co.tay.app.feature.dashboard

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*

fun NavGraphBuilder.dashboardGraph(nav: NavHostController) {
    composable<Dashboard> {
        DashboardScreen(
            DashboardNav(
                openTask = { nav.navigate(TaskDetail(it)) },
                openTasks = { nav.navigateTopLevel(Tasks) },
                openFollowUps = { nav.navigateTopLevel(FollowUps) },
                openExtensions = { nav.navigateTopLevel(MyExtensions) },
                openInsights = { nav.navigateTopLevel(Insights) },
                openVoice = { nav.navigateTopLevel(Capture) },
                newTask = { nav.navigate(TaskNew) },
            ),
        )
    }
    composable<Insights> { InsightsScreen() }
}
