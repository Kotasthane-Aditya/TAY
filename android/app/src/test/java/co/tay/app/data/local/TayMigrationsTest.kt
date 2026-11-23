package co.tay.app.data.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * JVM guard for the Room migration policy (no SQLite on the JVM here): the exported schemas must exist and the
 * migration must be exactly the difference between them. The real upgrade of a database with queued outbox rows runs in
 * the instrumented `TayDatabaseMigrationTest`.
 */
class TayMigrationsTest {
    private fun schema(version: Int): String {
        val dir = listOf("schemas", "app/schemas").map { File(it, "co.tay.app.data.local.TayDatabase") }.firstOrNull { it.isDirectory }
            ?: error("schemas directory not found from ${File(".").absolutePath}")
        return File(dir, "$version.json").readText()
    }

    private fun createSql(schemaJson: String, table: String): String {
        val m = Regex("\"tableName\": \"$table\",\\s*\"createSql\": \"((?:[^\"\\\\]|\\\\.)*)\"").find(schemaJson) ?: error("no $table in schema")
        return m.groupValues[1].replace("\\`", "`")
    }

    @Test fun `the database is at version 2 with a migration chain from 1`() {
        assertTrue(schema(2).contains("\"version\": 2")); assertTrue(schema(1).contains("\"version\": 1"))
        assertEquals(listOf(1 to 2), TayMigrations.ALL.map { it.startVersion to it.endVersion })
    }

    @Test fun `version 2 only adds the expense type column and leaves the outbox, drafts and tasks tables untouched`() {
        val v1 = schema(1); val v2 = schema(2)
        for (table in listOf("tasks", "outbox", "drafts", "kv")) assertEquals(table, createSql(v1, table), createSql(v2, table))
        assertEquals(
            createSql(v1, "expenses").replace("`pendingSync` INTEGER NOT NULL, PRIMARY KEY", "`pendingSync` INTEGER NOT NULL, `type` TEXT NOT NULL DEFAULT 'expense', PRIMARY KEY"),
            createSql(v2, "expenses"),
        )
    }

    @Test fun `the migration is a non destructive ALTER that defaults old rows to expense`() {
        val sql = TayMigrations.ADD_EXPENSE_TYPE_SQL
        assertTrue(sql.startsWith("ALTER TABLE `expenses` ADD COLUMN `type`")); assertTrue(sql.contains("DEFAULT 'expense'"))
        assertFalse(sql.contains("DROP", ignoreCase = true)); assertFalse(sql.contains("DELETE", ignoreCase = true))
    }
}
