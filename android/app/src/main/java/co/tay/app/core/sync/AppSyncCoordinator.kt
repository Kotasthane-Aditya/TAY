package co.tay.app.core.sync

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.i18n.LanguageSync
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.notify.NotificationWorkScheduler
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.notify.ShownNotificationStore
import co.tay.app.data.local.TaskDao
import co.tay.app.data.local.toTask
import kotlinx.serialization.json.Json
import co.tay.app.core.session.SessionManager
import co.tay.app.core.session.SessionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Foreground half of sync (the web `syncEngine.start()`): flush when connectivity returns, and every 30 s while the
 * app is visible. WorkManager ([SyncWorker]) covers the background case.
 */
@Singleton
class AppSyncCoordinator @Inject constructor(
    private val monitor: NetworkMonitor,
    private val processor: OutboxProcessor,
    private val session: SessionManager,
    private val scheduler: SyncScheduler,
    private val notificationScheduler: NotificationWorkScheduler,
    private val reminders: ReminderScheduler,
    private val shownStore: ShownNotificationStore,
    private val taskDao: TaskDao,
    private val json: Json,
    private val languageSync: LanguageSync,
    @ApplicationScope private val scope: CoroutineScope,
) {
    private fun ready() = monitor.isOnline.value && session.state.value is SessionState.Authenticated

    fun start() {
        // System notifications + task reminders follow the session: on for a signed-in user, off and cleared on sign-out.
        scope.launch {
            session.state.collect { s ->
                when (s) {
                    is SessionState.Authenticated -> {
                        scope.launch { languageSync.reconcile() }
                        notificationScheduler.schedule()
                        reminders.sync(taskDao.all().mapNotNull { it.toTask(json) })
                    }
                    is SessionState.Anonymous -> { notificationScheduler.cancel(); shownStore.clear() }
                    SessionState.Booting -> Unit
                }
            }
        }
        scope.launch {
            combine(monitor.isOnline, session.state) { online, s -> online && s is SessionState.Authenticated }
                .distinctUntilChanged()
                .filter { it }
                .collect { scheduler.schedulePeriodic(); processor.flush(); scope.launch { languageSync.reconcile() } }
        }
        val lifecycleScope = ProcessLifecycleOwner.get().lifecycleScope
        lifecycleScope.launch {
            ProcessLifecycleOwner.get().lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                while (true) {
                    delay(30_000)
                    if (ready()) processor.flush()
                }
            }
        }
    }
}
