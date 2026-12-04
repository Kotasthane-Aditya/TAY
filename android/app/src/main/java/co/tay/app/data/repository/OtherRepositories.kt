package co.tay.app.data.repository

import co.tay.app.core.i18n.tr
import co.tay.app.core.common.AppClock
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Ids
import co.tay.app.core.common.asSuccess
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.network.safeApiCall
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxItem
import co.tay.app.core.sync.OutboxOp
import co.tay.app.core.sync.OutboxProcessor
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.core.voice.WavFormat
import co.tay.app.data.local.DraftDao
import co.tay.app.data.local.DraftEntity
import co.tay.app.data.local.ExpenseDao
import co.tay.app.data.local.toEntity
import co.tay.app.data.local.toExpense
import co.tay.app.data.remote.api.*
import co.tay.app.data.remote.dto.*
import co.tay.app.domain.model.*
import co.tay.app.domain.repository.*
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ExpenseRepositoryImpl @Inject constructor(
    private val api: ExpenseApi,
    private val dao: ExpenseDao,
    private val outbox: OutboxProcessor,
    private val scheduler: SyncScheduler,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val json: Json,
    private val clock: AppClock,
) : ExpenseRepository {
    private val _revision = MutableStateFlow(0)
    override val revision: StateFlow<Int> = _revision.asStateFlow()

    private fun call(q: ExpenseQuery) = ExpenseArgs(q.from, q.to, q.category.map { it.wire }.ifEmpty { null }, q.scope, q.userId.ifEmpty { null }, q.q, q.ownership?.wire)
    private data class ExpenseArgs(val from: String?, val to: String?, val category: List<String>?, val scope: String?, val userId: List<String>?, val q: String?, val ownership: String? = null)

    /** [ownership] is only sent for "mine": the team scope shows organizational entries only and the server ignores it there. */
    private suspend fun fetch(type: EntryType, a: ExpenseArgs, scope: String?, userId: List<String>?, ownership: String? = null): List<Expense> =
        (if (type == EntryType.Income) api.listIncome(a.from, a.to, a.category, scope, userId, a.q, ownership) else api.list(a.from, a.to, a.category, scope, userId, a.q, ownership))
            .filter { it.type == type } // defensive: a prefix only ever returns its own type

    /** 'mine' falls back to the cache when offline and always shows unsynced entries; 'team' is online-only. */
    override suspend fun list(query: ExpenseQuery): AppResult<ExpenseList> {
        val a = call(query)
        val type = query.type
        if (query.scope == "team") return safeApiCall { ExpenseList(fetch(type, a, a.scope, a.userId), false) }.guardIncome(type, notFoundMeansUnavailable = true)
        val userId = session.currentUser?.id
        val accountType = session.currentUser?.accountType
        val pending = filterExpensesLocally(cached(type).filter { it.pendingSync && it.userId == userId }, query, accountType)
        return when (val r = safeApiCall { fetch(type, a, "mine", null, a.ownership) }.guardIncome(type, notFoundMeansUnavailable = true)) {
            is AppResult.Success -> {
                dao.upsertAll(r.value.map { it.toEntity(json) })
                ExpenseList(pending + r.value, false).asSuccess()
            }
            is AppResult.Failure -> if (!r.error.retryable) r else {
                ExpenseList(filterExpensesLocally(cached(type).filter { it.userId == userId }, query, accountType), true).asSuccess()
            }
        }
    }

    /** Cached entries of one type (the `type` column filters in SQL; the decoded value is checked again defensively). */
    private suspend fun cached(type: EntryType): List<Expense> = dao.allOfType(type.wire).mapNotNull { it.toExpense(json) }.filter { it.type == type }

    override suspend fun summary(query: ExpenseQuery): AppResult<ExpenseSummaryResponse> {
        val a = call(query)
        return safeApiCall {
            if (query.type == EntryType.Income) api.summaryIncome(a.from, a.to, a.category, a.scope, a.userId, a.q, a.ownership.takeIf { a.scope != "team" })
            else api.summary(a.from, a.to, a.category, a.scope, a.userId, a.q, a.ownership.takeIf { a.scope != "team" })
        }.guardIncome(query.type, notFoundMeansUnavailable = true)
    }

    override suspend fun create(request: CreateExpenseRequest, type: EntryType): AppResult<QueuedResult<Expense>> {
        val body = request.copy(currency = request.currency ?: session.organizationFlow.value?.currency ?: "INR")
        if (monitor.canAttemptRequests()) {
            when (val r = safeApiCall { if (type == EntryType.Income) api.createIncome(body).copy(type = type) else api.create(body) }.guardIncome(type, notFoundMeansUnavailable = true)) {
                is AppResult.Success -> { dao.upsert(r.value.toEntity(json)); _revision.value++; return QueuedResult(r.value, false).asSuccess() }
                // Not retryable (validation, permission, income unavailable): report it, never queue a create that cannot succeed.
                is AppResult.Failure -> if (!r.error.retryable) return r
            }
        }
        outbox.enqueue(createOp(type, body), "${if (type == EntryType.Income) "Income" else "Expense"}: ${body.description}")
        val user = session.currentUser
        val local = Expense(
            id = Ids.localId(body.clientId), type = type, ownership = body.ownership, userId = user?.id.orEmpty(), userName = user?.name, amount = body.amount,
            currency = body.currency ?: "INR", category = body.category, description = body.description, spentOn = body.spentOn,
            paymentMethod = body.paymentMethod, merchant = body.merchant, source = body.source, taskId = body.taskId,
            createdAt = clock.now().toString(), pendingSync = true,
        )
        dao.upsert(local.toEntity(json))
        scheduler.requestSync()
        _revision.value++
        return QueuedResult(local, true).asSuccess()
    }

    override suspend fun update(id: String, patch: JsonObject, type: EntryType) =
        safeApiCall {
            (if (type == EntryType.Income) api.updateIncome(id, patch).copy(type = type) else api.update(id, patch)).also { dao.upsert(it.toEntity(json)); _revision.value++ }
        }.guardIncome(type, notFoundMeansUnavailable = false)

    override suspend fun remove(id: String, type: EntryType) =
        safeApiCall { if (type == EntryType.Income) api.removeIncome(id) else api.remove(id); dao.delete(id); _revision.value++; Unit }
            .guardIncome(type, notFoundMeansUnavailable = false)
}

