package co.tay.app.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.components.buildReportRoleSuggestions
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.utilities.patch
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.NotificationPrefs
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.User
import co.tay.app.data.remote.dto.UpsertCategoryRequest
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.feature.capture.VoiceLanguages
import co.tay.app.domain.repository.OrgRepository
import co.tay.app.domain.repository.SyncRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class CategoriesState(
    val loading: Boolean = true,
    val items: List<Category> = emptyList(),
    val error: ApiError? = null,
    val form: CategoryForm? = null,
    val deleting: Category? = null,
    val deleteBusy: Boolean = false,
    val deleteError: String? = null,
)

data class SettingsUiState(
    val user: User? = null,
    val org: Organization? = null,
    val prefs: UiPrefs = UiPrefs(),
    val profile: ProfileForm = ProfileForm("", "", null),
    val profileErrors: Map<String, String> = emptyMap(),
    val profileError: String? = null,
    val savingProfile: Boolean = false,
    val language: String = "en-IN",
    val timezone: String = "UTC",
    val prefsError: String? = null,
    val savingPrefs: Boolean = false,
    val notif: NotificationPrefs = NotificationPrefs(),
    val notifSaving: NotificationKey? = null,
    val pendingChanges: Int = 0,
    val simulatedOffline: Boolean = false,
    val categories: CategoriesState = CategoriesState(),
    val voice: VoiceSettingsState = VoiceSettingsState(),
) {
    /** The voice-language selector value: a missing saved value means Auto. */
    val voiceLanguage: String get() = VoiceLanguages.selection(prefs.voiceLanguage)
    val profileDirty: Boolean get() = user != null && profile.dirty(user)
    val prefsDirty: Boolean get() = user != null && (language != user.language || timezone != user.timezone)
}

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val auth: AuthRepository,
    private val org: OrgRepository,
    private val session: SessionManager,
    private val prefs: UserPreferences,
    private val monitor: NetworkMonitor,
    private val sync: SyncRepository,
    private val messenger: AppMessenger,
    private val ai: AiRepository,
    lookup: LookupRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(SettingsUiState(simulatedOffline = monitor.simulatedOffline.value))
    val state: StateFlow<SettingsUiState> = _state.asStateFlow()
    val reportSuggestions: StateFlow<List<String>> = combine(lookup.designations, lookup.people) { des, ppl ->
        buildReportRoleSuggestions(session.currentUser?.id, des, ppl)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    init {
        viewModelScope.launch { lookup.load() }
        session.currentUser?.let { u -> _state.update { it.copy(user = u, profile = ProfileForm.of(u), language = u.language, timezone = u.timezone, notif = u.notificationPrefs, org = session.organizationFlow.value) } }
        viewModelScope.launch {
            session.user.collect { u ->
                if (u != null) _state.update { s ->
                    // Keep unsaved edits; otherwise follow the server copy (e.g. after another save).
                    s.copy(
                        user = u, profile = if (s.profileDirty) s.profile else ProfileForm.of(u),
                        language = if (s.prefsDirty) s.language else u.language, timezone = if (s.prefsDirty) s.timezone else u.timezone,
                        notif = if (s.notifSaving != null) s.notif else u.notificationPrefs,
                    )
                }
            }
        }
        viewModelScope.launch { session.organizationFlow.collect { o -> _state.update { it.copy(org = o) } } }
        viewModelScope.launch { prefs.flow.collect { p -> _state.update { it.copy(prefs = p) } } }
        viewModelScope.launch { sync.pendingCount.collect { n -> _state.update { it.copy(pendingChanges = n) } } }
        viewModelScope.launch { monitor.simulatedOffline.collect { v -> _state.update { it.copy(simulatedOffline = v) } } }
    }

    private fun message(e: ApiError) = if (e.kind == ErrorKind.Offline || e.kind == ErrorKind.Network) tr("You're offline. Changes to settings need a connection.") else e.message

    // ---------------------------------------------------------------- profile

    fun editProfile(change: (ProfileForm) -> ProfileForm) = _state.update { it.copy(profile = change(it.profile), profileErrors = emptyMap(), profileError = null) }

    fun saveProfile() {
        val s = _state.value
        val user = s.user ?: return
        val errors = s.profile.validate()
        if (errors.isNotEmpty()) { _state.update { it.copy(profileErrors = errors) }; return }
        _state.update { it.copy(savingProfile = true, profileError = null, profileErrors = emptyMap()) }
        viewModelScope.launch {
            when (val r = auth.updateProfile(s.profile.toPatch(user))) {
                is AppResult.Success -> { messenger.success(tr("Profile updated")); _state.update { it.copy(savingProfile = false, profile = ProfileForm.of(r.value)) } }
                is AppResult.Failure -> _state.update { it.copy(savingProfile = false, profileErrors = r.error.fields, profileError = message(r.error)) }
            }
        }
    }

    // ---------------------------------------------------------------- language & region

    fun setLanguage(v: String) = _state.update { it.copy(language = v, prefsError = null) }
    fun setTimezone(v: String) = _state.update { it.copy(timezone = v, prefsError = null) }

    fun savePreferences() {
        val s = _state.value
        val user = s.user ?: return
        _state.update { it.copy(savingPrefs = true, prefsError = null) }
        viewModelScope.launch {
            val body = patch {
                if (s.language != user.language) set("language", s.language)
                if (s.timezone != user.timezone) set("timezone", s.timezone)
            }
            when (val r = auth.updateProfile(body)) {
                is AppResult.Success -> {
                    messenger.success(tr("Preferences saved")); _state.update { it.copy(savingPrefs = false) }
                }
                is AppResult.Failure -> _state.update { it.copy(savingPrefs = false, prefsError = message(r.error)) }
            }
        }
    }

    // ---------------------------------------------------------------- voice input

    /** The voice-language preference is per device and independent of the profile language. */
    fun setVoiceLanguage(code: String) { viewModelScope.launch { prefs.setVoiceLanguage(VoiceLanguages.selection(code)) } }

    fun loadSpeechConfig() {
        if (_state.value.voice.loading) return
        _state.update { it.copy(voice = it.voice.copy(loading = true, loadFailed = false, error = null)) }
        viewModelScope.launch {
            when (val r = ai.speechConfig()) {
                is AppResult.Success -> _state.update { it.copy(voice = it.voice.copy(config = r.value, loading = false)) }
                is AppResult.Failure -> _state.update { it.copy(voice = it.voice.copy(loading = false, loadFailed = true)) }
            }
        }
    }

    /** Allow ([granted] = true) or withdraw ([granted] = false) server speech transcription. */
    fun setSpeechConsent(granted: Boolean) {
        val config = _state.value.voice.config ?: return
        if (_state.value.voice.busy) return
        _state.update { it.copy(voice = it.voice.copy(busy = true, error = null)) }
        viewModelScope.launch {
            when (val r = ai.setSpeechConsent(granted, config.consent.version)) {
                is AppResult.Success -> {
                    messenger.success(if (granted) "Voice transcription allowed" else "Voice transcription turned off")
                    _state.update { it.copy(voice = it.voice.copy(config = config.copy(consent = r.value), busy = false)) }
                }
                is AppResult.Failure -> _state.update { it.copy(voice = it.voice.copy(busy = false, error = message(r.error))) }
            }
        }
    }

    // ---------------------------------------------------------------- notifications

    fun toggleNotification(key: NotificationKey, value: Boolean) {
        val before = _state.value.notif
        val next = key.set(before, value)
        _state.update { it.copy(notif = next, notifSaving = key) }
        viewModelScope.launch {
            when (val r = auth.updateProfile(patch { setJson("notificationPrefs", next.toJson()) })) {
                is AppResult.Success -> { messenger.success(tr("Notification preferences saved")); _state.update { it.copy(notifSaving = null, notif = r.value.notificationPrefs) } }
                is AppResult.Failure -> { messenger.error(tr("Could not save"), message(r.error)); _state.update { it.copy(notifSaving = null, notif = before) } }
            }
        }
    }

    // ---------------------------------------------------------------- appearance & developer

    fun setTheme(t: ThemePref) { viewModelScope.launch { prefs.setTheme(t) } }
    fun setUseOrgBranding(v: Boolean) { viewModelScope.launch { prefs.setUseOrgBranding(v) } }
    fun setSimulatedOffline(v: Boolean) = monitor.setSimulatedOffline(v)

    fun signOut(onDone: () -> Unit = {}) {
        viewModelScope.launch { auth.signOut(); onDone() }
    }

    // ---------------------------------------------------------------- personal categories

    private fun cats(change: (CategoriesState) -> CategoriesState) = _state.update { it.copy(categories = change(it.categories)) }

    fun loadCategories() {
        cats { it.copy(loading = it.items.isEmpty(), error = null) }
        viewModelScope.launch {
            when (val r = org.categories()) {
                is AppResult.Success -> cats { it.copy(loading = false, items = r.value) }
                is AppResult.Failure -> cats { it.copy(loading = false, error = r.error) }
            }
        }
    }

    fun newCategory() = cats { it.copy(form = CategoryForm()) }
    fun editCategory(c: Category) = cats { it.copy(form = CategoryForm.of(c)) }
    fun closeCategoryForm() = cats { if (it.form?.busy == true) it else it.copy(form = null) }
    fun editCategoryForm(change: (CategoryForm) -> CategoryForm) = cats { it.copy(form = it.form?.let { f -> change(f).copy(errors = emptyMap(), error = null) }) }

    fun saveCategory() {
        val f = _state.value.categories.form ?: return
        val errors = f.validate()
        if (errors.isNotEmpty()) { cats { it.copy(form = f.copy(errors = errors)) }; return }
        cats { it.copy(form = f.copy(busy = true, error = null, errors = emptyMap())) }
        viewModelScope.launch {
            val prefix = f.normalizedPrefix
            val result: AppResult<Category> = f.editing?.let { e ->
                org.updateCategory(e.id, patch { set("name", f.name.trim()); set("type", CategoryRules.wire(f.type)); set("prefix", prefix); set("color", f.color) })
            } ?: org.createCategory(UpsertCategoryRequest(f.name.trim(), f.type, prefix, f.color))
            when (result) {
                is AppResult.Success -> { messenger.success(if (f.editing != null) tr("Category updated") else tr("Category created"), "${f.name.trim()} ($prefix)"); cats { it.copy(form = null) }; loadCategories() }
                is AppResult.Failure -> cats { it.copy(form = f.copy(busy = false, errors = result.error.fields, error = if (result.error.fields.isEmpty()) message(result.error) else null)) }
            }
        }
    }

    fun toggleCategory(c: Category) {
        viewModelScope.launch {
            when (val r = org.updateCategory(c.id, patch { set("active", !c.active) })) {
                is AppResult.Success -> loadCategories()
                is AppResult.Failure -> messenger.error(tr("Could not update category"), message(r.error))
            }
        }
    }

    fun askDeleteCategory(c: Category) = cats { it.copy(deleting = c, deleteError = null) }
    fun cancelDeleteCategory() = cats { if (it.deleteBusy) it else it.copy(deleting = null, deleteError = null) }

    fun confirmDeleteCategory() {
        val c = _state.value.categories.deleting ?: return
        cats { it.copy(deleteBusy = true, deleteError = null) }
        viewModelScope.launch {
            when (val r = org.deleteCategory(c.id)) {
                is AppResult.Success -> { messenger.success(tr("Category deleted"), c.name); cats { it.copy(deleting = null, deleteBusy = false) }; loadCategories() }
                is AppResult.Failure -> cats { it.copy(deleteBusy = false, deleteError = message(r.error)) }
            }
        }
    }
}
