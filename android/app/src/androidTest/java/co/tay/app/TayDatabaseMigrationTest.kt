package co.tay.app

import androidx.room.testing.MigrationTestHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import co.tay.app.data.local.TayDatabase
import co.tay.app.data.local.TayMigrations
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Upgrading a v1 database must keep every cached row and, above all, the offline outbox. */
@RunWith(AndroidJUnit4::class)
class TayDatabaseMigrationTest {
    @get:Rule val helper = MigrationTestHelper(InstrumentationRegistry.getInstrumentation(), TayDatabase::class.java, emptyList(), FrameworkSQLiteOpenHelperFactory())

    @Test fun migrate1To2KeepsOutboxAndMarksExistingExpensesAsExpenses() {
        helper.createDatabase(DB, 1).apply {
            execSQL("INSERT INTO expenses (id, json, spentOn, userId, pendingSync) VALUES ('e1', '{}', '2026-11-01', 'u1', 0), ('local_c1', '{}', '2026-11-02', 'u1', 1)")
            execSQL("INSERT INTO outbox (opId, payload, label, createdAt, attempts, status) VALUES ('op1', '{\"type\":\"expense.create\"}', 'Expense: Tea', '2026-11-02T00:00:00Z', 2, 'queued')")
            close()
        }

        val db = helper.runMigrationsAndValidate(DB, 2, true, *TayMigrations.ALL)

        db.query("SELECT id, type, pendingSync FROM expenses ORDER BY id").use { c ->
            assertEquals(2, c.count)
            while (c.moveToNext()) assertEquals("expense", c.getString(1))
        }
        db.query("SELECT opId, payload, label, attempts, status FROM outbox").use { c ->
            assertEquals(1, c.count); c.moveToFirst()
            assertEquals("op1", c.getString(0)); assertEquals("Expense: Tea", c.getString(2)); assertEquals(2, c.getInt(3)); assertEquals("queued", c.getString(4))
        }
        db.execSQL("INSERT INTO expenses (id, json, spentOn, userId, pendingSync, type) VALUES ('i1', '{}', '2026-11-03', 'u1', 0, 'income')")
        db.query("SELECT COUNT(*) FROM expenses WHERE type = 'income'").use { c -> c.moveToFirst(); assertEquals(1, c.getInt(0)) }
    }

    private companion object { const val DB = "migration-test.db" }
}
