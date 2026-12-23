package co.tay.app.feature.appointments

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
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.core.navigation.Appointments
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.network.safeApiCall
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.api.AppointmentsApi
import co.tay.app.data.remote.dto.AppointmentDto
import co.tay.app.data.remote.dto.ParseAppointmentRequest
import co.tay.app.data.remote.dto.ParsedAppointmentDto
import co.tay.app.data.remote.dto.UpsertAppointmentRequest
import co.tay.app.domain.repository.AiRepository
import co.tay.app.feature.capture.VoiceCaptureBox
import co.tay.app.feature.capture.VoiceConsentDialogHost
import co.tay.app.feature.capture.VoiceInputSession
import co.tay.app.feature.capture.rememberVoiceCapture
import com.composables.icons.lucide.CalendarCheck
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.MapPin
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.Phone
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Search
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.UserRound
import com.composables.icons.lucide.X
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import java.time.LocalDateTime
import java.util.TimeZone
import javax.inject.Inject

fun NavGraphBuilder.appointmentsGraph(@Suppress("UNUSED_PARAMETER") nav: NavHostController) {
    composable<Appointments> { AppointmentsScreen() }
}

data class AppointmentsUiState(
    val content: Loadable<List<AppointmentDto>> = Loadable.Loading,
    val refreshing: Boolean = false,
    val filter: String = "all",
    val search: String = "",
    val busyId: String? = null,
    val saving: Boolean = false,
    val parsing: Boolean = false,
    val captureError: String? = null,
)

