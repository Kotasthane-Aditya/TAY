package co.tay.app.data.repository

import co.tay.app.core.common.AppResult
import co.tay.app.core.network.OfflineException
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.LocalKv
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxProcessor
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.data.local.toEntity
import co.tay.app.data.local.toExpense
import co.tay.app.data.remote.api.ExpenseApi
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ExpenseQuery
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Ownership
import co.tay.app.feature.expenses.ExpenseForm
import co.tay.app.feature.expenses.ExpenseFilters
import co.tay.app.feature.expenses.ExpensesUiState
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
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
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

/** Wire formats, defaults and the offline cache for personal / organizational entries. Old servers and old installs keep working. */
class OwnershipModelTest {
    private fun decodeExpense(json: String) = TayJson.decodeFromString<Expense>(json)

    @Test fun `wire values and workspace defaults`() {
        assertEquals(Ownership.Personal, Ownership.fromWire("personal")); assertEquals(Ownership.Organizational, Ownership.fromWire("ORGANIZATIONAL"))
        assertNull(Ownership.fromWire("family")); assertNull(Ownership.fromWire(null)); assertNull(Ownership.fromWire(""))
        assertEquals(Ownership.Organizational, Ownership.defaultFor(AccountType.Business))
        assertEquals(Ownership.Personal, Ownership.defaultFor(AccountType.Individual))
        assertEquals(Ownership.Personal, Ownership.defaultFor(null))
    }

    @Test fun `an entry without ownership counts as the account types default`() {
        val e = Expense(id = "e1")
        assertNull(e.ownership)
        assertEquals(Ownership.Organizational, e.ownershipFor(AccountType.Business))
        assertEquals(Ownership.Personal, e.ownershipFor(AccountType.Individual))
        assertEquals(Ownership.Personal, e.copy(ownership = Ownership.Personal).ownershipFor(AccountType.Business)) // what the server said wins
    }

    @Test fun `rows from an older server or an older cache decode with no ownership`() {
        val old = decodeExpense("""{"id":"e1","userId":"u1","amount":10,"category":"food","description":"d","spentOn":"2026-11-10"}""")
        assertNull(old.ownership); assertEquals(EntryType.Expense, old.type)
        assertEquals(Ownership.Organizational, decodeExpense("""{"id":"e1","ownership":"organizational"}""").ownership)
    }

    @Test fun `an unknown or null ownership reads as not given instead of failing`() {
        assertNull(decodeExpense("""{"id":"e1","ownership":"family"}""").ownership)
        assertNull(decodeExpense("""{"id":"e1","ownership":null}""").ownership)
    }

    @Test fun `ownership survives the offline cache round trip`() {
        val e = Expense(id = "e1", ownership = Ownership.Organizational, userId = "u1", spentOn = "2026-11-10", type = EntryType.Income)
        val back = e.toEntity(TayJson).toExpense(TayJson)!!
        assertEquals(Ownership.Organizational, back.ownership); assertEquals(EntryType.Income, back.type)
    }

    @Test fun `extraction candidates read type and ownership leniently`() {
        val r = TayJson.decodeFromString<ExtractResponse>(
            """{"expenses":[{"candidateId":"a","type":"income","ownership":"organizational"},{"candidateId":"b"},{"candidateId":"c","type":"refund","ownership":"weird"},{"candidateId":"d","type":null,"ownership":null}]}""",
        )
        assertEquals(listOf(EntryType.Income, EntryType.Expense, EntryType.Expense, EntryType.Expense), r.expenses.map { it.type })
        assertEquals(listOf(Ownership.Organizational, null, null, null), r.expenses.map { it.ownership })
    }

    @Test fun `an extraction with no expenses key still parses`() {
        assertTrue(TayJson.decodeFromString<ExtractResponse>("""{"candidates":[]}""").expenses.isEmpty())
    }

