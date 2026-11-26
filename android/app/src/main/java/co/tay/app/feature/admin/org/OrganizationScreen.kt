package co.tay.app.feature.admin.org

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.contrastOn
import co.tay.app.domain.model.CarryPeriod
import co.tay.app.domain.model.WhitelistEntry
import co.tay.app.feature.admin.people.LoadableBox
import com.composables.icons.lucide.Bell
import com.composables.icons.lucide.ImagePlus
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import co.tay.app.core.i18n.tr

@Composable
fun OrganizationScreen(vm: OrganizationViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    OrganizationContent(state, vm)
}

@Composable
fun OrganizationContent(state: OrgUiState, vm: OrganizationViewModel) {
    val c = TayTheme.colors
    ScreenScaffold(
        title = tr("Organisation & branding"),
        bottomBar = { if (state.dirty || state.saving) SaveBar(state, vm) },
    ) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            Column(Modifier.fillMaxWidth()) {
                if (state.tabs.size > 1) {
                    val idx = state.tabs.indexOf(state.tab).coerceAtLeast(0)
                    PrimaryScrollableTabRow(selectedTabIndex = idx, edgePadding = AppDimensions.gutter, containerColor = c.bg, contentColor = c.brand, divider = { TayDivider() }) {
                        state.tabs.forEachIndexed { i, t ->
                            Tab(
                                selected = i == idx, onClick = { vm.selectTab(t) }, text = { Text(t.label, maxLines = 2) },
                                selectedContentColor = c.brandStrong, unselectedContentColor = c.muted,
                            )
                        }
                    }
                }
                LoadableBox(state.load, vm::refresh, Modifier.weight(1f)) {
                    LazyColumn(
                        contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 12.dp, bottom = 32.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        when (state.tab) {
                            OrgTab.Profile -> profileItems(state, vm)
                            OrgTab.Branding -> brandingItems(state, vm)
                            OrgTab.Whitelist -> whitelistItems(state, vm)
                            OrgTab.Carry -> carryItems(state, vm)
                            null -> Unit
                        }
                    }
                }
            }
        }
    }
    state.wlEditor?.let { e ->
        TayDialog(
            title = if (e.editingId == null) tr("Add application") else tr("Edit application"), onDismiss = vm::closeEntryEditor,
            confirmLabel = if (e.editingId == null) tr("Add") else tr("Done"), onConfirm = vm::commitEntry, modifier = Modifier.padding(16.dp),
        ) {
            TayTextField(e.name, vm::onEntryName, label = tr("Application name"), placeholder = tr("Microsoft Teams"), error = e.errors["name"], maxLength = 120)
            TayTextField(e.identifier, vm::onEntryIdentifier, label = tr("Identifier"), placeholder = "com.microsoft.teams", error = e.errors["identifier"], keyboardType = KeyboardType.Uri, maxLength = 100)
        }
    }
    state.removing?.let { w ->
        ConfirmDialog(
            title = tr("Remove {name}?", "name" to w.name), message = tr("Tasks from this app will be rejected once you save. Tasks it already created are not affected."),
            confirmLabel = tr("Remove"), onConfirm = vm::confirmRemoveEntry, onDismiss = vm::cancelRemoveEntry, destructive = true,
        )
    }
}

@Composable
private fun SaveBar(state: OrgUiState, vm: OrganizationViewModel) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth().background(c.surface).navigationBarsPadding()) {
        TayDivider()
        Row(Modifier.fillMaxWidth().padding(horizontal = AppDimensions.gutter, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f)) { if (state.dirty) TayBadge(tr("Unsaved changes"), tone = Tone.Warning) }
            TayButton(tr("Reset"), vm::reset, variant = ButtonVariant.Ghost, enabled = state.dirty && !state.saving)
            TayButton(tr("Save changes"), vm::save, enabled = state.dirty, loading = state.saving)
        }
    }
}

// ====================================================================== Profile