internal fun createOp(type: EntryType, body: CreateExpenseRequest): OutboxOp =
    if (type == EntryType.Income) OutboxOp.IncomeCreate(body) else OutboxOp.ExpenseCreate(body)

/**
 * The error to show when an `/income*` call says income is not available on this server: 503 `FEATURE_UNAVAILABLE`
 * (database not migrated) or, for list/summary/create, 404 (older server without the routes). Null for any other error.
 * A 404 on `PATCH/DELETE /income/:id` is a normal "entry not found", hence [notFoundMeansUnavailable].
 */
internal fun incomeUnavailableOrNull(error: co.tay.app.core.common.ApiError, notFoundMeansUnavailable: Boolean): co.tay.app.core.common.ApiError? {
    val unavailable = (error.status == 503 && error.code == "FEATURE_UNAVAILABLE") || (notFoundMeansUnavailable && error.status == 404)
    return if (unavailable) error.copy(code = co.tay.app.core.common.ApiError.INCOME_UNAVAILABLE, message = co.tay.app.core.common.ApiError.INCOME_UNAVAILABLE_MESSAGE) else null
}

private fun <T> AppResult<T>.guardIncome(type: EntryType, notFoundMeansUnavailable: Boolean): AppResult<T> {
    if (type != EntryType.Income || this !is AppResult.Failure) return this
    return incomeUnavailableOrNull(error, notFoundMeansUnavailable)?.let { AppResult.Failure(it) } ?: this
}

/** Same filters as the server, for the offline cache and the pending overlay. */
internal fun filterExpensesLocally(list: List<Expense>, q: ExpenseQuery, accountType: co.tay.app.domain.model.AccountType? = null): List<Expense> {
    var out = list.filter { it.type == q.type }
    // An entry without an ownership (old server, old cache row) counts as the account type's default, like the server does.
    q.ownership?.let { o -> out = out.filter { it.ownershipFor(accountType) == o } }
    q.from?.let { f -> out = out.filter { it.spentOn >= f } }
    q.to?.let { t -> out = out.filter { it.spentOn <= t } }
    if (q.category.isNotEmpty()) out = out.filter { it.category in q.category }
    q.q?.takeIf { it.isNotBlank() }?.lowercase()?.let { s ->
        out = out.filter { it.description.lowercase().contains(s) || it.merchant?.lowercase()?.contains(s) == true }
    }
    return out.sortedWith(compareByDescending<Expense> { it.spentOn }.thenByDescending { it.createdAt })
}

@Singleton
class ExtensionRepositoryImpl @Inject constructor(private val api: ExtensionApi) : ExtensionRepository {
    override suspend fun list(statuses: List<ExtensionStatus>, mine: Boolean) =
        safeApiCall { api.list(statuses.map { it.name.lowercase() }.ifEmpty { null }, if (mine) true else null) }

