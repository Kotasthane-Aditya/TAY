package co.tay.app.data.local

import androidx.room.Database
import androidx.room.RoomDatabase

/**
 * Local cache + offline outbox.
 *
 * Migration policy: schemas are exported to app/schemas. Because `outbox` and `drafts` hold *unsynchronised user data*,
 * the database must never be rebuilt destructively: every schema change ships an explicit `Migration`.
 */
@Database(
    entities = [TaskEntity::class, ExpenseEntity::class, OutboxEntity::class, DraftEntity::class, KvEntity::class],
    version = 1,
    exportSchema = true,
)
abstract class TayDatabase : RoomDatabase() {
    abstract fun taskDao(): TaskDao
    abstract fun expenseDao(): ExpenseDao
    abstract fun outboxDao(): OutboxDao
    abstract fun draftDao(): DraftDao
    abstract fun kvDao(): KvDao
}
