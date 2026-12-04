package co.tay.app.feature.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.data.remote.dto.OnboardingOrganization
import co.tay.app.data.remote.dto.OnboardingRequest
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.capture.VoiceLanguages
import co.tay.app.feature.join.JoinLink
import com.composables.icons.lucide.ArrowLeft
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.Bell
import com.composables.icons.lucide.Building2
import com.composables.icons.lucide.ChartColumn
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Hash
import com.composables.icons.lucide.LayoutDashboard
import com.composables.icons.lucide.Link2
import com.composables.icons.lucide.LogOut
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Palette
import com.composables.icons.lucide.User as UserIcon
import com.composables.icons.lucide.Users
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr
import co.tay.app.core.i18n.trk

val ONBOARDING_SIZES = listOf("1-10", "11-50", "51-200", "201-1000", "1000+")
/** English wire values (sent to the API and stored); display them with `tr(it)`. */
val ONBOARDING_INDUSTRIES = listOf(
    trk("Professional services"), trk("Information technology"), trk("Manufacturing"), trk("Healthcare"), trk("Education"), trk("Retail & e-commerce"), trk("Finance & insurance"),
    trk("Real estate & construction"), trk("Logistics"), trk("Non-profit"), trk("Government"), trk("Other"),
)

data class OnboardingUiState(
    val step: Int = 0,
    val accountType: AccountType = AccountType.Individual,
    val language: String = "en-IN",
    /** Speech-language preference (local to this device; independent of the profile language). Default Auto. */
    val voiceLanguage: String = VoiceLanguages.DEFAULT_PREFERENCE,
    val timezone: String = Timezones.device(),
    val orgName: String = "",
    val industry: String = "",
    val size: String = "",
    /** "Join my company" was chosen instead of Individual/Business. */
    val joining: Boolean = false,
    val joinInput: String = "",
    val joinError: String? = null,
    val fields: Map<String, String> = emptyMap(),
    val error: String? = null,
    val busy: Boolean = false,
    val seeded: Boolean = false,
) {
    val steps: List<String>
        get() = when {
            joining -> listOf(tr("Account type"))
            accountType == AccountType.Business -> listOf(tr("Account type"), tr("Preferences"), tr("Organisation"))
            else -> listOf(tr("Account type"), tr("Preferences"))
        }
    val isLast get() = step == steps.lastIndex
}

sealed interface OnboardingEffect { data class OpenJoin(val token: String) : OnboardingEffect }

/** Account type, preferences and (for business) organisation. AppRoot sends the user home when the session updates. */
@HiltViewModel
class OnboardingViewModel @Inject constructor(
    private val auth: AuthRepository,
    private val messenger: AppMessenger,
    private val prefs: UserPreferences,
) : ViewModel() {
    private val _state = MutableStateFlow(OnboardingUiState())
    val state: StateFlow<OnboardingUiState> = _state.asStateFlow()
    private val _effects = Channel<OnboardingEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    /** Takes the signed-in user's saved choices as defaults, once. */
    fun seed(user: User) {
        if (_state.value.seeded) return
        _state.update { it.copy(seeded = true, accountType = user.accountType, language = user.language.ifBlank { it.language }) }
    }

    fun selectType(type: AccountType) = _state.update { it.copy(accountType = type, joining = false, error = null) }
    fun selectJoin() = _state.update { it.copy(joining = true, error = null) }
    fun onJoinInput(v: String) = _state.update { it.copy(joinInput = v, joinError = null) }
    fun onLanguage(v: String) = _state.update { it.copy(language = v) }
    fun onVoiceLanguage(v: String) = _state.update { it.copy(voiceLanguage = VoiceLanguages.selection(v)) }
    fun onTimezone(v: String) = _state.update { it.copy(timezone = v) }
    fun onOrgName(v: String) = _state.update { it.copy(orgName = v, fields = it.fields - "organization.name") }
    fun onIndustry(v: String) = _state.update { it.copy(industry = v) }
    fun onSize(v: String) = _state.update { it.copy(size = v) }
    fun back() = _state.update { if (it.step > 0) it.copy(step = it.step - 1, error = null) else it }

    /** "Continue" / "Finish setup" / "Open join page". */
    fun next() {
        val s = _state.value
        if (s.busy) return
        if (s.joining) {
            val token = JoinLink.extractToken(s.joinInput)
            if (token == null) _state.update { it.copy(joinError = JoinLink.INVALID_INPUT_MESSAGE) }
            else viewModelScope.launch { _effects.send(OnboardingEffect.OpenJoin(token)) }
            return
        }
        if (s.isLast) finish() else _state.update { it.copy(step = it.step + 1) }
    }

    private fun finish() {
        val s = _state.value
        val business = s.accountType == AccountType.Business
        if (business && s.orgName.isBlank()) {
            _state.update { it.copy(fields = mapOf("organization.name" to tr("Organisation name is required"))) }
            return
        }
        _state.update { it.copy(busy = true, error = null, fields = emptyMap()) }
        viewModelScope.launch {
            // Local preference only (never sent to the server, never the profile language). Saved first: the session
            // update that follows a successful onboarding navigates away and can clear this ViewModel.
            runCatching { prefs.setVoiceLanguage(s.voiceLanguage) }
            val request = OnboardingRequest(
                accountType = s.accountType, language = s.language, timezone = s.timezone,
                organization = if (business) OnboardingOrganization(s.orgName.trim(), s.industry.ifEmpty { null }, s.size.ifEmpty { null }) else null,
            )
            when (val r = auth.onboard(request)) {
                is AppResult.Success -> {
                    messenger.success(
                        tr("You’re all set"),
                        if (business) tr("{trim} is ready. Share your join link so employees can join.", "trim" to s.orgName.trim()) else tr("Try capturing your first task by voice."),
                    )
                    _state.update { it.copy(busy = false) }
                }
                is AppResult.Failure -> {
                    val fe = r.error.toFormError()
                    _state.update {
                        it.copy(busy = false, fields = fe.fields, error = fe.message, step = if (fe.fields.containsKey("organization.name")) 2 else it.step)
                    }
                }
            }
        }
    }

    fun signOut() { viewModelScope.launch { auth.signOut() } }
}

