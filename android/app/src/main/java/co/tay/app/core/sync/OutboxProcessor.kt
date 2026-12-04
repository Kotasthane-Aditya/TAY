package co.tay.app.core.sync

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppClock
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Ids
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.LocalKv
import co.tay.app.data.local.*
import co.tay.app.data.remote.api.AiApi
import co.tay.app.data.remote.api.ExpenseApi
import co.tay.app.data.remote.api.ExtensionApi
import co.tay.app.data.remote.api.TaskApi
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Task
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import javax.inject.Inject
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

data class FlushResult(val synced: Int = 0, val failed: Int = 0, val conflicts: Int = 0, val retryLater: Boolean = false)

/** Internal: aborts one op with a classified error. */
private class OpFailure(val error: ApiError) : Exception(error.message)

/**
 * The offline outbox (port of web `offline/syncEngine.ts`).
 *  - Mutations that fail with a retryable error are queued in Room and flushed FIFO on reconnect / by WorkManager.
 *  - `clientId` makes creates idempotent: a retry after a lost response never duplicates a task or expense.
 *  - Temp ids (`local_<clientId>`) are rewritten to server ids for later ops on the same task.
 *  - Several offline edits to one task are all based on the same version; after each succeeds the new version is
 *    remembered (persisted, so it survives process death) and the next queued op is rebased instead of conflicting.
 *  - 409 VERSION_CONFLICT parks the op as `conflict` with the server copy; the user chooses a side. A stale local edit
 *    therefore never overwrites newer server data silently.
 */
