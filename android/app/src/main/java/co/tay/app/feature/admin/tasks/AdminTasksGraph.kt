package co.tay.app.feature.admin.tasks

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.Perm

fun NavGraphBuilder.adminTasksGraph(nav: NavHostController) {
    composable<AdminTasks> {
        PermissionGate(perms = listOf(Perm.TASK_VIEW_ALL), accountType = AccountType.Business) {
            AdminTasksScreen(
                onOpenTask = { nav.navigate(TaskDetail(it)) },
                onAssign = { nav.navigate(AdminAssign) },
                onBulk = { nav.navigate(AdminBulk) },
            )
        }
    }
    composable<AdminAssign> {
        val canViewAll = LocalCurrentUser.current?.can(Perm.TASK_VIEW_ALL) == true
        PermissionGate(perms = listOf(Perm.TASK_ASSIGN), accountType = AccountType.Business) {
            AssignTaskScreen(
                // The Task manager needs TASK_VIEW_ALL; people who may only assign land on their own Tasks list instead, whose
                // Organizational view shows the tasks they created for others.
                onDone = { if (canViewAll) nav.navigate(AdminTasks) { popUpTo<AdminAssign> { inclusive = true }; launchSingleTop = true } else nav.navigateTopLevel(Tasks) },
                onBack = { nav.popBackStack() },
            )
        }
    }
    composable<AdminBulk> {
        PermissionGate(perms = listOf(Perm.TASK_BULK), accountType = AccountType.Business) {
            BulkUploadScreen(
                onBack = { nav.popBackStack() },
                onViewTasks = { nav.navigate(AdminTasks) { popUpTo<AdminBulk> { inclusive = true }; launchSingleTop = true } },
            )
        }
    }
    composable<AdminExtensions> {
        PermissionGate(perms = listOf(Perm.EXTENSION_APPROVE), accountType = AccountType.Business) {
            ExtensionApprovalsScreen(onOpenTask = { nav.navigate(TaskDetail(it)) })
        }
    }
}