@Composable
fun OnboardingScreen(onOpenLink: (AuthLink) -> Unit, onJoinToken: (String) -> Unit, vm: OnboardingViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val user = LocalCurrentUser.current
    LaunchedEffect(user?.id) { user?.let(vm::seed) }
    LaunchedEffect(vm) { vm.effects.collect { e -> when (e) { is OnboardingEffect.OpenJoin -> onJoinToken(e.token) } } }
    BackHandler(enabled = state.step > 0) { vm.back() }
    OnboardingContent(state, user?.name, vm, onOpenLink)
}

private class TypeInfo(val value: AccountType, val title: String, val tagline: String, val icon: ImageVector, val features: List<Pair<ImageVector, String>>)

private val TYPES get() = listOf(
    TypeInfo(
        AccountType.Individual, tr("Individual"), tr("For your personal and professional tasks"), Lucide.UserIcon,
        listOf(Lucide.Mic to tr("Voice & form task capture"), Lucide.Bell to tr("Reminders, snooze & follow-ups"), Lucide.ChartColumn to tr("Personal productivity insights")),
    ),
    TypeInfo(
        AccountType.Business, tr("Business"), tr("Everything in Individual, plus team tools"), Lucide.Building2,
        listOf(
            Lucide.LayoutDashboard to tr("Admin dashboard & reports"), Lucide.Users to tr("Assign tasks to employees & teams"),
            Lucide.Hash to tr("Category-based task numbering"), Lucide.Palette to tr("Your organisation’s branding"),
        ),
    ),
)

@Composable
private fun OnboardingContent(state: OnboardingUiState, userName: String?, vm: OnboardingViewModel, onOpenLink: (AuthLink) -> Unit) {
    val c = TayTheme.colors
    val next = co.tay.app.feature.auth.components.rememberMoveFocusDown()
    AuthScaffold(maxWidth = 560.dp, onOpenLink = onOpenLink) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(userName?.trim()?.substringBefore(' ')?.takeIf { it.isNotEmpty() }?.let { tr("Welcome, {name}", "name" to it) } ?: tr("Welcome"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                Text(tr("Set up your workspace"), style = MaterialTheme.typography.headlineSmall, color = c.fg)
            }
            TayButton(tr("Sign out"), vm::signOut, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.LogOut)
        }
        Spacer(Modifier.height(16.dp))
        Stepper(state.steps, state.step)
        Spacer(Modifier.height(20.dp))

        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            when (state.step) {
                0 -> {
                    StepTitle(tr("How will you use tay.co.in?"), tr("Pick what fits best today. Business accounts create an organisation with you as its administrator."))
                    TYPES.forEach { t ->
                        TypeCard(t, selected = !state.joining && state.accountType == t.value) { vm.selectType(t.value) }
                    }
                    JoinCard(state.joining, vm::selectJoin)
                    if (state.joining) {
                        TayTextField(
                            state.joinInput, vm::onJoinInput, label = tr("Paste your company join link or code"), placeholder = "https://tay.co.in/join/…",
                            error = state.joinError, hint = tr("Your administrator shares this link by email, chat or in person."),
                            keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri, imeAction = ImeAction.Go, onImeAction = vm::next,
                        )
                    }
                }
                1 -> {
                    StepTitle(tr("Language & time zone"), tr("Your language is the default for voice capture. Deadlines like “tomorrow 5pm” are resolved in your time zone."))
                    TayDropdown(
                        Languages.SUPPORTED.map { Option(it.code, it.label) }, state.language, vm::onLanguage, label = tr("Preferred language"),
                        hint = tr("Changeable any time in Settings"),
                    )
                    TayDropdown(
                        VoiceLanguages.all.map { Option(it.code, it.label, hint = if (it.serverCapable) null else VoiceLanguages.ON_DEVICE_ONLY_HINT) },
                        state.voiceLanguage, vm::onVoiceLanguage, label = tr("Voice input language"),
                        hint = tr("Auto-detect works for English, हिन्दी and मराठी. Changeable any time in Settings."),
                    )
                    TayPickerField(
                        options = Timezones.zones(state.timezone).map { Option(it, Timezones.label(it)) }, selected = setOf(state.timezone),
                        onChange = { it.firstOrNull()?.let(vm::onTimezone) }, label = tr("Time zone"), multi = false, hint = tr("Detected: {device}", "device" to Timezones.device()),
                    )
                }
                else -> {
                    StepTitle(tr("About your organisation"), tr("You’ll become the administrator. You can invite employees and customise branding next."))
                    TayTextField(
                        state.orgName, vm::onOrgName, label = tr("Organisation name"), required = true, error = state.fields["organization.name"],
                        onImeAction = next, enabled = !state.busy,
                    )
                    TayDropdown(ONBOARDING_INDUSTRIES.map { Option(it, tr(it)) }, state.industry.ifEmpty { null }, vm::onIndustry, label = tr("Industry"), placeholder = tr("Select industry"))
                    TayDropdown(ONBOARDING_SIZES.map { Option(it, tr("{size} employees", "size" to it)) }, state.size.ifEmpty { null }, vm::onSize, label = tr("Company size"), placeholder = tr("Select size"))
                }
            }
            state.error?.let { FormAlert(it) }
        }

        Spacer(Modifier.height(20.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            TayButton(tr("Back"), vm::back, variant = ButtonVariant.Ghost, enabled = state.step > 0 && !state.busy, leadingIcon = Lucide.ArrowLeft)
            TayButton(
                when { state.joining -> tr("Open join page"); state.isLast -> tr("Finish setup"); else -> tr("Continue") }, vm::next, loading = state.busy,
            )
        }
    }
}

