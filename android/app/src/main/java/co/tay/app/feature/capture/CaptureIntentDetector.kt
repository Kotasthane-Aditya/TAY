package co.tay.app.feature.capture

enum class CaptureTarget { Meeting, Appointment }

/**
 * Lightweight client-side intent check so capturing phrases like
 * "schedule a meeting with Rahul tomorrow at 11am" or "book an appointment with Dr. Mehta at 5pm"
 * automatically routes the user to Meetings or Appointments with the form pre-filled.
 */
object CaptureIntentDetector {
    private val appointmentRegex = Regex(
        """\b(appointment|appointments|doctor(?:'s)?\s+visit|dentist\s+visit|check-?up\s+with)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val meetingRegex = Regex(
        """\b(schedule|book|set\s+up|arrange|plan|organi[sz]e|fix|have|create)\b.{0,24}\b(meeting|sync|stand-?up)\b|\b(meeting|team\s+meeting|client\s+meeting)\s+(with|at|for|on|tomorrow|today|next|about|regarding)\b|\bmeeting\b""",
        RegexOption.IGNORE_CASE,
    )

    fun detect(text: String): CaptureTarget? {
        val clean = text.trim()
        if (clean.length < 4) return null
        return when {
            appointmentRegex.containsMatchIn(clean) -> CaptureTarget.Appointment
            meetingRegex.containsMatchIn(clean) -> CaptureTarget.Meeting
            else -> null
        }
    }
}

/** One-shot handoff from Capture to Meetings / Appointments so the captured text immediately pre-fills the form. */
object PendingCapturePrefill {
    var sourceTarget: CaptureTarget? = null
    var meetingText: String? = null
    var appointmentText: String? = null

    fun consumeSourceTarget(): CaptureTarget? = sourceTarget.also { sourceTarget = null }
    fun consumeMeeting(): String? = meetingText.also { meetingText = null }
    fun consumeAppointment(): String? = appointmentText.also { appointmentText = null }
}
