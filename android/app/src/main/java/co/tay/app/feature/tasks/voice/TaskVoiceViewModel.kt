package co.tay.app.feature.tasks.voice

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.i18n.tr
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.network.TayJson
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.Ownership
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.feature.capture.CaptureSource
import co.tay.app.feature.capture.ReviewPayload
import co.tay.app.feature.capture.ReviewSession
import co.tay.app.feature.capture.VoiceInputSession
import co.tay.app.feature.capture.VoiceInputState
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.TimeZone
import javax.inject.Inject

data class TaskVoiceState(
    val voice: VoiceInputState = VoiceInputState(),
    /** The words are being read by the assistant. */
    val busy: Boolean = false,
    val message: String? = null,
    /** What the last "Fill form" found, for the summary line under the box. */
    val result: TaskFill? = null,
    /** Smart capture (New task): "2 tasks & 1 personal expense", the small summary of what the assistant understood. */
    val understood: String? = null,
)

sealed interface TaskVoiceEvent {
    /** The assistant understood the sentence: the screen puts it into the form. */
    data class Fill(val fill: TaskFill) : TaskVoiceEvent

    /** Smart capture found something other than one task (an expense, income, a date, or several items): the review screen has it. */
    data object OpenReview : TaskVoiceEvent
}

/**
 * Create or assign tasks by voice (New task and Assign tasks pages): the same voice box as everywhere ([VoiceInputSession]), then "Fill form" has the assistant read the
 * sentence (title, deadline, priority, category, follow-up) and matches the names in it to the people and teams of the
 * organisation. Nothing is created: the form is filled and the user reviews it and presses Assign.
 */
@HiltViewModel
class TaskVoiceViewModel @Inject constructor(
    private val ai: AiRepository,
    private val lookup: LookupRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    prefs: UserPreferences,
    voiceFactory: VoiceFactory,
    /** Smart capture hands what it found to the capture review through this (a singleton: Hilt injects the app's one). */
    private val reviewSession: ReviewSession = ReviewSession(TayJson),
) : ViewModel() {
    val voice = VoiceInputSession(viewModelScope, voiceFactory, ai, monitor, prefs, session.currentUser?.language)
    private val local = MutableStateFlow(TaskVoiceState())
    val state: StateFlow<TaskVoiceState> = combine(voice.state, local) { v, l -> l.copy(voice = v) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, TaskVoiceState(voice = voice.state.value))
    private val _events = Channel<TaskVoiceEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    fun setText(v: String) {
        voice.setText(v)
        if (local.value.message != null) local.update { it.copy(message = null) }
    }

    /** Empties the box and the summary line. */
    fun clear() {
        voice.reset()
        local.update { it.copy(message = null, result = null, understood = null) }
    }

    /**
     * Reads the sentence and emits the fill. [matchPeople] false (New task for someone who cannot assign) skips matching names
     * to people and teams, so a name in the sentence stays part of the title.
     *
     * [smart] (New task only) sorts the sentence instead of assuming it is one task: it asks for everything in it and, per
     * [SmartCapture.route], fills the form (exactly one task), opens the capture review (anything else) or says nothing was
     * recognised and keeps the text. Admin "Assign tasks" never sets it, so it behaves exactly as before.
     */
    fun fill(matchPeople: Boolean = true, smart: Boolean = false) {
        val v = voice.state.value
        val text = v.text.trim()
        if (local.value.busy || v.isActive || v.transcribing) return
        if (text.length < 2) {
            local.update {
                it.copy(
                    message = if (smart) tr("Type or say a task, an expense or income, or a birthday or anniversary, e.g. “Spent 450 on a cab”.")
                    else if (matchPeople) tr("Type or say who the task is for and what to do, e.g. “Assign the Q3 report to Priya by Friday 5pm”.")
                    else tr("Type or say what the task is, e.g. “Send the Q3 report to finance by Friday 5pm”."),
                )
            }
            return
        }
        local.update { it.copy(busy = true, message = null, result = null, understood = null) }
        viewModelScope.launch {
            if (lookup.people.value.isEmpty()) runCatching { lookup.load() }
            var candidate: TaskCandidate? = null
            var basic = false
            var understood: String? = null
            if (!monitor.isOnline.value) basic = true
            else when (val r = ai.extract(ExtractRequest(text, v.parseLanguage, session.currentUser?.timezone ?: TimeZone.getDefault().id, Format.nowIso(), if (v.usedVoice) "voice" else "text", multi = smart))) {
                is AppResult.Success -> if (!smart) { candidate = r.value.candidates.firstOrNull(); if (candidate == null) basic = true } else {
                    val summary = SmartCapture.summary(r.value, Ownership.defaultFor(session.currentUser?.accountType))
                    when (val route = SmartCapture.route(r.value)) {
                        SmartRoute.NothingFound -> {
                            // Nothing to file: say what can be said and keep the words, so the user can fix them.
                            local.update { it.copy(busy = false, message = NOTHING_FOUND) }
                            return@launch
                        }
                        SmartRoute.Review -> {
                            reviewSession.open(ReviewPayload(r.value, text, v.parseLanguage, if (v.usedVoice) CaptureSource.Voice else CaptureSource.Text))
                            voice.reset()
                            local.update { it.copy(busy = false, understood = summary) }
                            _events.send(TaskVoiceEvent.OpenReview)
                            return@launch
                        }
                        is SmartRoute.FillForm -> { candidate = route.candidate; understood = summary }
                    }
                }
                is AppResult.Failure ->
                    if (r.error.retryable || r.error.kind == ErrorKind.AiUnavailable) basic = true
                    else { local.update { it.copy(busy = false, message = r.error.message) }; return@launch }
            }
            val fill = TaskVoiceLogic.build(
                text, candidate, if (matchPeople) lookup.people.value else emptyList(), if (matchPeople) lookup.teams.value else emptyList(),
                lookup.categories.value, if (matchPeople) session.currentUser?.id else null, v.usedVoice, basic,
                designations = if (matchPeople) lookup.designations.value else emptyList(),
                meName = session.currentUser?.name, mePost = session.currentUser?.designationName,
            )
            voice.reset()
            // Smart capture without a connection cannot tell an expense from a task: it fills the form as a task, and says so.
            local.update {
                it.copy(busy = false, result = fill, understood = understood, message = if (smart && basic) tr("The assistant is not reachable, so this was read as a task. Expenses, income and dates need a connection.") else null)
            }
            _events.send(TaskVoiceEvent.Fill(fill))
        }
    }

    override fun onCleared() { voice.release() }
}

/** Smart capture found nothing: say what can be said (the text stays in the box). */
internal val NOTHING_FOUND: String
    get() = tr("I couldn't find a task, an expense or income, or a birthday or anniversary in that. Try “Call the bank tomorrow at 5pm”, “Spent 450 on a cab”, “Salary 50,000 received” or “Priya's birthday is on 12 March”.")
