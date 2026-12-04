package co.tay.app.core.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.windowsizeclass.WindowSizeClass
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import co.tay.app.core.common.MessageKind
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.LocalWindowWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.FullScreenLoader
import co.tay.app.core.designsystem.components.LocalOpenDrawer
import co.tay.app.core.session.SessionState
import co.tay.app.core.session.SignOutReason
import kotlinx.coroutines.launch

/**
 * Root composable: owns the NavController, the session-driven redirects and the adaptive chrome.
 *
 *  Compact  (phones)           → bottom navigation bar + modal drawer for everything else
 *  Medium   (large phones/foldables unfolded/small tablets) → navigation rail + modal drawer
 *  Expanded (tablets/landscape tablets) → permanent sidebar (the web layout)
 *
 * The NavHost sits at a fixed position in the tree, so rotating or folding/unfolding never resets screen state.
 */
@Composable
fun AppRoot(windowSize: WindowSizeClass, vm: AppViewModel = hiltViewModel()) {
    val nav = rememberNavController()
    val session by vm.sessionState.collectAsStateWithLifecycle()
    val prefs by vm.uiPrefs.collectAsStateWithLifecycle()
    val badges by vm.badges.collectAsStateWithLifecycle()
    val syncBanner by vm.syncBanner.collectAsStateWithLifecycle()
    val backEntry by nav.currentBackStackEntryAsState()
    val dest = backEntry?.destination
    val user = (session as? SessionState.Authenticated)?.user
    val org = (session as? SessionState.Authenticated)?.organization

    LaunchedEffect(Unit) { vm.bootstrap() }

    // MainActivity is singleTask: tapping a notification (or a link) while the app is already running delivers a NEW intent to the
    // live activity instead of starting it. The NavController only reads the launch intent, so without this the tap just
    // brought the app to the front and the task never opened.
    val activity = androidx.compose.ui.platform.LocalContext.current as? androidx.activity.ComponentActivity
    androidx.compose.runtime.DisposableEffect(nav, activity) {
        val listener = androidx.core.util.Consumer<android.content.Intent> { intent -> nav.handleDeepLink(intent) }
        activity?.addOnNewIntentListener(listener)
        onDispose { activity?.removeOnNewIntentListener(listener) }
    }

    // ----- session-driven redirects (the web route guards) -----
    LaunchedEffect(session, dest) {
        if (dest == null) return@LaunchedEffect
        when (val s = session) {
            SessionState.Booting -> Unit
            is SessionState.Anonymous -> if (!dest.isRoute(Routes.publicRoutes)) {
                if (s.reason == SignOutReason.SessionExpired) vm.notifySessionExpired()
                nav.resetTo(Login)
            }
            is SessionState.Authenticated -> when {
                !s.user.onboarded -> if (!dest.isRoute(Onboarding::class) && !dest.isRoute(Routes.publicRoutes - Routes.guestOnly.toSet())) nav.resetTo(Onboarding)
                dest.isRoute(Routes.guestOnly) || dest.isRoute(Gate::class) || dest.isRoute(Onboarding::class) -> nav.resetTo(Routes.homeFor(s.user))
            }
        }
    }
    LaunchedEffect(dest) { if (user != null) vm.refreshBadges() }

    // Must survive recomposition: the collector below holds this instance, and the SnackbarHost shows the same one.
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(Unit) {
        vm.messages.collect { m ->
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(message = listOfNotNull(m.title, m.body).joinToString(" — "), withDismissAction = m.kind == MessageKind.Error, duration = androidx.compose.material3.SnackbarDuration.Long)
        }
    }

    val width = windowSize.widthSizeClass
    val showChrome = user != null && user.onboarded && dest != null && !dest.isRoute(Routes.outsideShell)
    val isDetail = dest.isRoute(Routes.detail)
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val expanded = width == WindowWidthSizeClass.Expanded
    // The medium-width rail has its own menu button, so the top bar only offers one on compact windows.
    val openDrawer: (() -> Unit)? = if (width != WindowWidthSizeClass.Compact || !showChrome) null else ({ scope.launch { drawerState.open() } })
    // Signing out (or a session that expires) removes the drawer's content but not its open state: without this the empty
    // sheet and scrim stay over the login screen and the app looks blank. Always snap it shut when the chrome goes away.
    LaunchedEffect(showChrome) {
        if (!showChrome && drawerState.currentValue != DrawerValue.Closed) drawerState.snapTo(DrawerValue.Closed)
    }
    // Back must close an open drawer before it can leave the app (registered last = highest priority).
    androidx.activity.compose.BackHandler(enabled = drawerState.targetValue == DrawerValue.Open) { scope.launch { drawerState.close() } }
    val go: (Any) -> Unit = { route -> scope.launch { drawerState.close() }; nav.navigateTopLevel(route) }

    val sidebar: @Composable (Modifier) -> Unit = { mod ->
        if (user != null) NavSidebar(
            user = user, org = org, current = dest, badges = badges, themePref = prefs.theme,
            onNavigate = { r -> if (r is HelpDoc) { scope.launch { drawerState.close() }; nav.navigate(r) } else go(r) },
            onThemeChange = vm::setTheme, onSignOut = { scope.launch { drawerState.close() }; vm.signOut() }, modifier = mod,
        )
    }

    CompositionLocalProvider(LocalWindowWidth provides width, LocalCurrentUser provides user, LocalOpenDrawer provides openDrawer) {
        ModalNavigationDrawer(
            drawerState = drawerState,
            gesturesEnabled = showChrome && !expanded,
            drawerContent = {
                // Always emit a fixed-width sheet (content only when signed in): a zero-width sheet on the auth screens that
                // later grows leaves the drawer's anchors stale, so it appears open while its state says closed.
                ModalDrawerSheet(drawerContainerColor = TayTheme.colors.surface, modifier = Modifier.widthIn(max = 320.dp)) {
                    if (showChrome && !expanded) sidebar(Modifier)
                }
            },
        ) {
            Row(Modifier.fillMaxSize()) {
                if (showChrome && expanded) {
                    sidebar(Modifier.width(AppDimensions.sidebarWidth).fillMaxHeight())
                }
                if (showChrome && width == WindowWidthSizeClass.Medium && user != null) {
                    AppRail(user, dest, badges, onNavigate = { r: Any -> nav.navigateTopLevel(r) }, onMore = { scope.launch { drawerState.open() } })
                }
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    if (showChrome) SyncStatusBar(syncBanner, onOpen = { nav.navigateTopLevel(SyncCenter) })
                    Box(
                        Modifier.weight(1f).fillMaxWidth().let {
                            if (showChrome && width == WindowWidthSizeClass.Compact && !isDetail) it.consumeWindowInsets(WindowInsets.navigationBars) else it
                        },
                    ) {
                        AppNavHost(nav)
                        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp), snackbar = { data ->
                            Snackbar(data, shape = co.tay.app.core.designsystem.AppShapes.control)
                        })
                    }
                    if (showChrome && width == WindowWidthSizeClass.Compact && !isDetail && user != null) {
                        AppBottomBar(user, dest, badges, onNavigate = { r -> nav.navigateTopLevel(r) }, onMore = { scope.launch { drawerState.open() } })
                    }
                }
            }
        }
    }
}

@Composable
private fun AppNavHost(nav: androidx.navigation.NavHostController) {
    NavHost(nav, startDestination = Gate, modifier = Modifier.fillMaxSize()) {
        composable<Gate> { FullScreenLoader() }
        registerFeatureGraphs(nav)
    }
}
