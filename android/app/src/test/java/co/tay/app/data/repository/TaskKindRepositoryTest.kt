package co.tay.app.data.repository

import co.tay.app.core.common.AppResult
import co.tay.app.core.network.OfflineException
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.sync.OutboxProcessor
import co.tay.app.core.sync.SyncScheduler
import co.tay.app.data.local.toEntity
import co.tay.app.data.remote.api.ExtensionApi
import co.tay.app.data.remote.api.TaskApi
import co.tay.app.data.remote.dto.TaskQuery
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.TaskKind
import co.tay.app.feature.tasks.logic.TaskFilterState
import co.tay.app.feature.tasks.task
import co.tay.app.feature.tasks.user
import co.tay.app.testutil.FakeClock
import co.tay.app.testutil.FakeNetworkMonitor
import co.tay.app.testutil.FakeTaskDao
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** The Individual / Organizational kind through the real Retrofit TaskApi (MockWebServer) and the Room fakes. */
class TaskKindRepositoryTest {
    private lateinit var server: MockWebServer
    private lateinit var repo: TaskRepositoryImpl
    private val dao = FakeTaskDao()
    private val monitor = FakeNetworkMonitor(true)
    private val me = "u1"

    @Before fun setUp() {
        server = MockWebServer(); server.start()
        val retrofit = Retrofit.Builder().baseUrl(server.url("/api/v1/"))
            .client(OkHttpClient.Builder().addInterceptor { chain -> if (!monitor.canAttemptRequests()) throw OfflineException() else chain.proceed(chain.request()) }.build())
            .addConverterFactory(TayJson.asConverterFactory("application/json; charset=UTF-8".toMediaType())).build()
        val session = mockk<SessionManager>()
        every { session.currentUser } returns user(me)
        val outbox = mockk<OutboxProcessor>(relaxed = true) { every { lastSyncAt } returns MutableStateFlow<Long?>(null) }
        repo = TaskRepositoryImpl(
            retrofit.create(TaskApi::class.java), mockk<ExtensionApi>(), dao, outbox, mockk<SyncScheduler>(relaxed = true), session, monitor, TayJson, FakeClock(),
            CoroutineScope(Dispatchers.Unconfined),
        )
    }

    @After fun tearDown() = server.shutdown()

    private fun page(vararg tasks: Task) = MockResponse().setResponseCode(200).setHeader("Content-Type", "application/json")
        .setBody("""{"items":${TayJson.encodeToString(kotlinx.serialization.builtins.ListSerializer(Task.serializer()), tasks.toList())},"page":1,"pageSize":30,"total":${tasks.size}}""")

    private val personal = task("p", createdBy = me, assignees = listOf(me))
    private val delegated = task("d", createdBy = me, assignees = listOf("bob"))
    private val assignedToMe = task("a", createdBy = "boss", assignees = listOf(me))

    private fun sentQuery(kind: TaskKind?, canViewAll: Boolean): String {
        server.enqueue(page())
        runBlocking { repo.list(TaskFilterState(kind = kind).toQuery(canViewAll = canViewAll)) }
        return server.takeRequest().path!!.substringAfter("?")
    }

    // ---- what is sent per role / kind

    @Test fun individualSendsKindIndividualAndLegacyScopeMine() {
        assertTrue(sentQuery(TaskKind.Individual, canViewAll = false).let { "kind=individual" in it && "scope=mine" in it })
        assertTrue(sentQuery(TaskKind.Individual, canViewAll = true).let { "kind=individual" in it && "scope=mine" in it })
    }

    @Test fun organizationalSendsAssignedForEmployeesAndOrgForViewAll() {
        sentQuery(TaskKind.Organizational, canViewAll = false).let { assertTrue(it, "kind=organizational" in it && "scope=mine" in it) }
        sentQuery(TaskKind.Organizational, canViewAll = true).let { assertTrue(it, "kind=organizational" in it && "scope=org" in it) }
    }

    @Test fun noKindSendsOnlyTheLegacyMineScope() {
        val q = sentQuery(null, canViewAll = false)
        assertFalse(q, "kind=" in q); assertTrue(q, "scope=mine" in q)
    }

    // ---- an older server ignores kind: the client applies the rule

    @Test fun individualListIsFilteredClientSideWhenTheServerIgnoredKind() {
        server.enqueue(page(personal, delegated, assignedToMe))
        val r = runBlocking { repo.list(TaskQuery(kind = "individual", scope = "mine")) } as AppResult.Success
        assertEquals(listOf("p"), r.value.items.map { it.id })
        assertEquals(1, r.value.total)
    }

