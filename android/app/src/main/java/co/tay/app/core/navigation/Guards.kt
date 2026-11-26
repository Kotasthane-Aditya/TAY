package co.tay.app.core.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavHostController
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.User
import co.tay.app.core.i18n.tr

/** The signed-in user, provided once at the root so screens and guards read it without plumbing. */
val LocalCurrentUser = compositionLocalOf<User?> { null }

/**
 * Route guard (web `RequirePermission`). `perms` is any-of; [accountType] restricts to business/individual accounts.
 * The server enforces the same rules: this only keeps users off screens they cannot use.
 */
@Composable
fun PermissionGate(
    perms: List<String> = emptyList(),
    accountType: AccountType? = null,
    onGoHome: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val user = LocalCurrentUser.current
    val allowed = user != null && (accountType == null || user.accountType == accountType) && (perms.isEmpty() || user.canAny(perms))
    if (allowed) content()
    else ErrorState(ApiError(ErrorKind.Forbidden, tr("Your role does not include the permission needed here. Ask your administrator if you think this is a mistake.")))
}

fun NavDestination?.isRoute(vararg classes: kotlin.reflect.KClass<*>): Boolean =
    this != null && hierarchy.any { d -> classes.any { d.hasRoute(it) } }

fun NavDestination?.isRoute(list: List<kotlin.reflect.KClass<*>>): Boolean = isRoute(*list.toTypedArray())

/** Clears the whole back stack and goes to [route] (used after sign-in/out). */
fun NavHostController.resetTo(route: Any) = navigate(route) { popUpTo(graph.id) { inclusive = true }; launchSingleTop = true }

/** Navigate to a top-level destination from the drawer/rail/bar: single instance, state saved per tab. */
fun NavHostController.navigateTopLevel(route: Any) = navigate(route) {
    popUpTo(graph.startDestinationId) { saveState = false }
    launchSingleTop = true
}

