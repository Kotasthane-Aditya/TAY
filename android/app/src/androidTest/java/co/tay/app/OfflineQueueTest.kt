package co.tay.app

import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import co.tay.app.core.common.getOrNull
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.repository.SyncRepository
import co.tay.app.domain.repository.TaskRepository
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import javax.inject.Inject

/** The core offline promise: a task created with no network is kept, shown as pending, and reaches the server once. */
@HiltAndroidTest
@RunWith(AndroidJUnit4::class)
class OfflineQueueTest : TayUiTest() {
    @Inject lateinit var tasks: TaskRepository
    @Inject lateinit var sync: SyncRepository

    @Test fun taskCreatedOfflineIsQueuedThenSyncedExactlyOnce() {
        val title = "Offline e2e ${System.currentTimeMillis()}"
        signIn()
        waitForText("Onboarding kit for October joiners")

        monitor.setSimulatedOffline(true)                       // behave as if the network were down
        compose.onNodeWithTag("nav_Tasks").performClick()
        waitForText("New task")
        compose.onAllNodes(androidx.compose.ui.test.hasText("New task") and androidx.compose.ui.test.hasClickAction()).onFirst().performClick()
        waitForText("Create task")
        compose.onAllNodes(hasSetTextAction()).onFirst().performTextInput(title)
        compose.onNodeWithText("Create task").performScrollTo().performClick()

        // queued locally, not lost
        compose.waitUntil(30_000) { runBlocking { sync.items.first().any { it.label.contains(title) } } }
        assertEquals(1, runBlocking { sync.items.first().count { it.label.contains(title) } })

        monitor.setSimulatedOffline(false)                      // connectivity returns
        runBlocking { sync.syncNow() }
        compose.waitUntil(30_000) { runBlocking { sync.items.first().none { it.label.contains(title) } } }

        // the server has it, once, with a real id (not the local_ temp id)
        val onServer = runBlocking { tasks.list(TaskQuery(q = title)).getOrNull()!!.items.filter { it.title == title } }
        assertEquals(1, onServer.size)
        assertTrue(!onServer.single().id.startsWith("local_"))
    }
}
