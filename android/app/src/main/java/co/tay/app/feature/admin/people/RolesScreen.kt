package co.tay.app.feature.admin.people

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.isCompactWidth
import co.tay.app.domain.model.SystemRole
import com.composables.icons.lucide.Lock
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.Trash2
import co.tay.app.core.i18n.tr

@Composable
fun RolesScreen(vm: RolesViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    RolesContent(
        state,
        onRefresh = vm::refresh, onSelect = vm::select, onNew = vm::startNew, onReset = vm::reset,
        onName = vm::onName, onDescription = vm::onDescription, onBaseRole = vm::onBaseRole,
        onToggle = vm::togglePermission, onToggleGroup = vm::toggleGroup,
        onSave = vm::save, onAskDelete = vm::askDelete, onConfirmDelete = vm::confirmDelete, onCancelDelete = vm::cancelDelete,
    )
}

@Composable
fun RolesContent(
    state: RolesUiState,
    onRefresh: () -> Unit,
    onSelect: (String?) -> Unit,
    onNew: () -> Unit,
    onReset: () -> Unit,
    onName: (String) -> Unit,
    onDescription: (String) -> Unit,
    onBaseRole: (SystemRole) -> Unit,
    onToggle: (String) -> Unit,
    onToggleGroup: (Collection<String>, Boolean) -> Unit,
    onSave: () -> Unit,
    onAskDelete: () -> Unit,
    onConfirmDelete: () -> Unit,
    onCancelDelete: () -> Unit,
) {
    val c = TayTheme.colors
    val compact = isCompactWidth
    // Compact windows show the list OR the editor (back returns to the list); wider windows show both like the web.
    BackHandler(enabled = compact && state.selected != null) { onSelect(null) }
    LaunchedEffect(compact, state.roles, state.selected) {
        if (!compact && state.selected == null && state.roles.isNotEmpty()) onSelect(state.roles.first().id)
    }
    ScreenScaffold(
        title = if (compact && state.selected != null) (if (state.isNew) tr("New role") else state.role?.name ?: tr("Role")) else tr("Roles & permissions"),
        onBack = if (compact && state.selected != null) ({ onSelect(null) }) else null,
        floatingActionButton = {
            if (state.data != null && !(compact && state.selected != null) && !state.isNew) {
                ExtendedFloatingActionButton(onClick = onNew, containerColor = c.brand, contentColor = c.brandFg, icon = { Icon(Lucide.Plus, null) }, text = { Text(tr("New role")) })
            }
        },
    ) { padding ->
        ContentWidth(Modifier.padding(padding), maxWidth = if (compact) AppDimensions.ContentMaxWidth else 1100.dp) {
            LoadableBox(state.load, onRefresh) {
                if (compact) {
                    if (state.selected == null) RoleList(state, onSelect, Modifier.fillMaxSize())
                    else RoleEditor(state, onReset, onName, onDescription, onBaseRole, onToggle, onToggleGroup, onSave, onAskDelete, onSelect, Modifier.fillMaxSize())
                } else {
                    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        RoleList(state, onSelect, Modifier.weight(0.4f).fillMaxHeight())
                        Box(Modifier.weight(0.6f).fillMaxHeight()) {
                            RoleEditor(state, onReset, onName, onDescription, onBaseRole, onToggle, onToggleGroup, onSave, onAskDelete, onSelect, Modifier.fillMaxSize())
                        }
                    }
                }
            }
        }
    }
    if (state.confirmDelete) {
        val role = state.role
        ConfirmDialog(
            title = tr("Delete role \"{orEmpty}\"?", "orEmpty" to role?.name.orEmpty()),
            message = RoleRules.deleteBody(role?.let { state.memberCount(it.id) }),
            confirmLabel = tr("Delete role"), onConfirm = onConfirmDelete, onDismiss = onCancelDelete, destructive = true, loading = state.saving,
        )
    }
}