    @Test fun organizationalListIsFilteredClientSideAndListAllToo() {
        server.enqueue(page(personal, delegated, assignedToMe))
        val r = runBlocking { repo.listAll(TaskQuery(kind = "organizational", scope = "mine")) } as AppResult.Success
        assertEquals(listOf("d", "a"), r.value.items.map { it.id })
        assertEquals(2, r.value.total)
    }

    @Test fun aServerThatKnowsKindIsAnIdempotentNoOp() {
        server.enqueue(page(delegated, assignedToMe))
        val r = runBlocking { repo.list(TaskQuery(kind = "organizational", scope = "org")) } as AppResult.Success
        assertEquals(listOf("d", "a"), r.value.items.map { it.id }); assertEquals(2, r.value.total)
    }

    @Test fun anAssignerWithoutViewAllStillSeesTheTasksTheyCreatedForOthers() {
        // Regression: the legacy scope used to be `assigned`, which an older server answers with ONLY tasks assigned to me,
        // so a person who assigned tasks to colleagues could not see them. `mine` (created by OR assigned to me) keeps them.
        sentQuery(TaskKind.Organizational, canViewAll = false).let { assertTrue(it, "scope=mine" in it && "scope=assigned" !in it) }
        server.enqueue(page(personal, delegated, assignedToMe)) // what an older server returns for scope=mine
        val r = runBlocking { repo.list(TaskQuery(kind = "organizational", scope = "mine")) } as AppResult.Success
        assertTrue("d" in r.value.items.map { it.id })
    }

    @Test fun withoutKindNothingIsFiltered() {
        server.enqueue(page(personal, delegated, assignedToMe))
        val r = runBlocking { repo.list(TaskQuery(scope = "mine")) } as AppResult.Success
        assertEquals(3, r.value.items.size)
    }

    // ---- offline: the same rule on the Room cache

    private fun cache(vararg tasks: Task) = tasks.forEach { dao.map[it.id] = it.toEntity(TayJson) }

    @Test fun offlineCacheUsesTheSameRulePerKind() {
        cache(personal, delegated, assignedToMe)
        monitor.setSimulatedOffline(true)
        val ind = runBlocking { repo.list(TaskQuery(kind = "individual", scope = "mine")) } as AppResult.Success
        val org = runBlocking { repo.list(TaskQuery(kind = "organizational", scope = "mine")) } as AppResult.Success
        assertTrue(ind.value.fromCache && org.value.fromCache)
        assertEquals(listOf("p"), ind.value.items.map { it.id })
        assertEquals(setOf("d", "a"), org.value.items.map { it.id }.toSet())
    }

    @Test fun offlineFilteringAlsoHonoursOtherFilters() {
        cache(task("a1", createdBy = "boss", assignees = listOf(me), title = "Budget review"), task("a2", createdBy = "boss", assignees = listOf(me), title = "Lunch"), personal)
        monitor.setSimulatedOffline(true)
        val r = runBlocking { repo.list(TaskQuery(kind = "organizational", scope = "mine", q = "budget")) } as AppResult.Success
        assertEquals(listOf("a1"), r.value.items.map { it.id })
    }

    @Test fun filterLocallyKeepsLegacyBehaviourWithoutKind() {
        val all = listOf(personal, delegated, assignedToMe, task("x", createdBy = "bob", assignees = listOf("bob")))
        assertEquals(setOf("p", "d", "a"), filterLocally(all, TaskQuery(scope = "mine"), me).map { it.id }.toSet())
        assertEquals(setOf("p", "a"), filterLocally(all, TaskQuery(scope = "assigned"), me).map { it.id }.toSet())
        assertEquals(4, filterLocally(all, TaskQuery(scope = "org"), me).size)
    }

    @Test fun filterLocallyKindReplacesScope() {
        val all = listOf(personal, delegated, assignedToMe, task("x", createdBy = "bob", assignees = listOf("bob")))
        assertEquals(listOf("p"), filterLocally(all, TaskQuery(kind = "individual", scope = "org"), me).map { it.id })
        assertEquals(setOf("d", "a", "x"), filterLocally(all, TaskQuery(kind = "organizational", scope = "mine"), me).map { it.id }.toSet())
    }
}