    override suspend fun decide(id: String, approve: Boolean, note: String?, approvedDueAtIso: String?) =
        safeApiCall { api.decide(id, DecideExtensionRequest(if (approve) "approved" else "rejected", note?.ifBlank { null }, approvedDueAtIso)) }
}

@Singleton
class AiRepositoryImpl @Inject constructor(private val api: AiApi, private val drafts: DraftDao) : AiRepository {
    override suspend fun extract(request: ExtractRequest) = safeApiCall { api.extract(request) }
    override suspend fun polishTask(request: PolishTaskRequest) = safeApiCall { api.polishTask(request) }
    override suspend fun parseExpense(request: ParseExpenseRequest) = safeApiCall { api.parseExpense(request) }
    override suspend fun parseCelebration(request: ParseCelebrationRequest) = safeApiCall { api.parseCelebration(request) }.routeMissingFriendly()
    override suspend fun feedback(request: AiFeedbackRequest) = safeApiCall { api.feedback(request); Unit }

    override suspend fun speechConfig() = safeApiCall { api.speechConfig() }
    override suspend fun setSpeechConsent(granted: Boolean, version: String) = safeApiCall { api.setSpeechConsent(SpeechConsentRequest(granted, version)) }

    override suspend fun transcribe(wav: ByteArray, language: String, durationMs: Long) = safeApiCall {
        api.transcribe(
            audio = MultipartBody.Part.createFormData("audio", WavFormat.FILE_NAME, wav.toRequestBody(WavFormat.MIME.toMediaType())),
            language = MultipartBody.Part.createFormData("language", language),
            client = MultipartBody.Part.createFormData("client", "android"),
            durationMs = MultipartBody.Part.createFormData("durationMs", durationMs.toString()),
        )
    }

    override fun observeDrafts(): Flow<List<DraftEntity>> = drafts.observeAll()
    override suspend fun saveDraft(draft: DraftEntity) = drafts.upsert(draft)
    override suspend fun getDraft(id: String) = drafts.get(id)
    override suspend fun deleteDraft(id: String) = drafts.delete(id)
}

@Singleton
class DashboardRepositoryImpl @Inject constructor(private val api: DashboardApi) : DashboardRepository {
    override suspend fun personal() = safeApiCall { api.personal() }
    override suspend fun admin() = safeApiCall { api.admin() }
    override suspend fun report(query: ReportQuery) = safeApiCall {
        api.report(
            from = query.from, to = query.to, categoryId = query.categoryId.ifEmpty { null }, assigneeId = query.assigneeId.ifEmpty { null },
            priority = query.priority.map { it.wire }.ifEmpty { null }, status = query.status.map { it.wire }.ifEmpty { null }, groupBy = query.groupBy,
        )
    }
}

@Singleton
class OrgRepositoryImpl @Inject constructor(private val api: OrgApi, private val session: SessionManager) : OrgRepository {
    override suspend fun organization() = safeApiCall { api.org() }
    override suspend fun updateOrganization(patch: JsonObject) = safeApiCall { api.updateOrg(patch).also { session.setOrganization(it) } }
    override suspend fun categories() = safeApiCall { api.categories() }
    override suspend fun createCategory(request: UpsertCategoryRequest) = safeApiCall { api.createCategory(request) }
    override suspend fun updateCategory(id: String, patch: JsonObject) = safeApiCall { api.updateCategory(id, patch) }
    override suspend fun deleteCategory(id: String) = safeApiCall { api.deleteCategory(id); Unit }
    override suspend fun employees() = safeApiCall { api.employees() }
    override suspend fun inviteEmployee(request: InviteEmployeeRequest) = safeApiCall { api.inviteEmployee(request) }
    override suspend fun updateEmployee(id: String, patch: JsonObject) = safeApiCall { api.updateEmployee(id, patch) }
    override suspend fun roles() = safeApiCall { api.roles() }
    override suspend fun createRole(request: UpsertRoleRequest) = safeApiCall { api.createRole(request) }
    override suspend fun updateRole(id: String, patch: JsonObject) = safeApiCall { api.updateRole(id, patch) }
    override suspend fun deleteRole(id: String) = safeApiCall { api.deleteRole(id); Unit }
    override suspend fun teams() = safeApiCall { api.teams() }
    override suspend fun createTeam(request: UpsertTeamRequest) = safeApiCall { api.createTeam(request) }
    override suspend fun updateTeam(id: String, patch: JsonObject) = safeApiCall { api.updateTeam(id, patch) }
    override suspend fun deleteTeam(id: String) = safeApiCall { api.deleteTeam(id); Unit }
    override suspend fun notificationRules() = safeApiCall { api.rules() }
    override suspend fun updateNotificationRule(id: String, request: UpsertNotificationRuleRequest) = safeApiCall { api.updateRule(id, request) }
    override suspend fun celebrations(days: Int) = safeApiCall { api.celebrations(days) }
}

