package co.tay.app.feature.capture

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*

fun NavGraphBuilder.captureGraph(nav: NavHostController) {
    composable<Capture> {
        CaptureScreen(
            onOpenReview = { nav.navigate(CaptureReview) },
            onOpenForm = { nav.navigate(TaskNew) },
            onOpenSync = { nav.navigateTopLevel(SyncCenter) },
            onOpenMeetings = { text ->
                PendingCapturePrefill.meetingText = text
                nav.navigateTopLevel(Meetings)
            },
            onOpenAppointments = { text ->
                PendingCapturePrefill.appointmentText = text
                nav.navigateTopLevel(Appointments)
            },
        )
    }
    composable<CaptureReview> {
        ReviewScreen(
            ReviewNav(
                // Back to the capture screen: reuse the entry underneath when there is one, otherwise open it.
                toCapture = { if (!nav.popBackStack(Capture, inclusive = false)) nav.navigateTopLevel(Capture) },
                back = { if (!nav.popBackStack()) nav.navigateTopLevel(Capture) },
                toTasks = { nav.navigateTopLevel(Tasks) },
                toExpenses = { nav.navigateTopLevel(Expenses) },
                toTask = { nav.navigate(TaskDetail(it)) },
                toSync = { nav.navigateTopLevel(SyncCenter) },
                toCelebrations = { nav.navigateTopLevel(Celebrations) },
            ),
        )
    }
}
