package co.tay.app.feature.tasks.logic

import co.tay.app.data.remote.dto.AudienceMode
import co.tay.app.data.remote.dto.AudienceSuggestion

enum class AudienceStatus { Idle, Thinking, Suggested, Failed }

/** What the AI is doing about "who is this task for", or what it picked. */
data class AudienceInfo(
    val status: AudienceStatus = AudienceStatus.Idle,
    /** Who was picked, in words: "Backend". */
    val group: String? = null,
    /** Other people are wanted but nobody fits. */
    val needsPeople: Boolean = false,
    val confidence: Double = 1.0,
) {
    val thinking: Boolean get() = status == AudienceStatus.Thinking
    val unsure: Boolean get() = confidence < 0.6

    companion object {
        fun of(s: AudienceSuggestion) = AudienceInfo(AudienceStatus.Suggested, s.group, s.needsPeople, s.confidence)
    }
}

/**
 * "Who is this task for?": only me, only others, or me and others (web `lib/audience.ts`). The choice is not stored: it is simply
 * whether the writer is one of the assignees, so it always agrees with who will really see the task.
 */
object Audience {
    fun modeOf(assigneeIds: List<String>, meId: String): AudienceMode = when {
        meId !in assigneeIds -> AudienceMode.Others
        assigneeIds.size > 1 -> AudienceMode.MeAndOthers
        else -> AudienceMode.Me
    }

    /** The assignees after choosing a mode: the other people are kept, except for "only me". */
    fun apply(assigneeIds: List<String>, mode: AudienceMode, meId: String): List<String> {
        val others = assigneeIds.filter { it != meId }
        return when (mode) {
            AudienceMode.Me -> listOf(meId)
            AudienceMode.Others -> others
            AudienceMode.MeAndOthers -> listOf(meId) + others
        }
    }

    /** Other people were asked for but nobody is chosen yet. */
    fun lacksPeople(assigneeIds: List<String>, mode: AudienceMode, meId: String): Boolean = mode != AudienceMode.Me && assigneeIds.none { it != meId }
}