@HiltViewModel
class AppointmentsViewModel @Inject constructor(
    private val api: AppointmentsApi,
    private val ai: AiRepository,
    private val session: SessionManager,
    private val monitor: NetworkMonitor,
    private val messenger: AppMessenger,
    prefs: UserPreferences,
    voiceFactory: VoiceFactory,
) : ViewModel() {
    val voice = VoiceInputSession(viewModelScope, voiceFactory, ai, monitor, prefs, session.currentUser?.language)
    private val _state = MutableStateFlow(AppointmentsUiState())
    val state: StateFlow<AppointmentsUiState> = _state.asStateFlow()

    init { load(false) }

    fun refresh() = load(true)
    fun retry() = load(false)
    fun setFilter(f: String) = _state.update { it.copy(filter = f) }
    fun setSearch(q: String) = _state.update { it.copy(search = q) }
    fun setCaptureText(v: String) {
        voice.setText(v)
        if (_state.value.captureError != null) _state.update { it.copy(captureError = null) }
    }

    fun parseAndFill(onFilled: (ParsedAppointmentDto) -> Unit) {
        val v = voice.state.value
        val text = v.text.trim()
        if (_state.value.parsing || v.isActive || v.transcribing) return
        if (text.length < 2) {
            _state.update { it.copy(captureError = tr("Speak or type appointment details first, e.g. “Appointment with Praja tomorrow at 5pm”.")) }
            return
        }
        if (!monitor.isOnline.value) {
            _state.update { it.copy(captureError = tr("You're offline. Connect to parse by AI, or book manually.")) }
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
                    onFilled(res.value.appointment)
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

    fun save(editingId: String?, req: UpsertAppointmentRequest, onDone: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(saving = true) }
            val res = safeApiCall {
                if (editingId == null) api.create(req)
                else api.update(editingId, buildJsonObject {
                    put("title", JsonPrimitive(req.title))
                    put("withPerson", JsonPrimitive(req.withPerson))
                    if (req.contactInfo != null) put("contactInfo", JsonPrimitive(req.contactInfo))
                    if (req.venue != null) put("venue", JsonPrimitive(req.venue))
                    put("scheduledAt", JsonPrimitive(req.scheduledAt))
                    put("durationMinutes", JsonPrimitive(req.durationMinutes))
                    if (req.notes != null) put("notes", JsonPrimitive(req.notes))
                })
            }
            _state.update { it.copy(saving = false) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(if (editingId == null) tr("Appointment booked") else tr("Appointment updated"))
                    onDone()
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }

    fun patch(a: AppointmentDto, status: String? = null, scheduledAt: String? = null) {
        viewModelScope.launch {
            _state.update { it.copy(busyId = a.id) }
            val res = safeApiCall {
                api.update(a.id, buildJsonObject {
                    if (status != null) put("status", JsonPrimitive(status))
                    if (scheduledAt != null) put("scheduledAt", JsonPrimitive(scheduledAt))
                })
            }
            _state.update { it.copy(busyId = null) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(tr("Appointment updated"))
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }

    fun delete(a: AppointmentDto) {
        viewModelScope.launch {
            _state.update { it.copy(busyId = a.id) }
            val res = safeApiCall { api.remove(a.id) }
            _state.update { it.copy(busyId = null) }
            when (res) {
                is AppResult.Success -> {
                    messenger.success(tr("Appointment deleted"))
                    load(true)
                }
                is AppResult.Failure -> messenger.error(res.error)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AppointmentsScreen(vm: AppointmentsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val voiceState by vm.voice.state.collectAsStateWithLifecycle()
    val voiceActions = rememberVoiceCapture(vm.voice)
    val c = TayTheme.colors
    var sheetOpen by rememberSaveable { mutableStateOf(false) }
    var editing by remember { mutableStateOf<AppointmentDto?>(null) }
    var prefill by remember { mutableStateOf<ParsedAppointmentDto?>(null) }
    var reschedTarget by remember { mutableStateOf<AppointmentDto?>(null) }
    var reschedTime by remember { mutableStateOf<LocalDateTime?>(null) }

    VoiceConsentDialogHost(vm.voice)

    ScreenScaffold(
        title = tr("Appointments"),
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = { editing = null; prefill = null; sheetOpen = true },
                containerColor = c.brand,
                contentColor = c.brandFg,
            ) {
                Icon(Lucide.Plus, null)
                Text(tr("Book"), Modifier.padding(start = 8.dp), style = MaterialTheme.typography.labelLarge)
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
                        val filtered = all.filter { a ->
                            (state.filter == "all" || a.status == state.filter) &&
                                (q.isEmpty() || a.title.lowercase().contains(q) || a.withPerson.lowercase().contains(q) || (a.venue ?: "").lowercase().contains(q) || (a.contactInfo ?: "").lowercase().contains(q))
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
                                            placeholder = tr("e.g. Appointment with Praja tomorrow at 5pm"),
                                            fieldDescription = tr("Describe your appointment"),
                                            micDescription = tr("Speak appointment details"),
                                            idleHint = "",
                                            offlineHint = tr("You're offline. Connect to parse by AI, or book manually."),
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
                                                    tr("Book manually"),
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
                                    StatTile(tr("Pending"), "${all.count { it.status == "pending" }}", Modifier.weight(1f), Tone.Warning)
                                    StatTile(tr("Confirmed"), "${all.count { it.status == "confirmed" }}", Modifier.weight(1f), Tone.Info)
                                    StatTile(tr("Completed"), "${all.count { it.status == "completed" }}", Modifier.weight(1f), Tone.Success)
                                }
                            }
                            item {
                                TayTextField(
                                    value = state.search,
                                    onValueChange = vm::setSearch,
                                    placeholder = tr("Search appointments…"),
                                    leadingIcon = Lucide.Search,
                                )
                            }
                            item {
                                ChoiceChips(
                                    options = listOf(
                                        Option("all", tr("All")),
                                        Option("pending", tr("Pending")),
                                        Option("confirmed", tr("Confirmed")),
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
                                        tr("No appointments yet"),
                                        body = tr("Book an appointment with a doctor, client, or specialist and track confirmation."),
                                        icon = Lucide.CalendarCheck,
                                        action = { TayButton(tr("Book appointment"), { editing = null; prefill = null; sheetOpen = true }, leadingIcon = Lucide.Plus) },
                                    )
                                }
                            } else {
                                items(filtered, key = { it.id }) { a ->
                                    AppointmentCard(
                                        a = a,
                                        busy = state.busyId == a.id,
                                        onConfirm = { vm.patch(a, status = "confirmed") },
                                        onComplete = { vm.patch(a, status = "completed") },
                                        onReschedule = {
                                            reschedTarget = a
                                            reschedTime = Format.toLocalDateTime(a.scheduledAt) ?: LocalDateTime.now().plusHours(1)
                                        },
                                        onCancel = { vm.patch(a, status = "cancelled") },
                                        onEdit = { editing = a; prefill = null; sheetOpen = true },
                                        onDelete = { vm.delete(a) },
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
        AppointmentSheet(
            initial = editing,
            prefill = prefill,
            saving = state.saving,
            onDismiss = { sheetOpen = false; prefill = null },
            onSave = { req -> vm.save(editing?.id, req) { sheetOpen = false; prefill = null } },
        )
    }

    reschedTarget?.let { target ->
        TayBottomSheet(onDismiss = { reschedTarget = null }, title = tr("Reschedule appointment")) {
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                DateTimeField(reschedTime, { reschedTime = it }, label = tr("New date & time"), required = true, clearable = false)
                Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.End) {
                    TayButton(tr("Cancel"), { reschedTarget = null }, variant = ButtonVariant.Ghost)
                    TayButton(tr("Save"), {
                        val dt = reschedTime ?: return@TayButton
                        val t = target
                        reschedTarget = null
                        vm.patch(t, scheduledAt = Format.toIso(dt))
                    })
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AppointmentCard(
    a: AppointmentDto,
    busy: Boolean,
    onConfirm: () -> Unit,
    onComplete: () -> Unit,
    onReschedule: () -> Unit,
    onCancel: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val c = TayTheme.colors
    val tone = when (a.status) {
        "confirmed" -> Tone.Info
        "completed" -> Tone.Success
        "cancelled" -> Tone.Neutral
        else -> Tone.Warning
    }
    val statusLabel = when (a.status) {
        "confirmed" -> tr("Confirmed")
        "completed" -> tr("Completed")
        "cancelled" -> tr("Cancelled")
        else -> tr("Pending")
    }
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(a.title, style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.weight(1f).padding(end = 8.dp))
                TayBadge(statusLabel, tone = tone)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.UserRound, null, Modifier.size(14.dp), tint = c.brand)
                    Text(a.withPerson, style = MaterialTheme.typography.labelMedium, color = c.fg)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.CalendarClock, null, Modifier.size(14.dp), tint = c.muted)
                    Text(Format.date(a.scheduledAt, withTime = true), style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
                TayBadge("${a.durationMinutes} min", tone = Tone.Neutral)
            }
            if (!a.contactInfo.isNullOrBlank()) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.Phone, null, Modifier.size(14.dp), tint = c.muted)
                    Text(a.contactInfo, style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
            }
            if (!a.venue.isNullOrBlank()) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Lucide.MapPin, null, Modifier.size(14.dp), tint = c.muted)
                    Text(a.venue, style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
            }
            if (a.notes.isNotBlank()) Text(a.notes, style = MaterialTheme.typography.bodyMedium, color = c.muted)
            TayDivider()
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (a.status == "pending") TayButton(tr("Confirm"), onConfirm, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Check)
                if (a.status == "pending" || a.status == "confirmed") {
                    TayButton(tr("Complete"), onComplete, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Check)
                    TayButton(tr("Reschedule"), onReschedule, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.CalendarClock)
                    TayButton(tr("Cancel"), onCancel, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.X)
                }
                TayButton(tr("Edit"), onEdit, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Pencil)
                TayButton(tr("Delete"), onDelete, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = !busy, leadingIcon = Lucide.Trash2)
            }
        }
    }
}

@Composable
private fun AppointmentSheet(
    initial: AppointmentDto?,
    prefill: ParsedAppointmentDto?,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (UpsertAppointmentRequest) -> Unit,
) {
    val defaultTime = remember { LocalDateTime.now().plusHours(2).withMinute(0).withSecond(0).withNano(0) }
    var title by remember { mutableStateOf(initial?.title ?: prefill?.title ?: "") }
    var withPerson by remember { mutableStateOf(initial?.withPerson ?: prefill?.withPerson ?: "") }
    var contactInfo by remember { mutableStateOf(initial?.contactInfo ?: prefill?.contactInfo ?: "") }
    var venue by remember { mutableStateOf(initial?.venue ?: prefill?.venue ?: "") }
    var scheduledAt by remember { mutableStateOf<LocalDateTime?>(Format.toLocalDateTime(initial?.scheduledAt ?: prefill?.scheduledAt) ?: defaultTime) }
    var duration by remember { mutableStateOf(initial?.durationMinutes ?: prefill?.durationMinutes ?: 30) }
    var notes by remember { mutableStateOf(initial?.notes ?: prefill?.notes ?: "") }
    var error by remember { mutableStateOf<String?>(null) }

    TayBottomSheet(onDismiss = onDismiss, title = if (initial == null) tr("Book appointment") else tr("Edit appointment")) {
        Column(Modifier.verticalScroll(rememberScrollState()).imePadding().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TayTextField(title, { title = it; error = null }, label = tr("Purpose / Title"), required = true, placeholder = tr("e.g. Annual Dental Checkup"))
            TayTextField(withPerson, { withPerson = it; error = null }, label = tr("With (Person / Provider)"), required = true, placeholder = tr("e.g. Dr. Meera Kulkarni"))
            TayTextField(contactInfo, { contactInfo = it }, label = tr("Contact phone or email"), placeholder = "+91 98...")
            TayTextField(venue, { venue = it }, label = tr("Venue / Address"), placeholder = tr("e.g. SmileCare Clinic"))
            DateTimeField(scheduledAt, { scheduledAt = it }, label = tr("Date & time"), required = true, clearable = false)
            ChoiceChips(
                options = listOf(15, 30, 45, 60, 90).map { Option(it, "$it min") },
                selected = setOf(duration),
                onToggle = { duration = it },
                scrollable = true,
            )
            TayTextField(notes, { notes = it }, label = tr("Notes"), singleLine = false, minLines = 2, maxLines = 4)
            error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.danger) }
            Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.End) {
                TayButton(tr("Cancel"), onDismiss, variant = ButtonVariant.Ghost, enabled = !saving)
                TayButton(
                    if (initial == null) tr("Book") else tr("Save"),
                    {
                        val dt = scheduledAt
                        when {
                            title.isBlank() -> error = tr("Appointment purpose is required")
                            withPerson.isBlank() -> error = tr("Person / provider name is required")
                            dt == null -> error = tr("Pick a date & time")
                            else -> onSave(
                                UpsertAppointmentRequest(
                                    title = title.trim(),
                                    withPerson = withPerson.trim(),
                                    contactInfo = contactInfo.trim().ifBlank { null },
                                    venue = venue.trim().ifBlank { null },
                                    scheduledAt = Format.toIso(dt),
                                    durationMinutes = duration,
                                    notes = notes.trim().ifBlank { null },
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
