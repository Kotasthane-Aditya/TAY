package co.tay.app.data.repository

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppClock
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ApplicationScope
import co.tay.app.core.common.Ids
import co.tay.app.core.common.asSuccess
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.network.safeApiCall
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxOp
import co.tay.app.core.sync.OutboxProcessor
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.data.local.TaskDao
import co.tay.app.data.local.toEntity
import co.tay.app.data.local.toTask
import co.tay.app.data.remote.api.ExtensionApi
import co.tay.app.data.remote.api.TaskApi
import co.tay.app.data.remote.dto.*
import co.tay.app.domain.model.*
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskDetail
import co.tay.app.domain.repository.TaskList
import co.tay.app.domain.repository.TaskRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

/**
 * Task commands with offline-first behaviour (port of web `taskStore.ts`).
 * Online: call the API and cache the result. Offline or transient failure (network / 5xx / 429): apply the change
 * optimistically to the Room cache and queue it in the outbox. Non-retryable errors (validation, permission,
 * conflict…) are returned to the caller unchanged.
 */
@Singleton
class TaskRepositoryImpl @Inject constructor(
    private val api: TaskApi,
    private val extensionApi: ExtensionApi,
    private val dao: TaskDao,
    private val outbox: OutboxProcessor,
    private val scheduler: SyncScheduler,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val json: Json,
    private val clock: AppClock,
    @ApplicationScope scope: CoroutineScope,
) : TaskRepository {
    private val _revision = MutableStateFlow(0)
    override val revision: StateFlow<Int> = _revision.asStateFlow()
    private fun bump() { _revision.value++ }

    init {
        // A finished sync changes server state (ids remapped, versions bumped): tell list screens to refetch.
        scope.launch { var first = true; outbox.lastSyncAt.collect { if (first) first = false else bump() } }
    }

    // ---------- queries ----------

    override suspend fun list(query: TaskQuery): AppResult<TaskList> = fetch(query)

    override suspend fun listAll(query: TaskQuery): AppResult<TaskList> {
        val size = 200
        val first = fetch(query.copy(page = 1, pageSize = size))
        val head = (first as? AppResult.Success)?.value ?: return first
        if (head.fromCache) return first
        val items = head.items.toMutableList()
        var page = 2
        while (items.size < head.total && page <= MAX_PAGES) {
            val next = (fetch(query.copy(page = page, pageSize = size)) as? AppResult.Success)?.value ?: break
            if (next.items.isEmpty()) break
            items += next.items
            page++
        }
        return TaskList(items.distinctBy { it.id }, head.total, false).asSuccess()
    }

    private suspend fun fetch(q: TaskQuery): AppResult<TaskList> {
        val userId = session.currentUser?.id
        val pendingLocal = dao.pending().mapNotNull { it.toTask(json) }
        val remote = safeApiCall {
            api.list(
                q = q.q, status = q.status.map { it.wire }.ifEmpty { null }, priority = q.priority.map { it.wire }.ifEmpty { null },
                categoryId = q.categoryId.ifEmpty { null }, assigneeId = q.assigneeId.ifEmpty { null }, scope = q.scope, kind = q.kind,
                dueFrom = q.dueFrom, dueTo = q.dueTo, tag = q.tag, sort = q.sort, page = q.page, pageSize = q.pageSize,
            )
        }
        return when (remote) {
            is AppResult.Success -> {
                // An older server ignores `kind`: apply the same rule to what it sent (a no-op for a server that knows it).
                val kind = TaskKind.fromWire(q.kind)
                val page = remote.value.let { p ->
                    val kept = TaskKind.filter(p.items, kind, userId)
                    if (kept.size == p.items.size) p else p.copy(items = kept, total = (p.total - (p.items.size - kept.size)).coerceAtLeast(kept.size))
                }
                val pendingIds = pendingLocal.mapTo(HashSet()) { it.id }
                // Never replace a locally edited, not-yet-synced task with the (older) server copy.
                dao.upsertAll(page.items.filter { it.id !in pendingIds }.map { it.toEntity(json) })
                val overlay = filterLocally(pendingLocal, q, userId).associateBy { it.id }
                val items = page.items.map { overlay[it.id] ?: it }
                val extra = if ((q.page ?: 1) == 1) overlay.values.filter { o -> page.items.none { it.id == o.id } } else emptyList()
                TaskList(extra + items, page.total + extra.size, fromCache = false).asSuccess()
            }
            is AppResult.Failure -> if (!remote.error.retryable) remote else {
                if ((q.page ?: 1) > 1) return TaskList(emptyList(), 0, true).asSuccess()
                val items = filterLocally(dao.all().mapNotNull { it.toTask(json) }, q, userId)
                TaskList(items, items.size, fromCache = true).asSuccess()
            }
        }
    }

    override suspend fun detail(id: String): AppResult<TaskDetail> {
        val local = dao.get(id)?.toTask(json)
        if (Ids.isLocal(id)) return local?.let { TaskDetail(it, emptyList(), emptyList(), true).asSuccess() }
            ?: AppResult.Failure(ApiError(co.tay.app.core.common.ErrorKind.NotFound, tr("Task not found")))
        return when (val r = safeApiCall { api.get(id) }) {
            is AppResult.Success -> {
                val effective = if (local?.pendingSync == true) local else r.value.task.also { dao.upsert(it.toEntity(json)) }
                TaskDetail(effective, r.value.activity, r.value.extensions, false).asSuccess()
            }
            is AppResult.Failure -> if (r.error.retryable && local != null) TaskDetail(local, emptyList(), emptyList(), true).asSuccess() else r
        }
    }

    // ---------- offline-capable commands ----------

    private suspend fun <T> runOrQueue(
        forceQueue: Boolean = false,
        online: suspend () -> T,
        op: OutboxOp,
        label: String,
        optimistic: suspend () -> T,
    ): AppResult<QueuedResult<T>> {
        if (!forceQueue && monitor.canAttemptRequests()) {
            when (val r = safeApiCall { online() }) {
                is AppResult.Success -> { bump(); return QueuedResult(r.value, false).asSuccess() }
                is AppResult.Failure -> if (!r.error.retryable) return r
            }
        }
        outbox.enqueue(op, label)
        val data = optimistic()
        scheduler.requestSync()
        bump()
        return QueuedResult(data, true).asSuccess()
    }

    private suspend fun patchCache(task: Task, patch: JsonObject): Task {
        val merged = json.encodeToJsonElement<Task>(task).jsonObject + patch.filterKeys { it != "version" } +
            ("updatedAt" to JsonPrimitive(clock.now().toString())) + ("pendingSync" to JsonPrimitive(true))
        val next = json.decodeFromJsonElement<Task>(JsonObject(merged))
        dao.upsert(next.toEntity(json))
        return next
    }

    override suspend fun create(request: CreateTaskRequest): AppResult<QueuedResult<Task>> {
        val user = session.currentUser
        return runOrQueue(
            online = { api.create(request).also { dao.upsert(it.toEntity(json)) } },
            op = OutboxOp.TaskCreate(request),
            label = tr("Create “{title}”", "title" to request.title),
            optimistic = {
                val now = clock.now().toString()
                val task = Task(
                    id = Ids.localId(request.clientId), title = request.title, description = request.description,
                    categoryId = request.categoryId, tags = request.tags.orEmpty(), priority = request.priority,
                    status = TaskStatus.Pending, dueAt = request.dueAt, reminderAt = request.reminderAt, createdAt = now, updatedAt = now,
                    createdBy = user?.id.orEmpty(),
                    assigneeIds = request.assigneeIds?.takeIf { it.isNotEmpty() } ?: listOfNotNull(user?.id),
                    source = request.source, kind = request.kind, version = 0, pendingSync = true,
                    followUp = request.followUp?.let { FollowUp(Ids.uid("fu"), "", it.note, it.dueAt, it.urgency, FollowUpStatus.Pending, it.aiGenerated) },
                )
                dao.upsert(task.toEntity(json))
                task
            },
        )
    }

    override suspend fun update(task: Task, patch: JsonObject): AppResult<QueuedResult<Task>> {
        val body = JsonObject(patch + ("version" to JsonPrimitive(task.version)))
        return runOrQueue(
            forceQueue = Ids.isLocal(task.id),
            online = { api.update(task.id, body).also { dao.upsert(it.toEntity(json)) } },
            op = OutboxOp.TaskUpdate(task.id, body),
            label = tr("Update “{title}”", "title" to task.title),
            optimistic = { patchCache(task, patch) },
        )
    }

    override suspend fun setStatus(task: Task, status: TaskStatus) =
        update(task, co.tay.app.core.utilities.patch { set("status", status.wire) })

    override suspend fun complete(task: Task, note: String?, proofAttachmentIds: List<String>?): AppResult<QueuedResult<Task>> {
        val body = CompleteTaskRequest(task.version, note, proofAttachmentIds?.takeIf { it.isNotEmpty() })
        return runOrQueue(
            forceQueue = Ids.isLocal(task.id),
            online = { api.complete(task.id, body).also { dao.upsert(it.toEntity(json)) } },
            op = OutboxOp.TaskComplete(task.id, body),
            label = tr("Complete “{title}”", "title" to task.title),
            optimistic = {
                patchCache(task, co.tay.app.core.utilities.patch {
                    set("status", "completed"); set("completedAt", clock.now().toString()); set("completionNote", note)
                })
            },
        )
    }

    override suspend fun snooze(task: Task, target: String, untilIso: String, reason: String?): AppResult<QueuedResult<Task>> {
        val body = SnoozeTaskRequest(task.version, target, untilIso, reason)
        return runOrQueue(
            forceQueue = Ids.isLocal(task.id),
            online = { api.snooze(task.id, body).also { dao.upsert(it.toEntity(json)) } },
            op = OutboxOp.TaskSnooze(task.id, body),
            label = tr("Snooze “{title}”", "title" to task.title),
            optimistic = {
                patchCache(task, co.tay.app.core.utilities.patch {
                    if (target == "deadline") {
                        set("dueAt", untilIso)
                        if (task.status == TaskStatus.Overdue) set("status", "pending")
                    } else { set("snoozedUntil", untilIso); set("reminderAt", untilIso) }
                })
            },
        )
    }

    override suspend fun remove(task: Task): AppResult<QueuedResult<Boolean>> = runOrQueue(
        forceQueue = Ids.isLocal(task.id),
        online = { api.remove(task.id); dao.delete(task.id); true },
        op = OutboxOp.TaskDelete(task.id),
        label = tr("Delete “{title}”", "title" to task.title),
        optimistic = { dao.delete(task.id); true },
    )

    override suspend fun requestExtension(task: Task, requestedDueAtIso: String, reason: String): AppResult<QueuedResult<ExtensionRequest>> {
        val body = CreateExtensionRequest(task.id, requestedDueAtIso, reason)
        return runOrQueue(
            forceQueue = Ids.isLocal(task.id),
            online = { extensionApi.create(body) },
            op = OutboxOp.ExtensionCreate(body),
            label = tr("Extension request for “{title}”", "title" to task.title),
            optimistic = {
                ExtensionRequest("queued", task.id, "", task.dueAt, requestedDueAtIso, reason, ExtensionStatus.Pending, createdAt = clock.now().toString())
            },
        )
    }

    // ---------- online-only commands ----------

    private suspend fun cached(task: Task): Task = task.also { dao.upsert(it.toEntity(json)); bump() }

    override suspend fun assign(taskId: String, request: AssignTaskRequest) = safeApiCall { cached(api.assign(taskId, request)) }
    override suspend fun comment(taskId: String, message: String) = safeApiCall { api.comment(taskId, CommentRequest(message)); bump() }
    override suspend fun attach(taskId: String, attachmentIds: List<String>) = safeApiCall { cached(api.attach(taskId, AttachRequest(attachmentIds))) }
    override suspend fun setFollowUp(taskId: String, note: String, dueAtIso: String, urgency: Priority?) =
        safeApiCall { cached(api.setFollowUp(taskId, FollowUpUpsert(note, dueAtIso, urgency))) }
    override suspend fun updateFollowUp(taskId: String, request: UpdateFollowUpRequest) = safeApiCall { cached(api.updateFollowUp(taskId, request)) }
    override suspend fun followUps(statuses: List<FollowUpStatus>, orgScope: Boolean) = safeApiCall {
        api.followUps(status = statuses.map { it.name.lowercase() }.ifEmpty { null }, scope = if (orgScope) "org" else null)
    }
    override suspend fun bulkCreate(rows: List<BulkCreateRow>, dryRun: Boolean) =
        safeApiCall { api.bulk(BulkCreateRequest(rows, dryRun)).also { if (!dryRun) bump() } }

    private companion object { const val MAX_PAGES = 20 }
}

