package co.tay.app.feature.admin.org

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.core.session.SessionManager
import co.tay.app.domain.model.CarryPeriod
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.User
import co.tay.app.domain.model.WhitelistEntry
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

enum class OrgTab {
    Profile, Branding, Whitelist, Carry;

    val label: String get() = when (this) { Profile -> tr("Profile"); Branding -> tr("Branding"); Whitelist -> tr("Application whitelist"); Carry -> tr("Carry-forward & aging") }

    companion object {
        /** web OrganizationPage: profile and carry-forward need org.manage, branding and whitelist need branding.manage. */
        fun visible(user: User?): List<OrgTab> = listOfNotNull(
            if (user?.can(Perm.ORG_MANAGE) == true) Profile else null,
            if (user?.can(Perm.BRANDING_MANAGE) == true) Branding else null,
            if (user?.can(Perm.BRANDING_MANAGE) == true) Whitelist else null,
            if (user?.can(Perm.ORG_MANAGE) == true) Carry else null,
        )
    }
}

data class WhitelistEditor(val editingId: String?, val name: String = "", val identifier: String = "", val errors: Map<String, String> = emptyMap())

data class OrgUiState(
    val load: Loadable<Organization> = Loadable.Loading,
    val tabs: List<OrgTab> = emptyList(),
    val tab: OrgTab? = null,
    val profile: ProfileDraft = ProfileDraft(),
    val branding: BrandingDraft = BrandingDraft(),
    val whitelist: List<WhitelistEntry> = emptyList(),
    val carry: CarryDraft = CarryDraft(),
    val errors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
    val logoBusy: Boolean = false,
    val wlEditor: WhitelistEditor? = null,
    val removing: WhitelistEntry? = null,
) {
    val org: Organization? get() = load.dataOrNull
    val dirty: Boolean
        get() {
            val o = org ?: return false
            return when (tab) {
                OrgTab.Profile -> ProfileRules.isDirty(o, profile)
                OrgTab.Branding -> BrandingRules.isDirty(o.branding, branding)
                OrgTab.Whitelist -> whitelist != o.whitelist
                OrgTab.Carry -> CarryRules.isDirty(o.carryForward, carry)
                null -> false
            }
        }
}

