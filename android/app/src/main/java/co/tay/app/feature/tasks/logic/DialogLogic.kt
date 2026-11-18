package co.tay.app.feature.tasks.logic

import co.tay.app.core.utilities.Format
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** Pure validation + presets for the task action dialogs (web `TaskActionModals`, `AssignModal`, `FollowUpModal`). */
object DialogLogic {
    data class Preset(val label: String, val at: LocalDateTime)

    /** One-tap snooze targets. */
    fun snoozePresets(now: LocalDateTime = LocalDateTime.now()): List<Preset> {
        fun nineAm(daysAhead: Long) = now.toLocalDate().plusDays(daysAhead).atTime(9, 0)
        return listOf(
            Preset("1 hour", now.plusHours(1).truncatedTo(ChronoUnit.MINUTES)),
            Preset("3 hours", now.plusHours(3).truncatedTo(ChronoUnit.MINUTES)),
            Preset("Tomorrow 9 AM", nineAm(1)),
            Preset("In 2 days", nineAm(2)),
            Preset("Next week", nineAm(7)),
        )
    }

    fun tomorrowNineAm(now: LocalDateTime = LocalDateTime.now()): LocalDateTime = now.toLocalDate().plusDays(1).atTime(9, 0)

    fun validateFuture(at: LocalDateTime?, now: LocalDateTime = LocalDateTime.now()): String? =
        if (at == null || !at.isAfter(now)) "Pick a time in the future" else null

    /** Extension request: date after the current deadline, reason of 5+ characters (server rules). */
    fun validateExtension(currentDueIso: String?, requested: LocalDateTime?, reason: String): Map<String, String> = buildMap {
        val req = requested?.let { Format.parse(Format.toIso(it)) }
        val current = Format.parse(currentDueIso)
        if (req == null || (current != null && !req.isAfter(current))) put("requestedDueAt", "Pick a date after the current deadline")
        if (reason.trim().length < 5) put("reason", "Give a short reason (at least 5 characters)")
    }

    fun defaultExtensionDate(currentDueIso: String?, now: LocalDateTime = LocalDateTime.now()): LocalDateTime {
        val due = Format.toLocalDateTime(currentDueIso)
        val base = if (due != null && due.isAfter(now)) due else now
        return base.plusDays(2).truncatedTo(ChronoUnit.MINUTES)
    }

    /** Reassign / escalate: at least one person; escalation also needs a note of 3+ characters. */
    fun validateAssign(ids: Collection<String>, escalate: Boolean, note: String): String? = when {
        ids.isEmpty() -> "Pick at least one person"
        escalate && note.trim().length < 3 -> "Add a note explaining the escalation"
        else -> null
    }

    fun validateFollowUp(note: String, due: LocalDateTime?): Map<String, String> = buildMap {
        if (note.isBlank()) put("note", "Describe the follow-up")
        if (due == null) put("dueAt", "Pick a date")
    }
}
