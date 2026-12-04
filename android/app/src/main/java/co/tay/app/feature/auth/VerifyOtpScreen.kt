package co.tay.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.components.AuthHeading
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.auth.components.OtpCodeField
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.MailCheck
import com.composables.icons.lucide.RotateCw
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

const val OTP_LENGTH = 6
const val OTP_RESEND_SECONDS = 30

data class OtpUiState(
    val challengeId: String = "",
    val purpose: String = "register",
    val email: String? = null,
    /** "email" or "sms": where the code was sent (changes the wording only). */
    val channel: String = "email",
    val joinToken: String? = null,
    val destinationMasked: String = "",
    /** Only set when the server returned one (development servers). */
    val devCode: String? = null,
    val code: String = "",
    val error: String? = null,
    val info: String? = null,
    val busy: Boolean = false,
    val resending: Boolean = false,
    val cooldown: Int = OTP_RESEND_SECONDS,
) {
    val isSms get() = channel == "sms"
    val isReset get() = purpose == "reset"
    val isJoin get() = purpose == "join" || joinToken != null
}

sealed interface OtpEffect {
    /** Join request awaiting admin approval. */
    data class Pending(val organizationName: String) : OtpEffect
    /** Code confirmed a password reset. */
    data class Reset(val resetToken: String) : OtpEffect
}

/**
 * One-time-code verification for registration, company join and password reset. A `session` result is stored by the
 * repository and AppRoot redirects, so no navigation effect exists for it.
 */
@HiltViewModel
class VerifyOtpViewModel @Inject constructor(
    handle: SavedStateHandle,
    private val auth: AuthRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(
        OtpUiState(
            challengeId = handle.get<String>("challengeId").orEmpty(),
            purpose = handle.get<String>("purpose") ?: "register",
            email = handle.get<String>("email"),
            channel = handle.get<String>("channel") ?: "email",
            joinToken = handle.get<String>("joinToken"),
            destinationMasked = handle.get<String>("destinationMasked").orEmpty(),
            devCode = handle.get<String>("devCode")?.takeIf { it.isNotBlank() },
        ),
    )
    val state: StateFlow<OtpUiState> = _state.asStateFlow()
    private val _effects = Channel<OtpEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()
    private var ticker: Job? = null

    init { startCooldown() }

    private fun startCooldown() {
        ticker?.cancel()
        _state.update { it.copy(cooldown = OTP_RESEND_SECONDS) }
        ticker = viewModelScope.launch {
            while (_state.value.cooldown > 0) {
                delay(1000)
                _state.update { it.copy(cooldown = (it.cooldown - 1).coerceAtLeast(0)) }
            }
        }
    }

    /** Accepts typed or pasted text; only digits count. The sixth digit submits automatically (like the web form). */
    fun onCodeChange(raw: String) {
        val digits = raw.filter(Char::isDigit).take(OTP_LENGTH)
        _state.update { it.copy(code = digits, error = null) }
        if (digits.length == OTP_LENGTH) submit()
    }

    fun submit() {
        val s = _state.value
        if (s.busy) return
        if (s.code.length != OTP_LENGTH) { _state.update { it.copy(error = tr("Enter all 6 digits")) }; return }
        _state.update { it.copy(busy = true, error = null, info = null) }
        viewModelScope.launch {
            when (val r = auth.verifyOtp(s.challengeId, s.code)) {
                is AppResult.Success -> {
                    val res = r.value
                    when (res.kind) {
                        "session" -> {
                            if (s.isJoin) messenger.success(tr("Welcome"), tr("Your email is verified and you’ve joined the workspace."))
                            else if (s.isSms) messenger.success(tr("Phone number verified"), tr("Let’s set up your workspace."))
                            else messenger.success(tr("Email verified"), tr("Let’s set up your workspace."))
                            _state.update { it.copy(busy = false) }
                        }
                        "pending" -> { _state.update { it.copy(busy = false) }; _effects.send(OtpEffect.Pending(res.organizationName.orEmpty())) }
                        "reset" -> {
                            val token = res.resetToken
                            if (token != null) { _state.update { it.copy(busy = false) }; _effects.send(OtpEffect.Reset(token)) }
                            else _state.update { it.copy(busy = false, code = "", error = tr("Verification failed")) }
                        }
                        else -> _state.update { it.copy(busy = false, code = "", error = tr("Verification failed")) }
                    }
                }
                is AppResult.Failure -> {
                    val fe = r.error.toFormError()
                    _state.update { it.copy(busy = false, code = "", error = fe.fields["code"] ?: fe.message ?: tr("Verification failed")) }
                }
            }
        }
    }

    fun resend() {
        val s = _state.value
        if (s.cooldown > 0 || s.resending || s.busy) return
        _state.update { it.copy(resending = true, error = null, info = null) }
        viewModelScope.launch {
            when (val r = auth.resendOtp(s.challengeId)) {
                is AppResult.Success -> {
                    val c = r.value
                    _state.update {
                        it.copy(
                            resending = false, challengeId = c.challengeId, channel = c.channel, destinationMasked = c.destinationMasked.ifEmpty { it.destinationMasked },
                            devCode = c.devCode?.takeIf { d -> d.isNotBlank() }, code = "", info = tr("A new code was sent to {destination}.", "destination" to c.destinationMasked.ifEmpty { it.destinationMasked }),
                        )
                    }
                    startCooldown()
                }
                is AppResult.Failure -> _state.update { it.copy(resending = false, error = r.error.message) }
            }
        }
    }
}

