package co.tay.app.feature.meetings

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.composable
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateTimeField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.core.navigation.Meetings
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.network.safeApiCall
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.api.MeetingsApi
import co.tay.app.data.remote.dto.MeetingDto
import co.tay.app.data.remote.dto.ParseAppointmentRequest
import co.tay.app.data.remote.dto.ParsedMeetingDto
import co.tay.app.data.remote.dto.UpsertMeetingRequest
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.feature.capture.VoiceCaptureBox
import co.tay.app.feature.capture.VoiceConsentDialogHost
import co.tay.app.feature.capture.VoiceInputSession
import co.tay.app.feature.capture.rememberVoiceCapture
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.ExternalLink
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.MapPin
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.Play
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Search
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.Users
import com.composables.icons.lucide.Video
import com.composables.icons.lucide.X
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import java.time.LocalDateTime
import java.util.TimeZone
import javax.inject.Inject

fun NavGraphBuilder.meetingsGraph(@Suppress("UNUSED_PARAMETER") nav: NavHostController) {
    composable<Meetings> { MeetingsScreen() }
}

data class MeetingsUiState(
    val content: Loadable<List<MeetingDto>> = Loadable.Loading,
    val refreshing: Boolean = false,
    val filter: String = "all",
    val search: String = "",
    val busyId: String? = null,
    val saving: Boolean = false,
    val parsing: Boolean = false,
    val captureError: String? = null,
)