private fun androidx.compose.foundation.lazy.LazyListScope.profileItems(state: OrgUiState, vm: OrganizationViewModel) {
    item {
        val p = state.profile
        val zones = ProfileRules.timezones(p.timezone)
        TayCard {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                CardHeader(tr("Organisation profile"))
                TayTextField(p.name, { v -> vm.onProfile({ it.copy(name = v) }, "name") }, label = tr("Organisation name"), required = true, error = state.errors["name"], maxLength = 180)
                TayDropdown(
                    options = listOf(Option("", tr("Not set"))) + ProfileRules.industries(p.industry).map { Option(it, tr(it)) }, selected = p.industry,
                    onSelected = { v -> vm.onProfile({ it.copy(industry = v) }, "industry") }, label = tr("Industry"), error = state.errors["industry"],
                )
                TayPickerField(
                    options = zones.map { Option(it, ProfileRules.zoneLabel(it)) }, selected = setOf(p.timezone), multi = false,
                    onChange = { v -> v.firstOrNull()?.let { z -> vm.onProfile({ it.copy(timezone = z) }, "timezone") } },
                    label = tr("Timezone"), error = state.errors["timezone"], hint = tr("Used for deadlines, digests and carry-forward."), sheetTitle = tr("Timezone"),
                )
                TayDropdown(
                    options = ProfileRules.CURRENCIES.map { Option(it, ProfileRules.currencyLabel(it)) }, selected = p.currency,
                    onSelected = { v -> vm.onProfile({ it.copy(currency = v) }, "currency") }, label = tr("Currency"), error = state.errors["currency"],
                    hint = tr("Default currency for expense entries."),
                )
            }
        }
    }
}

// ====================================================================== Branding

private fun androidx.compose.foundation.lazy.LazyListScope.brandingItems(state: OrgUiState, vm: OrganizationViewModel) {
    item { BrandingForm(state, vm) }
    item { BrandPreview(state.branding) }
}

@Composable
private fun BrandingForm(state: OrgUiState, vm: OrganizationViewModel) {
    val c = TayTheme.colors
    val b = state.branding
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> if (uri != null) vm.pickLogo(uri.toString()) }
    val logo = rememberLogoImage(b.logo)
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            CardHeader(tr("White-label branding"), subtitle = tr("Applied across the app for everyone in your organisation"))
            TayTextField(
                b.appName, { v -> vm.onBranding({ it.copy(appName = v) }, "appName") }, label = tr("App name"), required = true, error = state.errors["appName"],
                hint = tr("Shown in the sidebar and app header."), maxLength = BrandingRules.APP_NAME_MAX,
            )
            ColorPickerField(b.color, vm::onColor, BrandingRules.SWATCHES, label = tr("Primary colour"), error = state.errors["primaryColor"])
            if (Hex.isLowContrast(b.color)) {
                InfoBanner(
                    tr("This colour is very light (contrast {ratio}:1 against white). Links and highlights may be hard to read — pick a darker shade for accessibility.", "ratio" to "%.1f".format(Hex.contrastWithWhite(b.color))),
                    tone = Tone.Warning, icon = Lucide.TriangleAlert,
                )
            }
            FieldFrame(tr("Logo"), error = state.errors["logo"], hint = if (state.errors["logo"] == null) tr("PNG or JPG. It is resized to fit 256 px automatically. A square image works best.") else null) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)).background(c.surface2).border(BorderStroke(1.dp, c.border), RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (logo != null) Image(logo, tr("Logo preview"), Modifier.size(64.dp), contentScale = ContentScale.Fit)
                        else Icon(Lucide.ImagePlus, null, Modifier.size(24.dp), tint = c.subtle)
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        TayButton(
                            if (b.logo != null) tr("Replace logo") else tr("Upload logo"),
                            { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                            variant = ButtonVariant.Secondary, size = ButtonSize.Sm, loading = state.logoBusy,
                        )
                        if (b.logo != null) TayButton(tr("Remove"), vm::removeLogo, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2, enabled = !state.logoBusy)
                    }
                }
            }
        }
    }
}

