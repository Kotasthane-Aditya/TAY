package co.tay.app.core.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import co.tay.app.feature.admin.dashboard.adminDashboardGraph
import co.tay.app.feature.admin.org.adminOrgGraph
import co.tay.app.feature.admin.people.adminPeopleGraph
import co.tay.app.feature.admin.reports.adminReportsGraph
import co.tay.app.feature.admin.tasks.adminTasksGraph
import co.tay.app.feature.appointments.appointmentsGraph
import co.tay.app.feature.auth.authGraph
import co.tay.app.feature.capture.captureGraph
import co.tay.app.feature.celebrations.celebrationsGraph
import co.tay.app.feature.dashboard.dashboardGraph
import co.tay.app.feature.expenses.expensesGraph
import co.tay.app.feature.join.joinGraph
import co.tay.app.feature.meetings.meetingsGraph
import co.tay.app.feature.notifications.notificationsGraph
import co.tay.app.feature.settings.settingsGraph
import co.tay.app.feature.staticpages.staticGraph
import co.tay.app.feature.sync.syncGraph
import co.tay.app.feature.tasks.tasksGraph

/**
 * Every feature package exposes exactly one `NavGraphBuilder.<feature>Graph(nav)` that registers its destinations.
 * This is the only place features are wired into the app.
 */
fun NavGraphBuilder.registerFeatureGraphs(nav: NavHostController) {
    authGraph(nav)
    joinGraph(nav)
    staticGraph(nav)
    dashboardGraph(nav)
    tasksGraph(nav)
    captureGraph(nav)
    expensesGraph(nav)
    celebrationsGraph(nav)
    meetingsGraph(nav)
    appointmentsGraph(nav)
    syncGraph(nav)
    notificationsGraph(nav)
    settingsGraph(nav)
    adminDashboardGraph(nav)
    adminTasksGraph(nav)
    adminReportsGraph(nav)
    adminPeopleGraph(nav)
    adminOrgGraph(nav)
}
