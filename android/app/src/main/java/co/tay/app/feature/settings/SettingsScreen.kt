package co.tay.app.feature.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.BuildConfig
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ReportsToField
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.SystemRole
import co.tay.app.core.voice.DisclosureBody
import co.tay.app.feature.capture.VoiceLanguages
import com.composables.icons.lucide.Calendar
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.ExternalLink
import com.composables.icons.lucide.FileText
import com.composables.icons.lucide.FolderTree
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.LifeBuoy
import com.composables.icons.lucide.Link
import com.composables.icons.lucide.LogOut
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Monitor
import com.composables.icons.lucide.Moon
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Save
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.Sun
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.WifiOff
import com.composables.icons.lucide.FlaskConical
import co.tay.app.core.i18n.tr
import co.tay.app.core.utilities.BrandName

enum class SettingsTab {
    Profile, Preferences, Notifications, Categories, Integrations, Account, About, Developer;

    val label: String get() = when (this) {
        Profile -> tr("Profile"); Preferences -> tr("Preferences"); Notifications -> tr("Notifications"); Categories -> tr("Categories")
        Integrations -> tr("Integrations"); Account -> tr("Account"); About -> tr("About"); Developer -> tr("Developer tools")
    }
}

/** The developer tab is for non-production builds only (the web shows it only against the mock API). */
val showDeveloperTools: Boolean get() = BuildConfig.DEBUG || BuildConfig.ENV_NAME != "prod"

@Composable
fun SettingsScreen(onOpenHelp: (String) -> Unit, onManageOrgCategories: () -> Unit, vm: SettingsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    var tabName by rememberSaveable { mutableStateOf(SettingsTab.Profile.name) }
    val tabs = SettingsTab.entries.filter { it != SettingsTab.Developer || showDeveloperTools }
    val tab = tabs.firstOrNull { it.name == tabName } ?: SettingsTab.Profile
    LaunchedEffect(tab) { if (tab == SettingsTab.Categories) vm.loadCategories() }

    ScreenScaffold(tr("Settings")) { padding ->
        ContentWidth(maxWidth = AppDimensions.FormMaxWidth + 160.dp) {
            Column(Modifier.fillMaxWidth().padding(padding).padding(horizontal = AppDimensions.gutter), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ChoiceChips(
                    options = tabs.map { Option(it, it.label) }, selected = setOf(tab), onToggle = { tabName = it.name }, scrollable = true,
                    modifier = Modifier.semantics { contentDescription = tr("Settings sections") },
                )
                Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    val user = state.user
                    if (user == null) InlineLoader()
                    else when (tab) {
                        SettingsTab.Profile -> ProfileTab(state, vm)
                        SettingsTab.Preferences -> PreferencesTab(state, vm)
                        SettingsTab.Notifications -> NotificationsTab(state, vm)
                        SettingsTab.Categories -> CategoriesTab(state, vm, onManageOrgCategories)
                        SettingsTab.Integrations -> IntegrationsTab()
                        SettingsTab.Account -> AccountTab(state, vm)
                        SettingsTab.About -> AboutTab(onOpenHelp)
                        SettingsTab.Developer -> DeveloperTab(state, vm)
                    }
                }
            }
        }
    }
}

@Composable
internal fun SettingsCard(title: String, subtitle: String? = null, footer: (@Composable () -> Unit)? = null, content: @Composable () -> Unit) {
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(title, Modifier.padding(start = 16.dp, top = 16.dp, end = 16.dp), subtitle = subtitle)
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) { content() }
            if (footer != null) { TayDivider(); Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { footer() } }
        }
    }
}

private fun roleLabel(r: SystemRole) = when (r) { SystemRole.Admin -> tr("Administrator"); SystemRole.Manager -> tr("Manager"); SystemRole.Employee -> tr("Employee"); SystemRole.Individual -> tr("Individual") }

