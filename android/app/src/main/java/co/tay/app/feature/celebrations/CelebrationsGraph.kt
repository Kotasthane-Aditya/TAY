package co.tay.app.feature.celebrations

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.Celebrations
import co.tay.app.feature.admin.people.CelebrationsScreen

/** "Birthdays & anniversaries" for every account. The team sections inside it appear only for business admins (see CelebrationsViewModel.showTeam). */
fun NavGraphBuilder.celebrationsGraph(@Suppress("UNUSED_PARAMETER") nav: NavHostController) {
    composable<Celebrations> { CelebrationsScreen() }
}
