package co.tay.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.layout.size
import co.tay.app.feature.join.PasteJoinLinkDialog
import com.composables.icons.lucide.Link
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppResult
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.PasswordField
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.RegisterResult
import co.tay.app.feature.auth.components.AuthHeading
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.auth.components.PasswordStrength
import co.tay.app.feature.auth.components.TermsCheckbox
import co.tay.app.feature.auth.components.rememberMoveFocusDown
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import com.composables.icons.lucide.Phone
import com.composables.icons.lucide.User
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

data class RegisterUiState(
    val name: String = "",
    val email: String = "",
    val confirmEmail: String = "",
    val phone: String = "",
    val confirmPhone: String = "",
    val password: String = "",
    val confirmPassword: String = "",
    val accepted: Boolean = false,
    val fields: Map<String, String> = emptyMap(),
    val error: String? = null,
    val busy: Boolean = false,
)

sealed interface RegisterEffect {
    /** Account created, a verification code was sent. */
    data class OpenOtp(val challenge: OtpChallenge, val email: String) : RegisterEffect
}

@HiltViewModel
class RegisterViewModel @Inject constructor(private val auth: AuthRepository) : ViewModel() {
    private val _state = MutableStateFlow(RegisterUiState())
    val state: StateFlow<RegisterUiState> = _state.asStateFlow()
    private val _effects = Channel<RegisterEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    fun onName(v: String) = _state.update { it.copy(name = v, fields = it.fields - "name") }
    fun onEmail(v: String) = _state.update { it.copy(email = v, fields = it.fields - "email") }
    fun onConfirmEmail(v: String) = _state.update { it.copy(confirmEmail = v, fields = it.fields - "confirmEmail") }
    fun onPhone(v: String) = _state.update { it.copy(phone = v, fields = it.fields - "phone") }
    fun onConfirmPhone(v: String) = _state.update { it.copy(confirmPhone = v, fields = it.fields - "confirmPhone") }
    fun onPassword(v: String) = _state.update { it.copy(password = v, fields = it.fields - "password") }
    fun onConfirmPassword(v: String) = _state.update { it.copy(confirmPassword = v, fields = it.fields - "confirmPassword") }
    fun onAccepted(v: Boolean) = _state.update { it.copy(accepted = v, fields = it.fields - "terms") }

    companion object {
        fun validate(s: RegisterUiState): Map<String, String> = buildMap {
            if (s.name.isBlank()) put("name", tr("Name is required"))
            AuthValidation.phoneIssue(s.phone)?.let { put("phone", it) }
            // Everything typed twice must match, so a typo cannot lock someone out of their own account.
            if ("phone" !in this && !AuthValidation.phonesMatch(s.phone, s.confirmPhone)) {
                put("confirmPhone", if (s.confirmPhone.isBlank()) tr("Enter your phone number again") else tr("Phone numbers do not match"))
            }
            if (s.email.isNotBlank() && !AuthValidation.isEmail(s.email)) put("email", tr("Enter a valid email"))
            else if (s.email.isNotBlank() && !AuthValidation.emailsMatch(s.email, s.confirmEmail)) {
                put("confirmEmail", if (s.confirmEmail.isBlank()) tr("Enter your email again") else tr("Emails do not match"))
            }
            if (!PasswordRules.isValid(s.password)) put("password", tr("Password does not meet all the requirements below"))
            else if (s.password != s.confirmPassword) put("confirmPassword", if (s.confirmPassword.isEmpty()) tr("Enter your password again") else tr("Passwords do not match"))
            if (!s.accepted) put("terms", tr("Please accept the Terms of Use and Privacy Policy"))
        }
    }

