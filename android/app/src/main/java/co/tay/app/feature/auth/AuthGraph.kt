package co.tay.app.feature.auth

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.navigation.*
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.feature.auth.components.AuthLink

private fun NavHostController.openLink(link: AuthLink) = when (link) {
    AuthLink.About -> navigate(About)
    AuthLink.Contact -> navigate(Contact)
    AuthLink.Terms -> navigate(Terms)
    AuthLink.Privacy -> navigate(Privacy)
    AuthLink.Support -> navigate(Support)
}

private fun NavHostController.back() {
    if (!popBackStack()) navigate(Login)
}

private fun NavHostController.openOtp(challenge: OtpChallenge, purpose: String, email: String?) = navigate(
    VerifyOtp(challenge.challengeId, challenge.destinationMasked, purpose, devCode = challenge.devCode, email = email, channel = challenge.channel),
)

/** Auth flow: Login, Register, VerifyOtp, ForgotPassword, ResetPassword and Onboarding. Session changes redirect via AppRoot. */
fun NavGraphBuilder.authGraph(nav: NavHostController) {
    composable<Login> {
        LoginScreen(
            onRegister = { nav.navigate(Register) },
            onForgot = { nav.navigate(ForgotPassword) },
            onOpenLink = nav::openLink,
            onJoinToken = { nav.navigate(Join(it)) },
        )
    }
    composable<Register> {
        RegisterScreen(
            onBack = nav::back,
            onOtp = { challenge, email -> nav.openOtp(challenge, "register", email.ifBlank { null }) },
            onSignIn = { if (!nav.popBackStack(Login, inclusive = false)) nav.navigate(Login) },
            onOpenLink = nav::openLink,
            onJoinToken = { nav.navigate(Join(it)) },
        )
    }
    composable<VerifyOtp> {
        VerifyOtpScreen(
            onBack = nav::back,
            onStartAgain = { s ->
                // The form that started the flow is just below this screen with its input intact; go back to it.
                if (!nav.popBackStack()) {
                    val target: Any = when {
                        s.isReset -> ForgotPassword
                        s.joinToken != null -> Join(s.joinToken)
                        else -> Register
                    }
                    nav.navigate(target)
                }
            },
            onPending = { org -> nav.navigate(JoinSubmitted(org)) { popUpTo<VerifyOtp> { inclusive = true } } },
            onReset = { token -> nav.navigate(ResetPassword(token)) { popUpTo<VerifyOtp> { inclusive = true } } },
            onOpenLink = nav::openLink,
        )
    }
    composable<ForgotPassword> {
        ForgotPasswordScreen(
            onBack = nav::back,
            onOtp = { challenge, email -> nav.openOtp(challenge, "reset", email) },
            onOpenLink = nav::openLink,
        )
    }
    composable<ResetPassword> {
        ResetPasswordScreen(
            onBack = nav::back,
            onDone = { nav.resetTo(Login) },
            onStartAgain = { nav.navigate(ForgotPassword) { popUpTo<ResetPassword> { inclusive = true } } },
            onOpenLink = nav::openLink,
        )
    }
    composable<Onboarding> {
        OnboardingScreen(
            onOpenLink = nav::openLink,
            onJoinToken = { nav.navigate(Join(it)) },
        )
    }
}
