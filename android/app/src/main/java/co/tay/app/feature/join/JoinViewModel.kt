package co.tay.app.feature.join

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.data.remote.dto.JoinInfoResponse
import co.tay.app.data.remote.dto.JoinRequest
import co.tay.app.data.remote.dto.NewDesignation
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.HierarchyRepository
import co.tay.app.feature.auth.AuthValidation
import co.tay.app.feature.auth.toFormError
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** Marker value for the "My post isn't listed" choice. */
const val NEW_POST = "__new_post__"

data class JoinForm(
    val name: String = "",
    val email: String = "",
    val phone: String = "",
    val password: String = "",
    val confirm: String = "",
    /** A designation id, [NEW_POST], or null (nothing chosen). */
    val post: String? = null,
    val newName: String = "",
    val newParentId: String? = null,
    val departmentId: String? = null,
    /** YYYY-MM-DD */
    val dateOfBirth: String? = null,
    /** YYYY-MM-DD */
    val joinedOn: String? = null,
    val accepted: Boolean = false,
)

data class JoinUiState(
    val token: String = "",
    val info: Loadable<JoinInfoResponse> = Loadable.Loading,
    /** The link is unknown / turned off (HTTP 404). */
    val invalidLink: Boolean = false,
    val form: JoinForm = JoinForm(),
    val fields: Map<String, String> = emptyMap(),
    /** The email already has an account: the password must be that account's. */
    val existingAccount: Boolean = false,
    val error: String? = null,
    val busy: Boolean = false,
)

sealed interface JoinEffect {
    data class OpenOtp(val challenge: OtpChallenge, val email: String, val token: String) : JoinEffect
    data class Submitted(val organizationName: String) : JoinEffect
}