/** Shown when the server answers 404 "No route": the app is newer than the TAY server it talks to (the server must be updated). */
fun serverNeedsUpdateMessage(): String =
    tr("Birthdays & anniversaries aren't available on this server yet. Ask your TAY admin to update the server, then try again.")

/** A 404 `NOT_FOUND` for an unknown route (not a missing record) becomes the "server not updated" message instead of "No route GET …". */
internal fun <T> AppResult<T>.routeMissingFriendly(): AppResult<T> =
    if (this is AppResult.Failure && error.status == 404 && error.message.startsWith("No route"))
        AppResult.Failure(error.copy(message = serverNeedsUpdateMessage()))
    else this

@Singleton
class CelebrationRepositoryImpl @Inject constructor(private val api: CelebrationApi) : CelebrationRepository {
    override suspend fun list() = safeApiCall { api.list().items }.routeMissingFriendly()
    override suspend fun create(request: SaveCelebrationRequest) = safeApiCall { api.create(request) }.routeMissingFriendly()
    override suspend fun update(id: String, patch: JsonObject) = safeApiCall { api.update(id, patch) }.routeMissingFriendly()
    override suspend fun delete(id: String) = safeApiCall { api.remove(id); Unit }.routeMissingFriendly()
}

@Singleton
class HierarchyRepositoryImpl @Inject constructor(private val api: HierarchyApi, private val session: SessionManager) : HierarchyRepository {
    override suspend fun joinInfo(token: String) = safeApiCall { api.joinInfo(token) }

    override suspend fun join(token: String, request: JoinRequest): AppResult<JoinResponse> {
        val r = safeApiCall { api.join(token, request) }
        if (r is AppResult.Success && r.value.kind == "session") r.value.session?.let { session.acceptSession(it) }
        return r
    }

    override suspend fun designations() = safeApiCall { api.designations() }
    override suspend fun createDesignation(request: UpsertDesignationRequest) = safeApiCall { api.createDesignation(request) }
    override suspend fun updateDesignation(id: String, patch: JsonObject) = safeApiCall { api.updateDesignation(id, patch) }
    override suspend fun deleteDesignation(id: String) = safeApiCall { api.deleteDesignation(id); Unit }
    override suspend fun mergeDesignation(id: String, targetId: String) = safeApiCall { api.mergeDesignation(id, MergeDesignationRequest(targetId)); Unit }
    override suspend fun invite() = safeApiCall { api.invite() }
    override suspend fun updateInvite(request: UpdateInviteRequest) = safeApiCall { api.updateInvite(request) }
    override suspend fun regenerateInvite() = safeApiCall { api.regenerateInvite() }
    override suspend fun joinRequests() = safeApiCall { api.joinRequests() }
    override suspend fun decideJoinRequest(userId: String, request: DecideJoinRequest) = safeApiCall { api.decideJoinRequest(userId, request); Unit }
}

@Singleton
class NotificationRepositoryImpl @Inject constructor(private val api: NotificationApi) : NotificationRepository {
    override suspend fun list() = safeApiCall { api.list() }
    override suspend fun markRead(id: String) = safeApiCall { api.read(id); Unit }
    override suspend fun markAllRead() = safeApiCall { api.readAll(); Unit }
}

@Singleton
class SyncRepositoryImpl @Inject constructor(private val processor: OutboxProcessor) : SyncRepository {
    override val items: Flow<List<OutboxItem>> get() = processor.items
    override val pendingCount: Flow<Int> get() = processor.pendingCount
    override val flushing: StateFlow<Boolean> get() = processor.flushing
    override val lastSyncAtMillis: StateFlow<Long?> get() = processor.lastSyncAt
    override suspend fun syncNow() { processor.flush() }
    override suspend fun keepMine(seq: Long) { processor.keepMine(seq) }
    override suspend fun useServer(seq: Long) = processor.useServer(seq)
    override suspend fun retry(seq: Long) { processor.retry(seq) }
    override suspend fun discard(seq: Long) = processor.discard(seq)
}