@Composable
private fun RoleList(state: RolesUiState, onSelect: (String?) -> Unit, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    LazyColumn(
        modifier, contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            Text(tr("{size} roles. Control what each role can see and do.", "size" to state.roles.size), style = MaterialTheme.typography.bodyMedium, color = c.muted, modifier = Modifier.padding(bottom = 4.dp))
        }
        items(state.roles, key = { it.id }) { r ->
            val on = state.selected == r.id
            val n = state.memberCount(r.id)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(AppShapes.card)
                    .border(BorderStroke(1.dp, if (on) c.brand else c.border), AppShapes.card)
                    .clickable(role = Role.Button) { onSelect(r.id) }
                    .semantics { selected = on }
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(Lucide.ShieldCheck, null, Modifier.size(20.dp), tint = if (on) c.brandStrong else c.subtle)
                Column(Modifier.weight(1f)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(r.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        if (r.system) TayBadge(tr("System"))
                    }
                    Text(r.description ?: tr("{count} permissions", "count" to r.permissions.size), style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                if (n != null) Text(tr("{count, plural, one {# member} other {# members}}", "count" to n), style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
        }
        if (state.isNew) item {
            Row(Modifier.fillMaxWidth().clip(AppShapes.card).border(BorderStroke(1.dp, c.brand), AppShapes.card).padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Lucide.Plus, null, Modifier.size(20.dp), tint = c.brandStrong)
                Text(state.draft.name.ifBlank { tr("New role") }, style = MaterialTheme.typography.titleSmall, color = c.fg)
            }
        }
    }
}

@Composable
private fun RoleEditor(
    state: RolesUiState,
    onReset: () -> Unit,
    onName: (String) -> Unit,
    onDescription: (String) -> Unit,
    onBaseRole: (SystemRole) -> Unit,
    onToggle: (String) -> Unit,
    onToggleGroup: (Collection<String>, Boolean) -> Unit,
    onSave: () -> Unit,
    onAskDelete: () -> Unit,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = TayTheme.colors
    val role = state.role
    if (state.selected == null || (!state.isNew && role == null)) {
        Box(modifier, contentAlignment = Alignment.Center) { EmptyState(tr("Select a role"), icon = Lucide.ShieldCheck) }
        return
    }
    val d = state.draft
    val locked = state.locked
    Column(modifier.imePadding()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = AppDimensions.gutter, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (state.isNew) tr("New custom role") else role?.name.orEmpty(), style = MaterialTheme.typography.titleMedium, color = c.fg)
                    Text(
                        if (locked) tr("The System Administrator role always has every permission and cannot be changed.") else tr("Changes apply immediately to everyone with this role."),
                        style = MaterialTheme.typography.bodySmall, color = c.subtle,
                    )
                }
                if (locked) TayBadge(tr("Read-only"), icon = Lucide.Lock)
            }
            TayTextField(d.name, onName, label = tr("Role name"), required = true, enabled = !locked, error = state.errors["name"], maxLength = 120)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(tr("Base role"), style = MaterialTheme.typography.labelLarge, color = c.fg)
                ChoiceChips(
                    options = RoleRules.BASE_ROLES.map { Option(it, it.displayName(), enabled = !locked) },
                    selected = setOf(d.baseRole), onToggle = onBaseRole,
                )
                Text(tr("Decides the default home screen and who can be picked as a manager."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            TayTextField(d.description, onDescription, label = tr("Description"), singleLine = false, minLines = 2, enabled = !locked, maxLength = 255, error = state.errors["description"])

            Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text(tr("Permissions"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                Text(tr("{count} granted", "count" to d.permissions.size), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            state.errors["permissions"]?.let { InfoBanner(it, tone = Tone.Danger) }
            RoleRules.GROUPS.forEach { g ->
                val all = RoleRules.groupAllOn(d, g)
                Column(Modifier.fillMaxWidth().clip(AppShapes.control).border(BorderStroke(1.dp, c.border), AppShapes.control)) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 2.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(g.title.uppercase(co.tay.app.core.i18n.I18n.formatLocale()), style = MaterialTheme.typography.labelSmall, color = c.muted)
                        if (!locked) TayButton(if (all) tr("Clear all") else tr("Select all"), { onToggleGroup(g.keys, !all) }, variant = ButtonVariant.Ghost, size = co.tay.app.core.designsystem.components.ButtonSize.Sm)
                    }
                    TayDivider()
                    Column(Modifier.padding(horizontal = 6.dp, vertical = 4.dp)) {
                        g.perms.forEach { p ->
                            TayCheckboxRow(p.key in d.permissions, { onToggle(p.key) }, p.label, description = p.description, enabled = !locked)
                        }
                    }
                }
            }
            Box(Modifier.size(8.dp))
        }
        if (!locked) {
            TayDivider()
            Row(Modifier.fillMaxWidth().padding(horizontal = AppDimensions.gutter, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), verticalAlignment = Alignment.CenterVertically) {
                if (role != null && !role.system) {
                    TayButton(tr("Delete"), onAskDelete, variant = ButtonVariant.Ghost, leadingIcon = Lucide.Trash2, enabled = !state.saving)
                }
                if (state.isNew) TayButton(tr("Cancel"), { onSelect(null) }, variant = ButtonVariant.Secondary, enabled = !state.saving)
                else if (state.dirty) TayButton(tr("Reset"), onReset, variant = ButtonVariant.Secondary, enabled = !state.saving)
                TayButton(if (state.isNew) tr("Create role") else tr("Save changes"), onSave, enabled = state.dirty, loading = state.saving)
            }
        }
    }
}