@Composable
private fun StepTitle(title: String, subtitle: String) {
    val c = TayTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = c.fg)
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = c.muted)
    }
}

@Composable
private fun Stepper(steps: List<String>, current: Int) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().semantics { contentDescription = tr("Step {value} of {size}: {value2}", "value" to current + 1, "size" to steps.size, "value2" to steps[current.coerceIn(0, steps.lastIndex)]) },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        steps.forEachIndexed { i, label ->
            val done = i < current
            val active = i == current
            Box(
                Modifier.size(28.dp).clip(CircleShape)
                    .background(if (done) c.brand else Color0)
                    .border(BorderStroke(if (active) 2.dp else 1.dp, if (done || active) c.brand else c.border), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                if (done) Icon(Lucide.Check, null, Modifier.size(14.dp), tint = c.brandFg)
                else Text("${i + 1}", style = MaterialTheme.typography.labelMedium, color = if (active) c.brandStrong else c.subtle)
            }
            if (active) Text(label, style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 1)
            if (i < steps.lastIndex) Box(Modifier.weight(1f).height(1.dp).background(if (done) c.brand else c.border))
        }
    }
}

private val Color0 = androidx.compose.ui.graphics.Color.Transparent

@Composable
private fun TypeCard(t: TypeInfo, selected: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Column(
        Modifier.fillMaxWidth().clip(AppShapes.card)
            .background(if (selected) c.brandSoftOpaque else c.surface)
            .border(BorderStroke(2.dp, if (selected) c.brand else c.border), AppShapes.card)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            IconBadge(t.icon, selected)
            Column(Modifier.weight(1f)) {
                Text(t.title, style = MaterialTheme.typography.titleSmall, color = c.fg)
                Text(t.tagline, style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
            if (selected) CheckDot()
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            t.features.forEach { (icon, text) ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(icon, null, Modifier.size(16.dp), tint = c.brandStrong)
                    Text(text, style = MaterialTheme.typography.bodyMedium, color = c.fg)
                }
            }
        }
    }
}

@Composable
private fun JoinCard(selected: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().clip(AppShapes.card)
            .background(if (selected) c.brandSoftOpaque else c.surface)
            .border(BorderStroke(2.dp, if (selected) c.brand else c.border), AppShapes.card)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        IconBadge(Lucide.Link2, selected)
        Column(Modifier.weight(1f)) {
            Text(tr("Join my company"), style = MaterialTheme.typography.titleSmall, color = c.fg)
            Text(tr("Your employer already uses tay.co.in and shared a join link with you"), style = MaterialTheme.typography.bodySmall, color = c.muted)
        }
        if (selected) CheckDot()
    }
}

@Composable
private fun IconBadge(icon: ImageVector, selected: Boolean) {
    val c = TayTheme.colors
    Box(Modifier.size(40.dp).clip(AppShapes.control).background(if (selected) c.brand else c.surface2), contentAlignment = Alignment.Center) {
        Icon(icon, null, Modifier.size(20.dp), tint = if (selected) c.brandFg else c.muted)
    }
}

@Composable
private fun CheckDot() {
    val c = TayTheme.colors
    Box(Modifier.size(20.dp).clip(CircleShape).background(c.brand), contentAlignment = Alignment.Center) { Icon(Lucide.Check, null, Modifier.size(12.dp), tint = c.brandFg) }
}
