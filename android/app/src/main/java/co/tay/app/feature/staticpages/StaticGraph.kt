package co.tay.app.feature.staticpages

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import co.tay.app.core.navigation.*

/**
 * About, Contact, Terms, Privacy and Support: public routes that work signed out (reached from Login and the join flow),
 * plus `HelpDoc(doc)`, the in-app version rendered inside the shell with document tabs.
 */
fun NavGraphBuilder.staticGraph(nav: NavHostController) {
    val back: () -> Unit = { if (!nav.popBackStack()) nav.navigate(Login) }
    val publicRoute: (DocKey) -> Any = {
        when (it) { DocKey.About -> About; DocKey.Contact -> Contact; DocKey.Terms -> Terms; DocKey.Privacy -> Privacy; DocKey.Support -> Support }
    }
    val signIn: () -> Unit = { if (!nav.popBackStack(Login, inclusive = false)) nav.navigate(Login) }


    composable<About> { PublicDoc(DocKey.About, nav, back, publicRoute, signIn) }
    composable<Contact> { PublicDoc(DocKey.Contact, nav, back, publicRoute, signIn) }
    composable<Terms> { PublicDoc(DocKey.Terms, nav, back, publicRoute, signIn) }
    composable<Privacy> { PublicDoc(DocKey.Privacy, nav, back, publicRoute, signIn) }
    composable<Support> { PublicDoc(DocKey.Support, nav, back, publicRoute, signIn) }
    composable<HelpDoc> { entry ->
        val doc = DocKey.fromKey(entry.toRoute<HelpDoc>().doc)
        if (doc == null) {
            DocNotFoundScreen(onBack = back, onGetHelp = { nav.navigate(HelpDoc(DocKey.Support.key)) { popUpTo<HelpDoc> { inclusive = true } } })
        } else {
            DocScreen(
                doc = doc, inApp = true, onBack = back,
                // Switching document tabs replaces the current page instead of stacking them.
                onOpenDoc = { next -> nav.navigate(HelpDoc(next.key)) { popUpTo<HelpDoc> { inclusive = true } } },
                onSignIn = signIn, onOpenApp = {},
            )
        }
    }
}

@androidx.compose.runtime.Composable
private fun PublicDoc(doc: DocKey, nav: NavHostController, back: () -> Unit, publicRoute: (DocKey) -> Any, signIn: () -> Unit) {
    val user = LocalCurrentUser.current
    DocScreen(
        doc = doc, inApp = false, onBack = back,
        onOpenDoc = { next -> nav.navigate(publicRoute(next)) },
        onSignIn = signIn,
        onOpenApp = { nav.resetTo(Routes.homeFor(user)) },
    )
}
