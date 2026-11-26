package co.tay.app.feature.staticpages

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.feature.auth.AuthValidation
import co.tay.app.feature.auth.toFormError
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class ContactUiState(
    val name: String = "",
    val email: String = "",
    val subject: String = "",
    val message: String = "",
    val fields: Map<String, String> = emptyMap(),
    val error: String? = null,
    val busy: Boolean = false,
    /** The `SUP-XXXXXX` ticket reference once the message was sent. */
    val reference: String? = null,
    /** Address the confirmation was sent to. */
    val sentTo: String = "",
    val prefilled: Boolean = false,
)

/** The support-ticket form (web `ContactForm`). Works signed-out; signed-in users get name and email prefilled. */
@HiltViewModel
class ContactViewModel @Inject constructor(
    private val auth: AuthRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(ContactUiState())
    val state: StateFlow<ContactUiState> = _state.asStateFlow()

    private var accountName = ""
    private var accountEmail = ""

    /** Fills name and email from the signed-in account, once (does not overwrite what the user already typed). */
    fun prefill(name: String?, email: String?) {
        if (_state.value.prefilled) return
        accountName = name.orEmpty()
        accountEmail = email.orEmpty()
        _state.update {
            it.copy(
                prefilled = true,
                name = if (it.name.isEmpty()) accountName else it.name,
                email = if (it.email.isEmpty()) accountEmail else it.email,
            )
        }
    }

    fun onName(v: String) = _state.update { it.copy(name = v, fields = it.fields - "name") }
    fun onEmail(v: String) = _state.update { it.copy(email = v, fields = it.fields - "email") }
    fun onSubject(v: String) = _state.update { it.copy(subject = v, fields = it.fields - "subject") }
    fun onMessage(v: String) = _state.update { it.copy(message = v, fields = it.fields - "message") }

    companion object {
        fun validate(s: ContactUiState): Map<String, String> = buildMap {
            if (s.name.isBlank()) put("name", tr("Name is required"))
            if (!AuthValidation.isEmail(s.email)) put("email", tr("Enter a valid email"))
            if (s.subject.isEmpty()) put("subject", tr("Choose a subject"))
            if (s.message.trim().length < 10) put("message", tr("Tell us a bit more (10+ characters)"))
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
            when (val r = auth.submitSupportTicket(s.name.trim(), s.email.trim(), s.subject, s.message.trim())) {
                is AppResult.Success -> {
                    _state.update { it.copy(busy = false, reference = r.value.reference, sentTo = s.email.trim()) }
                    messenger.success(tr("Message sent"), tr("Reference {reference}", "reference" to r.value.reference))
                }
                is AppResult.Failure -> {
                    val e = r.error
                    val message = if (e.isConnectivity) tr("You’re offline. Reconnect and try again, or email us directly.") else e.message
                    _state.update { it.copy(busy = false, fields = e.fields, error = message) }
                }
            }
        }
    }

    /** "Send another message": clears the form back to the account defaults. */
    fun sendAnother() = _state.update {
        ContactUiState(name = accountName, email = accountEmail, prefilled = true)
    }
}