    @Test fun `the create request sends ownership only when it is set`() {
        val base = CreateExpenseRequest(clientId = "c1", amount = 5.0, category = ExpenseCategory.Food, description = "d", spentOn = "2026-11-10")
        assertFalse("ownership" in TayJson.encodeToString(base).let { TayJson.parseToJsonElement(it).jsonObject })
        val sent = TayJson.parseToJsonElement(TayJson.encodeToString(base.copy(ownership = Ownership.Organizational))).jsonObject
        assertEquals("organizational", (sent["ownership"] as JsonPrimitive).content)
    }

    @Test fun `a queued create from before ownership existed still decodes`() {
        val old = TayJson.decodeFromString<CreateExpenseRequest>("""{"clientId":"c1","amount":5.0,"category":"food","description":"d","spentOn":"2026-11-10"}""")
        assertNull(old.ownership)
    }

    // ---------------------------------------------------------------- the add / edit form

    @Test fun `a new entry starts as the account types default and sends it`() {
        val personal = ExpenseForm.forNew("INR", "Lunch", EntryType.Expense, Ownership.Personal).copy(amount = "50", spentOn = java.time.LocalDate.of(2026, 11, 10))
        assertEquals(Ownership.Personal, personal.toCreateRequest().ownership)
        val org = ExpenseForm.forNew("INR", "Lunch", EntryType.Income, Ownership.Organizational).copy(amount = "50", spentOn = java.time.LocalDate.of(2026, 11, 10))
        assertEquals(Ownership.Organizational, org.toCreateRequest().ownership)
        // either can be picked on any account
        assertEquals(Ownership.Organizational, personal.copy(ownership = Ownership.Organizational).toCreateRequest().ownership)
    }

    @Test fun `editing shows the entry's ownership or the default for entries without one, and patches only a real change`() {
        val withOwner = Expense(id = "e1", ownership = Ownership.Personal, amount = 5.0, description = "d", spentOn = "2026-11-10")
        assertEquals(Ownership.Personal, ExpenseForm.forEdit(withOwner, AccountType.Business).ownership)
        assertTrue(ExpenseForm.forEdit(withOwner, AccountType.Business).toPatch().isEmpty())
        val changed = ExpenseForm.forEdit(withOwner, AccountType.Business).copy(ownership = Ownership.Organizational).toPatch()
        assertEquals(setOf("ownership"), changed.keys); assertEquals("organizational", (changed["ownership"] as JsonPrimitive).content)

        val legacy = withOwner.copy(ownership = null)
        assertEquals(Ownership.Organizational, ExpenseForm.forEdit(legacy, AccountType.Business).ownership)
        assertEquals(Ownership.Personal, ExpenseForm.forEdit(legacy, AccountType.Individual).ownership)
        assertTrue(ExpenseForm.forEdit(legacy, AccountType.Business).toPatch().isEmpty()) // untouched legacy rows are not rewritten
    }

    // ---------------------------------------------------------------- the Accounts screen state

    @Test fun `the ownership filter exists in the my views only and counts as a filter`() {
        assertTrue(ExpensesUiState(filters = ExpenseFilters(view = co.tay.app.feature.expenses.AccountsView.MyExpenses)).showOwnershipFilter)
        assertTrue(ExpensesUiState(filters = ExpenseFilters(view = co.tay.app.feature.expenses.AccountsView.MyIncome)).showOwnershipFilter)
        val team = ExpensesUiState(filters = ExpenseFilters(view = co.tay.app.feature.expenses.AccountsView.TeamExpenses), canTeam = true)
        assertFalse(team.showOwnershipFilter)
        assertFalse(ExpenseFilters().hasFilters)
        assertTrue(ExpenseFilters(ownership = Ownership.Personal).hasFilters)
    }

    @Test fun `a new entry from the accounts page defaults by account type`() {
        assertEquals(Ownership.Organizational, ExpensesUiState(accountType = AccountType.Business).defaultOwnership)
        assertEquals(Ownership.Personal, ExpensesUiState(accountType = AccountType.Individual).defaultOwnership)
        assertEquals(Ownership.Personal, ExpensesUiState().defaultOwnership)
    }

