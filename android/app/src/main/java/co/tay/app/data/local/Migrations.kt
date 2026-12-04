package co.tay.app.data.local

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/**
 * Explicit, non-destructive Room migrations (see the policy on [TayDatabase]). `outbox` and `drafts` hold unsynchronised
 * user data, so there is deliberately no `fallbackToDestructiveMigration()` anywhere.
 */
object TayMigrations {
    /** 1 -> 2: Accounts income. Every cached row from before is an expense, which is exactly the column default. */
    const val ADD_EXPENSE_TYPE_SQL = "ALTER TABLE `expenses` ADD COLUMN `type` TEXT NOT NULL DEFAULT 'expense'"

    val MIGRATION_1_2: Migration = object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL(ADD_EXPENSE_TYPE_SQL)
        }
    }

    val ALL: Array<Migration> = arrayOf(MIGRATION_1_2)
}
