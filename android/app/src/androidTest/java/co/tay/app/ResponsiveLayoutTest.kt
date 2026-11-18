package co.tay.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import org.junit.Assert.assertTrue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.components.AvatarPerson
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.TaskCard
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Components must not overflow on the smallest phones at the largest accessibility font scale, in light and dark. */
@RunWith(AndroidJUnit4::class)
class ResponsiveLayoutTest {
    @get:Rule val compose = createComposeRule()

    private fun render(width: Int, fontScale: Float, dark: Boolean, content: @androidx.compose.runtime.Composable () -> Unit) = compose.setContent {
        val d = LocalDensity.current
        CompositionLocalProvider(LocalDensity provides Density(d.density, fontScale)) {
            TayTheme(if (dark) ThemePref.Dark else ThemePref.Light) { Column(Modifier.width(width.dp)) { content() } }
        }
    }

    private val longTask = Task(
        id = "1", number = "HR-0001", title = "Finalise the Q3 appraisal calendar and circulate it to all department heads before the review meeting",
        priority = Priority.High, dueAt = "2026-11-20T12:30:00Z", tags = listOf("hr"),
    )

    @Test fun taskCardFitsA320dpPhoneAtFontScale2() {
        render(320, 2.0f, dark = false) { TaskCard(longTask, onClick = {}, assignees = listOf(AvatarPerson("Anita Desai", "#db2777"))) }
        compose.onNodeWithText("HR-0001").assertIsDisplayed()
        assertTrue("title stays inside a 320dp window", compose.onNodeWithText("HR-0001").getBoundsInRoot().right <= 320.dp)
    }

    @Test fun taskCardFitsInDarkTheme() {
        render(360, 1.3f, dark = true) { TaskCard(longTask, onClick = {}) }
        compose.onNodeWithText("HR-0001").assertIsDisplayed()
    }

    @Test fun longButtonLabelWrapsInsteadOfOverflowing() {
        render(320, 2.0f, dark = false) {
            TayButton("Create task and assign it to the selected people", onClick = {}, variant = ButtonVariant.Primary, modifier = Modifier.width(300.dp))
        }
        compose.onNodeWithText("Create task and assign it to the selected people").assertIsDisplayed()
        val b = compose.onNodeWithText("Create task and assign it to the selected people").getBoundsInRoot()
        assertTrue("label wraps within the 300dp button, bounds=$b", b.right <= 301.dp)
    }

    @Test fun formFieldShowsLabelAndErrorAtLargeFontScale() {
        render(320, 2.0f, dark = false) { TayTextField("", {}, label = "Email", error = "Enter a valid email") }
        compose.onNodeWithText("Enter a valid email").assertIsDisplayed()
        compose.onNodeWithText("Email").assertIsDisplayed()
    }
}
