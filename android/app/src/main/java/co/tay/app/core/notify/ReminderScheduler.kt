package co.tay.app.core.notify

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import co.tay.app.core.common.AppClock
import co.tay.app.core.navigation.DeepLinks
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import dagger.hilt.android.qualifiers.ApplicationContext
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

/** Pure scheduling rules (unit tested). */
object ReminderPlan {
    /** Milliseconds from [nowMillis] until the task's reminder, or null when no reminder should be scheduled. */
    fun delayMillis(task: Task, nowMillis: Long): Long? {
        if (task.status == TaskStatus.Completed) return null
        val at = task.reminderAt?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return null
        val delay = at.toEpochMilli() - nowMillis
        return delay.takeIf { it > 0 }
    }

    fun uniqueName(taskId: String) = "task-reminder-$taskId"
    fun notificationId(taskId: String) = taskId.hashCode()
}

/**
 * Local task reminders: one WorkManager one-time job per task, delayed until `reminderAt`. Tapping the notification opens
 * `tay://tasks/<id>`. WorkManager is not an exact alarm, so delivery can be a few minutes late under Doze (exact alarms need a
 * special permission the app does not request).
 *
 * Entry points: [schedule] / [cancel] for single tasks, [sync] with any list of tasks (idempotent; call it after loading
 * tasks and after a login so reminders survive reinstalls of the work queue).
 */
@Singleton
class ReminderScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
    private val clock: AppClock,
) {
    /** taskId -> reminderAt already queued by this process, to avoid re-enqueueing unchanged reminders on every refresh. */
    private val queued = ConcurrentHashMap<String, String>()

    fun schedule(task: Task) {
        val delay = ReminderPlan.delayMillis(task, clock.nowMillis())
        if (delay == null) { cancel(task.id); return }
        val key = "${task.reminderAt}|${task.title}|${task.dueAt}"
        if (queued[task.id] == key) return
        val input = Data.Builder()
            .putString(ReminderWorker.KEY_TASK_ID, task.id)
            .putString(ReminderWorker.KEY_TITLE, task.title)
            .putString(ReminderWorker.KEY_NUMBER, task.number)
            .putString(ReminderWorker.KEY_DUE, task.dueAt)
            .build()
        val request = OneTimeWorkRequestBuilder<ReminderWorker>().setInitialDelay(delay, TimeUnit.MILLISECONDS).setInputData(input).build()
        WorkManager.getInstance(context).enqueueUniqueWork(ReminderPlan.uniqueName(task.id), ExistingWorkPolicy.REPLACE, request)
        queued[task.id] = key
    }

    /** Cancels the pending reminder and removes an already shown one (completed / deleted tasks). */
    fun cancel(taskId: String) {
        queued.remove(taskId)
        WorkManager.getInstance(context).cancelUniqueWork(ReminderPlan.uniqueName(taskId))
        TaskNotifications.cancel(context, ReminderPlan.notificationId(taskId))
    }

    /** Schedules reminders for open tasks with a future `reminderAt`, cancels them for the others in [tasks]. */
    fun sync(tasks: Collection<Task>) = tasks.forEach { schedule(it) }

    /** Same as [sync]; kept for call sites that talk about "rescheduling everything" (after boot or sign-in). */
    fun rescheduleAll(tasks: Collection<Task>) {
        queued.clear()
        sync(tasks)
    }
}

@HiltWorker
class ReminderWorker @AssistedInject constructor(
    @Assisted private val context: Context,
    @Assisted params: WorkerParameters,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val id = inputData.getString(KEY_TASK_ID) ?: return Result.success()
        val title = inputData.getString(KEY_TITLE).orEmpty()
        val number = inputData.getString(KEY_NUMBER)
        val due = inputData.getString(KEY_DUE)
        val body = buildString {
            if (!number.isNullOrBlank()) append(number).append(" · ")
            append(title)
            if (due != null) append("\n").append(tr("Due {date}", "date" to Format.date(due, withTime = true)))
        }
        TaskNotifications.show(context, ReminderPlan.notificationId(id), tr("Reminder"), body, DeepLinks.taskUri(id))
        return Result.success()
    }

    companion object {
        const val KEY_TASK_ID = "taskId"
        const val KEY_TITLE = "title"
        const val KEY_NUMBER = "number"
        const val KEY_DUE = "due"
    }
}
