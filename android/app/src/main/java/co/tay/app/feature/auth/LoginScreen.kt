package co.tay.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.PasswordField
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.components.AuthHeading
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.auth.components.rememberMoveFocusDown
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.feature.join.PasteJoinLinkDialog
import com.composables.icons.lucide.Building
import com.composables.icons.lucide.Link
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.User
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class LoginError(val kind: LoginErrorKind, val message: String)

data class LoginUiState(
    val identifier: String = "",
    val password: String = "",
    val busy: Boolean = false,
    val fields: Map<String, String> = emptyMap(),
    val error: LoginError? = null,
)

@HiltViewModel
class LoginViewModel @Inject constructor(private val auth: AuthRepository) : ViewModel() {
    private val _state = MutableStateFlow(LoginUiState())
    val state: StateFlow<LoginUiState> = _state.asStateFlow()

    fun onIdentifier(v: String) = _state.update { it.copy(identifier = v, fields = it.fields - "identifier" - "email" - "phone") }
    fun onPassword(v: String) = _state.update { it.copy(password = v, fields = it.fields - "password") }

    /** On success the session store flips and AppRoot navigates home, so nothing else happens here. */
    fun submit() {
        val s = _state.value
        if (s.busy) return
        val f = buildMap {
            val id = AuthValidation.classifyLogin(s.identifier)
            if (id is AuthValidation.LoginId.Invalid) put("identifier", if (id.empty) tr("Email or phone number is required") else tr("Enter a valid email or phone number"))
            if (s.password.isEmpty()) put("password", tr("Password is required"))
        }
        if (f.isNotEmpty()) { _state.update { it.copy(fields = f, error = null) }; return }
        _state.update { it.copy(busy = true, error = null, fields = emptyMap()) }
        viewModelScope.launch {
            when (val r = auth.login(s.identifier.trim(), s.password)) {
                is AppResult.Success -> _state.update { it.copy(busy = false) }
                is AppResult.Failure -> {
                    val fe = r.error.toFormError()
                    _state.update {
                        it.copy(busy = false, fields = fe.fields, error = fe.message?.let { m -> LoginError(classifyLoginError(r.error), m) })
                    }
                }
            }
        }
    }
}

@Composable
fun LoginScreen(
    onRegister: () -> Unit,
    onForgot: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
    onJoinToken: (String) -> Unit,
    vm: LoginViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    LoginContent(state, vm::onIdentifier, vm::onPassword, vm::submit, onRegister, onForgot, onOpenLink, onJoinToken)
}

@Composable
fun LoginContent(
    state: LoginUiState,
    onIdentifier: (String) -> Unit,
    onPassword: (String) -> Unit,
    onSubmit: () -> Unit,
    onRegister: () -> Unit,
    onForgot: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
    onJoinToken: (String) -> Unit,
) {
    val c = TayTheme.colors
    val next = rememberMoveFocusDown()
    var pasteOpen by rememberSaveable { mutableStateOf(false) }
    AuthScaffold(onOpenLink = onOpenLink) {
        AuthHeading(tr("Welcome back"), subtitle = tr("Sign in to capture, track and follow up on your tasks."))
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            state.error?.let { e ->
                FormAlert(
                    e.message, title = e.kind.title, tone = if (e.kind == LoginErrorKind.Pending) Tone.Info else Tone.Danger,
                    extra = if (e.kind == LoginErrorKind.Failed) ({
                        TextButton(onClick = onForgot) { Text(tr("Forgot it? Reset your password"), style = MaterialTheme.typography.labelMedium, color = c.danger) }
                    }) else null,
                )
            }
            TayTextField(
                state.identifier, onIdentifier, label = tr("Email or phone number"), placeholder = "you@company.com or 98765 43210", leadingIcon = Lucide.User, required = true,
                error = state.fields["identifier"] ?: state.fields["email"] ?: state.fields["phone"], keyboardType = KeyboardType.Email, onImeAction = next, enabled = !state.busy,
            )
            Column {
                PasswordField(state.password, onPassword, error = state.fields["password"], onImeAction = onSubmit)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onForgot, enabled = !state.busy) { Text(tr("Forgot password?"), style = MaterialTheme.typography.labelMedium, color = c.brandStrong) }
                }
            }
            TayButton(tr("Sign in"), onSubmit, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = state.busy)
        }
        Column(Modifier.fillMaxWidth().padding(top = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("New here?"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                TextButton(onClick = onRegister) { Text(tr("Create an account"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
            }
            Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(Lucide.Building, null, Modifier.size(16.dp).padding(top = 2.dp), tint = c.subtle)
                Text(tr("Joining your company? Open the link your administrator shared."), style = MaterialTheme.typography.bodySmall, color = c.subtle, textAlign = TextAlign.Start)
            }
            TextButton(onClick = { pasteOpen = true }) {
                Icon(Lucide.Link, null, Modifier.size(16.dp), tint = c.brandStrong)
                Text(tr("Paste join link"), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
            }
        }
    }
    if (pasteOpen) PasteJoinLinkDialog(onDismiss = { pasteOpen = false }, onToken = { pasteOpen = false; onJoinToken(it) })
}
