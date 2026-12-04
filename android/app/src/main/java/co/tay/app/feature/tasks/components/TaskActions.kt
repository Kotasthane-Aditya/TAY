package co.tay.app.feature.tasks.components

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.onFailure
import co.tay.app.core.common.onSuccess
import co.tay.app.core.notify.ReminderScheduler
import co.tay.app.core.utilities.Format
import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.UpdateFollowUpRequest
import co.tay.app.domain.model.FollowUpStatus
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskStatus
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Team
import co.tay.app.core.i18n.tr

/** Categories, people and teams for pickers and name lookups (snapshot of [LookupRepository]). */
data class Lookups(
    val categories: List<Category> = emptyList(),
    val people: List<DirectoryEntry> = emptyList(),
    val teams: List<Team> = emptyList(),
) {
    fun category(id: String?) = categories.firstOrNull { it.id == id }
    fun person(id: String?) = people.firstOrNull { it.id == id }
    fun team(id: String?) = teams.firstOrNull { it.id == id }
}

fun LookupRepository.snapshot(scope: CoroutineScope): StateFlow<Lookups> =
    combine(categories, people, teams) { c, p, t -> Lookups(c, p, t) }
        .stateIn(scope, SharingStarted.WhileSubscribed(5_000), Lookups(categories.value, people.value, teams.value))

/**
 * Task commands shared by the list, board, calendar, detail and dashboard screens (web `taskActions.ts`): they run the
 * repository command, keep local reminders in step and show the same toasts as the web.
 */
@Singleton
class TaskActions @Inject constructor(
    private val repo: TaskRepository,
    private val messenger: AppMessenger,
    private val reminders: ReminderScheduler,
) {
    fun reportSaved(queued: Boolean, ok: String) {
        if (queued) messenger.warning(tr("Saved offline"), tr("{ok} — will sync when you reconnect.", "ok" to ok)) else messenger.success(ok)
    }

    private fun AppResult<QueuedResult<Task>>.afterTaskWrite(): AppResult<QueuedResult<Task>> {
        onSuccess { reminders.schedule(it.data) }
        return this
    }

    /** Moves a task to a new status; completing goes through the complete command. Returns success. */
    suspend fun changeStatus(task: Task, status: TaskStatus): Boolean {
        if (status == task.status) return true
        if (status == TaskStatus.Overdue) {
            messenger.info(tr("Overdue is set automatically"), tr("Tasks become overdue when their deadline passes."))
            return false
        }
        val result = (if (status == TaskStatus.Completed) repo.complete(task, null, null) else repo.setStatus(task, status)).afterTaskWrite()
        var ok = false
        result.onSuccess {
            ok = true
            reportSaved(it.queued, if (status == TaskStatus.Completed) tr("Task marked complete") else tr("Moved to {label}", "label" to status.label))
        }.onFailure { messenger.error(tr("Could not update task"), it.message) }
        return ok
    }

    suspend fun complete(task: Task, note: String?, proofIds: List<String>?): AppResult<QueuedResult<Task>> =
        repo.complete(task, note?.trim()?.ifEmpty { null }, proofIds).afterTaskWrite().also { r -> r.onSuccess { reportSaved(it.queued, tr("Task marked complete")) } }

    /** Completes several tasks; returns (completed, queued, failed) and shows one summary toast. */
    suspend fun completeMany(tasks: List<Task>): Triple<Int, Int, Int> {
        var ok = 0; var queued = 0; var failed = 0
        for (t in tasks) {
            repo.complete(t, null, null).afterTaskWrite()
                .onSuccess { ok++; if (it.queued) queued++ }
                .onFailure { failed++ }
        }
        val body = listOfNotNull(queued.takeIf { it > 0 }?.let { tr("{it} saved offline", "it" to it) }, failed.takeIf { it > 0 }?.let { tr("{it} could not be updated", "it" to it) }).joinToString(" · ").ifEmpty { null }
        val title = tr("{count, plural, one {# task marked complete} other {# tasks marked complete}}", "count" to ok)
        if (failed > 0) messenger.warning(title, body) else messenger.success(title, body)
        return Triple(ok, queued, failed)
    }

    suspend fun snooze(task: Task, target: String, untilIso: String, reason: String?): AppResult<QueuedResult<Task>> =
        repo.snooze(task, target, untilIso, reason?.trim()?.ifEmpty { null }).afterTaskWrite().also { r ->
            r.onSuccess {
                reportSaved(it.queued, if (target == "deadline") tr("Deadline moved to {date}", "date" to Format.date(untilIso, true)) else tr("Reminder snoozed until {date}", "date" to Format.date(untilIso, true)))
            }
        }

    suspend fun reschedule(task: Task, newDueIso: String, reason: String): AppResult<QueuedResult<Task>> =
        repo.update(task, patch { set("dueAt", newDueIso); set("changeReason", reason) }).afterTaskWrite().also { r ->
            r.onSuccess { reportSaved(it.queued, tr("Moved to {date}", "date" to Format.date(newDueIso, true))) }
        }

    suspend fun remove(task: Task): AppResult<QueuedResult<Boolean>> =
        repo.remove(task).also { r ->
            r.onSuccess {
                reminders.cancel(task.id)
                if (it.queued) messenger.warning(tr("Deleted offline"), tr("Will sync when you reconnect.")) else messenger.success(tr("Task deleted"))
            }
        }

    suspend fun requestExtension(task: Task, requestedIso: String, reason: String) =
        repo.requestExtension(task, requestedIso, reason.trim()).also { r ->
            r.onSuccess { reportSaved(it.queued, tr("Extension request sent to your manager")) }
        }
}

/** Follow-up commands (online only) shared by detail, follow-ups and dashboard screens (web `FollowUpModal.tsx`). */
@Singleton
class FollowUpActions @Inject constructor(
    private val repo: TaskRepository,
    private val messenger: AppMessenger,
) {
    suspend fun markDone(taskId: String): Boolean {
        var ok = false
        repo.updateFollowUp(taskId, UpdateFollowUpRequest(status = FollowUpStatus.Done))
            .onSuccess { ok = true; messenger.success(tr("Follow-up marked done")) }
            .onFailure { messenger.error(tr("Could not update follow-up"), it.message) }
        return ok
    }

    suspend fun reschedule(taskId: String, dueAtIso: String): AppResult<Task> =
        repo.updateFollowUp(taskId, UpdateFollowUpRequest(dueAt = dueAtIso)).also { r ->
            r.onSuccess { messenger.success(tr("Follow-up moved to {date}", "date" to Format.date(dueAtIso, true))) }
        }

    suspend fun save(taskId: String, note: String, dueAtIso: String, urgency: Priority, isEdit: Boolean): AppResult<Task> =
        repo.setFollowUp(taskId, note.trim(), dueAtIso, urgency).also { r ->
            r.onSuccess { messenger.success(if (isEdit) tr("Follow-up updated") else tr("Follow-up added")) }
        }
}

fun ApiError.fieldOrMessage(vararg names: String): String = fieldError(*names) ?: message
