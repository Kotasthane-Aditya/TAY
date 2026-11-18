package co.tay.app.feature.join

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import co.tay.app.core.navigation.*
import co.tay.app.feature.auth.components.AuthLink

private fun NavHostController.openLink(link: AuthLink) = when (link) {
    AuthLink.About -> navigate(About)
    AuthLink.Contact -> navigate(Contact)
    AuthLink.Terms -> navigate(Terms)
    AuthLink.Privacy -> navigate(Privacy)
    AuthLink.Support -> navigate(Support)
}

/** Public company join flow: the invite page (deep link `https://tay.co.in/join/<token>` or `tay://join/<token>`) and the "request sent" screen. */
fun NavGraphBuilder.joinGraph(nav: NavHostController) {
    composable<Join>(deepLinks = DeepLinks.join) {
        JoinScreen(
            onBack = { if (!nav.popBackStack()) nav.navigate(Login) },
            onOtp = { challenge, email, token ->
                nav.navigate(VerifyOtp(challenge.challengeId, challenge.destinationMasked, "join", devCode = challenge.devCode, email = email.ifBlank { null }, joinToken = token))
            },
            onSubmitted = { org -> nav.navigate(JoinSubmitted(org)) { popUpTo<Join> { inclusive = true } } },
            onSignIn = { if (!nav.popBackStack(Login, inclusive = false)) nav.navigate(Login) },
            onGetHelp = { nav.navigate(Support) },
            onOpenLink = nav::openLink,
        )
    }
    composable<JoinSubmitted> { entry ->
        val args = entry.toRoute<JoinSubmitted>()
        JoinSubmittedScreen(
            organizationName = args.organizationName,
            onSignIn = { nav.resetTo(Login) },
            onOpenLink = nav::openLink,
        )
    }
}
