package co.tay.app.feature

import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.tr
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskStatus
import co.tay.app.feature.notifications.NotificationGroup
import co.tay.app.feature.sync.ConflictDiff
import co.tay.app.feature.tasks.list.TasksCountText
import co.tay.app.feature.tasks.logic.FollowUpGroup
import co.tay.app.feature.tasks.logic.TaskSort
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/** The enum labels are getters now (evaluated when shown) and the plural sentences keep their English wording. */
class TasksI18nLabelsTest {
    @Test fun enumTitlesAreGetters() {
        assertEquals(listOf("Today", "Yesterday", "Earlier"), NotificationGroup.entries.map { it.title })
        assertEquals(listOf("Overdue", "Today", "Upcoming"), FollowUpGroup.entries.map { it.title })
        assertEquals(listOf("Newest first", "Due date", "Priority", "Recently updated"), TaskSort.entries.map { it.label })
        assertEquals(listOf("-createdAt", "dueAt", "priority", "-updatedAt"), TaskSort.entries.map { it.wire })
    }

    @Test fun pluralSentences() {
        assertEquals("1 task", TasksCountText.of(1, 1))
        assertEquals("3 tasks", TasksCountText.of(3, 0))
        assertEquals("1 task due today", tr("{count, plural, one {# task due today} other {# tasks due today}}", "count" to 1))
        assertEquals("2 more new notifications", tr("{count, plural, one {# more new notification} other {# more new notifications}}", "count" to 2))
        assertEquals("1 attempt", tr("{count, plural, one {# attempt} other {# attempts}}", "count" to 1))
    }

    @Test fun pseudoLanguageWrapsTranslatedLabels() {
        val before = I18n.language
        try {
            // translate() with an explicit code never touches the snapshot state
            assertEquals("⟦Today⟧", I18n.translate("Today", emptyMap(), I18n.PSEUDO))
            assertEquals("⟦1 task⟧", I18n.translate("{count, plural, one {# task} other {# tasks}}", mapOf("count" to 1), I18n.PSEUDO))
        } finally { assertEquals(before, I18n.language) }
    }

    @Test fun conflictDisplayUsesEnumLabelsForWireValues() {
        assertEquals(Priority.High.label, ConflictDiff.display("priority", JsonPrimitive("high")))
        assertEquals(TaskStatus.InProgress.label, ConflictDiff.display("status", JsonPrimitive("in_progress")))
        assertEquals("custom", ConflictDiff.display("status", JsonPrimitive("custom")).lowercase())
    }
}
