package co.tay.app.testutil

import co.tay.app.core.common.AppClock
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.security.TokenStore
import co.tay.app.core.security.Tokens
import co.tay.app.data.local.*
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import java.time.Instant
import java.util.concurrent.atomic.AtomicReference

class FakeClock(var millis: Long = 1_700_000_000_000L) : AppClock {
    override fun now(): Instant = Instant.ofEpochMilli(millis)
}

class FakeTokenStore(initial: Tokens? = null) : TokenStore {
    private val ref = AtomicReference(initial)
    var profile: String? = null
    var saves = 0
    override fun current() = ref.get()
    override suspend fun load() {}
    override suspend fun save(tokens: Tokens) { ref.set(tokens); saves++ }
    override fun saveBlocking(tokens: Tokens) { ref.set(tokens); saves++ }
    override suspend fun clear() { ref.set(null) }
    override fun clearBlocking() { ref.set(null) }
    override suspend fun saveProfile(json: String) { profile = json }
    override suspend fun loadProfile() = profile
}

class FakeNetworkMonitor(online: Boolean = true) : NetworkMonitor {
    private val state = MutableStateFlow(online)
    private val sim = MutableStateFlow(false)
    override val isOnline: StateFlow<Boolean> get() = state
    override val simulatedOffline: StateFlow<Boolean> get() = sim
    override fun setSimulatedOffline(value: Boolean) { sim.value = value }
    override fun canAttemptRequests() = state.value && !sim.value
    fun setOnline(v: Boolean) { state.value = v }
}

class FakeOutboxDao : OutboxDao {
    private val rows = MutableStateFlow<List<OutboxEntity>>(emptyList())
    private var seq = 0L
    override fun observeAll(): Flow<List<OutboxEntity>> = rows
    override suspend fun all() = rows.value.sortedBy { it.seq }
    override suspend fun runnable() = all().filter { it.status == OutboxStatus.QUEUED || it.status == OutboxStatus.FAILED }
    override suspend fun get(seq: Long) = rows.value.firstOrNull { it.seq == seq }
    override fun observePendingCount(): Flow<Int> = rows.map { r -> r.count { it.status in listOf("queued", "syncing", "failed") } }
    override suspend fun insert(item: OutboxEntity): Long { val s = ++seq; rows.value = rows.value + item.copy(seq = s); return s }
    override suspend fun update(item: OutboxEntity) { rows.value = rows.value.map { if (it.seq == item.seq) item else it } }
    override suspend fun delete(seq: Long) { rows.value = rows.value.filterNot { it.seq == seq } }
    override suspend fun resetStuck() { rows.value = rows.value.map { if (it.status == OutboxStatus.SYNCING) it.copy(status = OutboxStatus.QUEUED) else it } }
    override suspend fun clear() { rows.value = emptyList() }
}

class FakeTaskDao : TaskDao {
    val map = linkedMapOf<String, TaskEntity>()
    override fun observeAll(): Flow<List<TaskEntity>> = MutableStateFlow(map.values.toList())
    override suspend fun all() = map.values.toList()
    override suspend fun get(id: String) = map[id]
    override suspend fun pending() = map.values.filter { it.pendingSync }
    override suspend fun upsert(task: TaskEntity) { map[task.id] = task }
    override suspend fun upsertAll(tasks: List<TaskEntity>) { tasks.forEach { map[it.id] = it } }
    override suspend fun delete(id: String) { map.remove(id) }
    override suspend fun clear() { map.clear() }
}

class FakeExpenseDao : ExpenseDao {
    val map = linkedMapOf<String, ExpenseEntity>()
    override suspend fun all() = map.values.toList()
    override suspend fun allOfType(type: String) = map.values.filter { it.type == type }
    override suspend fun get(id: String) = map[id]
    override suspend fun upsert(expense: ExpenseEntity) { map[expense.id] = expense }
    override suspend fun upsertAll(expenses: List<ExpenseEntity>) { expenses.forEach { map[it.id] = it } }
    override suspend fun delete(id: String) { map.remove(id) }
    override suspend fun clear() { map.clear() }
}

class FakeDraftDao : DraftDao {
    val map = linkedMapOf<String, DraftEntity>()
    override fun observeAll(): Flow<List<DraftEntity>> = MutableStateFlow(map.values.toList())
    override suspend fun byStatus(status: String) = map.values.filter { it.status == status }
    override suspend fun get(id: String) = map[id]
    override suspend fun upsert(draft: DraftEntity) { map[draft.id] = draft }
    override suspend fun delete(id: String) { map.remove(id) }
    override suspend fun clear() { map.clear() }
}

class FakeKvDao : KvDao {
    val map = linkedMapOf<String, String>()
    override suspend fun get(key: String) = map[key]
    override suspend fun put(entry: KvEntity) { map[entry.key] = entry.value }
    override suspend fun delete(key: String) { map.remove(key) }
    override suspend fun clear() { map.clear() }
}
