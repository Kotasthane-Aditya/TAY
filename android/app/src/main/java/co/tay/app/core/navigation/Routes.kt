package co.tay.app.core.navigation

import co.tay.app.domain.model.User
import kotlinx.serialization.Serializable
import kotlin.reflect.KClass

// Type-safe routes (Navigation Compose 2.8+). One object/class per web route in web/src/routes/router.tsx.
// Screens navigate with `nav.navigate(TaskDetail(id))`; nothing builds route strings by hand.

/** Start destination: resolved to Login / Onboarding / Home by the session redirect in AppRoot. */
@Serializable data object Gate

// ---- Auth (guest only) ----
@Serializable data object Login
@Serializable data object Register
/** [purpose]: "register" | "reset" | "join". [devCode] is only present on development servers. */
@Serializable data class VerifyOtp(val challengeId: String, val destinationMasked: String, val purpose: String, val devCode: String? = null, val email: String? = null, val joinToken: String? = null, val channel: String = "email")
@Serializable data object ForgotPassword
@Serializable data class ResetPassword(val resetToken: String)
@Serializable data object Onboarding

// ---- Public ----
@Serializable data class Join(val token: String)
@Serializable data class JoinSubmitted(val organizationName: String)
@Serializable data object About
@Serializable data object Contact
@Serializable data object Terms
@Serializable data object Privacy
@Serializable data object Support

// ---- Workspace ----
@Serializable data object Dashboard
@Serializable data object Tasks
@Serializable data object TaskNew
@Serializable data class TaskEdit(val id: String)
@Serializable data class TaskDetail(val id: String)
@Serializable data object Capture
@Serializable data object CaptureReview
@Serializable data object FollowUps
@Serializable data object Expenses
/** "Birthdays & anniversaries": every account sees its own dates; business admins also see the team. Web `/app/celebrations`. */
@Serializable data object Celebrations
@Serializable data object MyExtensions
@Serializable data object Insights
@Serializable data object Notifications
@Serializable data object SyncCenter
@Serializable data object Settings
/** In-app static docs: doc = "support" | "terms" | "privacy" | "about". */
@Serializable data class HelpDoc(val doc: String)

// ---- Admin portal ----
@Serializable data object AdminDashboard
@Serializable data object AdminTasks
@Serializable data object AdminAssign
@Serializable data object AdminBulk
@Serializable data object AdminExtensions
@Serializable data object AdminReports
@Serializable data object AdminCelebrations
@Serializable data object AdminEmployees
@Serializable data object AdminTeams
@Serializable data object AdminRoles
@Serializable data object AdminHierarchy
@Serializable data object AdminCategories
@Serializable data object AdminNotificationRules
@Serializable data object AdminOrganization

object Routes {
    /** Destinations that render without the app shell (auth flow, public join/static pages). */
    val outsideShell: List<KClass<*>> = listOf(
        Gate::class, Login::class, Register::class, VerifyOtp::class, ForgotPassword::class, ResetPassword::class, Onboarding::class,
        Join::class, JoinSubmitted::class, About::class, Contact::class, Terms::class, Privacy::class, Support::class,
    )

    /** Reachable while signed out. */
    val publicRoutes: List<KClass<*>> = listOf(
        Login::class, Register::class, VerifyOtp::class, ForgotPassword::class, ResetPassword::class,
        Join::class, JoinSubmitted::class, About::class, Contact::class, Terms::class, Privacy::class, Support::class,
    )

    /** Signed-out-only: signed-in users are bounced home. */
    val guestOnly: List<KClass<*>> = listOf(Login::class, Register::class, VerifyOtp::class, ForgotPassword::class, ResetPassword::class)

    /** Full-screen task flows: no bottom bar, back arrow instead of the menu button. */
    val detail: List<KClass<*>> = listOf(TaskNew::class, TaskEdit::class, TaskDetail::class, CaptureReview::class, HelpDoc::class)

    /** The landing route for a user (web `homePathFor`): everyone starts on Tasks once signed in and onboarded. */
    fun homeFor(user: User?): Any = when {
        user == null -> Login
        !user.onboarded -> Onboarding
        else -> Tasks
    }

    /** The user's dashboard (web `dashboardPathFor`): what the bottom bar's Home tab opens. */
    fun dashboardFor(user: User?): Any =
        if (user != null && user.isBusiness && user.can(co.tay.app.domain.model.Perm.TASK_VIEW_ALL)) AdminDashboard else Dashboard
}
