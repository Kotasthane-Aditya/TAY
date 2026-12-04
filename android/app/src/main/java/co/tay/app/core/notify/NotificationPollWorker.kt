package co.tay.app.core.notify

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import co.tay.app.core.common.AppResult
import co.tay.app.core.navigation.DeepLinks
import co.tay.app.core.session.SessionManager
import co.tay.app.core.session.SessionState
import co.tay.app.domain.repository.NotificationRepository
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import dagger.hilt.android.qualifiers.ApplicationContext
import co.tay.app.core.i18n.tr
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Polls the in-app notification feed every 15 minutes and raises a system notification (channel "tasks") for unread items
 * that were not shown before. The backend has no push transport for this app, so polling is the delivery mechanism.
 */
@HiltWorker
class NotificationPollWorker @AssistedInject constructor(
    @Assisted private val context: Context,
    @Assisted params: WorkerParameters,
    private val notifications: NotificationRepository,
    private val session: SessionManager,
    private val shownStore: ShownNotificationStore,
) : CoroutineWorker(context, params) {

    private companion object { const val OVERFLOW_ID = 0x7a11 }

    override suspend fun doWork(): Result {
        if (session.state.value is SessionState.Booting) session.bootstrap()
        val user = session.currentUser
        if (!session.isAuthenticated || user == null) return Result.success()
        if (!user.notificationPrefs.push) return Result.success()
        // Without permission nothing is marked as shown, so items appear once the user grants it.
        if (!TaskNotifications.canNotify(context)) return Result.success()

        val feed = when (val r = notifications.list()) {
            is AppResult.Success -> r.value
            is AppResult.Failure -> return if (r.error.retryable) Result.retry() else Result.success()
        }
        val selection = NotificationSelection.select(feed, shownStore.load())
        selection.toShow.forEach { n ->
            TaskNotifications.show(
                context, notificationId = n.id.hashCode(), title = n.title.ifBlank { "tay" }, body = n.body,
                uri = NotificationSelection.targetUri(n, DeepLinks::taskUri),
            )
        }
        if (selection.overflow > 0) {
            TaskNotifications.show(
                context, notificationId = OVERFLOW_ID, title = "tay", body = tr("{count, plural, one {# more new notification} other {# more new notifications}}", "count" to selection.overflow),
                uri = NotificationSelection.NOTIFICATIONS_URI,
            )
        }
        shownStore.save(selection.nextShown)
        return Result.success()
    }
}

/**
 * Schedules [NotificationPollWorker]. Entry points for the app shell: call [schedule] once a user is signed in (e.g. from
 * `AppSyncCoordinator.start()` or when the session becomes Authenticated) and [cancel] on sign-out.
 */
@Singleton
class NotificationWorkScheduler @Inject constructor(@ApplicationContext private val context: Context) {
    fun schedule() {
        TaskNotifications.ensureChannel(context)
        val work = PeriodicWorkRequestBuilder<NotificationPollWorker>(15, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(UNIQUE_NAME, ExistingPeriodicWorkPolicy.KEEP, work)
    }

    fun cancel() {
        WorkManager.getInstance(context).cancelUniqueWork(UNIQUE_NAME)
    }

    private companion object { const val UNIQUE_NAME = "notification-poll" }
}