/** The public company join page: loads the link, validates the form like the web and handles the three join outcomes. */
@HiltViewModel
class JoinViewModel @Inject constructor(
    handle: SavedStateHandle,
    private val hierarchy: HierarchyRepository,
    private val auth: AuthRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(JoinUiState(token = handle.get<String>("token").orEmpty()))
    val state: StateFlow<JoinUiState> = _state.asStateFlow()
    private val _effects = Channel<JoinEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    init { load() }

    fun load() {
        _state.update { it.copy(info = Loadable.Loading, invalidLink = false) }
        viewModelScope.launch {
            when (val r = hierarchy.joinInfo(_state.value.token)) {
                is AppResult.Success -> _state.update { it.copy(info = Loadable.Content(r.value)) }
                is AppResult.Failure -> _state.update {
                    it.copy(info = Loadable.Failed(r.error), invalidLink = r.error.kind == ErrorKind.NotFound || r.error.status == 404)
                }
            }
        }
    }

    private fun edit(clear: String? = null, block: (JoinForm) -> JoinForm) =
        _state.update { it.copy(form = block(it.form), fields = if (clear != null) it.fields - clear else it.fields) }

    fun onName(v: String) = edit("name") { it.copy(name = v) }
    fun onEmail(v: String) { edit("email") { it.copy(email = v) }; _state.update { it.copy(existingAccount = false) } }
    fun onPhone(v: String) = edit("phone") { it.copy(phone = v) }
    fun onPassword(v: String) { edit("password") { it.copy(password = v) }; _state.update { it.copy(existingAccount = false) } }
    fun onConfirm(v: String) = edit("confirm") { it.copy(confirm = v) }
    fun onPost(id: String?) = edit("post") { it.copy(post = id) }
    fun onNewName(v: String) = edit("newName") { it.copy(newName = v) }
    fun onNewParent(id: String?) = edit("newParentId") { it.copy(newParentId = id) }
    fun onDepartment(id: String?) = edit("departmentId") { it.copy(departmentId = id) }
    fun onDateOfBirth(v: String?) = edit("dateOfBirth") { it.copy(dateOfBirth = v) }
    fun onJoinedOn(v: String?) = edit("joinedOn") { it.copy(joinedOn = v) }
    fun onAccepted(v: Boolean) = edit("terms") { it.copy(accepted = v) }

    companion object {
        /** Same rules as the web JoinPage. [today] is `YYYY-MM-DD`. */
        fun validate(f: JoinForm, signedIn: Boolean, today: String = LocalDate.now().toString()): Map<String, String> = buildMap {
            if (!signedIn) {
                if (f.name.isBlank()) put("name", tr("Name is required"))
                if (!AuthValidation.isEmail(f.email)) put("email", tr("Enter a valid email"))
                if (!AuthValidation.isPhoneOrBlank(f.phone)) put("phone", tr("Enter a valid phone number"))
                if (f.password.isEmpty()) put("password", tr("Password is required"))
                if (f.confirm != f.password) put("confirm", tr("Passwords do not match"))
                if (!f.accepted) put("terms", tr("Please accept the Terms of Use and Privacy Policy"))
            }
            if (f.post == null) put("post", tr("Choose your post"))
            else if (f.post == NEW_POST && f.newName.isBlank()) put("newName", tr("Enter the name of your post"))
            val dob = f.dateOfBirth
            val joined = f.joinedOn
            if (dob != null && dob > today) put("dateOfBirth", tr("Date of birth can’t be in the future"))
            if (joined != null && joined > today) put("joinedOn", tr("Joining date can’t be in the future"))
            else if (joined != null && dob != null && joined <= dob) put("joinedOn", tr("Joining date must be after your date of birth"))
        }

        fun buildRequest(f: JoinForm, signedIn: Boolean) = JoinRequest(
            name = if (signedIn) null else f.name.trim(),
            email = if (signedIn) null else f.email.trim(),
            phone = if (signedIn) null else f.phone.trim().ifEmpty { null },
            password = if (signedIn) null else f.password,
            designationId = if (f.post == NEW_POST) null else f.post,
            newDesignation = if (f.post == NEW_POST) NewDesignation(f.newName.trim(), f.newParentId) else null,
            departmentId = f.departmentId,
            dateOfBirth = f.dateOfBirth,
            joinedOn = f.joinedOn,
        )

        /** Server field names → form field keys. */
        fun mapServerFields(fields: Map<String, String>): Map<String, String> {
            val next = fields.toMutableMap()
            fields["newDesignation.name"]?.let { next["newName"] = it }
            fields["newDesignation.parentId"]?.let { next["newParentId"] = it }
            fields["designationId"]?.let { next["post"] = it }
            return next
        }
    }

    /** [signedIn]: joining with the current account (no name/email/password are sent). */
    fun submit(signedIn: Boolean) {
        val s = _state.value
        val info = (s.info as? Loadable.Content)?.data ?: return
        if (s.busy) return
        val blocked = info.designations.isEmpty() && !info.allowNewDesignations
        if (blocked) return
        val f = validate(s.form, signedIn)
        _state.update { it.copy(fields = f, error = if (f.isEmpty()) null else tr("Please fix the highlighted fields.")) }
        if (f.isNotEmpty()) return
        _state.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = hierarchy.join(s.token, buildRequest(s.form, signedIn))) {
                is AppResult.Success -> handleJoined(r.value, info.organization.name, signedIn, s.form.email.trim())
                is AppResult.Failure -> onJoinFailed(r.error, signedIn)
            }
        }
    }

    private suspend fun handleJoined(res: co.tay.app.data.remote.dto.JoinResponse, org: String, signedIn: Boolean, email: String) {
        when (res.kind) {
            "otp" -> {
                val challenge = res.otpChallenge()
                _state.update { it.copy(busy = false) }
                if (challenge != null) _effects.send(JoinEffect.OpenOtp(challenge, email, _state.value.token))
                else _state.update { it.copy(error = tr("Something went wrong. Please try again.")) }
            }
            "session" -> {
                // The repository has stored the session; AppRoot redirects to the right home.
                messenger.success(tr("Welcome to {org}", "org" to org), tr("You’ve joined the workspace."))
                _state.update { it.copy(busy = false) }
            }
            else -> {
                // Pending accounts have no access until approved, so drop any local session.
                if (signedIn) auth.signOut()
                _state.update { it.copy(busy = false) }
                _effects.send(JoinEffect.Submitted(res.organizationName ?: org))
            }
        }
    }

    private fun onJoinFailed(e: ApiError, signedIn: Boolean) {
        val fe = e.toFormError()
        val next = mapServerFields(fe.fields).toMutableMap()
        if (e.kind == ErrorKind.Unauthenticated && !signedIn) {
            // An existing email: the password has to match that account.
            next["password"] = e.message.ifBlank { tr("Incorrect password for this email.") }
            _state.update { it.copy(busy = false, fields = next, existingAccount = true, error = null) }
        } else {
            _state.update { it.copy(busy = false, fields = next, error = fe.message ?: tr("Please fix the highlighted fields.")) }
        }
    }

    fun signOut() { viewModelScope.launch { auth.signOut() } }
}
