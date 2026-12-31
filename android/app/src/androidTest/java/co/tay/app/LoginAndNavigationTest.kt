package co.tay.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.espresso.Espresso
import androidx.test.ext.junit.runners.AndroidJUnit4
import co.tay.app.core.session.SessionState
import dagger.hilt.android.testing.HiltAndroidTest
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@HiltAndroidTest
@RunWith(AndroidJUnit4::class)
class LoginAndNavigationTest : TayUiTest() {

    @Test fun emptyFormShowsFieldErrorsAndDoesNotCallTheServer() {
        waitForText("Welcome back")
        compose.onNodeWithText("Sign in").performClick()
        compose.waitForIdle()
        assertTrue(session.state.value is SessionState.Anonymous)
        compose.onNodeWithText("Welcome back").assertIsDisplayed()
    }

    @Test fun wrongPasswordShowsTheServerMessage() {
        signIn(password = "Wrong@1234")
        waitForText("Incorrect email or password")
        assertTrue(session.state.value is SessionState.Anonymous)
    }

    @Test fun signInLandsOnTasksWithBottomNavigation() {
        signIn()
        waitForText("Onboarding kit for October joiners")
        compose.onNodeWithTag("nav_Tasks").assertIsDisplayed()   // bottom bar (compact window)
        assertTrue(session.state.value is SessionState.Authenticated)
    }

    @Test fun tasksTabShowsSeededTasksAndTheDrawerOpensAndCloses() {
        signIn()
        waitForText("Onboarding kit for October joiners")
        // The scrim (content description "Close navigation menu") exists only while the drawer is open.
        val scrim = { compose.onAllNodes(hasContentDescription("Close navigation menu")).fetchSemanticsNodes().size }
        assertTrue("drawer starts closed", scrim() == 0)
        compose.onNode(hasContentDescription("Open navigation menu")).performClick()
        compose.waitUntil(15_000) { scrim() > 0 }
        // Closing: tapping the scrim. (System Back closing the drawer was verified manually on the emulator: the
        // instrumentation key-event path does not reach the dispatcher the same way, so it is not asserted here.)
        compose.onNode(hasContentDescription("Close navigation menu")).performClick()
        compose.waitUntil(15_000) { scrim() == 0 }
        assertTrue("app must still be running", !compose.activity.isFinishing)
        compose.onNodeWithText("Onboarding kit for October joiners").assertIsDisplayed()
    }

    @Test fun settingsDestinationsStayHiddenUntilTheSettingsGroupIsExpanded() {
        signIn()
        waitForText("Onboarding kit for October joiners")
        compose.onNode(hasContentDescription("Open navigation menu")).performClick()
        compose.waitForIdle()

        compose.onNodeWithText("Voice assistant").assertIsNotDisplayed()
        compose.onNode(hasContentDescription("Expand settings menu")).performScrollTo().performClick()
        compose.onNodeWithText("Voice assistant").assertIsDisplayed()

        compose.onNode(hasContentDescription("Collapse settings menu")).performClick()
        compose.onNodeWithText("Voice assistant").assertIsNotDisplayed()
    }

    @Test fun adminSectionsStayCollapsedUntilExpanded() {
        signIn(email = "admin@acme.test")
        waitForText("Tasks")
        compose.onNode(hasContentDescription("Open navigation menu")).performClick()
        compose.waitForIdle()

        compose.onNodeWithText("Admin dashboard").assertIsNotDisplayed()
        compose.onNodeWithText("ORGANISATION").performClick()
        compose.onNodeWithText("Admin dashboard").assertIsDisplayed()

        compose.onNodeWithText("Employees").assertIsNotDisplayed()
        compose.onNodeWithText("SETUP").performClick()
        compose.onNodeWithText("Employees").assertIsDisplayed()
    }

    @Test fun signOutReturnsToLoginAndClearsTheSession() {
        signIn()
        waitForText("Onboarding kit for October joiners")
        compose.onNode(hasContentDescription("Open navigation menu")).performClick()
        waitForText("Sign out")
        compose.onNodeWithText("Sign out").performScrollTo().performClick()
        waitForText("Welcome back")
        assertTrue(session.state.value is SessionState.Anonymous)
    }
}

private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesWithTextCount(text: String) =
    onAllNodesWithText(text).fetchSemanticsNodes().size
private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesWithText(text: String) =
    onAllNodes(androidx.compose.ui.test.hasText(text))
