package co.tay.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.components.AuthHeading
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import com.composables.icons.lucide.KeyRound
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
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

data class ForgotUiState(val email: String = "", val fieldError: String? = null, val error: String? = null, val busy: Boolean = false)

sealed interface ForgotEffect { data class OpenOtp(val challenge: OtpChallenge, val email: String) : ForgotEffect }

@HiltViewModel
class ForgotPasswordViewModel @Inject constructor(private val auth: AuthRepository) : ViewModel() {
    private val _state = MutableStateFlow(ForgotUiState())
    val state: StateFlow<ForgotUiState> = _state.asStateFlow()
    private val _effects = Channel<ForgotEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    fun onEmail(v: String) = _state.update { it.copy(email = v, fieldError = null) }

    /**
     * The server answers identically whether or not the address has an account, so the next screen always says
     * "If an account exists…" (neutral success).
     */
    fun submit() {
        val s = _state.value
        if (s.busy) return
        val email = s.email.trim()
        if (!AuthValidation.isEmail(email)) { _state.update { it.copy(fieldError = tr("Enter a valid email"), error = null) }; return }
        _state.update { it.copy(busy = true, fieldError = null, error = null) }
        viewModelScope.launch {
            when (val r = auth.forgotPassword(email)) {
                is AppResult.Success -> { _state.update { it.copy(busy = false) }; _effects.send(ForgotEffect.OpenOtp(r.value, email)) }
                is AppResult.Failure -> {
                    val fe = r.error.toFormError()
                    _state.update { it.copy(busy = false, fieldError = fe.fields["email"], error = fe.message) }
                }
            }
        }
    }
}

@Composable
fun ForgotPasswordScreen(onBack: () -> Unit, onOtp: (OtpChallenge, String) -> Unit, onOpenLink: (AuthLink) -> Unit, vm: ForgotPasswordViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.effects.collect { e -> when (e) { is ForgotEffect.OpenOtp -> onOtp(e.challenge, e.email) } } }
    val c = TayTheme.colors
    AuthScaffold(onBack = onBack, onOpenLink = onOpenLink) {
        AuthHeading(
            tr("Reset your password"), icon = Lucide.KeyRound,
            subtitle = tr("Enter the email you sign in with. If it matches an account, we’ll send a one-time code to verify it’s you."),
        )
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            state.error?.let { FormAlert(it) }
            TayTextField(
                state.email, vm::onEmail, label = tr("Email"), leadingIcon = Lucide.Mail, required = true, error = state.fieldError,
                keyboardType = KeyboardType.Email, imeAction = ImeAction.Send, onImeAction = vm::submit, enabled = !state.busy,
            )
            TayButton(tr("Send code"), vm::submit, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = state.busy)
            Text(tr("For your security we show the same message whether or not an account exists for this address."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            TextButton(onClick = onBack) { Text(tr("Back to sign in"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
        }
    }
}
