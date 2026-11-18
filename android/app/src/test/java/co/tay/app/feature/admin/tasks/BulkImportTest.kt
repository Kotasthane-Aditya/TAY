package co.tay.app.feature.admin.tasks

import co.tay.app.core.export.XlsxSheet
import co.tay.app.core.export.XlsxWriter
import co.tay.app.domain.model.Category
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.time.LocalDate

class BulkImportTest {
    private fun csv(text: String, name: String = "tasks.csv") = BulkImport.parse(name, text.length.toLong()) { ByteArrayInputStream(text.toByteArray()) }
    private fun csvBytes(bytes: ByteArray, name: String = "tasks.csv") = BulkImport.parse(name, bytes.size.toLong()) { ByteArrayInputStream(bytes) }
    private fun fails(block: () -> Unit): String = try { block(); fail("expected failure"); "" } catch (e: BulkFileException) { e.message.orEmpty() }

    @Test fun `web aliases map to the right fields`() {
        val m = BulkImport.autoMap(listOf("Task Name", "Details", "Dept", "Urgency", "Deadline", "Assigned To", "Labels"))
        assertEquals(0, m[BulkField.Title]); assertEquals(1, m[BulkField.Description]); assertEquals(2, m[BulkField.Category])
        assertEquals(3, m[BulkField.Priority]); assertEquals(4, m[BulkField.DueDate]); assertEquals(5, m[BulkField.AssigneeEmails]); assertEquals(6, m[BulkField.Tags])
    }

    @Test fun `normalisation ignores case underscores dashes and dots`() {
        val m = BulkImport.autoMap(listOf("TITLE", "due_date", "Assignee-Emails", "category.prefix"))
        assertEquals(0, m[BulkField.Title]); assertEquals(1, m[BulkField.DueDate]); assertEquals(2, m[BulkField.AssigneeEmails]); assertEquals(3, m[BulkField.Category])
        assertEquals(-1, m[BulkField.Tags])
    }

    @Test fun `a column is only used once and earlier aliases win`() {
        // "name" and "title" are both title aliases: the exact "title" alias has priority; "name" stays unmapped
        val m = BulkImport.autoMap(listOf("name", "title"))
        assertEquals(1, m[BulkField.Title])
        // "date" is a due-date alias but "due" is listed earlier and wins
        assertEquals(1, BulkImport.autoMap(listOf("date", "due"))[BulkField.DueDate])
    }

    @Test fun `mapping panel opens for missing title or unknown headers`() {
        val ok = listOf("Title", "Priority")
        assertFalse(BulkImport.needsMapping(ok, BulkImport.autoMap(ok)))
        val unknown = listOf("Title", "Cost centre")
        assertTrue(BulkImport.needsMapping(unknown, BulkImport.autoMap(unknown)))
        val none = listOf("What", "Who")
        assertTrue(BulkImport.needsMapping(none, BulkImport.autoMap(none)))
    }

    @Test fun `csv rows become requests with trimmed values blank as null and file row numbers`() {
        val sheet = csv("Title,Description,Category,Priority,Due Date,Assignee Emails,Tags\n\n  Write plan ,,HR,high,2026-12-01,a@x.test; b@x.test,\"q4, audit\"\nSecond,Some text,,,,,\n")
        val drafts = BulkImport.drafts(sheet, BulkImport.autoMap(sheet.headers))
        assertEquals(listOf(3, 4), drafts.map { it.rowNumber })
        val r = BulkImport.toRequest(drafts[0])
        assertEquals("Write plan", r.title); assertNull(r.description); assertEquals("HR", r.category); assertEquals("high", r.priority)
        assertEquals("2026-12-01", r.dueDate); assertEquals("a@x.test; b@x.test", r.assigneeEmails); assertEquals("q4, audit", r.tags)
        val r2 = BulkImport.toRequest(drafts[1])
        assertEquals("Some text", r2.description); assertNull(r2.category); assertNull(r2.tags)
    }

    @Test fun `unmapped columns produce empty values`() {
        val sheet = csv("Title,Notes\nA,hello\n")
        val mapping = BulkImport.autoMap(sheet.headers) + (BulkField.Description to -1)
        assertNull(BulkImport.toRequest(BulkImport.drafts(sheet, mapping)[0]).description)
    }

    @Test fun `semicolon delimited csv and bom are handled`() {
        val sheet = csv("﻿Title;Priority;Tags\nA;High;x,y\n")
        assertEquals(listOf("Title", "Priority", "Tags"), sheet.headers)
        assertEquals("x,y", sheet.rows[0].cells[2])
        assertEquals(';', BulkImport.sniffDelimiter("Title;Priority;Tags"))
        assertEquals(',', BulkImport.sniffDelimiter("\"a;b\",c,d"))
        assertEquals('\t', BulkImport.sniffDelimiter("a\tb\tc"))
    }