/** Client-side mirror of the server filters, used for the offline cache and the pending overlay (web `filterLocally`). */
internal fun filterLocally(tasks: List<Task>, q: TaskQuery, userId: String?): List<Task> {
    var list = tasks
    val kind = TaskKind.fromWire(q.kind)
    // `kind` replaces the legacy scope, as on the server.
    if (kind != null) list = TaskKind.filter(list, kind, userId)
    else if (q.scope == "assigned" && userId != null) list = list.filter { userId in it.assigneeIds }
    else if (q.scope != "org" && userId != null) list = list.filter { userId in it.assigneeIds || it.createdBy == userId }
    if (q.status.isNotEmpty()) list = list.filter { it.status in q.status }
    if (q.priority.isNotEmpty()) list = list.filter { it.priority in q.priority }
    if (q.categoryId.isNotEmpty()) list = list.filter { it.categoryId != null && it.categoryId in q.categoryId }
    if (q.assigneeId.isNotEmpty()) list = list.filter { t -> t.assigneeIds.any { it in q.assigneeId } }
    q.dueFrom?.let { from -> list = list.filter { it.dueAt != null && it.dueAt >= from } }
    q.dueTo?.let { to -> list = list.filter { it.dueAt != null && it.dueAt <= to } }
    q.tag?.let { tag -> list = list.filter { t -> t.tags.any { it.equals(tag, true) } } }
    q.q?.takeIf { it.isNotBlank() }?.lowercase()?.let { s ->
        list = list.filter { it.title.lowercase().contains(s) || it.number?.lowercase()?.contains(s) == true }
    }
    return when (q.sort) {
        "priority" -> list.sortedBy { it.priority.ordinal }
        "-updatedAt" -> list.sortedByDescending { it.updatedAt }
        "-dueAt" -> list.sortedByDescending { it.dueAt ?: "" }
        "createdAt" -> list.sortedBy { it.createdAt }
        "-createdAt" -> list.sortedByDescending { it.createdAt }
        else -> list.sortedBy { it.dueAt ?: "9" }
    }
}

