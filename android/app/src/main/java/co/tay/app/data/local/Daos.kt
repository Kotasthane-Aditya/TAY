package co.tay.app.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface TaskDao {
    @Query("SELECT * FROM tasks ORDER BY CASE WHEN dueAt IS NULL THEN 1 ELSE 0 END, dueAt ASC")
    fun observeAll(): Flow<List<TaskEntity>>

    @Query("SELECT * FROM tasks") suspend fun all(): List<TaskEntity>
    @Query("SELECT * FROM tasks WHERE id = :id") suspend fun get(id: String): TaskEntity?
    @Query("SELECT * FROM tasks WHERE pendingSync = 1") suspend fun pending(): List<TaskEntity>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsert(task: TaskEntity)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertAll(tasks: List<TaskEntity>)
    @Query("DELETE FROM tasks WHERE id = :id") suspend fun delete(id: String)
    @Query("DELETE FROM tasks") suspend fun clear()
}

@Dao
interface ExpenseDao {
    @Query("SELECT * FROM expenses ORDER BY spentOn DESC") suspend fun all(): List<ExpenseEntity>
    @Query("SELECT * FROM expenses WHERE type = :type ORDER BY spentOn DESC") suspend fun allOfType(type: String): List<ExpenseEntity>
    @Query("SELECT * FROM expenses WHERE id = :id") suspend fun get(id: String): ExpenseEntity?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsert(expense: ExpenseEntity)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsertAll(expenses: List<ExpenseEntity>)
    @Query("DELETE FROM expenses WHERE id = :id") suspend fun delete(id: String)
    @Query("DELETE FROM expenses") suspend fun clear()
}

@Dao
interface OutboxDao {
    @Query("SELECT * FROM outbox ORDER BY seq ASC") fun observeAll(): Flow<List<OutboxEntity>>
    @Query("SELECT * FROM outbox ORDER BY seq ASC") suspend fun all(): List<OutboxEntity>
    @Query("SELECT * FROM outbox WHERE status IN ('queued','failed') ORDER BY seq ASC") suspend fun runnable(): List<OutboxEntity>
    @Query("SELECT * FROM outbox WHERE seq = :seq") suspend fun get(seq: Long): OutboxEntity?
    @Query("SELECT COUNT(*) FROM outbox WHERE status IN ('queued','syncing','failed')") fun observePendingCount(): Flow<Int>
    @Insert suspend fun insert(item: OutboxEntity): Long
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun update(item: OutboxEntity)
    @Query("DELETE FROM outbox WHERE seq = :seq") suspend fun delete(seq: Long)
    @Query("UPDATE outbox SET status = 'queued' WHERE status = 'syncing'") suspend fun resetStuck()
    @Query("DELETE FROM outbox") suspend fun clear()
}

@Dao
interface DraftDao {
    @Query("SELECT * FROM drafts ORDER BY createdAt DESC") fun observeAll(): Flow<List<DraftEntity>>
    @Query("SELECT * FROM drafts WHERE status = :status") suspend fun byStatus(status: String): List<DraftEntity>
    @Query("SELECT * FROM drafts WHERE id = :id") suspend fun get(id: String): DraftEntity?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun upsert(draft: DraftEntity)
    @Query("DELETE FROM drafts WHERE id = :id") suspend fun delete(id: String)
    @Query("DELETE FROM drafts") suspend fun clear()
}

@Dao
interface KvDao {
    @Query("SELECT value FROM kv WHERE `key` = :key") suspend fun get(key: String): String?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun put(entry: KvEntity)
    @Query("DELETE FROM kv WHERE `key` = :key") suspend fun delete(key: String)
    @Query("DELETE FROM kv") suspend fun clear()
}