    @Test fun `legacy windows 1252 csv falls back from utf8`() {
        val bytes = "Title\nCafé meeting\n".toByteArray(charset("windows-1252"))
        assertEquals("Café meeting", csvBytes(bytes).rows[0].cells[0])
    }

    @Test fun `xlsx is read from the Tasks sheet with dates as iso text`() {
        val out = ByteArrayOutputStream().also {
            XlsxWriter.write(it, listOf(
                XlsxSheet("Instructions", listOf(listOf("Column", "How"))),
                XlsxSheet("Tasks", listOf(listOf("Title", "Due Date", "Priority"), listOf("Plan", LocalDate.of(2026, 12, 1), "Low"), listOf(null, null, null), listOf("Ship", LocalDate.of(2026, 12, 2), "High"))),
            ))
        }.toByteArray()
        val sheet = BulkImport.parse("tasks.xlsx", out.size.toLong()) { ByteArrayInputStream(out) }
        assertEquals(listOf("Title", "Due Date", "Priority"), sheet.headers)
        assertEquals(listOf(2, 4), sheet.rows.map { it.number })
        assertEquals("2026-12-01", sheet.rows[0].cells[1])
    }

    @Test fun `xlsx content is detected even without an extension match`() {
        val out = ByteArrayOutputStream().also { XlsxWriter.write(it, listOf(XlsxSheet("S", listOf(listOf("Title"), listOf("A"))))) }.toByteArray()
        assertEquals("A", BulkImport.parse("download", out.size.toLong()) { ByteArrayInputStream(out) }.rows[0].cells[0])
    }

    @Test fun `empty header only and oversized files give clear errors`() {
        assertEquals("The file is empty.", fails { csv("\n\n") })
        assertEquals("No data rows found under the header row.", fails { csv("Title\n") })
        val tooMany = "Title\n" + (1..1001).joinToString("\n") { "t$it" }
        assertTrue(fails { csv(tooMany) }.contains("1000"))
        assertEquals(1000, csv("Title\n" + (1..1000).joinToString("\n") { "t$it" }).rows.size)
        assertTrue(fails { BulkImport.parse("big.csv", BulkImport.MAX_BYTES + 1) { ByteArrayInputStream(ByteArray(0)) } }.startsWith("File is"))
        assertTrue(fails { csv("x", "notes.pdf") }.contains(".csv or .xlsx"))
        assertTrue(fails { csvBytes(byteArrayOf(0xD0.toByte(), 0xCF.toByte(), 0x11, 0xE0.toByte()), "old.xls") }.contains(".xls"))
        assertTrue(fails { csvBytes(ByteArray(0), "broken.xlsx") }.isNotEmpty())
    }

    @Test fun `unknown size streams are still capped`() {
        val huge = ("Title\n" + ("a".repeat(900_000) + "\n").repeat(7)).toByteArray()
        assertTrue(fails { BulkImport.parse("x.csv", -1) { ByteArrayInputStream(huge) } }.contains("larger"))
    }

    @Test fun `template rows use real category prefixes and the web columns`() {
        val cats = listOf(Category("1", name = "People", prefix = "PPL"), Category("2", name = "Money", prefix = "MNY", active = true), Category("3", name = "Old", prefix = "OLD", active = false))
        val rows = BulkImport.templateRows(cats, LocalDate.of(2026, 11, 17))
        assertEquals(listOf("Title", "Description", "Category", "Priority", "Due Date", "Assignee Emails", "Tags"), rows[0])
        assertEquals("PPL", rows[1][2]); assertEquals("MNY", rows[2][2])
        assertEquals("2026-11-24", rows[1][4]); assertEquals("2026-11-27", rows[2][4])
        assertEquals("HR", BulkImport.templateRows(emptyList(), LocalDate.of(2026, 1, 1))[1][2])
        assertEquals(listOf("Tasks", "Instructions"), BulkImport.templateSheets(cats, LocalDate.of(2026, 1, 1)).map { it.name })
        // the generated template round-trips through the importer
        val csvText = co.tay.app.core.export.CsvWriter.toString(rows)
        val parsed = csv(csvText)
        assertEquals("Prepare onboarding kit for new joiners", BulkImport.drafts(parsed, BulkImport.autoMap(parsed.headers))[0][BulkField.Title])
    }

    @Test fun `error report lists only failed rows`() {
        val drafts = listOf(BulkDraft(2, mapOf(BulkField.Title to "A")), BulkDraft(3, mapOf(BulkField.Title to "B")))
        val rows = BulkImport.errorReportRows(drafts, mapOf(3 to listOf("Unknown category", "Invalid due date")))
        assertEquals(2, rows.size)
        assertEquals(listOf<Any?>(3, "B", "Unknown category; Invalid due date"), rows[1])
    }
}
