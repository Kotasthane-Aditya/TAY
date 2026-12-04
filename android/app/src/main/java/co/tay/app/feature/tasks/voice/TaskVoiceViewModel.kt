package co.tay.app.feature.tasks.voice

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.i18n.tr
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.ExtractRequest
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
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
)

sealed interface TaskVoiceEvent {
    /** The assistant understood the sentence: the screen puts it into the form. */
    data class Fill(val fill: TaskFill) : TaskVoiceEvent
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
        local.update { it.copy(message = null, result = null) }
    }

    /**
     * Reads the sentence and emits the fill. [matchPeople] false (New task for someone who cannot assign) skips matching names
     * to people and teams, so a name in the sentence stays part of the title.
     */
    fun fill(matchPeople: Boolean = true) {
        val v = voice.state.value
        val text = v.text.trim()
        if (local.value.busy || v.isActive || v.transcribing) return
        if (text.length < 2) {
            local.update {
                it.copy(
                    message = if (matchPeople) tr("Type or say who the task is for and what to do, e.g. “Assign the Q3 report to Priya by Friday 5pm”.")
                    else tr("Type or say what the task is, e.g. “Send the Q3 report to finance by Friday 5pm”."),
                )
            }
            return
        }
        local.update { it.copy(busy = true, message = null, result = null) }
        viewModelScope.launch {
            if (lookup.people.value.isEmpty()) runCatching { lookup.load() }
            var candidate: TaskCandidate? = null
            var basic = false
            if (!monitor.isOnline.value) basic = true
            else when (val r = ai.extract(ExtractRequest(text, v.parseLanguage, session.currentUser?.timezone ?: TimeZone.getDefault().id, Format.nowIso(), if (v.usedVoice) "voice" else "text", multi = false))) {
                is AppResult.Success -> { candidate = r.value.candidates.firstOrNull(); if (candidate == null) basic = true }
                is AppResult.Failure ->
                    if (r.error.retryable || r.error.kind == ErrorKind.AiUnavailable) basic = true
                    else { local.update { it.copy(busy = false, message = r.error.message) }; return@launch }
            }
            val fill = TaskVoiceLogic.build(
                text, candidate, if (matchPeople) lookup.people.value else emptyList(), if (matchPeople) lookup.teams.value else emptyList(),
                lookup.categories.value, if (matchPeople) session.currentUser?.id else null, v.usedVoice, basic,
            )
            voice.reset()
            local.update { it.copy(busy = false, result = fill) }
            _events.send(TaskVoiceEvent.Fill(fill))
        }
    }

    override fun onCleared() { voice.release() }
}