// ---------------------------------------------------------------- profile

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProfileTab(state: SettingsUiState, vm: SettingsViewModel) {
    val user = state.user ?: return
    val c = TayTheme.colors
    val suggestions by vm.reportSuggestions.collectAsStateWithLifecycle()
    SettingsCard(
        tr("Profile"), tr("How you appear to teammates and in assignments."),
        footer = {
            state.profileError?.let { InfoBanner(it, tone = Tone.Danger) }
            TayButton(tr("Save changes"), vm::saveProfile, Modifier.fillMaxWidth(), loading = state.savingProfile, enabled = state.profileDirty, leadingIcon = Lucide.Save)
        },
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Avatar(user.name, user.avatarColor, size = 56.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(user.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    TayBadge(roleLabel(user.role), tone = Tone.Brand)
                    TayBadge(if (user.isBusiness) tr("Business account") else tr("Individual account"))
                    state.org?.let { TayBadge(it.name, tone = Tone.Info) }
                    user.designationName?.let { TayBadge(it) }
                }
            }
        }
        TayTextField(state.profile.name, { v -> vm.editProfile { it.copy(name = v) } }, label = tr("Full name"), required = true, error = state.profileErrors["name"], maxLength = 160)
        TayTextField(
            state.profile.phone, { v -> vm.editProfile { it.copy(phone = v) } }, label = tr("Phone"), keyboardType = KeyboardType.Phone,
            error = state.profileErrors["phone"], hint = tr("Used for SMS notifications."), maxLength = 40,
        )
        TayTextField(user.email, {}, label = tr("Email"), enabled = false, hint = if (user.email.isBlank()) tr("There is no email address on this account.") else tr("Contact support to change your sign-in email."))
        TayTextField(state.org?.name ?: "-", {}, label = tr("Organisation"), enabled = false, hint = if (state.org != null) tr("Managed by your administrator.") else tr("Individual accounts have no organisation."))
        if (user.isBusiness) TayTextField(user.designationName ?: tr("Not assigned"), {}, label = tr("Post"), enabled = false, hint = tr("Your position in the organisation hierarchy. Ask your administrator to change it."))
        TayTextField(
            state.profile.jobRole,
            { v -> vm.editProfile { it.copy(jobRole = v) } },
            label = tr("Your role / position"),
            placeholder = tr("e.g. Junior Developer"),
            maxLength = 120,
        )
        ReportsToField(
            value = state.profile.reportsTo,
            onValueChange = { v -> vm.editProfile { it.copy(reportsTo = v) } },
            suggestions = suggestions,
            label = tr("Reports to"),
            placeholder = tr("Select or type role (e.g. Senior Developer)"),
            maxLength = 160,
        )
        DateField(
            state.profile.dateOfBirth, { d -> vm.editProfile { it.copy(dateOfBirth = d) } }, label = tr("Date of birth"), maxDate = java.time.LocalDate.now(),
            error = state.profileErrors["dateOfBirth"], hint = if (user.isBusiness) tr("Optional. Only the day and month are shown to colleagues.") else tr("Optional."),
        )
        Text(
            user.joinedOn?.let { j -> state.org?.let { tr("Member since {date} · Joined {name} on {joined}", "date" to Format.date(user.createdAt), "name" to it.name, "joined" to Format.date(j)) } }
                ?: tr("Member since {date}", "date" to Format.date(user.createdAt)),
            style = MaterialTheme.typography.bodySmall, color = c.subtle,
        )
    }
}

// ---------------------------------------------------------------- preferences & appearance

