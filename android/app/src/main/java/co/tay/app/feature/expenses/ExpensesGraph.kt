package co.tay.app.feature.expenses

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.Expenses
import co.tay.app.core.navigation.TaskDetail

fun NavGraphBuilder.expensesGraph(nav: NavHostController) {
    composable<Expenses> { ExpensesScreen(onOpenTask = { nav.navigate(TaskDetail(it)) }) }
}