    // ---------------------------------------------------------------- the local filter (offline cache and pending entries)

    @Test fun `the local filter matches the server including the account type default`() {
        val list = listOf(
            Expense(id = "p", ownership = Ownership.Personal, spentOn = "2026-11-10"),
            Expense(id = "o", ownership = Ownership.Organizational, spentOn = "2026-11-10"),
            Expense(id = "legacy", ownership = null, spentOn = "2026-11-10"),
        )
        fun ids(o: Ownership?, type: AccountType) = filterExpensesLocally(list, ExpenseQuery(ownership = o), type).map { it.id }.toSet()
        assertEquals(setOf("p", "o", "legacy"), ids(null, AccountType.Business))
        assertEquals(setOf("p"), ids(Ownership.Personal, AccountType.Business))
        assertEquals(setOf("o", "legacy"), ids(Ownership.Organizational, AccountType.Business))
        assertEquals(setOf("p", "legacy"), ids(Ownership.Personal, AccountType.Individual))
        assertEquals(setOf("o"), ids(Ownership.Organizational, AccountType.Individual))
    }
}

/** The ownership query parameter and the create body through the real Retrofit interface. */
class OwnershipRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: ExpenseRepositoryImpl
    private val dao = FakeExpenseDao()
    private val monitor = FakeNetworkMonitor(true)
    private lateinit var processor: OutboxProcessor

    @Before fun setUp() = setUpAs(business = false)

    private fun setUpAs(business: Boolean) {
        server = MockWebServer(); server.start()
        val retrofit = Retrofit.Builder().baseUrl(server.url("/api/v1/")).client(OkHttpClient.Builder().addInterceptor { chain -> if (!monitor.canAttemptRequests()) throw OfflineException() else chain.proceed(chain.request()) }.build())
            .addConverterFactory(TayJson.asConverterFactory("application/json; charset=UTF-8".toMediaType())).build()
        val api = retrofit.create(ExpenseApi::class.java)
        processor = OutboxProcessor(FakeOutboxDao(), FakeTaskDao(), dao, FakeDraftDao(), LocalKv(FakeKvDao(), TayJson), mockk(), api, mockk(), mockk(), monitor, TayJson, FakeClock())
        val session = mockk<SessionManager>()
        every { session.currentUser } returns user("u1", business = business)
        every { session.organizationFlow } returns MutableStateFlow<Organization?>(null)
        repo = ExpenseRepositoryImpl(api, dao, processor, mockk<SyncScheduler>(relaxed = true), session, monitor, TayJson, FakeClock())
    }

    @After fun tearDown() = server.shutdown()

    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    private fun row(id: String, ownership: String?) =
        """{"id":"$id","type":"expense","userId":"u1",${ownership?.let { "\"ownership\":\"$it\"," }.orEmpty()}"amount":100,"currency":"INR","category":"food","description":"d$id","spentOn":"2026-11-10","source":"form","createdAt":"2026-11-10T00:00:00Z"}"""

    @Test fun `my list sends the ownership filter and not when it is empty`() {
        server.enqueue(json("[${row("p1", "personal")}]")); server.enqueue(json("[]")); server.enqueue(json("[]")); server.enqueue(json("[]"))
        val r = runBlocking { repo.list(ExpenseQuery(scope = "mine", ownership = Ownership.Personal)) } as AppResult.Success
        assertEquals("/api/v1/expenses?scope=mine&ownership=personal", server.takeRequest().path)
        assertEquals(Ownership.Personal, r.value.items.single().ownership)
        runBlocking { repo.list(ExpenseQuery(type = EntryType.Income, scope = "mine", ownership = Ownership.Organizational)) }
        assertEquals("/api/v1/income?scope=mine&ownership=organizational", server.takeRequest().path)
        runBlocking { repo.list(ExpenseQuery(scope = "mine")) }
        assertEquals("/api/v1/expenses?scope=mine", server.takeRequest().path)
    }

    @Test fun `the team views never send an ownership filter`() {
        server.enqueue(json("[]")); server.enqueue(json("""{"currency":"INR","total":0,"count":0}"""))
        runBlocking { repo.list(ExpenseQuery(scope = "team", ownership = Ownership.Personal)) }
        assertEquals("/api/v1/expenses?scope=team", server.takeRequest().path)
        runBlocking { repo.summary(ExpenseQuery(scope = "team", ownership = Ownership.Personal)) }
        assertEquals("/api/v1/expenses/summary?scope=team", server.takeRequest().path)
    }

    @Test fun `the summary honours the filter on both prefixes`() {
        server.enqueue(json("""{"currency":"INR","total":0,"count":0}""")); server.enqueue(json("""{"currency":"INR","total":0,"count":0}"""))
        runBlocking { repo.summary(ExpenseQuery(scope = "mine", ownership = Ownership.Organizational)) }
        runBlocking { repo.summary(ExpenseQuery(type = EntryType.Income, scope = "mine", ownership = Ownership.Personal)) }
        assertEquals("/api/v1/expenses/summary?scope=mine&ownership=organizational", server.takeRequest().path)
        assertEquals("/api/v1/income/summary?scope=mine&ownership=personal", server.takeRequest().path)
    }

    @Test fun `an older server's rows without ownership come through and filter by the account type default offline`() {
        server.enqueue(json("[${row("e1", null)}]"))
        val online = runBlocking { repo.list(ExpenseQuery(scope = "mine")) } as AppResult.Success
        assertNull(online.value.items.single().ownership)
        monitor.setOnline(false)
        val mine = runBlocking { repo.list(ExpenseQuery(scope = "mine", ownership = Ownership.Personal)) } as AppResult.Success // individual account: legacy rows are personal
        assertTrue(mine.value.fromCache); assertEquals(listOf("e1"), mine.value.items.map { it.id })
        val org = runBlocking { repo.list(ExpenseQuery(scope = "mine", ownership = Ownership.Organizational)) } as AppResult.Success
        assertTrue(org.value.items.isEmpty())
    }

    @Test fun `create posts the ownership and an offline copy carries it`() {
        server.enqueue(json(row("e1", "organizational"), 201))
        val req = CreateExpenseRequest(clientId = "c1", amount = 5.0, category = ExpenseCategory.Food, description = "Lunch", spentOn = "2026-11-10", ownership = Ownership.Organizational)
        val created = runBlocking { repo.create(req) } as AppResult.Success
        val body = TayJson.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject
        assertEquals("organizational", (body["ownership"] as JsonPrimitive).content)
        assertEquals(Ownership.Organizational, created.value.data.ownership)

        monitor.setOnline(false)
        val queued = runBlocking { repo.create(req.copy(clientId = "c2", ownership = Ownership.Personal), EntryType.Income) } as AppResult.Success
        assertTrue(queued.value.queued); assertEquals(Ownership.Personal, queued.value.data.ownership)
        assertEquals(Ownership.Personal, dao.map["local_c2"]!!.toExpense(TayJson)!!.ownership)
        // the queued operation keeps the ownership for when it is sent
        val op = runBlocking { processor.items.first() }.single().op
        assertTrue(TayJson.encodeToString(co.tay.app.core.sync.OutboxOp.serializer(), op).contains("\"ownership\":\"personal\""))
    }

    @Test fun `a create without ownership sends none so an older server behaves as before`() {
        server.enqueue(json(row("e1", null), 201))
        runBlocking { repo.create(CreateExpenseRequest(clientId = "c1", amount = 5.0, category = ExpenseCategory.Food, description = "Lunch", spentOn = "2026-11-10")) }
        val body = TayJson.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject
        assertFalse("ownership" in body)
    }
}