@HiltViewModel
class OrganizationViewModel @Inject constructor(
    private val repo: OrgRepository,
    private val logos: LogoEncoder,
    session: SessionManager,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val tabs = OrgTab.visible(session.currentUser)
    private val _state = MutableStateFlow(OrgUiState(tabs = tabs, tab = tabs.firstOrNull()))
    val state: StateFlow<OrgUiState> = _state.asStateFlow()

    init { refresh() }

    fun refresh() {
        _state.update { s -> s.copy(load = s.org?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = repo.organization()) {
                is AppResult.Success -> _state.update { s ->
                    // First load seeds every draft; later refreshes keep unsaved edits.
                    if (s.org == null) seed(s.copy(load = Loadable.Content(r.value)), r.value) else s.copy(load = Loadable.Content(r.value))
                }
                is AppResult.Failure -> {
                    val hadData = _state.value.org != null
                    _state.update { s -> s.copy(load = s.org?.let { Loadable.Content(it) } ?: Loadable.Failed(r.error)) }
                    if (hadData) messenger.error(r.error)
                }
            }
        }
    }

    private fun seed(s: OrgUiState, o: Organization) = s.copy(
        profile = ProfileRules.draftOf(o), branding = BrandingRules.draftOf(o.branding), whitelist = o.whitelist, carry = CarryRules.draftOf(o.carryForward),
    )

    fun selectTab(t: OrgTab) = _state.update { if (t in it.tabs) it.copy(tab = t, errors = emptyMap()) else it }

    // ---- drafts
    fun onProfile(f: (ProfileDraft) -> ProfileDraft, field: String? = null) = _state.update { s -> s.copy(profile = f(s.profile), errors = if (field != null) s.errors - field else s.errors) }
    fun onBranding(f: (BrandingDraft) -> BrandingDraft, field: String? = null) = _state.update { s -> s.copy(branding = f(s.branding), errors = if (field != null) s.errors - field else s.errors) }
    fun onColor(v: String) = onBranding({ it.copy(color = Hex.normalize(v)) }, "primaryColor")
    fun onCarry(f: (CarryDraft) -> CarryDraft) = _state.update { s -> s.copy(carry = f(s.carry), errors = s.errors - "agingThreshold") }
    fun setCarryPeriod(p: CarryPeriod) = onCarry { it.copy(period = p) }
    fun removeLogo() = onBranding({ it.copy(logo = null) }, "logo")

    /** Reset the current tab's draft to what is stored. */
    fun reset() = _state.update { s ->
        val o = s.org ?: return@update s
        when (s.tab) {
            OrgTab.Profile -> s.copy(profile = ProfileRules.draftOf(o), errors = emptyMap())
            OrgTab.Branding -> s.copy(branding = BrandingRules.draftOf(o.branding), errors = emptyMap())
            OrgTab.Whitelist -> s.copy(whitelist = o.whitelist, errors = emptyMap())
            OrgTab.Carry -> s.copy(carry = CarryRules.draftOf(o.carryForward), errors = emptyMap())
            null -> s
        }
    }

    // ---- logo
    fun pickLogo(uri: String) {
        if (_state.value.logoBusy) return
        _state.update { it.copy(logoBusy = true, errors = it.errors - "logo") }
        viewModelScope.launch {
            when (val r = logos.encode(uri)) {
                is LogoResult.Ok -> _state.update { it.copy(logoBusy = false, branding = it.branding.copy(logo = r.dataUrl)) }
                is LogoResult.Error -> _state.update { it.copy(logoBusy = false, errors = it.errors + ("logo" to r.message)) }
            }
        }
    }

    // ---- whitelist editing (kept locally until "Save changes")
    fun openAddEntry() = _state.update { it.copy(wlEditor = WhitelistEditor(null)) }
    fun openEditEntry(w: WhitelistEntry) = _state.update { it.copy(wlEditor = WhitelistEditor(w.id, w.name, w.identifier)) }
    fun closeEntryEditor() = _state.update { it.copy(wlEditor = null) }
    fun onEntryName(v: String) = _state.update { s -> s.copy(wlEditor = s.wlEditor?.copy(name = v, errors = s.wlEditor.errors - "name")) }
    fun onEntryIdentifier(v: String) = _state.update { s -> s.copy(wlEditor = s.wlEditor?.copy(identifier = v, errors = s.wlEditor.errors - "identifier")) }

    fun commitEntry() {
        val s = _state.value
        val e = s.wlEditor ?: return
        val errors = WhitelistRules.validate(e.name, e.identifier, s.whitelist, e.editingId)
        if (errors.isNotEmpty()) { _state.update { it.copy(wlEditor = e.copy(errors = errors)) }; return }
        _state.update {
            it.copy(
                whitelist = if (e.editingId == null) WhitelistRules.add(it.whitelist, e.name, e.identifier) else WhitelistRules.edit(it.whitelist, e.editingId, e.name, e.identifier),
                wlEditor = null,
            )
        }
    }

    fun toggleEntry(id: String, enabled: Boolean) = _state.update { it.copy(whitelist = WhitelistRules.toggle(it.whitelist, id, enabled)) }
    fun askRemoveEntry(w: WhitelistEntry) = _state.update { it.copy(removing = w) }
    fun cancelRemoveEntry() = _state.update { it.copy(removing = null) }
    fun confirmRemoveEntry() = _state.update { s -> s.removing?.let { s.copy(whitelist = WhitelistRules.remove(s.whitelist, it.id), removing = null) } ?: s }

    // ---- save
    fun save() {
        val s = _state.value
        val org = s.org ?: return
        val tab = s.tab ?: return
        if (s.saving) return
        val (errors, patch, title) = when (tab) {
            OrgTab.Profile -> Triple(ProfileRules.validate(s.profile), ProfileRules.patchOf(s.profile), tr("Organisation profile saved"))
            OrgTab.Branding -> Triple(BrandingRules.validate(s.branding), BrandingRules.patchOf(org.branding, s.branding), tr("Branding updated"))
            OrgTab.Whitelist -> Triple(emptyMap(), WhitelistRules.patchOf(s.whitelist), tr("Application whitelist saved"))
            OrgTab.Carry -> Triple(CarryRules.validate(s.carry), CarryRules.patchOf(s.carry), tr("Carry-forward settings saved"))
        }
        if (errors.isNotEmpty()) { _state.update { it.copy(errors = errors) }; return }
        _state.update { it.copy(saving = true, errors = emptyMap()) }
        viewModelScope.launch {
            // The repository also publishes the new organisation to the session, so the app theme/branding updates instantly.
            when (val r = repo.updateOrganization(patch)) {
                is AppResult.Success -> {
                    val saved = r.value
                    messenger.success(title)
                    _state.update { cur ->
                        val next = cur.copy(load = Loadable.Content(saved), saving = false, errors = emptyMap())
                        when (tab) {
                            OrgTab.Profile -> next.copy(profile = ProfileRules.draftOf(saved))
                            OrgTab.Branding -> next.copy(branding = BrandingRules.draftOf(saved.branding))
                            OrgTab.Whitelist -> next.copy(whitelist = saved.whitelist)
                            OrgTab.Carry -> next.copy(carry = CarryRules.draftOf(saved.carryForward))
                        }
                    }
                }
                is AppResult.Failure -> {
                    val f = r.error.fields
                    val mapped = f + mapOf(
                        "primaryColor" to (f["branding.primaryColor"] ?: f["primaryColor"]).orEmpty(),
                        "appName" to (f["branding.appName"] ?: f["appName"]).orEmpty(),
                        "logo" to (f["branding.logoDataUrl"] ?: f["logoDataUrl"]).orEmpty(),
                        "agingThreshold" to (f["carryForward.agingThreshold"] ?: f["agingThreshold"]).orEmpty(),
                    ).filterValues { it.isNotEmpty() }
                    _state.update { it.copy(saving = false, errors = mapped) }
                    messenger.error(failureTitle(tab), r.error.message)
                }
            }
        }
    }

    private fun failureTitle(t: OrgTab) = when (t) {
        OrgTab.Profile -> tr("Could not save profile")
        OrgTab.Branding -> tr("Could not save branding")
        OrgTab.Whitelist -> tr("Could not save whitelist")
        OrgTab.Carry -> tr("Could not save settings")
    }
}