@Singleton
class OutboxProcessor @Inject constructor(
    private val outbox: OutboxDao,
    private val tasks: TaskDao,
    private val expenses: ExpenseDao,
    private val drafts: DraftDao,
    private val kv: LocalKv,
    private val taskApi: TaskApi,
    private val expenseApi: ExpenseApi,
    private val extensionApi: ExtensionApi,
    private val aiApi: AiApi,
    private val monitor: NetworkMonitor,
    private val json: Json,
    private val clock: AppClock,
) {
    private val mutex = Mutex()
    private val _flushing = MutableStateFlow(false)
    val flushing: StateFlow<Boolean> = _flushing.asStateFlow()
    private val _lastSyncAt = MutableStateFlow<Long?>(null)
    val lastSyncAt: StateFlow<Long?> = _lastSyncAt.asStateFlow()

    val items: Flow<List<OutboxItem>> = outbox.observeAll().map { rows -> rows.mapNotNull(::toItem) }
    val pendingCount: Flow<Int> = outbox.observePendingCount()

    suspend fun enqueue(op: OutboxOp, label: String) {
        outbox.insert(
            OutboxEntity(
                opId = Ids.uid("op"),
                payload = json.encodeToString<OutboxOp>(op),
                label = label,
                createdAt = clock.now().toString(),
            ),
        )
    }

    suspend fun flush(): FlushResult {
        if (!monitor.canAttemptRequests()) return FlushResult(retryLater = true)
        if (!mutex.tryLock()) return FlushResult() // another flush is already running
        _flushing.value = true
        var synced = 0
        var failed = 0
        var conflicts = 0
        var retryLater = false
        try {
            outbox.resetStuck() // a previous process may have died mid-op
            for (row in outbox.runnable()) {
                if (!monitor.canAttemptRequests()) { retryLater = true; break }
                outbox.update(row.copy(status = OutboxStatus.SYNCING, attempts = row.attempts + 1))
                val op = json.decodeFromString<OutboxOp>(row.payload)
                try {
                    execute(op)
                    outbox.delete(row.seq)
                    synced++
                } catch (e: CancellationException) {
                    outbox.update(row.copy(status = OutboxStatus.QUEUED, attempts = row.attempts))
                    throw e
                } catch (e: Throwable) {
                    val err = (e as? OpFailure)?.error ?: ApiErrors.fromThrowable(e)
                    when {
                        err.kind == ErrorKind.VersionConflict ->
                            { outbox.update(row.copy(status = OutboxStatus.CONFLICT, attempts = row.attempts + 1, lastError = err.message, serverCopyJson = err.current?.toString())); conflicts++ }
                        err.retryable ->
                            { outbox.update(row.copy(status = OutboxStatus.QUEUED, attempts = row.attempts + 1, lastError = err.message)); retryLater = true; break } // keep FIFO order
                        else ->
                            { outbox.update(row.copy(status = OutboxStatus.FAILED, attempts = row.attempts + 1, lastError = err.message)); failed++ }
                    }
                }
            }
            if (!retryLater) retryLater = !processDrafts()
        } finally {
            _flushing.value = false
            _lastSyncAt.value = clock.nowMillis()
            mutex.unlock()
        }
        return FlushResult(synced, failed, conflicts, retryLater)
    }

    // ---------- user actions from the Sync center ----------

    /** Conflict resolution: re-apply my change on top of the server version. */
    suspend fun keepMine(seq: Long): FlushResult {
        val row = outbox.get(seq) ?: return FlushResult()
        val item = toItem(row) ?: return FlushResult()
        val serverVersion = item.serverCopy?.version ?: return FlushResult()
        val rebased = item.op.withVersion(serverVersion) ?: return FlushResult()
        outbox.update(row.copy(payload = json.encodeToString<OutboxOp>(rebased), status = OutboxStatus.QUEUED, serverCopyJson = null, lastError = null))
        return flush()
    }

    /** Conflict resolution: drop my change and accept the server version. */
    suspend fun useServer(seq: Long) {
        val row = outbox.get(seq) ?: return
        toItem(row)?.serverCopy?.let { tasks.upsert(it.toEntity(json)) }
        outbox.delete(seq)
    }

    /** Re-queue a failed item. */
    suspend fun retry(seq: Long): FlushResult {
        val row = outbox.get(seq) ?: return FlushResult()
        outbox.update(row.copy(status = OutboxStatus.QUEUED, lastError = null))
        return flush()
    }

    suspend fun discard(seq: Long) {
        val row = outbox.get(seq) ?: return
        val op = runCatching { json.decodeFromString<OutboxOp>(row.payload) }.getOrNull()
        outbox.delete(seq)
        when (op) {
            // The task never reached the server: drop its optimistic copy.
            is OutboxOp.TaskCreate -> tasks.delete(Ids.localId(op.body.clientId))
            is OutboxOp.ExpenseCreate -> expenses.delete(Ids.localId(op.body.clientId))
            is OutboxOp.IncomeCreate -> expenses.delete(Ids.localId(op.body.clientId))
            // An edit was abandoned: forget the optimistic copy so the next fetch restores the server's.
            else -> op?.taskIdOrNull?.let { id -> tasks.get(id)?.takeIf { it.pendingSync }?.let { tasks.delete(id) } }
        }
    }

    // ---------- execution ----------

    private suspend fun execute(op: OutboxOp) {
        when (op) {
            is OutboxOp.TaskCreate -> {
                val task = taskApi.create(op.body)
                kv.putMapping(ID_MAP, Ids.localId(op.body.clientId), task.id)
                tasks.delete(Ids.localId(op.body.clientId))
                tasks.upsert(task.toEntity(json))
            }
            is OutboxOp.TaskUpdate -> {
                val id = resolveId(op.taskId)
                val base = op.patch["version"]?.jsonPrimitive?.int ?: 0
                val sent = versionToSend(op.taskId, id, base)
                val patch = JsonObject(op.patch + ("version" to kotlinx.serialization.json.JsonPrimitive(sent)))
                val task = taskApi.update(id, patch)
                recordVersion(op.taskId, base, task.version)
                tasks.upsert(task.toEntity(json))
            }
            is OutboxOp.TaskComplete -> {
                val id = resolveId(op.taskId)
                val sent = versionToSend(op.taskId, id, op.body.version)
                val task = taskApi.complete(id, op.body.copy(version = sent))
                recordVersion(op.taskId, op.body.version, task.version)
                tasks.upsert(task.toEntity(json))
            }
            is OutboxOp.TaskSnooze -> {
                val id = resolveId(op.taskId)
                val sent = versionToSend(op.taskId, id, op.body.version)
                val task = taskApi.snooze(id, op.body.copy(version = sent))
                recordVersion(op.taskId, op.body.version, task.version)
                tasks.upsert(task.toEntity(json))
            }
            is OutboxOp.TaskDelete -> {
                if (Ids.isLocal(op.taskId) && kv.getMapping(ID_MAP, op.taskId) == null) return
                taskApi.remove(resolveId(op.taskId))
                tasks.delete(op.taskId)
            }
            is OutboxOp.ExpenseCreate -> {
                val created = expenseApi.create(op.body.copy(taskId = op.body.taskId?.let { resolveId(it) }))
                expenses.delete(Ids.localId(op.body.clientId))
                expenses.upsert(created.toEntity(json))
            }
            is OutboxOp.IncomeCreate -> {
                // Always the income endpoint: never fall back to /expenses (an older server's 404 is a failed op, not an expense).
                val created = expenseApi.createIncome(op.body.copy(taskId = op.body.taskId?.let { resolveId(it) }))
                expenses.delete(Ids.localId(op.body.clientId))
                expenses.upsert(created.copy(type = EntryType.Income).toEntity(json))
            }
            is OutboxOp.ExtensionCreate -> extensionApi.create(op.body.copy(taskId = resolveId(op.body.taskId)))
        }
    }

    private suspend fun resolveId(id: String): String {
        if (!Ids.isLocal(id)) return id
        return kv.getMapping(ID_MAP, id)
            ?: throw OpFailure(ApiError(ErrorKind.Network, tr("Waiting for the task to be created")))
    }

    /**
     * Offline edits never bump the cached version, so every queued op for a task carries the *same* base version. After an
     * op succeeds we remember `base → newVersion`; later ops with that base are rebased onto the latest version instead of
     * conflicting with our own earlier edit. Ops on a task created offline carry version 0 (it did not exist yet), so they
     * use the latest known version, or read it from the server for the first op.
     */
    private suspend fun versionToSend(opTaskId: String, serverId: String, base: Int): Int {
        val rebase = kv.getMapping(REBASE, opTaskId)?.split(":")?.mapNotNull { it.toIntOrNull() }
        if (Ids.isLocal(opTaskId)) return rebase?.getOrNull(1) ?: taskApi.get(serverId).task.version
        return if (rebase != null && rebase.size == 2 && base == rebase[0]) rebase[1] else base
    }

    private suspend fun recordVersion(taskId: String, base: Int, newVersion: Int) = kv.putMapping(REBASE, taskId, "$base:$newVersion")

    /** @return false when a draft failed for a retryable reason. */
    private suspend fun processDrafts(): Boolean {
        for (d in drafts.byStatus(DraftStatus.AWAITING)) {
            if (!monitor.canAttemptRequests()) return false
            try {
                val extraction = aiApi.extract(ExtractRequest(d.transcript, d.language, d.timezone, d.referenceTime, d.source, multi = true))
                drafts.upsert(d.copy(status = DraftStatus.READY, extractionJson = json.encodeToString(extraction), error = null))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = ApiErrors.fromThrowable(e)
                if (err.retryable) return false
                drafts.upsert(d.copy(status = DraftStatus.FAILED, error = err.message))
            }
        }
        return true
    }

    private fun toItem(row: OutboxEntity): OutboxItem? {
        val op = runCatching { json.decodeFromString<OutboxOp>(row.payload) }.getOrNull() ?: return null
        return OutboxItem(
            seq = row.seq, op = op, label = row.label, createdAt = row.createdAt, attempts = row.attempts,
            state = when (row.status) {
                OutboxStatus.SYNCING -> OutboxState.Syncing
                OutboxStatus.FAILED -> OutboxState.Failed
                OutboxStatus.CONFLICT -> OutboxState.Conflict
                else -> OutboxState.Queued
            },
            lastError = row.lastError,
            serverCopy = row.serverCopyJson?.let { runCatching { json.decodeFromString<Task>(it) }.getOrNull() },
        )
    }

    private companion object {
        const val ID_MAP = "idMap"
        const val REBASE = "rebase"
    }
}
