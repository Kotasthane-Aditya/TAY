package co.tay.app.core.sync

import co.tay.app.core.network.TayJson
import co.tay.app.core.session.LocalKv
import co.tay.app.core.utilities.patch
import co.tay.app.data.local.OutboxStatus
import co.tay.app.data.remote.api.AiApi
import co.tay.app.data.remote.api.ExpenseApi
import co.tay.app.data.remote.api.ExtensionApi
import co.tay.app.data.remote.api.TaskApi
import co.tay.app.data.remote.dto.CompleteTaskRequest
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.TaskDetailResponse
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Task
import co.tay.app.testutil.*
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException

class OutboxProcessorTest {
    private val outbox = FakeOutboxDao()
    private val tasks = FakeTaskDao()
    private val expenses = FakeExpenseDao()
    private val drafts = FakeDraftDao()
    private val kv = LocalKv(FakeKvDao(), TayJson)
    private val taskApi = mockk<TaskApi>()
    private val expenseApi = mockk<ExpenseApi>()
    private val extensionApi = mockk<ExtensionApi>()
    private val aiApi = mockk<AiApi>()
    private val monitor = FakeNetworkMonitor(true)
    private lateinit var processor: OutboxProcessor

    @Before fun setUp() {
        processor = OutboxProcessor(outbox, tasks, expenses, drafts, kv, taskApi, expenseApi, extensionApi, aiApi, monitor, TayJson, FakeClock())
    }

    private fun task(id: String, version: Int, title: String = "T") = Task(id = id, title = title, version = version)
    private fun conflict(copy: Task): HttpException = HttpException(
        Response.error<Any>(
            409,
            """{"error":{"code":"VERSION_CONFLICT","message":"changed on the server","current":${TayJson.encodeToString(Task.serializer(), copy)}}}""".toResponseBody("application/json".toMediaType()),
        ),
    )

    @Test fun `offline create then edit then complete are replayed in order with remapped id and live version`() = runTest {
        val create = CreateTaskRequest(clientId = "c1", title = "Write report")
        processor.enqueue(OutboxOp.TaskCreate(create), "Create")
        processor.enqueue(OutboxOp.TaskUpdate("local_c1", patch { set("title", "Write the report"); set("version", 0) }), "Update")
        processor.enqueue(OutboxOp.TaskComplete("local_c1", CompleteTaskRequest(version = 0, note = "done")), "Complete")

        coEvery { taskApi.create(create) } returns task("srv1", 1)
        coEvery { taskApi.get("srv1") } returns TaskDetailResponse(task("srv1", 1))
        val updateBody = slot<JsonObject>()
        coEvery { taskApi.update("srv1", capture(updateBody)) } returns task("srv1", 2)
        val completeBody = slot<CompleteTaskRequest>()
        coEvery { taskApi.complete("srv1", capture(completeBody)) } returns task("srv1", 3)

        val result = processor.flush()

        assertEquals(3, result.synced)
        assertEquals(1, updateBody.captured["version"]!!.jsonPrimitive.int)
        assertEquals("the second op must use the version returned by the first, not 0", 2, completeBody.captured.version)
        assertTrue(outbox.all().isEmpty())
        assertEquals(null, tasks.map["local_c1"])
        assertNotNull(tasks.map["srv1"])
        coVerifyOrder { taskApi.create(create); taskApi.update("srv1", any()); taskApi.complete("srv1", any()) }
    }

