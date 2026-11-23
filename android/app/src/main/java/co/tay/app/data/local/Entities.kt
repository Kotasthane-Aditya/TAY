package co.tay.app.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** Cached task. The full Task is stored as JSON (one schema, shared with the network); indexed columns allow offline filtering. */
@Entity(tableName = "tasks", indices = [Index("dueAt"), Index("status"), Index("pendingSync")])
data class TaskEntity(
    @PrimaryKey val id: String,
    val json: String,
    val updatedAt: String,
    val dueAt: String?,
    val status: String,
    val pendingSync: Boolean,
)

@Entity(tableName = "expenses", indices = [Index("spentOn"), Index("userId")])
data class ExpenseEntity(
    @PrimaryKey val id: String,
    val json: String,
    val spentOn: String,
    val userId: String,
    val pendingSync: Boolean,
    /** `expense` | `income` (added in schema 2; rows from before it are expenses). */
    @ColumnInfo(defaultValue = "expense") val type: String = "expense",
)

/** A queued mutation waiting for connectivity. Processed FIFO by [co.tay.app.core.sync.OutboxProcessor]. */
@Entity(tableName = "outbox", indices = [Index("status")])
data class OutboxEntity(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val opId: String,
    /** JSON of [co.tay.app.core.sync.OutboxOp] (sealed, with a `type` discriminator). */
    val payload: String,
    val label: String,
    val createdAt: String,
    val attempts: Int = 0,
    /** queued | syncing | failed | conflict */
    val status: String = OutboxStatus.QUEUED,
    val lastError: String? = null,
    /** Server copy captured on 409 so the user can choose a side. */
    val serverCopyJson: String? = null,
)

object OutboxStatus {
    const val QUEUED = "queued"
    const val SYNCING = "syncing"
    const val FAILED = "failed"
    const val CONFLICT = "conflict"
}

/** A voice/text capture that still needs AI extraction or user confirmation. AI output is never saved without review. */
@Entity(tableName = "drafts", indices = [Index("status")])
data class DraftEntity(
    @PrimaryKey val id: String,
    /** voice | text */
    val source: String,
    val transcript: String,
    val language: String,
    val durationMs: Long = 0,
    val referenceTime: String,
    val timezone: String,
    val createdAt: String,
    /** awaiting_extraction | ready_for_review | failed */
    val status: String,
    val extractionJson: String? = null,
    val error: String? = null,
)

object DraftStatus {
    const val AWAITING = "awaiting_extraction"
    const val READY = "ready_for_review"
    const val FAILED = "failed"
}

@Entity(tableName = "kv")
data class KvEntity(@PrimaryKey val key: String, val value: String)