@Composable
fun VerifyOtpScreen(
    onBack: () -> Unit,
    onStartAgain: (OtpUiState) -> Unit,
    onPending: (String) -> Unit,
    onReset: (String) -> Unit,
    onOpenLink: (AuthLink) -> Unit,
    vm: VerifyOtpViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) {
        vm.effects.collect { e ->
            when (e) {
                is OtpEffect.Pending -> onPending(e.organizationName)
                is OtpEffect.Reset -> onReset(e.resetToken)
            }
        }
    }
    VerifyOtpContent(state, vm::onCodeChange, vm::submit, vm::resend, onBack, { onStartAgain(state) }, onOpenLink)
}

@Composable
fun VerifyOtpContent(
    state: OtpUiState,
    onCode: (String) -> Unit,
    onSubmit: () -> Unit,
    onResend: () -> Unit,
    onBack: () -> Unit,
    onStartAgain: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
) {
    val c = TayTheme.colors
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    // After a failed attempt the code is cleared; put the cursor back in the field.
    LaunchedEffect(state.error) { if (state.error != null) runCatching { focus.requestFocus() } }
    AuthScaffold(onBack = onBack, onOpenLink = onOpenLink) {
        AuthHeading(
            title = when {
                state.isSms && state.isReset -> tr("Check your messages")
                state.isSms -> tr("Verify your phone number")
                state.isReset -> tr("Check your inbox")
                else -> tr("Verify your email")
            },
            icon = Lucide.MailCheck,
            subtitle = when {
                state.isSms && state.isReset -> tr("If an account exists for that number, we sent a 6-digit code by SMS to {destinationMasked}. It expires in 10 minutes.", "destinationMasked" to state.destinationMasked)
                state.isSms -> tr("We sent a 6-digit code by SMS to {destinationMasked}. It expires in 10 minutes.", "destinationMasked" to state.destinationMasked)
                state.isReset -> tr("If an account exists for that address, we sent a 6-digit code to {destinationMasked}. It expires in 10 minutes.", "destinationMasked" to state.destinationMasked)
                state.isJoin -> tr("We sent a 6-digit code to {destinationMasked}. It expires in 10 minutes. Verifying your email completes your request to join the company.", "destinationMasked" to state.destinationMasked)
                else -> tr("We sent a 6-digit code to {destinationMasked}. It expires in 10 minutes.", "destinationMasked" to state.destinationMasked)
            },
        )
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(tr("Verification code"), style = MaterialTheme.typography.labelLarge, color = c.fg)
            OtpCodeField(state.code, onCode, enabled = !state.busy, isError = state.error != null, focusRequester = focus, onDone = onSubmit)
            state.error?.let { FormAlert(it) }
            state.info?.let { FormAlert(it, tone = Tone.Success) }
            state.devCode?.let { dev ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("Development code:"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(dev, style = MaterialTheme.typography.labelLarge, color = c.muted)
                    TextButton(onClick = { onCode(dev) }, enabled = !state.busy) { Text(tr("Fill in"), style = MaterialTheme.typography.labelMedium, color = c.brandStrong) }
                }
            }
            TayButton(if (state.isReset) tr("Continue") else tr("Verify and continue"), onSubmit, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = state.busy)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(tr("Didn’t get it?"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                TayButton(
                    if (state.cooldown > 0) tr("Resend in {cooldown}s", "cooldown" to state.cooldown) else tr("Resend code"), onResend, variant = ButtonVariant.Ghost, size = ButtonSize.Sm,
                    enabled = state.cooldown == 0, loading = state.resending, leadingIcon = Lucide.RotateCw,
                )
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Text(if (state.isSms) tr("Wrong number?") else tr("Wrong address?"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            TextButton(onClick = onStartAgain) { Text(tr("Start again"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
        }
    }
}
