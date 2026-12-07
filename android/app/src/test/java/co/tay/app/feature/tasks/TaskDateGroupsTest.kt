package co.tay.app.feature.tasks

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import co.tay.app.feature.tasks.logic.TaskDateGroups
import co.tay.app.feature.tasks.logic.TaskDateGroups.Header
import co.tay.app.feature.tasks.logic.TaskDateGroups.Item
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

/** The chat-style (WhatsApp-like) day grouping of the Tasks list. 26 Nov 2026 is a Thursday. */
class TaskDateGroupsTest {
    private val today = LocalDate.of(2026, 11, 26)

    private fun at(dayOffset: Int, hour: Int, minute: Int = 0) = Format.toIso(LocalDateTime.of(today.plusDays(dayOffset.toLong()), java.time.LocalTime.of(hour, minute)))
    private fun t(id: String, due: String?) = Task(id = id, title = "Task $id", dueAt = due)

    @Test fun `day headings read like chat dates`() {
        assertEquals("Today", Format.dayHeader(today, today))
        assertEquals("Tomorrow", Format.dayHeader(today.plusDays(1), today))
        assertEquals("Yesterday", Format.dayHeader(today.minusDays(1), today))
        assertEquals("Saturday", Format.dayHeader(today.plusDays(2), today))
        assertEquals("Wednesday", Format.dayHeader(today.plusDays(6), today))
        assertEquals("Sunday", Format.dayHeader(today.minusDays(4), today))
        assertEquals("Friday", Format.dayHeader(today.minusDays(6), today))
        assertEquals("3 Dec 2026", Format.dayHeader(today.plusDays(7), today))
        assertEquals("19 Nov 2026", Format.dayHeader(today.minusDays(7), today))
    }

    @Test fun `time shows only the clock time`() {
        assertEquals("5:00 pm", Format.time(at(0, 17)).lowercase())
        assertEquals("9:30 am", Format.time(at(3, 9, 30)).lowercase())
        assertEquals("—", Format.time(null))
    }

    @Test fun `one heading per day with that day's tasks below it`() {
        val tasks = listOf(t("a", at(0, 17)), t("b", at(0, 18)), t("c", at(1, 9)), t("d", at(5, 9)))
        val out = TaskDateGroups.group(tasks, today)
        assertEquals(
            listOf("Today", "a", "b", "Tomorrow", "c", "Tuesday", "d"),
            out.map { if (it is Header) it.label else (it as Item).task.id },
        )
    }

    @Test fun `tasks are ordered by time within the day and days run earliest first`() {
        val tasks = listOf(t("late", at(1, 18)), t("early-today", at(0, 8)), t("yesterday", at(-1, 12)), t("early-tomorrow", at(1, 7)))
        val out = TaskDateGroups.group(tasks, today)
        assertEquals(listOf("Yesterday", "yesterday", "Today", "early-today", "Tomorrow", "early-tomorrow", "late"), out.map { if (it is Header) it.label else (it as Item).task.id })
    }

    @Test fun `no deadline goes last under its own heading`() {
        val out = TaskDateGroups.group(listOf(t("none", null), t("a", at(0, 10)), t("none2", null)), today)
        assertEquals(listOf("Today", "a", "No deadline", "none", "none2"), out.map { if (it is Header) it.label else (it as Item).task.id })
        assertEquals(null, (out[2] as Header).date)
    }

    @Test fun `only today's heading is flagged as today`() {
        val headers = TaskDateGroups.group(listOf(t("a", at(-1, 10)), t("b", at(0, 10)), t("c", at(1, 10))), today).filterIsInstance<Header>()
        assertEquals(listOf(false, true, false), headers.map { it.isToday })
    }

    @Test fun `same moment keeps the incoming order`() {
        val out = TaskDateGroups.group(listOf(t("first", at(0, 17)), t("second", at(0, 17)), t("third", at(0, 17))), today)
        assertEquals(listOf("first", "second", "third"), out.filterIsInstance<Item>().map { it.task.id })
    }

    @Test fun `keys are unique so the list can use them`() {
        val tasks = (0..30).map { t("t$it", if (it % 7 == 0) null else at(it % 5 - 2, 8 + it % 9)) }
        val keys = TaskDateGroups.group(tasks, today).map { it.key }
        assertEquals(keys.size, keys.toSet().size)
    }

    @Test fun `nothing in nothing out`() {
        assertTrue(TaskDateGroups.group(emptyList(), today).isEmpty())
        assertFalse(TaskDateGroups.group(listOf(t("a", null)), today).isEmpty())
    }

    // ---- Newest (the default): grouped by the day a task was created, latest on top
    private fun c(id: String, created: String?) = Task(id = id, title = "Task $id", createdAt = created ?: "")
    private fun labels(out: List<TaskDateGroups.Entry>) = out.map { if (it is Header) it.label else (it as Item).task.id }

    @Test fun `created-day groups run newest day first with the newest task first`() {
        val tasks = listOf(c("old", at(-3, 9)), c("today-early", at(0, 8)), c("today-late", at(0, 18)), c("yesterday", at(-1, 12)))
        assertEquals(
            listOf("Today", "today-late", "today-early", "Yesterday", "yesterday", "Monday", "old"),
            labels(TaskDateGroups.groupByCreated(tasks, today)),
        )
    }

    @Test fun `created-day order does not depend on the order the server sent`() {
        val tasks = listOf(c("b", at(0, 9)), c("a", at(-1, 9)), c("c", at(0, 20)))
        assertEquals(listOf("c", "b", "a"), TaskDateGroups.sortByCreatedDesc(tasks).map { it.id })
    }

    @Test fun `a task without a readable creation date goes last under Earlier`() {
        val out = TaskDateGroups.groupByCreated(listOf(c("none", null), c("a", at(0, 10))), today)
        assertEquals(listOf("Today", "a", "Earlier", "none"), labels(out))
        assertEquals(null, (out[2] as Header).date)
    }
}