@Composable
private fun PreferencesTab(state: SettingsUiState, vm: SettingsViewModel) {
    val c = TayTheme.colors
    val user = state.user ?: return
    val zones = remember(user.timezone) { TimeZones.options(user.timezone) }
    LanguagePreferenceCard()
    SettingsCard(
        tr("Language & region"), tr("Your preferred language for the account. Relative dates like “tomorrow” resolve in your time zone."),
        footer = {
            state.prefsError?.let { InfoBanner(it, tone = Tone.Danger) }
            TayButton(tr("Save preferences"), vm::savePreferences, Modifier.fillMaxWidth(), loading = state.savingPrefs, enabled = state.prefsDirty, leadingIcon = Lucide.Save)
        },
    ) {
        TayDropdown(VoiceLanguages.concrete.map { Option(it.code, it.label) }, state.language.takeIf { l -> VoiceLanguages.concrete.any { it.code == l } }, vm::setLanguage, label = tr("Preferred language"), placeholder = state.language)
        TayPickerField(
            options = (zones + state.timezone).distinct().map { Option(it, it.replace('_', ' ')) }, selected = setOf(state.timezone),
            onChange = { s -> s.firstOrNull()?.let(vm::setTimezone) }, label = tr("Time zone"), multi = false, sheetTitle = tr("Time zone"),
        )
    }
    VoiceInputCard(state, vm)
    SettingsCard(tr("Appearance"), tr("Applies immediately on this device.")) {
        Text(tr("Theme"), style = MaterialTheme.typography.labelLarge, color = c.fg)
        ThemeChoice(state.prefs.theme, vm::setTheme)
        Text(tr("“System” follows your device's light or dark setting."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        val org = state.org
        if (user.isBusiness && org != null) {
            TayDivider()
            TaySwitchRow(
                state.prefs.useOrgBranding, vm::setUseOrgBranding, tr("Use organisation branding"),
                description = tr("Applies {name}'s colour across the app. Turn off to keep the tay colours.", "name" to org.name),
            )
            BrandingPreview(BrandName.clean(org.branding.appName.ifBlank { org.name }), org.branding.primaryColor, state.prefs.useOrgBranding)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VoiceInputCard(state: SettingsUiState, vm: SettingsViewModel) {
    val c = TayTheme.colors
    val v = state.voice
    val status = VoiceSettingsLogic.status(v)
    var showDisclosure by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) { vm.loadSpeechConfig() }
    SettingsCard(tr("Voice input"), "Which language tay listens for, and whether recordings may be transcribed on the server.") {
        TayDropdown(
            VoiceLanguages.all.map { Option(it.code, it.label, hint = if (it.serverCapable) null else VoiceLanguages.ON_DEVICE_ONLY_HINT) },
            state.voiceLanguage, vm::setVoiceLanguage, label = tr("Voice language"),
            hint = tr("Auto-detect and the first four languages use server transcription. “On this device only” languages use your phone's own speech recognition. Saved on this device."),
        )
        TayDivider()
        Row(horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f)) {
                Text(tr("Speech transcription"), style = MaterialTheme.typography.labelLarge, color = c.fg)
                Text(tr("Recordings are sent to Google's Gemini service to be transcribed. The app does not store them."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            if (v.loading && v.config == null) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = c.brand)
            else TayBadge(
                VoiceSettingsLogic.statusText(status),
                tone = when (status) { VoiceSettingsLogic.Status.Granted -> Tone.Success; VoiceSettingsLogic.Status.NotGranted, VoiceSettingsLogic.Status.Withdrawn -> Tone.Warning; else -> Tone.Neutral },
            )
        }
        when {
            v.config != null && !v.config.enabled ->
                InfoBanner(tr("Server transcription isn't available right now. Voice input uses your phone's speech recognition."), icon = Lucide.Info)
            v.loadFailed && v.config == null ->
                InfoBanner(tr("Couldn't load your transcription setting. Connect to the internet and try again."), tone = Tone.Warning, icon = Lucide.Info)
        }
        v.error?.let { InfoBanner(it, tone = Tone.Danger) }
        v.config?.takeIf { it.enabled }?.let { cfg ->
            if (cfg.consent.granted) cfg.consent.grantedAt?.let { Text(Format.date(it).let { d -> if (d == tr("Today") || d == tr("Yesterday")) "Allowed ${d.lowercase()}" else "Allowed on $d" }, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (VoiceSettingsLogic.canAllow(v)) TayButton(tr("Allow"), { vm.setSpeechConsent(true) }, loading = v.busy, leadingIcon = Lucide.Check)
                if (VoiceSettingsLogic.canWithdraw(v)) TayButton(tr("Withdraw"), { vm.setSpeechConsent(false) }, variant = ButtonVariant.Outline, loading = v.busy)
                TayButton(if (showDisclosure) "Hide details" else "What is sent?", { showDisclosure = !showDisclosure }, variant = ButtonVariant.Ghost)
            }
            if (showDisclosure) DisclosureBody(cfg.consent.disclosure)
        }
    }
}

@Composable
private fun ThemeChoice(value: ThemePref, onChange: (ThemePref) -> Unit) {
    val c = TayTheme.colors
    Row(Modifier.fillMaxWidth().semantics { contentDescription = tr("Theme") }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf(ThemePref.Light to Lucide.Sun, ThemePref.Dark to Lucide.Moon, ThemePref.System to Lucide.Monitor).forEach { (t, icon) ->
            val on = t == value
            Column(
                Modifier.weight(1f).heightIn(min = 64.dp).clip(AppShapes.control).background(if (on) c.brandSoftOpaque else c.surface2)
                    .selectable(on, role = Role.RadioButton) { onChange(t) }.padding(8.dp),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
            ) {
                Icon(icon, null, Modifier.size(20.dp), tint = if (on) c.brandStrong else c.muted)
                Text(when (t) { ThemePref.Light -> tr("Light"); ThemePref.Dark -> tr("Dark"); ThemePref.System -> tr("System") }, style = MaterialTheme.typography.labelMedium, color = if (on) c.brandStrong else c.muted)
            }
        }
    }
}

@Composable
private fun BrandingPreview(name: String, hex: String, applied: Boolean) {
    val c = TayTheme.colors
    val brand = parseHexColor(hex)
    Column(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).clip(CircleShape).background(brand))
            Column(Modifier.weight(1f)) {
                Text(name, style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(tr("Brand colour {uppercase}", "uppercase" to hex.uppercase()), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            TayBadge(if (applied) tr("In use") else tr("Not in use"), tone = if (applied) Tone.Success else Tone.Neutral)
        }
        Box(Modifier.clip(AppShapes.control).background(brand).padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(tr("Preview button"), style = MaterialTheme.typography.labelLarge, color = co.tay.app.core.designsystem.contrastOn(brand))
        }
    }
}

// ---------------------------------------------------------------- notifications

@Composable
private fun NotificationsTab(state: SettingsUiState, vm: SettingsViewModel) {
    val user = state.user ?: return
    SettingsCard(tr("Notifications"), tr("Choose how we reach you. Your organisation may also set rules for escalations.")) {
        NotificationKey.entries.forEachIndexed { i, k ->
            if (i > 0) TayDivider()
            TaySwitchRow(
                k.get(state.notif), { v -> vm.toggleNotification(k, v) }, k.label,
                description = if (k == NotificationKey.Sms && user.phone.isNullOrBlank()) tr("Urgent reminders by text message. Requires a phone number on your profile. Add one under Profile.") else k.description,
                enabled = state.notifSaving == null,
            )
        }
    }
}

// ---------------------------------------------------------------- categories

@Composable
private fun CategoriesTab(state: SettingsUiState, vm: SettingsViewModel, onManageOrg: () -> Unit) {
    val user = state.user ?: return
    val c = TayTheme.colors
    val cs = state.categories
    val business = user.isBusiness
    val canManage = !business
    if (business) {
        TayCard {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Icon(Lucide.FolderTree, null, Modifier.size(20.dp), tint = c.info)
                    Text(
                        if (user.can(Perm.CATEGORY_MANAGE)) tr("Categories for your organisation are shared by everyone and managed by administrators. Manage prefixes, numbering and colours in the admin portal.")
                        else tr("Categories for your organisation are shared by everyone and managed by administrators. Ask an administrator if you need a new category."),
                        style = MaterialTheme.typography.bodyMedium, color = c.muted,
                    )
                }
                if (user.can(Perm.CATEGORY_MANAGE)) TayButton(tr("Manage categories"), onManageOrg, variant = ButtonVariant.Secondary)
            }
        }
    }
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(
                if (business) tr("Organisation categories") else tr("My categories"),
                Modifier.padding(16.dp),
                subtitle = if (business) tr("Read-only") else tr("Each category numbers its tasks with its own prefix, e.g. WORK-0007."),
                action = if (canManage) ({ TayButton(tr("New category"), vm::newCategory, size = ButtonSize.Sm, leadingIcon = Lucide.Plus) }) else null,
            )
            when {
                cs.loading -> InlineLoader()
                cs.error != null -> ErrorState(cs.error, onRetry = vm::loadCategories)
                cs.items.isEmpty() -> EmptyState(tr("No categories yet"), icon = Lucide.FolderTree, body = tr("Categories group related tasks and give them readable numbers."))
                else -> cs.items.forEachIndexed { i, cat ->
                    if (i > 0) TayDivider()
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(12.dp).clip(CircleShape).background(parseHexColor(cat.color)))
                        Column(Modifier.weight(1f)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(cat.name, style = MaterialTheme.typography.labelLarge, color = if (cat.active) c.fg else c.subtle, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                TayBadge(cat.prefix)
                                if (!cat.active) TayBadge(tr("Inactive"), tone = Tone.Warning)
                            }
                            Text(tr("{typeLabel} · Next number {numberPreview}", "typeLabel" to CategoryRules.typeLabel(cat.type), "numberPreview" to CategoryRules.numberPreview(cat.prefix, cat.nextSequence)), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                        if (canManage) Row {
                            TayButton(if (cat.active) tr("Deactivate") else tr("Activate"), { vm.toggleCategory(cat) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                            TayIconButton(Lucide.Pencil, tr("Edit {name}", "name" to cat.name), { vm.editCategory(cat) })
                            TayIconButton(Lucide.Trash2, tr("Delete {name}", "name" to cat.name), { vm.askDeleteCategory(cat) }, tint = c.danger)
                        }
                    }
                }
            }
        }
    }
    cs.form?.let { f -> CategoryDialog(f, vm) }
    cs.deleting?.let { cat ->
        ConfirmDialog(
            title = tr("Delete category?"), confirmLabel = tr("Delete"), destructive = true, loading = cs.deleteBusy,
            message = tr("{name} will be removed. Categories that already have tasks can't be deleted. Deactivate them instead to keep task numbers intact.", "name" to cat.name) +
                (cs.deleteError?.let { "\n\n$it" }.orEmpty()),
            onConfirm = vm::confirmDeleteCategory, onDismiss = vm::cancelDeleteCategory,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CategoryDialog(f: CategoryForm, vm: SettingsViewModel) {
    val c = TayTheme.colors
    TayDialog(
        title = if (f.editing != null) tr("Edit category") else tr("New category"), onDismiss = vm::closeCategoryForm,
        confirmLabel = if (f.editing != null) tr("Save") else tr("Create"), onConfirm = vm::saveCategory, loading = f.busy,
        modifier = Modifier.padding(16.dp),
    ) {
        f.error?.let { InfoBanner(it, tone = Tone.Danger) }
        TayTextField(f.name, { v -> vm.editCategoryForm { it.copy(name = v) } }, label = tr("Name"), required = true, error = f.errors["name"])
        TayDropdown(CategoryType.entries.map { Option(it, CategoryRules.typeLabel(it)) }, f.type, { v -> vm.editCategoryForm { it.copy(type = v) } }, label = tr("Type"))
        TayTextField(
            f.prefix, { v -> vm.editCategoryForm { it.copy(prefix = v.filter(Char::isLetter).uppercase().take(5)) } }, label = tr("Number prefix"), required = true,
            error = f.errors["prefix"], hint = tr("2-5 letters"),
        )
        Text(tr("Colour"), style = MaterialTheme.typography.labelLarge, color = c.fg)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CategoryColors.forEach { hex ->
                val on = hex.equals(f.color, ignoreCase = true)
                Box(
                    Modifier.size(44.dp).clip(CircleShape).background(parseHexColor(hex)).selectable(on, role = Role.RadioButton) { vm.editCategoryForm { it.copy(color = hex) } }
                        .semantics { contentDescription = tr("Colour {hex}", "hex" to hex) },
                    contentAlignment = Alignment.Center,
                ) { if (on) Icon(Lucide.Check, null, Modifier.size(20.dp), tint = androidx.compose.ui.graphics.Color.White) }
            }
        }
        Row(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(tr("Next task number:"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            Text(f.numberPreview, style = MaterialTheme.typography.labelLarge, color = c.fg)
        }
    }
}

// ---------------------------------------------------------------- integrations

private data class Provider(val name: String, val vendor: String, val ticket: String, val accent: Long, val scopes: List<String>)

private val providers get() = listOf(
    Provider(tr("Google Calendar"), "Google", "TM-052", 0xFF1A73E8, listOf(tr("Create events for tasks with deadlines"), tr("Update events when a deadline moves"), tr("Show follow-ups as reminders"), tr("Remove events when a task is deleted"))),
    Provider(tr("Outlook Calendar"), "Microsoft", "TM-053", 0xFF0F6CBD, listOf(tr("Create events for tasks with deadlines"), tr("Update events when a deadline moves"), tr("Show follow-ups as reminders"), tr("Works with Microsoft 365 and Outlook.com"))),
)

@Composable
private fun IntegrationsTab() {
    val c = TayTheme.colors
    var connecting by remember { mutableStateOf<Provider?>(null) }
    Text(
        tr("Sync task deadlines and follow-ups to your calendar. We only access the calendar you choose, and you can disconnect at any time."),
        style = MaterialTheme.typography.bodyMedium, color = c.muted,
    )
    providers.forEach { p ->
        TayCard {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(40.dp).clip(AppShapes.control).background(androidx.compose.ui.graphics.Color(p.accent)), contentAlignment = Alignment.Center) {
                        Icon(Lucide.CalendarDays, null, Modifier.size(20.dp), tint = androidx.compose.ui.graphics.Color.White)
                    }
                    Column(Modifier.weight(1f)) {
                        Text(p.name, style = MaterialTheme.typography.titleSmall, color = c.fg)
                        Text(tr("by {vendor}", "vendor" to p.vendor), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    }
                    TayBadge(tr("Not connected"))
                }
                p.scopes.forEach { s ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Lucide.Check, null, Modifier.size(16.dp).padding(top = 2.dp), tint = c.success)
                        Text(s, style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                }
                TayButton(tr("Connect {name}", "name" to p.name), { connecting = p }, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Link)
            }
        }
    }
    connecting?.let { p ->
        TayDialog(tr("Connect {name}", "name" to p.name), onDismiss = { connecting = null }, confirmLabel = tr("Got it"), onConfirm = { connecting = null }, dismissLabel = tr("Close")) {
            Text(
                tr("Connecting opens {vendor}'s secure sign-in page. After you approve access, you're redirected back and we start syncing tasks with deadlines to your calendar.", "vendor" to p.vendor),
                style = MaterialTheme.typography.bodyMedium, color = c.muted,
            )
            InfoBanner(tr("Not available yet. The calendar connection ({ticket}) isn't configured on the server, so there is nothing to sign in to yet.", "ticket" to p.ticket), tone = Tone.Warning)
            Text(tr("What will be requested"), style = MaterialTheme.typography.labelLarge, color = c.fg)
            Text(tr("• Read your calendar list so you can pick one\n• Create, update and delete events that tay.co.in creates"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Lucide.ExternalLink, null, Modifier.size(12.dp), tint = c.subtle)
                Text(tr("We never read or modify events you created yourself."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
        }
    }
}

// ---------------------------------------------------------------- account

@Composable
private fun AccountTab(state: SettingsUiState, vm: SettingsViewModel) {
    val user = state.user ?: return
    val c = TayTheme.colors
    var confirm by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    SettingsCard(tr("Password"), if (user.email.isBlank()) tr("Passwords are changed with a one-time code sent to your phone, so only you can do it.") else tr("Passwords are changed with a one-time code sent to your email, so only you can do it.")) {
        Text(
            if (user.email.isBlank()) tr("To change your password, sign out and choose “Forgot password” on the sign-in screen. We'll text a code to {phone}.", "phone" to user.phone.orEmpty())
            else tr("To change your password, sign out and choose “Forgot password” on the sign-in screen. We'll send a code to {email}.", "email" to user.email),
            style = MaterialTheme.typography.bodyMedium, color = c.muted,
        )
    }
    SettingsCard(tr("Active session"), tr("Where you're signed in right now.")) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("This device"), style = MaterialTheme.typography.labelLarge, color = c.fg)
            TayBadge(tr("Signed in"), tone = Tone.Success)
        }
        Text(tr("Signed in as {email}", "email" to user.email.ifBlank { user.phone.orEmpty() }), style = MaterialTheme.typography.bodyMedium, color = c.muted)
        Text(tr("Time zone {timezone}", "timezone" to user.timezone), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        TayButton(tr("Sign out"), { confirm = true }, Modifier.fillMaxWidth(), variant = ButtonVariant.Outline, leadingIcon = Lucide.LogOut, loading = busy)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(Lucide.ShieldCheck, null, Modifier.size(14.dp).padding(top = 2.dp), tint = c.subtle)
            Text(tr("Signing out clears tasks cached for offline use on this device. Unsynced changes are lost."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
    if (confirm) {
        ConfirmDialog(
            title = tr("Sign out?"),
            message = if (state.pendingChanges > 0) tr("{count, plural, one {# change made offline hasn't synced yet and will be lost if you sign out. Sync them first from Offline & sync.} other {# changes made offline haven't synced yet and will be lost if you sign out. Sync them first from Offline & sync.}}", "count" to state.pendingChanges)
            else tr("This clears the data cached on this device."),
            confirmLabel = tr("Sign out"), destructive = true,
            onConfirm = { confirm = false; busy = true; vm.signOut { busy = false } }, onDismiss = { confirm = false },
        )
    }
}

// ---------------------------------------------------------------- about & developer

@Composable
private fun AboutTab(onOpenHelp: (String) -> Unit) {
    val c = TayTheme.colors
    SettingsCard(tr("About this app")) {
        listOf(
            tr("App") to "tay.co.in", tr("App version") to BuildConfig.VERSION_NAME, tr("Environment") to BuildConfig.ENV_NAME,
            tr("Publisher") to tr("Tablabs Technology Pvt. Ltd., Ahmednagar, Maharashtra, India"),
        ).forEachIndexed { i, (k, v) ->
            if (i > 0) TayDivider()
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(k, style = MaterialTheme.typography.bodySmall, color = c.subtle)
                Text(v, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            }
        }
    }
    SettingsCard(tr("Help & legal")) {
        listOf(
            Triple("about", tr("About tay.co.in"), Lucide.Info), Triple("support", tr("Support center"), Lucide.LifeBuoy),
            Triple("terms", tr("Terms of Use"), Lucide.FileText), Triple("privacy", tr("Privacy Policy"), Lucide.ShieldCheck),
        ).forEach { (doc, label, icon) ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) { onOpenHelp(doc) },
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(icon, null, Modifier.size(18.dp), tint = c.subtle)
                Text(label, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            }
        }
    }
}

@Composable
private fun DeveloperTab(state: SettingsUiState, vm: SettingsViewModel) {
    val c = TayTheme.colors
    InfoBanner(tr("These tools are shown only in development and staging builds."), icon = Lucide.FlaskConical)
    SettingsCard(tr("Connectivity"), tr("Exercise the offline queue without disconnecting your network.")) {
        TaySwitchRow(
            state.simulatedOffline, vm::setSimulatedOffline, tr("Simulate offline"),
            description = if (state.simulatedOffline) tr("All API calls fail as offline. Changes are queued and sync when you turn this off.") else tr("Requests go to the server normally."),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Lucide.WifiOff, null, Modifier.size(14.dp), tint = c.subtle)
            Text(tr("The Offline & sync screen has the same switch."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
    SettingsCard(tr("Build")) {
        Text(tr("API: {url}", "url" to BuildConfig.API_BASE_URL), style = MaterialTheme.typography.bodySmall, color = c.muted)
        Text(tr("Version {version} ({env})", "version" to BuildConfig.VERSION_NAME, "env" to BuildConfig.ENV_NAME), style = MaterialTheme.typography.bodySmall, color = c.muted)
    }
}
