package co.tay.app.feature.sync

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.CaptureReview
import co.tay.app.core.navigation.SyncCenter

fun NavGraphBuilder.syncGraph(nav: NavHostController) {
    composable<SyncCenter> { SyncScreen(onOpenReview = { nav.navigate(CaptureReview) }) }
}