    @Test fun `several offline edits of an existing task all rebase onto the latest version`() = runTest {
        // all three were queued against version 5 (offline edits never bump the cached version)
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "A"); set("version", 5) }), "1")
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "B"); set("version", 5) }), "2")
        processor.enqueue(OutboxOp.TaskComplete("t1", CompleteTaskRequest(version = 5)), "3")
        val sent = mutableListOf<Int>()
        coEvery { taskApi.update("t1", any()) } answers {
            val v = (secondArg<JsonObject>())["version"]!!.jsonPrimitive.int; sent += v; task("t1", v + 1)
        }
        coEvery { taskApi.complete("t1", any()) } answers { sent += secondArg<CompleteTaskRequest>().version; task("t1", 8) }

        val result = processor.flush()

        assertEquals(3, result.synced)
        assertEquals("5 → 6 → 7: no self-inflicted conflicts", listOf(5, 6, 7), sent)
    }

    @Test fun `a version conflict parks the op with the server copy and later ops still run`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "mine"); set("version", 1) }), "edit t1")
        processor.enqueue(OutboxOp.ExpenseCreate(CreateExpenseRequest(clientId = "e1", amount = 450.0, category = ExpenseCategory.Travel, description = "Cab", spentOn = "2026-11-17")), "expense")
        coEvery { taskApi.update("t1", any()) } throws conflict(task("t1", 4, "theirs"))
        coEvery { expenseApi.create(any()) } returns co.tay.app.domain.model.Expense(id = "x1", description = "Cab")

        val result = processor.flush()

        assertEquals(1, result.conflicts)
        assertEquals(1, result.synced)
        val parked = outbox.all().single()
        assertEquals(OutboxStatus.CONFLICT, parked.status)
        val item = processor.items.first().single()
        assertEquals(4, item.serverCopy!!.version)
        assertEquals("theirs", item.serverCopy!!.title)
    }

    @Test fun `keep mine rebases the parked edit onto the server version and retries it`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "mine"); set("version", 1) }), "edit")
        coEvery { taskApi.update("t1", any()) } throws conflict(task("t1", 4, "theirs"))
        processor.flush()
        val seq = outbox.all().single().seq

        val body = slot<JsonObject>()
        coEvery { taskApi.update("t1", capture(body)) } returns task("t1", 5, "mine")
        val result = processor.keepMine(seq)

        assertEquals(1, result.synced)
        assertEquals(4, body.captured["version"]!!.jsonPrimitive.int)
        assertTrue(outbox.all().isEmpty())
    }

    @Test fun `use server drops my edit and caches the server copy`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "mine"); set("version", 1) }), "edit")
        coEvery { taskApi.update("t1", any()) } throws conflict(task("t1", 4, "theirs"))
        processor.flush()
        processor.useServer(outbox.all().single().seq)

        assertTrue(outbox.all().isEmpty())
        assertTrue(tasks.map["t1"]!!.json.contains("theirs"))
    }

    @Test fun `a connectivity failure keeps the op queued and stops so FIFO order is preserved`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "A"); set("version", 1) }), "1")
        processor.enqueue(OutboxOp.TaskUpdate("t2", patch { set("title", "B"); set("version", 1) }), "2")
        coEvery { taskApi.update("t1", any()) } throws IOException("timeout")

        val result = processor.flush()

        assertTrue(result.retryLater)
        assertEquals(0, result.synced)
        assertEquals(listOf(OutboxStatus.QUEUED, OutboxStatus.QUEUED), outbox.all().map { it.status })
        coVerify(exactly = 0) { taskApi.update("t2", any()) }
    }

    @Test fun `a non retryable error marks only that op failed and continues`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "A"); set("version", 1) }), "1")
        processor.enqueue(OutboxOp.TaskUpdate("t2", patch { set("title", "B"); set("version", 1) }), "2")
        coEvery { taskApi.update("t1", any()) } throws HttpException(
            Response.error<Any>(422, """{"error":{"code":"VALIDATION_FAILED","message":"bad","fields":{"title":"Required"}}}""".toResponseBody("application/json".toMediaType())),
        )
        coEvery { taskApi.update("t2", any()) } returns task("t2", 2)

        val result = processor.flush()

        assertEquals(1, result.failed)
        assertEquals(1, result.synced)
        assertEquals(OutboxStatus.FAILED, outbox.all().single().status)
    }

    @Test fun `create is idempotent so the same clientId is always sent`() = runTest {
        val create = CreateTaskRequest(clientId = "c-fixed", title = "X")
        processor.enqueue(OutboxOp.TaskCreate(create), "Create")
        val sent = mutableListOf<String>()
        var calls = 0
        coEvery { taskApi.create(any()) } answers { sent += firstArg<CreateTaskRequest>().clientId; if (++calls == 1) throw IOException("lost response") else task("srv", 1) }

        processor.flush() // first attempt: response lost → stays queued
        assertEquals(OutboxStatus.QUEUED, outbox.all().single().status)
        processor.flush() // retry succeeds

        assertEquals(listOf("c-fixed", "c-fixed"), sent)
        assertTrue(outbox.all().isEmpty())
    }

    @Test fun `nothing runs while offline`() = runTest {
        processor.enqueue(OutboxOp.TaskUpdate("t1", patch { set("title", "A"); set("version", 1) }), "1")
        monitor.setOnline(false)
        val result = processor.flush()
        assertTrue(result.retryLater)
        coVerify(exactly = 0) { taskApi.update(any(), any()) }
        assertEquals(1, outbox.all().size)
    }

    @Test fun `discarding an offline create removes the optimistic copy`() = runTest {
        processor.enqueue(OutboxOp.TaskCreate(CreateTaskRequest(clientId = "c9", title = "X")), "Create")
        tasks.upsert(co.tay.app.data.local.TaskEntity("local_c9", "{}", "", null, "pending", true))
        processor.discard(outbox.all().single().seq)
        assertTrue(outbox.all().isEmpty())
        assertEquals(null, tasks.map["local_c9"])
    }

    // ---- Accounts income

    @Test fun `a queued income create goes to the income endpoint, never to expenses, and caches an income row`() = runTest {
        val body = CreateExpenseRequest(clientId = "i1", amount = 45000.0, category = ExpenseCategory.Salary, description = "Salary", spentOn = "2026-11-17")
        processor.enqueue(OutboxOp.IncomeCreate(body), "Income: Salary")
        coEvery { expenseApi.createIncome(any()) } returns co.tay.app.domain.model.Expense(id = "x2", type = co.tay.app.domain.model.EntryType.Income, description = "Salary")

        val result = processor.flush()

        assertEquals(1, result.synced)
        coVerify(exactly = 1) { expenseApi.createIncome(body) }
        coVerify(exactly = 0) { expenseApi.create(any()) }
        assertEquals("income", expenses.map["x2"]!!.type)
        assertTrue(outbox.all().isEmpty())
    }

    @Test fun `a failing income create is parked as failed, not retried against expenses`() = runTest {
        processor.enqueue(OutboxOp.IncomeCreate(CreateExpenseRequest(clientId = "i1", amount = 1.0, category = ExpenseCategory.Gift, description = "g", spentOn = "2026-11-17")), "Income: g")
        coEvery { expenseApi.createIncome(any()) } throws HttpException(Response.error<Any>(404, """{"error":{"code":"NOT_FOUND","message":"nope"}}""".toResponseBody("application/json".toMediaType())))

        val result = processor.flush()

        assertEquals(1, result.failed)
        coVerify(exactly = 0) { expenseApi.create(any()) }
        assertEquals(OutboxStatus.FAILED, outbox.all().single().status)
    }

    @Test fun `discarding a queued income removes its optimistic local row`() = runTest {
        val body = CreateExpenseRequest(clientId = "i1", amount = 5.0, category = ExpenseCategory.Salary, description = "s", spentOn = "2026-11-17")
        processor.enqueue(OutboxOp.IncomeCreate(body), "Income: s")
        expenses.upsert(co.tay.app.data.local.ExpenseEntity(id = "local_i1", json = "{}", spentOn = "2026-11-17", userId = "u1", pendingSync = true, type = "income"))

        processor.discard(outbox.all().single().seq)

        assertTrue(expenses.map.isEmpty()); assertTrue(outbox.all().isEmpty())
    }

    @Test fun `ops queued before income existed still decode as expense creates`() {
        val old = """{"type":"expense.create","body":{"clientId":"c9","amount":12.5,"category":"food","description":"Tea","spentOn":"2026-11-01","source":"form"}}"""
        val op = TayJson.decodeFromString<OutboxOp>(old)
        assertTrue(op is OutboxOp.ExpenseCreate)
        assertEquals(co.tay.app.domain.model.EntryType.Expense, op.entryTypeOrNull)
        assertEquals("c9", op.createBodyOrNull!!.clientId)
        val income = TayJson.encodeToString<OutboxOp>(OutboxOp.IncomeCreate(CreateExpenseRequest(clientId = "c8", amount = 1.0, category = ExpenseCategory.Salary, description = "s", spentOn = "2026-11-01")))
        assertTrue(income.contains("\"income.create\""))
        assertEquals(co.tay.app.domain.model.EntryType.Income, TayJson.decodeFromString<OutboxOp>(income).entryTypeOrNull)
        assertEquals(null, OutboxOp.TaskDelete("t").entryTypeOrNull)
    }
}
