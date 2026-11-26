package co.tay.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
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
import co.tay.app.core.designsystem.components.PasswordField
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.components.AuthHeading
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.auth.components.PasswordStrength
import co.tay.app.feature.auth.components.rememberMoveFocusDown
import com.composables.icons.lucide.KeyRound
import com.composables.icons.lucide.LockKeyhole
import com.composables.icons.lucide.Lucide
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

data class ResetUiState(
    val password: String = "",
    val confirm: String = "",
    val fields: Map<String, String> = emptyMap(),
    val error: String? = null,
    val busy: Boolean = false,
)

sealed interface ResetEffect { data object Done : ResetEffect }

@HiltViewModel
class ResetPasswordViewModel @Inject constructor(
    handle: SavedStateHandle,
    private val auth: AuthRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val resetToken: String = handle.get<String>("resetToken").orEmpty()
    private val _state = MutableStateFlow(ResetUiState())
    val state: StateFlow<ResetUiState> = _state.asStateFlow()
    private val _effects = Channel<ResetEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    val hasToken get() = resetToken.isNotEmpty()

    fun onPassword(v: String) = _state.update { it.copy(password = v, fields = it.fields - "newPassword") }
    fun onConfirm(v: String) = _state.update { it.copy(confirm = v, fields = it.fields - "confirm") }

    fun submit() {
        val s = _state.value
        if (s.busy || !hasToken) return
        val f = buildMap {
            if (!PasswordRules.isValid(s.password)) put("newPassword", tr("Password does not meet all the requirements below"))
            if (s.confirm != s.password) put("confirm", tr("Passwords do not match"))
        }
        _state.update { it.copy(fields = f, error = null) }
        if (f.isNotEmpty()) return
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = auth.resetPassword(resetToken, s.password)) {
                is AppResult.Success -> {
                    messenger.success(tr("Password updated"), tr("Sign in with your new password."))
                    _state.update { it.copy(busy = false) }
                    _effects.send(ResetEffect.Done)
                }
                is AppResult.Failure -> {
                    val fe = r.error.toFormError()
                    _state.update { it.copy(busy = false, fields = fe.fields, error = fe.message) }
                }
            }
        }
    }
}

@Composable
fun ResetPasswordScreen(onBack: () -> Unit, onDone: () -> Unit, onStartAgain: () -> Unit, onOpenLink: (AuthLink) -> Unit, vm: ResetPasswordViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) { vm.effects.collect { onDone() } }
    val c = TayTheme.colors
    val next = rememberMoveFocusDown()
    AuthScaffold(onBack = onBack, onOpenLink = onOpenLink) {
        if (!vm.hasToken) {
            AuthHeading(
                tr("Your reset session has expired"), icon = Lucide.KeyRound,
                subtitle = tr("For security, password reset links work once and only right after verifying your code. Request a new code to continue."),
            )
            TayButton(tr("Request a new code"), onStartAgain, Modifier.fillMaxWidth(), size = ButtonSize.Lg)
            return@AuthScaffold
        }
        AuthHeading(tr("Choose a new password"), icon = Lucide.LockKeyhole, subtitle = tr("Your identity is verified. Pick a strong password you don’t use elsewhere."))
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            state.error?.let { msg ->
                FormAlert(msg, extra = { TextButton(onClick = onStartAgain) { Text(tr("Start again"), style = MaterialTheme.typography.labelMedium, color = c.danger) } })
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PasswordField(state.password, vm::onPassword, label = tr("New password"), error = state.fields["newPassword"], imeAction = ImeAction.Next, onImeAction = next)
                PasswordStrength(state.password)
            }
            PasswordField(state.confirm, vm::onConfirm, label = tr("Confirm new password"), error = state.fields["confirm"], onImeAction = vm::submit)
            TayButton(tr("Update password"), vm::submit, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = state.busy)
        }
    }
}
