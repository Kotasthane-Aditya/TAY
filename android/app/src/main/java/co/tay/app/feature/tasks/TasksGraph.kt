package co.tay.app.feature.tasks

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.SystemRole
import co.tay.app.feature.tasks.detail.TaskDetailScreen
import co.tay.app.feature.tasks.extensions.MyExtensionsScreen
import co.tay.app.feature.tasks.followups.FollowUpsScreen
import co.tay.app.feature.tasks.form.TaskFormScreen
import co.tay.app.feature.tasks.list.TasksScreen
import co.tay.app.core.i18n.tr

fun NavGraphBuilder.tasksGraph(nav: NavHostController) {
    val openTask: (String) -> Unit = { nav.navigate(TaskDetail(it)) }

    composable<Tasks> {
        TasksScreen(onOpenTask = openTask, onNewTask = { nav.navigate(TaskNew) })
    }
    composable<TaskNew> {
        TaskFormScreen(
            onBack = { nav.popBackStack() },
            onSaved = { id, _ ->
                if (id != null) nav.navigate(TaskDetail(id)) { popUpTo<TaskNew> { inclusive = true } } else nav.popBackStack()
            },
            onVoice = { nav.navigateTopLevel(Capture) },
            // Smart capture: the capture review screen shows what was found (and the user saves it from there).
            onReview = { nav.navigate(CaptureReview) },
        )
    }
    composable<TaskEdit> {
        TaskFormScreen(onBack = { nav.popBackStack() }, onSaved = { _, _ -> nav.popBackStack() }, onVoice = { nav.navigateTopLevel(Capture) })
    }
    composable<TaskDetail>(deepLinks = DeepLinks.task) {
        TaskDetailScreen(onBack = { nav.popBackStack() }, onEdit = { nav.navigate(TaskEdit(it)) })
    }
    composable<FollowUps> { FollowUpsScreen(onOpenTask = openTask, onOpenTasks = { nav.navigateTopLevel(Tasks) }) }
    composable<MyExtensions> {
        // Business employees and managers only (same rule as the navigation entry).
        val user = LocalCurrentUser.current
        if (user != null && user.accountType == AccountType.Business && (user.role == SystemRole.Employee || user.role == SystemRole.Manager)) {
            MyExtensionsScreen(onOpenTask = openTask)
        } else co.tay.app.core.designsystem.components.ErrorState(
            co.tay.app.core.common.ApiError(co.tay.app.core.common.ErrorKind.Forbidden, tr("Extension requests are available to employees and managers of a business account.")),
        )
    }
}
