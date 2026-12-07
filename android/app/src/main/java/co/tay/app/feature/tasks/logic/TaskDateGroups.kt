package co.tay.app.feature.tasks.logic

import co.tay.app.core.i18n.tr
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Task
import java.time.Instant
import java.time.LocalDate

/**
 * Chat-style grouping of the Tasks list by due day (like the date chips between WhatsApp messages): a heading
 * ("Today", "Tomorrow", "Friday", "3 Mar 2026"), then that day's tasks in time order, then the next day. Tasks without a
 * deadline come last under "No deadline". Pure Kotlin so it can be unit tested.
 */
object TaskDateGroups {
    sealed interface Entry { val key: String }

    /** A day heading. [date] is null for the "No deadline" group. */
    data class Header(val label: String, val date: LocalDate?, val isToday: Boolean) : Entry {
        override val key: String get() = "day:${date ?: "none"}"
    }

    data class Item(val task: Task) : Entry {
        override val key: String get() = task.id
    }

    /** Due day of a task in the user's time zone, or null when it has no (readable) deadline. */
    fun dayOf(task: Task): LocalDate? = Format.parse(task.dueAt)?.toLocalDate()

    /** Earliest first, no-deadline last; tasks due at the same moment keep their incoming order (the sort is stable). */
    fun sortByDue(tasks: List<Task>): List<Task> =
        tasks.sortedWith(compareBy(nullsLast<Instant>()) { t: Task -> Format.parse(t.dueAt)?.toInstant() })

    /** Day a task was created in the user's time zone, or null when the date is unreadable. */
    fun createdDayOf(task: Task): LocalDate? = Format.parse(task.createdAt)?.toLocalDate()

    /**
     * Newest created first (sorted here as well as on the server, so an older server still gives the right order). Tasks with an
     * unreadable creation date go last.
     */
    fun sortByCreatedDesc(tasks: List<Task>): List<Task> =
        tasks.sortedWith(compareByDescending(nullsFirst<Instant>()) { t: Task -> Format.parse(t.createdAt)?.toInstant() })

    /**
     * Chat-style grouping by the day a task was created: newest day first, newest task first inside it, the day heading
     * ("Today", "Yesterday", "Friday", "3 Mar 2026") above that day's tasks.
     */
    fun groupByCreated(tasks: List<Task>, today: LocalDate = LocalDate.now()): List<Entry> {
        val out = ArrayList<Entry>(tasks.size + 8)
        var current: LocalDate? = null
        var started = false
        for (t in sortByCreatedDesc(tasks)) {
            val day = createdDayOf(t)
            if (!started || day != current) {
                out += if (day == null) Header(tr("Earlier"), null, false) else Header(Format.dayHeader(day, today), day, day == today)
                current = day
                started = true
            }
            out += Item(t)
        }
        return out
    }

    fun group(tasks: List<Task>, today: LocalDate = LocalDate.now()): List<Entry> {
        val out = ArrayList<Entry>(tasks.size + 8)
        var current: LocalDate? = null
        var started = false
        for (t in sortByDue(tasks)) {
            val day = dayOf(t)
            if (!started || day != current) {
                out += if (day == null) Header(tr("No deadline"), null, false) else Header(Format.dayHeader(day, today), day, day == today)
                current = day
                started = true
            }
            out += Item(t)
        }
        return out
    }
}