/** Decodes a `data:` URL off the main thread. */
@Composable
fun rememberLogoImage(dataUrl: String?): ImageBitmap? {
    val image by produceState<ImageBitmap?>(null, dataUrl) {
        value = if (dataUrl.isNullOrEmpty()) null else withContext(Dispatchers.Default) {
            runCatching {
                val bytes = Base64.decode(dataUrl.substringAfter("base64,"), Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }.getOrNull()
        }
    }
    return image
}

/** How the app will look with the draft branding. Scoped `TayTheme(brandHex = …)`: nothing outside the card changes. */
@Composable
private fun BrandPreview(b: BrandingDraft) {
    val outer = TayTheme.colors
    val logo = rememberLogoImage(b.logo)
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            CardHeader(tr("Live preview"), subtitle = tr("How the app will look after saving"))
            TayTheme(pref = if (outer.isDark) ThemePref.Dark else ThemePref.Light, brandHex = BrandingRules.previewColor(b)) {
                val c = TayTheme.colors
                Column(
                    Modifier.fillMaxWidth().clip(AppShapes.card).background(c.bg).border(BorderStroke(1.dp, c.border), AppShapes.card)
                        .clearAndSetSemantics { contentDescription = tr("Preview of the app header, navigation and buttons in your brand colour") },
                ) {
                    Row(Modifier.fillMaxWidth().background(c.surface).padding(horizontal = 14.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (logo != null) Image(logo, null, Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)), contentScale = ContentScale.Fit)
                        else Box(Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).background(c.brand), contentAlignment = Alignment.Center) {
                            Text((b.appName.trim().firstOrNull() ?: 'A').uppercase(), color = contrastOn(c.brand), style = MaterialTheme.typography.labelLarge)
                        }
                        Text(b.appName.trim().ifEmpty { tr("App name") }, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    TayDivider()
                    Row(Modifier.fillMaxWidth()) {
                        Column(Modifier.weight(0.42f).background(c.surface).padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.brandSoft).padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Lucide.ListChecks, null, Modifier.size(14.dp), tint = c.brand)
                                Text(tr("Tasks"), style = MaterialTheme.typography.labelMedium, color = c.brand)
                            }
                            Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Lucide.Bell, null, Modifier.size(14.dp), tint = c.muted)
                                Text(tr("Alerts"), style = MaterialTheme.typography.labelMedium, color = c.muted)
                            }
                        }
                        Column(Modifier.weight(0.58f).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = Alignment.Start) {
                            Text(tr("3 new"), Modifier.clip(AppShapes.chip).background(c.brandSoft).padding(horizontal = 8.dp, vertical = 2.dp), style = MaterialTheme.typography.labelMedium, color = c.brand)
                            Text(
                                tr("Create task"), Modifier.clip(AppShapes.control).background(c.brand).padding(horizontal = 12.dp, vertical = 8.dp),
                                style = MaterialTheme.typography.labelLarge, color = c.brandFg,
                            )
                            Text(tr("View all tasks →"), style = MaterialTheme.typography.bodySmall, color = c.brand)
                        }
                    }
                }
            }
        }
    }
}

// ====================================================================== Whitelist

private fun androidx.compose.foundation.lazy.LazyListScope.whitelistItems(state: OrgUiState, vm: OrganizationViewModel) {
    item {
        InfoBanner(
            tr("Only enabled apps on this list can create tasks through integrations (e.g. from email or chat). Source applications allowed to push tasks into your organisation."),
            tone = Tone.Info, icon = Lucide.Info,
        )
    }
    item { TayButton(tr("Add application"), vm::openAddEntry, leadingIcon = Lucide.Plus) }
    if (state.whitelist.isEmpty()) {
        item { TayCard { Text(tr("No applications whitelisted."), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted) } }
    }
    items(state.whitelist, key = { it.id }) { w -> WhitelistCard(w, vm) }
}

@Composable
private fun WhitelistCard(w: WhitelistEntry, vm: OrganizationViewModel) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            TaySwitchRow(w.enabled, { vm.toggleEntry(w.id, it) }, w.name, description = w.identifier)
            Row(horizontalArrangement = Arrangement.spacedBy(0.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (w.enabled) tr("Enabled") else tr("Disabled"), Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = if (w.enabled) c.success else c.subtle)
                TayIconButton(Lucide.Pencil, tr("Edit {name}", "name" to w.name), { vm.openEditEntry(w) })
                TayIconButton(Lucide.Trash2, tr("Remove {name}", "name" to w.name), { vm.askRemoveEntry(w) }, tint = c.danger)
            }
        }
    }
}

// ====================================================================== Carry-forward

private fun androidx.compose.foundation.lazy.LazyListScope.carryItems(state: OrgUiState, vm: OrganizationViewModel) {
    item {
        val d = state.carry
        TayCard {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                CardHeader(tr("Carry-forward & aging"), subtitle = tr("What happens to unfinished tasks at the end of a period"))
                TaySwitchRow(
                    d.enabled, { v -> vm.onCarry { it.copy(enabled = v) } }, tr("Carry forward unfinished tasks"),
                    description = tr("Open tasks roll over into the next period automatically and their carry-forward count increases."),
                )
                FieldFrame(tr("Period")) {
                    ChoiceChips(
                        options = listOf(Option(CarryPeriod.Daily, tr("Daily"), enabled = d.enabled), Option(CarryPeriod.Weekly, tr("Weekly"), enabled = d.enabled)),
                        selected = setOf(d.period), onToggle = vm::setCarryPeriod,
                    )
                }
                TayTextField(
                    d.threshold, { v -> vm.onCarry { it.copy(threshold = v.filter(Char::isDigit).take(2)) } }, label = tr("Aging alert threshold"), enabled = d.enabled,
                    keyboardType = KeyboardType.Number, error = state.errors["agingThreshold"], hint = CarryRules.hint(d.threshold),
                )
            }
        }
    }
}