    fun submit() {
        val s = _state.value
        if (s.busy) return
        val f = validate(s)
        _state.update { it.copy(fields = f, error = null) }
        if (f.isNotEmpty()) return
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            val email = s.email.trim()
            when (val r = auth.register(s.name.trim(), email.ifEmpty { null }, s.phone.trim(), s.password)) {
                is AppResult.Success -> {
                    _state.update { it.copy(busy = false) }
                    // SignedIn: the session is stored, so the app root moves on by itself. Otherwise ask for the code.
                    when (val result = r.value) {
                        RegisterResult.SignedIn -> Unit
                        is RegisterResult.VerifyCode -> _effects.send(RegisterEffect.OpenOtp(result.challenge, email))
                    }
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
fun RegisterScreen(
    onBack: () -> Unit,
    onOtp: (OtpChallenge, String) -> Unit,
    onSignIn: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
    onJoinToken: (String) -> Unit,
    vm: RegisterViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(vm) {
        vm.effects.collect { e -> when (e) { is RegisterEffect.OpenOtp -> onOtp(e.challenge, e.email) } }
    }
    RegisterContent(state, vm, onBack, onSignIn, onOpenLink, onJoinToken)
}

@Composable
private fun RegisterContent(state: RegisterUiState, vm: RegisterViewModel, onBack: () -> Unit, onSignIn: () -> Unit, onOpenLink: (AuthLink) -> Unit, onJoinToken: (String) -> Unit) {
    val c = TayTheme.colors
    var pasteOpen by rememberSaveable { mutableStateOf(false) }
    val next = rememberMoveFocusDown()
    AuthScaffold(onBack = onBack, onOpenLink = onOpenLink) {
        AuthHeading(tr("Create your account"), subtitle = tr("Start capturing tasks by voice or form. It takes less than a minute."))
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            state.error?.let { FormAlert(it) }
            TayTextField(state.name, vm::onName, label = tr("Full name"), leadingIcon = Lucide.User, required = true, error = state.fields["name"], onImeAction = next, enabled = !state.busy)
            TayTextField(
                state.phone, vm::onPhone, label = tr("Phone"), placeholder = "+91 98765 43210", leadingIcon = Lucide.Phone, required = true, error = state.fields["phone"],
                keyboardType = KeyboardType.Phone, onImeAction = next, enabled = !state.busy,
            )
            TayTextField(
                state.confirmPhone, vm::onConfirmPhone, label = tr("Confirm phone number"), placeholder = tr("Type the same number again"), leadingIcon = Lucide.Phone,
                required = true, error = state.fields["confirmPhone"], keyboardType = KeyboardType.Phone, onImeAction = next, enabled = !state.busy,
            )
            TayTextField(
                state.email, vm::onEmail, label = tr("Email (optional)"), leadingIcon = Lucide.Mail, error = state.fields["email"],
                hint = tr("Optional. Use it to sign in or reset your password."), keyboardType = KeyboardType.Email, onImeAction = next, enabled = !state.busy,
            )
            if (state.email.isNotBlank()) {
                TayTextField(
                    state.confirmEmail, vm::onConfirmEmail, label = tr("Confirm email"), placeholder = tr("Type the same email again"), leadingIcon = Lucide.Mail,
                    required = true, error = state.fields["confirmEmail"], keyboardType = KeyboardType.Email, onImeAction = next, enabled = !state.busy,
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PasswordField(state.password, vm::onPassword, error = state.fields["password"], imeAction = ImeAction.Next, onImeAction = next)
                PasswordStrength(state.password)
            }
            PasswordField(state.confirmPassword, vm::onConfirmPassword, label = tr("Confirm password"), error = state.fields["confirmPassword"], imeAction = ImeAction.Done, onImeAction = vm::submit)
            TermsCheckbox(state.accepted, vm::onAccepted, onOpenLink, error = state.fields["terms"])
            TayButton(tr("Create account"), vm::submit, Modifier.fillMaxWidth(), size = ButtonSize.Lg, loading = state.busy)
        }
        Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            Text(tr("Already have an account?"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            TextButton(onClick = onSignIn) { Text(tr("Sign in"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            TextButton(onClick = { pasteOpen = true }) {
                Icon(Lucide.Link, null, Modifier.size(16.dp), tint = c.brandStrong)
                Text(tr("Joining a company? Paste join link"), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
            }
        }
    }
    if (pasteOpen) PasteJoinLinkDialog(onDismiss = { pasteOpen = false }, onToken = { pasteOpen = false; onJoinToken(it) })
}