@HiltViewModel
class MeetingsViewModel @Inject constructor(
    private val api: MeetingsApi,
    private val ai: AiRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val messenger: AppMessenger,
    lookup: LookupRepository,
    prefs: UserPreferences,
    voiceFactory: VoiceFactory,
) : ViewModel() {
    val voice = VoiceInputSession(viewModelScope, voiceFactory, ai, monitor, prefs, session.currentUser?.language)
    val people: StateFlow<List<DirectoryEntry>> = lookup.people
    private val _state = MutableStateFlow(MeetingsUiState())
    val state: StateFlow<MeetingsUiState> = _state.asStateFlow()

    init { load(false) }

    fun refresh() = load(true)
    fun retry() = load(false)
    fun setFilter(f: String) = _state.update { it.copy(filter = f) }
    fun setSearch(q: String) = _state.update { it.copy(search = q) }
    fun setCaptureText(v: String) {
        voice.setText(v)
        if (_state.value.captureError != null) _state.update { it.copy(captureError = null) }
    }

    fun parseAndFill(onFilled: (ParsedMeetingDto) -> Unit) {
        val v = voice.state.value
        val text = v.text.trim()
        if (_state.value.parsing || v.isActive || v.transcribing) return
        if (text.length < 2) {
            _state.update { it.copy(captureError = tr("Speak or type meeting details first, e.g. “Product sync with Rahul tomorrow at 11am”.")) }
            return
        }
        if (!monitor.isOnline.value) {
            _state.update { it.copy(captureError = tr("You're offline. Connect to parse by AI, or schedule manually.")) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(parsing = true, captureError = null) }
            val req = ParseAppointmentRequest(
                text = text,
                language = v.parseLanguage,
                timezone = session.currentUser?.timezone ?: TimeZone.getDefault().id,
                referenceTime = Format.nowIso(),
                source = if (v.usedVoice) "voice" else "text",
            )
            when (val res = safeApiCall { api.parse(req) }) {
                is AppResult.Success -> {
                    _state.update { it.copy(parsing = false) }
                    voice.reset()
                    onFilled(res.value.meeting)
                }
                is AppResult.Failure -> _state.update { it.copy(parsing = false, captureError = res.error.message) }
            }
        }
    }

    private fun load(refresh: Boolean) {
        viewModelScope.launch {
            _state.update { it.copy(refreshing = refresh, content = if (!refresh && it.content !is Loadable.Content) Loadable.Loading else it.content) }
            when (val res = safeApiCall { api.list().items }) {
                is AppResult.Success -> _state.update { it.copy(refreshing = false, content = Loadable.Content(res.value)) }
                is AppResult.Failure -> _state.update { it.copy(refreshing = false, content = if (it.content is Loadable.Content) it.content else Loadable.Failed(res.error)) }
            }
        }
    }

    fun save(editingId: String?, req: UpsertMeetingRequest, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(saving = true) }
            val res = safeApiCall {
                if (editingId == null) api.create(req)
                else api.update(editingId, buildJsonObject {
                    put("title", JsonPrimitive(req.title))
                    put("agenda", JsonPrimitive(req.agenda ?: ""))
                    put("mode", JsonPrimitive(req.mode))
                    if (req.meetingLink != null) put("meetingLink", JsonPrimitive(req.meetingLink))
                    if (req.location != null) put("location", JsonPrimitive(req.location))
                    put("participants", buildJsonArray { req.participants.forEach { add(JsonPrimitive(it)) } })
                    put("startAt", JsonPrimitive(req.startAt))
                    put("endAt", JsonPrimitive(req.endAt))
                    if (req.notes != null) put("notes", JsonPrimitive(req.notes))
                })
            }
            _state.update { it.copy(saving = false) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(if (editingId == null) tr("Meeting scheduled") else tr("Meeting updated"))
                    onDone()
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }

    fun setStatus(m: MeetingDto, status: String, notes: String? = null) {
        viewModelScope.launch {
            _state.update { it.copy(busyId = m.id) }
            val res = safeApiCall {
                api.update(m.id, buildJsonObject {
                    put("status", JsonPrimitive(status))
                    if (notes != null) put("notes", JsonPrimitive(notes))
                })
            }
            _state.update { it.copy(busyId = null) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(tr("Meeting updated"))
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }

    fun delete(m: MeetingDto) {
        viewModelScope.launch {
            _state.update { it.copy(busyId = m.id) }
            val res = safeApiCall { api.remove(m.id) }
            _state.update { it.copy(busyId = null) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(tr("Meeting deleted"))
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MeetingsScreen(vm: MeetingsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val voiceState by vm.voice.state.collectAsStateWithLifecycle()
    val voiceActions = rememberVoiceCapture(vm.voice)
    val people by vm.people.collectAsStateWithLifecycle()
    val c = TayTheme.colors
    var sheetOpen by rememberSaveable { mutableStateOf(false) }
    var editing by remember { mutableStateOf<MeetingDto?>(null) }
    var prefill by remember { mutableStateOf<ParsedMeetingDto?>(null) }
    var minutesTarget by remember { mutableStateOf<MeetingDto?>(null) }
    var minutesText by remember { mutableStateOf("") }

    VoiceConsentDialogHost(vm.voice)

    ScreenScaffold(
        title = tr("Meetings"),
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = { editing = null; prefill = null; sheetOpen = true },
                containerColor = c.brand,
                contentColor = c.brandFg,
            ) {
                Icon(Lucide.Plus, null)
                Text(tr("Schedule"), Modifier.padding(start = 8.dp), style = MaterialTheme.typography.labelLarge)
            }
        },
    ) { padding ->
        PullRefreshBox(state.refreshing, vm::refresh, Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                when (val content = state.content) {
                    Loadable.Loading -> Box(Modifier.padding(AppDimensions.gutter)) { SkeletonList(4) }
                    is Loadable.Failed -> Box(Modifier.padding(AppDimensions.gutter)) { ErrorState(content.error, onRetry = vm::retry) }
                    is Loadable.Content -> {
                        val all = content.data
                        val q = state.search.trim().lowercase()
                        val filtered = all.filter { m ->
                            (state.filter == "all" || m.status == state.filter) &&
                                (q.isEmpty() || m.title.lowercase().contains(q) || m.agenda.lowercase().contains(q) || (m.location ?: "").lowercase().contains(q) || m.participants.any { it.lowercase().contains(q) })
                        }
                        LazyColumn(
                            Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 8.dp, bottom = 96.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            item {
                                TayCard {
                                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                        VoiceCaptureBox(
                                            state = voiceState,
                                            actions = voiceActions,
                                            onText = vm::setCaptureText,
                                            placeholder = tr("e.g. Product sync with Rahul tomorrow at 11am"),
                                            fieldDescription = tr("Describe your meeting"),
                                            micDescription = tr("Speak meeting details"),
                                            idleHint = "",
                                            offlineHint = tr("You're offline. Connect to parse by AI, or schedule manually."),
                                            busy = state.parsing,
                                            onSubmit = { vm.parseAndFill { editing = null; prefill = it; sheetOpen = true } },
                                        ) {
                                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                TayButton(
                                                    tr("Fill form"),
                                                    { vm.parseAndFill { editing = null; prefill = it; sheetOpen = true } },
                                                    Modifier.weight(1f),
                                                    loading = state.parsing,
                                                    enabled = !state.parsing && !voiceState.isActive && !voiceState.transcribing,
                                                    leadingIcon = Lucide.Sparkles,
                                                )
                                                TayButton(
                                                    tr("Schedule manually"),
                                                    { editing = null; prefill = null; sheetOpen = true },
                                                    Modifier.weight(1f),
                                                    variant = ButtonVariant.Secondary,
                                                    enabled = !state.parsing,
                                                    leadingIcon = Lucide.PencilLine,
                                                )
                                            }
                                        }
                                        state.captureError?.let { InfoBanner(it, tone = Tone.Warning, icon = Lucide.CircleAlert) }
                                    }
                                }
                            }
                            item {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    StatTile(tr("Scheduled"), "${all.count { it.status == "scheduled" }}", Modifier.weight(1f), Tone.Info)
                                    StatTile(tr("In progress"), "${all.count { it.status == "in_progress" }}", Modifier.weight(1f), Tone.Warning)
                                    StatTile(tr("Completed"), "${all.count { it.status == "completed" }}", Modifier.weight(1f), Tone.Success)
                                }
                            }
                            item {
                                TayTextField(
                                    value = state.search,
                                    onValueChange = vm::setSearch,
                                    placeholder = tr("Search meetings…"),
                                    leadingIcon = Lucide.Search,
                                )
                            }
                            item {
                                ChoiceChips(
                                    options = listOf(
                                        Option("all", tr("All")),
                                        Option("scheduled", tr("Scheduled")),
                                        Option("in_progress", tr("In progress")),
                                        Option("completed", tr("Completed")),
                                        Option("cancelled", tr("Cancelled")),
                                    ),
                                    selected = setOf(state.filter),
                                    onToggle = vm::setFilter,
                                    scrollable = true,
                                )
                            }
                            if (filtered.isEmpty()) {
                                item {
                                    EmptyState(
                                        tr("No meetings yet"),
                                        body = tr("Schedule a meeting with an agenda, participants, and online link or room."),
                                        icon = Lucide.Video,
                                        action = { TayButton(tr("Schedule meeting"), { editing = null; sheetOpen = true }, leadingIcon = Lucide.Plus) },
                                    )
                                }
                            } else {
                                items(filtered, key = { it.id }) { m ->
                                    MeetingCard(
                                        m = m,
                                        busy = state.busyId == m.id,
                                        onStart = { vm.setStatus(m, "in_progress") },
                                        onComplete = { minutesTarget = m; minutesText = m.notes },
                                        onCancel = { vm.setStatus(m, "cancelled") },
                                        onEdit = { editing = m; sheetOpen = true },
                                        onDelete = { vm.delete(m) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (sheetOpen) {
        MeetingSheet(
            initial = editing,
            prefill = prefill,
            people = people,
            saving = state.saving,
            onDismiss = { sheetOpen = false; prefill = null },
            onSave = { req -> vm.save(editing?.id, req) { sheetOpen = false; prefill = null } },
        )
    }

    minutesTarget?.let { target ->
        TayBottomSheet(onDismiss = { minutesTarget = null }, title = tr("Complete meeting & minutes")) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TayTextField(
                    value = minutesText,
                    onValueChange = { minutesText = it },
                    label = tr("Meeting minutes / notes"),
                    placeholder = tr("Key decisions, action owners, and summary…"),
                    singleLine = false,
                    minLines = 3,
                    maxLines = 6,
                )
                Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.End) {
                    TayButton(tr("Cancel"), { minutesTarget = null }, variant = ButtonVariant.Ghost)
                    TayButton(tr("Mark completed"), {
                        val t = target
                        minutesTarget = null
                        vm.setStatus(t, "completed", minutesText.trim())
                    })
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MeetingCard(
    m: MeetingDto,
    busy: Boolean,
    onStart: () -> Unit,
    onComplete: () -> Unit,
    onCancel: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val c = TayTheme.colors
    val ctx = LocalContext.current
    val tone = when (m.status) {
        "in_progress" -> Tone.Warning
        "completed" -> Tone.Success
        "cancelled" -> Tone.Neutral
        else -> Tone.Info
    }
    val statusLabel = when (m.status) {
        "in_progress" -> tr("In progress")
        "completed" -> tr("Completed")
        "cancelled" -> tr("Cancelled")
        else -> tr("Scheduled")
    }
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(m.title, style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.weight(1f).padding(end = 8.dp))
                TayBadge(statusLabel, tone = tone)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.CalendarClock, null, Modifier.size(14.dp), tint = c.muted)
                    Text("${Format.date(m.startAt, withTime = true)} – ${Format.time(m.endAt)}", style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
                TayBadge(if (m.mode == "online") tr("Online") else tr("In-person"), tone = Tone.Neutral)
            }
            if (m.mode == "online" && !m.meetingLink.isNullOrBlank()) {
                TayButton(
                    tr("Join meeting"),
                    { runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(m.meetingLink))) } },
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Sm,
                    leadingIcon = Lucide.ExternalLink,
                )
            } else if (m.mode == "in_person" && !m.location.isNullOrBlank()) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.MapPin, null, Modifier.size(14.dp), tint = c.muted)
                    Text(m.location, style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
            }
            if (m.agenda.isNotBlank()) Text(m.agenda, style = MaterialTheme.typography.bodyMedium, color = c.muted)
            if (m.participants.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.Users, null, Modifier.size(14.dp), tint = c.subtle)
                    Text(m.participants.joinToString(", "), style = MaterialTheme.typography.bodySmall, color = c.fg)
                }
            }
            if (m.notes.isNotBlank()) {
                Text("${tr("Minutes:")} ${m.notes}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            TayDivider()
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (m.status == "scheduled") TayButton(tr("Start"), onStart, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Play)
                if (m.status == "scheduled" || m.status == "in_progress") {
                    TayButton(tr("Complete"), onComplete, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Check)
                    TayButton(tr("Cancel"), onCancel, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.X)
                }
                TayButton(tr("Edit"), onEdit, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Pencil)
                TayButton(tr("Delete"), onDelete, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Trash2)
            }
        }
    }
}

@Composable
private fun MeetingSheet(
    initial: MeetingDto?,
    prefill: ParsedMeetingDto?,
    people: List<DirectoryEntry>,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (UpsertMeetingRequest) -> Unit,
) {
    val defaultStart = remember { LocalDateTime.now().plusHours(1).withMinute(0).withSecond(0).withNano(0) }
    val seedParticipants = initial?.participants ?: prefill?.participants.orEmpty()
    var title by remember { mutableStateOf(initial?.title ?: prefill?.title ?: "") }
    var agenda by remember { mutableStateOf(initial?.agenda ?: prefill?.agenda ?: "") }
    var mode by remember { mutableStateOf(initial?.mode ?: prefill?.mode ?: "online") }
    var location by remember { mutableStateOf(initial?.location ?: prefill?.location ?: "") }
    var selectedParticipants by remember { mutableStateOf(seedParticipants.toSet()) }
    var participantsRaw by remember { mutableStateOf(seedParticipants.joinToString(", ")) }
    var startAt by remember { mutableStateOf<LocalDateTime?>(Format.toLocalDateTime(initial?.startAt ?: prefill?.startAt) ?: defaultStart) }
    var endAt by remember { mutableStateOf<LocalDateTime?>(Format.toLocalDateTime(initial?.endAt ?: prefill?.endAt) ?: defaultStart.plusMinutes(45)) }
    var error by remember { mutableStateOf<String?>(null) }

    val pickerOptions = remember(people, initial, prefill) {
        val dir = people.filter { it.active }.map { Option(it.name, it.name, hint = it.email.ifBlank { null }) }
        val known = dir.map { it.value }.toSet()
        val extra = seedParticipants.filter { it !in known }.map { Option(it, it) }
        dir + extra
    }

    TayBottomSheet(onDismiss = onDismiss, title = if (initial == null) tr("Schedule meeting") else tr("Edit meeting")) {
        Column(Modifier.verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TayTextField(title, { title = it; error = null }, label = tr("Meeting title"), required = true, placeholder = tr("e.g. Q4 Product Roadmap Sync"))
            TayTextField(agenda, { agenda = it }, label = tr("Agenda"), singleLine = false, minLines = 2, maxLines = 4)
            ChoiceChips(
                options = listOf(Option("online", tr("Online")), Option("in_person", tr("In-person"))),
                selected = setOf(mode),
                onToggle = { mode = it },
            )
            if (mode == "in_person") TayTextField(location, { location = it }, label = tr("Location / Room"), placeholder = tr("e.g. Conference Room 2B"))
            DateTimeField(startAt, { startAt = it }, label = tr("Start time"), required = true, clearable = false)
            DateTimeField(endAt, { endAt = it }, label = tr("End time"), required = true, clearable = false)
            if (pickerOptions.isNotEmpty()) {
                TayPickerField(
                    options = pickerOptions,
                    selected = selectedParticipants,
                    onChange = { selectedParticipants = it },
                    label = tr("Participants"),
                    placeholder = tr("Choose participants"),
                    sheetTitle = tr("Participants"),
                )
            } else {
                TayTextField(participantsRaw, { participantsRaw = it }, label = tr("Participants"), placeholder = tr("Comma-separated names"))
            }
            error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.danger) }
            Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.End) {
                TayButton(tr("Cancel"), onDismiss, variant = ButtonVariant.Ghost, enabled = !saving)
                TayButton(
                    if (initial == null) tr("Schedule") else tr("Save"),
                    {
                        val s = startAt
                        val e = endAt
                        val participants = if (pickerOptions.isNotEmpty()) selectedParticipants.toList()
                            else participantsRaw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
                        when {
                            title.isBlank() -> error = tr("Meeting title is required")
                            s == null || e == null || !e.isAfter(s) -> error = tr("End time must be after start time")
                            else -> onSave(
                                UpsertMeetingRequest(
                                    title = title.trim(),
                                    agenda = agenda.trim().ifBlank { null },
                                    mode = mode,
                                    location = if (mode == "in_person") location.trim().ifBlank { null } else null,
                                    participants = participants,
                                    startAt = Format.toIso(s),
                                    endAt = Format.toIso(e),
                                ),
                            )
                        }
                    },
                    loading = saving,
                )
            }
        }
    }
}
