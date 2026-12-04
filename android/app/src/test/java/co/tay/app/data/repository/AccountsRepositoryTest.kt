package co.tay.app.data.repository

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.OfflineException
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.LocalKv
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxOp
import co.tay.app.core.sync.OutboxProcessor
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.data.local.toEntity
import co.tay.app.data.remote.api.ExpenseApi
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.ExpenseQuery
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Organization
import co.tay.app.feature.tasks.user
import co.tay.app.testutil.FakeClock
import co.tay.app.testutil.FakeDraftDao
import co.tay.app.testutil.FakeExpenseDao
import co.tay.app.testutil.FakeKvDao
import co.tay.app.testutil.FakeNetworkMonitor
import co.tay.app.testutil.FakeOutboxDao
import co.tay.app.testutil.FakeTaskDao
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** Income and expenses through the real Retrofit interface (MockWebServer), the Room fakes and the real outbox. */
class AccountsRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: ExpenseRepositoryImpl
    private val dao = FakeExpenseDao()
    private val outboxDao = FakeOutboxDao()
    private val monitor = FakeNetworkMonitor(true)
    private lateinit var processor: OutboxProcessor

    @Before fun setUp() {
        server = MockWebServer(); server.start()
        val retrofit = Retrofit.Builder().baseUrl(server.url("/api/v1/")).client(OkHttpClient.Builder().addInterceptor { chain -> if (!monitor.canAttemptRequests()) throw OfflineException() else chain.proceed(chain.request()) }.build())
            .addConverterFactory(TayJson.asConverterFactory("application/json; charset=UTF-8".toMediaType())).build()
        val api = retrofit.create(ExpenseApi::class.java)
        processor = OutboxProcessor(outboxDao, FakeTaskDao(), dao, FakeDraftDao(), LocalKv(FakeKvDao(), TayJson), mockk(), api, mockk(), mockk(), monitor, TayJson, FakeClock())
        val session = mockk<SessionManager>()
        every { session.currentUser } returns user("u1")
        every { session.organizationFlow } returns MutableStateFlow<Organization?>(null)
        repo = ExpenseRepositoryImpl(api, dao, processor, mockk<SyncScheduler>(relaxed = true), session, monitor, TayJson, FakeClock())
    }

    @After fun tearDown() = server.shutdown()

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    private fun err(status: Int, code: String, message: String = "m") = json("""{"error":{"code":"$code","message":"$message"}}""", status)
    private fun row(id: String, type: String, cat: String, on: String = "2026-11-10") =
        """{"id":"$id","type":"$type","userId":"u1","amount":100,"currency":"INR","category":"$cat","description":"d$id","spentOn":"$on","source":"form","createdAt":"2026-11-10T00:00:00Z"}"""

    private fun req(description: String = "Salary", category: ExpenseCategory = ExpenseCategory.Salary) =
        CreateExpenseRequest(clientId = "c1", amount = 500.0, category = category, description = description, spentOn = "2026-11-10")

    // ---- routing

    @Test fun incomeListsComeFromTheIncomePrefixAndExpensesFromTheExpensePrefix() {
        server.enqueue(json("[${row("i1", "income", "salary")}]"))
        server.enqueue(json("[${row("e1", "expense", "food")}]"))
        val income = runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "mine")) } as AppResult.Success
        val expenses = runBlocking { repo.list(ExpenseQuery(type = EntryType.Expense, scope = "mine")) } as AppResult.Success
        assertEquals(listOf("/api/v1/income?scope=mine"), listOf(server.takeRequest().path))
        assertEquals("/api/v1/expenses?scope=mine", server.takeRequest().path)
        assertEquals(listOf("i1"), income.value.items.map { it.id }); assertEquals(listOf("e1"), expenses.value.items.map { it.id })
    }

    @Test fun listResponsesAreFilteredByTypeDefensively() {
        server.enqueue(json("[${row("i1", "income", "salary")},${row("e9", "expense", "food")}]"))
        val r = runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "team")) } as AppResult.Success
        assertEquals(listOf("i1"), r.value.items.map { it.id })
    }

    @Test fun incomeSummaryUsesTheIncomeSummaryEndpointWithTheCategoryFilter() {
        server.enqueue(json("""{"currency":"INR","total":10,"count":1,"byCategory":[{"category":"salary","total":10,"count":1}],"byDay":[]}"""))
        val r = runBlocking { repo.summary(ExpenseQuery(type = EntryType.Income, category = listOf(ExpenseCategory.Salary), scope = "mine")) } as AppResult.Success
        assertEquals("/api/v1/income/summary?category=salary&scope=mine", server.takeRequest().path)
        assertEquals(ExpenseCategory.Salary, r.value.byCategory.single().category)
    }

    @Test fun createUpdateDeleteOfIncomeNeverTouchTheExpensePrefix() {
        server.enqueue(json(row("i1", "income", "salary"), 201)); server.enqueue(json(row("i1", "income", "business"))); server.enqueue(json("""{"ok":true}"""))
        val created = runBlocking { repo.create(req(), EntryType.Income) } as AppResult.Success
        assertFalse(created.value.queued); assertEquals(EntryType.Income, created.value.data.type)
        assertEquals("income", dao.map["i1"]!!.type)
        runBlocking { repo.update("i1", kotlinx.serialization.json.buildJsonObject { put("category", kotlinx.serialization.json.JsonPrimitive("business")) }, EntryType.Income) }
        runBlocking { repo.remove("i1", EntryType.Income) }
        assertEquals(listOf("POST /api/v1/income", "PATCH /api/v1/income/i1", "DELETE /api/v1/income/i1"), (1..3).map { server.takeRequest().let { r -> "${r.method} ${r.path}" } })
    }

    // ---- not available on this server

    @Test fun a404OnIncomeMeansUnavailableAndNeverFallsBackToExpenses() {
        server.enqueue(err(404, "NOT_FOUND", "Cannot GET /api/v1/income"))
        val r = runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "mine")) } as AppResult.Failure
        assertTrue(r.error.isIncomeUnavailable); assertEquals(ApiError.INCOME_UNAVAILABLE_MESSAGE, r.error.message)
        assertEquals(1, server.requestCount); assertEquals("/api/v1/income?scope=mine", server.takeRequest().path)
    }

    @Test fun a503FeatureUnavailableOnIncomeIsReportedNotServedFromCache() {
        dao.map["x"] = Expense(id = "x", type = EntryType.Income, userId = "u1", description = "cached", spentOn = "2026-11-01").toEntity(TayJson)
        server.enqueue(err(503, "FEATURE_UNAVAILABLE", "Income tracking is not available on this server yet"))
        val r = runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "mine")) }
        assertTrue("503 must not silently show the cache as if it worked", r is AppResult.Failure && r.error.isIncomeUnavailable)
    }

    @Test fun incomeCreateOn404Or503IsRejectedAndNeverQueuedOrSentAsExpense() {
        server.enqueue(err(503, "FEATURE_UNAVAILABLE")); server.enqueue(err(404, "NOT_FOUND"))
        repeat(2) {
            val r = runBlocking { repo.create(req(), EntryType.Income) }
            assertTrue(r is AppResult.Failure && r.error.isIncomeUnavailable)
        }
        assertTrue(runBlocking { outboxDao.all() }.isEmpty()); assertTrue(dao.map.isEmpty())
        assertEquals(listOf("/api/v1/income", "/api/v1/income"), listOf(server.takeRequest().path, server.takeRequest().path))
    }

    @Test fun a404OnIncomeUpdateIsAnOrdinaryNotFound() {
        server.enqueue(err(404, "NOT_FOUND", "Entry not found"))
        val r = runBlocking { repo.remove("gone", EntryType.Income) } as AppResult.Failure
        assertFalse(r.error.isIncomeUnavailable); assertEquals(ErrorKind.NotFound, r.error.kind)
    }

    @Test fun incomeUnavailableDetectionIsPrecise() {
        val e404 = ApiError(ErrorKind.NotFound, "x", 404); val e503 = ApiError(ErrorKind.ServiceUnavailable, "x", 503, "FEATURE_UNAVAILABLE")
        assertTrue(incomeUnavailableOrNull(e404, true)!!.isIncomeUnavailable); assertNull(incomeUnavailableOrNull(e404, false))
        assertTrue(incomeUnavailableOrNull(e503, false)!!.isIncomeUnavailable)
        assertNull(incomeUnavailableOrNull(ApiError(ErrorKind.ServiceUnavailable, "x", 503, "SERVICE_UNAVAILABLE"), true))
        assertNull(incomeUnavailableOrNull(ApiError(ErrorKind.Validation, "x", 422), true))
    }

    // ---- offline-first

    @Test fun offlineIncomeCreateIsQueuedAsAnIncomeOpAndShownAsWaitingToSync() {
        monitor.setOnline(false)
        val r = runBlocking { repo.create(req("October salary"), EntryType.Income) } as AppResult.Success
        assertTrue(r.value.queued); assertTrue(r.value.data.pendingSync); assertEquals(EntryType.Income, r.value.data.type)
        val queued = runBlocking { processor.items.first() }.single()
        assertTrue(queued.op is OutboxOp.IncomeCreate); assertEquals(EntryType.Income, queued.op.entryTypeOrNull)
        assertEquals("Income: October salary", queued.label)
        assertEquals("income", dao.map["local_c1"]!!.type); assertTrue(dao.map["local_c1"]!!.pendingSync)
        assertEquals(0, server.requestCount)
    }

    @Test fun offlineExpenseCreateStaysAnExpenseOp() {
        monitor.setOnline(false)
        runBlocking { repo.create(req("Cab", ExpenseCategory.Travel)) }
        val queued = runBlocking { processor.items.first() }.single()
        assertTrue(queued.op is OutboxOp.ExpenseCreate); assertEquals("Expense: Cab", queued.label); assertEquals("expense", dao.map["local_c1"]!!.type)
    }

    @Test fun theOfflineCacheIsFilteredByType() {
        monitor.setOnline(false)
        runBlocking {
            repo.create(req("Salary"), EntryType.Income)
            repo.create(req("Cab", ExpenseCategory.Travel).copy(clientId = "c2"), EntryType.Expense)
        }
        val income = runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "mine")) } as AppResult.Success
        val expenses = runBlocking { repo.list(ExpenseQuery(type = EntryType.Expense, scope = "mine")) } as AppResult.Success
        assertEquals(listOf("Salary"), income.value.items.map { it.description }); assertEquals(listOf("Cab"), expenses.value.items.map { it.description })
        assertTrue(income.value.fromCache || income.value.items.single().pendingSync)
    }

    @Test fun queuedIncomeSyncsToTheIncomeEndpointExactlyOnceAndReplacesTheLocalCopy() {
        monitor.setOnline(false)
        runBlocking { repo.create(req("October salary"), EntryType.Income) }
        monitor.setOnline(true)
        server.enqueue(json(row("srv1", "income", "salary"), 201))
        val result = runBlocking { processor.flush() }
        assertEquals(1, result.synced)
        val sent = server.takeRequest()
        assertEquals("POST", sent.method); assertEquals("/api/v1/income", sent.path); assertEquals(1, server.requestCount)
        assertTrue(runBlocking { outboxDao.all() }.isEmpty())
        assertNull(dao.map["local_c1"]); assertEquals("income", dao.map["srv1"]!!.type)
    }
}
