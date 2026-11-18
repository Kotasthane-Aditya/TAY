package co.tay.app

import android.content.Context
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import androidx.work.testing.WorkManagerTestInitHelper
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.session.SessionState
import dagger.hilt.android.testing.HiltAndroidRule
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import javax.inject.Inject

/**
 * Integration UI tests: they drive the real app against a real backend seeded with the demo data
 * (`node backend/src/scripts/seed-demo.js`). The dev flavor talks to http://10.0.2.2:3000/api/v1/ (the host machine).
 */
@OptIn(ExperimentalTestApi::class)
abstract class TayUiTest {
    @get:Rule(order = 0) val hilt = HiltAndroidRule(this)
    @get:Rule(order = 1) val compose: AndroidComposeTestRule<*, MainActivity> = createAndroidComposeRule<MainActivity>()

    @Inject lateinit var session: SessionManager
    @Inject lateinit var monitor: NetworkMonitor

    @Before open fun setUp() {
        hilt.inject()
        WorkManagerTestInitHelper.initializeTestWorkManager(ApplicationProvider.getApplicationContext<Context>(), Configuration.Builder().build())
        // Every test starts signed out with an empty local store.
        runBlocking { if (session.state.value !is SessionState.Anonymous) session.signOut() }
        monitor.setSimulatedOffline(false)
    }

    fun waitForText(text: String, timeoutMs: Long = 45_000, substring: Boolean = false) =
        compose.waitUntil(timeoutMs) { compose.onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().isNotEmpty() }

    fun signIn(email: String = "employee@acme.test", password: String = "Demo@1234") {
        waitForText("Welcome back")
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput(email)
        compose.onAllNodes(hasSetTextAction())[1].performTextInput(password)
        compose.onNodeWithText("Sign in").performClick()
    }
}
